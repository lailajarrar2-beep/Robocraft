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
import type {
  AdvisorChatMessage,
  AdvisorStructuredReply,
  DailyActionCard,
  DailyActionCardTone,
  FinancialSnapshot,
  Product,
} from "../types";
import { AnimatedNumber } from "../components/motion/AnimatedNumber";
import {
  StaggerCard,
  StaggerSection,
} from "../components/motion/SpatialMotion";

function buildStarterPrompts(products: Product[]): string[] {
  const inStockActive = products.filter(
    (p) => p.botActive && p.stockQuantity > 0 && p.name.trim().length > 0
  );
  const inStockAny = products.filter(
    (p) => p.stockQuantity > 0 && p.name.trim().length > 0
  );
  const pool =
    inStockActive.length > 0
      ? inStockActive
      : inStockAny.length > 0
        ? inStockAny
        : products.filter((p) => p.name.trim().length > 0);

  const featuredProduct =
    pool.length > 0
      ? [...pool].sort((a, b) => Number(b.price) - Number(a.price))[0]
      : null;

  const competitorPrompt = featuredProduct
    ? `ابحث عن أسعار المنافسين في الأردن لمنتج "${featuredProduct.name.trim()}" وقيّم سعري (${Number(featuredProduct.price).toFixed(2)} د.أ) بصراحة`
    : "ابحث عن أسعار المنافسين في الأردن لأهم منتجات متجري وقيّم أسعاري بصراحة";

  const categoryCounts = new Map<string, number>();
  for (const p of products) {
    const cat = (p.category ?? "").trim();
    if (!cat) continue;
    categoryCounts.set(cat, (categoryCounts.get(cat) ?? 0) + 1);
  }
  let dominantCategory = "";
  let maxCount = 0;
  for (const [cat, count] of categoryCounts.entries()) {
    if (count > maxCount) {
      dominantCategory = cat;
      maxCount = count;
    }
  }

  const trendPrompt = dominantCategory
    ? `شو أكثر منتجات "${dominantCategory}" مبيعاً وتريند في الأردن حالياً؟`
    : "شو أكثر المنتجات مبيعاً وتريند في مجال متجري بالأردن حالياً؟";

  return [
    competitorPrompt,
    trendPrompt,
    "وين الكاش المجمد بمخزوني وكيف أحوّله لمبيعات سريعة؟",
    "حلّل رسائل العملاء الأخيرة واستخرج أهم الاعتراضات",
  ];
}

function nowArabicTime(): string {
  return new Date().toLocaleTimeString("ar-JO", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getHostname(url?: string): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

const KPI_TONE_CLASS = {
  emerald: "bg-success/10 border-success/25 text-success-text",
  amber: "bg-amber/12 border-amber/30 text-warning-text",
  rose: "bg-danger/10 border-danger/25 text-danger-text",
  neutral: "bg-surface/80 border-outline/30 text-ink",
};

const COMPACT_TONE_DOT: Record<DailyActionCardTone, string> = {
  rose: "bg-danger",
  amber: "bg-amber",
  emerald: "bg-emerald-start",
};

const TRENDS_ANALYSIS_STEPS = [
  {
    label: "جاري تحليل فئة متجرك وجمهورك المستهدف...",
    icon: "category",
  },
  {
    label: "جاري رصد أحدث الترندات في الأردن...",
    icon: "trending_up",
  },
  {
    label: "جاري تصفية الأفكار الأنسب لهامش ربحك...",
    icon: "filter_alt",
  },
  {
    label: "جاري تجهيز بطاقات الترندات وخطة التنفيذ...",
    icon: "auto_awesome",
  },
] as const;

const COMPETITOR_ANALYSIS_STEPS = [
  {
    label: "جاري قراءة كتالوج متجرك وأسعارك الحالية...",
    icon: "inventory_2",
  },
  {
    label: "جاري البحث عن المنافسين في السوق الأردني...",
    icon: "travel_explore",
  },
  {
    label: "جاري مقارنة الأسعار وحساب هامش الربح...",
    icon: "balance",
  },
  {
    label: "جاري تجهيز بطاقات المقارنة والتوصيات...",
    icon: "auto_awesome",
  },
] as const;

const INTERNAL_ANALYSIS_STEPS = [
  {
    label: "جاري قراءة بيانات متجرك والمخزون...",
    icon: "inventory_2",
  },
  {
    label: "جاري تحليل المبيعات والهوامش الربحية...",
    icon: "monitoring",
  },
  {
    label: "جاري مراجعة الطلبات وملاحظات العملاء...",
    icon: "forum",
  },
  {
    label: "جاري تجهيز التوصيات وخطة التنفيذ...",
    icon: "auto_awesome",
  },
] as const;

const TRENDS_INTENT_KEYWORDS = [
  "ترند",
  "ترندات",
  "تريند",
  "تريندات",
  "تيك توك",
  "هبة",
  "منتجات جديدة",
  "trend",
  "tiktok",
] as const;

const COMPETITOR_INTENT_KEYWORDS = [
  "منافس",
  "منافسين",
  "سعر",
  "أسعار",
  "مقارنة",
  "سوق",
  "طلبات",
  "competitor",
  "price",
] as const;

function getLiveAnalysisSteps(question: string) {
  const normalized = question.trim().toLowerCase();
  if (TRENDS_INTENT_KEYWORDS.some((kw) => normalized.includes(kw))) {
    return TRENDS_ANALYSIS_STEPS;
  }
  if (COMPETITOR_INTENT_KEYWORDS.some((kw) => normalized.includes(kw))) {
    return COMPETITOR_ANALYSIS_STEPS;
  }
  return INTERNAL_ANALYSIS_STEPS;
}

const LIVE_ANALYSIS_STEP_MS = 4500;
const LIVE_ANALYSIS_PROGRESS_PCT = [24, 52, 76, 92] as const;

function LiveAnalysisLoadingCard({
  reduced,
  question,
}: {
  reduced: boolean | null;
  question: string;
}) {
  const steps = useMemo(() => getLiveAnalysisSteps(question), [question]);
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    setActiveStep(0);
    const intervalId = window.setInterval(() => {
      setActiveStep((prev) => (prev < steps.length - 1 ? prev + 1 : prev));
    }, LIVE_ANALYSIS_STEP_MS);

    return () => window.clearInterval(intervalId);
  }, [question, steps.length]);

  const progressPct =
    LIVE_ANALYSIS_PROGRESS_PCT[activeStep] ??
    LIVE_ANALYSIS_PROGRESS_PCT[LIVE_ANALYSIS_PROGRESS_PCT.length - 1];

  return (
    <motion.div
      role="status"
      aria-live="polite"
      initial={reduced ? undefined : { opacity: 0, y: 8, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.25 }}
      className="w-full max-w-[96%] self-start rounded-lg rounded-tr-sm bg-surface/75 border border-outline/30 p-4 shadow-sm flex flex-col gap-3.5"
    >
      {/* Top Status Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-8 h-8 rounded-full bg-gradient-to-tr from-emerald-deep via-emerald-start to-[#34D399] text-on-primary shadow-[0_0_12px_rgba(0,184,148,0.35)] flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            <span
              className={`material-symbols-outlined text-[17px] ${
                reduced ? "" : "animate-spin"
              }`}
              style={reduced ? undefined : { animationDuration: "2.4s" }}
            >
              progress_activity
            </span>
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-full bg-emerald-start shrink-0 ${
                  reduced ? "" : "animate-pulse"
                }`}
                aria-hidden="true"
              />
              <span className="font-title text-body-md text-ink">
                تحليل تنفيذي مباشر
              </span>
            </div>
            <p className="font-body text-label-sm text-ink-muted truncate">
              {steps[activeStep]?.label}
            </p>
          </div>
        </div>

        <span className="rounded-full bg-emerald-start/12 border border-emerald-start/25 text-emerald-deep px-2.5 py-0.5 font-label text-label-sm tabular-nums shrink-0">
          الخطوة {activeStep + 1} من {steps.length}
        </span>
      </div>

      {/* Animated Progress Track */}
      <div className="h-1.5 w-full rounded-full bg-surface-container overflow-hidden">
        <motion.div
          className="h-full rounded-full bg-gradient-to-l from-emerald-deep via-emerald-start to-[#34D399]"
          initial={{ width: "10%" }}
          animate={{ width: `${progressPct}%` }}
          transition={
            reduced
              ? { duration: 0 }
              : { duration: 0.7, ease: [0.22, 1, 0.36, 1] }
          }
        />
      </div>

      {/* Multi-Step Checklist */}
      <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {steps.map((step, idx) => {
          const isDone = idx < activeStep;
          const isCurrent = idx === activeStep;

          return (
            <li
              key={step.label}
              className={`rounded-md border px-3 py-2 flex items-center gap-2.5 transition-colors duration-300 ${
                isCurrent
                  ? "bg-emerald-start/10 border-emerald-start/35 text-ink shadow-[0_1px_8px_rgba(0,184,148,0.08)]"
                  : isDone
                    ? "bg-success/8 border-success/25 text-ink"
                    : "bg-surface-container/45 border-outline/20 text-ink-muted/75"
              }`}
            >
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                  isDone
                    ? "bg-success/15 text-success-text"
                    : isCurrent
                      ? "bg-emerald-start/20 text-emerald-deep"
                      : "bg-surface-container text-ink-muted/60"
                }`}
                aria-hidden="true"
              >
                <span
                  className={`material-symbols-outlined text-[15px] ${
                    isCurrent && !reduced ? "animate-pulse" : ""
                  }`}
                >
                  {isDone ? "check" : step.icon}
                </span>
              </span>

              <span
                className={`font-body text-label-sm leading-snug flex-1 ${
                  isCurrent
                    ? "font-medium text-ink"
                    : isDone
                      ? "text-ink/85"
                      : "text-ink-muted/75"
                }`}
              >
                {step.label}
              </span>

              {isDone && (
                <span className="font-label text-[11px] text-success-text shrink-0">
                  تم
                </span>
              )}
            </li>
          );
        })}
      </ol>

      {/* Subtle Bento Skeleton Shimmer Preview */}
      <div
        aria-hidden="true"
        className={`pt-1 flex flex-col gap-2.5 ${reduced ? "" : "animate-pulse"}`}
      >
        <div className="rounded-md bg-surface-container/65 border border-outline/20 p-3 flex flex-col gap-2">
          <div className="h-3.5 w-2/5 rounded-full bg-outline/25" />
          <div className="h-2.5 w-full rounded-full bg-outline/15" />
          <div className="h-2.5 w-4/5 rounded-full bg-outline/15" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[0, 1, 2, 3].map((tile) => (
            <div
              key={tile}
              className="rounded-md bg-surface-container/55 border border-outline/20 p-2.5 flex flex-col gap-2"
            >
              <div className="h-2 w-3/5 rounded-full bg-outline/20" />
              <div className="h-3.5 w-4/5 rounded-full bg-outline/25" />
            </div>
          ))}
        </div>
      </div>
    </motion.div>
  );
}

function StructuredAdvisorBento({
  structured,
  summaryText,
}: {
  structured: AdvisorStructuredReply;
  summaryText?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const kpis = structured.kpis ?? [];
  const planSteps = structured.plan_steps ?? [];
  const competitors = structured.competitors ?? [];
  const trends = structured.trends ?? [];
  const sources = structured.sources ?? [];

  return (
    <div className="flex flex-col gap-3 w-full">
      {/* 1. Executive Headline + Diagnosis Hero Bento Card */}
      <div className="rounded-md bg-surface-container border border-outline/35 p-4 shadow-sm">
        {structured.headline && (
          <div className="flex items-start gap-2.5 mb-2">
            <span className="w-7 h-7 rounded-full bg-gradient-to-tr from-emerald-deep via-emerald-start to-[#34D399] text-on-primary flex items-center justify-center shrink-0 mt-0.5">
              <span
                className="material-symbols-outlined text-[15px]"
                aria-hidden="true"
              >
                insights
              </span>
            </span>
            <h3 className="font-title text-title-md text-ink whitespace-normal break-words leading-relaxed">
              {structured.headline}
            </h3>
          </div>
        )}
        <p className="font-body text-body-md text-ink/90 whitespace-pre-line break-words leading-relaxed tabular-nums">
          {structured.diagnosis || summaryText}
        </p>
      </div>

      {/* 2. KPI Mini-Bento Strip */}
      {kpis.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-stretch">
          {kpis.map((kpi, i) => {
            const tone = kpi.tone ?? "neutral";
            return (
              <div
                key={`${kpi.label}-${i}`}
                className={`rounded-md border p-3 flex flex-col justify-between gap-1 h-full ${KPI_TONE_CLASS[tone]}`}
              >
                <span className="font-label text-label-sm opacity-85 whitespace-normal break-words leading-relaxed">
                  {kpi.label}
                </span>
                <span className="font-title text-body-md font-semibold whitespace-normal break-words tabular-nums">
                  {kpi.value}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* 3. Action Plan Bento Card */}
      {planSteps.length > 0 && (
        <div className="rounded-md bg-surface-container/90 border border-outline/30 p-3.5 flex flex-col gap-2">
          <div className="flex items-center gap-1.5">
            <span
              className="material-symbols-outlined text-[16px] text-success-text"
              aria-hidden="true"
            >
              checklist
            </span>
            <span className="font-title text-body-md text-ink">
              خطة التنفيذ العملية
            </span>
          </div>
          <ol className="flex flex-col gap-2">
            {planSteps.map((step, i) => (
              <li
                key={i}
                className="flex items-start gap-2.5 font-body text-body-sm text-ink leading-relaxed tabular-nums"
              >
                <span className="w-5 h-5 rounded-full bg-primary text-on-primary font-label text-label-sm flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                  {i + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* 4. Competitor Radar Bento Card (Live OpenAI Web Search / Manual) */}
      {competitors.length > 0 && (
        <div className="rounded-md bg-surface-container/90 border border-outline/30 p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-title text-body-md text-ink">
              <span
                className="material-symbols-outlined text-[16px] text-emerald-deep"
                aria-hidden="true"
              >
                travel_explore
              </span>
              مقارنة أسعار السوق والمنافسين
            </span>
            <span className="rounded-full bg-emerald-start/12 text-emerald-deep px-2 py-0.5 font-label text-label-sm">
              بحث مباشر
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-stretch">
            {competitors.map((comp, i) => (
              <div
                key={`${comp.name}-${i}`}
                className="rounded-sm bg-surface/75 border border-outline/30 p-3 flex flex-col justify-between gap-2 h-full"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex flex-col gap-0.5">
                    <p className="font-title text-body-sm text-ink whitespace-normal break-words leading-snug">
                      {comp.name}
                    </p>
                    {comp.product && (
                      <p className="font-body text-label-sm text-ink-muted whitespace-normal break-words leading-relaxed">
                        {comp.product}
                      </p>
                    )}
                  </div>
                  <span className="rounded-full bg-primary text-on-primary px-2.5 py-0.5 font-label text-label-sm tabular-nums shrink-0">
                    {comp.price}
                  </span>
                </div>
                {comp.diff && (
                  <p className="font-body text-label-sm text-ink-muted whitespace-normal break-words leading-relaxed">
                    {comp.diff}
                  </p>
                )}
                {comp.url && /^https?:\/\//i.test(comp.url.trim()) && (
                  <a
                    href={comp.url.trim()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="self-start inline-flex items-center gap-1 font-label text-label-sm text-sky hover:underline"
                  >
                    <span className="material-symbols-outlined text-[13px]">
                      open_in_new
                    </span>
                    <span>{getHostname(comp.url.trim()) || "عرض المصدر"}</span>
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. Jordan Trending Products Bento Card */}
      {trends.length > 0 && (
        <div className="rounded-md bg-surface-container/90 border border-outline/30 p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-title text-body-md text-ink">
              <span
                className="material-symbols-outlined text-[16px] text-coral"
                aria-hidden="true"
              >
                trending_up
              </span>
              أكثر المنتجات رواجاً في الأردن
            </span>
            <span className="rounded-full bg-coral/15 text-coral px-2.5 py-0.5 font-label text-label-sm">
              منتجات السوق الأردني
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-stretch">
            {trends.map((tr, i) => {
              const sourceUrl =
                tr.source_url && /^https?:\/\//i.test(tr.source_url)
                  ? tr.source_url
                  : "";
              const sourceLabel =
                tr.source_name || getHostname(sourceUrl) || "رابط المصدر";
              const whyTrending = (tr.why_trending ?? "").trim();

              return (
                <div
                  key={`${tr.topic}-${i}`}
                  className="rounded-sm bg-surface/75 border border-outline/30 p-3 flex flex-col justify-between gap-2.5 h-full overflow-hidden min-w-0"
                >
                  <div className="flex flex-col gap-2 min-w-0">
                    <div className="flex flex-col gap-2 min-w-0">
                      <span className="font-title text-body-sm text-ink w-full whitespace-normal break-words leading-snug">
                        {tr.topic}
                      </span>
                      {tr.traffic && (
                        <span className="rounded-xl w-fit max-w-full bg-coral/15 text-coral px-2.5 py-1 font-label text-label-sm tabular-nums whitespace-normal break-words leading-relaxed">
                          {tr.traffic}
                        </span>
                      )}
                    </div>
                    {tr.relevance && (
                      <p className="font-body text-label-sm text-ink-muted whitespace-normal break-words leading-relaxed">
                        {tr.relevance}
                      </p>
                    )}
                    {whyTrending && (
                      <div className="rounded-xl bg-coral/8 border border-coral/25 px-2.5 py-2 flex flex-col gap-0.5 min-w-0">
                        <span className="font-label text-label-sm text-coral">
                          إثبات التريند:
                        </span>
                        <p className="font-body text-label-sm text-ink whitespace-normal break-words leading-relaxed">
                          {whyTrending}
                        </p>
                      </div>
                    )}
                  </div>

                  {sourceUrl && (
                    <div className="pt-2 border-t border-outline/20 min-w-0">
                      <a
                        href={sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl max-w-full bg-surface-container/90 hover:bg-primary hover:text-on-primary border border-outline/35 px-2.5 py-1 font-label text-label-sm text-sky whitespace-normal break-words leading-relaxed transition-colors"
                      >
                        <span className="break-words">المصدر: {sourceLabel}</span>
                        <span aria-hidden="true" className="shrink-0">↗</span>
                      </a>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 6. Media-Framed Copy-Ready Script Card */}
      {structured.cta_script?.body && (
        <div className="rounded-md bg-charcoal text-on-primary p-3.5 shadow-sm flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 border-b border-white/15 pb-2">
            <span className="inline-flex items-center gap-1.5 font-label text-label-md text-emerald-start">
              <span
                className="material-symbols-outlined text-[16px]"
                aria-hidden="true"
              >
                campaign
              </span>
              {structured.cta_script.title || "نص جاهز للنسخ والنشر"}
            </span>
            <button
              type="button"
              onClick={() => void handleCopy(structured.cta_script?.body ?? "")}
              className="inline-flex items-center gap-1 rounded-full bg-white/12 hover:bg-white/20 px-3 py-1 font-label text-label-sm text-on-primary transition-colors"
            >
              <span
                className="material-symbols-outlined text-[14px]"
                aria-hidden="true"
              >
                {copied ? "check" : "content_copy"}
              </span>
              <span>{copied ? "تم النسخ" : "نسخ النص"}</span>
            </button>
          </div>
          <p className="font-body text-body-sm text-on-primary/95 leading-relaxed whitespace-pre-line">
            {structured.cta_script.body}
          </p>
        </div>
      )}

      {/* 7. Sources & Attribution Media Framing Strip */}
      {sources.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {sources.map((src, i) => {
            const icon =
              src.type === "web"
                ? "public"
                : src.type === "trends"
                  ? "rss_feed"
                  : "database";
            const badgeLabel =
              src.type === "web"
                ? getHostname(src.url) || src.title
                : src.type === "trends"
                  ? "Google Trends JO"
                  : src.title;

            const safeSrcUrl =
              src.url && /^https?:\/\//i.test(src.url.trim())
                ? src.url.trim()
                : "";

            if (safeSrcUrl) {
              return (
                <a
                  key={`${src.title}-${i}`}
                  href={safeSrcUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={src.title}
                  className="inline-flex items-center gap-1 rounded-full bg-surface-container/90 hover:bg-surface-container border border-outline/40 px-2.5 py-1 font-label text-label-sm text-ink-muted hover:text-ink transition-colors"
                >
                  <span
                    className="material-symbols-outlined text-[13px] text-sky shrink-0"
                    aria-hidden="true"
                  >
                    {icon}
                  </span>
                  <span className="whitespace-normal break-words">{badgeLabel}</span>
                </a>
              );
            }

            return (
              <span
                key={`${src.title}-${i}`}
                className="inline-flex items-center gap-1 rounded-full bg-surface-container/75 border border-outline/30 px-2.5 py-1 font-label text-label-sm text-ink-muted"
              >
                <span
                  className="material-symbols-outlined text-[13px] text-success-text shrink-0"
                  aria-hidden="true"
                >
                  {icon}
                </span>
                <span className="whitespace-normal break-words">{badgeLabel}</span>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Advisor() {
  const { storeId, metrics, products } = useStoreData();
  const [searchParams, setSearchParams] = useSearchParams();
  const reduced = useReducedMotion();
  const starterPrompts = useMemo(
    () => buildStarterPrompts(products),
    [products]
  );

  const [snapshot, setSnapshot] = useState<FinancialSnapshot | null>(null);
  const [cards, setCards] = useState<DailyActionCard[]>([]);
  const [adviceNotice, setAdviceNotice] = useState<string | null>(null);
  const [refreshingAdvice, setRefreshingAdvice] = useState(false);

  const [messages, setMessages] = useState<AdvisorChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  const lastUserQuestion = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === "user") return messages[i].content;
    }
    return "";
  }, [messages]);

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
          if (cached?.cards && cached.cards.length > 0) {
            setCards(cached.cards);
            return;
          }

          const summary = buildSnapshotSummary(liveSnapshot);
          setCards(summary.cards);
          return;
        }

        const res = await invokeAdvisor({ mode: "daily_advice" });
        const nextCards = res.cards?.length
          ? res.cards
          : res.insight?.cards ?? [];
        if (nextCards.length > 0) {
          setCards(nextCards);
        }
        if (res.isConfigNotice && res.errorMessage) {
          setAdviceNotice(res.errorMessage);
        }
      } catch {
        setAdviceNotice("تعذّر توليد بطاقات اليوم حالياً. يرجى المحاولة لاحقاً.");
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
          structured: res.structured ?? null,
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
            structured: null,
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

  // Immediately submit question arriving from Products «قارن بالسوق» or Command Bar (?q=...)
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
            تحليل مالي وتسويقي مباشر مدعوم بقاعدة بيانات متجرك، بحث الويب،
            وتريندات الأردن
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full liquid-glass-pill px-3 py-1.5 font-label text-label-sm text-ink">
            <span
              className="w-2 h-2 rounded-full bg-emerald-start"
              aria-hidden="true"
            />
            <span>بيانات المتجر</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full liquid-glass-pill px-3 py-1.5 font-label text-label-sm text-ink">
            <span
              className="w-2 h-2 rounded-full bg-emerald-deep"
              aria-hidden="true"
            />
            <span>بحث ويب مباشر</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full liquid-glass-pill px-3 py-1.5 font-label text-label-sm text-ink">
            <span
              className="w-2 h-2 rounded-full bg-coral"
              aria-hidden="true"
            />
            <span>تريندات منتجات الأردن</span>
          </span>
        </div>
      </div>

      {/* Full-Height 2-Column Spatial Glass Split (4 cols | 8 cols) */}
      <StaggerSection className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch min-h-[580px]">
        {/* Right Column (4 cols — ملخص اليوم وبطاقات القرار) */}
        <StaggerCard className="lg:col-span-4 rounded-lg liquid-glass p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-outline/35 pb-3">
              <h2 className="font-title text-title-md text-ink">
                ملخص اليوم والقرارات
              </h2>
              <motion.button
                type="button"
                whileTap={reduced ? undefined : { scale: 0.95 }}
                disabled={refreshingAdvice}
                onClick={() => void loadSnapshotAndAdvice(true)}
                className="inline-flex items-center gap-1 rounded-full bg-primary text-on-primary px-3 py-1 font-label text-label-sm hover:bg-charcoal transition-colors disabled:opacity-50"
              >
                <span
                  className={`material-symbols-outlined text-[14px] ${
                    refreshingAdvice ? "animate-spin" : ""
                  }`}
                  aria-hidden="true"
                >
                  {refreshingAdvice ? "progress_activity" : "bolt"}
                </span>
                <span>{refreshingAdvice ? "جاري..." : "حلّل الآن"}</span>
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

            {/* Compact 3 Daily Action Cards List */}
            <div className="flex flex-col gap-2.5">
              {adviceNotice && (
                <div className="rounded-md bg-amber/15 border border-amber/30 p-3 font-body text-label-sm text-warning-text">
                  {adviceNotice}
                </div>
              )}

              {cards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() =>
                    void sendQuestion(
                      `فصّل لي أكثر في هذه التوصية: "${card.title}" وأعطني خطة تنفيذ عملية بالأرقام.`
                    )
                  }
                  className="text-right rounded-md bg-surface-container/80 hover:bg-surface-container border border-surface-container p-3 flex flex-col gap-1 transition-colors group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-ink-muted">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          COMPACT_TONE_DOT[card.tone] ?? "bg-amber"
                        }`}
                      />
                      <span>{card.type}</span>
                    </span>
                    <span className="font-label text-label-sm text-emerald-deep opacity-0 group-hover:opacity-100 transition-opacity">
                      ناقشها ←
                    </span>
                  </div>
                  <p className="font-title text-body-sm text-ink whitespace-normal break-words leading-snug">
                    {card.title}
                  </p>
                  {(card.hero_metric || card.bar_label || card.evidence) && (
                    <p className="font-body text-label-sm text-ink-muted whitespace-normal break-words leading-relaxed tabular-nums">
                      {card.hero_metric && card.bar_label
                        ? `${card.hero_metric} — ${card.bar_label}`
                        : card.evidence || card.bar_label}
                    </p>
                  )}
                </button>
              ))}
            </div>
          </div>
        </StaggerCard>

        {/* Left Column (8 cols — محادثة المستشار الذكي + Bento Cards) */}
        <StaggerCard className="lg:col-span-8 rounded-lg liquid-glass p-5 flex flex-col justify-between gap-4 min-h-[560px]">
          {/* Chat Header */}
          <div className="flex items-center justify-between border-b border-outline/35 pb-3">
            <div className="flex items-center gap-2.5">
              <span
                className="w-9 h-9 rounded-full bg-gradient-to-tr from-emerald-deep via-emerald-start to-[#34D399] shadow-[0_0_12px_rgba(0,184,148,0.45)] text-on-primary flex items-center justify-center shrink-0"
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
                  اسأل عن التسعير، المنافسين في الأردن، تريندات السوق، أو خطط
                  النمو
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
          <div className="flex-1 overflow-y-auto max-h-[520px] flex flex-col gap-3.5 py-2 pr-0.5">
            {messages.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center gap-5 py-8 px-4">
                <div className="w-14 h-14 rounded-full bg-gradient-to-tr from-emerald-deep via-emerald-start to-[#34D399] shadow-[0_0_24px_rgba(0,184,148,0.4)] flex items-center justify-center text-on-primary">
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
                    اختر سؤالاً سريعاً أو اسأل عن أسعار المنافسين في الأردن أو
                    أحدث التريندات — الإجابات تصل ببطاقات Bento واضحة وجاهزة
                    للتنفيذ.
                  </p>
                </div>

                <div className="flex flex-wrap justify-center gap-2 max-w-2xl w-full">
                  {starterPrompts.map((prompt) => (
                    <motion.button
                      key={prompt}
                      type="button"
                      whileTap={reduced ? undefined : { scale: 0.97 }}
                      onClick={() => void sendQuestion(prompt)}
                      className="rounded-2xl sm:rounded-full bg-surface-container/80 hover:bg-surface-container border border-surface-container px-4 py-2 font-label text-label-md text-ink shadow-sm transition-colors max-w-full text-center whitespace-normal leading-snug"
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
                    const hasStructured =
                      !isUser && Boolean(msg.structured) && !msg.isConfigNotice;

                    return (
                      <motion.div
                        key={msg.id}
                        initial={
                          reduced ? undefined : { opacity: 0, y: 8, scale: 0.98 }
                        }
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ duration: 0.22 }}
                        className={
                          isUser
                            ? "max-w-[82%] self-end rounded-lg rounded-tl-sm bg-primary text-on-primary p-3.5 shadow-sm"
                            : hasStructured
                              ? "w-full max-w-[96%] self-start rounded-lg rounded-tr-sm bg-surface/65 border border-outline/30 p-3.5 shadow-sm flex flex-col gap-2.5"
                              : `max-w-[88%] self-start rounded-lg rounded-tr-sm p-3.5 shadow-sm whitespace-pre-line ${
                                  msg.isConfigNotice
                                    ? "bg-surface-container/90 border border-amber/35 text-ink"
                                    : "bg-surface-container border border-surface-container text-ink"
                                }`
                        }
                      >
                        {hasStructured && msg.structured ? (
                          <StructuredAdvisorBento
                            structured={msg.structured}
                            summaryText={msg.content}
                          />
                        ) : (
                          <p className="font-body text-body-md leading-relaxed whitespace-pre-line tabular-nums">
                            {msg.content}
                          </p>
                        )}

                        <span
                          className={`block mt-1 font-label text-label-sm tabular-nums ${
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
                  <LiveAnalysisLoadingCard
                    reduced={reduced}
                    question={lastUserQuestion}
                  />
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
              placeholder="اسأل عن تسعير منتج، أسعار المنافسين في الأردن، أو تريندات اليوم..."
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
