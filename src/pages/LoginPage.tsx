import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { useAuth } from "../components/AuthContext";
import { SPRING_POPOVER } from "../components/motion/SpatialMotion";

export function LoginPage() {
  const { session, loading, signIn } = useAuth();
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!loading && session) {
    return <Navigate to="/" replace />;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      await signIn(email, password);
      navigate("/", { replace: true });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "فشل تسجيل الدخول. تحقق من البيانات.";
      setError(message);
    } finally {
      setSubmitting(false);
    }
  }

  const features = [
    {
      icon: "forum",
      text: "ردود فورية ذكية على إنستغرام وواتساب",
    },
    {
      icon: "inventory_2",
      text: "إدارة الطلبات والمخزون وتحديثه تلقائياً",
    },
    {
      icon: "auto_awesome",
      text: "تقارير مبيعات ومستشار ذكاء اصطناعي",
    },
  ];

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-surface text-ink font-body">
      {/* Pure Warm Ambient Mesh Backdrop — enhances liquid-glass transparency */}
      <div
        className="fixed inset-0 pointer-events-none select-none dukkan-ambient-backdrop"
        aria-hidden="true"
      />

      <main className="relative z-10 min-h-screen flex items-center justify-center p-4 sm:p-6">
        <motion.section
          initial={
            reduced ? { opacity: 1 } : { opacity: 0, y: 16, scale: 0.97 }
          }
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={SPRING_POPOVER}
          className="w-full max-w-[880px] rounded-xl liquid-glass overflow-hidden grid grid-cols-1 md:grid-cols-2"
        >
          {/* Right (RTL Start): Glass Brand Showcase */}
          <div className="p-7 sm:p-10 flex flex-col justify-between gap-6 bg-surface-container/25 border-b md:border-b-0 md:border-l border-surface-container/50">
            <div className="flex flex-col gap-5">
              <div className="inline-flex items-center gap-2 self-start px-3 py-1.5 rounded-full bg-emerald-start/15 border border-emerald-start/25 text-emerald-deep text-label-sm font-medium">
                <span
                  className="w-2 h-2 rounded-full bg-emerald-start animate-pulse"
                  aria-hidden="true"
                />
                مساعد المبيعات الذكي • 24/7
              </div>

              <div className="flex items-center gap-4">
                <img
                  src="/images/dukkan-logo.png"
                  alt="DUKKAN"
                  className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl object-cover shadow-md border border-surface-container/80 bg-surface shrink-0"
                />
                <div>
                  <h1 className="font-headline text-headline-lg text-ink leading-tight">
                    دكان AI
                  </h1>
                  <p className="font-body text-body-md text-ink-muted mt-1">
                    لوحة التاجر الذكية لإدارة متجرك بكل سلاسة
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              {features.map((feat) => (
                <div
                  key={feat.icon}
                  className="flex items-center gap-3 rounded-DEFAULT bg-surface-container/45 border border-surface-container/65 px-3.5 py-2.5 text-body-sm text-ink shadow-sm"
                >
                  <span
                    className="material-symbols-outlined text-[18px] text-emerald-deep shrink-0"
                    aria-hidden="true"
                  >
                    {feat.icon}
                  </span>
                  <span>{feat.text}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Left (RTL End): Login Form */}
          <div className="p-7 sm:p-10 flex flex-col justify-center gap-6">
            <div>
              <h2 className="font-headline text-headline-md text-ink">
                تسجيل الدخول
              </h2>
              <p className="font-body text-body-sm text-ink-muted mt-1">
                أدخل بيانات متجرك للمتابعة إلى لوحة التحكم
              </p>
            </div>

            {error && (
              <div className="p-3.5 rounded-DEFAULT bg-danger/10 border border-danger/25 text-danger-text text-body-sm">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="email"
                  className="font-label text-label-md text-ink"
                >
                  البريد الإلكتروني
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full rounded-DEFAULT bg-surface-container/75 border border-surface-container/90 px-4 py-3 text-body-md text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary focus:ring-0 transition-colors"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="password"
                  className="font-label text-label-md text-ink"
                >
                  كلمة المرور
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    required
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-DEFAULT bg-surface-container/75 border border-surface-container/90 pl-4 pr-11 py-3 text-body-md text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary focus:ring-0 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={
                      showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"
                    }
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-ink-muted hover:text-ink transition-colors"
                  >
                    <span
                      className="material-symbols-outlined text-[20px]"
                      aria-hidden="true"
                    >
                      {showPassword ? "visibility_off" : "visibility"}
                    </span>
                  </button>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer mt-1">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="rounded border-outline text-primary focus:ring-primary/30"
                />
                <span className="font-body text-body-sm text-ink-muted">
                  تذكر الجلسة على هذا الجهاز
                </span>
              </label>

              <motion.button
                type="submit"
                disabled={submitting}
                whileTap={reduced ? undefined : { scale: 0.97 }}
                className="w-full rounded-full bg-primary text-on-primary py-3.5 font-label text-label-lg shadow-sm hover:bg-charcoal disabled:opacity-60 transition-colors mt-2"
              >
                {submitting ? "جاري تسجيل الدخول..." : "تسجيل الدخول"}
              </motion.button>
            </form>
          </div>
        </motion.section>
      </main>
    </div>
  );
}
