import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useStoreData } from "../context/StoreDataContext";
import {
  SPRING_PILL,
  SPRING_POPOVER,
} from "../components/motion/SpatialMotion";
import type { ConversationMode, PaymentMethod } from "../types";

type InboxFilter = "all" | "human" | "ai";

const TONE_CLASSES = {
  emerald: "bg-emerald-start/20 text-success-text",
  sky: "bg-sky/15 text-sky",
  coral: "bg-coral/15 text-coral",
  amber: "bg-amber/15 text-warning-text",
};

export function Inbox() {
  const {
    conversations,
    orders,
    products,
    error,
    toggleConversationMode,
    sendManualMessage,
    confirmOrder,
    createManualOrder,
  } = useStoreData();
  const reduced = useReducedMotion();

  const [filter, setFilter] = useState<InboxFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string>(
    conversations[0]?.id ?? ""
  );
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [togglingMode, setTogglingMode] = useState(false);
  const [confirmingOrder, setConfirmingOrder] = useState(false);
  const [confirmedBanner, setConfirmedBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    type: "error" | "success";
    text: string;
  } | null>(null);
  const [failedImgIds, setFailedImgIds] = useState<Record<string, boolean>>({});

  // Manual Order Modal (pre-filled from active conversation when no pending order exists)
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [creatingManualOrder, setCreatingManualOrder] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualPhone, setManualPhone] = useState("");
  const [manualCity, setManualCity] = useState("عمّان");
  const [manualAddress, setManualAddress] = useState("");
  const [manualPayment, setManualPayment] = useState<PaymentMethod>("cod");
  const [manualProductId, setManualProductId] = useState("");
  const [manualQuantity, setManualQuantity] = useState(1);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  function showToast(type: "error" | "success", text: string) {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ type, text });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((conv) => {
      if (filter !== "all" && conv.mode !== filter) return false;
      if (!q) return true;
      return (
        conv.customerName.toLowerCase().includes(q) ||
        conv.lastMessage.toLowerCase().includes(q) ||
        conv.instagramHandle.toLowerCase().includes(q)
      );
    });
  }, [conversations, filter, search]);

  const activeConversation =
    conversations.find((c) => c.id === selectedId) ??
    filteredConversations[0] ??
    conversations[0];

  // Auto-scroll chat thread to newest message on switch or live Realtime message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "end",
    });
  }, [activeConversation?.id, activeConversation?.messages.length, reduced]);

  // Find live pending order linked to this conversation or customer
  const pendingOrderForCustomer = useMemo(() => {
    if (!activeConversation) return null;
    return (
      orders.find(
        (o) =>
          o.status === "pending" &&
          (o.conversationId === activeConversation.id ||
            (Boolean(activeConversation.customerId) &&
              o.customerId === activeConversation.customerId))
      ) ?? null
    );
  }, [orders, activeConversation]);

  const displayedCartItems = useMemo(() => {
    if (pendingOrderForCustomer && pendingOrderForCustomer.items.length > 0) {
      return pendingOrderForCustomer.items;
    }
    return activeConversation?.extractedCart ?? [];
  }, [pendingOrderForCustomer, activeConversation]);

  const cartSummary = useMemo(() => {
    if (!activeConversation) {
      return { subtotal: 0, total: 0, profit: 0 };
    }
    const subtotal = displayedCartItems.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0
    );
    const cogs = displayedCartItems.reduce(
      (sum, item) => sum + item.unitCost * item.quantity,
      0
    );
    const deliveryFee = pendingOrderForCustomer
      ? pendingOrderForCustomer.deliveryFee
      : activeConversation.deliveryFee;
    return {
      subtotal,
      total: subtotal + deliveryFee,
      profit: Math.max(0, subtotal - cogs),
    };
  }, [activeConversation, displayedCartItems, pendingOrderForCustomer]);

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!activeConversation || !replyText.trim() || sending) return;
    setSending(true);
    try {
      const res = await sendManualMessage(activeConversation.id, replyText);
      if (res.ok) {
        setReplyText("");
      } else {
        showToast("error", res.error || "تعذّر إرسال الرد عبر إنستغرام.");
      }
    } finally {
      setSending(false);
    }
  }

  async function handleToggleMode(nextMode: ConversationMode) {
    if (!activeConversation || togglingMode) return;
    setTogglingMode(true);
    try {
      const res = await toggleConversationMode(activeConversation.id, nextMode);
      if (!res.ok) {
        showToast("error", res.error || "تعذّر تحديث حالة البوت.");
      } else {
        showToast(
          "success",
          nextMode === "human"
            ? "تم إيقاف البوت لهذه المحادثة — يمكنك الرد يدوياً الآن"
            : "تم إعادة تفعيل الرد التلقائي للبوت لهذه المحادثة"
        );
      }
    } finally {
      setTogglingMode(false);
    }
  }

  function openPrefilledManualOrderModal() {
    if (!activeConversation) return;
    const knownCities = ["عمّان", "إربد", "الزرقاء", "العقبة"];
    setManualName(activeConversation.customerName || "");
    setManualPhone(
      activeConversation.customerPhone && activeConversation.customerPhone !== "—"
        ? activeConversation.customerPhone
        : "+962 79 "
    );
    setManualCity(
      knownCities.includes(activeConversation.customerCity)
        ? activeConversation.customerCity
        : "عمّان"
    );
    setManualAddress(
      activeConversation.customerAddress &&
        activeConversation.customerAddress !== "—"
        ? activeConversation.customerAddress
        : ""
    );
    setManualPayment("cod");
    setManualProductId(products[0]?.id ?? "");
    setManualQuantity(1);
    setManualModalOpen(true);
  }

  async function handleConfirmCartOrder() {
    if (!activeConversation || confirmingOrder) return;
    if (pendingOrderForCustomer) {
      setConfirmingOrder(true);
      try {
        const res = await confirmOrder(pendingOrderForCustomer.id);
        if (res.ok) {
          setConfirmedBanner(
            `تم تأكيد الطلب #${pendingOrderForCustomer.orderNumber} بنجاح`
          );
          window.setTimeout(() => setConfirmedBanner(null), 3500);
        } else {
          showToast("error", res.error || "تعذّر تأكيد الطلب.");
        }
      } finally {
        setConfirmingOrder(false);
      }
      return;
    }

    openPrefilledManualOrderModal();
  }

  async function handleManualOrderSubmit(e: FormEvent) {
    e.preventDefault();
    if (!manualName.trim() || !manualProductId || creatingManualOrder) return;
    setCreatingManualOrder(true);
    try {
      const res = await createManualOrder({
        customerId: activeConversation?.customerId,
        conversationId: activeConversation?.id ?? null,
        customerName: manualName,
        customerPhone: manualPhone,
        customerCity: manualCity,
        customerAddress: manualAddress || "وسط المدينة",
        paymentMethod: manualPayment,
        productId: manualProductId,
        quantity: manualQuantity,
      });
      if (res.ok) {
        setManualModalOpen(false);
        setConfirmedBanner("تم إنشاء الطلب اليدوي وحفظه بنجاح");
        window.setTimeout(() => setConfirmedBanner(null), 3500);
      } else {
        showToast("error", res.error || "تعذّر إنشاء الطلب اليدوي.");
      }
    } finally {
      setCreatingManualOrder(false);
    }
  }

  const filterTabs: { id: InboxFilter; label: string }[] = [
    { id: "all", label: "الكل" },
    { id: "human", label: "يحتاج تدخل" },
    { id: "ai", label: "رد تلقائي" },
  ];

  return (
    <div className="flex flex-col gap-4 flex-1">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div>
          <h1 className="font-headline text-headline-lg text-ink">
            صندوق الوارد
          </h1>
          <p className="font-body text-body-sm text-ink/85">
            محادثات رسائل إنستغرام المباشرة وإدارة ردود البوت الذكي
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-success/15 text-success-text px-3 py-1 font-label text-label-md">
          <span className="w-2 h-2 rounded-full bg-success animate-pulse" />
          البوت متصل ويرد تلقائياً على إنستغرام
        </span>
      </div>

      {error && (
        <div className="rounded-lg bg-danger/10 border border-danger/25 px-4 py-3 text-body-sm text-danger-text">
          تعذّر تحميل المحادثات: {error}
        </div>
      )}

      {/* Live Feedback Toast (Error / Success) */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            role="status"
            className={`rounded-full liquid-glass-popover px-4 py-2 self-start text-label-md font-medium flex items-center gap-2 border ${
              toast.type === "error"
                ? "text-danger-text border-danger/30 bg-danger/10"
                : "text-success-text border-success/30 bg-success/10"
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

      {conversations.length === 0 ? (
        <section className="flex-1 rounded-lg liquid-glass p-10 flex flex-col items-center justify-center text-center gap-2 min-h-[380px]">
          <span className="w-12 h-12 rounded-full bg-surface-container/80 text-ink-muted flex items-center justify-center">
            <span className="material-symbols-outlined text-[24px]">
              chat_bubble_outline
            </span>
          </span>
          <h2 className="font-title text-title-lg text-ink">
            لا توجد محادثات حالياً
          </h2>
          <p className="font-body text-body-sm text-ink-muted max-w-sm">
            ستظهر محادثات رسائل إنستغرام المباشرة هنا تلقائياً فور وصول أول رسالة
            من عملائك.
          </p>
        </section>
      ) : (
      /* 3-Column Spatial Glass Workspace */
      <section className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Right Column (3 cols): Searchable Instagram Conversations */}
        <aside className="lg:col-span-3 rounded-lg liquid-glass p-3.5 shadow-sm flex flex-col gap-3">
          <div className="flex items-center gap-2 rounded-full bg-surface-container/80 border border-surface-container px-3 py-1.5">
            <span
              className="material-symbols-outlined text-[16px] text-ink-muted"
              aria-hidden="true"
            >
              search
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث في المحادثات..."
              aria-label="بحث في المحادثات"
              className="bg-transparent border-0 p-0 text-body-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-0 w-full"
            />
          </div>

          <div className="flex items-center gap-1 rounded-full bg-surface-container/60 p-1">
            {filterTabs.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className="relative flex-1 rounded-full py-1 font-label text-label-sm transition-colors"
                >
                  {active && (
                    <motion.span
                      layoutId="inboxFilterPill"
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

          <div className="flex flex-col gap-2 overflow-y-auto max-h-[520px]">
            {filteredConversations.map((conv) => {
              const isSelected = conv.id === activeConversation?.id;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setSelectedId(conv.id)}
                  className={`w-full text-right rounded-md p-3 flex items-start gap-2.5 transition-colors border ${
                    isSelected
                      ? "bg-surface-container border-primary/25 shadow-sm"
                      : "bg-surface-container/55 hover:bg-surface-container/85 border-surface-container"
                  }`}
                >
                  <span
                    className={`w-9 h-9 rounded-full font-title text-body-md flex items-center justify-center shrink-0 ${
                      TONE_CLASSES[conv.avatarTone]
                    }`}
                  >
                    {conv.avatarLetter}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-title text-body-md text-ink truncate">
                        {conv.customerName}
                      </span>
                      <span className="font-label text-label-sm text-ink-muted tabular-nums shrink-0">
                        {conv.lastTime}
                      </span>
                    </div>
                    <p className="font-body text-body-sm text-ink-muted truncate">
                      {conv.lastMessage}
                    </p>
                    <span
                      className={`inline-block mt-1 rounded-full px-2 py-0.5 font-label text-label-sm ${
                        conv.mode === "human"
                          ? "bg-amber/15 text-warning-text"
                          : "bg-success/15 text-success-text"
                      }`}
                    >
                      {conv.mode === "human" ? "يحتاج تدخل" : "رد تلقائي"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Middle Column (5 cols): Active Chat Thread */}
        {activeConversation && (
          <section className="lg:col-span-5 rounded-lg liquid-glass p-4 shadow-sm flex flex-col justify-between gap-4 min-h-[480px]">
            {/* Chat Header with Manual Override Toggle */}
            <div className="flex flex-wrap items-center justify-between border-b border-outline/40 pb-3 gap-2">
              <div className="flex items-center gap-2.5">
                <span
                  className={`w-9 h-9 rounded-full font-title text-body-md flex items-center justify-center ${
                    TONE_CLASSES[activeConversation.avatarTone]
                  }`}
                >
                  {activeConversation.avatarLetter}
                </span>
                <div>
                  <h2 className="font-title text-title-md text-ink">
                    {activeConversation.customerName}
                  </h2>
                  <p className="font-body text-label-sm text-ink-muted">
                    {activeConversation.instagramHandle} • إنستغرام DM
                  </p>
                </div>
              </div>

              <label
                className={`relative inline-flex items-center gap-2 ${
                  togglingMode ? "opacity-60 cursor-wait" : "cursor-pointer"
                }`}
              >
                <span className="font-label text-label-sm text-ink">
                  إيقاف البوت والرد يدوياً
                </span>
                <input
                  type="checkbox"
                  disabled={togglingMode}
                  checked={activeConversation.mode === "human"}
                  onChange={(e) =>
                    void handleToggleMode(e.target.checked ? "human" : "ai")
                  }
                  className="sr-only peer"
                />
                <span className="w-9 h-5 rounded-full bg-outline peer-checked:bg-primary relative transition-colors after:content-[''] after:absolute after:top-0.5 after:right-0.5 after:w-4 after:h-4 after:rounded-full after:bg-surface-container after:transition-transform peer-checked:after:-translate-x-4" />
              </label>
            </div>

            {/* Messages */}
            <div className="flex flex-col gap-3 flex-1 overflow-y-auto max-h-[380px] py-2">
              {activeConversation.messages.map((msg) => {
                const isCustomer = msg.sender === "customer";
                return (
                  <motion.div
                    key={msg.id}
                    initial={reduced ? undefined : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2 }}
                    className={`max-w-[84%] rounded-lg p-3 shadow-sm ${
                      isCustomer
                        ? "self-start rounded-tr-sm bg-surface-container border border-surface-container text-ink"
                        : "self-end rounded-tl-sm bg-primary text-on-primary"
                    }`}
                  >
                    <p className="font-body text-body-md leading-relaxed whitespace-pre-wrap break-words">
                      {msg.body}
                    </p>
                    <span
                      className={`block mt-1 font-label text-label-sm tabular-nums ${
                        isCustomer ? "text-ink-muted" : "text-on-primary/70"
                      }`}
                    >
                      {msg.timestamp}
                      {!isCustomer && (
                        <span>
                          {" "}
                          • {msg.sender === "human" ? "رد يدوي" : "البوت الذكي"}
                        </span>
                      )}
                    </span>
                  </motion.div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* Reply Input Bar */}
            <form
              onSubmit={(e) => void handleSend(e)}
              className="flex items-center gap-2 rounded-full bg-surface-container/85 border border-surface-container px-3.5 py-2"
            >
              <input
                type="text"
                value={replyText}
                disabled={sending}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="اكتب ردك اليدوي على إنستغرام..."
                aria-label="اكتب ردك"
                className="flex-1 bg-transparent border-0 p-0 text-body-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-0 disabled:opacity-60"
              />
              <motion.button
                type="submit"
                disabled={sending || !replyText.trim()}
                whileTap={reduced ? undefined : { scale: 0.94 }}
                aria-label="إرسال الرد"
                className="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center hover:bg-charcoal transition-colors shrink-0 disabled:opacity-55 disabled:cursor-not-allowed"
              >
                {sending ? (
                  <span
                    className="w-4 h-4 rounded-full border-2 border-on-primary/35 border-t-on-primary animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <span
                    className="material-symbols-outlined text-[16px]"
                    aria-hidden="true"
                  >
                    send
                  </span>
                )}
              </motion.button>
            </form>
          </section>
        )}

        {/* Left Column (4 cols): Customer Details + Cart Items + 1-Click Confirm */}
        {activeConversation && (
          <aside className="lg:col-span-4 rounded-lg liquid-glass p-4 shadow-sm flex flex-col justify-between gap-4">
            <div className="flex flex-col gap-4">
              <h2 className="font-title text-title-lg text-ink border-b border-outline/40 pb-3">
                تفاصيل العميل والسلة
              </h2>

              <div className="rounded-md bg-surface-container/75 border border-surface-container p-3.5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md text-ink-muted">
                    الاسم
                  </span>
                  <span className="font-title text-body-md text-ink">
                    {activeConversation.customerName}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md text-ink-muted">
                    رقم الهاتف
                  </span>
                  <span
                    className="font-body text-body-md text-ink tabular-nums"
                    dir="ltr"
                  >
                    {activeConversation.customerPhone}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md text-ink-muted">
                    العنوان
                  </span>
                  <span className="font-body text-body-md text-ink">
                    {activeConversation.customerAddress}
                  </span>
                </div>
              </div>

              {/* Cart Items / Live Pending Order */}
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md text-ink-muted">
                    {pendingOrderForCustomer
                      ? `طلب معلق #${pendingOrderForCustomer.orderNumber}`
                      : "المنتجات المستخرجة تلقائياً"}
                  </span>
                  {pendingOrderForCustomer && (
                    <span className="rounded-full bg-amber/15 text-warning-text px-2 py-0.5 font-label text-label-sm">
                      بانتظار التأكيد
                    </span>
                  )}
                </div>

                {displayedCartItems.length === 0 ? (
                  <p className="rounded-md bg-surface-container/50 border border-surface-container p-3 font-body text-body-sm text-ink-muted text-center">
                    لا يوجد طلب معلق حالياً — اضغط «تأكيد الطلب» لإنشاء طلب يدوي
                    ببيانات هذا العميل.
                  </p>
                ) : (
                  displayedCartItems.map((item) => {
                    const imgKey = `${item.productId}-${item.imageUrl}`;
                    const showImg =
                      Boolean(item.imageUrl) && !failedImgIds[imgKey];
                    return (
                      <div
                        key={item.productId}
                        className="rounded-md bg-surface-container/75 border border-surface-container p-2.5 flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {showImg ? (
                            <img
                              src={item.imageUrl}
                              alt={item.productName}
                              onError={() =>
                                setFailedImgIds((prev) => ({
                                  ...prev,
                                  [imgKey]: true,
                                }))
                              }
                              className="w-10 h-10 rounded-sm object-cover shrink-0 bg-surface-variant"
                            />
                          ) : (
                            <span className="w-10 h-10 rounded-sm bg-surface-variant/80 text-ink-muted flex items-center justify-center shrink-0">
                              <span className="material-symbols-outlined text-[18px]">
                                inventory_2
                              </span>
                            </span>
                          )}
                          <div className="min-w-0">
                            <p className="font-title text-body-sm text-ink truncate">
                              {item.productName}
                            </p>
                            <p className="font-body text-label-sm text-ink-muted tabular-nums">
                              الكمية: {item.quantity}
                            </p>
                          </div>
                        </div>
                        <span className="font-title text-body-md text-ink tabular-nums shrink-0">
                          {(item.unitPrice * item.quantity).toFixed(2)} د.أ
                        </span>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="border-t border-outline/40 pt-3 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-body-sm text-ink-muted">
                  <span>التوصيل ({activeConversation.customerCity})</span>
                  <span className="tabular-nums">
                    {activeConversation.deliveryFee.toFixed(2)} د.أ
                  </span>
                </div>
                <div className="flex items-center justify-between text-body-sm text-success-text">
                  <span>صافي الربح المتوقع</span>
                  <span className="font-semibold tabular-nums">
                    +{cartSummary.profit.toFixed(2)} د.أ
                  </span>
                </div>
                <div className="flex items-center justify-between font-title text-title-md text-ink pt-1">
                  <span>الإجمالي</span>
                  <span className="tabular-nums">
                    {cartSummary.total.toFixed(2)} د.أ
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <AnimatePresence>
                {confirmedBanner && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    className="rounded-md bg-success/15 text-success-text px-3 py-2 text-center font-label text-label-md"
                  >
                    {confirmedBanner}
                  </motion.div>
                )}
              </AnimatePresence>

              <motion.button
                type="button"
                disabled={confirmingOrder}
                whileTap={reduced ? undefined : { scale: 0.97 }}
                onClick={() => void handleConfirmCartOrder()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary text-on-primary py-3 font-label text-label-lg shadow-sm hover:bg-charcoal transition-colors disabled:opacity-60"
              >
                {confirmingOrder ? (
                  <span
                    className="w-4 h-4 rounded-full border-2 border-on-primary/35 border-t-on-primary animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <span
                    className="material-symbols-outlined text-[18px]"
                    aria-hidden="true"
                  >
                    check_circle
                  </span>
                )}
                <span>
                  {pendingOrderForCustomer
                    ? `تأكيد الطلب #${pendingOrderForCustomer.orderNumber}`
                    : "تأكيد الطلب"}
                </span>
              </motion.button>
            </div>
          </aside>
        )}
      </section>
      )}

      {/* Pre-filled Manual Order Modal (opened when customer has no pending DB order) */}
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
                  إنشاء طلب يدوي للعميل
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

              <form
                onSubmit={handleManualOrderSubmit}
                className="flex flex-col gap-3"
              >
                <div>
                  <label className="block font-label text-label-md text-ink mb-1">
                    اسم العميل
                  </label>
                  <input
                    type="text"
                    required
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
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
                      value={manualPhone}
                      onChange={(e) => setManualPhone(e.target.value)}
                      className="w-full rounded-DEFAULT bg-surface-container/85 border border-outline/60 px-3.5 py-2.5 text-body-md text-ink tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-label text-label-md text-ink mb-1">
                      المحافظة
                    </label>
                    <select
                      value={manualCity}
                      onChange={(e) => setManualCity(e.target.value)}
                      className="w-full rounded-DEFAULT bg-surface-container/85 border border-outline/60 px-3.5 py-2.5 text-body-md text-ink focus:outline-none focus:border-primary"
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
                    value={manualAddress}
                    onChange={(e) => setManualAddress(e.target.value)}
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
                      value={manualProductId}
                      onChange={(e) => setManualProductId(e.target.value)}
                      className="w-full rounded-DEFAULT bg-surface-container/85 border border-outline/60 px-3.5 py-2.5 text-body-md text-ink focus:outline-none focus:border-primary"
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
                      value={manualQuantity}
                      onChange={(e) =>
                        setManualQuantity(Math.max(1, Number(e.target.value)))
                      }
                      className="w-full rounded-DEFAULT bg-surface-container/85 border border-outline/60 px-3.5 py-2.5 text-body-md text-ink tabular-nums focus:outline-none focus:border-primary"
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
                      onClick={() => setManualPayment("cod")}
                      className={`rounded-full py-2 font-label text-label-md border transition-colors ${
                        manualPayment === "cod"
                          ? "bg-primary text-on-primary border-primary"
                          : "bg-surface-container/80 text-ink border-outline/50"
                      }`}
                    >
                      الدفع عند الاستلام
                    </button>
                    <button
                      type="button"
                      onClick={() => setManualPayment("cliq")}
                      className={`rounded-full py-2 font-label text-label-md border transition-colors ${
                        manualPayment === "cliq"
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
