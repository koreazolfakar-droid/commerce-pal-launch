/** Names given to the only variant of a product; showing them tells nobody anything. */
const UNNAMED = new Set(["default", "default title"]);

/** The variant's name for a cart, a list or a printed receipt, or "" when it has none of its own. */
export function shownVariantTitle(title: string | null | undefined) {
  const value = title?.trim() ?? "";
  return UNNAMED.has(value.toLowerCase()) ? "" : value;
}
