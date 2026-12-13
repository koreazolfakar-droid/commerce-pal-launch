import { MessageCircle } from "lucide-react";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { CustomerAccountButton } from "@/components/customer-auth/CustomerAccountButton";
import { useLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useSupportChat } from "./SupportChatContext";
import { useSupportUnread } from "./useSupportUnread";

/**
 * Mobile header slot. The account already lives in the bottom bar, so a signed-in
 * customer gets their conversation with the store here instead, one tap from any page.
 * Guests keep the sign-in button, since chat needs an account.
 */
export function HeaderInboxButton({ className }: { className?: string }) {
  const { user } = useCustomerAuth();
  const chat = useSupportChat();
  const unread = useSupportUnread();
  const { language } = useLanguage();
  const ar = language === "ar";

  if (!user || !chat?.ready) return <CustomerAccountButton variant="icon" className={className} />;

  const label = ar ? "الرسائل" : "Messages";
  const announced = unread
    ? ar
      ? `${label}، ${unread > 9 ? "9+" : unread} جديدة`
      : `${label}, ${unread > 9 ? "9+" : unread} new`
    : label;

  return (
    <button
      type="button"
      onClick={() => chat.setOpen(true)}
      aria-label={announced}
      title={label}
      aria-haspopup="dialog"
      data-testid="header-support-inbox"
      data-unread={unread || undefined}
      className={cn(
        "press relative grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35",
        className,
      )}
    >
      <MessageCircle className="h-[21px] w-[21px]" strokeWidth={1.9} aria-hidden="true" />
      {unread ? (
        <span
          data-testid="header-support-unread"
          aria-hidden="true"
          className="absolute end-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-white ring-2 ring-background tabular-nums"
        >
          {unread > 9 ? "9+" : unread}
        </span>
      ) : null}
    </button>
  );
}
