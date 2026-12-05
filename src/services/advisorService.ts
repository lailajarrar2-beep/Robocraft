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
  "كاش مجمد",
  "مخزون حرج",
  "نزيف إلغاءات",
  "فخ هامش",
  "فرصة ربح",
]);
const LEGACY_TYPE_MAP: Record<string, DailyActionCardType> = {
  كاش: "كاش مجمد",
  مخزون: "مخزون حرج",
  جودة: "نزيف إلغاءات",
  سعر: "فخ هامش",
  عرض: "فرصة ربح",
};
const VALID_TONES = new Set<DailyActionCardTone>(["rose", "amber", "emerald"]);
const VALID_STATUSES = new Set<DailyActionCardStatus>([
  "pending",
  "accepted",
  "dismissed",
]);

function clampPercent(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(8, Math.min(100, Math.round(n)));
}

function extractHeroFallback(text: string): string {
  const match = text.match(/\d+(?:[.,]\d+)?\s*(?:د\.أ|%|قطعة|طلب|طلبات|إلغاء|إلغاءات)/);
  return match ? match[0] : "—";
}

export function normalizeActionCards(raw: unknown): DailyActionCard[] {
  if (!Array.isArray(raw)) return [];
  const fallbackTypes: DailyActionCardType[] = [
    "كاش مجمد",
    "مخزون حرج",
    "فرصة ربح",
  ];
  const fallbackTones: DailyActionCardTone[] = ["rose", "amber", "emerald"];
  const fallbackPercents = [82, 68, 72];

  const out: DailyActionCard[] = [];
  for (let i = 0; i < Math.min(raw.length, 3); i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const rawTypeStr = String(obj.type ?? "").trim();
    const mappedType = (LEGACY_TYPE_MAP[rawTypeStr] ??
      rawTypeStr) as DailyActionCardType;
    const rawTone = String(obj.tone ?? "").trim() as DailyActionCardTone;
    const rawStatus = String(
      obj.status ?? "pending"
    ).trim() as DailyActionCardStatus;

    const type = VALID_TYPES.has(mappedType)
      ? mappedType
      : fallbackTypes[i] ?? "كاش مجمد";
    const title = String(obj.title ?? "").trim();
    const legacyEvidence = String(obj.evidence ?? "").trim();
    const legacyReason = String(obj.reason ?? "").trim();
    const action = String(obj.action ?? legacyReason ?? "").trim();

    const heroMetric =
      String(obj.hero_metric ?? "").trim() ||
      extractHeroFallback(legacyEvidence || title);
    const heroLabel = String(obj.hero_label ?? "").trim() || type;
    const barPercent = clampPercent(obj.bar_percent, fallbackPercents[i] ?? 70);
    const barLabel =
      String(obj.bar_label ?? "").trim() ||
      (legacyEvidence ? legacyEvidence.split("•")[0].trim() : "");

    const ctaScript =
      typeof obj.cta_script === "string" && obj.cta_script.trim().length > 0
        ? obj.cta_script.trim()
        : undefined;

    if (!title && !action && heroMetric === "—") continue;

    out.push({
      id: String(obj.id ?? `card_${i + 1}`).trim() || `card_${i + 1}`,
      type,
      tone: VALID_TONES.has(rawTone) ? rawTone : fallbackTones[i] ?? "amber",
      hero_metric: heroMetric,
      hero_label: heroLabel,
      bar_percent: barPercent,
      bar_label: barLabel,
      title: title || "قرار تنفيذي لمتجرك",
      action,
      ...(barLabel ? { evidence: `${heroMetric} — ${barLabel}` } : {}),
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
          type: "فرصة ربح",
          tone: "emerald",
          hero_metric: "3 قرارات",
          hero_label: "تحليل فوري لمتجرك",
          bar_percent: 30,
          bar_label: "بيانات المتجر جاهزة للمسح المالي",
          title: "شغّل التحليل الذكي الآن",
          action: "اضغط «حلّل الآن» لكشف الكاش المجمد ونزيف الإلغاءات فوراً.",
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

  const cancelRatePct =
    snapshot.orders_count > 0
      ? Math.min(
          100,
          Math.max(
            18,
            Math.round(
              (snapshot.cancelled_orders_count / snapshot.orders_count) * 100
            )
          )
        )
      : 0;

  const cards: DailyActionCard[] = [
    lowStock
      ? {
          id: "card_1",
          type: "مخزون حرج",
          tone: "rose",
          hero_metric: `${lowStock.stock_quantity} قطعة`,
          hero_label: `متبقية من ${lowStock.name}`,
          bar_percent: Math.max(82, 100 - lowStock.stock_quantity * 8),
          bar_label: "أوقف الإعلانات قبل نفاد الكمية",
          title: `أوقف الإعلان على «${lowStock.name}»`,
          action: "جمّد الصرف الإعلاني عليه الآن واطلب دفعة توريد فورية.",
          status: "pending",
        }
      : {
          id: "card_1",
          type: "فرصة ربح",
          tone: "emerald",
          hero_metric: `${snapshot.profit_margin_pct}%`,
          hero_label: "صافي هامش ربح المتجر",
          bar_percent: Math.min(100, Math.max(25, Math.round(snapshot.profit_margin_pct))),
          bar_label: `صافي الربح ${snapshot.net_profit.toFixed(0)} د.أ`,
          title: "استخرج فرص تحرير الكاش المخفية",
          action: "اضغط «حلّل الآن» لكشف المنتجات الراكدة وفخاخ الهامش بدقة.",
          status: "pending",
        },
    snapshot.cancelled_orders_count > 0
      ? {
          id: "card_2",
          type: "نزيف إلغاءات",
          tone: "amber",
          hero_metric: `${snapshot.cancelled_orders_count} إلغاءات`,
          hero_label: "استنزاف رسوم توصيل ومرتجع",
          bar_percent: Math.max(35, cancelRatePct),
          bar_label: `نسبة الإلغاء ${cancelRatePct}% من الطلبات`,
          title: "أوقف نزيف إلغاءات الدفع عند الاستلام",
          action: "اشترط عربون 5 د.أ عبر CliQ للطلبات عالية خطورة الإلغاء.",
          status: "pending",
        }
      : {
          id: "card_2",
          type: "فخ هامش",
          tone: "amber",
          hero_metric: `${snapshot.avg_order_value.toFixed(0)} د.أ`,
          hero_label: "متوسط قيمة الطلب الحالي",
          bar_percent: 55,
          bar_label: "ارفع السلة بباقة مدمجة لامتصاص التوصيل",
          title: "ارفع متوسط السلة بحزم ذكية",
          action: "اضغط «حلّل الآن» لبناء بكج من كتالوجك يرفع ربح الطلب.",
          status: "pending",
        },
    {
      id: "card_3",
      type: "فرصة ربح",
      tone: "emerald",
      hero_metric: topProduct
        ? `${topProduct.unit_profit.toFixed(0)} د.أ`
        : `${snapshot.orders_count} طلب`,
      hero_label: topProduct
        ? `ربح القطعة في ${topProduct.name}`
        : "جاهز للتحليل التنفيذي",
      bar_percent: topProduct ? 78 : 45,
      bar_label: topProduct
        ? `الأقوى طلباً في ${topCity?.city || "عمّان"}`
        : "اضغط «حلّل الآن» لاستخراج أفضل فرصة",
      title: topProduct
        ? `استثمر «${topProduct.name}» كمحرك باقات`
        : "اكتشف أعلى فرصة ربح اليوم",
      action:
        "اربطه مع منتج بطيء الحركة في عرض موحّد لتحويل المخزون لكاش فوري.",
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
