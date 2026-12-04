import { useEffect, useRef, useState, type FormEvent } from "react";
import { NavLink, useLocation, useNavigate, useOutlet } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useAuth } from "../components/AuthContext";
import { useOrderAlerts } from "../hooks/useOrderAlerts";
import { usePwaInstall } from "../hooks/usePwaInstall";
import {
  SPRING_PILL,
  SPRING_POPOVER,
} from "../components/motion/SpatialMotion";

interface NavItem {
  to: string;
  label: string;
  icon: string;
  placeholder: string;
}

const NAV_ITEMS: NavItem[] = [
  {
    to: "/",
    label: "الرئيسية",
    icon: "home",
    placeholder: "اعرض مبيعات هذا الشهر أو صافي الأرباح...",
  },
  {
    to: "/inbox",
    label: "صندوق الوارد",
    icon: "chat_bubble",
    placeholder: "لخّص محادثات إنستغرام غير المقروءة...",
  },
  {
    to: "/orders",
    label: "الطلبات",
    icon: "receipt_long",
    placeholder: "ابحث عن طلب أو عميل...",
  },
  {
    to: "/products",
    label: "المنتجات",
    icon: "inventory_2",
    placeholder: "اعرض المنتجات منخفضة المخزون أو الأعلى ربحاً...",
  },
  {
    to: "/reports",
    label: "التقارير",
    icon: "pie_chart",
    placeholder: "اعرض تقرير الإيرادات وصافي الأرباح...",
  },
];

export function AppShell() {
  const { user, signOut } = useAuth();
  const { alerts, unreadCount, markAllRead } = useOrderAlerts();
  const { canInstall, isInstalled, promptInstall } = usePwaInstall();

  const location = useLocation();
  const navigate = useNavigate();
  const outlet = useOutlet();
  const reduced = useReducedMotion();

  const [notifOpen, setNotifOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [commandText, setCommandText] = useState("");
  const [installToast, setInstallToast] = useState<string | null>(null);

  const notifRef = useRef<HTMLDivElement>(null);
  const quickRef = useRef<HTMLDivElement>(null);

  const activeNav =
    NAV_ITEMS.find((item) =>
      item.to === "/"
        ? location.pathname === "/"
        : location.pathname.startsWith(item.to)
    ) ?? NAV_ITEMS[0];

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      const target = event.target as Node;
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (quickRef.current && !quickRef.current.contains(target)) {
        setQuickOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    setNotifOpen(false);
    setQuickOpen(false);
  }, [location.pathname]);

  async function handleLogout() {
    await signOut();
    navigate("/login", { replace: true });
  }

  async function handleInstallClick() {
    const result = await promptInstall();
    if (result === "unavailable") {
      setInstallToast(
        "يمكنك تثبيت متجري من قائمة المتصفح (إضافة إلى الشاشة الرئيسية)."
      );
      window.setTimeout(() => setInstallToast(null), 3500);
    }
  }

  function handleCommandSubmit(e: FormEvent) {
    e.preventDefault();
    const q = commandText.trim().toLowerCase();
    if (!q) return;

    if (q.includes("طلب") || q.includes("ord")) {
      navigate("/orders");
    } else if (
      q.includes("منتج") ||
      q.includes("مخزون") ||
      q.includes("شراء") ||
      q.includes("تكلف")
    ) {
      navigate("/products");
    } else if (
      q.includes("تقرير") ||
      q.includes("تقارير") ||
      q.includes("ربح") ||
      q.includes("مبيعات") ||
      q.includes("إيراد")
    ) {
      navigate("/reports");
    } else if (q.includes("محادث") || q.includes("إنستغرام") || q.includes("بوت")) {
      navigate("/inbox");
    } else {
      navigate("/");
    }
    setCommandText("");
  }

  const merchantLabel = user?.email?.split("@")[0]
    ? "متجري"
    : "متجري";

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
        <div className="absolute inset-0 bg-[#F5EFE6]/12" />
      </div>

      {/* Main Spatial Viewport */}
      <div className="relative z-10 min-h-screen max-w-[1320px] mx-auto px-3.5 sm:px-6 pt-4 sm:pt-5 pb-6 flex flex-col gap-4">
        {/* Unified Top Spatial Glass Bar */}
        <header className="w-full rounded-full liquid-glass-dark px-3 py-1.5 flex items-center justify-between gap-3 sm:gap-4 relative z-40">
          {/* Right (RTL Start): Avatar + Greeting */}
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src="/images/merchant-avatar.jpg"
              alt="متجري"
              className="w-8 h-8 rounded-full object-cover border border-surface-container/60 shadow-sm bg-emerald-start/30"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
            <div className="flex flex-col">
              <span className="font-title text-label-lg text-on-primary pl-1 leading-tight">
                أهلاً، {merchantLabel}
              </span>
              {user?.email && (
                <span
                  className="hidden sm:block text-[10px] text-on-primary/70 leading-tight truncate max-w-[150px]"
                  dir="ltr"
                >
                  {user.email}
                </span>
              )}
            </div>
          </div>

          {/* Center: Inner Frosted AI Command Bar with Glowing Purple Orb */}
          <form
            onSubmit={handleCommandSubmit}
            className="hidden md:flex items-center gap-3 flex-1 max-w-[440px] rounded-full bg-primary/35 border border-surface-container/25 px-3.5 py-1.5 focus-within:border-surface-container/55 transition-colors"
          >
            <span
              className="w-5 h-5 rounded-full bg-gradient-to-tr from-orb-indigo via-orb-purple to-sky shadow-[0_0_12px_rgba(139,92,246,0.75)] shrink-0"
              aria-hidden="true"
            />
            <input
              type="text"
              value={commandText}
              onChange={(e) => setCommandText(e.target.value)}
              placeholder={activeNav.placeholder}
              aria-label="شريط الأوامر الذكي"
              className="w-full bg-transparent border-0 p-0 text-body-sm text-on-primary placeholder:text-on-primary/75 focus:outline-none focus:ring-0"
            />
          </form>

          {/* Left (RTL End): PWA Install + Notifications */}
          <div className="relative flex items-center gap-2 shrink-0" ref={notifRef}>
            {!isInstalled && (
              <motion.button
                type="button"
                whileTap={reduced ? undefined : { scale: 0.96 }}
                onClick={() => void handleInstallClick()}
                title={canInstall ? "تثبيت التطبيق الآن" : "تثبيت التطبيق"}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-surface-container/20 hover:bg-surface-container/30 border border-surface-container/35 px-3 py-1.5 font-label text-label-sm text-on-primary transition-colors"
              >
                <span
                  className="material-symbols-outlined text-[15px]"
                  aria-hidden="true"
                >
                  install_desktop
                </span>
                <span>تثبيت التطبيق</span>
              </motion.button>
            )}

            <motion.button
              type="button"
              whileTap={reduced ? undefined : { scale: 0.94 }}
              onClick={() => setNotifOpen((prev) => !prev)}
              aria-label="الإشعارات"
              aria-expanded={notifOpen}
              className="relative w-9 h-9 rounded-full bg-surface-container text-ink shadow-sm flex items-center justify-center hover:scale-105 transition-transform"
            >
              <span
                className="material-symbols-outlined text-[19px]"
                aria-hidden="true"
              >
                notifications
              </span>
              {unreadCount > 0 && (
                <span className="absolute top-1.5 left-2 w-2.5 h-2.5 rounded-full bg-danger ring-2 ring-surface-container" />
              )}
            </motion.button>

            {/* Floating Frosted Notifications Popover */}
            <AnimatePresence>
              {notifOpen && (
                <motion.div
                  initial={
                    reduced
                      ? { opacity: 0 }
                      : { opacity: 0, y: -8, scale: 0.96 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={
                    reduced
                      ? { opacity: 0 }
                      : { opacity: 0, y: -6, scale: 0.97 }
                  }
                  transition={SPRING_POPOVER}
                  className="absolute top-12 left-0 w-80 max-w-[90vw] rounded-lg liquid-glass-popover p-4 z-50 origin-top-left"
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <span className="font-title text-title-md text-ink">
                        الإشعارات
                      </span>
                      {unreadCount > 0 && (
                        <span className="rounded-full bg-coral/15 text-coral px-2 py-0.5 font-label text-label-sm tabular-nums">
                          {unreadCount}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={markAllRead}
                      className="font-label text-label-md text-coral hover:underline"
                    >
                      تحديد الكل كمقروء
                    </button>
                  </div>

                  <div className="flex flex-col gap-2 max-h-72 overflow-y-auto">
                    {alerts.length === 0 ? (
                      <div className="py-6 text-center text-body-sm text-ink-muted">
                        لا توجد إشعارات جديدة حالياً
                      </div>
                    ) : (
                      alerts.map((alert) => {
                        const iconMeta =
                          alert.type === "new_order"
                            ? {
                                bg: "bg-success/15 text-success-text",
                                icon: "shopping_bag",
                              }
                            : alert.type === "low_stock"
                              ? {
                                  bg: "bg-amber/15 text-warning-text",
                                  icon: "inventory_2",
                                }
                              : {
                                  bg: "bg-sky/15 text-sky",
                                  icon: "smart_toy",
                                };

                        return (
                          <div
                            key={alert.id}
                            className="flex items-start gap-2.5 p-2.5 rounded-md bg-surface-container/75 border border-surface-container/80"
                          >
                            <span
                              className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${iconMeta.bg}`}
                            >
                              <span
                                className="material-symbols-outlined text-[16px]"
                                aria-hidden="true"
                              >
                                {iconMeta.icon}
                              </span>
                            </span>
                            <div className="flex-1 min-w-0">
                              <p className="font-label text-label-md text-ink leading-snug">
                                {alert.title}
                              </p>
                              <p className="font-body text-body-sm text-ink-muted tabular-nums mt-0.5">
                                {alert.subtitle}
                              </p>
                            </div>
                            {alert.unread && (
                              <span className="w-2 h-2 rounded-full bg-coral mt-1.5 shrink-0" />
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </header>

        {/* Subtle PWA Toast */}
        <AnimatePresence>
          {installToast && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="self-center rounded-full liquid-glass-popover px-4 py-2 text-body-sm text-ink shadow-md"
            >
              {installToast}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Outer Subtle Spatial Glass Window */}
        <div className="rounded-xl liquid-glass-shell p-3.5 sm:p-5 flex items-stretch gap-4 flex-1">
          {/* Right-Side Vertical Glass Icon Rail */}
          <nav
            aria-label="التنقل الجانبي"
            className="sticky top-6 self-start hidden lg:flex flex-col items-center gap-2 rounded-full liquid-glass-dark p-1.5 z-20"
          >
            {NAV_ITEMS.map((item) => {
              const isActive =
                item.to === "/"
                  ? location.pathname === "/"
                  : location.pathname.startsWith(item.to);

              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  aria-label={item.label}
                  title={item.label}
                  className="relative w-10 h-10 rounded-full flex items-center justify-center transition-colors"
                >
                  {isActive && (
                    <motion.span
                      layoutId="activeRailCircle"
                      transition={SPRING_PILL}
                      className="absolute inset-0 rounded-full bg-surface-container shadow-sm"
                    />
                  )}
                  <span
                    className={`relative z-10 material-symbols-outlined text-[20px] transition-colors ${
                      isActive
                        ? "text-ink"
                        : "text-on-primary/85 hover:text-on-primary"
                    }`}
                    style={
                      isActive
                        ? { fontVariationSettings: "'FILL' 1" }
                        : undefined
                    }
                    aria-hidden="true"
                  >
                    {item.icon}
                  </span>
                </NavLink>
              );
            })}

            <div className="w-5 h-px bg-surface-container/30 my-1" />

            <motion.button
              type="button"
              whileTap={reduced ? undefined : { scale: 0.92 }}
              onClick={() => void handleLogout()}
              aria-label="تسجيل الخروج"
              title="تسجيل الخروج"
              className="w-10 h-10 rounded-full text-on-primary/85 hover:bg-danger/30 hover:text-on-primary flex items-center justify-center transition-colors"
            >
              <span
                className="material-symbols-outlined text-[20px]"
                aria-hidden="true"
              >
                logout
              </span>
            </motion.button>
          </nav>

          {/* Main Spatial Workspace with Animated Route Transitions */}
          <main className="flex-1 min-w-0 flex flex-col">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={location.pathname}
                initial={
                  reduced
                    ? { opacity: 1 }
                    : { opacity: 0, y: 12, scale: 0.985 }
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={
                  reduced
                    ? { opacity: 0 }
                    : { opacity: 0, y: -8, scale: 0.99 }
                }
                transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
                className="flex-1 flex flex-col gap-4"
              >
                {outlet}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>

        {/* Bottom Centered Floating Glass Dock + Quick Action + Button */}
        <div className="sticky bottom-4 sm:bottom-5 self-center z-40 flex items-center gap-2.5 max-w-[96vw]">
          <nav
            aria-label="شريط التنقل السفلي"
            className="rounded-full liquid-glass-dark px-2 py-1.5 flex items-center gap-1 overflow-x-auto"
          >
            {NAV_ITEMS.map((item) => {
              const isActive =
                item.to === "/"
                  ? location.pathname === "/"
                  : location.pathname.startsWith(item.to);

              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  className="relative rounded-full px-3.5 sm:px-4 py-1.5 font-label text-label-md whitespace-nowrap transition-colors"
                >
                  {isActive && (
                    <motion.span
                      layoutId="activeDockPill"
                      transition={SPRING_PILL}
                      className="absolute inset-0 rounded-full bg-surface-container shadow-sm"
                    />
                  )}
                  <span
                    className={`relative z-10 transition-colors ${
                      isActive
                        ? "text-ink font-semibold"
                        : "text-on-primary/85 hover:text-on-primary"
                    }`}
                  >
                    {item.label}
                  </span>
                </NavLink>
              );
            })}
          </nav>

          {/* + Quick Action Floating Button with 45deg Rotation & Spring Menu */}
          <div className="relative" ref={quickRef}>
            <AnimatePresence>
              {quickOpen && (
                <motion.div
                  initial={
                    reduced
                      ? { opacity: 0 }
                      : { opacity: 0, y: 10, scale: 0.94 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={
                    reduced
                      ? { opacity: 0 }
                      : { opacity: 0, y: 8, scale: 0.95 }
                  }
                  transition={SPRING_POPOVER}
                  className="absolute bottom-14 left-0 w-56 rounded-lg liquid-glass-popover p-2 flex flex-col gap-1 z-50 origin-bottom-left"
                >
                  <button
                    type="button"
                    onClick={() => navigate("/products?add=1")}
                    className="w-full text-right rounded-md px-3 py-2.5 hover:bg-surface-container/80 flex items-center gap-2.5 transition-colors"
                  >
                    <span className="w-7 h-7 rounded-full bg-emerald-start/15 text-success-text flex items-center justify-center shrink-0">
                      <span
                        className="material-symbols-outlined text-[16px]"
                        aria-hidden="true"
                      >
                        add_box
                      </span>
                    </span>
                    <span className="font-label text-label-md text-ink">
                      إضافة منتج جديد
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate("/orders?new=1")}
                    className="w-full text-right rounded-md px-3 py-2.5 hover:bg-surface-container/80 flex items-center gap-2.5 transition-colors"
                  >
                    <span className="w-7 h-7 rounded-full bg-primary/10 text-ink flex items-center justify-center shrink-0">
                      <span
                        className="material-symbols-outlined text-[16px]"
                        aria-hidden="true"
                      >
                        receipt_long
                      </span>
                    </span>
                    <span className="font-label text-label-md text-ink">
                      إنشاء طلب يدوي
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate("/inbox")}
                    className="w-full text-right rounded-md px-3 py-2.5 hover:bg-surface-container/80 flex items-center gap-2.5 transition-colors"
                  >
                    <span className="w-7 h-7 rounded-full bg-sky/15 text-sky flex items-center justify-center shrink-0">
                      <span
                        className="material-symbols-outlined text-[16px]"
                        aria-hidden="true"
                      >
                        chat_bubble
                      </span>
                    </span>
                    <span className="font-label text-label-md text-ink">
                      محادثات إنستغرام
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="lg:hidden w-full text-right rounded-md px-3 py-2.5 hover:bg-danger/10 flex items-center gap-2.5 transition-colors border-t border-outline/30 mt-1 pt-2.5"
                  >
                    <span className="w-7 h-7 rounded-full bg-danger/15 text-danger-text flex items-center justify-center shrink-0">
                      <span
                        className="material-symbols-outlined text-[16px]"
                        aria-hidden="true"
                      >
                        logout
                      </span>
                    </span>
                    <span className="font-label text-label-md text-danger-text">
                      تسجيل الخروج
                    </span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <motion.button
              type="button"
              whileTap={reduced ? undefined : { scale: 0.93 }}
              onClick={() => setQuickOpen((prev) => !prev)}
              aria-label="إجراءات سريعة"
              aria-expanded={quickOpen}
              className="w-11 h-11 rounded-full bg-surface-container text-ink border border-surface-container shadow-[0_12px_30px_rgba(15,23,42,0.16)] flex items-center justify-center shrink-0 hover:scale-105 transition-transform"
            >
              <motion.span
                animate={{ rotate: quickOpen ? 45 : 0 }}
                transition={SPRING_PILL}
                className="material-symbols-outlined text-[22px]"
                aria-hidden="true"
              >
                add
              </motion.span>
            </motion.button>
          </div>
        </div>
      </div>
    </div>
  );
}
