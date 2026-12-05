import { supabase } from "../lib/supabase";
import type {
  AdvisorStructuredReply,
  DailyActionCard,
  DailyActionCardStatus,
  DailyActionCardTone,
  DailyActionCardType,
  DailyInsight,
  FinancialSnapshot,
} from "../types";

export type AdvisorMode = "chat" | "daily_advice";

export interface AdvisorHistoryItem {
  role: "user" | "assistant";
  content: string;
}

export interface AdvisorResult {
  success: boolean;
  reply?: string;
  structured?: AdvisorStructuredReply | null;
  cards?: DailyActionCard[];
  insight?: {
    financial_tip: string;
    marketing_tip: string;
    alert_tip: string | null;
    cards: DailyActionCard[];
    insight_date: string;
  };
  used_snapshot_at?: string;
  onboarding?: boolean;
  isConfigNotice?: boolean;
  errorCode?: string;
  errorMessage?: string;
}

const VALID_TYPES = new Set<DailyActionCardType>([
  "بضاعة راكدة",
  "طلبات ملغاة",
  "مخزون حرج",
  "تسعير ناقص",
]);
const LEGACY_TYPE_MAP: Record<string, DailyActionCardType> = {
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
const VALID_TONES = new Set<DailyActionCardTone>(["rose", "amber", "emerald"]);
const VALID_STATUSES = new Set<DailyActionCardStatus>([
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

function extractHeroFallback(text: string): string {
  const match = text.match(/\d+(?:[.,]\d+)?\s*(?:د\.أ|%|قطعة|طلب|طلبات|إلغاء|إلغاءات)/);
  return match ? match[0] : "—";
}

export function normalizeActionCards(raw: unknown): DailyActionCard[] {
  if (!Array.isArray(raw)) return [];
  const fallbackTypes: DailyActionCardType[] = [
    "بضاعة راكدة",
    "طلبات ملغاة",
    "مخزون حرج",
  ];
  const fallbackTones: DailyActionCardTone[] = ["rose", "amber", "emerald"];

  const out: DailyActionCard[] = [];
  for (let i = 0; i < Math.min(raw.length, 3); i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const rawTypeStr = scrubJargon(obj.type);
    const mappedType = (LEGACY_TYPE_MAP[rawTypeStr] ??
      rawTypeStr) as DailyActionCardType;
    const rawTone = String(obj.tone ?? "").trim() as DailyActionCardTone;
    const rawStatus = String(
      obj.status ?? "pending"
    ).trim() as DailyActionCardStatus;

    const type = VALID_TYPES.has(mappedType)
      ? mappedType
      : fallbackTypes[i] ?? "بضاعة راكدة";
    const title = scrubJargon(obj.title);
    const legacyEvidence = scrubJargon(obj.evidence);
    const legacyReason = scrubJargon(obj.reason);
    const problem =
      scrubJargon(obj.problem) ||
      scrubJargon(obj.bar_label) ||
      legacyReason ||
      (legacyEvidence ? legacyEvidence.split("•")[0].trim() : "");
    const action = scrubJargon(obj.action);

    const heroMetric =
      scrubJargon(obj.hero_metric) ||
      extractHeroFallback(legacyEvidence || title);
    const heroLabel = scrubJargon(obj.hero_label) || type;

    const rawScript = scrubJargon(obj.cta_script);
    const ctaScript =
      rawScript &&
      !/(كلفتها|كلفتهما|تكلفتها|تكلفة الشراء|سعر الشراء|ربحًا|ربحاً|صافي ربح|هامش)/i.test(
        rawScript
      )
        ? rawScript
        : undefined;

    if (!title && !action && !problem && heroMetric === "—") continue;

    out.push({
      id: String(obj.id ?? `card_${i + 1}`).trim() || `card_${i + 1}`,
      type,
      tone: VALID_TONES.has(rawTone) ? rawTone : fallbackTones[i] ?? "amber",
      hero_metric: heroMetric,
      hero_label: heroLabel,
      title: title || "قرار سريع لمتجرك",
      problem,
      action,
      ...(problem ? { bar_label: problem, evidence: `${heroMetric} — ${problem}` } : {}),
      ...(ctaScript ? { cta_script: ctaScript } : {}),
      status: VALID_STATUSES.has(rawStatus) ? rawStatus : "pending",
    });
  }
  return out;
}

export async function fetchFinancialSnapshot(
  storeId: string
): Promise<FinancialSnapshot | null> {
  const { data, error } = await supabase.rpc("get_store_financial_snapshot", {
    p_store_id: storeId,
  });

  if (error || !data) {
    return null;
  }

  return data as FinancialSnapshot;
}

export async function fetchTodayInsight(
  storeId: string
): Promise<DailyInsight | null> {
  const { data, error } = await supabase
    .from("daily_insights")
    .select(
      "id, store_id, insight_date, financial_tip, marketing_tip, alert_tip, cards, snapshot, created_at"
    )
    .eq("store_id", storeId)
    .order("insight_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  return {
    id: String(data.id),
    store_id: String(data.store_id),
    insight_date: String(data.insight_date ?? ""),
    financial_tip: String(data.financial_tip ?? ""),
    marketing_tip: String(data.marketing_tip ?? ""),
    alert_tip: data.alert_tip ? String(data.alert_tip) : null,
    cards: normalizeActionCards(data.cards),
    snapshot: (data.snapshot as FinancialSnapshot | null) ?? null,
    created_at: data.created_at ? String(data.created_at) : undefined,
  };
}

/**
 * Persists Accept / Dismiss / Pending status updates for the 3 daily action cards
 * inside public.daily_insights.cards (RLS-protected by store_id = get_my_store_id()).
 */
export async function updateDailyInsightCards(
  storeId: string,
  insightDate: string,
  cards: DailyActionCard[]
): Promise<boolean> {
  if (!storeId || !insightDate) return false;
  const { error } = await supabase
    .from("daily_insights")
    .update({ cards })
    .eq("store_id", storeId)
    .eq("insight_date", insightDate);

  return !error;
}

/**
 * Grounded Arabic summary + 3 fallback action cards directly from the live
 * PostgreSQL financial snapshot before the merchant triggers «حلّل الآن».
 */
export function buildSnapshotSummary(snapshot: FinancialSnapshot | null): {
  financial_tip: string;
  marketing_tip: string;
  alert_tip: string | null;
  cards: DailyActionCard[];
} {
  if (!snapshot) {
    return {
      financial_tip:
        "أضف أسعار الشراء لمنتجاتك ثم اضغط «حلّل الآن» لتوليد 3 بطاقات قرار يومية من أرقام متجرك.",
      marketing_tip:
        "اضغط «حلّل الآن» لتوليد خطة تسويقية وعروض مخصصة لمتجرك عبر رسائل إنستغرام.",
      alert_tip: null,
      cards: [
        {
          id: "card_1",
          type: "بضاعة راكدة",
          tone: "emerald",
          hero_metric: "3 قرارات",
          hero_label: "تحليل فوري لمتجرك",
          title: "شغّل التحليل الذكي الآن",
          problem: "أرقام متجرك جاهزة لفحص البضاعة الراكدة والإلغاءات والمخزون.",
          action: "اضغط «حلّل الآن» لتوليد 3 قرارات واضحة من أرقامك الحقيقية.",
          status: "pending",
        },
      ],
    };
  }

  const topProduct = snapshot.top_profitable_products[0];
  const topCity = snapshot.sales_by_city[0];
  const lowStock = snapshot.low_stock_products[0];

  const financial_tip =
    snapshot.total_revenue > 0
      ? `هامش ربحك الصافي الحالي ${snapshot.profit_margin_pct}% بصافي ربح ${snapshot.net_profit.toFixed(2)} د.أ من إيرادات ${snapshot.total_revenue.toFixed(2)} د.أ.${
          topProduct
            ? ` الأعلى ربحية هو "${topProduct.name}" بربح ${topProduct.unit_profit.toFixed(2)} د.أ للقطعة.`
            : ""
        }`
      : "لا توجد مبيعات مسجّلة حتى الآن؛ تأكد من ضبط سعر الشراء والبيع لكل منتج لقياس هامش الربح فور وصول أول طلب.";

  const marketing_tip = topProduct
    ? `ركّز عروض إنستغرام على منتج "${topProduct.name}"${
        topCity && topCity.city !== "غير محدد"
          ? ` في منطقة ${topCity.city}`
          : ""
      } مع متوسط قيمة طلب حالي ${snapshot.avg_order_value.toFixed(2)} د.أ.`
    : "أضف وصفاً واضحاً لمنتجاتك لزيادة تفاعل العملاء عبر رسائل إنستغرام المباشرة.";

  const alert_tip = lowStock
    ? `تنبيه مخزون: المنتج "${lowStock.name}" وصل إلى ${lowStock.stock_quantity} قطعة فقط.`
    : null;

  const cards: DailyActionCard[] = [
    lowStock
      ? {
          id: "card_1",
          type: "مخزون حرج",
          tone: "rose",
          hero_metric: `${lowStock.stock_quantity} قطعة`,
          hero_label: `متبقية من ${lowStock.name}`,
          title: `أوقف الإعلان على «${lowStock.name}»`,
          problem: `المتبقي بالمخزن ${lowStock.stock_quantity} قطعة فقط وقربت تخلص.`,
          action: "أوقف الإعلانات عليه فوراً واطلب دفعة توريد جديدة.",
          status: "pending",
        }
      : {
          id: "card_1",
          type: "بضاعة راكدة",
          tone: "emerald",
          hero_metric: `${snapshot.net_profit.toFixed(0)} د.أ`,
          hero_label: "صافي ربح المتجر المسجّل",
          title: "اكشف الكاش المجمد بالمخزن",
          problem: "اضغط «حلّل الآن» لمراجعة المنتجات اللي ما عليها مبيعات.",
          action: "شغّل التحليل اليومي لتحديد أسرع طريقة لتحريك البضاعة الراكدة.",
          status: "pending",
        },
    snapshot.cancelled_orders_count > 0
      ? {
          id: "card_2",
          type: "طلبات ملغاة",
          tone: "rose",
          hero_metric: `${snapshot.cancelled_orders_count} طلبات`,
          hero_label: "ملغاة وتستنزف التوصيل",
          title: "قلّل إلغاءات الدفع عند الاستلام",
          problem: `عندك ${snapshot.cancelled_orders_count} طلبات ملغاة بتخسّرك رسوم توصيل ومرتجع.`,
          action: "اتصل لتأكيد العنوان قبل الشحن أو اطلب عربون 5 د.أ عبر CliQ.",
          status: "pending",
        }
      : {
          id: "card_2",
          type: "تسعير ناقص",
          tone: "amber",
          hero_metric: `${snapshot.avg_order_value.toFixed(0)} د.أ`,
          hero_label: "متوسط قيمة الطلب الحالي",
          title: "راجع أسعار الشراء والمنافسين",
          problem: "تسجيل سعر الشراء لكل منتج يضمن حساب ربحك الصافي بدقة.",
          action: "تأكد إن كل منتجاتك عليها سعر شراء واضح في صفحة المنتجات.",
          status: "pending",
        },
    {
      id: "card_3",
      type: "بضاعة راكدة",
      tone: "emerald",
      hero_metric: topProduct
        ? `${topProduct.unit_profit.toFixed(0)} د.أ`
        : `${snapshot.orders_count} طلب`,
      hero_label: topProduct
        ? `ربح القطعة في ${topProduct.name}`
        : "جاهز للتحليل اليومي",
      title: topProduct
        ? `استخدم «${topProduct.name}» لتحريك الراكد`
        : "اضغط «حلّل الآن» لقرارات اليوم",
      problem: topProduct
        ? `هذا أقوى منتج مبيعاً عندك في ${topCity?.city || "عمّان"}.`
        : "اضغط «حلّل الآن» لقراءة الكتالوج والطلبات ورسائل الزبائن.",
      action: "اعرضه بباقة وحدة مع منتج حركته بطيئة لتحرير الكاش بسرعة.",
      status: "pending",
    },
  ];

  return { financial_tip, marketing_tip, alert_tip, cards };
}

async function parseInvokeError(
  error: unknown
): Promise<{ code: string; message: string; snapshot?: FinancialSnapshot }> {
  if (error && typeof error === "object" && "context" in error) {
    const ctx = (error as { context?: unknown }).context;
    if (ctx instanceof Response) {
      try {
        const json = (await ctx.json()) as {
          error?: string;
          message?: string;
          snapshot?: FinancialSnapshot;
        };
        return {
          code: json.error ?? `HTTP_${ctx.status}`,
          message:
            json.message ?? "تعذّر إتمام الطلب من خادم المستشار الذكي.",
          snapshot: json.snapshot,
        };
      } catch {
        return {
          code: `HTTP_${ctx.status}`,
          message: `تعذّر الاتصال بخدمة المستشار الذكي (${ctx.status}).`,
        };
      }
    }
  }

  return {
    code: "NETWORK_ERROR",
    message:
      error instanceof Error
        ? error.message
        : "تعذّر الاتصال بخدمة المستشار الذكي حالياً.",
  };
}

export async function invokeAdvisor(params: {
  mode: AdvisorMode;
  question?: string;
  history?: AdvisorHistoryItem[];
}): Promise<AdvisorResult> {
  const { data, error } = await supabase.functions.invoke("ai-advisor", {
    body: {
      mode: params.mode,
      question: params.question ?? "",
      history: (params.history ?? []).slice(-6),
    },
  });

  if (error) {
    const parsed = await parseInvokeError(error);

    if (parsed.code === "N8N_NOT_CONFIGURED") {
      const snap = parsed.snapshot ?? null;
      const summary = buildSnapshotSummary(snap);

      if (params.mode === "daily_advice") {
        return {
          success: false,
          isConfigNotice: true,
          errorCode: parsed.code,
          errorMessage: parsed.message,
          cards: summary.cards,
          insight: {
            ...summary,
            insight_date: new Date().toISOString().slice(0, 10),
          },
        };
      }

      const liveNumbers = snap
        ? `\n\nأرقام متجرك الحقيقية من قاعدة البيانات الآن:\n• إجمالي الإيرادات: ${snap.total_revenue.toFixed(2)} د.أ\n• تكلفة البضاعة (COGS): ${snap.total_cogs.toFixed(2)} د.أ\n• صافي الأرباح: ${snap.net_profit.toFixed(2)} د.أ (هامش ${snap.profit_margin_pct}%)\n• متوسط قيمة الطلب: ${snap.avg_order_value.toFixed(2)} د.أ`
        : "";

      return {
        success: false,
        isConfigNotice: true,
        errorCode: parsed.code,
        errorMessage: parsed.message,
        reply: `${parsed.message}${liveNumbers}`,
        structured: null,
      };
    }

    return {
      success: false,
      isConfigNotice: true,
      errorCode: parsed.code,
      errorMessage: parsed.message,
      reply: parsed.message,
      structured: null,
    };
  }

  const payload = (data ?? {}) as {
    success?: boolean;
    reply?: string;
    structured?: AdvisorStructuredReply | null;
    cards?: unknown;
    insight?: {
      financial_tip: string;
      marketing_tip: string;
      alert_tip: string | null;
      cards?: unknown;
      insight_date: string;
    };
    used_snapshot_at?: string;
    onboarding?: boolean;
  };

  const normalizedCards = normalizeActionCards(
    payload.cards ?? payload.insight?.cards
  );

  return {
    success: Boolean(payload.success ?? true),
    reply: payload.reply,
    structured: payload.structured ?? null,
    cards: normalizedCards,
    insight: payload.insight
      ? {
          financial_tip: payload.insight.financial_tip,
          marketing_tip: payload.insight.marketing_tip,
          alert_tip: payload.insight.alert_tip,
          cards: normalizedCards,
          insight_date: payload.insight.insight_date,
        }
      : undefined,
    used_snapshot_at: payload.used_snapshot_at,
    onboarding: payload.onboarding,
  };
}
