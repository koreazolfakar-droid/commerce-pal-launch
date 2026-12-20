import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  FileText,
  Heart,
  Loader2,
  LogOut,
  MapPinned,
  MessageCircle,
  MessageSquareText,
  Monitor,
  Moon,
  PackageOpen,
  RotateCcw,
  ShieldCheck,
  Sun,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";

import { useCustomerAccount } from "@/components/customer-account/CustomerAccountProvider";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { WhatsAppGlyph } from "@/components/support/OrderHelpCard";
import { useSupportChat } from "@/components/support/SupportChatContext";
import { useSupportUnread } from "@/components/support/useSupportUnread";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useTheme } from "@/hooks/useTheme";
import { accountInitials } from "@/lib/accountIdentity";
import { cmsLocalizedSetting } from "@/lib/cms";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { addressDisplayLine, loadMyOrders, type CustomerOrderSummary } from "@/lib/customerAccount";
import {
  ORDER_STAGE_COUNT,
  customerStatusLabel,
  isPastOrder,
  orderStageIndex,
} from "@/lib/customerOrderStatus";
import { useLanguage } from "@/lib/i18n";
import { cdnImage } from "@/lib/image";
import { formatPrice, productCurrency, productPrice } from "@/lib/productPricing";
import { productsByHandlesQueryOptions } from "@/lib/queries";
import { STORE_VERSION } from "@/lib/storeConfig";
import type { Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useRecentlyViewedStore } from "@/stores/recentlyViewedStore";
import { useWishlistStore } from "@/stores/wishlistStore";
import { CareRepairsTile } from "@/components/care/CareRepairsTile";
import { whatsappUrl } from "@/lib/whatsapp";

/** Latin digits so dates match counts and order numbers on the same card. */
const DATE_LOCALE_AR = "ar-LB-u-nu-latn";

/** Same page size and cache key as /my-orders so both views share one request. */
const ORDER_PAGE_SIZE = 50;

const COPY = {
  en: {
    accountFallback: "My account",
    memberSince: (date: string) => `Member since ${date}`,
    activeOrder: "Current order",
    order: "Order",
    trackOrder: "Track order",
    moreActive: (count: number) => `${count} more in progress`,
    stepOf: (step: number, total: number) => `Step ${step} of ${total}`,
    orders: "Orders",
    ordersInProgress: (count: number) => `${count} in progress`,
    lastOrder: (date: string) => `Last on ${date}`,
    noOrders: "Nothing ordered yet",
    ordersUnavailable: "Couldn't load",
    wishlist: "Saved items",
    wishlistHint: "Tap the heart on any product",
    wishlistSaved: "Saved on this device",
    recentlyViewed: "Recently viewed",
    account: "Account",
    personalInformation: "Personal information",
    addPhoneHint: "Add a phone number so the driver can reach you",
    addresses: "Delivery addresses",
    noAddress: "No address yet — add one for faster checkout",
    preferences: "Preferences",
    language: "Language",
    appearance: "Appearance",
    themeLight: "Light",
    themeDark: "Dark",
    themeSystem: "Auto",
    askOrder: "Ask about it",
    helpTitle: "Need help?",
    helpHint: "Ask about an order, a product or a return. We reply right here.",
    newReplies: (count: number) => (count === 1 ? "1 new reply" : `${count} new replies`),
    more: "More",
    chat: "Chat with us",
    contact: "Contact us",
    helpCenter: "Help center",
    helpCenterHint: "Shipping, payment and common questions",
    returns: "Returns & warranty",
    whatsapp: "WhatsApp",
    whatsappMessage: "Hi Space Call, I have a question about my account.",
    version: "App version",
    versionOn: (date: string) => `Version ${date}`,
    signOut: "Sign out",
    signingOut: "Signing out…",
    signOutError: "We couldn't sign you out. Try again.",
    privacy: "Privacy",
    terms: "Terms",
  },
  ar: {
    accountFallback: "حسابي",
    memberSince: (date: string) => `معنا منذ ${date}`,
    activeOrder: "طلبك الحالي",
    order: "طلب",
    trackOrder: "تتبّع الطلب",
    moreActive: (count: number) =>
      count === 1
        ? "وطلب آخر قيد التنفيذ"
        : count === 2
          ? "وطلبان آخران قيد التنفيذ"
          : count <= 10
            ? `و${count} طلبات أخرى قيد التنفيذ`
            : `و${count} طلباً آخر قيد التنفيذ`,
    stepOf: (step: number, total: number) => `المرحلة ${step} من ${total}`,
    orders: "الطلبات",
    ordersInProgress: (count: number) =>
      count === 1 ? "طلب قيد التنفيذ" : count === 2 ? "طلبان قيد التنفيذ" : `${count} قيد التنفيذ`,
    lastOrder: (date: string) => `آخر طلب ${date}`,
    noOrders: "ما في طلبات لسا",
    ordersUnavailable: "تعذّر التحميل",
    wishlist: "المحفوظات",
    wishlistHint: "اضغط القلب على أي منتج",
    wishlistSaved: "محفوظة على هذا الجهاز",
    recentlyViewed: "شاهدتها مؤخراً",
    account: "الحساب",
    personalInformation: "المعلومات الشخصية",
    addPhoneHint: "أضف رقم هاتفك ليتواصل معك المندوب",
    addresses: "عناوين التوصيل",
    noAddress: "ما في عنوان محفوظ — أضف واحد لطلب أسرع",
    preferences: "التفضيلات",
    language: "اللغة",
    appearance: "المظهر",
    themeLight: "فاتح",
    themeDark: "داكن",
    themeSystem: "تلقائي",
    askOrder: "اسأل عن الطلب",
    helpTitle: "تحتاج مساعدة؟",
    helpHint: "اسألنا عن طلب أو منتج أو إرجاع، ونرد عليك هنا مباشرة.",
    newReplies: (count: number) =>
      count === 1 ? "رد جديد" : count === 2 ? "ردّان جديدان" : `${count} ردود جديدة`,
    more: "المزيد",
    chat: "راسلنا",
    contact: "تواصل معنا",
    helpCenter: "مركز المساعدة",
    helpCenterHint: "الشحن والدفع والأسئلة الشائعة",
    returns: "الإرجاع والضمان",
    whatsapp: "واتساب",
    whatsappMessage: "مرحباً Space Call، عندي سؤال عن حسابي.",
    version: "إصدار التطبيق",
    versionOn: (date: string) => `الإصدار ${date}`,
    signOut: "تسجيل الخروج",
    signingOut: "جارٍ تسجيل الخروج…",
    signOutError: "تعذّر تسجيل الخروج. حاول مرة أخرى.",
    privacy: "الخصوصية",
    terms: "الشروط",
  },
} as const;

type AccountHomeProps = {
  /** "sheet" renders inside the account dialog; "page" renders the /account route. */
  variant?: "sheet" | "page";
  onClose: () => void;
  onEditProfile: () => void;
  onOpenAddresses: () => void;
};

function metadataText(metadata: Record<string, unknown>, key: string) {
  const value = metadata[key];
  return typeof value === "string" ? value.trim() : "";
}

function formatMonthYear(iso: string | undefined, ar: boolean) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(ar ? DATE_LOCALE_AR : "en-GB", {
    month: "long",
    year: "numeric",
  }).format(date);
}

/** Builds are stamped yyyymmddhhmmss; customers only need the date it shipped. */
function versionDate(version: string) {
  const match = /^(\d{4})(\d{2})(\d{2})\d{6}$/.exec(version);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : "";
}

function formatShortDate(iso: string, ar: boolean) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(ar ? DATE_LOCALE_AR : "en-GB", {
    day: "numeric",
    month: "short",
  }).format(date);
}

export function AccountHome({
  variant = "sheet",
  onClose,
  onEditProfile,
  onOpenAddresses,
}: AccountHomeProps) {
  const page = variant === "page";
  const Title = page ? "h1" : DialogTitle;
  const Description = page ? "div" : DialogDescription;
  const { language, direction, setLanguage } = useLanguage();
  const ar = language === "ar";
  const copy = COPY[ar ? "ar" : "en"];
  const NextIcon = direction === "rtl" ? ChevronLeft : ChevronRight;
  const ForwardIcon = direction === "rtl" ? ArrowLeft : ArrowRight;

  const { user, signOut } = useCustomerAuth();
  const { profile, addresses, selectedAddress } = useCustomerAccount();
  const { theme, mounted: themeMounted, setTheme } = useTheme();
  const chat = useSupportChat();
  const unreadReplies = useSupportUnread();
  const { data: cms } = useQuery(cmsQueryOptions());
  const supportHours = cms ? cmsLocalizedSetting(cms, "support_hours", language) : undefined;
  const wishlistCount = useWishlistStore((state) => state.handles.length);
  const recentHandles = useRecentlyViewedStore((state) => state.handles);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);

  const ordersQuery = useQuery({
    queryKey: ["my-orders"],
    queryFn: () => loadMyOrders(ORDER_PAGE_SIZE),
    enabled: Boolean(user),
    retry: 1,
    staleTime: 30_000,
  });
  const recentQuery = useQuery(productsByHandlesQueryOptions(recentHandles.slice(0, 8)));

  const metadata = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const avatarUrl = metadataText(metadata, "avatar_url") || metadataText(metadata, "picture");
  const displayName =
    profile?.fullName?.trim() ||
    metadataText(metadata, "full_name") ||
    metadataText(metadata, "name") ||
    user?.email ||
    user?.phone ||
    copy.accountFallback;
  const contactLine = profile?.email || user?.email || profile?.phone || user?.phone || "";
  const memberSince = formatMonthYear(user?.created_at, ar);
  const phone = profile?.phone || user?.phone || "";

  const orders: CustomerOrderSummary[] = ordersQuery.data ?? [];
  const activeOrders = orders.filter((order) => !isPastOrder(order.status));
  const currentOrder = activeOrders[0];
  const currentPreviews = (currentOrder?.previewItems ?? [])
    .filter((item) => item.imageUrl)
    .slice(0, 4);
  const latestOrder = orders[0];
  const orderCountLabel =
    orders.length >= ORDER_PAGE_SIZE ? `${ORDER_PAGE_SIZE}+` : String(orders.length);

  const defaultAddress = addresses.find((address) => address.isDefault) ?? selectedAddress;

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError(false);
    try {
      await signOut();
      onClose();
    } catch {
      setSignOutError(true);
    } finally {
      setSigningOut(false);
    }
  };

  const openChat = () => {
    onClose();
    chat?.setOpen(true);
  };

  const askAboutOrder = (order: CustomerOrderSummary) => {
    onClose();
    chat?.askOrder({
      orderId: order.orderId,
      number: order.publicOrderNumber || String(order.orderNumber),
      status: order.status,
    });
  };

  const builtOn = STORE_VERSION ? versionDate(STORE_VERSION) : "";

  const themeOptions: Array<{ value: Theme; label: string; icon: LucideIcon }> = [
    { value: "light", label: copy.themeLight, icon: Sun },
    { value: "dark", label: copy.themeDark, icon: Moon },
    { value: "system", label: copy.themeSystem, icon: Monitor },
  ];

  return (
    <div
      className={
        page
          ? "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)] lg:items-start lg:gap-10"
          : "max-h-[92dvh] overflow-y-auto px-4 pb-6 pt-3 sm:px-6 sm:pb-7 sm:pt-6"
      }
      data-testid="customer-account-home"
      data-variant={variant}
    >
      <div className="min-w-0">
        {/* Identity */}
        <header className={cn("flex items-center gap-3.5", page ? "" : "pe-10")}>
          <span
            className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full bg-foreground text-background"
            aria-hidden="true"
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="text-lg font-semibold tracking-wide">
                {accountInitials(displayName) || (
                  <UserRound className="h-6 w-6" strokeWidth={1.7} />
                )}
              </span>
            )}
          </span>
          <div className="min-w-0 flex-1">
            <Title
              className={cn(
                "truncate font-bold leading-tight tracking-[-0.01em]",
                page ? "text-2xl" : "text-[19px]",
              )}
            >
              <bdi>{displayName}</bdi>
            </Title>
            <Description className="mt-1 text-[13px] leading-snug text-muted-foreground">
              {contactLine ? (
                <bdi dir="ltr" className="block truncate">
                  {contactLine}
                </bdi>
              ) : null}
              {memberSince ? (
                <span className="block truncate text-[12px]">{copy.memberSince(memberSince)}</span>
              ) : null}
            </Description>
          </div>
        </header>

        {/* Current order, only when one is actually in progress */}
        {currentOrder ? (
          <div
            className="mt-5 overflow-hidden rounded-xl border border-border bg-card"
            data-testid="account-current-order"
          >
            <Link
              to="/my-orders/$orderId"
              params={{ orderId: currentOrder.orderId }}
              onClick={onClose}
              className="group block p-4 pb-3.5 transition-colors hover:bg-surface/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-[13px] text-muted-foreground">
                  {copy.activeOrder} ·{" "}
                  <span className="font-medium text-foreground" dir="ltr">
                    #{currentOrder.publicOrderNumber || currentOrder.orderNumber}
                  </span>
                </p>
                <p className="text-[12px] text-muted-foreground">
                  {formatShortDate(currentOrder.createdAt, ar)}
                </p>
              </div>
              <p className="mt-1.5 text-[17px] font-semibold">
                {customerStatusLabel(currentOrder.status, ar)}
              </p>
              <OrderStageBar
                stage={orderStageIndex(currentOrder.status)}
                label={copy.stepOf(orderStageIndex(currentOrder.status) + 1, ORDER_STAGE_COUNT)}
              />
              {currentPreviews.length || activeOrders.length > 1 ? (
                <div className="mt-3.5 flex min-h-9 min-w-0 items-center gap-1.5">
                  {currentPreviews.map((item) => (
                    <img
                      key={item.itemId}
                      src={cdnImage(item.imageUrl, 96)}
                      alt=""
                      width={36}
                      height={36}
                      loading="lazy"
                      className="h-9 w-9 shrink-0 rounded-md border border-border bg-background object-contain p-0.5"
                    />
                  ))}
                  {activeOrders.length > 1 ? (
                    <span className="ms-1 truncate text-[12px] text-muted-foreground">
                      {copy.moreActive(activeOrders.length - 1)}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </Link>
            <div className="flex border-t border-border text-[13px] font-semibold">
              {chat?.ready ? (
                <button
                  type="button"
                  onClick={() => askAboutOrder(currentOrder)}
                  className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 border-e border-border px-3 transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  data-testid="account-current-order-help"
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" strokeWidth={1.9} />
                  {copy.askOrder}
                </button>
              ) : null}
              <Link
                to="/my-orders/$orderId"
                params={{ orderId: currentOrder.orderId }}
                onClick={onClose}
                className="group inline-flex min-h-12 flex-1 items-center justify-center gap-1 px-3 text-primary transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                {copy.trackOrder}
                <ForwardIcon
                  className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </div>
        ) : null}

        {/* Shortcuts with real counts */}
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <ShortcutTile
            to="/my-orders"
            onClick={onClose}
            icon={PackageOpen}
            label={copy.orders}
            value={ordersQuery.isError ? "—" : ordersQuery.isPending ? null : orderCountLabel}
            hint={
              ordersQuery.isError
                ? copy.ordersUnavailable
                : ordersQuery.isPending
                  ? null
                  : activeOrders.length
                    ? copy.ordersInProgress(activeOrders.length)
                    : latestOrder
                      ? copy.lastOrder(formatShortDate(latestOrder.createdAt, ar))
                      : copy.noOrders
            }
            testId="account-orders-shortcut"
          />
          <ShortcutTile
            to="/wishlist"
            onClick={onClose}
            icon={Heart}
            label={copy.wishlist}
            value={String(wishlistCount)}
            hint={wishlistCount ? copy.wishlistSaved : copy.wishlistHint}
            testId="account-wishlist-shortcut"
          />
          <CareRepairsTile onClick={onClose} />
        </div>

        {/* Help sits with the orders it is usually about, not at the bottom of a list */}
        <section
          className="mt-4 rounded-xl border border-border bg-card p-4"
          aria-labelledby="account-help-heading"
          data-testid="account-help"
        >
          <h2 id="account-help-heading" className="text-[15px] font-semibold">
            {copy.helpTitle}
          </h2>
          <p className="mt-1 text-[13px] leading-snug text-muted-foreground">
            {supportHours || copy.helpHint}
          </p>
          <div className="mt-3.5 flex gap-2">
            {chat?.ready ? (
              <button
                type="button"
                onClick={openChat}
                className="relative inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                data-testid="account-support-chat"
                data-unread={unreadReplies || undefined}
              >
                <MessageCircle className="h-[18px] w-[18px]" aria-hidden="true" strokeWidth={1.9} />
                {copy.chat}
                {unreadReplies ? (
                  <span
                    className="rounded-full bg-primary-foreground px-2 py-0.5 text-[11px] font-bold leading-none text-primary"
                    data-testid="account-support-unread"
                  >
                    {copy.newReplies(unreadReplies)}
                  </span>
                ) : null}
              </button>
            ) : (
              <Link
                to="/contact"
                onClick={onClose}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <MessageCircle className="h-[18px] w-[18px]" aria-hidden="true" strokeWidth={1.9} />
                {copy.contact}
              </Link>
            )}
            <a
              href={whatsappUrl(copy.whatsappMessage)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={copy.whatsapp}
              title={copy.whatsapp}
              className="inline-flex min-h-11 w-12 shrink-0 items-center justify-center rounded-xl border border-border transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-testid="account-whatsapp"
            >
              <WhatsAppGlyph className="h-5 w-5 text-[#1fa855]" />
            </a>
          </div>
        </section>

        {/* Recently viewed products (local history, never invented) */}
        {recentQuery.data?.length ? (
          <section className="mt-6" aria-labelledby="account-recent-heading">
            <SectionHeading id="account-recent-heading">{copy.recentlyViewed}</SectionHeading>
            <div className="-mx-4 flex snap-x scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:-mx-6 sm:scroll-px-6 sm:px-6">
              {recentQuery.data.slice(0, 8).map((product) => {
                const image = product.node.images.edges[0]?.node;
                return (
                  <Link
                    key={product.node.id}
                    to="/product/$handle"
                    params={{ handle: product.node.handle }}
                    onClick={onClose}
                    className="w-[6.75rem] shrink-0 snap-start rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="block aspect-square overflow-hidden rounded-lg border border-border bg-card p-2">
                      {image ? (
                        <img
                          src={cdnImage(image.thumbnailUrl ?? image.url, 220)}
                          alt=""
                          loading="lazy"
                          width={108}
                          height={108}
                          className="h-full w-full object-contain"
                        />
                      ) : null}
                    </span>
                    <span className="mt-1.5 line-clamp-2 text-[12px] leading-snug">
                      {product.node.title}
                    </span>
                    <span className="mt-0.5 block text-[12px] font-semibold tabular-nums" dir="ltr">
                      {formatPrice(productPrice(product), productCurrency(product))}
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>
        ) : null}
      </div>

      <div className="min-w-0 lg:sticky lg:top-24">
        {/* Account */}
        <section
          className={cn("mt-6", page && "lg:mt-0")}
          aria-labelledby="account-section-heading"
        >
          <SectionHeading id="account-section-heading">{copy.account}</SectionHeading>
          <RowGroup>
            <Row
              icon={UserRound}
              label={copy.personalInformation}
              onClick={onEditProfile}
              trailing={<NextIcon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
              testId="account-personal-info"
            >
              {phone ? (
                <bdi dir="ltr">{phone}</bdi>
              ) : (
                <span className="text-amber-700 dark:text-amber-400">{copy.addPhoneHint}</span>
              )}
            </Row>
            <Row
              icon={MapPinned}
              label={copy.addresses}
              onClick={onOpenAddresses}
              trailing={
                <span className="flex items-center gap-2">
                  {addresses.length ? (
                    <span className="text-[13px] tabular-nums text-muted-foreground">
                      {addresses.length}
                    </span>
                  ) : null}
                  <NextIcon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                </span>
              }
              testId="account-addresses"
            >
              {defaultAddress
                ? [defaultAddress.nickname, addressDisplayLine(defaultAddress)]
                    .filter(Boolean)
                    .join(" · ")
                : copy.noAddress}
            </Row>
          </RowGroup>
        </section>

        {/* Preferences */}
        <section className="mt-6" aria-labelledby="account-preferences-heading">
          <SectionHeading id="account-preferences-heading">{copy.preferences}</SectionHeading>
          <RowGroup>
            <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5">
              <span id="account-language-label" className="text-[15px] font-medium">
                {copy.language}
              </span>
              <Segmented
                labelledBy="account-language-label"
                value={language}
                onChange={(next) => setLanguage(next)}
                options={[
                  { value: "ar", label: "العربية", lang: "ar" },
                  { value: "en", label: "English", lang: "en" },
                ]}
              />
            </div>
            <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5">
              <span id="account-theme-label" className="text-[15px] font-medium">
                {copy.appearance}
              </span>
              <Segmented
                labelledBy="account-theme-label"
                value={themeMounted ? theme : null}
                onChange={setTheme}
                options={themeOptions}
              />
            </div>
          </RowGroup>
        </section>

        {/* More */}
        <section className="mt-6" aria-labelledby="account-more-heading">
          <SectionHeading id="account-more-heading">{copy.more}</SectionHeading>
          <RowGroup>
            <Row icon={CircleHelp} label={copy.helpCenter} to="/help" onNavigate={onClose}>
              {copy.helpCenterHint}
            </Row>
            <Row icon={RotateCcw} label={copy.returns} to="/returns" onNavigate={onClose} />
            <Row icon={ShieldCheck} label={copy.privacy} to="/privacy" onNavigate={onClose} />
            <Row icon={FileText} label={copy.terms} to="/terms" onNavigate={onClose} />
          </RowGroup>
        </section>

        <button
          type="button"
          onClick={() => void handleSignOut()}
          disabled={signingOut}
          className="mt-6 flex min-h-12 w-full items-center gap-3 rounded-xl px-4 text-start text-[15px] font-medium text-destructive transition-colors hover:bg-destructive/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          data-testid="account-sign-out"
        >
          {signingOut ? (
            <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />
          ) : (
            <LogOut className="h-[18px] w-[18px]" aria-hidden="true" strokeWidth={1.8} />
          )}
          {signingOut ? copy.signingOut : copy.signOut}
        </button>
        {signOutError ? (
          <p
            role="alert"
            className="mt-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {copy.signOutError}
          </p>
        ) : null}

        {builtOn ? (
          <p
            className="mt-4 px-4 text-[12px] tabular-nums text-muted-foreground"
            title={`${copy.version} ${STORE_VERSION}`}
          >
            {copy.versionOn(builtOn)}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function SectionHeading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="mb-2 px-1 text-[13px] font-medium text-muted-foreground">
      {children}
    </h2>
  );
}

function RowGroup({ children }: { children: ReactNode }) {
  return (
    <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
      {children}
    </div>
  );
}

type RowProps = {
  icon: LucideIcon;
  label: string;
  children?: ReactNode;
  trailing?: ReactNode;
  testId?: string;
} & (
  | { onClick: () => void; to?: never; onNavigate?: never; href?: never }
  | { href: string; onClick?: never; to?: never; onNavigate?: never }
  | {
      to: "/help" | "/returns" | "/privacy" | "/terms";
      onNavigate: () => void;
      onClick?: never;
      href?: never;
    }
);

function Row({ icon: Icon, label, children, trailing, testId, ...action }: RowProps) {
  const className =
    "flex min-h-[56px] w-full items-center gap-3.5 px-4 py-3 text-start transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
  const body = (
    <>
      <Icon
        className="h-[18px] w-[18px] shrink-0 text-muted-foreground"
        aria-hidden="true"
        strokeWidth={1.8}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-medium leading-snug">{label}</span>
        {children ? (
          <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted-foreground">
            {children}
          </span>
        ) : null}
      </span>
      {trailing ?? null}
    </>
  );
  if (action.href) {
    return (
      <a
        href={action.href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
        data-testid={testId}
      >
        {body}
      </a>
    );
  }
  if (action.to) {
    return (
      <Link to={action.to} onClick={action.onNavigate} className={className} data-testid={testId}>
        {body}
      </Link>
    );
  }
  return (
    <button type="button" onClick={action.onClick} className={className} data-testid={testId}>
      {body}
    </button>
  );
}

function ShortcutTile({
  to,
  onClick,
  icon: Icon,
  label,
  value,
  hint,
  testId,
}: {
  to: "/my-orders" | "/wishlist";
  onClick: () => void;
  icon: LucideIcon;
  label: string;
  value: string | null;
  hint: string | null;
  testId: string;
}) {
  return (
    <Link
      to={to}
      onClick={onClick}
      className="flex min-h-[92px] flex-col rounded-xl border border-border bg-card p-3.5 transition-colors hover:border-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-testid={testId}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-[13px] text-muted-foreground">{label}</span>
        <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" strokeWidth={1.8} />
      </span>
      {value === null ? (
        <span
          className="mt-2 h-6 w-8 animate-pulse rounded bg-muted motion-reduce:animate-none"
          aria-hidden="true"
        />
      ) : (
        <span className="mt-1.5 text-[22px] font-semibold leading-none tabular-nums">{value}</span>
      )}
      {hint === null ? (
        <span
          className="mt-2 h-3 w-20 animate-pulse rounded bg-muted motion-reduce:animate-none"
          aria-hidden="true"
        />
      ) : (
        <span className="mt-1.5 truncate text-[12px] text-muted-foreground">{hint}</span>
      )}
    </Link>
  );
}

function OrderStageBar({ stage, label }: { stage: number; label: string }) {
  return (
    <div
      className="mt-3 flex gap-1"
      role="progressbar"
      aria-label={label}
      aria-valuemin={1}
      aria-valuemax={ORDER_STAGE_COUNT}
      aria-valuenow={stage + 1}
    >
      {Array.from({ length: ORDER_STAGE_COUNT }, (_, index) => (
        <span
          key={index}
          className={cn("h-1 flex-1 rounded-full", index <= stage ? "bg-primary" : "bg-muted")}
        />
      ))}
    </div>
  );
}

/**
 * Single-choice control following the WAI-ARIA radio group pattern: one tab
 * stop, arrow keys move and select (mirrored in RTL), Home/End jump to the ends.
 */
function Segmented<T extends string>({
  labelledBy,
  value,
  onChange,
  options,
}: {
  labelledBy: string;
  value: T | null;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string; icon?: LucideIcon; lang?: string }>;
}) {
  const selectedIndex = options.findIndex((option) => option.value === value);
  const tabStop = selectedIndex === -1 ? 0 : selectedIndex;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const step: Record<string, number> = {
      ArrowDown: 1,
      ArrowUp: -1,
      ArrowRight: rtl ? -1 : 1,
      ArrowLeft: rtl ? 1 : -1,
    };
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = options.length - 1;
    else if (event.key in step)
      next = (tabStop + step[event.key] + options.length) % options.length;
    else return;
    event.preventDefault();
    onChange(options[next].value);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      onKeyDown={handleKeyDown}
      className="inline-flex rounded-[10px] bg-muted p-0.5"
    >
      {options.map(({ value: optionValue, label, icon: Icon, lang }, index) => {
        const selected = value === optionValue;
        return (
          <button
            key={optionValue}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={index === tabStop ? 0 : -1}
            lang={lang}
            onClick={() => onChange(optionValue)}
            className={cn(
              "inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
              selected
                ? "bg-background font-semibold text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {Icon ? <Icon className="h-3.5 w-3.5" aria-hidden="true" strokeWidth={1.9} /> : null}
            {label}
          </button>
        );
      })}
    </div>
  );
}
