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

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-surface text-ink font-body">
      {/* Crisp Self-Hosted Studio Backdrop */}
      <div
        className="fixed inset-0 pointer-events-none select-none bg-gradient-to-br from-[#F5EFE6] via-[#EDE3D5] to-[#E3D5C3]"
        aria-hidden="true"
      >
        <img
          src="/images/studio-backdrop.jpg"
          alt=""
          className="w-full h-full object-cover"
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />
      </div>

      <main className="relative z-10 min-h-screen flex items-center justify-center p-6">
        <motion.section
          initial={
            reduced ? { opacity: 1 } : { opacity: 0, y: 16, scale: 0.97 }
          }
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={SPRING_POPOVER}
          className="w-full max-w-[480px] rounded-xl liquid-glass p-8 sm:p-10 flex flex-col gap-6"
        >
          {/* Dokkan AI Logo & Greeting */}
          <div className="flex flex-col items-center text-center gap-3">
            <div className="w-14 h-14 rounded-lg bg-gradient-to-br from-emerald-start to-emerald-end text-on-emerald-deep shadow-md flex items-center justify-center">
              <span
                className="material-symbols-outlined text-[28px]"
                aria-hidden="true"
              >
                storefront
              </span>
            </div>
            <div>
              <h1 className="font-headline text-headline-lg text-ink">دكان AI</h1>
              <p className="font-body text-body-md text-ink-muted mt-1">
                سجّل الدخول لإدارة طلباتك ومحادثات متجرك على إنستغرام
              </p>
            </div>
          </div>

          {error && (
            <div className="p-3.5 rounded-DEFAULT bg-danger/10 border border-danger/25 text-danger-text text-body-sm">
              {error}
            </div>
          )}

          {/* Login Form */}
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
                className="w-full rounded-DEFAULT bg-surface-container/80 border border-surface-container px-4 py-3 text-body-md text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary focus:ring-0 transition-colors"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="password"
                  className="font-label text-label-md text-ink"
                >
                  كلمة المرور
                </label>
              </div>
              <input
                id="password"
                type="password"
                required
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-DEFAULT bg-surface-container/80 border border-surface-container px-4 py-3 text-body-md text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary focus:ring-0 transition-colors"
              />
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
        </motion.section>
      </main>
    </div>
  );
}
