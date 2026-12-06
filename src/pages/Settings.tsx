import { useEffect, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useStoreData } from "../context/StoreDataContext";
import {
  StaggerCard,
  StaggerSection,
} from "../components/motion/SpatialMotion";

export function Settings() {
  const {
    storeName,
    notificationEmail,
    emailNotificationsEnabled,
    updateEmailSettings,
    sendTestOrderEmail,
  } = useStoreData();
  const reduced = useReducedMotion();

  const [emailInput, setEmailInput] = useState(notificationEmail);
  const [enabledInput, setEnabledInput] = useState(emailNotificationsEnabled);
  const [saving, setSaving] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    setEmailInput(notificationEmail);
    setEnabledInput(emailNotificationsEnabled);
  }, [notificationEmail, emailNotificationsEnabled]);

  function showFeedback(type: "success" | "error", text: string) {
    setFeedback({ type, text });
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await updateEmailSettings(emailInput, enabledInput);
      if (res.ok) {
        showFeedback("success", "تم حفظ إعدادات إشعارات البريد الإلكتروني بنجاح.");
      } else {
        showFeedback("error", res.error || "تعذّر حفظ الإعدادات.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleSendTest() {
    if (sendingTest) return;
    setSendingTest(true);
    setFeedback(null);
    try {
      // Save latest email first if changed
      if (
        emailInput.trim() !== notificationEmail ||
        enabledInput !== emailNotificationsEnabled
      ) {
        const saveRes = await updateEmailSettings(emailInput, enabledInput);
        if (!saveRes.ok) {
          showFeedback("error", saveRes.error || "يرجى إدخال بريد إلكتروني صحيح.");
          return;
        }
      }
      const res = await sendTestOrderEmail(emailInput);
      if (res.ok) {
        showFeedback(
          "success",
          `تم إرسال إيميل تجريبي إلى ${emailInput.trim()} بنجاح.`
        );
      } else {
        showFeedback(
          "error",
          res.error || "تعذّر إرسال الإيميل التجريبي."
        );
      }
    } finally {
      setSendingTest(false);
    }
  }

  return (
    <div className="flex flex-col gap-5 flex-1">
      {/* Header */}
      <div className="px-1">
        <h1 className="font-display text-display-lg-mobile md:text-display-lg text-ink">
          الإعدادات
        </h1>
        <p className="font-body text-body-md text-ink/85 mt-1">
          أدر إعدادات متجرك وتنبيهات الطلبات الفورية عبر البريد الإلكتروني
        </p>
      </div>

      <StaggerSection className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Email Notifications Card */}
        <StaggerCard className="lg:col-span-8 rounded-lg liquid-glass p-6 flex flex-col gap-5">
          <div className="flex items-start justify-between gap-3 border-b border-outline/35 pb-4">
            <div className="flex items-center gap-3">
              <span className="w-11 h-11 rounded-full bg-emerald-start/15 text-success-text flex items-center justify-center shrink-0">
                <span
                  className="material-symbols-outlined text-[22px]"
                  aria-hidden="true"
                >
                  mark_email_unread
                </span>
              </span>
              <div>
                <h2 className="font-title text-title-lg text-ink">
                  إشعارات البريد الإلكتروني
                </h2>
                <p className="font-body text-body-sm text-ink-muted mt-0.5">
                  استلم تنبيهاً فورياً بتفاصيل كل طلب جديد في متجر «{storeName}»
                  (رقم الطلب، العميل، المنتجات، والإجمالي بالدينار الأردني).
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={(e) => void handleSave(e)} className="flex flex-col gap-4">
            <div>
              <label
                htmlFor="notification-email"
                className="block font-label text-label-md text-ink mb-1.5"
              >
                البريد الإلكتروني لاستلام إشعارات الطلبات
              </label>
              <input
                id="notification-email"
                type="email"
                dir="ltr"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="merchant@example.com"
                className="w-full rounded-DEFAULT bg-surface-container/90 border border-outline/60 px-4 py-3 text-body-md text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
              />
            </div>

            <label className="inline-flex items-center justify-between gap-3 rounded-md bg-surface-container/75 border border-outline/40 px-4 py-3 cursor-pointer">
              <div>
                <span className="block font-label text-label-md text-ink">
                  تفعيل التنبيهات الفورية للطلبات الجديدة
                </span>
                <span className="block font-body text-label-sm text-ink-muted mt-0.5">
                  إرسال رسالة بريد إلكتروني تلقائياً فور تسجيل أي طلب جديد
                </span>
              </div>
              <input
                type="checkbox"
                checked={enabledInput}
                onChange={(e) => setEnabledInput(e.target.checked)}
                className="sr-only peer"
              />
              <span className="w-10 h-5 rounded-full bg-outline peer-checked:bg-success relative transition-colors shrink-0 after:content-[''] after:absolute after:top-0.5 after:right-0.5 after:w-4 after:h-4 after:rounded-full after:bg-surface-container after:transition-transform peer-checked:after:-translate-x-5" />
            </label>

            <AnimatePresence>
              {feedback && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  role="status"
                  className={`rounded-md px-4 py-3 text-body-sm border flex items-start gap-2 ${
                    feedback.type === "success"
                      ? "bg-success/12 border-success/30 text-success-text"
                      : "bg-danger/10 border-danger/25 text-danger-text"
                  }`}
                >
                  <span
                    className="material-symbols-outlined text-[18px] shrink-0 mt-0.5"
                    aria-hidden="true"
                  >
                    {feedback.type === "success" ? "check_circle" : "info"}
                  </span>
                  <span className="leading-relaxed">{feedback.text}</span>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <motion.button
                type="submit"
                disabled={saving}
                whileTap={reduced ? undefined : { scale: 0.97 }}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-primary text-on-primary px-6 py-2.5 font-label text-label-md shadow-sm hover:bg-charcoal transition-colors disabled:opacity-60"
              >
                {saving ? (
                  <span className="w-4 h-4 rounded-full border-2 border-on-primary/35 border-t-on-primary animate-spin" />
                ) : (
                  <span
                    className="material-symbols-outlined text-[17px]"
                    aria-hidden="true"
                  >
                    save
                  </span>
                )}
                <span>{saving ? "جاري الحفظ..." : "حفظ الإعدادات"}</span>
              </motion.button>

              <motion.button
                type="button"
                disabled={sendingTest || !emailInput.trim()}
                whileTap={reduced ? undefined : { scale: 0.97 }}
                onClick={() => void handleSendTest()}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-surface-container/90 border border-outline/50 text-ink px-5 py-2.5 font-label text-label-md hover:bg-surface-container transition-colors disabled:opacity-55"
              >
                {sendingTest ? (
                  <span className="w-4 h-4 rounded-full border-2 border-ink/30 border-t-ink animate-spin" />
                ) : (
                  <span
                    className="material-symbols-outlined text-[17px]"
                    aria-hidden="true"
                  >
                    send
                  </span>
                )}
                <span>
                  {sendingTest ? "جاري الإرسال..." : "إرسال إيميل تجريبي"}
                </span>
              </motion.button>
            </div>
          </form>
        </StaggerCard>

        {/* Automation Status Side Card */}
        <StaggerCard className="lg:col-span-4 rounded-lg liquid-glass p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-full bg-sky/15 text-sky flex items-center justify-center shrink-0">
              <span
                className="material-symbols-outlined text-[19px]"
                aria-hidden="true"
              >
                bolt
              </span>
            </span>
            <h3 className="font-title text-title-md text-ink">
              كيف تعمل التنبيهات؟
            </h3>
          </div>
          <ul className="space-y-2.5 font-body text-body-sm text-ink-muted leading-relaxed">
            <li className="flex items-start gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-start mt-2 shrink-0" />
              <span>
                يُرسل تنبيه فوري منسّق بالعربية (RTL) عبر سير عمل n8n المخصص{" "}
                <strong className="text-ink">Matjari - Order Email Alerts</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-start mt-2 shrink-0" />
              <span>
                يتضمن الإيميل رقم الطلب، بيانات العميل، جدول المنتجات، والإجمالي
                بالدينار الأردني مع رابط مباشر لصفحة الطلبات.
              </span>
            </li>
          </ul>
        </StaggerCard>
      </StaggerSection>
    </div>
  );
}
