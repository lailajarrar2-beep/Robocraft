import type {
  CityShare,
  Conversation,
  FinancialMetrics,
  Order,
  Product,
  ReportTimeframe,
  WeeklyBarPoint,
} from "../types";

export function getOrderTotals(order: Order, productMap?: Map<string, Product>) {
  let subtotal = 0;
  let cogs = 0;

  for (const item of order.items) {
    const liveProduct = productMap?.get(item.productId);
    const unitCost = liveProduct ? liveProduct.costPrice : item.unitCost;
    subtotal += (Number(item.unitPrice) || 0) * (Number(item.quantity) || 0);
    cogs += (Number(unitCost) || 0) * (Number(item.quantity) || 0);
  }

  const deliveryFee = Number(order.deliveryFee) || 0;
  const total = subtotal + deliveryFee;
  const netProfit = Math.max(0, subtotal - cogs);

  return {
    subtotal,
    cogs,
    deliveryFee,
    total,
    netProfit,
  };
}

function isWithinTimeframe(isoDate: string, timeframe: ReportTimeframe): boolean {
  const created = new Date(isoDate);
  if (Number.isNaN(created.getTime())) return true;

  const now = new Date();
  const diffMs = now.getTime() - created.getTime();
  const dayMs = 24 * 60 * 60 * 1000;

  if (timeframe === "week") return diffMs <= 7 * dayMs;
  if (timeframe === "month") return diffMs <= 31 * dayMs;
  return diffMs <= 366 * dayMs;
}

function isSameCalendarDay(isoDate: string, reference: Date): boolean {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getFullYear() === reference.getFullYear() &&
    d.getMonth() === reference.getMonth() &&
    d.getDate() === reference.getDate()
  );
}

export function computeFinancialMetrics(
  orders: Order[],
  products: Product[],
  conversations: Conversation[] = [],
  timeframe: ReportTimeframe = "month"
): FinancialMetrics {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const scopedOrders = orders.filter((o) =>
    isWithinTimeframe(o.createdAt, timeframe)
  );
  const now = new Date();

  let totalRevenue = 0;
  let totalCogs = 0;
  let totalDeliveryCost = 0;
  let todaySales = 0;
  let todayProfit = 0;
  let todayOrdersCount = 0;
  let confirmedOrdersCount = 0;
  let pendingOrdersCount = 0;
  let pendingOrdersValue = 0;
  let cancelledOrdersCount = 0;
  let codSales = 0;
  let cliqSales = 0;
  let instagramRevenue = 0;
  let botOrdersToday = 0;

  for (const order of scopedOrders) {
    const totals = getOrderTotals(order, productMap);

    if (order.status === "cancelled") {
      cancelledOrdersCount += 1;
      continue;
    }

    totalRevenue += totals.subtotal;
    totalCogs += totals.cogs;
    totalDeliveryCost += totals.deliveryFee;

    if (order.source === "instagram_dm") {
      instagramRevenue += totals.subtotal;
    }

    if (order.paymentMethod === "cod") {
      codSales += totals.total;
    } else {
      cliqSales += totals.total;
    }

    if (order.status === "pending") {
      pendingOrdersCount += 1;
      pendingOrdersValue += totals.total;
    } else {
      confirmedOrdersCount += 1;
    }

    if (isSameCalendarDay(order.createdAt, now)) {
      todaySales += totals.total;
      todayProfit += totals.netProfit;
      todayOrdersCount += 1;
      if (order.source === "instagram_dm") {
        botOrdersToday += 1;
      }
    }
  }

  const netProfit = Math.max(0, totalRevenue - totalCogs);
  const profitMarginPct =
    totalRevenue > 0 ? Number(((netProfit / totalRevenue) * 100).toFixed(1)) : 0;

  const monthlyGoal = 15000;
  const goalProgressPct =
    monthlyGoal > 0
      ? Math.min(100, Math.round((totalRevenue / monthlyGoal) * 100))
      : 0;

  const aiRepliesCount = conversations.reduce(
    (sum, c) => sum + c.messages.filter((m) => m.sender === "ai").length,
    0
  );

  const activeOrderCount = confirmedOrdersCount + pendingOrdersCount;
  const avgOrderValue =
    activeOrderCount > 0
      ? Number((totalRevenue / activeOrderCount).toFixed(2))
      : 0;
  const conversionRate =
    conversations.length > 0
      ? Number(
          Math.min(100, (activeOrderCount / conversations.length) * 100).toFixed(1)
        )
      : 0;

  return {
    totalRevenue: Number(totalRevenue.toFixed(2)),
    totalCogs: Number(totalCogs.toFixed(2)),
    netProfit: Number(netProfit.toFixed(2)),
    profitMarginPct,
    totalDeliveryCost: Number(totalDeliveryCost.toFixed(2)),
    avgOrderValue,
    todaySales: Number(todaySales.toFixed(2)),
    todayProfit: Number(todayProfit.toFixed(2)),
    todayOrdersCount,
    confirmedOrdersCount,
    pendingOrdersCount,
    pendingOrdersValue: Number(pendingOrdersValue.toFixed(2)),
    cancelledOrdersCount,
    instagramRevenue: Number(instagramRevenue.toFixed(2)),
    codSales: Number(codSales.toFixed(2)),
    cliqSales: Number(cliqSales.toFixed(2)),
    monthlyGoal,
    goalProgressPct,
    botRepliesToday: aiRepliesCount,
    botOrdersToday,
    avgResponseSeconds: aiRepliesCount > 0 ? 1.2 : 0,
    conversionRate,
  };
}

const WEEK_DAYS: Order["dayOfWeek"][] = [
  "سبت",
  "أحد",
  "إثنين",
  "ثلاثاء",
  "أربعاء",
  "خميس",
  "جمعة",
];

const AMMAN_PARTS_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Amman",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
});

const AMMAN_WEEKDAY_TO_SAT_INDEX: Record<string, number> = {
  Sat: 0,
  Sun: 1,
  Mon: 2,
  Tue: 3,
  Wed: 4,
  Thu: 5,
  Fri: 6,
};

function getAmmanCalendarInfo(date: Date): {
  utcDayMs: number;
  satWeekIndex: number;
} | null {
  if (Number.isNaN(date.getTime())) return null;
  const parts = AMMAN_PARTS_FMT.formatToParts(date);
  let year = 0;
  let month = 0;
  let day = 0;
  let weekday = "";
  for (const p of parts) {
    if (p.type === "year") year = Number(p.value);
    else if (p.type === "month") month = Number(p.value);
    else if (p.type === "day") day = Number(p.value);
    else if (p.type === "weekday") weekday = p.value;
  }
  const satWeekIndex = AMMAN_WEEKDAY_TO_SAT_INDEX[weekday];
  if (!year || !month || !day || satWeekIndex === undefined) return null;
  return {
    utcDayMs: Date.UTC(year, month - 1, day),
    satWeekIndex,
  };
}

export function getAmmanTodayWeekIndex(reference: Date = new Date()): number {
  return getAmmanCalendarInfo(reference)?.satWeekIndex ?? 0;
}

export function computeWeeklySeries(
  orders: Order[],
  products: Product[],
  reference: Date = new Date()
): WeeklyBarPoint[] {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const buckets = WEEK_DAYS.map((day) => ({
    day,
    revenue: 0,
    profit: 0,
    cogs: 0,
    ordersCount: 0,
  }));

  const todayAmman = getAmmanCalendarInfo(reference);
  const DAY_MS = 86_400_000;
  const weekStartUtcMs = todayAmman
    ? todayAmman.utcDayMs - todayAmman.satWeekIndex * DAY_MS
    : null;
  const weekEndUtcMs =
    weekStartUtcMs !== null ? weekStartUtcMs + 6 * DAY_MS : null;

  for (const order of orders) {
    if (order.status === "cancelled") continue;

    const orderAmman = getAmmanCalendarInfo(new Date(order.createdAt));
    if (!orderAmman) continue;

    if (
      weekStartUtcMs !== null &&
      weekEndUtcMs !== null &&
      (orderAmman.utcDayMs < weekStartUtcMs ||
        orderAmman.utcDayMs > weekEndUtcMs)
    ) {
      continue;
    }

    const bucket = buckets[orderAmman.satWeekIndex];
    if (!bucket) continue;

    const totals = getOrderTotals(order, productMap);
    bucket.revenue += totals.subtotal;
    bucket.profit += totals.netProfit;
    bucket.cogs += totals.cogs;
    bucket.ordersCount += 1;
  }

  return buckets.map((b) => ({
    day: b.day,
    revenue: Number(b.revenue.toFixed(2)),
    profit: Number(b.profit.toFixed(2)),
    cogs: Number(b.cogs.toFixed(2)),
    ordersCount: b.ordersCount,
  }));
}

export function computeCityBreakdown(
  orders: Order[],
  products: Product[],
  timeframe: ReportTimeframe = "month"
): CityShare[] {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const scopedOrders = orders.filter(
    (o) => o.status !== "cancelled" && isWithinTimeframe(o.createdAt, timeframe)
  );

  if (scopedOrders.length === 0) {
    return [];
  }

  const palette = [
    { color: "#F97316", barClass: "bg-coral" },
    { color: "#F59E0B", barClass: "bg-amber" },
    { color: "#3B82F6", barClass: "bg-sky" },
    { color: "#10B981", barClass: "bg-emerald-start" },
  ];

  const totalsByCity = new Map<string, number>();
  let grandTotal = 0;

  for (const order of scopedOrders) {
    const totals = getOrderTotals(order, productMap);
    const cityKey = order.customerCity?.trim() || "غير محدد";
    totalsByCity.set(cityKey, (totalsByCity.get(cityKey) ?? 0) + totals.subtotal);
    grandTotal += totals.subtotal;
  }

  return Array.from(totalsByCity.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([city, revenue], idx) => {
      const pct =
        grandTotal > 0 ? Math.round((revenue / grandTotal) * 100) : 0;
      const style = palette[idx % palette.length];
      return {
        city,
        revenue: Number(revenue.toFixed(2)),
        percentage: pct,
        color: style.color,
        barClass: style.barClass,
      };
    });
}

export function formatJod(amount: number, decimals = 2): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${safe.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} د.أ`;
}
