import { MessageCircle } from "lucide-react";
import { whatsappUrl } from "@/lib/whatsapp";
import { useSupportChat, type SupportOrderContext } from "./SupportChatContext";

export function WhatsAppGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <path d="M12.04 2a9.9 9.9 0 0 0-8.5 14.98L2 22l5.17-1.5A9.93 9.93 0 1 0 12.04 2Zm0 18.13a8.2 8.2 0 0 1-4.2-1.15l-.3-.18-3.07.89.9-2.99-.2-.31a8.22 8.22 0 1 1 6.87 3.74Zm4.5-6.15c-.25-.12-1.46-.72-1.69-.8-.23-.08-.39-.12-.55.12-.16.25-.63.8-.78.96-.14.17-.29.19-.53.06a6.7 6.7 0 0 1-3.32-2.9c-.25-.43.25-.4.72-1.34.08-.16.04-.3-.02-.42-.06-.12-.55-1.33-.76-1.82-.2-.48-.4-.41-.55-.42h-.47a.9.9 0 0 0-.65.3 2.74 2.74 0 0 0-.85 2.03 4.76 4.76 0 0 0 1 2.53 10.9 10.9 0 0 0 4.18 3.69c1.56.67 2.17.73 2.95.61.48-.07 1.46-.6 1.67-1.17.2-.58.2-1.07.14-1.17-.06-.1-.22-.16-.47-.28Z" />
    </svg>
  );
}

/**
 * Help for one order, where the question comes up: chat opens with the order already
 * attached, and WhatsApp starts with its number so nobody has to type it.
 */
export function OrderHelpCard({ order, ar }: { order: SupportOrderContext; ar: boolean }) {
  const chat = useSupportChat();
  const message = ar
    ? `مرحباً، لدي سؤال عن الطلب رقم #${order.number}`
    : `Hello, I have a question about order #${order.number}`;
  return (
    <section
      data-testid="order-help"
      aria-labelledby="order-help-heading"
      className="rounded-2xl border border-border/70 bg-card p-4 shadow-card sm:p-5"
    >
      <h2 id="order-help-heading" className="text-sm font-semibold">
        {ar ? "تحتاج مساعدة بهذا الطلب؟" : "Need help with this order?"}
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        {ar
          ? "راسل فريقنا والطلب مرفق تلقائياً بالمحادثة."
          : "Message our team. The order is attached to the chat for you."}
      </p>
      <div className="mt-4 flex gap-2">
        {chat?.ready ? (
          <button
            type="button"
            data-testid="order-help-chat"
            onClick={() => chat.askOrder(order)}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <MessageCircle className="size-4" aria-hidden="true" />
            {ar ? "راسلنا عن الطلب" : "Message us about it"}
          </button>
        ) : null}
        <a
          href={whatsappUrl(message)}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="order-help-whatsapp"
          aria-label={ar ? "واتساب" : "WhatsApp"}
          className={
            "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring " +
            (chat?.ready ? "w-12 shrink-0" : "flex-1 px-4")
          }
        >
          <WhatsAppGlyph className="size-5 text-[#25D366]" />
          {chat?.ready ? null : <span>{ar ? "واتساب" : "WhatsApp"}</span>}
        </a>
      </div>
    </section>
  );
}
