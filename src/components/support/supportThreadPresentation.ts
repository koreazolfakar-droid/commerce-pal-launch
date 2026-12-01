import type { SupportMessage } from "@/lib/supportChat";

export function dayKey(value: string) {
  const date = new Date(value);
  return [date.getFullYear(), date.getMonth(), date.getDate()].join("-");
}
export function dayLabel(value: string, ar: boolean) {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(value) === dayKey(today.toISOString())) return ar ? "اليوم" : "Today";
  if (dayKey(value) === dayKey(yesterday.toISOString())) return ar ? "أمس" : "Yesterday";
  return new Date(value).toLocaleDateString(ar ? "ar-LB" : "en-GB", { dateStyle: "medium" });
}

export function displayMessage(message: SupportMessage) {
  // Older purchase inquiries contain a duplicate product title. Only fold it
  // if it exactly matches the server snapshot; preserve the original body.
  const context = message.product_context;
  if (!context) return { body: message.body, folded: false };
  const match = /^(?:Inquiry about: |استفسار عن: )([^\n]+)\n((?:Order reference: |رقم الطلب: )[^\n]+)\n\n([\s\S]*)$/.exec(message.body);
  if (!match) return { body: message.body, folded: false };
  const variant = context.variant && !/^default( title)?$/i.test(context.variant) ? context.variant : "";
  const titles = [context.title, context.title_ar].filter(Boolean);
  const exact = titles.some(title => match[1] === title || (variant && match[1] === title + " · " + variant));
  return exact ? {body: match[2] + "\n" + match[3], folded: true} : {body: message.body, folded: false};
}
