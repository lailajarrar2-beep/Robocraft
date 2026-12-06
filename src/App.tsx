import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./components/AuthContext";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { StoreDataProvider } from "./context/StoreDataContext";
import { AppShell } from "./layouts/AppShell";
import { LoginPage } from "./pages/LoginPage";
import { Dashboard } from "./pages/Dashboard";
import { Inbox } from "./pages/Inbox";
import { Orders } from "./pages/Orders";
import { Products } from "./pages/Products";
import { Reports } from "./pages/Reports";
import { Advisor } from "./pages/Advisor";
import { Settings } from "./pages/Settings";

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <StoreDataProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />

            <Route element={<ProtectedRoute />}>
              <Route element={<AppShell />}>
                <Route path="/" element={<Dashboard />} />
                <Route path="/inbox" element={<Inbox />} />
                <Route path="/orders" element={<Orders />} />
                <Route path="/products" element={<Products />} />
                <Route path="/reports" element={<Reports />} />
                <Route path="/advisor" element={<Advisor />} />
                <Route path="/settings" element={<Settings />} />
              </Route>
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </StoreDataProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
