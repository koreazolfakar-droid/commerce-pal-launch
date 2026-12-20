// The customer's own WhatsApp chat for a repair. Never the store's number,
// and never a prefilled text: the tracking link is pasted, not put in a URL.
// Framework-free.

function westernDigits(value: string) {
  return value
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** International digits for wa.me, or null when the number cannot be read safely. */
export function careWhatsAppRecipient(phone: string | null | undefined): string | null {
  const value = westernDigits(String(phone ?? "")).trim();
  if (!value || !/^\+?[0-9\s().-]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, "");
  const international = (number: string) =>
    number.length >= 8 && number.length <= 15 && !number.startsWith("0") ? number : null;
  if (value.startsWith("+")) return international(digits);
  if (digits.startsWith("00")) return international(digits.slice(2));
  if (digits.startsWith("961") && (digits.length === 10 || digits.length === 11)) return digits;
  const local = digits.startsWith("0") ? digits.slice(1) : digits;
  return local.length === 7 || local.length === 8 ? `961${local}` : null;
}

export function careWhatsAppChatUrl(recipient: string): string {
  if (!/^[1-9][0-9]{7,14}$/.test(recipient)) throw new Error("care_whatsapp_recipient_invalid");
  return `https://wa.me/${recipient}`;
}
