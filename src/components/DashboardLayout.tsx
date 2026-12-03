import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Home,
  MessageSquare,
  ShoppingBag,
  Package,
  LogOut,
} from "lucide-react";
import { useAuth } from "./AuthContext";

const navItems = [
  { to: "/", label: "الرئيسية", icon: Home, end: true },
  { to: "/inbox", label: "المحادثات المباشرة", icon: MessageSquare, end: false },
  { to: "/orders", label: "إدارة الطلبات", icon: ShoppingBag, end: false },
  { to: "/products", label: "المنتجات والمخزون", icon: Package, end: false },
];

export function DashboardLayout() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await signOut();
    navigate("/login", { replace: true });
  }

  return (
    <div className="min-h-screen flex bg-upstream-bg text-upstream-ink">
      <aside className="w-64 shrink-0 bg-upstream-surface border-l border-gray-200 flex flex-col justify-between p-4">
        <div>
          <div className="pb-4 mb-4 border-b border-gray-200">
            <h1 className="text-lg font-bold text-upstream-primary">لوحة التاجر</h1>
            {user?.email && (
              <p className="text-xs text-gray-500 mt-1 truncate" dir="ltr">
                {user.email}
              </p>
            )}
          </div>

          <nav className="space-y-1">
            {navItems.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-upstream-primary text-white"
                      : "text-upstream-ink hover:bg-upstream-bg"
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="flex items-center justify-center gap-2 w-full px-3 py-2.5 rounded-lg border border-gray-200 text-sm font-medium text-upstream-ink hover:bg-red-50 hover:text-red-700 hover:border-red-200 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>تسجيل الخروج</span>
        </button>
      </aside>

      <main className="flex-1 p-8 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
}
