import { supabase } from "../lib/supabase";
import type { DailyInsight, FinancialSnapshot } from "../types";

export type AdvisorMode = "chat" | "daily_advice";

export interface AdvisorWebhookResponse {
  reply?: string;
  financial_tip?: string;
  marketing_tip?: string;
  alert_tip?: string | null;
  isConfigNotice?: boolean;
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
  const today = new Date().toISOString().slice(0, 10);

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
    insight_date: String(data.insight_date ?? today),
    financial_tip: String(data.financial_tip ?? ""),
    marketing_tip: String(data.marketing_tip ?? ""),
    alert_tip: data.alert_tip ? String(data.alert_tip) : null,
    snapshot: (data.snapshot as FinancialSnapshot | null) ?? null,
    created_at: data.created_at ? String(data.created_at) : undefined,
  };
}

export async function saveTodayInsight(
  storeId: string,
  insight: {
    financial_tip: string;
    marketing_tip: string;
    alert_tip?: string | null;
  },
  snapshot: FinancialSnapshot | null
): Promise<DailyInsight | null> {
  const today = new Date().toISOString().slice(0, 10);

  const { data, error } = await supabase
    .from("daily_insights")
    .upsert(
      {
        store_id: storeId,
        insight_date: today,
        financial_tip: insight.financial_tip,
        marketing_tip: insight.marketing_tip,
        alert_tip: insight.alert_tip ?? null,
        snapshot: snapshot ?? {},
      },
      { onConflict: "store_id,insight_date" }
    )
    .select(
      "id, store_id, insight_date, financial_tip, marketing_tip, alert_tip, snapshot, created_at"
    )
    .single();

  if (error || !data) {
    return null;
  }

  return {
    id: String(data.id),
    store_id: String(data.store_id),
    insight_date: String(data.insight_date),
    financial_tip: String(data.financial_tip ?? ""),
    marketing_tip: String(data.marketing_tip ?? ""),
    alert_tip: data.alert_tip ? String(data.alert_tip) : null,
    snapshot: (data.snapshot as FinancialSnapshot | null) ?? null,
    created_at: data.created_at ? String(data.created_at) : undefined,
  };
}

/**
 * Derive accurate, zero-hallucination Arabic guidance directly from the live
 * PostgreSQL snapshot when the n8n AI webhook is not yet configured.
 */
export function buildSnapshotFallbackAdvice(
  snapshot: FinancialSnapshot | null
): { financial_tip: string; marketing_tip: string; alert_tip: string | null } {
  if (!snapshot) {
    return {
      financial_tip:
        "أضف أسعار الشراء لمنتجاتك لبدء احتساب صافي الأرباح وهامش الربح بدقة تلقائية.",
      marketing_tip:
        "ركّز حملاتك على رسائل إنستغرام المباشرة للمنتجات الأعلى طلباً وربحية.",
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
    ? `أطلق عرض ترويجي على إنستغرام لمنتج "${topProduct.name}"${
        topCity && topCity.city !== "غير محدد"
          ? ` مع استهداف محافظة ${topCity.city}`
          : ""
      } لرفع متوسط قيمة الطلب (${snapshot.avg_order_value.toFixed(2)} د.أ).`
    : "أضف صور ووصف واضح لمنتجاتك لزيادة تفاعل العملاء عبر رسائل إنستغرام المباشرة.";

  const alert_tip = lowStock
    ? `تنبيه مخزون: المنتج "${lowStock.name}" وصل إلى ${lowStock.stock_quantity} قطعة فقط — يُنصح بإعادة التزويد قريباً.`
    : null;

  return { financial_tip, marketing_tip, alert_tip };
}

export async function askAdvisor(params: {
  storeId: string;
  mode: AdvisorMode;
  question?: string;
  snapshot: FinancialSnapshot | null;
}): Promise<AdvisorWebhookResponse> {
  const webhookUrl = import.meta.env.VITE_ADVISOR_WEBHOOK_URL as
    | string
    | undefined;

  const snapshot =
    params.snapshot ?? (await fetchFinancialSnapshot(params.storeId));

  if (!webhookUrl || !webhookUrl.trim()) {
    const fallback = buildSnapshotFallbackAdvice(snapshot);

    if (params.mode === "daily_advice") {
      return {
        ...fallback,
        isConfigNotice: true,
      };
    }

    const statsSummary = snapshot
      ? `\n\nملخص أرقام متجرك الحقيقية الآن:\n• إجمالي الإيرادات: ${snapshot.total_revenue.toFixed(2)} د.أ\n• تكلفة البضاعة (COGS): ${snapshot.total_cogs.toFixed(2)} د.أ\n• صافي الأرباح: ${snapshot.net_profit.toFixed(2)} د.أ (هامش ${snapshot.profit_margin_pct}%)\n• متوسط قيمة الطلب: ${snapshot.avg_order_value.toFixed(2)} د.أ${
          snapshot.top_profitable_products[0]
            ? `\n• أعلى منتج ربحية: ${snapshot.top_profitable_products[0].name} (+${snapshot.top_profitable_products[0].unit_profit.toFixed(2)} د.أ / قطعة)`
            : ""
        }`
      : "";

    return {
      reply: `لم يتم ربط رابط n8n للمستشار الذكي بعد (أضف المتغير VITE_ADVISOR_WEBHOOK_URL في ملف .env لتفعيل الردود الذكية الكاملة).${statsSummary}`,
      isConfigNotice: true,
    };
  }

  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      store_id: params.storeId,
      mode: params.mode,
      question: params.question ?? "",
      financial_snapshot: snapshot,
    }),
  });

  if (!response.ok) {
    throw new Error(`تعذّر الاتصال بخدمة المستشار الذكي (${response.status}).`);
  }

  const data = (await response.json()) as AdvisorWebhookResponse;
  return data;
}
