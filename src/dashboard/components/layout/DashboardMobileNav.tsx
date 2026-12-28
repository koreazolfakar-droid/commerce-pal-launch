import { useQuery } from "@tanstack/react-query";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { loadSupportUnreadCount } from "@/lib/supportChat";
import { preloadDashboardRoute } from "@/dashboard/config/routes";
import { useLanguage } from "@/dashboard/i18n";
import { LayoutDashboard, Menu, Package, MessageCircle, ShoppingBag, Store } from "lucide-react";
import { useLocation } from "wouter";

export default function MobileBottomNav({ onMore, open }: { onMore: () => void; open: boolean }) {
  const { t } = useLanguage();
  const [location, navigate] = useLocation();
  const { user } = useCustomerAuth();
  const unread = useQuery({queryKey: ["support-unread", user?.id], queryFn: loadSupportUnreadCount, enabled: Boolean(user?.id), staleTime: 5000, refetchInterval: 10000, retry: false, gcTime: 0});
  const items = [
    // The section is "Dashboard"; its full name does not fit a sixth of a 320px screen.
    { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, short: "Home" },
    { label: "POS", href: "/dashboard/pos", icon: Store },
    { label: "Orders", href: "/dashboard/orders", icon: ShoppingBag },
    { label: "Products", href: "/dashboard/products", icon: Package },
    { label: "Messages", href: "/dashboard/messages", icon: MessageCircle },
  ];

  return (
    <nav
      className="dashboard-mobile-nav fixed inset-x-0 bottom-0 z-40 border-t border-border/90 bg-card/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_28px_rgba(15,23,42,.08)] backdrop-blur-lg lg:hidden"
      aria-label={t("Main navigation")}
    >
      <div className="dashboard-mobile-nav-grid grid min-h-[68px] grid-cols-6">
        {items.map(({ label, href, icon: Icon, short }) => {
          const active =
            href === "/dashboard"
              ? location === href || location === "/dashboard/"
              : href === "/dashboard/products"
                ? location === href || location.startsWith(href + "/")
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
                {href === "/dashboard/messages" && !unread.isError && (unread.data ?? 0) > 0 && <span aria-label={String(unread.data) + " " + t("Unread messages")} className="absolute -end-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">{(unread.data ?? 0) > 99 ? "99+" : unread.data}</span>}
              </span>
              <span className="max-w-full truncate">{t(short ?? label)}</span>
            </button>
          );
        })}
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
