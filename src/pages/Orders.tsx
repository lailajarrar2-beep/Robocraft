import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useStoreData } from "../context/StoreDataContext";
import { getOrderTotals } from "../utils/analytics";
import { exportOrderInvoiceExcel } from "../utils/invoiceExport";
import type { Order, OrderStatus, PaymentMethod } from "../types";
import { AnimatedNumber } from "../components/motion/AnimatedNumber";
import {
  SPRING_PILL,
  SPRING_POPOVER,
  StaggerCard,
  StaggerSection,
} from "../components/motion/SpatialMotion";

type FilterKey = "active" | "confirmed" | "cancelled";

function normalizeSearchText(raw: string): string {
  return raw
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .trim()
    .toLowerCase();
}

function getOrderFilterBucket(status: OrderStatus): FilterKey {
  if (status === "pending") return "active";
  if (status === "cancelled") return "cancelled";
  return "confirmed";
}

function orderMatchesQuery(order: Order, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;

  // 1. Order number (e.g., 19, #19, ORD-19, #ORD-19, Arabic/English digits)
  const rawOrderNum = normalizeSearchText(String(order.orderNumber ?? ""));
  const orderNumDigits = rawOrderNum
    .replace(/^#/, "")
    .replace(/^ord[-_\s]*/i, "");
  const queryOrderStripped = normalizedQuery
    .replace(/^#/, "")
    .replace(/^ord[-_\s]*/i, "");

  if (
    rawOrderNum.includes(normalizedQuery) ||
    `#${rawOrderNum}`.includes(normalizedQuery) ||
    `ord-${orderNumDigits}`.includes(normalizedQuery) ||
    `#ord-${orderNumDigits}`.includes(normalizedQuery) ||
    (queryOrderStripped.length > 0 &&
      orderNumDigits.includes(queryOrderStripped))
  ) {
    return true;
  }

  // 2. Product name(s) inside order items
  if (
    order.items.some((item) =>
      normalizeSearchText(item.productName ?? "").includes(normalizedQuery)
    )
  ) {
    return true;
  }

  // 3. Customer name
  if (
    normalizeSearchText(order.customerName ?? "").includes(normalizedQuery)
  ) {
    return true;
  }

  // 4. Customer phone number (supports formatting / Arabic digits / local 07x vs +9627x)
  const normalizedPhone = normalizeSearchText(order.customerPhone ?? "");
  if (normalizedPhone.includes(normalizedQuery)) {
    return true;
  }
  const isPhoneLikeQuery = /^[+\d\s()-]+$/.test(normalizedQuery);
  if (isPhoneLikeQuery) {
    const queryDigits = normalizedQuery.replace(/\D/g, "");
    const queryDigitsNoZero = queryDigits.replace(/^0+/, "");
    const phoneDigits = normalizedPhone.replace(/\D/g, "");
    if (
      queryDigits.length >= 3 &&
      (phoneDigits.includes(queryDigits) ||
        (queryDigitsNoZero.length >= 2 &&
          phoneDigits.includes(queryDigitsNoZero)))
    ) {
      return true;
    }
  }

  return false;
}

export function Orders() {
  const {
    storeName,
    orders,
    products,
    metrics,
    error,
    confirmOrder,
    cancelOrder,
    createManualOrder,
  } = useStoreData();
  const [searchParams, setSearchParams] = useSearchParams();
  const reduced = useReducedMotion();

  const [filter, setFilter] = useState<FilterKey>("active");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedOrderId, setSelectedOrderId] = useState<string>(
    orders[0]?.id ?? ""
  );
  const [toast, setToast] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [confirmingOrder, setConfirmingOrder] = useState(false);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [creatingManualOrder, setCreatingManualOrder] = useState(false);
  const [manualModalOpen, setManualModalOpen] = useState(false);

  // Manual order form state
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("+962 79 ");
  const [customerCity, setCustomerCity] = useState("عمّان");
  const [customerAddress, setCustomerAddress] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cod");
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    if (!productId && products[0]?.id) {
      setProductId(products[0].id);
    }
  }, [productId, products]);

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setManualModalOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const productMap = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const counts = useMemo(() => {
    let active = 0;
    let confirmed = 0;
    let cancelled = 0;
    for (const o of orders) {
      if (o.status === "pending") active += 1;
      else if (o.status === "cancelled") cancelled += 1;
      else confirmed += 1;
    }
    return { active, confirmed, cancelled };
  }, [orders]);

  const normalizedSearchQuery = useMemo(
    () => normalizeSearchText(searchQuery),
    [searchQuery]
  );

  const searchMatchCounts = useMemo(() => {
    const matched = { active: 0, confirmed: 0, cancelled: 0 };
    if (!normalizedSearchQuery) return matched;
    for (const o of orders) {
      if (orderMatchesQuery(o, normalizedSearchQuery)) {
        matched[getOrderFilterBucket(o.status)] += 1;
      }
    }
    return matched;
  }, [orders, normalizedSearchQuery]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (getOrderFilterBucket(o.status) !== filter) return false;
      return orderMatchesQuery(o, normalizedSearchQuery);
    });
  }, [orders, filter, normalizedSearchQuery]);

  const otherTabSearchMatches = useMemo(() => {
    if (!normalizedSearchQuery) return [];
    const labels: Record<FilterKey, string> = {
      active: "قيد المتابعة",
      confirmed: "طلبات مؤكدة",
      cancelled: "ملغي",
    };
    return (["active", "confirmed", "cancelled"] as FilterKey[])
      .filter((key) => key !== filter && searchMatchCounts[key] > 0)
      .map((key) => ({
        id: key,
        label: labels[key],
        count: searchMatchCounts[key],
      }));
  }, [filter, normalizedSearchQuery, searchMatchCounts]);

  const selectedOrder =
    filteredOrders.find((o) => o.id === selectedOrderId) ?? filteredOrders[0];

  const selectedTotals = useMemo(
    () => (selectedOrder ? getOrderTotals(selectedOrder, productMap) : null),
    [selectedOrder, productMap]
  );

  function showToast(text: string, type: "success" | "error" = "success") {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 3500);
  }

  async function handleConfirmOrder() {
    if (!selectedOrder || selectedOrder.status !== "pending" || confirmingOrder) {
      return;
    }
    setConfirmingOrder(true);
    try {
      const res = await confirmOrder(selectedOrder.id);
      if (res.ok) {
        showToast(`تم تأكيد الطلب #${selectedOrder.orderNumber} بنجاح`, "success");
      } else {
        showToast(res.error || "تعذّر تأكيد الطلب. حاول مرة أخرى.", "error");
      }
    } finally {
      setConfirmingOrder(false);
    }
  }

  async function handleCancelOrder() {
    if (!selectedOrder || selectedOrder.status === "cancelled" || cancellingOrder) return;
    setCancellingOrder(true);
    try {
      const res = await cancelOrder(selectedOrder.id);
      if (res.ok) {
        showToast(
          `تم إلغاء الطلب #${selectedOrder.orderNumber} وإرجاع الكمية للمخزون`,
          "success"
        );
      } else {
        showToast(res.error || "تعذّر إلغاء الطلب. حاول مرة أخرى.", "error");
      }
    } finally {
      setCancellingOrder(false);
    }
  }

  async function handleExportExcel() {
    if (!selectedOrder || !selectedTotals || exportingExcel) return;
    setExportingExcel(true);
    try {
      await exportOrderInvoiceExcel(selectedOrder, selectedTotals, storeName);
      showToast(`تم تصدير فاتورة #${selectedOrder.orderNumber} بصيغة Excel`, "success");
    } catch {
      showToast("تعذّر تصدير الفاتورة بصيغة Excel. حاول مرة أخرى.", "error");
    } finally {
      setExportingExcel(false);
    }
  }

  async function handleManualSubmit(e: FormEvent) {
    e.preventDefault();
    if (!customerName.trim() || !productId || creatingManualOrder) return;
    setCreatingManualOrder(true);
    try {
      const res = await createManualOrder({
        customerName,
        customerPhone,
        customerCity,
        customerAddress: customerAddress || "وسط المدينة",
        paymentMethod,
        productId,
        quantity,
      });
      if (res.ok) {
        setManualModalOpen(false);
        setCustomerName("");
        setCustomerAddress("");
        setQuantity(1);
        showToast("تم إنشاء الطلب اليدوي وحفظه في قاعدة البيانات بنجاح", "success");
      } else {
        showToast(res.error || "تعذّر إنشاء الطلب اليدوي. حاول مرة أخرى.", "error");
      }
    } finally {
      setCreatingManualOrder(false);
    }
  }

  const statusBadge = (status: OrderStatus) => {
    if (status === "pending") {
      return {
        label: "قيد التجهيز",
        badgeClass: "bg-amber/15 text-warning-text",
        dotClass: "bg-amber",
        textClass: "text-warning-text",
      };
    }
    if (status === "cancelled") {
      return {
        label: "ملغي",
        badgeClass: "bg-danger/15 text-danger-text",
        dotClass: "bg-danger",
        textClass: "text-danger-text",
      };
    }
    return {
      label: status === "delivered" ? "تم التسليم" : "مؤكد",
      badgeClass: "bg-success/15 text-success-text",
      dotClass: "bg-success",
      textClass: "text-success-text",
    };
  };

  const filterTabs: { id: FilterKey; label: string; count: number }[] = [
    { id: "active", label: "قيد المتابعة", count: counts.active },
    { id: "confirmed", label: "طلبات مؤكدة", count: counts.confirmed },
    { id: "cancelled", label: "ملغي", count: counts.cancelled },
  ];

  return (
    <div className="flex flex-col gap-4 flex-1">
      {/* Header */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4 px-1">
        <div>
          <h1 className="font-display text-display-lg-mobile md:text-display-lg text-ink">
            الطلبات
          </h1>
          <p className="font-body text-body-md text-ink-muted mt-0.5">
            أنشئ، تأكد، وتابع كل طلبات متجرك عبر إنستغرام بدقة
          </p>
        </div>

        <motion.button
          type="button"
          whileTap={reduced ? undefined : { scale: 0.97 }}
          onClick={() => setManualModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-full bg-primary text-on-primary px-5 py-2.5 font-label text-label-md shadow-sm hover:bg-charcoal transition-colors"
        >
          <span
            className="material-symbols-outlined text-[16px]"
            aria-hidden="true"
          >
            add
          </span>
          <span>طلب يدوي</span>
        </motion.button>
      </div>

      {/* Feedback Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className={`rounded-full liquid-glass-popover px-4 py-2 self-start text-label-md font-medium flex items-center gap-2 ${
              toast.type === "error" ? "text-danger-text" : "text-success-text"
            }`}
          >
            <span
              className="material-symbols-outlined text-[16px]"
              aria-hidden="true"
            >
              {toast.type === "error" ? "error" : "check_circle"}
            </span>
            <span>{toast.text}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {error && (
        <div className="rounded-lg bg-danger/10 border border-danger/25 px-4 py-3 text-body-sm text-danger-text">
          تعذّر تحميل الطلبات: {error}
        </div>
      )}

      {/* Top Row: 3 Equal Sleek KPI Cards */}
      <StaggerSection className="no-print grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
        <StaggerCard className="rounded-lg liquid-glass p-4 sm:p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-amber/15 text-warning-text flex items-center justify-center shrink-0">
              <span
                className="material-symbols-outlined text-[15px]"
                aria-hidden="true"
              >
                schedule
              </span>
            </span>
            <span className="font-label text-label-md text-ink-muted">
              الطلبات المعلقة
            </span>
          </div>
          <p className="font-headline text-headline-lg font-bold text-ink tabular-nums">
            <AnimatedNumber value={metrics.pendingOrdersCount} suffix=" طلبات" />
          </p>
          <span className="font-body text-body-sm text-ink-muted tabular-nums">
            بقيمة {metrics.pendingOrdersValue.toFixed(2)} د.أ بانتظار التأكيد
          </span>
        </StaggerCard>

        <StaggerCard className="rounded-lg liquid-glass p-4 sm:p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-success/15 text-success-text flex items-center justify-center shrink-0">
              <span
                className="material-symbols-outlined text-[15px]"
                aria-hidden="true"
              >
                check_circle
              </span>
            </span>
            <span className="font-label text-label-md text-ink-muted">
              الطلبات المؤكدة
            </span>
          </div>
          <p className="font-headline text-headline-lg font-bold text-ink tabular-nums">
            <AnimatedNumber
              value={metrics.confirmedOrdersCount}
              suffix=" طلب"
            />
          </p>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-success/15 text-success-text px-2 py-0.5 font-label text-label-sm tabular-nums">
              +18%
            </span>
            <span className="font-body text-body-sm text-ink-muted">
              مقارنة بالأسبوع الماضي
            </span>
          </div>
        </StaggerCard>

        <StaggerCard className="rounded-lg liquid-glass p-4 sm:p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-emerald-start/15 text-success-text flex items-center justify-center shrink-0">
              <span
                className="material-symbols-outlined text-[15px]"
                aria-hidden="true"
              >
                payments
              </span>
            </span>
            <span className="font-label text-label-md text-ink-muted">
              إجمالي اليوم
            </span>
          </div>
          <p className="font-headline text-headline-lg font-bold text-ink tabular-nums">
            <AnimatedNumber
              value={metrics.todaySales}
              decimals={2}
              suffix=" د.أ"
            />
          </p>
          <span className="font-body text-body-sm text-ink-muted tabular-nums">
            {metrics.todayOrdersCount} طلبات اليوم • ربح{" "}
            {metrics.todayProfit.toFixed(2)} د.أ
          </span>
        </StaggerCard>
      </StaggerSection>

      {/* Bottom Split Workspace */}
      <section className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_1.18fr] gap-4 items-stretch">
        {/* RTL Right (46%): Orders List with Animated Filter Pills */}
        <div className="no-print rounded-lg liquid-glass p-4 flex flex-col gap-3 h-full">
          <div
            role="tablist"
            aria-label="تصفية الطلبات"
            className="flex flex-wrap items-center gap-1.5 pb-1"
          >
            {filterTabs.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className="relative inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-label text-label-sm transition-colors"
                >
                  {active && (
                    <motion.span
                      layoutId="ordersFilterPill"
                      transition={SPRING_PILL}
                      className="absolute inset-0 rounded-full bg-primary shadow-sm"
                    />
                  )}
                  <span
                    className={`relative z-10 ${
                      active ? "text-on-primary" : "text-ink"
                    }`}
                  >
                    {tab.label}
                  </span>
                  <span
                    className={`relative z-10 rounded-full px-1.5 tabular-nums ${
                      active
                        ? "bg-surface-container/20 text-on-primary"
                        : "text-ink-muted"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Sleek RTL Client-Side Search Bar */}
          <div className="relative">
            <span
              className="material-symbols-outlined text-[18px] text-ink-muted pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            >
              search
            </span>
            <input
              type="search"
              dir="rtl"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث برقم الطلب (مثل 19 أو ORD-19)، اسم المنتج، اسم الزبون، أو رقم الهاتف..."
              aria-label="بحث في الطلبات"
              className="w-full rounded-full bg-surface-container/80 border border-outline/45 pr-10 pl-9 py-2 font-body text-body-sm text-ink placeholder:text-ink-muted/85 focus:outline-none focus:border-primary/70 focus:bg-surface-container transition-colors [&::-webkit-search-cancel-button]:hidden"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="مسح البحث"
                title="مسح البحث"
                className="absolute left-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-surface-variant/70 hover:bg-surface-variant text-ink-muted hover:text-ink flex items-center justify-center transition-colors font-label text-body-sm leading-none"
              >
                ×
              </button>
            )}
          </div>

          {/* Subtle cross-tab match hint when searching */}
          {normalizedSearchQuery && otherTabSearchMatches.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 px-1 text-label-sm text-ink-muted">
              <span>توجد نتائج أيضاً في:</span>
              {otherTabSearchMatches.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className="inline-flex items-center gap-1 rounded-full bg-surface-container/90 hover:bg-primary hover:text-on-primary border border-outline/40 px-2.5 py-0.5 font-label text-label-sm text-ink transition-colors tabular-nums"
                >
                  <span>{tab.label}</span>
                  <span className="opacity-80">({tab.count})</span>
                </button>
              ))}
            </div>
          )}

          <div className="flex-1 flex flex-col gap-2 overflow-y-auto max-h-[520px]">
            {filteredOrders.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-12 text-center gap-2">
                <span className="w-11 h-11 rounded-full bg-surface-container/80 text-ink-muted flex items-center justify-center">
                  <span className="material-symbols-outlined text-[22px]">
                    {normalizedSearchQuery ? "search_off" : "receipt_long"}
                  </span>
                </span>
                <p className="font-title text-body-md text-ink">
                  {normalizedSearchQuery
                    ? "لا توجد طلبات مطابقة للبحث"
                    : filter === "active"
                      ? "لا توجد طلبات قيد المتابعة حالياً"
                      : filter === "confirmed"
                        ? "لا توجد طلبات مؤكدة بعد"
                        : "لا توجد طلبات ملغاة"}
                </p>
                <p className="font-body text-body-sm text-ink-muted">
                  {normalizedSearchQuery
                    ? otherTabSearchMatches.length > 0
                      ? "جرّب الانتقال للتبويب الآخر أعلاه أو تعديل عبارة البحث."
                      : "جرّب البحث برقم الطلب أو اسم المنتج أو اسم الزبون أو رقم الهاتف."
                    : filter === "active"
                      ? "الطلبات الجديدة بانتظار التأكيد ستظهر هنا — والطلبات المؤكدة في تبويب «طلبات مؤكدة»."
                      : "ستظهر الطلبات هنا فور تحديث حالتها."}
                </p>
                {normalizedSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="mt-1 rounded-full bg-surface-container/90 hover:bg-surface-container border border-outline/45 px-3.5 py-1 font-label text-label-sm text-ink transition-colors"
                  >
                    مسح البحث
                  </button>
                )}
              </div>
            ) : (
              filteredOrders.map((order) => {
                const totals = getOrderTotals(order, productMap);
                const badge = statusBadge(order.status);
                const isSelected = order.id === selectedOrder?.id;

                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => setSelectedOrderId(order.id)}
                    className={`w-full text-right rounded-md p-3 flex items-center justify-between gap-3 transition-colors border ${
                      isSelected
                        ? "bg-surface-container/75 border-primary/45 shadow-sm"
                        : "hover:bg-surface-container/45 border-transparent"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-10 h-10 rounded-full bg-surface-container/90 border border-surface-container text-ink font-title text-body-md flex items-center justify-center shrink-0">
                        {order.customerName.charAt(0) || "ط"}
                      </span>
                      <div className="min-w-0">
                        <p className="font-title text-body-md text-ink truncate">
                          {order.customerName}
                        </p>
                        <p className="font-body text-label-sm text-ink-muted tabular-nums truncate">
                          #{order.orderNumber} • {order.customerAddress}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-title text-body-md text-ink tabular-nums">
                        {totals.total.toFixed(2)} د.أ
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-label text-label-sm ${badge.badgeClass}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* RTL Left (54%): Crisp Invoice / Order Preview Sheet */}
        {selectedOrder && selectedTotals ? (
          <article className="invoice-print-sheet rounded-lg bg-[#FCFBF9]/95 backdrop-blur-md border border-zinc-200/80 shadow-[0_14px_38px_-14px_rgba(15,23,42,0.14)] p-6 flex flex-col justify-between gap-5 h-full">
            <div className="flex flex-col gap-5">
              {/* Store & Invoice Header (Instagram-Only Scope) */}
              <header className="flex items-start justify-between gap-4 border-b border-zinc-200/80 pb-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-11 h-11 rounded-full bg-coral text-on-primary flex items-center justify-center font-headline text-title-md shadow-sm shrink-0">
                    د
                  </span>
                  <div className="min-w-0">
                    <h2 className="font-title text-title-md font-bold text-zinc-900 truncate">
                      {storeName || "دكان AI"} — عمّان
                    </h2>
                    <p className="font-body text-label-sm text-zinc-600 mt-0.5">
                      بوت إنستغرام الذكي
                    </p>
                  </div>
                </div>
                <div className="text-left shrink-0">
                  <span className="font-label text-label-sm text-zinc-600 block">
                    فاتورة الطلب
                  </span>
                  <span
                    dir="ltr"
                    className="inline-block font-title text-title-md font-bold text-zinc-900 tabular-nums tracking-tight mt-0.5"
                  >
                    #{selectedOrder.orderNumber}
                  </span>
                </div>
              </header>

              {/* Customer & Order Info Card (2-Column Grid) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-zinc-50/90 rounded-2xl p-4 border border-zinc-200/70 text-body-sm">
                <div className="flex flex-col gap-1 text-right">
                  <span className="font-label text-label-sm text-zinc-600 mb-0.5">
                    بيانات العميل
                  </span>
                  <p className="font-title text-body-md font-semibold text-zinc-900">
                    {selectedOrder.customerName}
                  </p>
                  <p className="text-zinc-600 leading-relaxed">
                    {selectedOrder.customerAddress}
                  </p>
                  <div className="pt-0.5">
                    <span
                      dir="ltr"
                      className="inline-block text-zinc-700 font-medium tabular-nums"
                    >
                      {selectedOrder.customerPhone}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-2.5 sm:text-left sm:border-r sm:border-zinc-200/70 sm:pr-4">
                  <span className="font-label text-label-sm text-zinc-600">
                    تفاصيل الطلب
                  </span>
                  <div>
                    <span className="font-label text-label-sm text-zinc-500 block">
                      تاريخ الطلب
                    </span>
                    <span className="font-title text-body-md font-semibold text-zinc-900 tabular-nums">
                      {selectedOrder.displayDate}
                    </span>
                  </div>
                  <div>
                    <span className="font-label text-label-sm text-zinc-500 block mb-1">
                      طريقة الدفع
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-label text-label-sm font-semibold border ${
                        selectedOrder.paymentMethod === "cliq"
                          ? "bg-sky/10 text-sky border-sky/25"
                          : "bg-zinc-200/70 text-zinc-800 border-zinc-300/70"
                      }`}
                    >
                      {selectedOrder.paymentMethod === "cod"
                        ? "الدفع عند الاستلام"
                        : "تحويل CliQ"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Itemized Invoice Table */}
              <div className="flex flex-col gap-3">
                <div>
                  <div className="grid grid-cols-12 items-center gap-2 bg-zinc-100/80 rounded-xl px-3.5 py-2.5 font-label text-label-sm font-semibold text-zinc-600">
                    <span className="col-span-5">المنتج</span>
                    <span className="col-span-2 text-center">الكمية</span>
                    <span className="col-span-2 text-left">السعر</span>
                    <span className="col-span-3 text-left">الإجمالي</span>
                  </div>
                  <div className="divide-y divide-zinc-200/75 text-body-sm sm:text-body-md">
                    {selectedOrder.items.map((item) => (
                      <div
                        key={item.id}
                        className="grid grid-cols-12 items-center gap-2 px-3.5 py-3"
                      >
                        <span className="col-span-5 font-medium text-zinc-900 break-words">
                          {item.productName}
                        </span>
                        <span className="col-span-2 text-center tabular-nums text-zinc-700 font-medium">
                          {item.quantity}
                        </span>
                        <span className="col-span-2 text-left tabular-nums text-zinc-600">
                          {item.unitPrice.toFixed(2)}
                        </span>
                        <span className="col-span-3 text-left tabular-nums font-semibold text-zinc-900 whitespace-nowrap">
                          {(item.unitPrice * item.quantity).toFixed(2)} د.أ
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Totals & Profit Summary Box */}
                <div className="rounded-2xl bg-zinc-50/90 border border-zinc-200/70 p-4 flex flex-col gap-2 text-body-sm">
                  <div className="flex items-center justify-between text-zinc-600">
                    <span>المجموع الفرعي</span>
                    <span className="tabular-nums font-medium text-zinc-900">
                      {selectedTotals.subtotal.toFixed(2)} د.أ
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-600">
                    <span>رسوم التوصيل ({selectedOrder.customerCity})</span>
                    <span className="tabular-nums font-medium text-zinc-900">
                      {selectedTotals.deliveryFee.toFixed(2)} د.أ
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-emerald-700 font-medium">
                    <span>صافي ربح الطلب (بعد تكلفة الشراء)</span>
                    <span className="font-bold tabular-nums">
                      +{selectedTotals.netProfit.toFixed(2)} د.أ
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-3 mt-1 border-t border-zinc-200 font-title text-title-lg font-bold text-zinc-900">
                    <span>الإجمالي</span>
                    <span className="tabular-nums">
                      {selectedTotals.total.toFixed(2)} د.أ
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer: Status Pill + Balanced RTL Action Bar */}
            <footer className="flex flex-col gap-3.5 pt-4 border-t border-zinc-200/80">
              {(() => {
                const st = statusBadge(selectedOrder.status);
                return (
                  <div
                    className={`inline-flex items-center gap-2 self-start rounded-full px-3 py-1 font-label text-label-sm font-semibold ${st.badgeClass}`}
                  >
                    <span className={`w-2 h-2 rounded-full ${st.dotClass}`} />
                    <span>{st.label}</span>
                  </div>
                );
              })()}

              <div className="no-print flex flex-wrap items-center gap-2.5">
                {selectedOrder.status === "pending" && (
                  <motion.button
                    type="button"
                    disabled={confirmingOrder}
                    whileTap={reduced ? undefined : { scale: 0.97 }}
                    onClick={() => void handleConfirmOrder()}
                    className="h-10 inline-flex items-center justify-center gap-1.5 rounded-full bg-zinc-900 text-white px-5 font-label text-label-md shadow-sm hover:bg-zinc-800 disabled:opacity-60 transition-colors"
                  >
                    <span
                      className="material-symbols-outlined text-[16px]"
                      aria-hidden="true"
                    >
                      check_circle
                    </span>
                    <span>{confirmingOrder ? "جاري التأكيد..." : "تأكيد الطلب"}</span>
                  </motion.button>
                )}

                <motion.button
                  type="button"
                  disabled={exportingExcel}
                  whileTap={reduced ? undefined : { scale: 0.97 }}
                  onClick={() => void handleExportExcel()}
                  className="h-10 inline-flex items-center justify-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 font-label text-label-md shadow-sm hover:bg-emerald-100/80 transition-colors disabled:opacity-60"
                >
                  {exportingExcel ? (
                    <span
                      className="w-3.5 h-3.5 rounded-full border-2 border-emerald-800/30 border-t-emerald-800 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <span
                      className="material-symbols-outlined text-[16px]"
                      aria-hidden="true"
                    >
                      table_view
                    </span>
                  )}
                  <span>تصدير الفاتورة (Excel)</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={reduced ? undefined : { scale: 0.97 }}
                  onClick={() => window.print()}
                  className="h-10 inline-flex items-center justify-center gap-1.5 rounded-full bg-white border border-zinc-300 text-zinc-800 px-4 font-label text-label-md shadow-sm hover:bg-zinc-50 transition-colors"
                >
                  <span
                    className="material-symbols-outlined text-[16px]"
                    aria-hidden="true"
                  >
                    print
                  </span>
                  <span>طباعة الفاتورة</span>
                </motion.button>

                {selectedOrder.status !== "cancelled" && (
                  <motion.button
                    type="button"
                    disabled={cancellingOrder}
                    whileTap={reduced ? undefined : { scale: 0.97 }}
                    onClick={() => void handleCancelOrder()}
                    className="h-10 inline-flex items-center justify-center gap-1.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 px-4 font-label text-label-md hover:bg-rose-100 disabled:opacity-60 transition-colors mr-auto"
                  >
                    <span>{cancellingOrder ? "جاري الإلغاء..." : "إلغاء الطلب"}</span>
                  </motion.button>
                )}
              </div>
            </footer>
          </article>
        ) : (
          <article className="rounded-lg bg-[#FCFBF9]/95 backdrop-blur-md border border-zinc-200/80 shadow-[0_14px_38px_-14px_rgba(15,23,42,0.14)] p-10 flex flex-col items-center justify-center text-center gap-2 h-full min-h-[320px]">
            <span className="w-12 h-12 rounded-full bg-zinc-100 border border-zinc-200/70 text-zinc-500 flex items-center justify-center">
              <span className="material-symbols-outlined text-[24px]">
                description
              </span>
            </span>
            <h2 className="font-title text-title-md font-semibold text-zinc-900">
              اختر طلباً لعرض التفاصيل
            </h2>
            <p className="font-body text-body-sm text-zinc-600">
              لا توجد فاتورة محددة للعرض حالياً.
            </p>
          </article>
        )}
      </section>

      {/* Manual Order Modal */}
      <AnimatePresence>
        {manualModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setManualModalOpen(false)}
            className="fixed inset-0 z-50 bg-primary/30 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div
              initial={
                reduced ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 12 }
              }
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={
                reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }
              }
              transition={SPRING_POPOVER}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-xl liquid-glass-popover p-6 flex flex-col gap-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-title text-title-lg text-ink">
                  إنشاء طلب يدوي جديد
                </h2>
                <button
                  type="button"
                  onClick={() => setManualModalOpen(false)}
                  aria-label="إغلاق"
                  className="w-8 h-8 rounded-full hover:bg-surface-variant/60 flex items-center justify-center text-ink-muted"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    close
                  </span>
                </button>
              </div>

              <form onSubmit={handleManualSubmit} className="flex flex-col gap-3">
                <div>
                  <label className="block font-label text-label-md text-ink mb-1">
                    اسم العميل
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="مثال: ليان العرموطي"
                    className="w-full rounded-DEFAULT bg-surface-container/85 border border-outline/60 px-3.5 py-2.5 text-body-md text-ink focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-label text-label-md text-ink mb-1">
                      رقم الهاتف
                    </label>
                    <input
                      type="text"
                      required
                      dir="ltr"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      className="w-full rounded-DEFAULT bg-surface-container/85 border border-outline/60 px-3.5 py-2.5 text-body-md text-ink tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-label text-label-md text-ink mb-1">
                      المحافظة
                    </label>
                    <select
                      value={customerCity}
                      onChange={(e) => setCustomerCity(e.target.value)}
                      className="w-full rounded-DEFAULT bg-surface-container/85 border border-outline/60 px-3 py-2.5 text-body-md text-ink focus:outline-none focus:border-primary"
                    >
                      <option value="عمّان">عمّان</option>
                      <option value="إربد">إربد</option>
                      <option value="الزرقاء">الزرقاء</option>
                      <option value="العقبة">العقبة</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-label text-label-md text-ink mb-1">
                    العنوان التفصيلي
                  </label>
                  <input
                    type="text"
                    required
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="مثال: عبدون، قرب السفارة"
                    className="w-full rounded-DEFAULT bg-surface-container/85 border border-outline/60 px-3.5 py-2.5 text-body-md text-ink focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="block font-label text-label-md text-ink mb-1">
                      المنتج
                    </label>
                    <select
                      value={productId}
                      onChange={(e) => setProductId(e.target.value)}
                      className="w-full rounded-DEFAULT bg-surface-container/85 border border-outline/60 px-3 py-2.5 text-body-md text-ink focus:outline-none focus:border-primary"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.price.toFixed(2)} د.أ)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-label text-label-md text-ink mb-1">
                      الكمية
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={quantity}
                      onChange={(e) => setQuantity(Number(e.target.value))}
                      className="w-full rounded-DEFAULT bg-surface-container/85 border border-outline/60 px-3 py-2.5 text-body-md text-ink tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-label text-label-md text-ink mb-1">
                    طريقة الدفع
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod("cod")}
                      className={`rounded-full py-2 font-label text-label-md border transition-colors ${
                        paymentMethod === "cod"
                          ? "bg-primary text-on-primary border-primary"
                          : "bg-surface-container/80 text-ink border-outline/50"
                      }`}
                    >
                      الدفع عند الاستلام
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod("cliq")}
                      className={`rounded-full py-2 font-label text-label-md border transition-colors ${
                        paymentMethod === "cliq"
                          ? "bg-primary text-on-primary border-primary"
                          : "bg-surface-container/80 text-ink border-outline/50"
                      }`}
                    >
                      تحويل CliQ
                    </button>
                  </div>
                </div>

                <motion.button
                  type="submit"
                  disabled={creatingManualOrder}
                  whileTap={reduced ? undefined : { scale: 0.97 }}
                  className="w-full rounded-full bg-primary text-on-primary py-3 font-label text-label-lg shadow-sm hover:bg-charcoal disabled:opacity-60 transition-colors mt-2"
                >
                  {creatingManualOrder ? "جاري حفظ الطلب..." : "حفظ الطلب"}
                </motion.button>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
