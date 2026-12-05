import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { useStoreData } from "../context/StoreDataContext";
import { usePwaInstall } from "../hooks/usePwaInstall";
import { getOrderTotals } from "../utils/analytics";
import {
  buildSnapshotSummary,
  fetchFinancialSnapshot,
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
    .replace(/اللقطة المالية/g, "أرقام المتجر")
    .replace(/\s+/g, " ")
    .trim();
}

export function Dashboard() {
  const { storeId, orders, products, metrics, weeklySeries, error } =
    useStoreData();
  const { isInstalled, promptInstall } = usePwaInstall();
  const reduced = useReducedMotion();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(5);
  const [report, setReport] = useState<DailyExecutiveReportState | null>(null);
  const [insightNotice, setInsightNotice] = useState<string | null>(null);
  const [refreshingReport, setRefreshingReport] = useState(false);

  const loadExecutiveReport = useCallback(
    async (forceRefresh = false) => {
      if (!storeId) return;
      setRefreshingReport(true);
      setInsightNotice(null);
      try {
        if (!forceRefresh) {
          const cached = await fetchTodayInsight(storeId);
          if (
            cached &&
            (cached.financial_tip || cached.marketing_tip || cached.alert_tip)
          ) {
            const fallbackFromSnapshot = cached.snapshot
              ? buildSnapshotSummary(cached.snapshot)
              : null;

            setReport({
              financialSummary: formatArabicReportText(
                cached.financial_tip || fallbackFromSnapshot?.financial_tip
              ),
              marketingSummary: formatArabicReportText(
                cached.marketing_tip || fallbackFromSnapshot?.marketing_tip
              ),
              alertsSummary: formatArabicReportText(
                cached.alert_tip ||
                  fallbackFromSnapshot?.alert_tip ||
                  "لا توجد تنبيهات مخزون حرجة مسجّلة حالياً."
              ),
              reportDate: cached.insight_date,
              isFromSavedInsight: true,
            });
            return;
          }

          const snapshot = await fetchFinancialSnapshot(storeId);
          const summary = buildSnapshotSummary(snapshot);
          setReport({
            financialSummary: formatArabicReportText(summary.financial_tip),
            marketingSummary: formatArabicReportText(summary.marketing_tip),
            alertsSummary: formatArabicReportText(
              summary.alert_tip || "لا توجد تنبيهات مخزون حرجة مسجّلة حالياً."
            ),
            reportDate: new Date().toISOString().slice(0, 10),
            isFromSavedInsight: false,
          });
          return;
        }

        const res = await invokeAdvisor({ mode: "daily_advice" });
        if (res.insight) {
          setReport({
            financialSummary: formatArabicReportText(res.insight.financial_tip),
            marketingSummary: formatArabicReportText(res.insight.marketing_tip),
            alertsSummary: formatArabicReportText(
              res.insight.alert_tip ||
                "لا توجد تنبيهات مخزون حرجة مسجّلة حالياً."
            ),
            reportDate:
              res.insight.insight_date || new Date().toISOString().slice(0, 10),
            isFromSavedInsight: true,
          });
        }
        if (res.isConfigNotice && res.errorMessage) {
          setInsightNotice(res.errorMessage);
        }
      } catch {
        setInsightNotice("تعذّر تحديث التقرير حالياً. يرجى المحاولة لاحقاً.");
      } finally {
        setRefreshingReport(false);
      }
    },
    [storeId]
  );

  useEffect(() => {
    void loadExecutiveReport(false);
  }, [loadExecutiveReport]);

  const effectiveReport = useMemo<DailyExecutiveReportState>(() => {
    if (report) return report;

    const lowStockProduct = products.find(
      (p) => p.stockQuantity <= p.lowStockThreshold
    );
    return {
      financialSummary:
        metrics.totalRevenue > 0
          ? `إجمالي المبيعات المسجّلة ${metrics.totalRevenue.toFixed(2)} د.أ بصافي ربح ${metrics.netProfit.toFixed(2)} د.أ وهامش ${metrics.profitMarginPct}%.`
          : "جاري تحميل الملخص المالي المباشر من أرقام متجرك...",
      marketingSummary:
        metrics.confirmedOrdersCount > 0
          ? `لديك ${metrics.confirmedOrdersCount} طلبات مؤكدة عبر رسائل إنستغرام بمتوسط قيمة طلب ${metrics.avgOrderValue.toFixed(2)} د.أ.`
          : "تابع رسائل إنستغرام المباشرة واضغط «تحديث التقرير» لتوليد توصيات تسويقية مخصصة.",
      alertsSummary: lowStockProduct
        ? `تنبيه مخزون: المنتج «${lowStockProduct.name}» تبقّى منه ${lowStockProduct.stockQuantity} قطعة فقط.`
        : metrics.pendingOrdersCount > 0
          ? `يوجد ${metrics.pendingOrdersCount} طلبات بانتظار التأكيد حالياً.`
          : "مؤشرات المخزون والطلبات مستقرة حالياً.",
      reportDate: new Date().toISOString().slice(0, 10),
      isFromSavedInsight: false,
    };
  }, [metrics, products, report]);

  const reportSections = useMemo(
    () => [
      {
        id: "financial",
        label: "الملخص المالي",
        badge: "الربحية والتكاليف",
        icon: "account_balance_wallet",
        body: effectiveReport.financialSummary,
        borderClass: "border-success/25",
        iconBgClass: "bg-success/15 text-success-text",
        badgeClass: "bg-success/12 text-success-text",
        accentBarClass: "bg-emerald-start",
      },
      {
        id: "marketing",
        label: "الملخص التسويقي",
        badge: "المبيعات والطلبات",
        icon: "campaign",
        body: effectiveReport.marketingSummary,
        borderClass: "border-orb-indigo/25",
        iconBgClass: "bg-orb-purple/15 text-orb-indigo",
        badgeClass: "bg-orb-purple/12 text-orb-indigo",
        accentBarClass: "bg-orb-indigo",
      },
      {
        id: "alerts",
        label: "أهم التنبيهات",
        badge: "المخزون والتسعير",
        icon: "notifications_active",
        body: effectiveReport.alertsSummary,
        borderClass: "border-amber/35",
        iconBgClass: "bg-amber/15 text-warning-text",
        badgeClass: "bg-amber/15 text-warning-text",
        accentBarClass: "bg-amber",
      },
    ],
    [effectiveReport]
  );

  const productMap = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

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

  const maxWeeklyRevenue = useMemo(
    () => Math.max(400, ...weeklySeries.map((pt) => pt.revenue)),
    [weeklySeries]
  );

  const activeBar = weeklySeries[selectedDayIdx] ?? weeklySeries[0];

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
            صباح الخير، متجري
          </h1>
          <p className="font-body text-body-md text-ink-muted mt-0.5">
            تابع طلبات إنستغرام، صافي الأرباح، وقرارات المستشار الذكي المبنية على
            أرقامك الحقيقية.
          </p>
        </div>

        {!isInstalled && (
          <motion.button
            type="button"
            whileTap={reduced ? undefined : { scale: 0.97 }}
            onClick={() => void promptInstall()}
            title="تثبيت التطبيق"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-surface-container/75 border border-surface-container px-3.5 py-1.5 font-label text-label-md text-ink shadow-sm hover:bg-surface-container transition-colors"
          >
            <span
              className="material-symbols-outlined text-[16px]"
              aria-hidden="true"
            >
              install_desktop
            </span>
            <span>تثبيت التطبيق</span>
          </motion.button>
        )}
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

              <Link
                to="/orders"
                className="inline-flex items-center gap-1 rounded-full bg-surface-container/85 border border-surface-container px-3 py-1 font-label text-label-sm text-ink hover:bg-surface-container transition-colors shrink-0"
              >
                <span>عرض الطلبات</span>
                <span
                  className="material-symbols-outlined text-[14px]"
                  aria-hidden="true"
                >
                  arrow_back
                </span>
              </Link>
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
                  {activeBar.revenue.toFixed(0)} د.أ
                </span>
                <span className="text-emerald-start font-label text-label-sm tabular-nums">
                  (ربح {activeBar.profit.toFixed(0)})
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
              const revPct = Math.max(
                14,
                Math.min(100, (pt.revenue / maxWeeklyRevenue) * 100)
              );
              const profitPct = Math.max(
                8,
                Math.min(revPct - 4, (pt.profit / maxWeeklyRevenue) * 100)
              );
              const cogsPct = Math.max(6, revPct - profitPct);
              const isSelected = idx === selectedDayIdx;

              return (
                <button
                  key={pt.day}
                  type="button"
                  onClick={() => setSelectedDayIdx(idx)}
                  onMouseEnter={() => setSelectedDayIdx(idx)}
                  className="flex-1 flex flex-col items-center gap-2 h-full justify-end group focus:outline-none"
                >
                  <div className="w-full max-w-5 flex flex-col gap-1 items-center justify-end h-full">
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
                      className="w-full rounded-t-sm emerald-striped opacity-90 group-hover:opacity-100 transition-opacity"
                    />
                    <motion.div
                      initial={reduced ? undefined : { scaleY: 0 }}
                      animate={{ scaleY: 1 }}
                      transition={{
                        duration: 0.55,
                        delay: idx * 0.05 + 0.06,
                        ease: [0.2, 0, 0, 1],
                      }}
                      style={{
                        height: `${profitPct}%`,
                        transformOrigin: "bottom",
                      }}
                      className={`w-full rounded-b-sm transition-colors ${
                        isSelected
                          ? "bg-primary"
                          : "bg-charcoal/70 group-hover:bg-primary"
                      }`}
                    />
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

      {/* ROW 2: Daily Executive Report Summary (Pre-loaded from Supabase daily_insights) */}
      <StaggerSection className="rounded-lg liquid-glass p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline/30 pb-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-full bg-gradient-to-tr from-orb-indigo via-orb-purple to-sky shadow-[0_0_14px_rgba(139,92,246,0.45)] text-on-primary flex items-center justify-center shrink-0">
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
              </div>
              <p className="font-body text-body-sm text-ink-muted whitespace-normal break-words leading-relaxed">
                ملخص تنفيذي يومي جاهز لمتجرك يجمع الوضع المالي، الأداء التسويقي،
                وأهم التنبيهات من بياناتك الحقيقية.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <motion.button
              type="button"
              whileTap={reduced ? undefined : { scale: 0.96 }}
              disabled={refreshingReport}
              onClick={() => void loadExecutiveReport(true)}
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

        <div className="flex flex-col gap-3">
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
                  <p className="font-body text-body-sm text-ink whitespace-normal break-words leading-relaxed tabular-nums">
                    {section.body}
                  </p>
                </div>
              </div>
            </motion.section>
          ))}
        </div>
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
              <Link
                to="/orders"
                className="inline-flex items-center gap-1 rounded-full bg-surface-container/80 border border-surface-container px-3.5 py-1.5 font-label text-label-md text-ink hover:bg-surface-container transition-colors"
              >
                <span
                  className="material-symbols-outlined text-[16px]"
                  aria-hidden="true"
                >
                  filter_list
                </span>
                <span>تصفية</span>
              </Link>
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
