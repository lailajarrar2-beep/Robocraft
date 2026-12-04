import { supabase } from "../lib/supabase";
import type { DailyInsight, FinancialSnapshot } from "../types";

export type AdvisorMode = "chat" | "daily_advice";

export interface AdvisorHistoryItem {
  role: "user" | "assistant";
  content: string;
}

export interface AdvisorResult {
  success: boolean;
  reply?: string;
  insight?: {
    financial_tip: string;
    marketing_tip: string;
    alert_tip: string | null;
    insight_date: string;
  };
  used_snapshot_at?: string;
  onboarding?: boolean;
  isConfigNotice?: boolean;
  errorCode?: string;
  errorMessage?: string;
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
      "id, store_id, insight_date, financial_tip, marketing_tip, alert_tip, snapshot, created_at"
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
    snapshot: (data.snapshot as FinancialSnapshot | null) ?? null,
    created_at: data.created_at ? String(data.created_at) : undefined,
  };
}

/**
 * Grounded Arabic summary directly from the live PostgreSQL financial snapshot
 * used only as an initial display before the merchant triggers AI analysis or
 * when N8N_ADVISOR_WEBHOOK_URL has not yet been configured in Supabase Secrets.
 */
export function buildSnapshotSummary(snapshot: FinancialSnapshot | null): {
  financial_tip: string;
  marketing_tip: string;
  alert_tip: string | null;
} {
  if (!snapshot) {
    return {
      financial_tip:
        "أضف أسعار الشراء لمنتجاتك ثم اضغط «تحديث التحليل» لتوليد توصية مالية دقيقة من أرقام متجرك.",
      marketing_tip:
        "اضغط «تحديث التحليل» لتوليد خطة تسويقية مخصصة لمتجرك عبر رسائل إنستغرام.",
      alert_tip: null,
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

  return { financial_tip, marketing_tip, alert_tip };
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
      };
    }

    return {
      success: false,
      isConfigNotice: true,
      errorCode: parsed.code,
      errorMessage: parsed.message,
      reply: parsed.message,
    };
  }

  const payload = (data ?? {}) as {
    success?: boolean;
    reply?: string;
    insight?: {
      financial_tip: string;
      marketing_tip: string;
      alert_tip: string | null;
      insight_date: string;
    };
    used_snapshot_at?: string;
    onboarding?: boolean;
  };

  return {
    success: Boolean(payload.success ?? true),
    reply: payload.reply,
    insight: payload.insight,
    used_snapshot_at: payload.used_snapshot_at,
    onboarding: payload.onboarding,
  };
}
