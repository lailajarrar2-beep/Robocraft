import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { useStoreData } from "../context/StoreDataContext";
import { usePwaInstall } from "../hooks/usePwaInstall";
import { getOrderTotals } from "../utils/analytics";
import {
  askAdvisor,
  buildSnapshotFallbackAdvice,
  fetchFinancialSnapshot,
  fetchTodayInsight,
  saveTodayInsight,
} from "../services/advisorService";
import { AnimatedNumber } from "../components/motion/AnimatedNumber";
import {
  StaggerCard,
  StaggerSection,
} from "../components/motion/SpatialMotion";

export function Dashboard() {
  const { storeId, orders, products, metrics, weeklySeries, error } =
    useStoreData();
  const { isInstalled, promptInstall } = usePwaInstall();
  const reduced = useReducedMotion();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(5);
  const [financialTip, setFinancialTip] = useState<string>("");
  const [marketingTip, setMarketingTip] = useState<string>("");
  const [refreshingInsight, setRefreshingInsight] = useState(false);

  const loadInsight = useCallback(
    async (forceRefresh = false) => {
      if (!storeId) return;
      setRefreshingInsight(true);
      try {
        if (!forceRefresh) {
          const cached = await fetchTodayInsight(storeId);
          if (cached?.financial_tip || cached?.marketing_tip) {
            setFinancialTip(cached.financial_tip);
            setMarketingTip(cached.marketing_tip);
            return;
          }
        }

        const snapshot = await fetchFinancialSnapshot(storeId);
        const advice = forceRefresh
          ? await askAdvisor({ storeId, mode: "daily_advice", snapshot })
          : buildSnapshotFallbackAdvice(snapshot);

        const nextFinancial =
          advice.financial_tip ||
          buildSnapshotFallbackAdvice(snapshot).financial_tip;
        const nextMarketing =
          advice.marketing_tip ||
          buildSnapshotFallbackAdvice(snapshot).marketing_tip;

        setFinancialTip(nextFinancial);
        setMarketingTip(nextMarketing);

        if (forceRefresh) {
          await saveTodayInsight(
            storeId,
            {
              financial_tip: nextFinancial,
              marketing_tip: nextMarketing,
              alert_tip: advice.alert_tip ?? null,
            },
            snapshot
          );
        }
      } catch {
        const fallback = buildSnapshotFallbackAdvice(null);
        setFinancialTip(fallback.financial_tip);
        setMarketingTip(fallback.marketing_tip);
      } finally {
        setRefreshingInsight(false);
      }
    },
    [storeId]
  );

  useEffect(() => {
    void loadInsight(false);
  }, [loadInsight]);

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
            تابع طلبات إنستغرام، صافي الأرباح، وتوصيات المستشار الذكي اليومية.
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

      {/* ROW 2: Asymmetric 4 + 8 Split (AI Financial & Marketing Advisor | Recent Orders Table) */}
      <StaggerSection className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch flex-1">
        {/* RTL Right (4 cols): Commanding Full-Height AI Advisor Daily Insight Card */}
        <StaggerCard className="lg:col-span-4 rounded-lg liquid-glass p-5 flex flex-col justify-between gap-4 h-full">
          <div className="flex flex-col gap-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-full bg-gradient-to-tr from-orb-indigo via-orb-purple to-sky shadow-[0_0_12px_rgba(139,92,246,0.45)] text-on-primary flex items-center justify-center shrink-0">
                  <span
                    className="material-symbols-outlined text-[19px]"
                    aria-hidden="true"
                  >
                    psychology
                  </span>
                </span>
                <div>
                  <h2 className="font-title text-title-md text-ink leading-snug">
                    المستشار المالي والتسويقي
                  </h2>
                  <p className="font-label text-label-sm text-ink-muted">
                    نصيحة اليوم المبنية على أرقام متجرك
                  </p>
                </div>
              </div>

              <motion.button
                type="button"
                whileTap={reduced ? undefined : { scale: 0.92 }}
                disabled={refreshingInsight}
                onClick={() => void loadInsight(true)}
                title="تحديث التحليل"
                aria-label="تحديث التحليل"
                className="w-8 h-8 rounded-full bg-surface-container/80 border border-surface-container text-ink hover:bg-surface-container flex items-center justify-center shrink-0 transition-colors disabled:opacity-50"
              >
                <span
                  className={`material-symbols-outlined text-[17px] ${
                    refreshingInsight ? "animate-spin" : ""
                  }`}
                  aria-hidden="true"
                >
                  refresh
                </span>
              </motion.button>
            </div>

            {/* Financial Tip Block */}
            <div className="rounded-md bg-surface-container/75 border border-surface-container p-3.5 flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-success/15 text-success-text px-2.5 py-0.5 font-label text-label-sm">
                  <span
                    className="material-symbols-outlined text-[13px]"
                    aria-hidden="true"
                  >
                    account_balance_wallet
                  </span>
                  نصيحة مالية
                </span>
              </div>
              <p className="font-body text-body-sm text-ink leading-relaxed">
                {financialTip ||
                  "جاري تحليل هوامش الربح وتكلفة البضاعة لمتجرك..."}
              </p>
            </div>

            {/* Marketing Tip Block */}
            <div className="rounded-md bg-surface-container/75 border border-surface-container p-3.5 flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-coral/15 text-coral px-2.5 py-0.5 font-label text-label-sm">
                  <span
                    className="material-symbols-outlined text-[13px]"
                    aria-hidden="true"
                  >
                    campaign
                  </span>
                  نصيحة تسويقية
                </span>
              </div>
              <p className="font-body text-body-sm text-ink leading-relaxed">
                {marketingTip ||
                  "جاري تحليل المنتجات الأعلى مبيعاً والمحافظات النشطة..."}
              </p>
            </div>
          </div>

          <motion.div whileTap={reduced ? undefined : { scale: 0.97 }}>
            <Link
              to="/advisor"
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary text-on-primary py-3 px-5 font-label text-label-md shadow-sm hover:bg-charcoal transition-colors"
            >
              <span
                className="material-symbols-outlined text-[18px]"
                aria-hidden="true"
              >
                forum
              </span>
              <span>اسأل المستشار</span>
            </Link>
          </motion.div>
        </StaggerCard>

        {/* RTL Left (8 cols): Wide Recent Orders Table */}
        <StaggerCard className="lg:col-span-8 rounded-lg liquid-glass p-5 flex flex-col gap-4 h-full">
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
