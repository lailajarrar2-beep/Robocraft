import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

interface OrderEmailRequest {
  mode?: "test" | "order";
  order_id?: string;
  override_email?: string;
  orders_url?: string;
}

const ORDERS_URL = "https://dokkan-ai-jo.web.app/orders";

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

function jsonResponse(
  req: Request,
  body: Record<string, unknown>,
  status = 200
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json",
    },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: getCorsHeaders(req) });
  }

  if (req.method !== "POST") {
    return jsonResponse(req, { ok: false, error: "METHOD_NOT_ALLOWED" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const n8nOrderEmailUrl = (
    Deno.env.get("N8N_ORDER_EMAIL_WEBHOOK_URL") ?? ""
  ).trim();
  const n8nSecret = (Deno.env.get("N8N_ADVISOR_SECRET") ?? "").trim();

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(req, { ok: false, error: "SERVER_MISCONFIGURED" }, 500);
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  const bearerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";

  if (!bearerToken) {
    return jsonResponse(req, { ok: false, error: "UNAUTHORIZED" }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userErr } = await adminClient.auth.getUser(
    bearerToken
  );
  if (userErr || !userData?.user?.id) {
    return jsonResponse(req, { ok: false, error: "UNAUTHORIZED" }, 401);
  }

  const { data: memberRow, error: memberErr } = await adminClient
    .from("users")
    .select("store_id")
    .eq("id", userData.user.id)
    .maybeSingle();

  if (memberErr || !memberRow?.store_id) {
    return jsonResponse(req, { ok: false, error: "STORE_NOT_FOUND" }, 403);
  }

  const storeId = String(memberRow.store_id);

  let payload: OrderEmailRequest = {};
  try {
    payload = (await req.json()) as OrderEmailRequest;
  } catch {
    return jsonResponse(req, { ok: false, error: "INVALID_JSON" }, 400);
  }

  const mode = payload.mode === "order" ? "order" : "test";

  const { data: storeRow, error: storeErr } = await adminClient
    .from("stores")
    .select("id, name, notification_email, email_notifications_enabled")
    .eq("id", storeId)
    .maybeSingle();

  if (storeErr || !storeRow) {
    return jsonResponse(req, { ok: false, error: "STORE_NOT_FOUND" }, 404);
  }

  const targetEmail = (
    mode === "test"
      ? payload.override_email?.trim() || storeRow.notification_email || ""
      : storeRow.notification_email || ""
  ).trim();

  if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
    return jsonResponse(
      req,
      {
        ok: false,
        error: "INVALID_NOTIFICATION_EMAIL",
        message: "يرجى إدخال بريد إلكتروني صحيح لاستلام الإشعارات.",
      },
      400
    );
  }

  if (mode === "order" && storeRow.email_notifications_enabled === false) {
    return jsonResponse(req, {
      ok: true,
      skipped: true,
      reason: "EMAIL_NOTIFICATIONS_DISABLED",
    });
  }

  let webhookBody: Record<string, unknown> = {
    is_test: mode === "test",
    to_email: targetEmail,
    store_name: storeRow.name || "دكان AI",
    orders_url: ORDERS_URL,
    order_number: "ORD-TEST-01",
    customer_name: "عميل تجريبي",
    customer_phone: "+962 79 000 0000",
    customer_city: "عمّان",
    total: 25.0,
    items: [
      {
        product_name: "منتج تجريبي — التحقق من إشعارات البريد",
        quantity: 1,
        unit_price: 25.0,
      },
    ],
  };

  if (mode === "order" && payload.order_id) {
    const { data: orderRow, error: orderErr } = await adminClient
      .from("orders")
      .select(
        `
        id,
        order_number,
        total,
        customers ( name, phone, address ),
        order_items (
          quantity,
          unit_price,
          products ( name )
        )
      `
      )
      .eq("id", payload.order_id)
      .eq("store_id", storeId)
      .maybeSingle();

    if (orderErr || !orderRow) {
      return jsonResponse(req, { ok: false, error: "ORDER_NOT_FOUND" }, 404);
    }

    const customer = Array.isArray(orderRow.customers)
      ? orderRow.customers[0]
      : (orderRow.customers as {
          name?: string | null;
          phone?: string | null;
          address?: string | null;
        } | null);

    const rawItems = Array.isArray(orderRow.order_items)
      ? orderRow.order_items
      : [];
    const mappedItems = rawItems.map((it) => {
      const prod = Array.isArray(it.products)
        ? it.products[0]
        : (it.products as { name?: string | null } | null);
      return {
        product_name: prod?.name || "منتج",
        quantity: Number(it.quantity ?? 1),
        unit_price: Number(it.unit_price ?? 0),
      };
    });

    webhookBody = {
      is_test: false,
      to_email: targetEmail,
      store_name: storeRow.name || "دكان AI",
      orders_url: ORDERS_URL,
      order_number: `ORD-${orderRow.order_number}`,
      customer_name: customer?.name || "عميل إنستغرام",
      customer_phone: customer?.phone || "—",
      customer_city: customer?.address || "—",
      total: Number(orderRow.total ?? 0),
      items: mappedItems,
    };
  }

  if (!n8nOrderEmailUrl) {
    return jsonResponse(
      req,
      {
        ok: false,
        error: "EMAIL_WEBHOOK_NOT_CONFIGURED",
        message:
          "تم حفظ إعدادات البريد الإلكتروني، لكن يلزم ربط حساب Gmail (OAuth2) في سير عمل n8n «Matjari - Order Email Alerts» وتفعيل N8N_ORDER_EMAIL_WEBHOOK_URL في Supabase لتفعيل الإرسال الفعلي.",
      },
      503
    );
  }

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (n8nSecret) {
      headers["x-matjari-secret"] = n8nSecret;
    }

    const resp = await fetch(n8nOrderEmailUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(webhookBody),
      signal: AbortSignal.timeout(20000),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      console.error(
        "[send-order-email] n8n delivery failed:",
        resp.status,
        errText.slice(0, 300)
      );
      return jsonResponse(
        req,
        {
          ok: false,
          error: "N8N_EMAIL_DELIVERY_FAILED",
          upstream_status: resp.status,
          message:
            "تعذّر إرسال البريد الإلكتروني عبر n8n — تأكد من ربط حساب Gmail OAuth2 وتفعيل سير عمل «Matjari - Order Email Alerts».",
        },
        502
      );
    }

    const resultJson = await resp.json().catch(() => ({ ok: true }));
    return jsonResponse(req, {
      ok: true,
      sent_to: targetEmail,
      mode,
      n8n: resultJson,
    });
  } catch (err) {
    console.error("[send-order-email] n8n network error:", err);
    return jsonResponse(
      req,
      {
        ok: false,
        error: "N8N_NETWORK_ERROR",
        message: "تعذّر الاتصال بخادم إرسال البريد حالياً.",
      },
      504
    );
  }
});
