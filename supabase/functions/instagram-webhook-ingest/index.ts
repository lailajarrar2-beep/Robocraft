import { createClient } from "npm:@supabase/supabase-js@2";
import { timingSafeEqual } from "../_shared/crypto.ts";

interface NormalizedWebhookEvent {
  store_id: string;
  instagram_account_id: string;
  sender_igsid: string;
  mid: string;
  timestamp: number | null;
  message: Record<string, unknown> | null;
  postback: Record<string, unknown> | null;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function verifyMetaSignature(
  rawBody: Uint8Array,
  signatureHeader: string,
  appSecret: string,
): Promise<boolean> {
  if (!signatureHeader.startsWith("sha256=")) {
    return false;
  }
  const providedHex = signatureHeader.slice("sha256=".length).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(providedHex)) {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuffer = await crypto.subtle.sign("HMAC", key, rawBody);
  const expectedHex = toHex(new Uint8Array(sigBuffer));
  return timingSafeEqual(providedHex, expectedHex);
}

async function forwardToN8n(
  events: NormalizedWebhookEvent[],
  n8nWebhookUrl: string,
  internalSecret: string,
): Promise<void> {
  for (const evt of events) {
    try {
      await fetch(n8nWebhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Internal-Secret": internalSecret,
        },
        body: JSON.stringify(evt),
      });
    } catch (err) {
      console.error("Failed forwarding webhook event to n8n:", evt.mid, err);
    }
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  // 1. Meta Webhook Verification Challenge (GET)
  if (req.method === "GET") {
    const verifyToken = Deno.env.get("WEBHOOK_VERIFY_TOKEN") ?? "";
    if (!verifyToken) {
      return new Response("Server misconfigured", { status: 500 });
    }

    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode") ?? "";
    const token = url.searchParams.get("hub.verify_token") ?? "";
    const challenge = url.searchParams.get("hub.challenge") ?? "";

    if (mode === "subscribe" && timingSafeEqual(token, verifyToken)) {
      return new Response(challenge, {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      });
    }
    return new Response("Forbidden", { status: 403 });
  }

  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const metaAppSecret = Deno.env.get("META_APP_SECRET") ?? "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const n8nWebhookUrl = Deno.env.get("N8N_WEBHOOK_URL") ?? "";
  const internalProxySecret = Deno.env.get("INTERNAL_PROXY_SECRET") ?? "";

  if (!metaAppSecret || !supabaseUrl || !serviceRoleKey) {
    return new Response("Server misconfigured", { status: 500 });
  }

  // 2. Verify raw-body X-Hub-Signature-256 BEFORE parsing JSON
  const rawBytes = new Uint8Array(await req.arrayBuffer());
  const sigHeader = req.headers.get("X-Hub-Signature-256") ?? "";
  const sigValid = await verifyMetaSignature(rawBytes, sigHeader, metaAppSecret);
  if (!sigValid) {
    return new Response("Unauthorized", { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(decoder.decode(rawBytes)) as Record<string, unknown>;
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  const entries = Array.isArray(body.entry) ? body.entry : [];
  if (entries.length === 0) {
    return new Response("EVENT_RECEIVED", { status: 200 });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const storeCache = new Map<string, string | null>();
  const toForward: NormalizedWebhookEvent[] = [];

  for (const rawEntry of entries) {
    const entry = rawEntry as Record<string, unknown>;
    const igAccountId = typeof entry?.id === "string" ? entry.id.trim() : "";
    const messagingList = Array.isArray(entry?.messaging) ? entry.messaging : [];
    if (!igAccountId || messagingList.length === 0) continue;

    // Resolve active tenant store_id by instagram_account_id
    let storeId = storeCache.get(igAccountId);
    if (storeId === undefined) {
      const { data: storeRow } = await supabase
        .from("stores")
        .select("id")
        .eq("instagram_account_id", igAccountId)
        .eq("is_active", true)
        .maybeSingle();
      storeId = storeRow?.id ?? null;
      storeCache.set(igAccountId, storeId);
    }
    if (!storeId) continue;

    for (const rawEvt of messagingList) {
      const evt = rawEvt as Record<string, unknown>;
      const sender = (evt.sender ?? {}) as Record<string, unknown>;
      const senderIgsid = typeof sender.id === "string" ? sender.id.trim() : "";
      if (!senderIgsid) continue;

      // Skip delivery/read receipts and echo messages
      if (evt.delivery || evt.read) continue;
      const messageObj = (evt.message ?? null) as Record<string, unknown> | null;
      const postbackObj = (evt.postback ?? null) as Record<string, unknown> | null;

      if (messageObj?.is_echo === true) continue;
      if (!messageObj && !postbackObj) continue;

      const timestamp = typeof evt.timestamp === "number" ? evt.timestamp : null;
      let eventId = "";
      if (messageObj && typeof messageObj.mid === "string" && messageObj.mid.trim()) {
        eventId = messageObj.mid.trim();
      } else if (postbackObj) {
        if (typeof postbackObj.mid === "string" && postbackObj.mid.trim()) {
          eventId = postbackObj.mid.trim();
        } else if (timestamp !== null) {
          eventId = `postback:${igAccountId}:${senderIgsid}:${timestamp}`;
        }
      }
      if (!eventId) continue;

      // Idempotent deduplication via public.processed_webhook_events
      const { error: dedupErr } = await supabase
        .from("processed_webhook_events")
        .insert({ event_id: eventId, store_id: storeId });

      if (dedupErr) {
        if (dedupErr.code === "23505") {
          continue; // Duplicate webhook retry; ignore cleanly
        }
        console.error("Failed inserting processed_webhook_events:", dedupErr.code);
        continue;
      }

      toForward.push({
        store_id: storeId,
        instagram_account_id: igAccountId,
        sender_igsid: senderIgsid,
        mid: eventId,
        timestamp,
        message: messageObj,
        postback: postbackObj,
      });
    }
  }

  // Dispatch asynchronously so Meta receives 200 OK well under 500ms
  if (toForward.length > 0 && n8nWebhookUrl) {
    const dispatchPromise = forwardToN8n(toForward, n8nWebhookUrl, internalProxySecret);
    const runtime = (globalThis as Record<string, unknown>).EdgeRuntime as
      | { waitUntil?: (p: Promise<unknown>) => void }
      | undefined;
    if (runtime?.waitUntil) {
      runtime.waitUntil(dispatchPromise);
    } else {
      dispatchPromise.catch((err) => console.error("Background n8n dispatch error:", err));
    }
  }

  return new Response("EVENT_RECEIVED", { status: 200 });
});
