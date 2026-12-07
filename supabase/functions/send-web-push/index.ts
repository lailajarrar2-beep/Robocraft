import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

interface SendPushRequest {
  mode?: "test" | "order" | "message" | "custom";
  store_id?: string;
  title?: string;
  body?: string;
  route?: string;
  tag?: string;
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-push-trigger-secret, x-internal-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
    },
  });
}

function timingSafeStrEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "METHOD_NOT_ALLOWED" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const vapidPublicKey = (Deno.env.get("VAPID_PUBLIC_KEY") ?? "").trim();
  const vapidPrivateKey = (Deno.env.get("VAPID_PRIVATE_KEY") ?? "").trim();
  const vapidSubject = (
    Deno.env.get("VAPID_SUBJECT") ?? "mailto:support@dokkan-ai.app"
  ).trim();
  const pushTriggerSecret = (Deno.env.get("PUSH_TRIGGER_SECRET") ?? "").trim();
  const internalProxySecret = (
    Deno.env.get("INTERNAL_PROXY_SECRET") ?? ""
  ).trim();

  if (!supabaseUrl || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey) {
    return jsonResponse({ ok: false, error: "VAPID_NOT_CONFIGURED" }, 500);
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  const apiKeyHeader = (req.headers.get("apikey") ?? "").trim();
  const triggerHeader = (req.headers.get("X-Push-Trigger-Secret") ?? "").trim();
  const internalHeader = (req.headers.get("X-Internal-Secret") ?? "").trim();
  const bearerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Path A: Backend / n8n / service_role caller
  let isBackendCaller =
    timingSafeStrEqual(triggerHeader, pushTriggerSecret) ||
    timingSafeStrEqual(internalHeader, internalProxySecret) ||
    timingSafeStrEqual(bearerToken, serviceRoleKey) ||
    timingSafeStrEqual(apiKeyHeader, serviceRoleKey);

  if (!isBackendCaller && (bearerToken || apiKeyHeader)) {
    // Support project-scoped service_role / sb_secret_* keys (e.g., n8n SOPBASE credential)
    for (const candidate of [bearerToken, apiKeyHeader].filter(Boolean)) {
      try {
        const hdrs: Record<string, string> = { apikey: candidate };
        if (!candidate.startsWith("sb_secret_")) {
          hdrs.Authorization = `Bearer ${candidate}`;
        }
        const check = await fetch(
          `${supabaseUrl}/rest/v1/store_tokens?select=store_id&limit=0`,
          { method: "GET", headers: hdrs }
        );
        if (check.ok) {
          isBackendCaller = true;
          break;
        }
      } catch {
        // ignore
      }
    }
  }

  let payload: SendPushRequest = {};
  try {
    payload = (await req.json()) as SendPushRequest;
  } catch {
    return jsonResponse({ ok: false, error: "INVALID_JSON" }, 400);
  }

  let resolvedStoreId = (payload.store_id ?? "").trim();

  // Path B: Authenticated Merchant Dashboard user JWT
  if (!isBackendCaller) {
    if (!bearerToken) {
      return jsonResponse({ ok: false, error: "UNAUTHORIZED" }, 401);
    }
    const { data: userData, error: userErr } = await adminClient.auth.getUser(
      bearerToken
    );
    if (userErr || !userData?.user?.id) {
      return jsonResponse({ ok: false, error: "UNAUTHORIZED" }, 401);
    }
    const { data: memberRow, error: memberErr } = await adminClient
      .from("users")
      .select("store_id")
      .eq("id", userData.user.id)
      .maybeSingle();

    if (memberErr || !memberRow?.store_id) {
      return jsonResponse({ ok: false, error: "FORBIDDEN_STORE_ACCESS" }, 403);
    }
    resolvedStoreId = String(memberRow.store_id);
  }

  if (!resolvedStoreId) {
    return jsonResponse({ ok: false, error: "MISSING_STORE_ID" }, 400);
  }

  const { data: subs, error: subsErr } = await adminClient
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("store_id", resolvedStoreId);

  if (subsErr) {
    return jsonResponse(
      { ok: false, error: "DB_ERROR", details: subsErr.message },
      500
    );
  }

  if (!subs || subs.length === 0) {
    return jsonResponse({
      ok: true,
      sent: 0,
      failed: 0,
      pruned: 0,
      reason: "NO_SUBSCRIPTIONS",
    });
  }

  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

  const isTest = payload.mode === "test";
  const notifPayload = JSON.stringify({
    title:
      payload.title ||
      (isTest ? "إشعار تجريبي — دكان AI" : "تنبيه جديد — دكان AI"),
    body:
      payload.body ||
      (isTest
        ? "إشعارات الخلفية مفعّلة بنجاح وستصلك حتى عند إغلاق التطبيق!"
        : "لديك تحديث جديد في متجرك."),
    route:
      payload.route ||
      (payload.mode === "message"
        ? "/inbox"
        : payload.mode === "order"
          ? "/orders"
          : "/orders"),
    tag: payload.tag || `dokkan-push-${Date.now()}`,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
  });

  let sent = 0;
  let failed = 0;
  const expiredIds: string[] = [];

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          notifPayload,
          { TTL: 3600 }
        );
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          expiredIds.push(String(sub.id));
        }
      }
    })
  );

  if (expiredIds.length > 0) {
    await adminClient
      .from("push_subscriptions")
      .delete()
      .in("id", expiredIds);
  }

  return jsonResponse({
    ok: true,
    sent,
    failed,
    pruned: expiredIds.length,
  });
});
