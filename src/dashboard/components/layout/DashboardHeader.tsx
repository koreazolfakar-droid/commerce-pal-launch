import DashboardCommandCenter from "@/dashboard/components/layout/DashboardCommandCenter";
import DashboardAccountMenu from "@/dashboard/components/layout/DashboardAccountMenu";
import {
  activeDashboardNavigationItem,
  normalizeDashboardPath,
  preloadDashboardRoute,
} from "@/dashboard/config/routes";
import { useLanguage } from "@/dashboard/i18n";
import { MessageCircle } from "lucide-react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { loadSupportUnreadCount } from "@/lib/supportChat";

/**
 * Phones and tablets only. Wide screens have no top bar: search and the
 * account menu (theme, language, activity logs, security, settings, sign out)
 * live at the top of the sidebar. The command center is mounted here once for
 * every screen size, and the sidebar's search field opens it.
 */
export default function Header() {
  const { t } = useLanguage();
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
  const unreadCount = unread.isError ? 0 : (unread.data ?? 0);
  const [location, navigate] = useLocation();
  const activeRoute = activeDashboardNavigationItem(location);
  const onMessages = normalizeDashboardPath(location).startsWith("/dashboard/messages");
  return (
    <header className="dashboard-header dashboard-phone-top sticky top-0 z-30 flex h-14 items-center gap-2.5 px-3.5 lg:hidden">
      <DashboardAccountMenu placement="phone" />
      <span className="dashboard-phone-title min-w-0 flex-1 truncate">
        {t(activeRoute?.label ?? "Dashboard")}
      </span>
      <div className="dashboard-header-actions flex shrink-0 items-center gap-1">
        <div className="dashboard-header-search">
          <DashboardCommandCenter variant="icon" />
        </div>
        <button
          type="button"
          onTouchStart={() => void preloadDashboardRoute("/dashboard/messages")}
          onClick={() => {
            void preloadDashboardRoute("/dashboard/messages");
            navigate("/dashboard/messages");
          }}
          className="dashboard-icon-button dashboard-header-messages relative grid size-9 place-items-center rounded-[10px]"
          aria-label={
            unreadCount > 0
              ? `${t("Messages")}, ${unreadCount} ${t("Unread messages")}`
              : t("Messages")
          }
          aria-current={onMessages ? "page" : undefined}
          title={t("Messages")}
        >
          <MessageCircle className="size-5" aria-hidden="true" />
          {unreadCount > 0 && <span aria-hidden="true" className="dashboard-header-dot" />}
        </button>
      </div>
    </header>
  );
}
