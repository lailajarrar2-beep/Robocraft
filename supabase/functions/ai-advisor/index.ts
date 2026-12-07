import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

type AdvisorMode = "chat" | "daily_advice";
type CardType = "بضاعة راكدة" | "طلبات ملغاة" | "مخزون حرج" | "تسعير ناقص";
type CardTone = "rose" | "amber" | "emerald";
type CardStatus = "pending" | "accepted" | "dismissed";

interface DailyActionCard {
  id: string;
  type: CardType;
  tone: CardTone;
  hero_metric: string;
  hero_label: string;
  title: string;
  problem: string;
  action: string;
  cta_script?: string;
  status: CardStatus;
}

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

const VALID_CARD_TYPES = new Set<CardType>([
  "بضاعة راكدة",
  "طلبات ملغاة",
  "مخزون حرج",
  "تسعير ناقص",
]);
const LEGACY_TYPE_MAP: Record<string, CardType> = {
  "كاش مجمد": "بضاعة راكدة",
  كاش: "بضاعة راكدة",
  "فرصة ربح": "بضاعة راكدة",
  عرض: "بضاعة راكدة",
  "نزيف إلغاءات": "طلبات ملغاة",
  جودة: "طلبات ملغاة",
  مخزون: "مخزون حرج",
  "فخ هامش": "تسعير ناقص",
  سعر: "تسعير ناقص",
};
const VALID_CARD_TONES = new Set<CardTone>(["rose", "amber", "emerald"]);
const VALID_CARD_STATUSES = new Set<CardStatus>([
  "pending",
  "accepted",
  "dismissed",
]);

function scrubJargon(str: unknown): string {
  if (!str) return "";
  return String(str)
    .replace(/✨/g, "")
    .replace(/\bcost_price\b/gi, "سعر الشراء")
    .replace(/\bstock_quantity\b/gi, "الكمية بالمخزن")
    .replace(/\bCOD\b/gi, "الدفع عند الاستلام")
    .replace(/\bCPA\b/gi, "تكلفة الإعلان")
    .replace(/\bAOV\b/gi, "متوسط الطلب")
    .replace(/\bROAS\b/gi, "عائد الإعلان")
    .replace(/\bCOGS\b/gi, "تكلفة البضاعة")
    .replace(/\bSKU\b/gi, "المنتج")
    .replace(/اللقطة المالية/g, "أرقام المتجر")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeCtaScript(str: unknown): string | undefined {
  const cleaned = scrubJargon(str);
  if (!cleaned) return undefined;
  if (/(كلفتها|كلفتهما|تكلفتها|تكلفة الشراء|سعر الشراء|ربحًا|ربحاً|صافي ربح|هامش)/i.test(cleaned)) {
    return undefined;
  }
  return cleaned;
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
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      if (start !== -1 && end > start) {
        try {
          const fallback = JSON.parse(cleaned.slice(start, end + 1));
          if (fallback && typeof fallback === "object" && !Array.isArray(fallback)) {
            return fallback as Record<string, unknown>;
          }
        } catch {
          return null;
        }
      }
      return null;
    }
  }
  return null;
}

function sanitizeCards(raw: unknown): DailyActionCard[] {
  if (!Array.isArray(raw)) return [];

  const fallbackTypes: CardType[] = ["بضاعة راكدة", "طلبات ملغاة", "مخزون حرج"];
  const fallbackTones: CardTone[] = ["rose", "amber", "emerald"];

  const out: DailyActionCard[] = [];
  for (let i = 0; i < Math.min(raw.length, 3); i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;

    const rawTypeStr = scrubJargon(obj.type);
    const mappedType = (LEGACY_TYPE_MAP[rawTypeStr] ?? rawTypeStr) as CardType;
    const rawTone = String(obj.tone ?? "").trim() as CardTone;
    const rawStatus = String(obj.status ?? "pending").trim() as CardStatus;

    const type = VALID_CARD_TYPES.has(mappedType)
      ? mappedType
      : fallbackTypes[i] ?? "بضاعة راكدة";
    const heroMetric = scrubJargon(obj.hero_metric) || "—";
    const heroLabel = scrubJargon(obj.hero_label) || type;
    const title = scrubJargon(obj.title);
    const problem = scrubJargon(
      obj.problem ?? obj.bar_label ?? obj.reason ?? obj.evidence
    );
    const action = scrubJargon(obj.action);
    const ctaScript = sanitizeCtaScript(obj.cta_script);

    if (!title && !action && !problem && heroMetric === "—") continue;

    out.push({
      id: String(obj.id ?? `card_${i + 1}`).trim() || `card_${i + 1}`,
      type,
      tone: VALID_CARD_TONES.has(rawTone) ? rawTone : fallbackTones[i] ?? "amber",
      hero_metric: heroMetric,
      hero_label: heroLabel,
      title: title || "قرار سريع لمتجرك",
      problem,
      action,
      ...(ctaScript ? { cta_script: ctaScript } : {}),
      status: VALID_CARD_STATUSES.has(rawStatus) ? rawStatus : "pending",
    });
  }
  return out;
}

Deno.serve(async (req: Request): Promise<Response> => {
  const corsHeaders = getCorsHeaders(req);
  const jsonResponse = (
    body: Record<string, unknown>,
    status = 200
  ): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json; charset=utf-8",
      },
    });

  // 1. CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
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
      const onboardingCards: DailyActionCard[] = [
        {
          id: "card_1",
          type: "تسعير ناقص",
          tone: "amber",
          hero_metric: "0 منتج",
          hero_label: "بدون سعر شراء مسجّل",
          title: "أضف أسعار الشراء لمنتجاتك",
          problem: "المتجر ما فيه منتجات مسجلة بسعر شراء لحساب الربح الصافي.",
          action: "افتح صفحة المنتجات وأضف سعر الشراء والبيع لكل منتج.",
          status: "pending",
        },
        {
          id: "card_2",
          type: "بضاعة راكدة",
          tone: "emerald",
          hero_metric: "24/7",
          hero_label: "بوت إنستغرام جاهز للعمل",
          title: "فعّل الرد التلقائي على الكتالوج",
          problem: "ما في منتجات مفعّلة بالبوت للرد الفوري على الزبائن.",
          action: "فعّل خيار البوت لكل منتج عشان تتحول الرسائل لطلبات مباشرة.",
          status: "pending",
        },
        {
          id: "card_3",
          type: "مخزون حرج",
          tone: "rose",
          hero_metric: "0 د.أ",
          hero_label: "بانتظار أول مبيعة",
          title: "احسب التوصيل قبل الإعلان",
          problem: "رسوم التوصيل (2–3 د.أ) بتأكل الربح إذا التسعير مش مضبوط.",
          action: "أضف أول طلباتك واضغط «حلّل الآن» لقرارات يومية دقيقة.",
          status: "pending",
        },
      ];

      return jsonResponse({
        success: true,
        onboarding: true,
        cards: onboardingCards,
        insight: {
          financial_tip:
            "ابدأ بإضافة منتجاتك في صفحة المنتجات مع تحديد سعر الشراء وسعر البيع لكل قطعة ليحسب متجري صافي الربح وهامش الربح تلقائياً.",
          marketing_tip:
            "فعّل منتجاتك في بوت إنستغرام وأضف وصفاً واضحاً لكل منتج لتحويل استفسارات الرسائل المباشرة إلى طلبات مؤكدة.",
          alert_tip:
            "متجرك لا يحتوي على منتجات أو طلبات بعد؛ ستتحدث التوصيات تلقائياً فور إضافة أول منتج وتسجيل أول طلب.",
          cards: onboardingCards,
          insight_date: insightDate,
        },
      });
    }

    return jsonResponse({
      success: true,
      onboarding: true,
      reply:
        "متجرك ما زال جديداً ولا يحتوي على منتجات أو طلبات مسجّلة حتى الآن.\n\nللبدء والحصول على تحليل مالي وتسويقي دقيق:\n1. أضف منتجاتك من صفحة (المنتجات) مع إدخال سعر الشراء وسعر البيع بالدينار الأردني.\n2. فعّل المنتجات للرد التلقائي عبر رسائل إنستغرام.\n3. فور تسجيل أول طلباتك، سأحسب لك صافي الربح وأعلى المنتجات ربحية وأقترح عليك أفضل الحملات التسويقية.",
      structured: null,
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

  // 7. Forward server-to-server POST to n8n (50000 ms timeout)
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
    const cards = sanitizeCards(parsed?.cards);

    const financialTip =
      typeof parsed?.financial_tip === "string" &&
      parsed.financial_tip.trim().length > 0
        ? parsed.financial_tip.trim()
        : cards[0]
          ? `${cards[0].hero_metric} (${cards[0].hero_label}) — ${cards[0].action}`
          : "";

    const marketingTip =
      typeof parsed?.marketing_tip === "string" &&
      parsed.marketing_tip.trim().length > 0
        ? parsed.marketing_tip.trim()
        : cards[1]
          ? `${cards[1].title}: ${cards[1].action}`
          : "";

    const alertTip =
      typeof parsed?.alert_tip === "string" &&
      parsed.alert_tip.trim().length > 0
        ? parsed.alert_tip.trim()
        : cards[2]
          ? `${cards[2].hero_metric} — ${cards[2].problem || cards[2].title}`
          : null;

    if (cards.length === 0 && !financialTip && !marketingTip) {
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
        cards,
        snapshot,
      },
      { onConflict: "store_id,insight_date" }
    );

    if (upsertErr) {
      console.error("Failed to upsert daily_insights:", upsertErr.message);
    }

    return jsonResponse({
      success: true,
      cards,
      insight: {
        financial_tip: financialTip,
        marketing_tip: marketingTip,
        alert_tip: alertTip,
        cards,
        insight_date: insightDate,
      },
    });
  }

  // mode === "chat"
  const structured =
    parsed?.structured &&
    typeof parsed.structured === "object" &&
    !Array.isArray(parsed.structured)
      ? (parsed.structured as Record<string, unknown>)
      : null;

  const reply =
    typeof parsed?.reply === "string"
      ? parsed.reply.trim()
      : typeof parsed?.output === "string"
        ? parsed.output.trim()
        : typeof n8nRaw === "string"
          ? n8nRaw.trim()
          : "";

  if (!reply && !structured) {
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
    structured,
    used_snapshot_at: snapshot.generated_at ?? new Date().toISOString(),
  });
});
