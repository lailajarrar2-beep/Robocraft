import { createClient } from "npm:@supabase/supabase-js@2";
import { decryptToken, timingSafeEqual } from "../_shared/crypto.ts";

interface SendDmRequest {
  store_id: string;
  recipient_igsid: string;
  conversation_id?: string;
  message?: string;
  action?: "typing_on" | "typing_off" | "mark_seen";
  messaging_type?: "RESPONSE" | "MESSAGE_TAG";
  tag?: "HUMAN_AGENT";
  save_message?: boolean;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_ORIGINS = new Set<string>([
  "https://dokkan-ai-jo.web.app",
  "https://dokkan-ai-jo.firebaseapp.com",
  "http://localhost:5173",
  "http://localhost:4173",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:4173",
]);

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = (req.headers.get("Origin") ?? "").trim();
  const allowOrigin = ALLOWED_ORIGINS.has(origin)
    ? origin
    : "https://dokkan-ai-jo.web.app";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

Deno.serve(async (req: Request): Promise<Response> => {
  const corsHeaders = getCorsHeaders(req);
  const jsonResponse = (
    body: Record<string, unknown>,
    status = 200,
  ): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
      },
    });

  // Handle CORS preflight requests from the Merchant Dashboard browser app
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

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

  // Extract credentials from headers
  const authHeader = req.headers.get("Authorization") ?? "";
  const apiKeyHeader = (req.headers.get("apikey") ?? "").trim();
  const bearerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";
  const callerSecret = bearerToken || apiKeyHeader;
  if (!callerSecret) {
    return jsonResponse({ ok: false, error: "UNAUTHORIZED" }, 401);
  }

  // -------------------------------------------------------------------------
  // PATH A (n8n / Backend): INTERNAL_PROXY_SECRET, service_role, or sb_secret_*
  // -------------------------------------------------------------------------
  const matchesInternal =
    internalProxySecret.length > 0 &&
    (timingSafeEqual(callerSecret, internalProxySecret) ||
      (apiKeyHeader.length > 0 && timingSafeEqual(apiKeyHeader, internalProxySecret)));
  const matchesServiceRole =
    serviceRoleKey.length > 0 &&
    (timingSafeEqual(callerSecret, serviceRoleKey) ||
      (apiKeyHeader.length > 0 && timingSafeEqual(apiKeyHeader, serviceRoleKey)));

  // Also verify project-scoped legacy service_role JWTs or sb_secret_* keys via PostgREST
  // against the service_role-only `store_tokens` table (anon/authenticated have no SELECT grant).
  let verifiedProjectServiceRole = false;
  if (!matchesInternal && !matchesServiceRole) {
    const candidates = [callerSecret];
    if (apiKeyHeader && apiKeyHeader !== callerSecret && apiKeyHeader.startsWith("sb_secret_")) {
      candidates.push(apiKeyHeader);
    }
    for (const candidate of candidates) {
      try {
        const checkHeaders: Record<string, string> = { apikey: candidate };
        if (!candidate.startsWith("sb_secret_")) {
          checkHeaders.Authorization = `Bearer ${candidate}`;
        }
        const checkResp = await fetch(`${supabaseUrl}/rest/v1/store_tokens?select=store_id&limit=0`, {
          method: "GET",
          headers: checkHeaders,
        });
        if (checkResp.ok) {
          verifiedProjectServiceRole = true;
          break;
        }
      } catch {
        verifiedProjectServiceRole = false;
      }
    }
  }

  const isBackendCaller = matchesInternal || matchesServiceRole || verifiedProjectServiceRole;

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // -------------------------------------------------------------------------
  // PATH B (Merchant Dashboard): Authenticated Supabase User JWT
  // -------------------------------------------------------------------------
  let authenticatedUserId: string | null = null;
  if (!isBackendCaller) {
    if (!bearerToken) {
      return jsonResponse({ ok: false, error: "FORBIDDEN" }, 403);
    }
    const { data: userData, error: userError } = await supabase.auth.getUser(bearerToken);
    if (userError || !userData?.user?.id) {
      return jsonResponse({ ok: false, error: "UNAUTHORIZED" }, 401);
    }
    authenticatedUserId = userData.user.id;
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
  const conversationIdInput =
    typeof payload?.conversation_id === "string" ? payload.conversation_id.trim() : "";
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

  if (conversationIdInput && !UUID_REGEX.test(conversationIdInput)) {
    return jsonResponse({ ok: false, error: "INVALID_CONVERSATION_ID" }, 400);
  }

  // For Path B (Merchant Dashboard), verify user owns store_id AND recipient belongs to that store
  let resolvedConversationId: string | null = conversationIdInput || null;
  if (authenticatedUserId) {
    const { data: membership, error: membershipError } = await supabase
      .from("users")
      .select("store_id, role")
      .eq("id", authenticatedUserId)
      .eq("store_id", storeId)
      .maybeSingle();

    if (membershipError) {
      return jsonResponse({ ok: false, error: "DATABASE_ERROR" }, 500);
    }
    if (!membership) {
      return jsonResponse({ ok: false, error: "FORBIDDEN_STORE_ACCESS" }, 403);
    }

    // Verify target customer / conversation belongs to this store
    const { data: customerRow, error: customerError } = await supabase
      .from("customers")
      .select("id")
      .eq("store_id", storeId)
      .eq("external_id", recipientIgsid)
      .maybeSingle();

    if (customerError) {
      return jsonResponse({ ok: false, error: "DATABASE_ERROR" }, 500);
    }
    if (!customerRow) {
      return jsonResponse({ ok: false, error: "RECIPIENT_NOT_FOUND_IN_STORE" }, 404);
    }

    if (resolvedConversationId) {
      const { data: convRow, error: convError } = await supabase
        .from("conversations")
        .select("id")
        .eq("id", resolvedConversationId)
        .eq("store_id", storeId)
        .eq("customer_id", customerRow.id)
        .maybeSingle();

      if (convError) {
        return jsonResponse({ ok: false, error: "DATABASE_ERROR" }, 500);
      }
      if (!convRow) {
        return jsonResponse({ ok: false, error: "CONVERSATION_NOT_FOUND_IN_STORE" }, 404);
      }
    } else {
      const { data: latestConv } = await supabase
        .from("conversations")
        .select("id")
        .eq("store_id", storeId)
        .eq("customer_id", customerRow.id)
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle();
      resolvedConversationId = latestConv?.id ?? null;
    }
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
  const igAccountId = (storeRow?.instagram_account_id ?? "").trim();
  if (isFacebookPageToken && !/^\d+$/.test(igAccountId)) {
    return jsonResponse({ ok: false, error: "INVALID_INSTAGRAM_ACCOUNT_ID" }, 400);
  }

  const graphUrl = isFacebookPageToken
    ? `https://graph.facebook.com/v27.0/${igAccountId}/messages`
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
    const metaMessageId = typeof metaJson.message_id === "string" ? metaJson.message_id : null;
    let savedMessageId: string | null = null;
    let dbSaved: boolean | undefined;
    let dbError: string | undefined;

    // For Path B (Merchant Dashboard manual reply), persist outbound message in `messages`
    const shouldSaveMessage =
      Boolean(authenticatedUserId) &&
      !senderAction &&
      messageText.length > 0 &&
      payload.save_message !== false &&
      Boolean(resolvedConversationId);

    if (shouldSaveMessage && resolvedConversationId) {
      const nowIso = new Date().toISOString();
      const { data: insertedMsg, error: insertError } = await supabase
        .from("messages")
        .insert({
          store_id: storeId,
          conversation_id: resolvedConversationId,
          sender: "human",
          msg_type: "text",
          body: messageText,
          external_mid: metaMessageId,
        })
        .select("id")
        .maybeSingle();

      if (insertError) {
        console.error("[instagram-send-dm] Failed to insert manual reply into messages:", insertError);
        dbSaved = false;
        dbError = "MESSAGE_INSERT_FAILED";
      } else {
        savedMessageId = insertedMsg?.id ?? null;

        const { error: convUpdateError } = await supabase
          .from("conversations")
          .update({ last_message_at: nowIso })
          .eq("id", resolvedConversationId)
          .eq("store_id", storeId);

        if (convUpdateError) {
          console.error(
            "[instagram-send-dm] Failed to update conversations.last_message_at:",
            convUpdateError,
          );
          dbSaved = false;
          dbError = "CONVERSATION_UPDATE_FAILED";
        } else {
          dbSaved = true;
        }
      }
    }

    return jsonResponse({
      ok: true,
      message_id: metaMessageId,
      ...(savedMessageId ? { saved_message_id: savedMessageId } : {}),
      ...(dbSaved !== undefined ? { db_saved: dbSaved } : {}),
      ...(dbError ? { db_error: dbError } : {}),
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
