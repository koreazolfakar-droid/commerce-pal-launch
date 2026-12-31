import type { BillingSettings, Invoice } from "@/dashboard/data/billing";
import {
  currencyLabel,
  formatDateTime,
  formatMoney,
  formatNumber,
  METHOD_LABELS,
  STATUS_LABELS,
} from "@/dashboard/lib/billingFormat";
import { fromUsd, roundMoney } from "@/dashboard/lib/posCart";
import {
  buildImagePdf,
  IMAGE_PDF_WIDTH as WIDTH,
  IMAGE_PDF_HEIGHT as HEIGHT,
} from "@/lib/imagePdf";
import { invoiceDocumentCopy as copy } from "./documentCopy";

type Lang = "en" | "ar";
type TextLine = { text: string; strong?: boolean };
type Pair = [string, string, boolean?];
const PAD = 76;
const BODY = WIDTH - PAD * 2;
const BOTTOM = HEIGHT - 120;
const LINE = 34;
const INK = "#142235";
const MUTED = "#52637a";
const BORDER = "#dce2e9";
const BLUE = "#1759b8";
const LTR = (value: string) => `\u2066${value}\u2069`;
const FONTS = '"IBM Plex Sans Arabic", "IBM Plex Sans", Arial, sans-serif';

/** Build exclusively from the issued billing snapshot. No order reconstruction,
 * current catalog prices, customer phone/address, private notes or network upload. */
export function billingPdfContent(invoice: Invoice, settings: BillingSettings, lang: Lang) {
  const t = (key: keyof typeof copy) => copy[key][lang];
  const l = (en: string, ar: string) => (lang === "ar" ? ar : en);
  const credit = invoice.kind === "credit_note";
  const money = (amount: number, currency = invoice.currency) => formatMoney(amount, currency);
  const title = credit
    ? t("creditNote")
    : invoice.taxTotal > 0 || settings.taxNumber
      ? t("taxInvoice")
      : t("invoice");
  const meta: Pair[] = [
    [t("date"), formatDateTime(invoice.issuedAt, lang)],
    [
      t("customer"),
      invoice.customerName === "Walk-in customer" && lang === "ar"
        ? "زبون مباشر"
        : invoice.customerName,
    ],
  ];
  if (settings.businessAddress)
    meta.push([l("Business address", "عنوان المؤسسة"), settings.businessAddress]);
  if (settings.businessPhone)
    meta.push([l("Business phone", "هاتف المؤسسة"), settings.businessPhone, true]);
  if (settings.taxNumber)
    meta.push([l("Business tax no.", "الرقم الضريبي للمؤسسة"), settings.taxNumber, true]);
  if (invoice.customerTaxNumber)
    meta.push([l("Customer tax no.", "الرقم الضريبي للزبون"), invoice.customerTaxNumber, true]);
  if (invoice.orderNumber) meta.push([t("order"), "#" + invoice.orderNumber, true]);
  if (credit && invoice.originalNumber) meta.push([t("against"), invoice.originalNumber, true]);
  if (credit && invoice.reason) meta.push([t("reason"), invoice.reason]);

  const items = invoice.lines.map((line) => ({
    title: line.title,
    details: [
      line.variantTitle && line.variantTitle !== "Default" ? line.variantTitle : "",
      line.sku || "",
      ...line.serials.map((serial) => `${t("serial")}: ${LTR(serial)}`),
      !credit && line.returnedQuantity > 0
        ? `${formatNumber(line.returnedQuantity)} ${t("returned")}`
        : "",
    ].filter(Boolean),
    values: [
      formatNumber(line.quantity),
      money(line.unitPrice),
      line.discountTotal > 0 ? money(line.discountTotal) : "—",
      money(credit ? line.allocatedTotal : line.lineTotal),
    ],
  }));
  const totals: Pair[] = [];
  if (!credit) {
    totals.push([t("subtotal"), money(invoice.subtotal)]);
    if (invoice.discountTotal > 0) totals.push([t("discount"), money(-invoice.discountTotal)]);
    if (invoice.shippingTotal > 0) totals.push([t("shipping"), money(invoice.shippingTotal)]);
  }
  if (invoice.taxTotal > 0) {
    totals.push([
      `${invoice.taxLabel || "TVA"} ${formatNumber(invoice.taxRate, invoice.taxRate % 1 ? 2 : 0)}%${invoice.taxInclusive ? ` (${t("included")})` : ""}`,
      money(invoice.taxTotal),
    ]);
  }
  totals.push([t("total"), money(invoice.total)]);
  // A historic invoice must never acquire today's exchange rate.
  const rate = invoice.exchangeRate ?? 0;
  const secondary = invoice.secondaryCurrency;
  if (invoice.currency === "USD" && secondary && rate > 0) {
    totals.push([
      `${l("Equivalent", "المعادل")} ${currencyLabel(secondary)}`,
      money(fromUsd(invoice.total, rate, settings.secondaryRounding), secondary),
    ]);
  }
  const payments: Pair[] = invoice.payments.map((payment) => [
    `${payment.kind === "refund" ? t("refund") : payment.kind === "change" ? t("change") : t("paid")} · ${METHOD_LABELS[payment.method]?.[lang] ?? payment.method}${payment.reference ? ` (${LTR(payment.reference)})` : ""}`,
    money(payment.amount, payment.currency),
  ]);
  if (!credit && invoice.creditedTotal > 0)
    payments.push([l("Credited", "المرتجع"), money(-invoice.creditedTotal)]);
  const balance = roundMoney(Math.max(0, invoice.total - invoice.paidTotal));
  if (
    !credit &&
    invoice.status !== "void" &&
    balance > 0 &&
    ["unpaid", "partial"].includes(invoice.status)
  )
    payments.push([t("balance"), money(balance)]);
  return {
    title,
    business: settings.businessName || "Space Call",
    status: STATUS_LABELS[invoice.status][lang],
    meta,
    items,
    totals,
    payments,
    totalLabel: t("total"),
    table: [t("item"), t("qty"), t("price"), t("discount"), t("amount")],
    paymentsTitle: l("Payments and adjustments", "الدفعات والتسويات"),
    footer: [
      secondary && rate > 0
        ? `${t("rate")}: ${LTR(`1 USD = ${formatNumber(rate)} ${currencyLabel(secondary)}`)}`
        : "",
      (lang === "ar"
        ? settings.footerAr || settings.footerEn
        : settings.footerEn || settings.footerAr) || t("thanks"),
    ].filter(Boolean),
    pageLabel: l("Page", "صفحة"),
    continued: l("Continued item", "تابع الصنف"),
  };
}

function wrapped(ctx: CanvasRenderingContext2D, value: string, width: number): string[] {
  const result: string[] = [];
  for (const paragraph of value.split(/\r?\n/)) {
    let current = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = current ? current + " " + word : word;
      if (ctx.measureText(next).width <= width) {
        current = next;
        continue;
      }
      if (current) {
        result.push(current);
        current = "";
      }
      // Even serial numbers or identifiers with no spaces must fit the column.
      for (const char of Array.from(word)) {
        if (current && ctx.measureText(current + char).width > width) {
          result.push(current);
          current = "";
        }
        current += char;
      }
    }
    result.push(current);
  }
  return result.length ? result : [""];
}

function jpeg(canvas: HTMLCanvasElement) {
  const bytes = atob(canvas.toDataURL("image/jpeg", 0.93).split(",")[1]);
  return Uint8Array.from(bytes, (char) => char.charCodeAt(0));
}

/** Paginated customer-facing A4 PDF, with Arabic shaping provided by the browser.
 * Every item/serial/payment is rendered; long rows continue onto the next page. */
export async function createBillingInvoicePdfBlob(
  invoice: Invoice,
  settings: BillingSettings,
  lang: Lang,
): Promise<Blob> {
  if (typeof document === "undefined") throw new Error("PDF requires a browser.");
  await Promise.all(
    [400, 700].flatMap((weight) => [
      document.fonts.load(`${weight} 24px "IBM Plex Sans Arabic"`, "فاتورة ضريبية"),
      document.fonts.load(`${weight} 24px "IBM Plex Sans"`, "Invoice 123"),
    ]),
  );
  const data = billingPdfContent(invoice, settings, lang);
  const rtl = lang === "ar";
  const images: Uint8Array[] = [];
  let canvas!: HTMLCanvasElement;
  let ctx!: CanvasRenderingContext2D;
  let y = 0;
  let page = 0;

  function font(strong = false, size = 24) {
    ctx.font = `${strong ? 700 : 400} ${size}px ${FONTS}`;
  }
  function text(
    value: string,
    logicalX: number,
    baseline: number,
    width: number,
    options: {
      strong?: boolean;
      size?: number;
      color?: string;
      end?: boolean;
      numeric?: boolean;
    } = {},
  ) {
    font(options.strong, options.size);
    ctx.direction = options.numeric ? "ltr" : rtl ? "rtl" : "ltr";
    ctx.fillStyle = options.color || INK;
    ctx.textAlign = options.end ? (rtl ? "left" : "right") : rtl ? "right" : "left";
    const x = rtl ? WIDTH - PAD - logicalX : PAD + logicalX;
    ctx.fillText(value, x, baseline, width);
  }
  function rect(logicalX: number, top: number, width: number, height: number, color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(rtl ? WIDTH - PAD - logicalX - width : PAD + logicalX, top, width, height);
  }
  function finish() {
    rect(0, HEIGHT - 96, BODY, 2, BORDER);
    text(data.business, 0, HEIGHT - 54, BODY - 160, { size: 19, color: MUTED });
    text(`${data.pageLabel} ${page}`, BODY, HEIGHT - 54, 150, {
      size: 19,
      color: MUTED,
      end: true,
    });
    images.push(jpeg(canvas));
    // Release the page bitmap as soon as it has been encoded.
    canvas.width = canvas.height = 1;
  }
  function newPage() {
    if (page) finish();
    canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Cannot render PDF.");
    ctx = context;
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    page++;
    text(data.business, 0, 110, 550, { strong: true, size: 38 });
    text(data.title, BODY, 107, 510, { strong: true, size: 34, end: true });
    text(invoice.number, BODY, 150, 510, { strong: true, size: 27, end: true, numeric: true });
    text(data.status, BODY, 184, 500, {
      strong: true,
      color: invoice.status === "void" ? "#b42318" : BLUE,
      end: true,
    });
    rect(0, 207, BODY, 3, BLUE);
    y = 242;
  }
  function ensure(height: number) {
    if (y + height > BOTTOM) newPage();
  }
  function pair([label, value, numeric]: Pair, strong = false) {
    font(strong);
    const labels = wrapped(ctx, label, BODY * 0.43 - 20);
    const values = wrapped(ctx, value, BODY * 0.57 - 16);
    for (let i = 0; i < Math.max(labels.length, values.length); i++) {
      ensure(LINE + 12);
      if (strong) rect(0, y - 4, BODY, LINE + 8, "#edf3fa");
      text(labels[i] || "", 12, y + 25, BODY * 0.43 - 24, { strong, color: strong ? INK : MUTED });
      text(values[i] || "", BODY - 12, y + 25, BODY * 0.57 - 20, { strong, end: true, numeric });
      y += LINE + 8;
    }
  }
  const columns = [470, 105, 167, 166, 180];
  const starts = [
    0,
    ...columns.slice(0, -1).map((_, i) => columns.slice(0, i + 1).reduce((sum, n) => sum + n, 0)),
  ];
  function tableHeader() {
    ensure(58);
    rect(0, y, BODY, 50, "#213a5c");
    data.table.forEach((label, i) => {
      text(label, i === 0 ? 12 : starts[i] + columns[i] - 12, y + 32, columns[i] - 24, {
        strong: true,
        color: "#ffffff",
        size: 21,
        end: i !== 0,
      });
    });
    y += 50;
  }

  newPage();
  data.meta.forEach((row) => pair(row));
  y += 22;
  tableHeader();
  for (const item of data.items) {
    const lines: TextLine[] = [];
    font(true);
    wrapped(ctx, item.title, columns[0] - 26).forEach((value) =>
      lines.push({ text: value, strong: true }),
    );
    font(false, 22);
    for (const detail of item.details)
      wrapped(ctx, detail, columns[0] - 26).forEach((value) => lines.push({ text: value }));
    // Keep an ordinary item together whenever it fits on a fresh page.
    // Only exceptionally long serial/detail blocks are split across pages.
    const rowHeight = lines.length * LINE + 18;
    if (rowHeight <= 8 * LINE + 18 && y + rowHeight > BOTTOM) {
      newPage();
      tableHeader();
    }
    let first = true;
    for (const line of lines) {
      if (y + LINE + 18 > BOTTOM) {
        rect(0, y, BODY, 1, BORDER);
        newPage();
        tableHeader();
        if (!first) {
          text(`${data.continued}: ${item.title}`, 12, y + 26, BODY - 24, {
            strong: true,
            size: 22,
            color: MUTED,
          });
          y += LINE;
        }
      }
      text(line.text, 12, y + 27, columns[0] - 24, {
        strong: line.strong,
        size: line.strong ? 24 : 22,
        color: line.strong ? INK : MUTED,
      });
      if (first) {
        item.values.forEach((value, index) => {
          const i = index + 1;
          text(value, starts[i] + columns[i] - 12, y + 27, columns[i] - 24, {
            numeric: true,
            end: true,
            strong: i === 4,
            size: 22,
          });
        });
      }
      first = false;
      y += LINE;
    }
    rect(0, y + 4, BODY, 1, BORDER);
    y += 14;
  }
  y += 22;
  // Keep totals, payments and the footer together when the complete summary
  // fits a fresh page, instead of leaving only a payment on the final page.
  const pairHeight = ([label, value]: Pair, strong: boolean) => {
    font(strong);
    return (
      Math.max(
        wrapped(ctx, label, BODY * 0.43 - 20).length,
        wrapped(ctx, value, BODY * 0.57 - 16).length,
      ) *
      (LINE + 8)
    );
  };
  const totalsHeight = data.totals.reduce(
    (sum, row) => sum + pairHeight(row, row[0] === data.totalLabel),
    0,
  );
  const paymentsHeight = data.payments.length
    ? 61 + data.payments.reduce((sum, row) => sum + pairHeight(row, false), 0)
    : 0;
  font(false, 22);
  const footerHeight =
    22 + data.footer.reduce((sum, note) => sum + wrapped(ctx, note, BODY - 24).length * LINE, 0);
  const summaryHeight = totalsHeight + paymentsHeight + footerHeight + 12;
  if (summaryHeight <= BOTTOM - 242 && y + summaryHeight > BOTTOM) newPage();
  data.totals.forEach((row) => pair(row, row[0] === data.totalLabel));
  if (data.payments.length) {
    ensure(76);
    y += 17;
    text(data.paymentsTitle, 12, y + 26, BODY - 24, { strong: true });
    y += 44;
    data.payments.forEach((row) => pair(row));
  }
  y += 22;
  for (const note of data.footer) {
    font(false, 22);
    for (const line of wrapped(ctx, note, BODY - 24)) {
      ensure(LINE);
      text(line, 12, y + 25, BODY - 24, { color: MUTED, size: 22 });
      y += LINE;
    }
  }
  finish();
  return buildImagePdf(images);
}
