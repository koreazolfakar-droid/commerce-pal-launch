import { useQuery } from "@tanstack/react-query";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { loadSupportUnreadCount } from "@/lib/supportChat";
import { unavailableDashboardRoutes } from "@/dashboard/config/capabilities";
import { useDashboardIdentity } from "@/dashboard/contexts/DashboardIdentityContext";
import { useCareAccess } from "@/dashboard/care/CareAccessContext";
import { canSeeCareHref } from "@/dashboard/care/domain";
import { useDashboardDialogFocus } from "@/dashboard/hooks/useDashboardDialogFocus";
import { readPreference, writePreference } from "@/dashboard/lib/preferenceStorage";
import { navSections } from "@/dashboard/config/navigation";
import { useLanguage } from "@/dashboard/i18n";
import { activeDashboardNavigationItem, preloadDashboardRoute } from "@/dashboard/config/routes";
import { SITE_URL } from "@/lib/storeConfig";
import DashboardAccountMenu from "@/dashboard/components/layout/DashboardAccountMenu";
import { openDashboardSearch } from "@/dashboard/components/layout/DashboardCommandCenter";
import { loadDashboardOrderStats } from "@/dashboard/data/orders";
import { loadInventorySummary } from "@/dashboard/data/inventory";
import DashboardNewMenu, { NewMenuPlusIcon } from "@/dashboard/components/layout/DashboardNewMenu";
import {
  BarChart3,
  Boxes,
  Calculator,
  House,
  Search,
  ClipboardList,
  ClipboardPlus,
  ExternalLink,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  GalleryVerticalEnd,
  Images,
  Layers3,
  LayoutDashboard,
  LayoutGrid,
  LockKeyhole,
  Mail,
  Megaphone,
  MessageCircle,
  Menu,
  Package,
  PackagePlus,
  PanelLeftClose,
  PanelLeftOpen,
  PanelsTopLeft,
  Receipt,
  ReceiptText,
  SearchCheck,
  Settings2,
  Shapes,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Tag,
  Tags,
  TicketPercent,
  Truck,
  UserCog,
  Users,
  UsersRound,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";

const iconMap: Record<string, typeof LayoutDashboard> = {
  LayoutDashboard,
  ClipboardList,
  ShoppingBag,
  Package,
  PackagePlus,
  Layers3,
  Tags,
  Boxes,
  Users,
  PanelsTopLeft,
  Image: ImageIcon,
  GalleryVerticalEnd,
  Images,
  Badge: Star,
  Menu,
  BadgePercent: TicketPercent,
  Megaphone,
  TicketPercent,
  SearchCheck,
  ChartNoAxesCombined: BarChart3,
  Mail,
  Star,
  FolderOpen,
  UserCog,
  ScrollText: FileText,
  Settings2,
  LockKeyhole,
  Store,
  Receipt,
  Wrench,
  ClipboardPlus,
  Shapes,
  ShieldCheck,
};

/** Sidebar-only names from the approved mockup; page titles keep theirs. */
const SIDEBAR_LABELS: Record<string, string> = {
  "/dashboard/products": "All products",
  "/dashboard/categories": "Categories & brands",
  "/dashboard/sales": "Sales & analytics",
  "/dashboard/purchase-orders": "Purchase orders & receiving",
  "/dashboard/homepage": "Homepage & banners",
  "/dashboard/promotions": "Offers & coupons",
  "/dashboard/settings": "Settings & users",
};

/** The mockup's icons, where they differ from the route registry's. */
const SIDEBAR_ICONS: Record<string, typeof LayoutDashboard> = {
  "/dashboard": House,
  "/dashboard/pos": Calculator,
  "/dashboard/messages": MessageCircle,
  "/dashboard/inventory": Layers3,
  "/dashboard/categories": Tag,
  "/dashboard/collections": LayoutGrid,
  "/dashboard/invoices": ReceiptText,
  "/dashboard/purchase-orders": Truck,
  "/dashboard/suppliers": UsersRound,
  "/dashboard/homepage": Store,
  "/dashboard/promotions": Sparkles,
};

// Keep one canonical destination in the sidebar even if the route registry
// accidentally exposes the same href in more than one navigation group.
const uniqueNavigationSections = (() => {
  const seen = new Set<string>();
  return navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        if (seen.has(item.href)) return false;
        seen.add(item.href);
        return true;
      }),
    }))
    .filter((section) => section.items.length > 0);
})();

// The first group is the daily work, so phones and desktops share one order.
const mobileSections = uniqueNavigationSections;

export default function Sidebar({
  mobileOpen,
  setMobileOpen,
  collapsed: desktopCollapsed,
  onToggleCollapsed,
}: {
  mobileOpen: boolean;
  setMobileOpen: (v: boolean) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const { t, lang } = useLanguage();
  const [location, navigate] = useLocation();
  const identity = useDashboardIdentity();
  const careAccess = useCareAccess();
  const { user } = useCustomerAuth();
  const unread = useQuery({
    queryKey: ["support-unread", user?.id],
    queryFn: loadSupportUnreadCount,
    enabled: Boolean(user?.id),
    staleTime: 5000,
    refetchInterval: 10000,
    retry: false,
    gcTime: 0,
  });
  const sidebarRef = useRef<HTMLElement>(null);
  useDashboardDialogFocus(mobileOpen, sidebarRef, () => setMobileOpen(false));
  const [smallSidebar, setSmallSidebar] = useState(false);
  const collapsed = desktopCollapsed && !smallSidebar;
  const orderStats = useQuery({
    queryKey: ["dashboard-order-stats"],
    queryFn: loadDashboardOrderStats,
    staleTime: 30000,
    refetchInterval: 60000,
    retry: false,
  });
  const stock = useQuery({
    queryKey: ["dashboard-inventory-summary", 10],
    queryFn: () => loadInventorySummary(10),
    staleTime: 300000,
    retry: false,
  });
  const badgeFor = (
    href: string,
  ): { value: number; tone: "accent" | "soft"; label: string } | null => {
    if (href === "/dashboard/orders" && orderStats.data?.new)
      return { value: orderStats.data.new, tone: "accent", label: t("New orders to confirm") };
    if (href === "/dashboard/messages" && !unread.isError && (unread.data ?? 0) > 0)
      return { value: unread.data ?? 0, tone: "accent", label: t("Unread messages") };
    if (
      href === "/dashboard/inventory" &&
      stock.data &&
      stock.data.lowCount + stock.data.outCount > 0
    )
      return {
        value: stock.data.lowCount + stock.data.outCount,
        tone: "soft",
        label: t("Low or out of stock"),
      };
    return null;
  };
  // Groups show their first few items; "+N" opens the rest and stays open.
  const [expandedSections, setExpandedSections] = useState<string[]>([]);
  useEffect(() => {
    try {
      const saved = JSON.parse(readPreference("dashboard:expanded-sections") ?? "[]");
      if (Array.isArray(saved)) setExpandedSections(saved.filter((v) => typeof v === "string"));
    } catch {
      /* ignore malformed preference */
    }
  }, []);
  const toggleSection = (label: string) =>
    setExpandedSections((current) => {
      const next = current.includes(label)
        ? current.filter((v) => v !== label)
        : [...current, label];
      writePreference("dashboard:expanded-sections", JSON.stringify(next));
      return next;
    });
  useEffect(() => {
    // Below 1024px (phones, tablets, phones in desktop-site mode) navigation is a
    // drawer opened from the bottom bar, so content keeps the full width.
    const media = window.matchMedia("(max-width: 1023px)");
    const update = () => {
      setSmallSidebar(media.matches);
      if (!media.matches) setMobileOpen(false);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [setMobileOpen]);
  const activeHref = activeDashboardNavigationItem(location)?.href;
  const isActive = (href: string) => href === activeHref;

  useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen, setMobileOpen]);

  // Sections near the end of the list (Care, content, settings) opened with
  // their own entry scrolled out of sight. Only the list itself moves.
  useEffect(() => {
    const list = sidebarRef.current?.querySelector<HTMLElement>(".dashboard-sidebar-scroll");
    const active = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !active) return;
    const view = list.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    if (item.top >= view.top && item.bottom <= view.bottom) return;
    list.scrollTop += item.top - view.top - (view.height - item.height) / 2;
  }, [location, mobileOpen, smallSidebar, careAccess.capabilities, identity.role]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileOpen]);

  const visibleSections = (smallSidebar ? mobileSections : uniqueNavigationSections)
    .map((section) => ({
      ...section,
      items: section.items
        .filter((item) => canSeeCareHref(item.href, careAccess.capabilities))
        .filter((item) => !unavailableDashboardRoutes.has(item.href))
        .filter((item) => item.href !== "/dashboard/users" || identity.role === "admin"),
    }))
    .filter((section) => section.items.length > 0);
  const mainSections = visibleSections.filter((section) => section.label !== "Administration");
  const footerSections = visibleSections.filter((section) => section.label === "Administration");

  const renderItem = (item: (typeof visibleSections)[number]["items"][number]) => {
    const Icon = SIDEBAR_ICONS[item.href] ?? iconMap[item.icon] ?? LayoutDashboard;
    // Only administrators have the users page the combined name mentions.
    const label =
      item.href === "/dashboard/settings" && identity.role !== "admin"
        ? item.label
        : (SIDEBAR_LABELS[item.href] ?? item.label);
    const active = isActive(item.href);
    const badge = badgeFor(item.href);
    return (
      <button
        key={item.href}
        type="button"
        aria-label={badge ? `${t(label)}, ${badge.value} ${badge.label}` : t(label)}
        title={t(label)}
        aria-current={active ? "page" : undefined}
        onMouseEnter={() => void preloadDashboardRoute(item.href)}
        onFocus={() => void preloadDashboardRoute(item.href)}
        onTouchStart={() => void preloadDashboardRoute(item.href)}
        onClick={() => {
          void preloadDashboardRoute(item.href);
          navigate(item.href);
          setMobileOpen(false);
        }}
        className="dashboard-sidebar-action group flex w-full items-center text-start"
      >
        <Icon
          className="dashboard-sidebar-item-icon shrink-0"
          strokeWidth={1.8}
          aria-hidden="true"
        />
        <span className="dashboard-sidebar-label min-w-0 flex-1 truncate">{t(label)}</span>
        {badge ? (
          <span
            aria-hidden="true"
            className="dashboard-sidebar-badge dashboard-sidebar-label"
            data-tone={badge.tone}
          >
            {badge.value > 99 ? "99+" : badge.value}
          </span>
        ) : null}
        {["/dashboard/marketing", "/dashboard/coupons", "/dashboard/reviews"].includes(
          item.href,
        ) ? (
          <span className="dashboard-sidebar-status dashboard-sidebar-label">
            {t("Not connected")}
          </span>
        ) : null}
      </button>
    );
  };

  const renderSection = (section: (typeof visibleSections)[number]) => {
    const limit = section.visible ?? section.items.length;
    const expanded = collapsed || expandedSections.includes(section.label);
    const hidden = section.items.slice(limit);
    const shown = expanded
      ? section.items
      : section.items.filter((item, index) => index < limit || item.href === activeHref);
    const moreCount = hidden.filter((item) => item.href !== activeHref).length;
    const listId = `dashboard-nav-${section.label.replace(/[^a-z]/gi, "").toLowerCase()}`;
    return (
      <section
        key={section.label}
        className="dashboard-sidebar-group"
        data-untitled={section.untitled ? "true" : undefined}
        data-active-section={section.items.some((item) => isActive(item.href)) ? "true" : undefined}
        aria-label={t(section.label)}
      >
        {!section.untitled || hidden.length > 0 ? (
          <div className="dashboard-sidebar-section dashboard-sidebar-group-heading">
            {!section.untitled ? (
              <span className="dashboard-sidebar-label">{t(section.label)}</span>
            ) : null}
            {hidden.length > 0 && !collapsed && (expanded || moreCount > 0) ? (
              <button
                type="button"
                className="dashboard-sidebar-more"
                aria-expanded={expanded}
                aria-controls={listId}
                aria-label={
                  expanded
                    ? `${t("Show less")}: ${t(section.label)}`
                    : `${t("Show")} ${moreCount} ${t("more")}: ${t(section.label)}`
                }
                onClick={() => toggleSection(section.label)}
              >
                {expanded ? t("Less") : `+${moreCount}`}
              </button>
            ) : null}
          </div>
        ) : null}
        <div id={listId} className="dashboard-sidebar-items">
          {shown.map(renderItem)}
        </div>
      </section>
    );
  };

  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label={t("Close menu")}
          onClick={() => setMobileOpen(false)}
          className="dashboard-navigation-backdrop fixed inset-0 z-40 touch-none bg-slate-950/55 backdrop-blur-[2px] lg:hidden"
        />
      )}
      <aside
        ref={sidebarRef}
        id="dashboard-sidebar-navigation"
        inert={smallSidebar && !mobileOpen ? true : undefined}
        role={mobileOpen ? "dialog" : undefined}
        aria-modal={mobileOpen ? true : undefined}
        aria-label={t("Navigation")}
        tabIndex={-1}
        className={`dashboard-sidebar sidebar-polished fixed inset-y-0 start-0 z-50 flex w-[min(90vw,336px)] flex-col overscroll-contain pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] transition-transform duration-200 ${mobileOpen ? "max-lg:translate-x-0" : lang === "ar" ? "max-lg:translate-x-full" : "max-lg:-translate-x-full"}`}
      >
        <div className="dashboard-sidebar-brand flex items-center gap-1">
          <DashboardAccountMenu
            placement="sidebar"
            closeWhen={smallSidebar && !mobileOpen}
            onNavigate={() => setMobileOpen(false)}
          />
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={t(collapsed ? "Expand navigation" : "Collapse navigation")}
            title={t(collapsed ? "Expand navigation" : "Collapse navigation")}
            aria-expanded={!collapsed}
            className="dashboard-sidebar-collapse grid size-8 shrink-0 place-items-center rounded-lg"
          >
            {collapsed ? (
              <PanelLeftOpen className="size-[18px]" />
            ) : (
              <PanelLeftClose className="size-[18px]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label={t("Close navigation")}
            className="dashboard-sidebar-close grid size-10 shrink-0 place-items-center rounded-lg lg:hidden"
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="dashboard-sidebar-create">
          <DashboardNewMenu
            placement="sidebar"
            closeWhen={smallSidebar && !mobileOpen}
            onNavigate={() => setMobileOpen(false)}
            trigger={({ open, toggle, menuId }) => (
              <button
                type="button"
                onClick={toggle}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                aria-label={t("Create something new")}
                title={t("Create something new")}
                className="dashboard-sidebar-new-product flex w-full items-center"
              >
                <NewMenuPlusIcon />
                <span className="dashboard-sidebar-label">{t("New")}</span>
                <span className="dashboard-sidebar-new-hint dashboard-sidebar-label">
                  {t("Product, sale, purchase")}
                </span>
              </button>
            )}
          />
        </div>
        <button
          type="button"
          className="dashboard-sidebar-search flex items-center"
          onClick={() => {
            setMobileOpen(false);
            // Open once the drawer has closed, so focus returns to the page.
            requestAnimationFrame(() => openDashboardSearch());
          }}
          aria-label={t("Search workspace")}
          title={t("Search workspace")}
          aria-haspopup="dialog"
        >
          <Search className="size-4 shrink-0" aria-hidden="true" />
          <span className="dashboard-sidebar-label flex-1 truncate text-start">
            {t("Search everything")}
          </span>
          <kbd className="dashboard-sidebar-label" dir="ltr">
            Ctrl K
          </kbd>
        </button>
        <nav
          aria-label={t("Workspace navigation")}
          className="dashboard-sidebar-scroll flex-1 overflow-y-auto overscroll-contain scrollbar-none"
        >
          {mainSections.map(renderSection)}
        </nav>
        <div className="dashboard-sidebar-footer p-3">
          {footerSections.map(renderSection)}
          <button
            type="button"
            onClick={() => window.open(SITE_URL, "_blank", "noopener,noreferrer")}
            aria-label={t("Open store")}
            title={t("Open store")}
            className="dashboard-sidebar-action dashboard-sidebar-store flex w-full items-center text-start"
          >
            <ExternalLink
              className="dashboard-sidebar-item-icon shrink-0"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <span className="dashboard-sidebar-label flex-1 truncate">{t("Open store")}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
