import { MessageCircle } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { supportProductPreview, type SupportVariant } from "@/lib/supportChat";
import { useSupportChat } from "./SupportChatContext";
import type { StoreProduct } from "@/lib/storeTypes";

export function AskProductButton({ product, variant, compact = false }: { product: StoreProduct; variant?: SupportVariant; compact?: boolean }) {
  const { language } = useLanguage();
  const chat = useSupportChat();
  const ar = language === "ar";
  return <button type="button" data-testid="ask-product-button" disabled={!chat?.ready} onClick={() => chat?.askProduct(supportProductPreview(product, variant))} className={compact ? "mt-1 flex min-h-9 w-full items-center justify-center gap-1 rounded-lg border border-border px-1 text-[11px] font-medium text-primary hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring" : "flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 text-sm font-semibold text-primary hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring"}><MessageCircle className="size-4 shrink-0" aria-hidden="true"/>{compact ? (ar ? "اسأل عن المنتج" : "Ask about item") : (ar ? "اسأل عن هذا المنتج" : "Ask about this product")}</button>;
}
