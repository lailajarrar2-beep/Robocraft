import { useEffect, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useStoreData } from "../context/StoreDataContext";
import { useAuth } from "../components/AuthContext";
import { usePwaInstall } from "../hooks/usePwaInstall";
import {
  getDesktopNotificationPermission,
  getDesktopNotificationsPreference,
  requestDesktopNotificationPermission,
  setDesktopNotificationsPreference,
  showDesktopNotification,
  subscribeToBackgroundWebPush,
  triggerTestBackgroundWebPush,
  unsubscribeFromBackgroundWebPush,
  type DesktopPermissionState,
} from "../utils/desktopNotifications";
import {
  StaggerCard,
  StaggerSection,
} from "../components/motion/SpatialMotion";

export function Settings() {
  const { user } = useAuth();
  const {
    storeId,
    storeName,
    notificationEmail,
    emailNotificationsEnabled,
    updateEmailSettings,
    sendTestOrderEmail,
  } = useStoreData();
  const { canInstall, isInstalled, promptInstall } = usePwaInstall();
  const reduced = useReducedMotion();

  const [emailInput, setEmailInput] = useState(notificationEmail);
  const [enabledInput, setEnabledInput] = useState(emailNotificationsEnabled);
  const [saving, setSaving] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Desktop / Background Web Push Notifications state
  const [notifPermission, setNotifPermission] =
    useState<DesktopPermissionState>(() => getDesktopNotificationPermission());
  const [desktopNotifEnabled, setDesktopNotifEnabled] = useState<boolean>(() =>
    getDesktopNotificationsPreference()
  );
  const [pushSubscribing, setPushSubscribing] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [desktopNotifFeedback, setDesktopNotifFeedback] = useState<
    string | null
  >(null);

  // PWA Install feedback
  const [installFeedback, setInstallFeedback] = useState<string | null>(null);

  useEffect(() => {
    setEmailInput(notificationEmail);
    setEnabledInput(emailNotificationsEnabled);
  }, [notificationEmail, emailNotificationsEnabled]);

  // Keep PushManager subscription synced when permission is already granted
  useEffect(() => {
    if (
      notifPermission === "granted" &&
      desktopNotifEnabled &&
      storeId &&
      user?.id
    ) {
      void subscribeToBackgroundWebPush(storeId, user.id);
    }
  }, [notifPermission, desktopNotifEnabled, storeId, user?.id]);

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
      if (
        emailInput.trim() !== notificationEmail ||
        enabledInput !== emailNotificationsEnabled
      ) {
        const saveRes = await updateEmailSettings(emailInput, enabledInput);
        if (!saveRes.ok) {
          showFeedback(
            "error",
            saveRes.error || "يرجى إدخال بريد إلكتروني صحيح."
          );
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
        showFeedback("error", res.error || "تعذّر إرسال الإيميل التجريبي.");
      }
    } finally {
      setSendingTest(false);
    }
  }

  async function handleToggleDesktopNotifications(nextChecked: boolean) {
    if (pushSubscribing) return;
    setDesktopNotifFeedback(null);

    if (!nextChecked) {
      setDesktopNotifEnabled(false);
      setDesktopNotificationsPreference(false);
      await unsubscribeFromBackgroundWebPush();
      setDesktopNotifFeedback("تم إيقاف إشعارات سطح المكتب والخلفية.");
      return;
    }

    if (notifPermission === "unsupported") {
      setDesktopNotifFeedback("المتصفح الحالي لا يدعم إشعارات سطح المكتب.");
      return;
    }

    if (notifPermission === "denied") {
      setDesktopNotifFeedback(
        "الإشعارات محظورة من إعدادات المتصفح — يرجى السماح بها من شريط العنوان."
      );
      return;
    }

    setPushSubscribing(true);
    try {
      let perm: DesktopPermissionState = notifPermission;
      if (perm === "default") {
        perm = await requestDesktopNotificationPermission();
        setNotifPermission(perm);
      }

      if (perm !== "granted") {
        setDesktopNotifEnabled(false);
        setDesktopNotifFeedback("لم يتم منح إذن إشعارات المتصفح.");
        return;
      }

      setDesktopNotifEnabled(true);
      setDesktopNotificationsPreference(true);

      if (storeId && user?.id) {
        const subRes = await subscribeToBackgroundWebPush(storeId, user.id);
        if (subRes.ok) {
          setDesktopNotifFeedback(
            "تم تفعيل إشعارات الخلفية بنجاح — ستصلك التنبيهات حتى عند إغلاق التطبيق."
          );
        } else {
          setDesktopNotifFeedback(
            subRes.error ||
              "تم تفعيل إشعارات المتصفح (تعذّر ربط اشتراك الخلفية)."
          );
        }
      } else {
        setDesktopNotifFeedback("تم تفعيل إشعارات سطح المكتب بنجاح.");
      }
    } finally {
      setPushSubscribing(false);
    }
  }

  async function handleTestDesktopNotification() {
    if (testingPush) return;
    setTestingPush(true);
    setDesktopNotifFeedback(null);
    try {
      if (storeId && user?.id) {
        await subscribeToBackgroundWebPush(storeId, user.id);
      }
      const res = await triggerTestBackgroundWebPush();
      if (res.ok && (res.sent ?? 0) > 0) {
        setDesktopNotifFeedback(
          "تم إرسال إشعار خلفية (Web Push) حقيقي إلى هذا الجهاز!"
        );
      } else {
        const sentLocal = showDesktopNotification({
          title: "إشعار تجريبي — دكان AI",
          body: "إشعارات سطح المكتب تعمل بنجاح! ستصلك تنبيهات الطلبات والرسائل فوراً.",
          route: "/orders",
          tag: "dokkan-test-notif",
        });
        setDesktopNotifFeedback(
          sentLocal
            ? "تم إرسال إشعار سطح مكتب تجريبي."
            : res.error || "يرجى تفعيل إذن الإشعارات أولاً."
        );
      }
    } finally {
      setTestingPush(false);
    }
  }

  async function handleDesktopPwaInstall() {
    setInstallFeedback(null);
    const result = await promptInstall();
    if (result === "accepted") {
      setInstallFeedback("تم تثبيت تطبيق دكان AI على سطح المكتب بنجاح.");
    } else if (result === "unavailable") {
      setInstallFeedback(
        "يمكنك التثبيت من أيقونة التثبيت في شريط العنوان بالمتصفح (Chrome / Edge)."
      );
    }
  }

  const desktopActive = notifPermission === "granted" && desktopNotifEnabled;

  return (
    <div className="flex flex-col gap-5 flex-1">
      {/* Header */}
      <div className="px-1">
        <h1 className="font-display text-display-lg-mobile md:text-display-lg text-ink">
          الإعدادات
        </h1>
        <p className="font-body text-body-md text-ink/85 mt-1">
          أدر إعدادات متجرك في دكان AI، تنبيهات البريد الإلكتروني، إشعارات سطح
          المكتب، وتثبيت التطبيق
        </p>
      </div>

      <StaggerSection className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Email Notifications Card */}
        <StaggerCard className="lg:col-span-7 rounded-lg liquid-glass p-6 flex flex-col gap-5">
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
                  استلم تنبيهاً فورياً بتفاصيل كل طلب جديد في متجر «
                  {storeName || "دكان AI"}» (رقم الطلب، العميل، المنتجات،
                  والإجمالي بالدينار الأردني).
                </p>
              </div>
            </div>
          </div>

          <form
            onSubmit={(e) => void handleSave(e)}
            className="flex flex-col gap-4"
          >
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

        {/* Right Column: Desktop Notifications + Single Desktop PWA Install Card */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          {/* Desktop / Browser Notifications Card */}
          <StaggerCard className="rounded-lg liquid-glass p-5 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-full bg-sky/15 text-sky flex items-center justify-center shrink-0">
                  <span
                    className="material-symbols-outlined text-[20px]"
                    aria-hidden="true"
                  >
                    notifications_active
                  </span>
                </span>
                <div>
                  <h3 className="font-title text-title-md text-ink">
                    إشعارات سطح المكتب والخلفية
                  </h3>
                  <p className="font-body text-label-sm text-ink-muted">
                    تنبيهات فورية للطلبات والرسائل حتى عند إغلاق التطبيق
                  </p>
                </div>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 font-label text-label-sm shrink-0 ${
                  desktopActive
                    ? "bg-success/15 text-success-text"
                    : notifPermission === "denied"
                      ? "bg-danger/12 text-danger-text"
                      : "bg-surface-variant text-ink-muted"
                }`}
              >
                {desktopActive
                  ? "مفعّلة"
                  : notifPermission === "denied"
                    ? "محظورة"
                    : "متوقفة"}
              </span>
            </div>

            <label
              className={`inline-flex items-center justify-between gap-3 rounded-md bg-surface-container/75 border border-outline/40 px-3.5 py-2.5 ${
                pushSubscribing ? "opacity-65 cursor-wait" : "cursor-pointer"
              }`}
            >
              <span className="font-label text-label-md text-ink">
                {pushSubscribing
                  ? "جاري ربط إشعارات الخلفية..."
                  : "تفعيل إشعارات الخلفية (Web Push)"}
              </span>
              <input
                type="checkbox"
                disabled={pushSubscribing}
                checked={desktopActive}
                onChange={(e) =>
                  void handleToggleDesktopNotifications(e.target.checked)
                }
                className="sr-only peer"
              />
              <span className="w-10 h-5 rounded-full bg-outline peer-checked:bg-success relative transition-colors shrink-0 after:content-[''] after:absolute after:top-0.5 after:right-0.5 after:w-4 after:h-4 after:rounded-full after:bg-surface-container after:transition-transform peer-checked:after:-translate-x-5" />
            </label>

            {desktopActive && (
              <button
                type="button"
                disabled={testingPush}
                onClick={() => void handleTestDesktopNotification()}
                className="self-start inline-flex items-center gap-1.5 rounded-full bg-surface-container/90 border border-outline/50 px-4 py-1.5 font-label text-label-sm text-ink hover:bg-surface-container transition-colors disabled:opacity-60"
              >
                <span
                  className="material-symbols-outlined text-[15px]"
                  aria-hidden="true"
                >
                  notification_important
                </span>
                <span>
                  {testingPush ? "جاري الإرسال..." : "تجربة إشعار الخلفية"}
                </span>
              </button>
            )}

            {desktopNotifFeedback && (
              <p className="font-body text-label-sm text-ink-muted leading-relaxed">
                {desktopNotifFeedback}
              </p>
            )}
          </StaggerCard>

          {/* Single Desktop PWA Install Card (Auto-hidden once installed) */}
          {!isInstalled && (
            <StaggerCard className="rounded-lg liquid-glass p-5 flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-full bg-emerald-start/15 text-success-text flex items-center justify-center shrink-0">
                  <span
                    className="material-symbols-outlined text-[20px]"
                    aria-hidden="true"
                  >
                    install_desktop
                  </span>
                </span>
                <div>
                  <h3 className="font-title text-title-md text-ink">
                    تطبيق دكان AI لسطح المكتب
                  </h3>
                  <p className="font-body text-label-sm text-ink-muted">
                    افتح لوحة متجرك كتطبيق مستقل وسريع بدون أشرطة المتصفح
                  </p>
                </div>
              </div>

              <motion.button
                type="button"
                whileTap={reduced ? undefined : { scale: 0.97 }}
                onClick={() => void handleDesktopPwaInstall()}
                title={canInstall ? "تثبيت على سطح المكتب الآن" : "تثبيت على سطح المكتب"}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary text-on-primary px-5 py-2.5 font-label text-label-md shadow-sm hover:bg-charcoal transition-colors"
              >
                <span
                  className="material-symbols-outlined text-[18px]"
                  aria-hidden="true"
                >
                  download
                </span>
                <span>تثبيت على سطح المكتب</span>
              </motion.button>

              {installFeedback && (
                <p className="font-body text-label-sm text-ink-muted leading-relaxed">
                  {installFeedback}
                </p>
              )}
            </StaggerCard>
          )}
        </div>
      </StaggerSection>
    </div>
  );
}
