import { useState } from "react";
import { useLocation } from "wouter";
import { LogOut, Moon, Sun } from "lucide-react";
import SupportMessagesPage from "@/dashboard/pages/SupportMessagesPage";
import { useLanguage } from "@/dashboard/i18n";
import { useTheme } from "@/dashboard/contexts/ThemeContext";
import { useDashboardAuth0 } from "@/dashboard/security/Auth0DashboardSecurity";
import { signOutDashboard } from "@/dashboard/data/catalog";
import { BUSINESS_CHAT_PATH, rememberBusinessDestination } from "@/dashboard/lib/businessNavigation";

export default function BusinessChatPage() {
  const { lang, setLang } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const { enabled, logoutAuth0 } = useDashboardAuth0();
  const [, navigate] = useLocation();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState(false);
  const ar = lang === "ar";
  const t = (en: string, arabic: string) => ar ? arabic : en;
  async function logout() {
    setSigningOut(true); setError(false); rememberBusinessDestination();
    try {
      await signOutDashboard();
      if (enabled) await logoutAuth0(BUSINESS_CHAT_PATH);
      else navigate("/dashboard/login");
    } catch { setError(true); }
  }
  return <div className="flex h-full min-h-0 min-w-0 flex-col bg-background">
    <header className="flex shrink-0 items-center gap-2 border-b border-border bg-card px-3 pt-[max(6px,env(safe-area-inset-top))] pb-1.5">
      <strong className="min-w-0 flex-1 truncate text-sm">Space Call Business</strong>
      <button type="button" className="min-h-11 px-2 text-xs" onClick={() => setLang(ar ? "en" : "ar")}>{ar ? "EN" : "ع"}</button>
      <button type="button" className="grid size-11 place-items-center" onClick={toggleTheme} aria-label={t("Toggle theme", "تبديل المظهر")}>{theme === "dark" ? <Sun className="size-4"/> : <Moon className="size-4"/>}</button>
      <button type="button" className="grid size-11 place-items-center" disabled={signingOut && !error} onClick={() => void logout()} aria-label={t("Sign out", "تسجيل الخروج")}><LogOut className="size-4"/></button>
    </header>
    {signingOut ? <p role={error ? "alert" : "status"} className="p-4 text-sm">{error ? t("Sign out failed. Retry.", "تعذر تسجيل الخروج. أعد المحاولة.") : t("Signing out…", "جارٍ تسجيل الخروج…")}</p> :
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden"><SupportMessagesPage /></div>}
  </div>;
}
