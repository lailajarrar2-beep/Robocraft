import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { useStoreData } from "../context/StoreDataContext";
import { usePwaInstall } from "../hooks/usePwaInstall";
import { getOrderTotals } from "../utils/analytics";
import { AnimatedNumber } from "../components/motion/AnimatedNumber";
import {
  StaggerCard,
  StaggerSection,
} from "../components/motion/SpatialMotion";

export function Dashboard() {
  const { orders, products, metrics, weeklySeries, error } = useStoreData();
  const { isInstalled, promptInstall } = usePwaInstall();
  const reduced = useReducedMotion();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(5); // الخميس default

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
            تابع طلبات إنستغرام، صافي الأرباح، وأداء البوت الذكي اليومي.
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

      {/* ROW 1: 3 Equal Columns (Total Sales | 2x2 KPIs | Weekly Chart) */}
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
                +14.2%
              </span>
              <span className="font-body text-body-sm text-ink-muted">
                عن الشهر الماضي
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

        {/* Col 2 (RTL Center, 4 cols): 2x2 KPI Grid */}
        <div className="lg:col-span-4 grid grid-cols-2 gap-3.5">
          {/* Hero Emerald KPI Card */}
          <StaggerCard className="rounded-lg bg-gradient-to-br from-emerald-start to-emerald-end text-on-emerald-deep p-4 shadow-md flex flex-col justify-between min-h-[146px]">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-on-emerald-deep/95">
                مبيعات اليوم
              </span>
              <span className="w-8 h-8 rounded-full bg-surface-container/20 flex items-center justify-center">
                <span
                  className="material-symbols-outlined text-[17px]"
                  aria-hidden="true"
                >
                  payments
                </span>
              </span>
            </div>
            <div>
              <p className="font-headline text-headline-md text-on-emerald-deep tabular-nums">
                <AnimatedNumber
                  value={metrics.todaySales}
                  decimals={0}
                  suffix=" د.أ"
                />
              </p>
              <div className="flex items-center gap-1.5 mt-1.5">
                <span className="rounded-full bg-surface-container/25 px-2 py-0.5 font-label text-label-sm tabular-nums">
                  ربح {metrics.todayProfit.toFixed(0)} د.أ
                </span>
                <span className="font-body text-label-sm text-on-emerald-deep/90">
                  اليوم
                </span>
              </div>
            </div>
          </StaggerCard>

          {/* KPI 2 */}
          <StaggerCard className="rounded-lg liquid-glass p-4 flex flex-col justify-between min-h-[146px]">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-ink-muted">
                الطلبات الجديدة
              </span>
              <span className="w-8 h-8 rounded-full bg-surface-container/80 flex items-center justify-center text-ink">
                <span
                  className="material-symbols-outlined text-[17px]"
                  aria-hidden="true"
                >
                  shopping_bag
                </span>
              </span>
            </div>
            <div>
              <p className="font-headline text-headline-md text-ink tabular-nums">
                <AnimatedNumber value={metrics.todayOrdersCount} />
              </p>
              <div className="flex items-center gap-1.5 mt-1.5">
                <span className="rounded-full bg-amber/15 text-warning-text px-2 py-0.5 font-label text-label-sm tabular-nums">
                  {metrics.pendingOrdersCount}
                </span>
                <span className="font-body text-label-sm text-ink-muted">
                  بانتظار التأكيد
                </span>
              </div>
            </div>
          </StaggerCard>

          {/* KPI 3 */}
          <StaggerCard className="rounded-lg liquid-glass p-4 flex flex-col justify-between min-h-[146px]">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-ink-muted">
                سرعة رد البوت
              </span>
              <span className="w-8 h-8 rounded-full bg-surface-container/80 flex items-center justify-center text-ink">
                <span
                  className="material-symbols-outlined text-[17px]"
                  aria-hidden="true"
                >
                  bolt
                </span>
              </span>
            </div>
            <div>
              <p className="font-headline text-headline-md text-ink tabular-nums">
                <AnimatedNumber
                  value={metrics.avgResponseSeconds}
                  decimals={1}
                  suffix=" ث"
                />
              </p>
              <div className="flex items-center gap-1.5 mt-1.5">
                <span className="rounded-full bg-success/15 text-success-text px-2 py-0.5 font-label text-label-sm">
                  فوري
                </span>
                <span className="font-body text-label-sm text-ink-muted">
                  متوسط الرد
                </span>
              </div>
            </div>
          </StaggerCard>

          {/* KPI 4 */}
          <StaggerCard className="rounded-lg liquid-glass p-4 flex flex-col justify-between min-h-[146px]">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-ink-muted">
                معدل التحويل
              </span>
              <span className="w-8 h-8 rounded-full bg-surface-container/80 flex items-center justify-center text-ink">
                <span
                  className="material-symbols-outlined text-[17px]"
                  aria-hidden="true"
                >
                  trending_up
                </span>
              </span>
            </div>
            <div>
              <p className="font-headline text-headline-md text-ink tabular-nums">
                <AnimatedNumber
                  value={metrics.conversionRate}
                  decimals={1}
                  suffix="%"
                />
              </p>
              <div className="flex items-center gap-1.5 mt-1.5">
                <span className="rounded-full bg-success/15 text-success-text px-2 py-0.5 font-label text-label-sm tabular-nums">
                  +5.4%
                </span>
                <span className="font-body text-label-sm text-ink-muted">
                  هذا الشهر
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
            {/* Interactive Dark Floating Tooltip */}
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

            {/* Y-Axis Labels */}
            <div className="flex flex-col justify-between h-full pb-6 text-label-sm text-ink-muted tabular-nums pl-1">
              <span>{Math.round(maxWeeklyRevenue)}</span>
              <span>{Math.round(maxWeeklyRevenue * 0.75)}</span>
              <span>{Math.round(maxWeeklyRevenue * 0.5)}</span>
              <span>{Math.round(maxWeeklyRevenue * 0.25)}</span>
              <span>0</span>
            </div>

            {/* Animated Bars */}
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

      {/* ROW 2: Asymmetric 4 + 8 Split */}
      <StaggerSection className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* RTL Right (4 cols): Monthly Goal + Instagram Bot & Conversion Cards */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          {/* Monthly Sales Goal */}
          <StaggerCard className="rounded-lg liquid-glass p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="font-title text-title-md text-ink">
                هدف المبيعات الشهري
              </span>
              <span className="font-label text-label-md text-success-text tabular-nums">
                <AnimatedNumber value={metrics.goalProgressPct} suffix="%" />
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-surface-container/65 overflow-hidden mb-2">
              <motion.div
                initial={reduced ? undefined : { scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
                style={{
                  width: `${metrics.goalProgressPct}%`,
                  transformOrigin: "right",
                }}
                className="h-full rounded-full bg-gradient-to-l from-emerald-start to-emerald-end"
              />
            </div>
            <div className="flex items-center justify-between text-body-sm text-ink-muted tabular-nums">
              <span>{metrics.totalRevenue.toLocaleString("en-US")} د.أ محقق</span>
              <span>{metrics.monthlyGoal.toLocaleString("en-US")} د.أ</span>
            </div>
          </StaggerCard>

          {/* Bot & Conversion Cards (Dark + Emerald Balance, Instagram-Only) */}
          <StaggerCard className="rounded-lg liquid-glass p-4 flex-1 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className="material-symbols-outlined text-[18px] text-ink"
                  aria-hidden="true"
                >
                  smart_toy
                </span>
                <h2 className="font-title text-title-md text-ink">
                  قنوات البوت الذكي
                </h2>
              </div>
              <Link
                to="/inbox"
                className="inline-flex items-center gap-1 rounded-full bg-surface-container/85 border border-surface-container px-3 py-1 font-label text-label-sm text-ink hover:bg-surface-container transition-colors"
              >
                <span>فتح المحادثات</span>
              </Link>
            </div>

            <div className="grid grid-cols-2 gap-3 flex-1">
              {/* Dark Charcoal Card: Instagram DM Bot */}
              <div className="rounded-md bg-gradient-to-br from-charcoal to-primary text-on-primary p-3.5 shadow-md flex flex-col justify-between min-h-[128px]">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-surface-container text-ink px-2 py-0.5 font-label text-label-sm">
                    نشط
                  </span>
                  <span
                    className="material-symbols-outlined text-[18px] text-emerald-start"
                    aria-hidden="true"
                  >
                    photo_camera
                  </span>
                </div>
                <div>
                  <p className="font-label text-label-sm text-on-primary/75">
                    بوت إنستغرام DM
                  </p>
                  <p className="font-headline text-title-lg text-on-primary tabular-nums">
                    <AnimatedNumber
                      value={metrics.botRepliesToday}
                      suffix=" رد"
                    />
                  </p>
                </div>
                <div className="flex items-center justify-between text-label-sm text-on-primary/75 tabular-nums">
                  <span>دقة 98%</span>
                  <span>{metrics.avgResponseSeconds} ث</span>
                </div>
              </div>

              {/* Vibrant Emerald Card: Order Conversion Performance */}
              <div className="rounded-md bg-gradient-to-br from-emerald-start to-emerald-end text-on-emerald-deep p-3.5 shadow-md flex flex-col justify-between min-h-[128px]">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-surface-container text-ink px-2 py-0.5 font-label text-label-sm">
                    تلقائي
                  </span>
                  <span
                    className="material-symbols-outlined text-[18px] text-on-emerald-deep"
                    aria-hidden="true"
                  >
                    auto_awesome_motion
                  </span>
                </div>
                <div>
                  <p className="font-label text-label-sm text-on-emerald-deep/90">
                    أداء تحويل الطلبات
                  </p>
                  <p className="font-headline text-title-lg text-on-emerald-deep tabular-nums">
                    <AnimatedNumber
                      value={metrics.botOrdersToday}
                      suffix=" طلب"
                    />
                  </p>
                </div>
                <div className="flex items-center justify-between text-label-sm text-on-emerald-deep/90 tabular-nums">
                  <span>تحويل {metrics.conversionRate}%</span>
                  <span>24/7</span>
                </div>
              </div>
            </div>
          </StaggerCard>
        </div>

        {/* RTL Left (8 cols): Wide Recent Orders Table */}
        <StaggerCard className="lg:col-span-8 rounded-lg liquid-glass p-5 flex flex-col gap-4">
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
