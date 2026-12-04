import { useMemo, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useStoreData } from "../context/StoreDataContext";
import { SPRING_PILL } from "../components/motion/SpatialMotion";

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
    error,
    toggleConversationMode,
    sendManualMessage,
    createOrderFromConversation,
  } = useStoreData();
  const reduced = useReducedMotion();

  const [filter, setFilter] = useState<InboxFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string>(
    conversations[0]?.id ?? ""
  );
  const [replyText, setReplyText] = useState("");
  const [confirmedBanner, setConfirmedBanner] = useState<string | null>(null);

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

  const cartSummary = useMemo(() => {
    if (!activeConversation) {
      return { subtotal: 0, total: 0, profit: 0 };
    }
    const subtotal = activeConversation.extractedCart.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0
    );
    const cogs = activeConversation.extractedCart.reduce(
      (sum, item) => sum + item.unitCost * item.quantity,
      0
    );
    return {
      subtotal,
      total: subtotal + activeConversation.deliveryFee,
      profit: Math.max(0, subtotal - cogs),
    };
  }, [activeConversation]);

  function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!activeConversation || !replyText.trim()) return;
    sendManualMessage(activeConversation.id, replyText);
    setReplyText("");
  }

  function handleConfirmCartOrder() {
    if (!activeConversation) return;
    const created = createOrderFromConversation(activeConversation.id);
    if (created) {
      setConfirmedBanner(`تم تثبيت الطلب #${created.orderNumber} بنجاح`);
      window.setTimeout(() => setConfirmedBanner(null), 3500);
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

              <label className="relative inline-flex items-center gap-2 cursor-pointer">
                <span className="font-label text-label-sm text-ink">
                  إيقاف البوت والرد يدوياً
                </span>
                <input
                  type="checkbox"
                  checked={activeConversation.mode === "human"}
                  onChange={(e) =>
                    toggleConversationMode(
                      activeConversation.id,
                      e.target.checked ? "human" : "ai"
                    )
                  }
                  className="sr-only peer"
                />
                <span className="w-9 h-5 rounded-full bg-outline peer-checked:bg-primary relative transition-colors after:content-[''] after:absolute after:top-0.5 after:right-0.5 after:w-4 after:h-4 after:rounded-full after:bg-surface-container after:transition-transform peer-checked:after:-translate-x-4" />
              </label>
            </div>

            {/* Messages */}
            <div className="flex flex-col gap-3 flex-1 justify-end overflow-y-auto max-h-[380px] py-2">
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
                    <p className="font-body text-body-md leading-relaxed">
                      {msg.body}
                    </p>
                    <span
                      className={`block mt-1 font-label text-label-sm tabular-nums ${
                        isCustomer ? "text-ink-muted" : "text-on-primary/70"
                      }`}
                    >
                      {msg.timestamp}
                    </span>
                  </motion.div>
                );
              })}
            </div>

            {/* Reply Input Bar */}
            <form
              onSubmit={handleSend}
              className="flex items-center gap-2 rounded-full bg-surface-container/85 border border-surface-container px-3.5 py-2"
            >
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="اكتب ردك اليدوي على إنستغرام..."
                aria-label="اكتب ردك"
                className="flex-1 bg-transparent border-0 p-0 text-body-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-0"
              />
              <motion.button
                type="submit"
                whileTap={reduced ? undefined : { scale: 0.94 }}
                aria-label="إرسال الرد"
                className="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center hover:bg-charcoal transition-colors shrink-0"
              >
                <span
                  className="material-symbols-outlined text-[16px]"
                  aria-hidden="true"
                >
                  send
                </span>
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

              {/* Cart Items */}
              <div className="flex flex-col gap-2.5">
                <span className="font-label text-label-md text-ink-muted">
                  المنتجات المستخرجة تلقائياً
                </span>
                {activeConversation.extractedCart.map((item) => (
                  <div
                    key={item.productId}
                    className="rounded-md bg-surface-container/75 border border-surface-container p-2.5 flex items-center justify-between gap-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={item.imageUrl}
                        alt={item.productName}
                        className="w-10 h-10 rounded-sm object-cover shrink-0 bg-surface-variant"
                      />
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
                ))}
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
                whileTap={reduced ? undefined : { scale: 0.97 }}
                onClick={handleConfirmCartOrder}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary text-on-primary py-3 font-label text-label-lg shadow-sm hover:bg-charcoal transition-colors"
              >
                <span
                  className="material-symbols-outlined text-[18px]"
                  aria-hidden="true"
                >
                  check_circle
                </span>
                <span>تأكيد الطلب</span>
              </motion.button>
            </div>
          </aside>
        )}
      </section>
      )}
    </div>
  );
}
