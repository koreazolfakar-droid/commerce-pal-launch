/**
 * Copy only the text currently presented by the message renderer.
 * This helper deliberately performs no network request and emits no audit payload.
 */
export async function copyVisibleSupportMessageText(text, clipboard = globalThis.navigator?.clipboard) {
  if (typeof text !== "string" || !text.trim()) return false;
  if (!clipboard || typeof clipboard.writeText !== "function") return false;
  await clipboard.writeText(text);
  return true;
}
