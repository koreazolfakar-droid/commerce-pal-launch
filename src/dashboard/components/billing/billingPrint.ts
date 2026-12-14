export type PrintFormat = "receipt" | "a4";

const STYLE_ID = "billing-print-page";

/**
 * Prints the element rendered into the billing print root. The @page rule is
 * injected per job so a receipt goes out at 80mm and an invoice on A4.
 */
export function printBillingDocument(format: PrintFormat) {
  if (typeof window === "undefined") return;
  document.getElementById(STYLE_ID)?.remove();
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent =
    format === "receipt"
      ? "@page { size: 80mm auto; margin: 0; }"
      : "@page { size: A4; margin: 12mm; }";
  document.head.appendChild(style);
  document.documentElement.dataset.billingPrint = format;

  const cleanup = () => {
    delete document.documentElement.dataset.billingPrint;
    document.getElementById(STYLE_ID)?.remove();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  // Let React paint the print root before the dialog snapshots the page.
  window.requestAnimationFrame(() => window.setTimeout(() => window.print(), 30));
}
