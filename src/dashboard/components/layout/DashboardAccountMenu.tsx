import DashboardBrandMark from "@/dashboard/components/layout/DashboardBrandMark";
import { useDashboardIdentity } from "@/dashboard/contexts/DashboardIdentityContext";
import { useTheme } from "@/dashboard/contexts/ThemeContext";
import { signOutDashboard } from "@/dashboard/data/catalog";
import { useLanguage } from "@/dashboard/i18n";
import { useDashboardAuth0 } from "@/dashboard/security/Auth0DashboardSecurity";
import {
  ChevronDown,
  FileText,
  Languages,
  LockKeyhole,
  LogOut,
  Moon,
  Settings2,
  Sun,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useLocation } from "wouter";

/**
 * The store and account menu. On wide screens it is the sidebar's brand row
 * ("Space Call" and a chevron); on phones it is the logo at the start of the
 * top bar. It holds what the old top bar held: who is signed in, the theme and
 * language switches, activity logs, security, settings and sign out.
 */
export default function DashboardAccountMenu({
  placement,
  onNavigate,
  closeWhen = false,
}: {
  placement: "sidebar" | "phone";
  onNavigate?: () => void;
  /** Close when the drawer that holds the menu closes. */
  closeWhen?: boolean;
}) {
  const { lang, setLang, t } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const { enabled: auth0Enabled, logoutAuth0 } = useDashboardAuth0();
  const identity = useDashboardIdentity();
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const roleLabel = identity.role
    ? t(identity.role === "admin" ? "Administrator" : "Editor")
    : t("Staff");

  useEffect(() => {
    if (closeWhen) setOpen(false);
  }, [closeWhen]);

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const close = (event: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  const keyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
    items[next]?.focus();
  };

  const go = (href: string) => {
    setOpen(false);
    onNavigate?.();
    navigate(href);
  };

  return (
    <div
      ref={rootRef}
      className="dashboard-account"
      data-placement={placement}
      onBlur={(event) => {
        // Safari and Firefox on macOS don't focus a clicked button, so a click
        // inside the menu blurs with no relatedTarget: only close when focus
        // really moved elsewhere. Clicks outside close it from mousedown.
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={
          placement === "sidebar"
            ? "dashboard-account-trigger dashboard-brand-row"
            : "dashboard-account-trigger dashboard-phone-logo"
        }
        aria-label={t("Account menu")}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
      >
        <span className="dashboard-brand-tile" aria-hidden="true">
          <DashboardBrandMark />
        </span>
        {placement === "sidebar" ? (
          <>
            <span className="dashboard-brand-name dashboard-sidebar-label">Space Call</span>
            <ChevronDown
              className="dashboard-brand-chevron dashboard-sidebar-label"
              aria-hidden="true"
            />
          </>
        ) : null}
      </button>
      {open && (
        <div
          id={menuId}
          className="dashboard-account-menu"
          data-placement={placement}
          role="menu"
          aria-label={t("Account menu")}
          onKeyDown={keyboard}
        >
          <div className="dashboard-account-summary" role="presentation">
            <bdi className="dashboard-account-name" title={identity.name}>
              {identity.loading ? t("Loading…") : identity.name}
            </bdi>
            <span>{roleLabel}</span>
          </div>
          <button
            type="button"
            role="menuitem"
            className="dashboard-account-item dashboard-theme-toggle"
            onClick={() => toggleTheme()}
          >
            {theme === "dark" ? (
              <Sun className="size-4" aria-hidden="true" />
            ) : (
              <Moon className="size-4" aria-hidden="true" />
            )}
            {theme === "dark" ? t("Switch to light mode") : t("Switch to dark mode")}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dashboard-account-item dashboard-lang-switch"
            onClick={() => setLang(lang === "en" ? "ar" : "en")}
          >
            <Languages className="size-4" aria-hidden="true" />
            {lang === "en" ? "العربية" : "English"}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dashboard-account-item"
            onClick={() => go("/dashboard/activity")}
          >
            <FileText className="size-4" aria-hidden="true" /> {t("Activity logs")}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dashboard-account-item"
            onClick={() => go("/dashboard/security")}
          >
            <LockKeyhole className="size-4" aria-hidden="true" /> {t("Security")}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dashboard-account-item"
            onClick={() => go("/dashboard/settings")}
          >
            <Settings2 className="size-4" aria-hidden="true" /> {t("Settings")}
          </button>
          <button
            type="button"
            role="menuitem"
            className="dashboard-account-item is-danger"
            onClick={async () => {
              setOpen(false);
              await signOutDashboard().catch(() => undefined);
              if (auth0Enabled) {
                await logoutAuth0();
                return;
              }
              navigate("/dashboard/login");
            }}
          >
            <LogOut className="size-4" aria-hidden="true" /> {t("Sign out")}
          </button>
        </div>
      )}
    </div>
  );
}
