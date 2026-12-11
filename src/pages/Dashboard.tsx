import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { useAuth } from "../components/AuthContext";
import { useStoreData } from "../context/StoreDataContext";
import { getAmmanTodayWeekIndex, getOrderTotals } from "../utils/analytics";
import {
  fetchTodayInsight,
  invokeAdvisor,
} from "../services/advisorService";
import { AnimatedNumber } from "../components/motion/AnimatedNumber";
import {
  StaggerCard,
  StaggerSection,
} from "../components/motion/SpatialMotion";

interface DailyExecutiveReportState {
  financialSummary: string;
  marketingSummary: string;
  alertsSummary: string;
  reportDate: string;
  isFromSavedInsight: boolean;
}

type TopProductPeriod = "today" | "week" | "month";

const TOP_PRODUCT_TABS: Array<{ id: TopProductPeriod; label: string }> = [
  { id: "today", label: "اليوم" },
  { id: "week", label: "هذا الأسبوع" },
  { id: "month", label: "هذا الشهر" },
];

function getAmmanDateIso(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Amman",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getAmmanDateIsoDaysAgo(daysAgo: number): string {
  const shifted = new Date(Date.now() - daysAgo * 86_400_000);
  return getAmmanDateIso(shifted);
}

function getAmmanGreeting(date: Date = new Date()): string {
  const hourStr = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Amman",
    hour: "numeric",
    hour12: false,
  }).format(date);
  const hour = Number(hourStr) % 24;
  return hour >= 5 && hour < 12 ? "صباح الخير" : "مساء الخير";
}

function formatArabicReportText(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/✨/g, "")
    .replace(/\bcost_price\b/gi, "سعر الشراء")
    .replace(/\bstock_quantity\b/gi, "الكمية بالمخزن")
    .replace(/\bCOD\b/g, "الدفع عند الاستلام")
    .replace(/\bCPA\b/g, "تكلفة الإعلان")
    .replace(/\bAOV\b/g, "متوسط الطلب")
    .replace(/\bROAS\b/g, "عائد الإعلان")
    .replace(/\bCOGS\b/g, "تكلفة البضاعة")
    .replace(/\bSKU\b/g, "المنتج")
    .replace(/\bDM\b/gi, "الرسائل")
    .replace(/اللقطة المالية/g, "أرقام المتجر")
    .replace(/\\n/g, "\n")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) =>
      line
        .replace(/[ \t]+/g, " ")
        .replace(/^[•\-–—*]\s*/, "")
        .trim()
    )
    .filter(Boolean)
    .join("\n");
}

function splitReportLines(text: string): string[] {
  const cleaned = formatArabicReportText(text);
  if (!cleaned) return [];

  const newlineParts = cleaned
    .split("\n")
    .map((line) => line.replace(/^[•\-–—*]\s*/, "").trim())
    .filter(Boolean);

  if (newlineParts.length > 1) {
    return newlineParts;
  }

  // Fallback for older single-paragraph saved rows: split cleanly on sentence boundaries
  // without breaking currency ("د.أ") or decimals ("12.5").
  const single = newlineParts[0] ?? "";
  const fallbackParts = single
    .split(/(?<!د)\.\s+|؛\s+/)
    .map((part) => part.replace(/\.$/, "").trim())
    .filter(Boolean);

  return fallbackParts.length > 0 ? fallbackParts : [single];
}

const METRIC_UNIT_REGEX =
  /(\d+(?:[.,]\d+)?\s*(?:د\.أ|%|قطعة|قطع|وحدة|وحدات|طلب|طلبات|طلباً|طلبًا|منتج|منتجات|رسالة|رسائل|محادثة|محادثات|مبيعات|إلغاء|إلغاءات|يوم|أيام|يوماً|يومًا))/g;

function renderHighlightedSegment(
  text: string,
  pillClass: string,
  keyPrefix: string
) {
  const parts = text.split(METRIC_UNIT_REGEX);
  return parts.map((part, idx) => {
    if (idx % 2 === 1) {
      return (
        <span
          key={`${keyPrefix}-m-${idx}`}
          className={`inline-flex items-center rounded-md px-1.5 py-0.5 mx-0.5 font-bold tabular-nums leading-tight ${pillClass}`}
        >
          {part.trim()}
        </span>
      );
    }
    return <span key={`${keyPrefix}-t-${idx}`}>{part}</span>;
  });
}

function renderReportBulletLine(
  line: string,
  pillClass: string,
  keyPrefix: string
) {
  const colonIdx = line.indexOf(":");
  if (colonIdx > 1 && colonIdx <= 44) {
    const label = line.slice(0, colonIdx).trim();
    const rest = line.slice(colonIdx + 1).trim();
    if (label && rest) {
      return (
        <>
          <span className="font-semibold text-ink">
            {renderHighlightedSegment(label, pillClass, `${keyPrefix}-lbl`)}:
          </span>{" "}
          {renderHighlightedSegment(rest, pillClass, `${keyPrefix}-val`)}
        </>
      );
    }
  }
  return renderHighlightedSegment(line, pillClass, `${keyPrefix}-full`);
}

function computeNiceYAxisMax(maxRevenue: number): number {
  const raw = Math.max(20, maxRevenue * 1.25);
  if (raw <= 20) return 20;
  if (raw <= 40) return 40;
  if (raw <= 80) return 80;
  if (raw <= 100) return 100;
  if (raw <= 200) return 200;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = magnitude / 2;
  const rounded = Math.ceil(raw / step) * step;
  return Math.ceil(rounded / 4) * 4;
}

function formatBarJod(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return Number.isInteger(safe) ? String(safe) : safe.toFixed(2);
}

export function Dashboard() {
  const { session, loading: authLoading } = useAuth();
  const {
    storeId,
    orders,
    products,
    conversations,
    metrics,
    weeklySeries,
    loading: storeLoading,
    error,
  } = useStoreData();
  const reduced = useReducedMotion();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | null>(null);
  const [topPeriod, setTopPeriod] = useState<TopProductPeriod>("week");
  const [report, setReport] = useState<DailyExecutiveReportState | null>(null);
  const [insightNotice, setInsightNotice] = useState<string | null>(null);
  const [refreshingReport, setRefreshingReport] = useState(false);
  const [autoRefreshingDaily, setAutoRefreshingDaily] = useState(false);

  // Guarantees automatic daily refresh fires at most once per (storeId, Asia/Amman day)
  const autoRefreshGuardRef = useRef<string | null>(null);

  const runDailyBriefGeneration = useCallback(
    async (isAutoTrigger: boolean) => {
      if (!storeId || !session) return;
      if (isAutoTrigger) {
        setAutoRefreshingDaily(true);
      } else {
        setRefreshingReport(true);
      }
      setInsightNotice(null);

      try {
        const res = await invokeAdvisor({ mode: "daily_advice" });
        if (res.insight) {
          setReport({
            financialSummary: formatArabicReportText(res.insight.financial_tip),
            marketingSummary: formatArabicReportText(res.insight.marketing_tip),
            alertsSummary: formatArabicReportText(
              res.insight.alert_tip ||
                "لا توجد تنبيهات شاذة مسجّلة في أرقام اليوم."
            ),
            reportDate: res.insight.insight_date || getAmmanDateIso(),
            isFromSavedInsight: true,
          });
        }
        if (res.isConfigNotice && res.errorMessage && !isAutoTrigger) {
          setInsightNotice(res.errorMessage);
        }
      } catch {
        if (!isAutoTrigger) {
          setInsightNotice("تعذّر تحديث التقرير حالياً. يرجى المحاولة لاحقاً.");
        }
      } finally {
        if (isAutoTrigger) {
          setAutoRefreshingDaily(false);
        } else {
          setRefreshingReport(false);
        }
      }
    },
    [session, storeId]
  );

  useEffect(() => {
    if (authLoading || storeLoading || !session || !storeId) return;

    let active = true;
    const todayAmman = getAmmanDateIso();

    async function hydrateAndCheckDailyFreshness() {
      if (!storeId) return;
      try {
        const cached = await fetchTodayInsight(storeId);
        if (!active) return;

        if (
          cached &&
          (cached.financial_tip || cached.marketing_tip || cached.alert_tip)
        ) {
          setReport({
            financialSummary: formatArabicReportText(cached.financial_tip),
            marketingSummary: formatArabicReportText(cached.marketing_tip),
            alertsSummary: formatArabicReportText(
              cached.alert_tip || "لا توجد تنبيهات شاذة مسجّلة."
            ),
            reportDate: cached.insight_date,
            isFromSavedInsight: true,
          });
        }

        const isUpToDate = Boolean(
          cached?.insight_date && cached.insight_date >= todayAmman
        );
        const guardKey = `${storeId}:${todayAmman}`;

        if (!isUpToDate && autoRefreshGuardRef.current !== guardKey) {
          autoRefreshGuardRef.current = guardKey;
          await runDailyBriefGeneration(true);
        }
      } catch {
        // Fallback factual brief from live store state remains visible
      }
    }

    void hydrateAndCheckDailyFreshness();

    return () => {
      active = false;
    };
  }, [authLoading, storeLoading, session, storeId, runDailyBriefGeneration]);

  const effectiveReport = useMemo<DailyExecutiveReportState>(() => {
    if (report) return report;

    const todayAmman = getAmmanDateIso();
    const totalFrozenCash = products.reduce(
      (sum, p) => sum + p.costPrice * p.stockQuantity,
      0
    );
    const criticalLowStock = products.filter((p) => p.stockQuantity <= 2);
    const missingCostProducts = products.filter((p) => p.costPrice <= 0);
    const cancelledOrders = orders.filter((o) => o.status === "cancelled");
    const customerMessagesCount = conversations.reduce(
      (sum, c) =>
        sum + c.messages.filter((m) => m.sender === "customer").length,
      0
    );

    return {
      financialSummary:
        products.length > 0
          ? [
              `إجمالي قيمة المخزون بسعر الشراء: ${totalFrozenCash.toFixed(2)} د.أ عبر ${products.length} منتجات`,
              `صافي الربح المسجّل: ${metrics.netProfit.toFixed(2)} د.أ بهامش ${metrics.profitMarginPct}%`,
              ...(criticalLowStock.length > 0
                ? [
                    `المخزون الحرج: ${criticalLowStock
                      .map((p) => `${p.name} (${p.stockQuantity} قطعة)`)
                      .join("، ")}`,
                  ]
                : []),
            ].join("\n")
          : "جاري قراءة أرقام الكاش والمخزون من قاعدة البيانات...",
      marketingSummary:
        customerMessagesCount > 0 || orders.length > 0
          ? [
              `رسائل الزبائن الواردة: ${customerMessagesCount} رسالة عبر ${conversations.length} محادثة`,
              `الطلبات المؤكدة: ${metrics.confirmedOrdersCount} طلبات من أصل ${orders.length} طلب`,
            ].join("\n")
          : "لا توجد رسائل زبائن مسجّلة حتى الآن.",
      alertsSummary:
        cancelledOrders.length > 0 || missingCostProducts.length > 0
          ? [
              ...(cancelledOrders.length > 0
                ? [`الطلبات الملغاة المسجّلة: ${cancelledOrders.length} طلبات`]
                : []),
              ...(missingCostProducts.length > 0
                ? [
                    `منتجات بسعر شراء 0 د.أ: ${missingCostProducts
                      .map((p) => `${p.name} (${p.stockQuantity} قطعة)`)
                      .join("، ")}`,
                  ]
                : []),
            ].join("\n")
          : "لا توجد أرقام شاذة أو طلبات ملغاة مسجّلة حالياً.",
      reportDate: todayAmman,
      isFromSavedInsight: false,
    };
  }, [conversations, metrics, orders, products, report]);

  const reportSections = useMemo(
    () => [
      {
        id: "financial",
        label: "وضع الكاش والمخزون",
        badge: "الربحية والمخزون",
        icon: "account_balance_wallet",
        body: effectiveReport.financialSummary,
        borderClass: "border-success/25",
        iconBgClass: "bg-success/15 text-success-text",
        badgeClass: "bg-success/12 text-success-text",
        accentBarClass: "bg-emerald-start",
        bulletDotClass: "bg-emerald-start",
        metricPillClass:
          "bg-success/12 border border-success/25 text-success-text",
      },
      {
        id: "marketing",
        label: "نبض زبائن إنستغرام",
        badge: "رسائل الزبائن",
        icon: "mark_chat_unread",
        body: effectiveReport.marketingSummary,
        borderClass: "border-emerald-start/25",
        iconBgClass: "bg-emerald-start/15 text-emerald-deep",
        badgeClass: "bg-emerald-start/12 text-emerald-deep",
        accentBarClass: "bg-emerald-deep",
        bulletDotClass: "bg-emerald-deep",
        metricPillClass:
          "bg-emerald-start/12 border border-emerald-start/25 text-emerald-deep",
      },
      {
        id: "alerts",
        label: "تنبيهات وأرقام خطرة",
        badge: "مؤشرات حرجة",
        icon: "warning",
        body: effectiveReport.alertsSummary,
        borderClass: "border-danger/25",
        iconBgClass: "bg-danger/12 text-danger-text",
        badgeClass: "bg-danger/12 text-danger-text",
        accentBarClass: "bg-danger",
        bulletDotClass: "bg-danger",
        metricPillClass:
          "bg-danger/10 border border-danger/25 text-danger-text",
      },
    ],
    [effectiveReport]
  );

  const productMap = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const topSellingProduct = useMemo(() => {
    const todayIso = getAmmanDateIso();
    const weekStartIso = getAmmanDateIsoDaysAgo(6);
    const currentMonthPrefix = todayIso.slice(0, 7);

    const stats = new Map<
      string,
      {
        productId: string;
        name: string;
        unitsSold: number;
        revenue: number;
        imageUrl: string;
        remainingStock: number | null;
        lowStockThreshold: number;
      }
    >();

    for (const order of orders) {
      if (order.status === "cancelled") continue;
      const parsedDate = new Date(order.createdAt);
      if (Number.isNaN(parsedDate.getTime())) continue;
      const orderAmmanIso = getAmmanDateIso(parsedDate);

      const inPeriod =
        topPeriod === "today"
          ? orderAmmanIso === todayIso
          : topPeriod === "week"
            ? orderAmmanIso >= weekStartIso && orderAmmanIso <= todayIso
            : orderAmmanIso.slice(0, 7) === currentMonthPrefix;

      if (!inPeriod) continue;

      for (const item of order.items) {
        const key = item.productId || item.productName;
        const catalogProduct = item.productId
          ? productMap.get(item.productId)
          : undefined;
        const existing = stats.get(key);
        const qty = Number(item.quantity ?? 0);
        const lineRevenue = Number(item.unitPrice ?? 0) * qty;

        if (existing) {
          existing.unitsSold += qty;
          existing.revenue += lineRevenue;
        } else {
          stats.set(key, {
            productId: item.productId,
            name: catalogProduct?.name || item.productName || "منتج",
            unitsSold: qty,
            revenue: lineRevenue,
            imageUrl: catalogProduct?.imageUrl || item.imageUrl || "",
            remainingStock:
              catalogProduct !== undefined
                ? catalogProduct.stockQuantity
                : null,
            lowStockThreshold: catalogProduct?.lowStockThreshold ?? 5,
          });
        }
      }
    }

    const sorted = Array.from(stats.values()).sort(
      (a, b) => b.unitsSold - a.unitsSold || b.revenue - a.revenue
    );
    return sorted[0] ?? null;
  }, [orders, productMap, topPeriod]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = orders.slice(0, 6);
    if (!q) return list;
    return orders
      .filter(
        (o) =>
          o.orderNumber.toLowerCase().includes(q) ||
          o.customerName.toLowerCase().includes(q) ||
          o.items.some((it) => it.productName.toLowerCase().includes(q))
      )
      .slice(0, 6);
  }, [orders, searchQuery]);

  const maxWeeklyRevenue = useMemo(() => {
    const peak = weeklySeries.reduce((acc, pt) => Math.max(acc, pt.revenue), 0);
    return computeNiceYAxisMax(peak);
  }, [weeklySeries]);

  const defaultDayIdx = useMemo(() => {
    const todayIdx = getAmmanTodayWeekIndex();
    if (weeklySeries[todayIdx] && weeklySeries[todayIdx].revenue > 0) {
      return todayIdx;
    }
    for (let i = Math.min(todayIdx, weeklySeries.length - 1); i >= 0; i -= 1) {
      if (weeklySeries[i]?.revenue > 0) return i;
    }
    for (let i = weeklySeries.length - 1; i >= 0; i -= 1) {
      if (weeklySeries[i]?.revenue > 0) return i;
    }
    return todayIdx;
  }, [weeklySeries]);

  const activeDayIdx = selectedDayIdx ?? defaultDayIdx;
  const activeBar = weeklySeries[activeDayIdx] ?? weeklySeries[0];

  const statusMeta = {
    confirmed: {
      label: "مؤكد",
      textClass: "text-success-text",
      dotClass: "bg-success",
    },
    delivered: {
      label: "تم التسليم",
      textClass: "text-success-text",
      dotClass: "bg-success",
    },
    shipped: {
      label: "قيد التوصيل",
      textClass: "text-sky",
      dotClass: "bg-sky",
    },
    pending: {
      label: "قيد التجهيز",
      textClass: "text-warning-text",
      dotClass: "bg-amber",
    },
    cancelled: {
      label: "ملغي",
      textClass: "text-danger-text",
      dotClass: "bg-danger",
    },
  };

  return (
    <div className="flex flex-col gap-4 flex-1">
      {/* Dashboard Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 px-1">
        <div>
          <h1 className="font-display text-display-lg-mobile md:text-display-lg text-ink">
            {getAmmanGreeting()}، دكان AI
          </h1>
          <p className="font-body text-body-md text-ink-muted mt-0.5">
            تابع طلبات إنستغرام، صافي الأرباح، وقرارات المستشار الذكي المبنية على
            أرقامك الحقيقية.
          </p>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="rounded-lg bg-danger/10 border border-danger/25 px-4 py-3 text-body-sm text-danger-text">
          تعذّر تحميل بعض البيانات من قاعدة البيانات: {error}
        </div>
      )}

      {/* ROW 1: 3 Equal Columns (Total Sales | 2 Stacked Hero KPIs | Weekly Chart) */}
      <StaggerSection className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Col 1 (RTL Right, 4 cols): Total Sales Card */}
        <StaggerCard className="lg:col-span-4 rounded-lg liquid-glass p-5 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="font-label text-label-lg text-ink-muted">
                إجمالي المبيعات
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-surface-container/80 border border-surface-container px-2.5 py-0.5 font-label text-label-sm text-ink">
                JOD د.أ
              </span>
            </div>
            <p className="font-headline text-headline-lg text-ink tabular-nums">
              <AnimatedNumber
                value={metrics.totalRevenue}
                decimals={2}
                suffix=" د.أ"
              />
            </p>
            <div className="flex items-center gap-2 mt-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-success/15 text-success-text px-2 py-0.5 font-label text-label-sm tabular-nums">
                هامش {metrics.profitMarginPct}%
              </span>
              <span className="font-body text-body-sm text-ink-muted">
                من إجمالي المبيعات
              </span>
            </div>
          </div>

          {/* Action Pills */}
          <div className="grid grid-cols-2 gap-2.5">
            <motion.div whileTap={reduced ? undefined : { scale: 0.97 }}>
              <Link
                to="/orders"
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-primary text-on-primary px-4 py-2.5 shadow-sm hover:bg-charcoal transition-colors"
              >
                <span
                  className="material-symbols-outlined text-[16px]"
                  aria-hidden="true"
                >
                  check_circle
                </span>
                <span className="font-label text-label-md">تأكيد الطلبات</span>
              </Link>
            </motion.div>

            <motion.div whileTap={reduced ? undefined : { scale: 0.97 }}>
              <Link
                to="/reports"
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-surface-container/85 text-ink border border-surface-container px-4 py-2.5 shadow-sm hover:bg-surface-container transition-colors"
              >
                <span
                  className="material-symbols-outlined text-[16px]"
                  aria-hidden="true"
                >
                  ios_share
                </span>
                <span className="font-label text-label-md">تصدير</span>
              </Link>
            </motion.div>
          </div>

          {/* 3 Real Instagram-Only Metrics Sub-Cards */}
          <div>
            <p className="font-label text-label-sm text-ink-muted mb-2">
              ملخص الأداء المباشر • إنستغرام DM
            </p>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-md bg-surface-container/70 border border-surface-container p-2.5 flex flex-col gap-0.5">
                <span className="font-label text-label-sm text-ink-muted truncate">
                  مبيعات إنستغرام
                </span>
                <span className="font-title text-body-sm sm:text-body-md text-ink tabular-nums">
                  <AnimatedNumber
                    value={metrics.instagramRevenue}
                    decimals={0}
                    suffix=" د.أ"
                  />
                </span>
                <span className="font-label text-label-sm text-success-text">
                  نشط
                </span>
              </div>

              <div className="rounded-md bg-surface-container/70 border border-surface-container p-2.5 flex flex-col gap-0.5">
                <span className="font-label text-label-sm text-ink-muted truncate">
                  صافي الأرباح
                </span>
                <span className="font-title text-body-sm sm:text-body-md text-success-text tabular-nums">
                  <AnimatedNumber
                    value={metrics.netProfit}
                    decimals={0}
                    suffix=" د.أ"
                  />
                </span>
                <span className="font-label text-label-sm text-success-text tabular-nums">
                  هامش {metrics.profitMarginPct}%
                </span>
              </div>

              <div className="rounded-md bg-surface-container/70 border border-surface-container p-2.5 flex flex-col gap-0.5">
                <span className="font-label text-label-sm text-ink-muted truncate">
                  الطلبات المؤكدة
                </span>
                <span className="font-title text-body-sm sm:text-body-md text-ink tabular-nums">
                  <AnimatedNumber
                    value={metrics.confirmedOrdersCount}
                    suffix=" طلب"
                  />
                </span>
                <span className="font-label text-label-sm text-ink-muted">
                  COD / CliQ
                </span>
              </div>
            </div>
          </div>
        </StaggerCard>

        {/* Col 2 (RTL Center, 4 cols): 2 Equal-Height Spacious Stacked KPI Cards */}
        <div className="lg:col-span-4 grid grid-rows-2 h-full gap-3.5">
          {/* Top Card: Vibrant Emerald Hero — Today's Sales */}
          <StaggerCard className="rounded-lg bg-gradient-to-br from-emerald-start to-emerald-end text-on-emerald-deep p-5 shadow-md flex flex-col justify-between h-full min-h-[150px]">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-label text-label-lg text-on-emerald-deep/95 block">
                  مبيعات اليوم
                </span>
                <span className="font-body text-label-sm text-on-emerald-deep/80">
                  الإيرادات اليومية المباشرة
                </span>
              </div>
              <span className="w-10 h-10 rounded-full bg-surface-container/20 flex items-center justify-center shrink-0">
                <span
                  className="material-symbols-outlined text-[20px]"
                  aria-hidden="true"
                >
                  payments
                </span>
              </span>
            </div>

            <div className="flex items-end justify-between gap-2 pt-2">
              <p className="font-headline text-headline-lg text-on-emerald-deep tabular-nums">
                <AnimatedNumber
                  value={metrics.todaySales}
                  decimals={2}
                  suffix=" د.أ"
                />
              </p>
              <span className="rounded-full bg-surface-container/25 px-2.5 py-1 font-label text-label-sm tabular-nums whitespace-nowrap">
                صافي الربح +{metrics.todayProfit.toFixed(2)} د.أ
              </span>
            </div>
          </StaggerCard>

          {/* Bottom Card: Frosted Glass — New Orders + Average Order Value */}
          <StaggerCard className="rounded-lg liquid-glass p-5 flex flex-col justify-between h-full min-h-[150px]">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-label text-label-lg text-ink-muted block">
                  الطلبات الجديدة
                </span>
                <span className="font-body text-label-sm text-ink-muted tabular-nums">
                  متوسط قيمة الطلب:{" "}
                  <strong className="text-ink font-semibold">
                    {metrics.avgOrderValue.toFixed(2)} د.أ
                  </strong>
                </span>
              </div>
              <span className="w-10 h-10 rounded-full bg-surface-container/80 flex items-center justify-center text-ink shrink-0">
                <span
                  className="material-symbols-outlined text-[20px]"
                  aria-hidden="true"
                >
                  shopping_bag
                </span>
              </span>
            </div>

            <div className="flex items-end justify-between gap-3 pt-2">
              <div className="flex items-baseline gap-2">
                <p className="font-headline text-headline-lg text-ink tabular-nums">
                  <AnimatedNumber value={metrics.pendingOrdersCount} />
                </p>
                <span className="rounded-full bg-amber/15 text-warning-text px-2 py-0.5 font-label text-label-sm">
                  بانتظار التأكيد
                </span>
              </div>
            </div>
          </StaggerCard>
        </div>

        {/* Col 3 (RTL Left, 4 cols): Weekly Revenue vs Net Profit Bar Chart */}
        <StaggerCard className="lg:col-span-4 rounded-lg liquid-glass p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1 gap-2">
              <h2 className="font-title text-title-lg text-ink">
                مبيعات الأسبوع
              </h2>
              <div className="flex items-center gap-3 font-label text-label-sm text-ink-muted">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-start" />
                  الإيرادات
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-charcoal" />
                  صافي الربح
                </span>
              </div>
            </div>
            <p className="font-body text-body-sm text-ink-muted">
              مقارنة الإيرادات وصافي الربح بالدينار الأردني
            </p>
          </div>

          <div className="relative mt-4 pt-9 pb-1 flex items-end justify-between gap-2 h-52">
            {activeBar && (
              <motion.div
                key={activeBar.day}
                initial={reduced ? undefined : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className="absolute top-0 left-1/2 -translate-x-1/2 rounded-full bg-primary text-on-primary px-3 py-1 shadow-md flex items-center gap-1.5 z-10 whitespace-nowrap"
              >
                <span className="font-label text-label-sm tabular-nums">
                  {formatBarJod(activeBar.revenue)} د.أ
                </span>
                <span className="text-emerald-start font-label text-label-sm tabular-nums">
                  (ربح {formatBarJod(activeBar.profit)})
                </span>
                <span className="font-body text-label-sm text-on-primary/75">
                  • {activeBar.day}
                </span>
              </motion.div>
            )}

            <div className="flex flex-col justify-between h-full pb-6 text-label-sm text-ink-muted tabular-nums pl-1">
              <span>{Math.round(maxWeeklyRevenue)}</span>
              <span>{Math.round(maxWeeklyRevenue * 0.75)}</span>
              <span>{Math.round(maxWeeklyRevenue * 0.5)}</span>
              <span>{Math.round(maxWeeklyRevenue * 0.25)}</span>
              <span>0</span>
            </div>

            {weeklySeries.map((pt, idx) => {
              const hasSales = pt.revenue > 0;
              const revPct = hasSales
                ? Math.max(8, Math.min(100, (pt.revenue / maxWeeklyRevenue) * 100))
                : 0;
              const profitPct =
                hasSales && pt.profit > 0
                  ? Math.max(
                      4,
                      Math.min(revPct, (pt.profit / maxWeeklyRevenue) * 100)
                    )
                  : 0;
              const rawCogsPct = Math.max(0, revPct - profitPct);
              const cogsPct =
                hasSales && rawCogsPct > 0 ? Math.max(3, rawCogsPct) : 0;
              const adjustedProfitPct =
                hasSales && cogsPct > 0
                  ? Math.max(0, Math.min(profitPct, 100 - cogsPct))
                  : profitPct;
              const isSelected = idx === activeDayIdx;

              return (
                <button
                  key={pt.day}
                  type="button"
                  onClick={() => setSelectedDayIdx(idx)}
                  onMouseEnter={() => setSelectedDayIdx(idx)}
                  className="flex-1 flex flex-col items-center gap-2 h-full justify-end group focus:outline-none"
                >
                  <div className="w-full max-w-5 flex flex-col gap-0.5 items-center justify-end h-full">
                    {hasSales ? (
                      <>
                        {cogsPct > 0 && (
                          <motion.div
                            initial={reduced ? undefined : { scaleY: 0 }}
                            animate={{ scaleY: 1 }}
                            transition={{
                              duration: 0.55,
                              delay: idx * 0.05,
                              ease: [0.2, 0, 0, 1],
                            }}
                            style={{
                              height: `${cogsPct}%`,
                              transformOrigin: "bottom",
                            }}
                            className={`w-full emerald-striped opacity-90 group-hover:opacity-100 transition-opacity ${
                              adjustedProfitPct > 0
                                ? "rounded-t-sm"
                                : "rounded-sm"
                            }`}
                          />
                        )}
                        {adjustedProfitPct > 0 && (
                          <motion.div
                            initial={reduced ? undefined : { scaleY: 0 }}
                            animate={{ scaleY: 1 }}
                            transition={{
                              duration: 0.55,
                              delay: idx * 0.05 + 0.06,
                              ease: [0.2, 0, 0, 1],
                            }}
                            style={{
                              height: `${adjustedProfitPct}%`,
                              transformOrigin: "bottom",
                            }}
                            className={`w-full transition-colors ${
                              cogsPct > 0 ? "rounded-b-sm" : "rounded-sm"
                            } ${
                              isSelected
                                ? "bg-primary"
                                : "bg-charcoal/75 group-hover:bg-primary"
                            }`}
                          />
                        )}
                      </>
                    ) : (
                      <div
                        className={`w-full h-[3px] rounded-full transition-colors ${
                          isSelected
                            ? "bg-primary/50"
                            : "bg-outline/45 group-hover:bg-outline/75"
                        }`}
                      />
                    )}
                  </div>
                  <span
                    className={`font-label text-label-sm transition-colors ${
                      isSelected ? "text-ink font-semibold" : "text-ink-muted"
                    }`}
                  >
                    {pt.day}
                  </span>
                </button>
              );
            })}
          </div>
        </StaggerCard>
      </StaggerSection>

      {/* ROW 2: Daily Factual Executive Brief (8 cols) + Top-Selling Product Widget (4 cols) */}
      <StaggerSection className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Daily Factual Executive Brief */}
        <StaggerCard className="lg:col-span-8 rounded-lg liquid-glass p-5 flex flex-col gap-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline/30 pb-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-full bg-gradient-to-tr from-emerald-deep via-emerald-start to-[#34D399] shadow-[0_0_14px_rgba(0,184,148,0.4)] text-on-primary flex items-center justify-center shrink-0">
                <span
                  className="material-symbols-outlined text-[20px]"
                  aria-hidden="true"
                >
                  summarize
                </span>
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-title text-title-lg text-ink whitespace-normal break-words">
                    الملخص والتقرير اليومي
                  </h2>
                  {effectiveReport.reportDate && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-surface-container/85 border border-outline/40 px-2.5 py-0.5 font-label text-label-sm text-ink-muted tabular-nums">
                      <span
                        className="material-symbols-outlined text-[13px]"
                        aria-hidden="true"
                      >
                        calendar_today
                      </span>
                      <span>{effectiveReport.reportDate}</span>
                    </span>
                  )}
                  {autoRefreshingDaily && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-start/12 border border-emerald-start/25 px-2.5 py-0.5 font-label text-label-sm text-emerald-deep">
                      <span
                        className="material-symbols-outlined text-[13px] animate-spin"
                        aria-hidden="true"
                      >
                        progress_activity
                      </span>
                      <span>جاري تحديث ملخص اليوم...</span>
                    </span>
                  )}
                </div>
                <p className="font-body text-body-sm text-ink-muted whitespace-normal break-words leading-relaxed">
                  حقائق تشغيلية ومؤشرات مباشرة من قاعدة البيانات ورسائل زبائن
                  إنستغرام — بدون نصائح عامة.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <motion.button
                type="button"
                whileTap={reduced ? undefined : { scale: 0.96 }}
                disabled={refreshingReport || autoRefreshingDaily}
                onClick={() => void runDailyBriefGeneration(false)}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary text-on-primary px-4 py-2 font-label text-label-md shadow-sm hover:bg-charcoal transition-colors disabled:opacity-60"
              >
                <span
                  className={`material-symbols-outlined text-[16px] ${
                    refreshingReport ? "animate-spin" : ""
                  }`}
                  aria-hidden="true"
                >
                  {refreshingReport ? "progress_activity" : "refresh"}
                </span>
                <span>
                  {refreshingReport ? "جاري التحديث..." : "تحديث التقرير"}
                </span>
              </motion.button>

              <Link
                to="/advisor"
                className="inline-flex items-center gap-1.5 rounded-full bg-surface-container/85 border border-surface-container px-4 py-2 font-label text-label-md text-ink hover:bg-surface-container transition-colors"
              >
                <span
                  className="material-symbols-outlined text-[16px]"
                  aria-hidden="true"
                >
                  forum
                </span>
                <span>اسأل المستشار</span>
              </Link>
            </div>
          </div>

          {insightNotice && (
            <p className="rounded-md bg-amber/15 border border-amber/30 px-3.5 py-2.5 font-body text-body-sm text-warning-text whitespace-normal break-words leading-relaxed">
              {insightNotice}
            </p>
          )}

          <div className="flex flex-col gap-3 flex-1 justify-between">
            {reportSections.map((section, idx) => (
              <motion.section
                key={section.id}
                initial={reduced ? undefined : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.25,
                  delay: idx * 0.05,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className={`relative rounded-lg bg-surface-container/80 backdrop-blur-md border ${section.borderClass} px-4 py-3.5 shadow-sm overflow-hidden min-w-0`}
              >
                <span
                  className={`absolute top-0 bottom-0 right-0 w-1 ${section.accentBarClass}`}
                  aria-hidden="true"
                />
                <div className="flex items-start gap-3 pr-2 min-w-0">
                  <span
                    className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${section.iconBgClass}`}
                  >
                    <span
                      className="material-symbols-outlined text-[18px]"
                      aria-hidden="true"
                    >
                      {section.icon}
                    </span>
                  </span>
                  <div className="flex-1 flex flex-col gap-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-title text-title-md text-ink whitespace-normal break-words leading-snug">
                        {section.label}
                      </h3>
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-label text-label-sm ${section.badgeClass}`}
                      >
                        {section.badge}
                      </span>
                    </div>
                    <ul className="space-y-2.5 pt-0.5">
                      {splitReportLines(section.body).map((line, lineIdx) => (
                        <li
                          key={`${section.id}-line-${lineIdx}`}
                          className="flex items-start gap-2 font-body text-body-sm text-ink whitespace-normal break-words leading-relaxed tabular-nums"
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 mt-2 ${section.bulletDotClass}`}
                            aria-hidden="true"
                          />
                          <span className="flex-1 min-w-0">
                            {renderReportBulletLine(
                              line,
                              section.metricPillClass,
                              `${section.id}-${lineIdx}`
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </motion.section>
            ))}
          </div>
        </StaggerCard>

        {/* Standalone Top-Selling Product Widget */}
        <StaggerCard className="lg:col-span-4 rounded-lg liquid-glass p-5 flex flex-col justify-between gap-4 min-w-0 overflow-hidden">
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-full bg-emerald-start/15 text-success-text flex items-center justify-center shrink-0">
                  <span
                    className="material-symbols-outlined text-[19px]"
                    aria-hidden="true"
                  >
                    workspace_premium
                  </span>
                </span>
                <div className="min-w-0">
                  <h2 className="font-title text-title-lg text-ink whitespace-normal break-words">
                    أكثر منتج مبيعاً
                  </h2>
                  <p className="font-body text-label-sm text-ink-muted">
                    من الطلبات غير الملغاة بتوقيت عمّان
                  </p>
                </div>
              </div>
            </div>

            {/* Period Switcher Pill Tabs */}
            <div
              role="tablist"
              aria-label="فترة أكثر منتج مبيعاً"
              className="grid grid-cols-3 gap-1 rounded-full bg-surface-container/80 border border-outline/30 p-1"
            >
              {TOP_PRODUCT_TABS.map((tab) => {
                const active = topPeriod === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTopPeriod(tab.id)}
                    className={`rounded-full px-2.5 py-1.5 font-label text-label-sm transition-all ${
                      active
                        ? "bg-primary text-on-primary shadow-sm"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {topSellingProduct ? (
            <motion.div
              key={`${topPeriod}-${topSellingProduct.productId || topSellingProduct.name}`}
              initial={reduced ? undefined : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22 }}
              className="flex flex-col justify-between gap-4 flex-1"
            >
              <div className="rounded-lg bg-surface-container/80 border border-outline/30 p-4 flex flex-col gap-3 min-w-0">
                <div className="flex items-start gap-3 min-w-0">
                  {topSellingProduct.imageUrl ? (
                    <img
                      src={topSellingProduct.imageUrl}
                      alt={topSellingProduct.name}
                      className="w-12 h-12 rounded-md object-cover border border-outline/30 shrink-0 bg-surface"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                  ) : (
                    <span className="w-12 h-12 rounded-md bg-gradient-to-br from-emerald-start/20 to-sky/20 border border-outline/25 text-ink flex items-center justify-center shrink-0">
                      <span
                        className="material-symbols-outlined text-[22px]"
                        aria-hidden="true"
                      >
                        inventory_2
                      </span>
                    </span>
                  )}

                  <div className="min-w-0 flex-1 flex flex-col gap-1">
                    <span className="font-label text-label-sm text-success-text">
                      المركز الأول في المبيعات
                    </span>
                    <h3 className="font-title text-title-md text-ink whitespace-normal break-words leading-snug">
                      {topSellingProduct.name}
                    </h3>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-outline/20">
                  <div className="rounded-md bg-surface/80 border border-outline/20 p-3 flex flex-col gap-0.5">
                    <span className="font-label text-label-sm text-ink-muted">
                      القطع المباعة
                    </span>
                    <span className="font-headline text-title-lg text-ink tabular-nums">
                      {topSellingProduct.unitsSold} قطعة
                    </span>
                  </div>

                  <div className="rounded-md bg-surface/80 border border-outline/20 p-3 flex flex-col gap-0.5">
                    <span className="font-label text-label-sm text-ink-muted">
                      إجمالي الإيرادات
                    </span>
                    <span className="font-headline text-title-lg text-success-text tabular-nums">
                      {topSellingProduct.revenue.toFixed(2)} د.أ
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-outline/20">
                {topSellingProduct.remainingStock !== null ? (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-label text-label-sm tabular-nums ${
                      topSellingProduct.remainingStock <= 2
                        ? "bg-danger/12 text-danger-text"
                        : topSellingProduct.remainingStock <=
                            topSellingProduct.lowStockThreshold
                          ? "bg-amber/15 text-warning-text"
                          : "bg-success/15 text-success-text"
                    }`}
                  >
                    <span
                      className="material-symbols-outlined text-[14px]"
                      aria-hidden="true"
                    >
                      inventory
                    </span>
                    <span>
                      المخزون المتبقي: {topSellingProduct.remainingStock} قطعة
                    </span>
                  </span>
                ) : (
                  <span className="font-label text-label-sm text-ink-muted">
                    المخزون غير محدد
                  </span>
                )}

                <Link
                  to="/products"
                  className="inline-flex items-center gap-1 font-label text-label-sm text-ink-muted hover:text-ink transition-colors"
                >
                  <span>إدارة المنتجات</span>
                  <span
                    className="material-symbols-outlined text-[14px]"
                    aria-hidden="true"
                  >
                    arrow_back
                  </span>
                </Link>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key={`empty-${topPeriod}`}
              initial={reduced ? undefined : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 rounded-lg bg-surface-container/60 border border-dashed border-outline/40 p-6 flex flex-col items-center justify-center text-center gap-2.5 min-h-[190px]"
            >
              <span className="w-11 h-11 rounded-full bg-surface-variant/70 text-ink-muted flex items-center justify-center">
                <span
                  className="material-symbols-outlined text-[22px]"
                  aria-hidden="true"
                >
                  shopping_cart_off
                </span>
              </span>
              <p className="font-body text-body-sm text-ink-muted whitespace-normal break-words leading-relaxed">
                لا توجد مبيعات مسجلة في هذه الفترة بعد
              </p>
            </motion.div>
          )}
        </StaggerCard>
      </StaggerSection>

      {/* ROW 3: Full-Width Recent Orders Table */}
      <StaggerSection className="flex-1">
        <StaggerCard className="rounded-lg liquid-glass p-5 flex flex-col gap-4 h-full">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-title text-title-lg text-ink">أحدث الطلبات</h2>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-2 rounded-full bg-surface-container/70 border border-surface-container px-3 py-1.5">
                <span
                  className="material-symbols-outlined text-[16px] text-ink-muted"
                  aria-hidden="true"
                >
                  search
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث..."
                  aria-label="بحث برقم الطلب"
                  className="bg-transparent border-0 p-0 text-body-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-0 w-36"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-outline/40 text-ink-muted">
                  <th className="pb-2.5 font-label text-label-md">رقم الطلب</th>
                  <th className="pb-2.5 font-label text-label-md">المنتج</th>
                  <th className="pb-2.5 font-label text-label-md">الإجمالي</th>
                  <th className="pb-2.5 font-label text-label-md">الربح</th>
                  <th className="pb-2.5 font-label text-label-md">الحالة</th>
                  <th className="pb-2.5 font-label text-label-md">التاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline/30 text-body-md">
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-10 text-center font-body text-body-md text-ink-muted"
                    >
                      لا توجد طلبات حتى الآن
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((order) => {
                    const totals = getOrderTotals(order, productMap);
                    const st = statusMeta[order.status];
                    const firstProduct = order.items[0]?.productName ?? "منتج";
                    const extraItems =
                      order.items.length > 1
                        ? ` +${order.items.length - 1}`
                        : "";

                    return (
                      <tr
                        key={order.id}
                        className="hover:bg-surface-container/40 transition-colors"
                      >
                        <td className="py-3 font-medium text-ink tabular-nums">
                          {order.orderNumber}
                        </td>
                        <td className="py-3 text-ink">
                          {firstProduct}
                          {extraItems && (
                            <span className="text-label-sm text-ink-muted mr-1 tabular-nums">
                              {extraItems}
                            </span>
                          )}
                        </td>
                        <td className="py-3 text-ink tabular-nums">
                          {totals.total.toFixed(2)} د.أ
                        </td>
                        <td className="py-3 text-success-text font-medium tabular-nums">
                          {order.status === "cancelled"
                            ? "—"
                            : `+${totals.netProfit.toFixed(2)} د.أ`}
                        </td>
                        <td className="py-3">
                          <span
                            className={`inline-flex items-center gap-1.5 font-label text-label-md ${st.textClass}`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full ${st.dotClass}`}
                            />
                            {st.label}
                          </span>
                        </td>
                        <td className="py-3 text-ink-muted tabular-nums">
                          {order.displayTime}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </StaggerCard>
      </StaggerSection>
    </div>
  );
}
