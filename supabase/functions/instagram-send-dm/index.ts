import { createClient } from "npm:@supabase/supabase-js@2";
import { decryptToken, timingSafeEqual } from "../_shared/crypto.ts";

interface SendDmRequest {
  store_id: string;
  recipient_igsid: string;
  message?: string;
  action?: "typing_on" | "typing_off" | "mark_seen";
  messaging_type?: "RESPONSE" | "MESSAGE_TAG";
  tag?: "HUMAN_AGENT";
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "METHOD_NOT_ALLOWED" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const internalProxySecret = Deno.env.get("INTERNAL_PROXY_SECRET") ?? "";
  const encryptionKey = Deno.env.get("TOKEN_ENCRYPTION_KEY_V1") ?? "";

  if (!supabaseUrl || !serviceRoleKey || !encryptionKey) {
    return jsonResponse({ ok: false, error: "SERVER_MISCONFIGURED" }, 500);
  }

  // Authenticate caller via Authorization: Bearer <token> or apikey: <sb_secret_...>
  const authHeader = req.headers.get("Authorization") ?? "";
  const apiKeyHeader = (req.headers.get("apikey") ?? "").trim();
  const bearerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";
  const callerSecret = bearerToken || apiKeyHeader;
  if (!callerSecret) {
    return jsonResponse({ ok: false, error: "UNAUTHORIZED" }, 401);
  }

  const matchesInternal =
    internalProxySecret.length > 0 && timingSafeEqual(callerSecret, internalProxySecret);
  const matchesServiceRole =
    serviceRoleKey.length > 0 && timingSafeEqual(callerSecret, serviceRoleKey);

  // Also verify project-scoped legacy service_role JWTs or sb_secret_* keys via PostgREST
  // against the service_role-only `store_tokens` table (anon/authenticated have no SELECT grant).
  let verifiedProjectServiceRole = false;
  if (!matchesInternal && !matchesServiceRole) {
    try {
      const checkHeaders: Record<string, string> = { apikey: callerSecret };
      if (!callerSecret.startsWith("sb_secret_")) {
        checkHeaders.Authorization = `Bearer ${callerSecret}`;
      }
      const checkResp = await fetch(`${supabaseUrl}/rest/v1/store_tokens?select=store_id&limit=0`, {
        method: "GET",
        headers: checkHeaders,
      });
      verifiedProjectServiceRole = checkResp.ok;
    } catch {
      verifiedProjectServiceRole = false;
    }
  }

  if (!matchesInternal && !matchesServiceRole && !verifiedProjectServiceRole) {
    return jsonResponse({ ok: false, error: "FORBIDDEN" }, 403);
  }

  let payload: SendDmRequest;
  try {
    payload = (await req.json()) as SendDmRequest;
  } catch {
    return jsonResponse({ ok: false, error: "INVALID_JSON" }, 400);
  }

  const storeId = typeof payload?.store_id === "string" ? payload.store_id.trim() : "";
  const recipientIgsid =
    typeof payload?.recipient_igsid === "string" ? payload.recipient_igsid.trim() : "";
  const messageText = typeof payload?.message === "string" ? payload.message.trim() : "";
  const senderAction = payload?.action;

  if (
    senderAction !== undefined &&
    senderAction !== "typing_on" &&
    senderAction !== "typing_off" &&
    senderAction !== "mark_seen"
  ) {
    return jsonResponse({ ok: false, error: "INVALID_ACTION" }, 400);
  }

  if (!UUID_REGEX.test(storeId) || !recipientIgsid || (!senderAction && !messageText)) {
    return jsonResponse(
      { ok: false, error: "INVALID_INPUT", details: "store_id, recipient_igsid, and message (or action) are required" },
      400,
    );
  }

  let messagingType: "RESPONSE" | "MESSAGE_TAG" = payload.messaging_type ?? "RESPONSE";
  const tag = payload.tag;
  if (tag !== undefined && tag !== "HUMAN_AGENT") {
    return jsonResponse({ ok: false, error: "INVALID_TAG" }, 400);
  }
  if (tag === "HUMAN_AGENT") {
    messagingType = "MESSAGE_TAG";
  } else if (messagingType !== "RESPONSE" && messagingType !== "MESSAGE_TAG") {
    return jsonResponse({ ok: false, error: "INVALID_MESSAGING_TYPE" }, 400);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [tokenRes, storeRes] = await Promise.all([
    supabase
      .from("store_tokens")
      .select("access_token_encrypted")
      .eq("store_id", storeId)
      .maybeSingle(),
    supabase
      .from("stores")
      .select("instagram_account_id")
      .eq("id", storeId)
      .maybeSingle(),
  ]);

  if (tokenRes.error || storeRes.error) {
    return jsonResponse({ ok: false, error: "DATABASE_ERROR" }, 500);
  }
  const tokenRow = tokenRes.data;
  const storeRow = storeRes.data;
  if (!tokenRow?.access_token_encrypted) {
    return jsonResponse({ ok: false, error: "STORE_TOKEN_NOT_FOUND" }, 404);
  }

  let decryptedToken: string;
  try {
    decryptedToken = await decryptToken(tokenRow.access_token_encrypted, storeId, encryptionKey);
  } catch {
    return jsonResponse({ ok: false, error: "TOKEN_DECRYPTION_FAILED" }, 500);
  }

  const isFacebookPageToken = decryptedToken.startsWith("EAA");
  if (isFacebookPageToken && !storeRow?.instagram_account_id) {
    return jsonResponse({ ok: false, error: "MISSING_INSTAGRAM_ACCOUNT_ID" }, 400);
  }

  const graphUrl = isFacebookPageToken
    ? `https://graph.facebook.com/v27.0/${storeRow!.instagram_account_id}/messages`
    : "https://graph.instagram.com/v27.0/me/messages";

  const metaBody: Record<string, unknown> = senderAction
    ? {
        recipient: { id: recipientIgsid },
        sender_action: senderAction,
      }
    : {
        recipient: { id: recipientIgsid },
        message: { text: messageText },
        messaging_type: messagingType,
      };
  if (!senderAction && tag) {
    metaBody.tag = tag;
  }

  let metaResp: Response;
  let metaJson: Record<string, unknown> = {};
  try {
    metaResp = await fetch(graphUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${decryptedToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(metaBody),
    });
    metaJson = (await metaResp.json().catch(() => ({}))) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: "META_NETWORK_ERROR" }, 502);
  }

  if (metaResp.ok) {
    return jsonResponse({
      ok: true,
      message_id: typeof metaJson.message_id === "string" ? metaJson.message_id : null,
    });
  }

  const metaErr = (metaJson.error ?? {}) as Record<string, unknown>;
  const metaCode = typeof metaErr.code === "number" ? metaErr.code : null;
  const metaSubcode = typeof metaErr.error_subcode === "number" ? metaErr.error_subcode : null;
  const metaMessage =
    typeof metaErr.message === "string" ? metaErr.message : "Instagram Graph API error";

  // Handle revoked / expired token (OAuthException code 190) without flipping stores.ai_enabled
  if (metaCode === 190) {
    await supabase.from("store_tokens").delete().eq("store_id", storeId);
    await supabase.from("stores").update({ token_expires_at: null }).eq("id", storeId);
    await supabase.from("notifications").insert({
      store_id: storeId,
      type: "token_expiring",
      payload: {
        reason: "instagram_token_revoked_or_expired",
        meta_error_code: metaCode,
        meta_error_subcode: metaSubcode,
      },
    });

    return jsonResponse(
      { ok: false, error: "INSTAGRAM_TOKEN_REVOKED", meta_code: 190 },
      401,
    );
  }

  return jsonResponse(
    {
      ok: false,
      error: "INSTAGRAM_API_ERROR",
      upstream_status: metaResp.status,
      meta_code: metaCode,
      meta_message: metaMessage,
    },
    metaResp.status >= 400 && metaResp.status < 500 ? 400 : 502,
  );
});
