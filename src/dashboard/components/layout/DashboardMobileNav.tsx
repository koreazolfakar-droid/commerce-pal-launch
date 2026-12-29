import { preloadDashboardRoute } from "@/dashboard/config/routes";
import { useLanguage } from "@/dashboard/i18n";
import { LayoutDashboard, Menu, Package, ShoppingBag, Store } from "lucide-react";
import DashboardNewMenu, { NewMenuPlusIcon } from "@/dashboard/components/layout/DashboardNewMenu";
import { useLocation } from "wouter";

export default function MobileBottomNav({ onMore, open }: { onMore: () => void; open: boolean }) {
  const { t } = useLanguage();
  const [location, navigate] = useLocation();
  // Messages moved to the top bar (with its unread count); its place here is
  // the centre "New" button, which opens product, sale, purchase and repair.
  const items = [
    // The section is "Dashboard"; its full name does not fit a sixth of a 320px screen.
    { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, short: "Home" },
    { label: "Orders", href: "/dashboard/orders", icon: ShoppingBag },
    { label: "POS", href: "/dashboard/pos", icon: Store },
    { label: "Products", href: "/dashboard/products", icon: Package },
  ];
  const renderItem = ({ label, href, icon: Icon, short }: (typeof items)[number] & { short?: string }) => {
    const active =
      href === "/dashboard"
        ? location === href || location === "/dashboard/"
        : href === "/dashboard/products"
          ? location === href || (location.startsWith(href + "/") && !location.startsWith("/dashboard/products/new"))
          : location.startsWith(href);
    return (
      <button
        key={href}
        type="button"
        onTouchStart={() => void preloadDashboardRoute(href)}
        onClick={() => {
          void preloadDashboardRoute(href);
          navigate(href);
        }}
        className={`dashboard-mobile-nav-item flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium ${active ? "is-active text-primary" : "text-muted-foreground"}`}
        aria-current={active ? "page" : undefined}
      >
        <span
          className={`dashboard-mobile-nav-icon relative grid size-9 place-items-center rounded-xl ${active ? "bg-accent" : ""}`}
        >
          <Icon className="size-[18px]" strokeWidth={active ? 2.2 : 1.8} />
        </span>
        <span className="max-w-full truncate">{t(short ?? label)}</span>
      </button>
    );
  };

  return (
    <nav
      className="dashboard-mobile-nav fixed inset-x-0 bottom-0 z-40 border-t border-border/90 bg-card/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_28px_rgba(15,23,42,.08)] backdrop-blur-lg lg:hidden"
      aria-label={t("Main navigation")}
    >
      <div className="dashboard-mobile-nav-grid grid min-h-[68px] grid-cols-6">
        {items.slice(0, 2).map(renderItem)}
        <DashboardNewMenu
          placement="sheet"
          trigger={({ open: menuOpen, toggle, menuId }) => (
            <button
              type="button"
              onClick={toggle}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? menuId : undefined}
              className="dashboard-mobile-nav-item dashboard-mobile-nav-create flex h-full w-full min-w-0 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium text-muted-foreground"
            >
              <span className="dashboard-mobile-nav-create-icon grid size-10 place-items-center rounded-xl">
                <NewMenuPlusIcon />
              </span>
              <span className="max-w-full truncate">{t("New")}</span>
            </button>
          )}
        />
        {items.slice(2).map(renderItem)}
        <button
          type="button"
          onClick={onMore}
          aria-controls="dashboard-sidebar-navigation"
          aria-expanded={open}
          className={`dashboard-mobile-nav-item flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium ${open ? "is-active text-primary" : "text-muted-foreground"}`}
        >
          <span className="dashboard-mobile-nav-icon grid size-9 place-items-center rounded-xl">
            <Menu className="size-[18px]" />
          </span>
          <span>{t("More")}</span>
        </button>
      </div>
    </nav>
  );
}
