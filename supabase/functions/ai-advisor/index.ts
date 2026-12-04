import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

type AdvisorMode = "chat" | "daily_advice";

interface HistoryMessage {
  role: "user" | "assistant";
  content: string;
}

interface AdvisorRequestBody {
  mode?: unknown;
  question?: unknown;
  history?: unknown;
}

interface FinancialSnapshot {
  store_id: string;
  generated_at: string;
  total_revenue: number;
  total_cogs: number;
  net_profit: number;
  profit_margin_pct: number;
  orders_count: number;
  confirmed_orders_count: number;
  cancelled_orders_count: number;
  avg_order_value: number;
  today_revenue: number;
  today_profit: number;
  today_orders_count: number;
  top_profitable_products: Array<Record<string, unknown>>;
  low_stock_products: Array<Record<string, unknown>>;
  sales_by_city: Array<Record<string, unknown>>;
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function getAmmanDateIso(): string {
  // en-CA formats deterministically as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Amman",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function sanitizeHistory(raw: unknown): HistoryMessage[] {
  if (!Array.isArray(raw)) return [];

  const cleaned: HistoryMessage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const role = (item as Record<string, unknown>).role;
    const content = (item as Record<string, unknown>).content;
    if (
      (role === "user" || role === "assistant") &&
      typeof content === "string" &&
      content.trim().length > 0
    ) {
      cleaned.push({
        role,
        content: content.trim().slice(0, 1200),
      });
    }
  }

  return cleaned.slice(-6);
}

function extractJsonObject(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    const cleaned = trimmed
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    try {
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

Deno.serve(async (req: Request): Promise<Response> => {
  // 1. CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return jsonResponse(
      { error: "METHOD_NOT_ALLOWED", message: "يُسمح فقط بطلبات POST." },
      405
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse(
      {
        error: "SERVER_MISCONFIGURED",
        message: "إعدادات خادم Supabase غير مكتملة.",
      },
      500
    );
  }

  // 2. Zero-Trust JWT Validation
  const authHeader = req.headers.get("Authorization") ?? "";
  const bearerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : "";

  if (!bearerToken) {
    return jsonResponse(
      { error: "UNAUTHORIZED", message: "يرجى تسجيل الدخول للمتابعة." },
      401
    );
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data: userData, error: userErr } = await userClient.auth.getUser(
    bearerToken
  );
  if (userErr || !userData?.user?.id) {
    return jsonResponse(
      { error: "UNAUTHORIZED", message: "جلسة تسجيل الدخول غير صالحة أو منتهية." },
      401
    );
  }

  // Resolve store_id strictly server-side (never trust client body store_id)
  const { data: resolvedStoreId, error: storeErr } = await userClient.rpc(
    "get_my_store_id"
  );
  if (storeErr || !resolvedStoreId || typeof resolvedStoreId !== "string") {
    return jsonResponse(
      {
        error: "FORBIDDEN",
        message: "لا يوجد متجر مرتبط بحسابك الحالي.",
      },
      403
    );
  }
  const storeId = resolvedStoreId;

  // 3. Parse & validate request body
  let body: AdvisorRequestBody;
  try {
    body = (await req.json()) as AdvisorRequestBody;
  } catch {
    return jsonResponse(
      { error: "INVALID_JSON", message: "صيغة الطلب غير صالحة." },
      400
    );
  }

  const mode: AdvisorMode | null =
    body.mode === "chat" || body.mode === "daily_advice" ? body.mode : null;
  if (!mode) {
    return jsonResponse(
      {
        error: "INVALID_MODE",
        message: 'يجب تحديد الوضع "chat" أو "daily_advice".',
      },
      400
    );
  }

  const question =
    typeof body.question === "string" ? body.question.trim() : "";
  if (mode === "chat") {
    if (!question) {
      return jsonResponse(
        { error: "EMPTY_QUESTION", message: "يرجى كتابة سؤالك أولاً." },
        400
      );
    }
    if (question.length > 1000) {
      return jsonResponse(
        {
          error: "QUESTION_TOO_LONG",
          message: "الحد الأقصى لطول السؤال هو 1000 حرف.",
        },
        400
      );
    }
  }

  const trimmedHistory = sanitizeHistory(body.history);

  // 4. Fetch authoritative PostgreSQL financial snapshot + product count
  const [snapshotRes, productsCountRes] = await Promise.all([
    userClient.rpc("get_store_financial_snapshot", { p_store_id: storeId }),
    userClient
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("store_id", storeId),
  ]);

  if (snapshotRes.error || !snapshotRes.data) {
    return jsonResponse(
      {
        error: "SNAPSHOT_FAILED",
        message: "تعذّر قراءة البيانات المالية للمتجر.",
      },
      500
    );
  }

  const snapshot = snapshotRes.data as FinancialSnapshot;
  const productsCount = productsCountRes.count ?? 0;
  const ordersCount = Number(snapshot.orders_count ?? 0);

  // 5. Empty-Store Short-Circuit (grounded onboarding without calling n8n)
  if (productsCount === 0 && ordersCount === 0) {
    const insightDate = getAmmanDateIso();
    if (mode === "daily_advice") {
      return jsonResponse({
        success: true,
        onboarding: true,
        insight: {
          financial_tip:
            "ابدأ بإضافة منتجاتك في صفحة المنتجات مع تحديد سعر الشراء وسعر البيع لكل قطعة ليحسب متجري صافي الربح وهامش الربح تلقائياً.",
          marketing_tip:
            "فعّل منتجاتك في بوت إنستغرام وأضف وصفاً واضحاً لكل منتج لتحويل استفسارات الرسائل المباشرة إلى طلبات مؤكدة.",
          alert_tip:
            "متجرك لا يحتوي على منتجات أو طلبات بعد؛ ستتحدث التوصيات تلقائياً فور إضافة أول منتج وتسجيل أول طلب.",
          insight_date: insightDate,
        },
      });
    }

    return jsonResponse({
      success: true,
      onboarding: true,
      reply:
        "متجرك ما زال جديداً ولا يحتوي على منتجات أو طلبات مسجّلة حتى الآن.\n\nللبدء والحصول على تحليل مالي وتسويقي دقيق:\n1. أضف منتجاتك من صفحة (المنتجات) مع إدخال سعر الشراء وسعر البيع بالدينار الأردني.\n2. فعّل المنتجات للرد التلقائي عبر رسائل إنستغرام.\n3. فور تسجيل أول طلباتك، سأحسب لك صافي الربح وأعلى المنتجات ربحية وأقترح عليك أفضل الحملات التسويقية.",
      used_snapshot_at: snapshot.generated_at ?? new Date().toISOString(),
    });
  }

  // 6. Read protected n8n secrets (server-side only)
  const n8nWebhookUrl = (Deno.env.get("N8N_ADVISOR_WEBHOOK_URL") ?? "").trim();
  const n8nSecret = (Deno.env.get("N8N_ADVISOR_SECRET") ?? "").trim();

  if (!n8nWebhookUrl) {
    return jsonResponse(
      {
        error: "N8N_NOT_CONFIGURED",
        message:
          "لم يتم إعداد رابط خادم المستشار الذكي (N8N_ADVISOR_WEBHOOK_URL) في أسرار Supabase Edge Functions بعد.",
        snapshot,
      },
      503
    );
  }

  // 7. Forward server-to-server POST to n8n (50s timeout)
  let n8nRaw: unknown;
  try {
    const n8nHeaders: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (n8nSecret) {
      n8nHeaders["x-matjari-secret"] = n8nSecret;
    }

    const n8nResp = await fetch(n8nWebhookUrl, {
      method: "POST",
      headers: n8nHeaders,
      body: JSON.stringify({
        store_id: storeId,
        mode,
        question: mode === "chat" ? question : "",
        history: trimmedHistory,
        financial_snapshot: snapshot,
      }),
      signal: AbortSignal.timeout(50000),
    });

    const respText = await n8nResp.text();
    if (!n8nResp.ok) {
      return jsonResponse(
        {
          error: "N8N_UPSTREAM_ERROR",
          message: `تعذّر إتمام التحليل من خادم الذكاء الاصطناعي (${n8nResp.status}).`,
        },
        502
      );
    }

    n8nRaw = extractJsonObject(respText) ?? respText;
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    return jsonResponse(
      {
        error: isTimeout ? "N8N_TIMEOUT" : "N8N_NETWORK_ERROR",
        message: isTimeout
          ? "استغرق التحليل وقتاً أطول من المعتاد. يرجى المحاولة مرة أخرى."
          : "تعذّر الاتصال بخادم المستشار الذكي حالياً.",
      },
      504
    );
  }

  const parsed = extractJsonObject(n8nRaw);

  // 8. Handle mode-specific output & persistence
  if (mode === "daily_advice") {
    const financialTip =
      typeof parsed?.financial_tip === "string"
        ? parsed.financial_tip.trim()
        : "";
    const marketingTip =
      typeof parsed?.marketing_tip === "string"
        ? parsed.marketing_tip.trim()
        : "";
    const alertTip =
      typeof parsed?.alert_tip === "string" && parsed.alert_tip.trim().length > 0
        ? parsed.alert_tip.trim()
        : null;

    if (!financialTip && !marketingTip) {
      return jsonResponse(
        {
          error: "INVALID_N8N_RESPONSE",
          message: "استجابة المستشار اليومي غير مكتملة.",
        },
        502
      );
    }

    const insightDate = getAmmanDateIso();

    const { error: upsertErr } = await userClient.from("daily_insights").upsert(
      {
        store_id: storeId,
        insight_date: insightDate,
        financial_tip: financialTip,
        marketing_tip: marketingTip,
        alert_tip: alertTip,
        snapshot,
      },
      { onConflict: "store_id,insight_date" }
    );

    if (upsertErr) {
      console.error("Failed to upsert daily_insights:", upsertErr.message);
    }

    return jsonResponse({
      success: true,
      insight: {
        financial_tip: financialTip,
        marketing_tip: marketingTip,
        alert_tip: alertTip,
        insight_date: insightDate,
      },
    });
  }

  // mode === "chat"
  const reply =
    typeof parsed?.reply === "string"
      ? parsed.reply.trim()
      : typeof parsed?.output === "string"
        ? parsed.output.trim()
        : typeof n8nRaw === "string"
          ? n8nRaw.trim()
          : "";

  if (!reply) {
    return jsonResponse(
      {
        error: "INVALID_N8N_RESPONSE",
        message: "لم يصل رد نصي من المستشار الذكي.",
      },
      502
    );
  }

  return jsonResponse({
    success: true,
    reply,
    used_snapshot_at: snapshot.generated_at ?? new Date().toISOString(),
  });
});
