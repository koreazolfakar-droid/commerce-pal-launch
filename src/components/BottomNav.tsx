import { skipToken, useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import type { MouseEvent } from "react";
import { House, LayoutGrid, Package, ShoppingBag, UserRound, type LucideIcon } from "lucide-react";

import "./bottom-nav.css";

import { useCustomerAccount } from "@/components/customer-account/CustomerAccountProvider";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { useSupportUnread } from "@/components/support/useSupportUnread";
import { accountInitials } from "@/lib/accountIdentity";
import { localizeNavigationItem, type CmsNavigationItem } from "@/lib/cms";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import type { CustomerOrderSummary } from "@/lib/customerAccount";
import { isPastOrder } from "@/lib/customerOrderStatus";
import { useLanguage } from "@/lib/i18n";
import { useCartStore } from "@/stores/cartStore";

export const MOBILE_NAV_HEIGHT = "calc(4rem + env(safe-area-inset-bottom, 0px))";

type DestinationId = "home" | "shop" | "cart" | "orders" | "account";
type DestinationPath = "/" | "/shop" | "/cart" | "/my-orders" | "/account";

type Destination = {
  id: DestinationId;
  to: DestinationPath;
  icon: LucideIcon;
  /** Extra paths that belong to this tab, so the shopper always knows where they are. */
  matches: (pathname: string) => boolean;
};

const startsWithRoute = (pathname: string, route: string) =>
  pathname === route || pathname.startsWith(`${route}/`);

/** Fixed order: browse → buy → follow up → you. The cart sits under the thumb. */
const DESTINATIONS: readonly Destination[] = [
  {
    id: "home",
    to: "/",
    icon: House,
    matches: (pathname) => pathname === "/" || pathname.startsWith("/product/"),
  },
  {
    id: "shop",
    to: "/shop",
    icon: LayoutGrid,
    matches: (pathname) =>
      ["/shop", "/categories", "/collections", "/brands", "/used-phones", "/search"].some((route) =>
        startsWithRoute(pathname, route),
      ) ||
      pathname.startsWith("/category/") ||
      pathname.startsWith("/brand/"),
  },
  {
    id: "cart",
    to: "/cart",
    icon: ShoppingBag,
    matches: (pathname) => startsWithRoute(pathname, "/cart"),
  },
  {
    id: "orders",
    to: "/my-orders",
    icon: Package,
    matches: (pathname) => startsWithRoute(pathname, "/my-orders"),
  },
  {
    id: "account",
    to: "/account",
    icon: UserRound,
    matches: (pathname) => startsWithRoute(pathname, "/account"),
  },
] as const;

/** CMS hrefs (current and legacy) mapped onto the fixed destinations. */
const CMS_HREF_TO_DESTINATION: Record<string, DestinationId> = {
  "/": "home",
  "/shop": "shop",
  "/categories": "shop",
  "/cart": "cart",
  "/my-orders": "orders",
  "/account": "account",
};

const COPY = {
  en: {
    nav: "Main navigation",
    home: "Home",
    shop: "Shop",
    cart: "Cart",
    orders: "Orders",
    account: "Account",
    cartItems: (count: number) => (count === 1 ? "1 item" : `${count} items`),
    orderInProgress: "order in progress",
    newMessage: (count: number) => (count === 1 ? "1 new message" : `${count} new messages`),
  },
  ar: {
    nav: "التنقل الرئيسي",
    home: "الرئيسية",
    shop: "المتجر",
    cart: "السلة",
    orders: "طلباتي",
    account: "حسابي",
    cartItems: (count: number) =>
      count === 1 ? "منتج واحد" : count === 2 ? "منتجان" : `${count} منتجات`,
    orderInProgress: "طلب قيد التنفيذ",
    newMessage: (count: number) =>
      count === 1 ? "رسالة جديدة" : count === 2 ? "رسالتان جديدتان" : `${count} رسائل جديدة`,
  },
} as const;

function metadataText(metadata: Record<string, unknown>, key: string) {
  const value = metadata[key];
  return typeof value === "string" ? value.trim() : "";
}

/** Mobile primary navigation for the Space Call storefront. */
export function BottomNav() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const copy = COPY[ar ? "ar" : "en"];
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { data: cms } = useQuery(cmsQueryOptions());
  const { user } = useCustomerAuth();
  const { profile } = useCustomerAccount();
  const unreadMessages = useSupportUnread();
  const cartCount = useCartStore((state) =>
    state.items.reduce((total, item) => total + item.quantity, 0),
  );

  // Read-only view of order history already loaded by /my-orders or the account.
  // `skipToken` means the nav never fetches on its own, so it adds no request to any page.
  const { data: cachedOrders } = useQuery<CustomerOrderSummary[]>({
    queryKey: ["my-orders"],
    queryFn: skipToken,
  });
  const hasOrderInProgress = Boolean(
    user && cachedOrders?.some((order) => !isPastOrder(order.status)),
  );

  // The CMS can rename tabs or switch the bar off; destinations and order stay fixed
  // so stale CMS rows can never drop Cart or Orders from the shopper's reach.
  const cmsBottomItems =
    cms?.navigation.filter((item) => item.area === "bottom" && item.href) ?? [];
  const cmsLabels = new Map<DestinationId, string>();
  for (const item of cmsBottomItems) {
    if (!item.is_visible) continue;
    const destination = CMS_HREF_TO_DESTINATION[item.href ?? ""];
    const localized = localizeNavigationItem(item, language) as CmsNavigationItem | null;
    // Legacy rows ("/categories" labelled Categories) keep the new tab names.
    if (destination && localized?.label && item.href !== "/categories") {
      cmsLabels.set(destination, localized.label);
    }
  }
  if (cmsBottomItems.length > 0 && cmsBottomItems.every((item) => !item.is_visible)) return null;

  const metadata = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const avatarUrl = metadataText(metadata, "avatar_url") || metadataText(metadata, "picture");
  const initials = user
    ? accountInitials(
        profile?.fullName?.trim() ||
          metadataText(metadata, "full_name") ||
          metadataText(metadata, "name") ||
          user.email ||
          "",
      )
    : "";

  const handleClick = (to: DestinationPath, event: MouseEvent<HTMLAnchorElement>) => {
    if (to === "/" && pathname === "/") {
      event.preventDefault();
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    }
  };

  return (
    <nav data-testid="bottom-nav" aria-label={copy.nav} className="bottom-nav lg:hidden">
      <div className="bottom-nav__bar">
        {DESTINATIONS.map((destination) => {
          const active = destination.matches(pathname);
          const label = cmsLabels.get(destination.id) ?? copy[destination.id];
          const Icon = destination.icon;
          const accessibleLabel =
            destination.id === "cart" && cartCount > 0
              ? `${label}, ${copy.cartItems(cartCount)}`
              : destination.id === "orders" && hasOrderInProgress
                ? `${label}, ${copy.orderInProgress}`
                : destination.id === "account" && unreadMessages > 0
                  ? `${label}, ${copy.newMessage(unreadMessages)}`
                  : label;
          const showAvatar = destination.id === "account" && user && (avatarUrl || initials);

          return (
            <Link
              key={destination.id}
              to={destination.to}
              preload="intent"
              data-nav-id={destination.id}
              data-active={active ? "true" : "false"}
              aria-current={active ? "page" : undefined}
              aria-label={accessibleLabel}
              resetScroll={destination.to === "/"}
              onClick={(event) => handleClick(destination.to, event)}
              className="bottom-nav__item"
            >
              <span className="bottom-nav__icon" aria-hidden="true">
                {showAvatar ? (
                  <span className="bottom-nav__avatar">
                    {avatarUrl ? (
                      <img src={avatarUrl} alt="" referrerPolicy="no-referrer" />
                    ) : (
                      initials
                    )}
                  </span>
                ) : (
                  <Icon
                    className="bottom-nav__glyph"
                    strokeWidth={active ? 2 : 1.75}
                    fill={active ? "currentColor" : "none"}
                    fillOpacity={active ? 0.14 : 0}
                  />
                )}
                {destination.id === "cart" && cartCount > 0 ? (
                  <span className="bottom-nav__count" data-testid="bottom-nav-cart-badge">
                    {cartCount > 99 ? "99+" : cartCount}
                  </span>
                ) : null}
                {destination.id === "orders" && hasOrderInProgress ? (
                  <span className="bottom-nav__dot" data-testid="bottom-nav-order-dot" />
                ) : null}
                {destination.id === "account" && unreadMessages > 0 ? (
                  <span
                    className="bottom-nav__dot bottom-nav__dot--alert"
                    data-testid="bottom-nav-account-dot"
                  />
                ) : null}
              </span>
              <span className="bottom-nav__label">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
