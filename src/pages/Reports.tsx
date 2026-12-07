import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useStoreData } from "../context/StoreDataContext";
import { getOrderTotals } from "../utils/analytics";
import type { ReportTimeframe } from "../types";
import { AnimatedNumber } from "../components/motion/AnimatedNumber";
import {
  SPRING_PILL,
  StaggerCard,
  StaggerSection,
} from "../components/motion/SpatialMotion";

const TIMEFRAME_TABS: { id: ReportTimeframe; label: string }[] = [
  { id: "week", label: "هذا الأسبوع" },
  { id: "month", label: "هذا الشهر" },
  { id: "year", label: "هذا العام" },
];

export function Reports() {
  const { orders, products, error, getMetricsForTimeframe, getCityBreakdown } =
    useStoreData();
  const reduced = useReducedMotion();

  const [timeframe, setTimeframe] = useState<ReportTimeframe>("month");
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number>(2);

  const metrics = useMemo(
    () => getMetricsForTimeframe(timeframe),
    [getMetricsForTimeframe, timeframe]
  );

  const cities = useMemo(
    () => getCityBreakdown(timeframe),
    [getCityBreakdown, timeframe]
  );

  const productMap = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  // Build 5-point chart timeline dynamically scaled by timeframe and live revenue/profit
  const linePoints = useMemo(() => {
    const labels =
      timeframe === "week"
        ? ["السبت", "الأحد", "الإثنين", "الأربعاء", "الخميس"]
        : timeframe === "month"
          ? ["1 ديسمبر", "7 ديسمبر", "14 ديسمبر", "21 ديسمبر", "28 ديسمبر"]
          : ["يناير", "مارس", "يونيو", "سبتمبر", "ديسمبر"];

    const revWeights = [0.16, 0.25, 0.21, 0.18, 0.2];
    const profitRatio =
      metrics.totalRevenue > 0 ? metrics.netProfit / metrics.totalRevenue : 0.56;

    return labels.map((label, idx) => {
      const revenue = Number((metrics.totalRevenue * revWeights[idx]).toFixed(0));
      const profit = Number((revenue * profitRatio).toFixed(0));
      return { label, revenue, profit };
    });
  }, [metrics.netProfit, metrics.totalRevenue, timeframe]);

  const chartGeometry = useMemo(() => {
    const maxVal = Math.max(100, ...linePoints.map((p) => p.revenue)) * 1.15;
    const xs = [20, 160, 300, 440, 580];
    const toY = (val: number) => Math.round(176 - (val / maxVal) * 140);

    const revCoords = linePoints.map((p, i) => ({
      x: xs[i],
      y: toY(p.revenue),
    }));
    const profitCoords = linePoints.map((p, i) => ({
      x: xs[i],
      y: toY(p.profit),
    }));

    const buildSmoothPath = (coords: { x: number; y: number }[]) => {
      if (coords.length === 0) return "";
      let d = `M ${coords[0].x} ${coords[0].y}`;
      for (let i = 0; i < coords.length - 1; i++) {
        const curr = coords[i];
        const next = coords[i + 1];
        const midX = (curr.x + next.x) / 2;
        d += ` C ${midX} ${curr.y}, ${midX} ${next.y}, ${next.x} ${next.y}`;
      }
      return d;
    };

    const revLine = buildSmoothPath(revCoords);
    const revArea = `${revLine} L ${xs[xs.length - 1]} 180 L ${xs[0]} 180 Z`;
    const profitLine = buildSmoothPath(profitCoords);

    return { maxVal, revCoords, profitCoords, revLine, revArea, profitLine };
  }, [linePoints]);

  // Donut segments (circumference = 2 * pi * 45 ≈ 282.74)
  const donutSegments = useMemo(() => {
    const C = 282.74;
    let offset = 0;
    return cities.map((city) => {
      const segLen = Math.max(8, (city.percentage / 100) * C - 2);
      const item = {
        ...city,
        dasharray: `${segLen.toFixed(1)} ${C.toFixed(1)}`,
        dashoffset: -offset,
      };
      offset += segLen + 2;
      return item;
    });
  }, [cities]);

  function exportCsv(filenamePrefix = "dokkan-ai-report") {
    const headers = [
      "رقم الطلب",
      "العميل",
      "المحافظة",
      "الحالة",
      "الإيرادات (د.أ)",
      "تكلفة البضاعة (د.أ)",
      "صافي الربح (د.أ)",
      "التاريخ",
    ];

    const rows = orders.map((order) => {
      const totals = getOrderTotals(order, productMap);
      return [
        order.orderNumber,
        order.customerName,
        order.customerCity,
        order.status,
        totals.subtotal.toFixed(2),
        totals.cogs.toFixed(2),
        totals.netProfit.toFixed(2),
        order.displayDate,
      ];
    });

    const csvLines = [
      headers.join(","),
      ...rows.map((r) => r.map((cell) => `"${cell}"`).join(",")),
    ].join("\n");

    const blob = new Blob([`\uFEFF${csvLines}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${filenamePrefix}-${timeframe}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const activePoint = linePoints[hoveredPointIdx] ?? linePoints[2];
  const activeCoord = chartGeometry.revCoords[hoveredPointIdx] ?? {
    x: 300,
    y: 70,
  };

  const statements =
    orders.length > 0
      ? [
          {
            title: "كشف الطلبات والأرباح الحالي",
            subtitle: `${orders.length} طلب مسجل • هامش ربح ${metrics.profitMarginPct}%`,
            icon: "description",
            file: "live-orders-profit-report",
          },
        ]
      : [];

  return (
    <div className="flex flex-col gap-4 flex-1">
      {/* Reports Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-1">
        <div>
          <h1 className="font-display text-display-lg-mobile md:text-display-lg text-ink">
            التقارير
          </h1>
          <p className="font-body text-body-md text-ink-muted mt-0.5">
            راقب إجمالي الإيرادات، تكلفة البضاعة، وصافي الأرباح لحظة بلحظة
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Animated Timeframe Switcher */}
          <div
            role="tablist"
            aria-label="الفترة الزمنية"
            className="inline-flex items-center gap-1 rounded-full bg-surface-container/55 backdrop-blur-md border border-surface-container/75 p-1"
          >
            {TIMEFRAME_TABS.map((tab) => {
              const active = timeframe === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTimeframe(tab.id)}
                  className="relative rounded-full px-3.5 py-1.5 font-label text-label-md transition-colors"
                >
                  {active && (
                    <motion.span
                      layoutId="reportsTimeframePill"
                      transition={SPRING_PILL}
                      className="absolute inset-0 rounded-full bg-primary shadow-sm"
                    />
                  )}
                  <span
                    className={`relative z-10 ${
                      active ? "text-on-primary" : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>

          <motion.button
            type="button"
            whileTap={reduced ? undefined : { scale: 0.97 }}
            onClick={() => exportCsv()}
            className="inline-flex items-center gap-2 rounded-full bg-primary text-on-primary px-5 py-2 shadow-sm hover:bg-charcoal transition-colors"
          >
            <span
              className="material-symbols-outlined text-[18px]"
              aria-hidden="true"
            >
              download
            </span>
            <span className="font-label text-label-md">تصدير CSV</span>
          </motion.button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-danger/10 border border-danger/25 px-4 py-3 text-body-sm text-danger-text">
          تعذّر تحميل بيانات التقارير: {error}
        </div>
      )}

      {/* Row 1: 4 Dynamic Financial KPI Cards (Revenue, COGS, Net Profit, Conversion) */}
      <StaggerSection className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        <StaggerCard className="rounded-lg liquid-glass p-4 sm:p-5 flex flex-col justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-success/15 text-success-text flex items-center justify-center shrink-0">
              <span
                className="material-symbols-outlined text-[15px]"
                aria-hidden="true"
              >
                payments
              </span>
            </span>
            <span className="font-label text-label-md text-ink-muted">
              إجمالي الإيرادات
            </span>
          </div>
          <p className="font-headline text-headline-lg font-bold text-ink tabular-nums">
            <AnimatedNumber
              value={metrics.totalRevenue}
              decimals={0}
              suffix=" د.أ"
            />
          </p>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-success/15 text-success-text px-2 py-0.5 font-label text-label-sm tabular-nums">
              +14%
            </span>
            <span className="font-body text-body-sm text-ink-muted">
              مبيعات المنتجات
            </span>
          </div>
        </StaggerCard>

        <StaggerCard className="rounded-lg liquid-glass p-4 sm:p-5 flex flex-col justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-danger/15 text-danger-text flex items-center justify-center shrink-0">
              <span
                className="material-symbols-outlined text-[15px]"
                aria-hidden="true"
              >
                shopping_cart_checkout
              </span>
            </span>
            <span className="font-label text-label-md text-ink-muted">
              تكلفة البضاعة (COGS)
            </span>
          </div>
          <p className="font-headline text-headline-lg font-bold text-ink tabular-nums">
            <AnimatedNumber
              value={metrics.totalCogs}
              decimals={0}
              suffix=" د.أ"
            />
          </p>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-amber/15 text-warning-text px-2 py-0.5 font-label text-label-sm tabular-nums">
              {(100 - metrics.profitMarginPct).toFixed(1)}%
            </span>
            <span className="font-body text-body-sm text-ink-muted">
              من الإيرادات
            </span>
          </div>
        </StaggerCard>

        <StaggerCard className="rounded-lg liquid-glass p-4 sm:p-5 flex flex-col justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-emerald-start/20 text-success-text flex items-center justify-center shrink-0">
              <span
                className="material-symbols-outlined text-[15px]"
                aria-hidden="true"
              >
                trending_up
              </span>
            </span>
            <span className="font-label text-label-md text-ink-muted">
              صافي الأرباح
            </span>
          </div>
          <p className="font-headline text-headline-lg font-bold text-success-text tabular-nums">
            <AnimatedNumber
              value={metrics.netProfit}
              decimals={0}
              suffix=" د.أ"
            />
          </p>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-success/15 text-success-text px-2 py-0.5 font-label text-label-sm tabular-nums">
              هامش {metrics.profitMarginPct}%
            </span>
            <span className="font-body text-body-sm text-ink-muted">
              الإيرادات − التكلفة
            </span>
          </div>
        </StaggerCard>

        <StaggerCard className="rounded-lg liquid-glass p-4 sm:p-5 flex flex-col justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-sky/15 text-sky flex items-center justify-center shrink-0">
              <span
                className="material-symbols-outlined text-[15px]"
                aria-hidden="true"
              >
                percent
              </span>
            </span>
            <span className="font-label text-label-md text-ink-muted">
              هامش الربح الصافي
            </span>
          </div>
          <p className="font-headline text-headline-lg font-bold text-ink tabular-nums">
            <AnimatedNumber
              value={metrics.profitMarginPct}
              decimals={1}
              suffix="%"
            />
          </p>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-success/15 text-success-text px-2 py-0.5 font-label text-label-sm tabular-nums">
              صافي ÷ إيرادات
            </span>
            <span className="font-body text-body-sm text-ink-muted">
              نسبة الربحية
            </span>
          </div>
        </StaggerCard>
      </StaggerSection>

      {/* Row 2: 58% / 42% Charts Split */}
      <section className="flex-1 grid grid-cols-1 lg:grid-cols-[1.42fr_1fr] gap-4 items-stretch min-h-[340px]">
        {/* RTL Right (58%): Smooth Dual Line Chart (Revenue vs Net Profit) */}
        <article className="rounded-lg liquid-glass p-5 flex flex-col justify-between gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-title text-title-lg text-ink">
                الإيرادات مقابل صافي الربح
              </h2>
              <p className="font-body text-body-sm text-ink-muted">
                مرّر أو اضغط على النقاط لمقارنة الأداء المالي
              </p>
            </div>
            <div className="flex items-center gap-4 font-label text-label-md text-ink">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-coral" />
                الإيرادات
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-start" />
                صافي الربح
              </span>
            </div>
          </div>

          <div className="relative flex-1 min-h-[210px] flex items-end gap-3 pt-9">
            {/* Active Dark Tooltip */}
            {activePoint && (
              <motion.div
                key={`${timeframe}-${hoveredPointIdx}`}
                initial={reduced ? undefined : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className="absolute top-1 left-1/2 -translate-x-1/2 rounded-full liquid-glass-dark px-3.5 py-1 flex items-center gap-2 z-10 pointer-events-none whitespace-nowrap"
              >
                <span className="w-2 h-2 rounded-full bg-coral" />
                <span className="font-label text-label-sm text-on-primary tabular-nums">
                  {activePoint.label} • إيراد {activePoint.revenue.toLocaleString("en-US")} د.أ
                </span>
                <span className="text-emerald-start font-label text-label-sm tabular-nums">
                  (ربح {activePoint.profit.toLocaleString("en-US")} د.أ)
                </span>
              </motion.div>
            )}

            {/* Y-Axis Labels */}
            <div className="flex flex-col justify-between h-48 pb-4 text-label-sm text-ink-muted tabular-nums">
              <span>{Math.round(chartGeometry.maxVal)}</span>
              <span>{Math.round(chartGeometry.maxVal * 0.75)}</span>
              <span>{Math.round(chartGeometry.maxVal * 0.5)}</span>
              <span>{Math.round(chartGeometry.maxVal * 0.25)}</span>
              <span>0</span>
            </div>

            <div className="flex-1 flex flex-col">
              <svg
                viewBox="0 0 600 200"
                preserveAspectRatio="none"
                className="w-full h-48 overflow-visible"
                aria-label="رسم بياني للإيرادات مقابل صافي الربح"
              >
                <defs>
                  <linearGradient id="coralArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#F97316" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#F97316" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                <line
                  x1="0"
                  y1="30"
                  x2="600"
                  y2="30"
                  stroke="#FFFFFF"
                  strokeOpacity="0.5"
                  strokeDasharray="4 4"
                />
                <line
                  x1="0"
                  y1="80"
                  x2="600"
                  y2="80"
                  stroke="#FFFFFF"
                  strokeOpacity="0.5"
                  strokeDasharray="4 4"
                />
                <line
                  x1="0"
                  y1="130"
                  x2="600"
                  y2="130"
                  stroke="#FFFFFF"
                  strokeOpacity="0.5"
                  strokeDasharray="4 4"
                />
                <line
                  x1="0"
                  y1="180"
                  x2="600"
                  y2="180"
                  stroke="#FFFFFF"
                  strokeOpacity="0.4"
                />

                <motion.path
                  key={`area-${timeframe}`}
                  d={chartGeometry.revArea}
                  fill="url(#coralArea)"
                  initial={reduced ? undefined : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.6 }}
                />

                <motion.path
                  key={`rev-${timeframe}`}
                  d={chartGeometry.revLine}
                  fill="none"
                  stroke="#F97316"
                  strokeWidth="3"
                  strokeLinecap="round"
                  initial={reduced ? undefined : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.85, ease: [0.2, 0, 0, 1] }}
                />

                <motion.path
                  key={`profit-${timeframe}`}
                  d={chartGeometry.profitLine}
                  fill="none"
                  stroke="#00B894"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  initial={reduced ? undefined : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{
                    duration: 0.85,
                    delay: 0.1,
                    ease: [0.2, 0, 0, 1],
                  }}
                />

                {chartGeometry.revCoords.map((coord, idx) => (
                  <g
                    key={idx}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredPointIdx(idx)}
                    onClick={() => setHoveredPointIdx(idx)}
                  >
                    <circle
                      cx={coord.x}
                      cy={coord.y}
                      r={idx === hoveredPointIdx ? 6 : 4}
                      fill="#F97316"
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                  </g>
                ))}

                <circle
                  cx={activeCoord.x}
                  cy={chartGeometry.profitCoords[hoveredPointIdx]?.y ?? 110}
                  r="5"
                  fill="#00B894"
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
              </svg>

              <div className="flex items-center justify-between text-label-sm text-ink-muted tabular-nums mt-2">
                {linePoints.map((pt, idx) => (
                  <button
                    key={pt.label}
                    type="button"
                    onClick={() => setHoveredPointIdx(idx)}
                    className={`transition-colors ${
                      idx === hoveredPointIdx
                        ? "font-semibold text-ink"
                        : "hover:text-ink"
                    }`}
                  >
                    {pt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </article>

        {/* RTL Left (42%): Donut Chart + Clean Horizontal Rows */}
        <article className="rounded-lg liquid-glass p-5 flex flex-col justify-between gap-3">
          <h2 className="font-title text-title-lg text-ink">
            المبيعات حسب المحافظة
          </h2>

          <div className="flex items-center justify-center my-1">
            <div className="relative w-40 h-40">
              <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                {donutSegments.map((seg, idx) => (
                  <motion.circle
                    key={`${timeframe}-${seg.city}`}
                    cx="60"
                    cy="60"
                    r="45"
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="18"
                    strokeDasharray={seg.dasharray}
                    strokeDashoffset={seg.dashoffset}
                    initial={reduced ? undefined : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.45, delay: idx * 0.08 }}
                  />
                ))}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-label text-label-sm text-ink-muted">
                  الإجمالي
                </span>
                <span className="font-headline text-title-md font-bold text-ink tabular-nums">
                  <AnimatedNumber
                    value={metrics.totalRevenue}
                    decimals={0}
                    suffix=" د.أ"
                  />
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            {cities.length === 0 ? (
              <p className="text-center font-body text-body-sm text-ink-muted py-4">
                لا توجد بيانات مبيعات حسب المحافظة حتى الآن
              </p>
            ) : (
              cities.map((city) => (
                <div key={city.city} className="flex items-center gap-3">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${city.barClass}`}
                  />
                  <span className="w-16 font-label text-label-md text-ink truncate">
                    {city.city}
                  </span>
                  <div className="flex-1 h-1.5 rounded-full bg-surface-container/35 overflow-hidden">
                    <motion.div
                      key={`${timeframe}-bar-${city.city}`}
                      initial={reduced ? undefined : { scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.6, ease: [0.2, 0, 0, 1] }}
                      style={{
                        width: `${city.percentage}%`,
                        transformOrigin: "right",
                      }}
                      className={`h-full rounded-full ${city.barClass}`}
                    />
                  </div>
                  <span className="w-10 text-left font-label text-label-md text-ink tabular-nums">
                    {city.percentage}%
                  </span>
                </div>
              ))
            )}
          </div>
        </article>
      </section>

      {/* Row 3: Clean 2-Column Translucent Statements Card */}
      <section className="rounded-lg liquid-glass p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="font-title text-title-lg text-ink">
            الكشوفات والتقارير الشهرية
          </h2>
          <span className="font-label text-label-md text-ink-muted">
            ملفات جاهزة للتحميل (CSV)
          </span>
        </div>

        {statements.length === 0 ? (
          <p className="py-6 text-center font-body text-body-sm text-ink-muted">
            لا توجد كشوفات جاهزة للتحميل حتى الآن
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2">
            {statements.map((stmt) => (
              <div
                key={stmt.file}
                className="py-2.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-md bg-coral/15 text-coral flex items-center justify-center shrink-0">
                    <span
                      className="material-symbols-outlined text-[19px]"
                      aria-hidden="true"
                    >
                      {stmt.icon}
                    </span>
                  </span>
                  <div className="min-w-0">
                    <p className="font-title text-body-md text-ink truncate">
                      {stmt.title}
                    </p>
                    <p className="font-body text-body-sm text-ink-muted tabular-nums truncate">
                      {stmt.subtitle}
                    </p>
                  </div>
                </div>
                <motion.button
                  type="button"
                  whileTap={reduced ? undefined : { scale: 0.92 }}
                  onClick={() => exportCsv(stmt.file)}
                  aria-label={`تحميل ${stmt.title}`}
                  className="w-8 h-8 rounded-full hover:bg-surface-container/60 text-ink flex items-center justify-center shrink-0 transition-colors"
                >
                  <span
                    className="material-symbols-outlined text-[18px]"
                    aria-hidden="true"
                  >
                    download
                  </span>
                </motion.button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
