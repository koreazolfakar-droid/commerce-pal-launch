import { preloadDashboardRoute } from "@/dashboard/config/routes";
import { useLanguage } from "@/dashboard/i18n";
import { Ellipsis, House, Package, ShoppingBag } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { loadDashboardOrderStats } from "@/dashboard/data/orders";
import DashboardNewMenu, { NewMenuPlusIcon } from "@/dashboard/components/layout/DashboardNewMenu";
import { useLocation } from "wouter";

export default function MobileBottomNav({ onMore, open }: { onMore: () => void; open: boolean }) {
  const { t } = useLanguage();
  const [location, navigate] = useLocation();
  // Five places, as in the approved mockup: Home, Orders, New, Products, More.
  // Messages sits in the top bar; the point of sale is "New sale" in the New
  // sheet and stays in the More drawer.
  const orderStats = useQuery({
    queryKey: ["dashboard-order-stats"],
    queryFn: loadDashboardOrderStats,
    staleTime: 30000,
    refetchInterval: 60000,
    retry: false,
  });
  const newOrders = orderStats.data?.new ?? 0;
  const items = [
    // The section is "Dashboard"; its full name does not fit a sixth of a 320px screen.
    { label: "Dashboard", href: "/dashboard", icon: House, short: "Home" },
    { label: "Orders", href: "/dashboard/orders", icon: ShoppingBag },
    { label: "Products", href: "/dashboard/products", icon: Package },
  ];
  const isOpen = (href: string) =>
    href === "/dashboard"
      ? location === href || location === "/dashboard/"
      : href === "/dashboard/products"
        ? location === href ||
          (location.startsWith(href + "/") && !location.startsWith("/dashboard/products/new"))
        : location === href || location.startsWith(href + "/");
  // Every other page is opened from More, so More stands for it.
  const underMore =
    !items.some((item) => isOpen(item.href)) && !location.startsWith("/dashboard/products/new");
  const moreActive = open || underMore;
  const renderItem = ({
    label,
    href,
    icon: Icon,
    short,
  }: (typeof items)[number] & { short?: string }) => {
    const active = isOpen(href);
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
        aria-label={
          href === "/dashboard/orders" && newOrders > 0
            ? `${t(short ?? label)}, ${newOrders} ${t("New orders to confirm")}`
            : undefined
        }
      >
        <span
          className={`dashboard-mobile-nav-icon relative grid size-9 place-items-center rounded-xl ${active ? "bg-accent" : ""}`}
        >
          <Icon className="size-[22px]" strokeWidth={active ? 2 : 1.7} />
          {href === "/dashboard/orders" && newOrders > 0 ? (
            <span className="dashboard-mobile-nav-badge">{newOrders > 99 ? "99+" : newOrders}</span>
          ) : null}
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
      <div className="dashboard-mobile-nav-grid grid min-h-[64px] grid-cols-5">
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
              aria-label={t("Create something new")}
              title={t("New")}
              className="dashboard-mobile-nav-item dashboard-mobile-nav-create flex h-full w-full min-w-0 flex-col items-center justify-center px-1"
            >
              <span className="dashboard-mobile-nav-create-icon grid place-items-center">
                <NewMenuPlusIcon />
              </span>
            </button>
          )}
        />
        {items.slice(2).map(renderItem)}
        <button
          type="button"
          onClick={onMore}
          aria-controls="dashboard-sidebar-navigation"
          aria-expanded={open}
          aria-current={underMore ? "true" : undefined}
          className={`dashboard-mobile-nav-item flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium ${moreActive ? "is-active text-primary" : "text-muted-foreground"}`}
        >
          <span className="dashboard-mobile-nav-icon grid size-9 place-items-center rounded-xl">
            <Ellipsis className="size-[22px]" strokeWidth={moreActive ? 2 : 1.7} />
          </span>
          <span>{t("More")}</span>
        </button>
      </div>
    </nav>
  );
}
