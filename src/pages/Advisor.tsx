import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useSearchParams } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useStoreData } from "../context/StoreDataContext";
import {
  buildSnapshotSummary,
  fetchFinancialSnapshot,
  fetchTodayInsight,
  invokeAdvisor,
} from "../services/advisorService";
import type { AdvisorChatMessage, FinancialSnapshot } from "../types";
import { AnimatedNumber } from "../components/motion/AnimatedNumber";
import {
  StaggerCard,
  StaggerSection,
} from "../components/motion/SpatialMotion";

const STARTER_PROMPTS = [
  "أي منتج بحققلي أعلى صافي ربح؟",
  "شو أفضل حملة إعلانية أعملها هذا الأسبوع؟",
  "كيف أرفع هامش ربحي؟",
  "لخّصلي أداء متجري اليوم",
];

function nowArabicTime(): string {
  return new Date().toLocaleTimeString("ar-JO", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function Advisor() {
  const { storeId, metrics, products } = useStoreData();
  const [searchParams, setSearchParams] = useSearchParams();
  const reduced = useReducedMotion();

  const [snapshot, setSnapshot] = useState<FinancialSnapshot | null>(null);
  const [financialTip, setFinancialTip] = useState("");
  const [marketingTip, setMarketingTip] = useState("");
  const [alertTip, setAlertTip] = useState<string | null>(null);
  const [adviceNotice, setAdviceNotice] = useState<string | null>(null);
  const [refreshingAdvice, setRefreshingAdvice] = useState(false);

  const [messages, setMessages] = useState<AdvisorChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const handledInitialQueryRef = useRef<string | null>(null);

  const lowStockCount = useMemo(
    () =>
      snapshot
        ? snapshot.low_stock_products.length
        : products.filter((p) => p.stockQuantity <= p.lowStockThreshold).length,
    [products, snapshot]
  );

  const loadSnapshotAndAdvice = useCallback(
    async (forceGenerate = false) => {
      if (!storeId) return;
      setRefreshingAdvice(true);
      setAdviceNotice(null);
      try {
        const liveSnapshot = await fetchFinancialSnapshot(storeId);
        if (liveSnapshot) {
          setSnapshot(liveSnapshot);
        }

        if (!forceGenerate) {
          const cached = await fetchTodayInsight(storeId);
          if (cached?.financial_tip || cached?.marketing_tip) {
            setFinancialTip(cached.financial_tip);
            setMarketingTip(cached.marketing_tip);
            setAlertTip(cached.alert_tip ?? null);
            return;
          }

          const summary = buildSnapshotSummary(liveSnapshot);
          setFinancialTip(summary.financial_tip);
          setMarketingTip(summary.marketing_tip);
          setAlertTip(summary.alert_tip);
          return;
        }

        const res = await invokeAdvisor({ mode: "daily_advice" });
        if (res.insight) {
          setFinancialTip(res.insight.financial_tip);
          setMarketingTip(res.insight.marketing_tip);
          setAlertTip(res.insight.alert_tip);
        }
        if (res.isConfigNotice && res.errorMessage) {
          setAdviceNotice(res.errorMessage);
        }
      } catch {
        setAdviceNotice("تعذّر توليد نصيحة اليوم حالياً. يرجى المحاولة لاحقاً.");
      } finally {
        setRefreshingAdvice(false);
      }
    },
    [storeId]
  );

  useEffect(() => {
    void loadSnapshotAndAdvice(false);
  }, [loadSnapshotAndAdvice]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const sendQuestion = useCallback(
    async (questionText: string) => {
      const trimmed = questionText.trim();
      if (!trimmed || sending) return;

      const priorHistory = messages
        .filter((m) => !m.isConfigNotice)
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.content }));

      const userMsg: AdvisorChatMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        content: trimmed,
        timestamp: nowArabicTime(),
      };

      setMessages((prev) => [...prev, userMsg]);
      setInput("");
      setSending(true);

      try {
        const res = await invokeAdvisor({
          mode: "chat",
          question: trimmed,
          history: priorHistory,
        });

        const assistantMsg: AdvisorChatMessage = {
          id: `a-${Date.now()}`,
          role: "assistant",
          content:
            res.reply ||
            res.errorMessage ||
            "تم استلام سؤالك وتحليل أرقام المتجر. جرّب صياغة السؤال بتفاصيل إضافية.",
          timestamp: nowArabicTime(),
          isConfigNotice: res.isConfigNotice,
        };
        setMessages((prev) => [...prev, assistantMsg]);
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: "assistant",
            content:
              err instanceof Error
                ? err.message
                : "تعذّر الوصول إلى خدمة المستشار الذكي حالياً.",
            timestamp: nowArabicTime(),
            isConfigNotice: true,
          },
        ]);
      } finally {
        setSending(false);
      }
    },
    [messages, sending]
  );

  // Immediately submit question arriving from the Top Floating AI Command Bar (?q=...)
  useEffect(() => {
    const q = searchParams.get("q");
    if (q && storeId && handledInitialQueryRef.current !== q) {
      handledInitialQueryRef.current = q;
      setSearchParams({}, { replace: true });
      void sendQuestion(q);
    }
  }, [searchParams, sendQuestion, setSearchParams, storeId]);

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void sendQuestion(input);
  }

  const displayRevenue = snapshot?.total_revenue ?? metrics.totalRevenue;
  const displayProfit = snapshot?.net_profit ?? metrics.netProfit;
  const displayMargin = snapshot?.profit_margin_pct ?? metrics.profitMarginPct;

  return (
    <div className="flex flex-col gap-4 flex-1">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="font-display text-display-lg-mobile md:text-display-lg text-ink">
            المستشار الذكي
          </h1>
          <p className="font-body text-body-md text-ink-muted mt-0.5">
            تحليل مالي وتسويقي مباشر مبني 100% على أرقام متجرك الحقيقية
          </p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full liquid-glass-pill px-3.5 py-1.5 font-label text-label-sm text-ink">
          <span
            className="w-2.5 h-2.5 rounded-full bg-gradient-to-tr from-orb-indigo via-orb-purple to-sky shadow-[0_0_8px_rgba(139,92,246,0.75)]"
            aria-hidden="true"
          />
          <span>حسابات مباشرة من قاعدة البيانات</span>
        </span>
      </div>

      {/* Full-Height 2-Column Spatial Glass Split (4 cols | 8 cols) */}
      <StaggerSection className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch min-h-[560px]">
        {/* Right Column (4 cols — ملخص اليوم والتوصيات) */}
        <StaggerCard className="lg:col-span-4 rounded-lg liquid-glass p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-outline/35 pb-3">
              <h2 className="font-title text-title-md text-ink">
                ملخص اليوم والتوصيات
              </h2>
              <motion.button
                type="button"
                whileTap={reduced ? undefined : { scale: 0.95 }}
                disabled={refreshingAdvice}
                onClick={() => void loadSnapshotAndAdvice(true)}
                className="inline-flex items-center gap-1 rounded-full bg-surface-container/85 border border-surface-container px-3 py-1 font-label text-label-sm text-ink hover:bg-surface-container transition-colors disabled:opacity-50"
              >
                <span
                  className={`material-symbols-outlined text-[15px] ${
                    refreshingAdvice ? "animate-spin" : ""
                  }`}
                  aria-hidden="true"
                >
                  refresh
                </span>
                <span>توليد نصيحة اليوم</span>
              </motion.button>
            </div>

            {/* Live Financial Snapshot Strip */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-md bg-surface-container/75 border border-surface-container p-3">
                <span className="font-label text-label-sm text-ink-muted block">
                  إجمالي الإيرادات
                </span>
                <p className="font-title text-title-md text-ink tabular-nums mt-0.5">
                  <AnimatedNumber
                    value={displayRevenue}
                    decimals={2}
                    suffix=" د.أ"
                  />
                </p>
              </div>

              <div className="rounded-md bg-surface-container/75 border border-surface-container p-3">
                <span className="font-label text-label-sm text-ink-muted block">
                  صافي الأرباح
                </span>
                <p className="font-title text-title-md text-success-text tabular-nums mt-0.5">
                  <AnimatedNumber
                    value={displayProfit}
                    decimals={2}
                    suffix=" د.أ"
                  />
                </p>
              </div>

              <div className="rounded-md bg-surface-container/75 border border-surface-container p-3">
                <span className="font-label text-label-sm text-ink-muted block">
                  هامش الربح
                </span>
                <p className="font-title text-title-md text-ink tabular-nums mt-0.5">
                  <AnimatedNumber
                    value={displayMargin}
                    decimals={1}
                    suffix="%"
                  />
                </p>
              </div>

              <div className="rounded-md bg-surface-container/75 border border-surface-container p-3">
                <span className="font-label text-label-sm text-ink-muted block">
                  مخزون منخفض
                </span>
                <p className="font-title text-title-md text-warning-text tabular-nums mt-0.5">
                  <AnimatedNumber value={lowStockCount} suffix=" منتج" />
                </p>
              </div>
            </div>

            {/* Daily Advice Cards */}
            <div className="flex flex-col gap-3">
              {adviceNotice && (
                <div className="rounded-md bg-amber/15 border border-amber/30 p-3 font-body text-label-sm text-warning-text">
                  {adviceNotice}
                </div>
              )}
              <div className="rounded-md bg-surface-container/80 border border-surface-container p-3.5 flex flex-col gap-1.5">
                <span className="self-start inline-flex items-center gap-1 rounded-full bg-success/15 text-success-text px-2.5 py-0.5 font-label text-label-sm">
                  <span
                    className="material-symbols-outlined text-[13px]"
                    aria-hidden="true"
                  >
                    account_balance_wallet
                  </span>
                  نصيحة مالية
                </span>
                <p className="font-body text-body-sm text-ink leading-relaxed">
                  {financialTip ||
                    "جاري قراءة اللقطة المالية لمتجرك وتجهيز النصيحة..."}
                </p>
              </div>

              <div className="rounded-md bg-surface-container/80 border border-surface-container p-3.5 flex flex-col gap-1.5">
                <span className="self-start inline-flex items-center gap-1 rounded-full bg-coral/15 text-coral px-2.5 py-0.5 font-label text-label-sm">
                  <span
                    className="material-symbols-outlined text-[13px]"
                    aria-hidden="true"
                  >
                    campaign
                  </span>
                  نصيحة تسويقية
                </span>
                <p className="font-body text-body-sm text-ink leading-relaxed">
                  {marketingTip ||
                    "جاري تحليل المنتجات الأعلى مبيعاً والمحافظات..."}
                </p>
              </div>

              {alertTip && (
                <div className="rounded-md bg-amber/15 border border-amber/30 p-3.5 flex flex-col gap-1">
                  <span className="self-start inline-flex items-center gap-1 rounded-full bg-surface-container/80 text-warning-text px-2.5 py-0.5 font-label text-label-sm">
                    <span
                      className="material-symbols-outlined text-[13px]"
                      aria-hidden="true"
                    >
                      notification_important
                    </span>
                    تنبيه مهم
                  </span>
                  <p className="font-body text-body-sm text-ink leading-relaxed">
                    {alertTip}
                  </p>
                </div>
              )}
            </div>
          </div>
        </StaggerCard>

        {/* Left Column (8 cols — محادثة المستشار الذكي) */}
        <StaggerCard className="lg:col-span-8 rounded-lg liquid-glass p-5 flex flex-col justify-between gap-4 min-h-[540px]">
          {/* Chat Header */}
          <div className="flex items-center justify-between border-b border-outline/35 pb-3">
            <div className="flex items-center gap-2.5">
              <span
                className="w-9 h-9 rounded-full bg-gradient-to-tr from-orb-indigo via-orb-purple to-sky shadow-[0_0_12px_rgba(139,92,246,0.5)] text-on-primary flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <span className="material-symbols-outlined text-[19px]">
                  psychology
                </span>
              </span>
              <div>
                <h2 className="font-title text-title-md text-ink">
                  محادثة المستشار الذكي
                </h2>
                <p className="font-body text-label-sm text-ink-muted">
                  اسأل عن التسعير، هوامش الربح، أو خطط التسويق لمتجرك
                </p>
              </div>
            </div>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="rounded-full bg-surface-container/75 hover:bg-surface-container border border-surface-container px-3 py-1 font-label text-label-sm text-ink-muted hover:text-ink transition-colors"
              >
                محادثة جديدة
              </button>
            )}
          </div>

          {/* Messages / Empty Starter Chips */}
          <div className="flex-1 overflow-y-auto max-h-[430px] flex flex-col gap-3 py-2">
            {messages.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center gap-5 py-8 px-4">
                <div className="w-14 h-14 rounded-full bg-gradient-to-tr from-orb-indigo via-orb-purple to-sky shadow-[0_0_24px_rgba(139,92,246,0.45)] flex items-center justify-center text-on-primary">
                  <span
                    className="material-symbols-outlined text-[28px]"
                    aria-hidden="true"
                  >
                    insights
                  </span>
                </div>
                <div className="max-w-md">
                  <h3 className="font-title text-title-lg text-ink">
                    كيف أساعدك في تنمية أرباح متجرك اليوم؟
                  </h3>
                  <p className="font-body text-body-sm text-ink-muted mt-1">
                    اختر أحد الأسئلة السريعة أو اكتب سؤالك مباشرة — يتم إرفاق
                    اللقطة المالية الدقيقة من قاعدة البيانات تلقائياً.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 max-w-xl">
                  {STARTER_PROMPTS.map((prompt) => (
                    <motion.button
                      key={prompt}
                      type="button"
                      whileTap={reduced ? undefined : { scale: 0.97 }}
                      onClick={() => void sendQuestion(prompt)}
                      className="rounded-full bg-surface-container/80 hover:bg-surface-container border border-surface-container px-4 py-2 font-label text-label-md text-ink shadow-sm transition-colors"
                    >
                      {prompt}
                    </motion.button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <AnimatePresence initial={false}>
                  {messages.map((msg) => {
                    const isUser = msg.role === "user";
                    return (
                      <motion.div
                        key={msg.id}
                        initial={
                          reduced ? undefined : { opacity: 0, y: 8, scale: 0.98 }
                        }
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ duration: 0.22 }}
                        className={`max-w-[85%] rounded-lg p-3.5 shadow-sm whitespace-pre-line ${
                          isUser
                            ? "self-end rounded-tl-sm bg-primary text-on-primary"
                            : msg.isConfigNotice
                              ? "self-start rounded-tr-sm bg-surface-container/90 border border-amber/35 text-ink"
                              : "self-start rounded-tr-sm bg-surface-container border border-surface-container text-ink"
                        }`}
                      >
                        <p className="font-body text-body-md leading-relaxed">
                          {msg.content}
                        </p>
                        <span
                          className={`block mt-1.5 font-label text-label-sm tabular-nums ${
                            isUser ? "text-on-primary/70" : "text-ink-muted"
                          }`}
                        >
                          {isUser ? "أنت" : "المستشار الذكي"} • {msg.timestamp}
                        </span>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>

                {sending && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="self-start rounded-lg rounded-tr-sm bg-surface-container border border-surface-container px-4 py-3 flex items-center gap-1.5"
                  >
                    <span className="w-2 h-2 rounded-full bg-orb-purple animate-bounce" />
                    <span className="w-2 h-2 rounded-full bg-orb-indigo animate-bounce [animation-delay:120ms]" />
                    <span className="w-2 h-2 rounded-full bg-sky animate-bounce [animation-delay:240ms]" />
                  </motion.div>
                )}

                <div ref={messagesEndRef} />
              </>
            )}
          </div>

          {/* Docked Glass Message Input Bar */}
          <form
            onSubmit={handleFormSubmit}
            className="flex items-center gap-2 rounded-full bg-surface-container/85 border border-surface-container px-4 py-2 shadow-sm focus-within:border-primary/40 transition-colors"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="اكتب سؤالك المالي أو التسويقي هنا..."
              aria-label="سؤال للمستشار الذكي"
              className="flex-1 bg-transparent border-0 p-0 text-body-md text-ink placeholder:text-ink-muted focus:outline-none focus:ring-0"
            />
            <motion.button
              type="submit"
              disabled={sending || !input.trim()}
              whileTap={reduced ? undefined : { scale: 0.94 }}
              aria-label="إرسال السؤال"
              className="w-9 h-9 rounded-full bg-primary text-on-primary flex items-center justify-center hover:bg-charcoal disabled:opacity-50 transition-colors shrink-0"
            >
              <span
                className="material-symbols-outlined text-[18px]"
                aria-hidden="true"
              >
                send
              </span>
            </motion.button>
          </form>
        </StaggerCard>
      </StaggerSection>
    </div>
  );
}
