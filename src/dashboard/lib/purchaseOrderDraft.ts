import type { ProcurementProductOption, PurchaseOrderSummary } from "@/dashboard/data/receiving";

export function optionKeyForLine(
  line: PurchaseOrderSummary["items"][number],
  options: ProcurementProductOption[],
) {
  const preferred = line.variantId ?? line.productId;
  if (options.some((option) => option.key === preferred)) return preferred;
  return (
    options.find(
      (option) => option.productId === line.productId && option.variantId === line.variantId,
    )?.key ?? ""
  );
}

export function previewPurchaseOrderTotal(
  lines: readonly { expectedQuantity: string; unitCost: string }[],
  discount: string,
  tax: string,
  shipping: string,
) {
  const subtotal = lines.reduce((sum, line) => {
    const qty = Number(line.expectedQuantity || 0);
    const cost = Number(line.unitCost || 0);
    return sum + (Number.isFinite(qty) ? qty : 0) * (Number.isFinite(cost) ? cost : 0);
  }, 0);
  return Math.max(0, subtotal - Number(discount || 0) + Number(tax || 0) + Number(shipping || 0));
}
