import DashboardCommandCenter from "@/dashboard/components/layout/DashboardCommandCenter";
import DashboardBrandMark from "@/dashboard/components/layout/DashboardBrandMark";
import { useDashboardIdentity } from "@/dashboard/contexts/DashboardIdentityContext";
import { activeDashboardNavigationItem, normalizeDashboardPath, preloadDashboardRoute } from "@/dashboard/config/routes";
import { signOutDashboard } from "@/dashboard/data/catalog";
import { useLanguage } from "@/dashboard/i18n";
import { useTheme } from "@/dashboard/contexts/ThemeContext";
import { useDashboardAuth0 } from "@/dashboard/security/Auth0DashboardSecurity";
import {
  ChevronDown,
  FileText,
  LockKeyhole,
  LogOut,
  MessageCircle,
  Menu,
  Moon,
  Settings2,
  Sun,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { loadSupportUnreadCount } from "@/lib/supportChat";

export default function Header({ onMenu }: { onMenu: () => void }) {
  const { lang, setLang, t } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const { user } = useCustomerAuth();
  const unread = useQuery({ queryKey: ["support-unread", user?.id], queryFn: loadSupportUnreadCount, enabled: Boolean(user?.id), staleTime: 5000, refetchInterval: 10000, retry: false, gcTime: 0 });
  const unreadCount = unread.isError ? 0 : (unread.data ?? 0);
  const { enabled: auth0Enabled, logoutAuth0 } = useDashboardAuth0();
  const [profileOpen, setProfileOpen] = useState(false);
  const [location, navigate] = useLocation();
  const identity = useDashboardIdentity();
  const profileRef = useRef<HTMLDivElement>(null);
  const activeRoute = activeDashboardNavigationItem(location);
  const roleLabel = identity.role
    ? t(identity.role === "admin" ? "Administrator" : "Editor")
    : t("Staff");
  useEffect(() => {
    if (!profileOpen) return;
    [...(profileRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])]
      .find((item) => item.offsetParent !== null)
      ?.focus();
    const close = (event: MouseEvent) => {
      if (!profileRef.current?.contains(event.target as Node)) setProfileOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setProfileOpen(false);
        profileRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [profileOpen]);
  const profileKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ].filter((item) => item.offsetParent !== null);
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
    items[next]?.focus();
  };
  return (
    <header className="dashboard-header dashboard-commandbar sticky top-0 z-30 flex min-h-[68px] items-center justify-between gap-3 border-b border-border/80 bg-background/95 px-3 py-2 backdrop-blur-md sm:h-[74px] sm:px-6 sm:py-0 lg:px-8">
      <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-3">
        <button
          type="button"
          onClick={onMenu}
          className="dashboard-menu-trigger dashboard-icon-button dashboard-icon-button-lg grid size-11 shrink-0 place-items-center rounded-lg border border-border bg-card text-muted-foreground lg:hidden"
          aria-label={t("Open dashboard menu")}
        >
          <Menu className="size-5" />
        </button>
        <div className="dashboard-header-location hidden min-w-0 shrink-0 items-center gap-2.5 lg:flex">
          <span className="dashboard-header-location-brand">Space Call</span>
          <span aria-hidden="true" className="dashboard-header-separator" />
          <span className="max-w-[11rem] truncate text-sm font-semibold text-foreground">{t(activeRoute?.label ?? "Dashboard")}</span>
        </div>
        {activeRoute && activeRoute.href !== "/dashboard/messages" && (
          <span className="dashboard-header-page-name" aria-hidden="true">{t(activeRoute.label)}</span>
        )}
        <div className="dashboard-header-search min-w-0 flex-1"><DashboardCommandCenter /></div>
      </div>
      {activeRoute && normalizeDashboardPath(location) === activeRoute.href && (
        <div id="dashboard-page-actions-slot" className="dashboard-header-page-actions" />
      )}
      <div className="dashboard-header-actions flex shrink-0 items-center gap-1 sm:gap-2.5">
        {/* Phones: Messages lives here, beside search, with its unread count. */}
        <button
          type="button"
          onTouchStart={() => void preloadDashboardRoute("/dashboard/messages")}
          onClick={() => {
            void preloadDashboardRoute("/dashboard/messages");
            navigate("/dashboard/messages");
          }}
          className="dashboard-icon-button dashboard-toolbar-button dashboard-header-messages relative grid size-10 place-items-center rounded-lg text-muted-foreground lg:hidden"
          aria-label={unreadCount > 0 ? `${t("Messages")}, ${unreadCount} ${t("Unread messages")}` : t("Messages")}
          aria-current={normalizeDashboardPath(location).startsWith("/dashboard/messages") ? "page" : undefined}
          title={t("Messages")}
        >
          <MessageCircle className="size-[18px]" />
          {unreadCount > 0 && (
            <span aria-hidden="true" className="absolute -end-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </button>
        <button
          onClick={() => navigate("/dashboard/activity")}
          className="dashboard-icon-button dashboard-toolbar-button hidden size-10 place-items-center rounded-lg text-muted-foreground transition hover:bg-card hover:text-foreground sm:grid"
          aria-label={t("Activity logs")}
          title={t("Activity logs")}
        >
          <FileText className="size-[18px]" />
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          className="dashboard-icon-button dashboard-theme-toggle grid size-10 place-items-center rounded-lg border border-transparent text-muted-foreground transition hover:border-border hover:bg-card hover:text-foreground active:scale-95"
          aria-label={theme === "dark" ? t("Switch to light mode") : t("Switch to dark mode")}
          aria-pressed={theme === "dark"}
          title={theme === "dark" ? t("Switch to light mode") : t("Switch to dark mode")}
        >
          {theme === "dark" ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
        </button>
        <div className="hidden h-8 w-px bg-border sm:block" />
        <button
          onClick={() => setLang(lang === "en" ? "ar" : "en")}
          className="dashboard-compact-control dashboard-lang-switch min-h-9 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground transition hover:text-primary"
          title={lang === "en" ? "العربية" : t("English")}
        >
          {lang === "en" ? t("AR") : t("EN")}
        </button>

        <div
          className="relative"
          ref={profileRef}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setProfileOpen(false);
          }}
        >
          <button
            onClick={() => setProfileOpen((current) => !current)}
            className="dashboard-account-trigger flex items-center gap-2 rounded-lg p-1.5 pe-2 transition-colors hover:bg-muted"
            aria-label={t("Account menu")}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setProfileOpen(true);
              }
            }}
            aria-haspopup="menu"
            aria-expanded={profileOpen}
          >
            <div className="dashboard-header-brand-icon grid size-8 shrink-0 place-items-center">
              <DashboardBrandMark />
            </div>
            <div className="dashboard-account-copy hidden min-w-0 text-start sm:block">
              <div className="truncate text-[12px] font-bold text-foreground" title={identity.name}>
                <bdi>{identity.loading ? t("Loading…") : identity.name}</bdi>
              </div>
              <div className="truncate text-[11px] font-medium text-muted-foreground">
                {roleLabel}
              </div>
            </div>
            <ChevronDown className="hidden size-4 text-muted-foreground sm:block" />
          </button>

          {profileOpen && (
            <div
              className="dashboard-account-menu"
              role="menu"
              aria-label={t("Account menu")}
              onKeyDown={profileKeyboard}
            >
              <div className="dashboard-account-summary" role="presentation">
                <bdi className="dashboard-account-name" title={identity.name}>
                  {identity.loading ? t("Loading…") : identity.name}
                </bdi>
                <span>{roleLabel}</span>
              </div>
              {/* The toolbar button for this page is hidden on phones. */}
              <button
                onClick={() => {
                  setProfileOpen(false);
                  navigate("/dashboard/activity");
                }}
                className="dashboard-account-item sm:hidden"
                role="menuitem"
              >
                <FileText className="size-4" aria-hidden="true" /> {t("Activity logs")}
              </button>
              <button
                onClick={() => {
                  setProfileOpen(false);
                  navigate("/dashboard/security");
                }}
                className="dashboard-account-item"
                role="menuitem"
              >
                <LockKeyhole className="size-4" aria-hidden="true" /> {t("Security")}
              </button>
              <button
                onClick={() => {
                  setProfileOpen(false);
                  navigate("/dashboard/settings");
                }}
                className="dashboard-account-item"
                role="menuitem"
              >
                <Settings2 className="size-4" aria-hidden="true" /> {t("Settings")}
              </button>
              <button
                onClick={async () => {
                  setProfileOpen(false);
                  await signOutDashboard().catch(() => undefined);
                  if (auth0Enabled) {
                    await logoutAuth0();
                    return;
                  }
                  navigate("/dashboard/login");
                }}
                className="dashboard-account-item is-danger"
                role="menuitem"
              >
                <LogOut className="size-4" aria-hidden="true" /> {t("Sign out")}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
