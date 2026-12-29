import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { useLocation } from "wouter";
import { ClipboardPlus, PackagePlus, Plus, Store, Wrench } from "lucide-react";
import { unavailableDashboardRoutes } from "@/dashboard/config/capabilities";
import { preloadDashboardRoute } from "@/dashboard/config/routes";
import { useCareAccess } from "@/dashboard/care/CareAccessContext";
import { canSeeCareHref } from "@/dashboard/care/domain";
import { useLanguage } from "@/dashboard/i18n";

/** The things the shop starts most often, in one place: the sidebar's "New"
 * button and the phone's centre "+" open this same list. Every action is an
 * existing page; this menu only shortens the way there. */
export const DASHBOARD_NEW_ACTIONS = [
  { label: "Quick product", href: "/dashboard/products/new", icon: PackagePlus },
  { label: "New sale", href: "/dashboard/pos", icon: Store },
  { label: "New purchase order", href: "/dashboard/purchase-orders/new", icon: ClipboardPlus },
  { label: "New repair", href: "/dashboard/care/new", icon: Wrench },
] as const;

export function useDashboardNewActions() {
  const careAccess = useCareAccess();
  return DASHBOARD_NEW_ACTIONS.filter(
    (action) =>
      !unavailableDashboardRoutes.has(action.href) &&
      canSeeCareHref(action.href, careAccess.capabilities),
  );
}

export default function DashboardNewMenu({
  placement,
  trigger,
  onNavigate,
  closeWhen = false,
}: {
  /** "sidebar" opens below the button; "sheet" opens as a bottom sheet on phones. */
  placement: "sidebar" | "sheet";
  trigger: (props: { open: boolean; toggle: () => void; menuId: string }) => ReactNode;
  onNavigate?: () => void;
  /** Close the menu when its container goes away (the phone drawer closes). */
  closeWhen?: boolean;
}) {
  const { t } = useLanguage();
  const [, navigate] = useLocation();
  const actions = useDashboardNewActions();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (closeWhen) setOpen(false);
  }, [closeWhen]);

  const returnFocusRef = useRef(false);
  const close = (returnFocus: boolean) => {
    returnFocusRef.current = returnFocus;
    setOpen(false);
  };
  useEffect(() => {
    if (open || !returnFocusRef.current) return;
    returnFocusRef.current = false;
    (
      triggerRef.current ?? rootRef.current?.querySelector<HTMLElement>('[aria-haspopup="menu"]')
    )?.focus();
  }, [open]);

  // role="menu": arrows, Home and End move between items; Escape closes and
  // returns focus to the button, without also closing the drawer around it.
  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = [
      ...(rootRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? []),
    ];
    if (!items.length) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : items.length - 1) + items.length) %
            items.length;
    items[next]?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    // A window listener still catches Escape when focus has left the menu.
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    window.addEventListener("keydown", escape);
    triggerRef.current =
      rootRef.current?.querySelector<HTMLElement>('[aria-haspopup="menu"]') ?? null;
    rootRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);

  const go = (href: string) => {
    void preloadDashboardRoute(href);
    setOpen(false);
    onNavigate?.();
    navigate(href);
  };

  return (
    <div
      ref={rootRef}
      className={`dashboard-new-menu is-${placement}`}
      data-open={open ? "true" : undefined}
    >
      {trigger({ open, toggle: () => setOpen((value) => !value), menuId })}
      {open && (
        <>
          {placement === "sheet" && (
            <button
              type="button"
              aria-label={t("Close menu")}
              className="dashboard-new-menu-backdrop"
              onClick={() => close(true)}
            />
          )}
          <div
            id={menuId}
            role="menu"
            aria-label={t("Create something new")}
            className="dashboard-new-menu-list"
          >
            {placement === "sheet" && (
              <p className="dashboard-new-menu-title">{t("Create something new")}</p>
            )}
            {actions.map(({ label, href, icon: Icon }) => (
              <button
                key={href}
                type="button"
                role="menuitem"
                className="dashboard-new-menu-item"
                onMouseEnter={() => void preloadDashboardRoute(href)}
                onClick={() => go(href)}
              >
                <span className="dashboard-new-menu-icon" aria-hidden="true">
                  <Icon className="size-[18px]" strokeWidth={1.8} />
                </span>
                <span className="min-w-0 flex-1 truncate text-start">{t(label)}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function NewMenuPlusIcon() {
  return <Plus className="size-[18px]" strokeWidth={2} aria-hidden="true" />;
}
