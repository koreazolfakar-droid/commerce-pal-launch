import { looseSupabase } from "@/integrations/supabase/looseClient";

export type BillingSettings = {
  businessName: string | null;
  taxNumber: string | null;
  businessAddress: string | null;
  businessPhone: string | null;
  secondaryCurrency: string;
  exchangeRate: number;
  secondaryRounding: number;
  taxEnabled: boolean;
  taxRate: number;
  taxInclusive: boolean;
  taxLabel: string;
  invoicePrefix: string;
  creditNotePrefix: string;
  maxCashierDiscountPercent: number;
  maxCashierPayOutUsd: number;
  requireOpenShift: boolean;
  footerEn: string | null;
  footerAr: string | null;
  version: number;
  updatedAt: string;
  canEdit: boolean;
};

export type PosShift = {
  id: string;
  number: number;
  registerLabel: string;
  status: "open" | "closed";
  openedAt: string;
  openingUsd: number;
  openingSecondary: number;
  secondaryCurrency: string;
  closedAt: string | null;
  countedUsd: number | null;
  countedSecondary: number | null;
  expectedUsd: number;
  expectedSecondary: number;
  notes: string | null;
  salesCount: number;
  returnsCount: number;
  salesTotal: number;
  returnsTotal: number;
  byMethod: { method: string; currency: string; kind: string; amount: number; amountUsd: number }[];
  cashMovements: {
    id: string;
    kind: "pay_in" | "pay_out";
    currency: string;
    amount: number;
    reason: string;
    createdAt: string;
  }[];
};

export type PosCatalogItem = {
  productId: string;
  variantId: string;
  title: string;
  titleAr: string | null;
  variantTitle: string;
  sku: string | null;
  barcode: string | null;
  price: number;
  currency: string;
  stock: number;
  trackInventory: boolean;
  allowBackorder: boolean;
  serialTracking: boolean;
  imageUrl: string | null;
  matchedSerial: string | null;
};

export type InvoiceLine = {
  id: string;
  position: number;
  productId: string | null;
  variantId: string | null;
  title: string;
  variantTitle: string | null;
  sku: string | null;
  quantity: number;
  unitPrice: number;
  discountTotal: number;
  lineTotal: number;
  allocatedTotal: number;
  taxTotal: number;
  returnedQuantity: number;
  serials: string[];
  refundedTotal: number;
  refundedTax: number;
  returnedSerials: string[];
};

export type InvoicePayment = {
  id: string;
  kind: "payment" | "change" | "refund";
  method: "cash" | "card" | "whish" | "transfer";
  currency: string;
  amount: number;
  amountUsd: number;
  exchangeRate: number;
  reference: string | null;
  createdAt: string;
};

export type Invoice = {
  id: string;
  kind: "invoice" | "credit_note";
  number: string;
  orderId: string | null;
  orderNumber: string | null;
  originalInvoiceId: string | null;
  originalNumber: string | null;
  channel: "pos" | "web";
  status: "unpaid" | "partial" | "paid" | "refunded" | "void";
  customerName: string;
  customerTaxNumber: string | null;
  currency: string;
  secondaryCurrency: string | null;
  exchangeRate: number | null;
  subtotal: number;
  discountTotal: number;
  shippingTotal: number;
  taxLabel: string | null;
  taxRate: number;
  taxInclusive: boolean;
  taxTotal: number;
  total: number;
  paidTotal: number;
  creditedTotal: number;
  changeTotal: number;
  notes: string | null;
  reason: string | null;
  shiftId: string | null;
  issuedAt: string;
  version: number;
  lines: InvoiceLine[];
  payments: InvoicePayment[];
  creditNotes: { id: string; number: string; total: number; issuedAt: string }[];
  replayed?: boolean;
};

export type InvoiceListRow = {
  id: string;
  kind: Invoice["kind"];
  number: string;
  channel: Invoice["channel"];
  status: Invoice["status"];
  customerName: string;
  orderNumber: string | null;
  orderId: string | null;
  total: number;
  paidTotal: number;
  creditedTotal: number;
  taxTotal: number;
  currency: string;
  issuedAt: string;
};

export type InvoiceList = {
  total: number;
  summary: { invoiced: number; credited: number; outstanding: number; tax: number };
  rows: InvoiceListRow[];
};

const num = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const numOrNull = (value: unknown) => (value === null || value === undefined ? null : num(value));

/* eslint-disable @typescript-eslint/no-explicit-any -- RPC JSON is normalized below. */
function normalizeSettings(raw: any): BillingSettings {
  return {
    ...raw,
    exchangeRate: num(raw.exchangeRate),
    secondaryRounding: num(raw.secondaryRounding),
    taxRate: num(raw.taxRate),
    maxCashierDiscountPercent: num(raw.maxCashierDiscountPercent),
    // Default matches the column default, so the page still saves before the migration lands.
    maxCashierPayOutUsd: num(raw.maxCashierPayOutUsd ?? 50),
    version: num(raw.version),
  };
}

function normalizeShift(raw: any): PosShift | null {
  if (!raw) return null;
  return {
    ...raw,
    number: num(raw.number),
    openingUsd: num(raw.openingUsd),
    openingSecondary: num(raw.openingSecondary),
    countedUsd: numOrNull(raw.countedUsd),
    countedSecondary: numOrNull(raw.countedSecondary),
    expectedUsd: num(raw.expectedUsd),
    expectedSecondary: num(raw.expectedSecondary),
    salesCount: num(raw.salesCount),
    returnsCount: num(raw.returnsCount),
    salesTotal: num(raw.salesTotal),
    returnsTotal: num(raw.returnsTotal),
    byMethod: (raw.byMethod ?? []).map((row: any) => ({
      ...row,
      amount: num(row.amount),
      amountUsd: num(row.amountUsd),
    })),
    cashMovements: (raw.cashMovements ?? []).map((row: any) => ({
      ...row,
      amount: num(row.amount),
    })),
  };
}

function normalizeInvoice(raw: any): Invoice {
  return {
    ...raw,
    exchangeRate: numOrNull(raw.exchangeRate),
    subtotal: num(raw.subtotal),
    discountTotal: num(raw.discountTotal),
    shippingTotal: num(raw.shippingTotal),
    taxRate: num(raw.taxRate),
    taxTotal: num(raw.taxTotal),
    total: num(raw.total),
    paidTotal: num(raw.paidTotal),
    creditedTotal: num(raw.creditedTotal),
    changeTotal: num(raw.changeTotal),
    version: num(raw.version),
    lines: (raw.lines ?? []).map((line: any) => ({
      ...line,
      quantity: num(line.quantity),
      unitPrice: num(line.unitPrice),
      discountTotal: num(line.discountTotal),
      lineTotal: num(line.lineTotal),
      allocatedTotal: num(line.allocatedTotal),
      taxTotal: num(line.taxTotal),
      returnedQuantity: num(line.returnedQuantity),
      serials: Array.isArray(line.serials) ? line.serials.map(String) : [],
      refundedTotal: num(line.refundedTotal),
      refundedTax: num(line.refundedTax),
      returnedSerials: Array.isArray(line.returnedSerials) ? line.returnedSerials.map(String) : [],
    })),
    payments: (raw.payments ?? []).map((payment: any) => ({
      ...payment,
      amount: num(payment.amount),
      amountUsd: num(payment.amountUsd),
      exchangeRate: num(payment.exchangeRate),
    })),
    creditNotes: (raw.creditNotes ?? []).map((note: any) => ({ ...note, total: num(note.total) })),
  };
}

function normalizeCatalogItem(raw: any): PosCatalogItem {
  return {
    ...raw,
    variantTitle: raw.variantTitle ?? "",
    price: num(raw.price),
    stock: num(raw.stock),
    trackInventory: Boolean(raw.trackInventory),
    allowBackorder: Boolean(raw.allowBackorder),
    serialTracking: Boolean(raw.serialTracking),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const ERROR_MESSAGES: Record<string, { en: string; ar: string }> = {
  shift_required: {
    en: "Open a register shift before selling.",
    ar: "افتح وردية الصندوق قبل البيع.",
  },
  shift_closed: { en: "This shift is already closed.", ar: "هذه الوردية مغلقة." },
  shift_not_found: { en: "Shift not found.", ar: "الوردية غير موجودة." },
  shift_not_yours: {
    en: "Only the cashier who opened this shift, or an admin, can do this.",
    ar: "فقط الكاشير الذي فتح هذه الوردية، أو المدير، يمكنه القيام بذلك.",
  },
  shift_already_open: {
    en: "A shift is already open on this register.",
    ar: "يوجد وردية مفتوحة على هذا الصندوق.",
  },
  pricing_changed: {
    en: "Prices or tax settings changed. Review the cart and try again.",
    ar: "تغيّرت الأسعار أو إعدادات الضريبة. راجع السلة وحاول مجددًا.",
  },
  payment_insufficient: {
    en: "The payment does not cover the total.",
    ar: "المبلغ المدفوع لا يغطي الإجمالي.",
  },
  payment_required: { en: "Add a payment.", ar: "أضف طريقة دفع." },
  non_cash_overpayment: {
    en: "Card, Whish and transfer payments cannot exceed the total. Only cash gets change.",
    ar: "لا يمكن أن تتجاوز دفعات البطاقة وWhish والتحويل الإجمالي. الباقي يُعطى نقدًا فقط.",
  },
  insufficient_stock: {
    en: "Not enough stock for one of the items.",
    ar: "المخزون غير كافٍ لأحد الأصناف.",
  },
  insufficient_stock_on_confirm: {
    en: "Not enough stock for one of the items.",
    ar: "المخزون غير كافٍ لأحد الأصناف.",
  },
  discount_limit_exceeded: {
    en: "This discount is above the cashier limit. Ask an admin.",
    ar: "الخصم أعلى من الحد المسموح للكاشير. اطلب موافقة المدير.",
  },
  invalid_discount: { en: "The discount is not valid.", ar: "الخصم غير صالح." },
  serials_required: {
    en: "Scan the serial or IMEI of each device.",
    ar: "امسح الرقم التسلسلي أو IMEI لكل جهاز.",
  },
  serial_not_available: {
    en: "This serial/IMEI is not in stock for that product.",
    ar: "هذا الرقم التسلسلي/IMEI غير متوفر في المخزون لهذا المنتج.",
  },
  duplicate_serial: {
    en: "The same serial was scanned twice.",
    ar: "تم مسح نفس الرقم التسلسلي مرتين.",
  },
  product_or_variant_unavailable: {
    en: "One of the products is no longer available.",
    ar: "أحد المنتجات لم يعد متاحًا.",
  },
  invalid_payment_currency: {
    en: "That payment currency is not accepted.",
    ar: "عملة الدفع غير مقبولة.",
  },
  invalid_payment_amount: { en: "Enter a valid amount.", ar: "أدخل مبلغًا صحيحًا." },
  refund_amount_mismatch: {
    en: "The refund must equal the value of the returned items.",
    ar: "يجب أن يساوي المبلغ المسترد قيمة الأصناف المرتجعة.",
  },
  invalid_return_quantity: {
    en: "The return quantity is more than what is left.",
    ar: "كمية الإرجاع أكبر من المتبقي.",
  },
  invoice_not_returnable: {
    en: "This invoice cannot be returned.",
    ar: "لا يمكن إرجاع هذه الفاتورة.",
  },
  serial_not_on_invoice: {
    en: "That serial was not sold on this invoice.",
    ar: "هذا الرقم التسلسلي ليس ضمن هذه الفاتورة.",
  },
  return_reason_required: { en: "Write a reason for the return.", ar: "اكتب سبب الإرجاع." },
  payment_exceeds_balance: {
    en: "The payment is more than the balance due.",
    ar: "المبلغ أكبر من الرصيد المستحق.",
  },
  invoice_not_payable: {
    en: "This invoice is not awaiting payment.",
    ar: "هذه الفاتورة لا تنتظر دفعًا.",
  },
  invoice_not_voidable: {
    en: "Only unpaid web invoices can be voided. Use a return for POS sales.",
    ar: "يمكن إلغاء فواتير الموقع غير المدفوعة فقط. استخدم الإرجاع لمبيعات نقطة البيع.",
  },
  admin_required: { en: "Only an admin can do this.", ar: "هذه العملية للمدير فقط." },
  settings_version_conflict: {
    en: "Settings were changed by someone else. Reload and try again.",
    ar: "عدّل شخص آخر الإعدادات. أعد التحميل وحاول مجددًا.",
  },
  invalid_settings: { en: "Some settings are not valid.", ar: "بعض الإعدادات غير صالحة." },
  cash_movement_reason_required: { en: "Write a reason.", ar: "اكتب السبب." },
  cash_out_exceeds_drawer: {
    en: "That is more cash than the drawer should hold.",
    ar: "المبلغ أكبر من النقد المتوقع في الصندوق.",
  },
  cash_out_limit_exceeded: {
    en: "This pay-out is over the cashier limit for this shift. Ask an admin.",
    ar: "هذا السحب يتجاوز حد الكاشير لهذه الوردية. اطلب من المدير.",
  },
  order_cancelled: { en: "The order is cancelled.", ar: "الطلب ملغي." },
  "order not found": { en: "Order not found.", ar: "الطلب غير موجود." },
  invoice_not_found: { en: "Invoice not found.", ar: "الفاتورة غير موجودة." },
  invoice_line_not_found: {
    en: "That line is not on this invoice. Reload the invoice and try again.",
    ar: "هذا السطر غير موجود في الفاتورة. أعد تحميل الفاتورة وحاول مجددًا.",
  },
  refund_exceeds_invoice: {
    en: "The refund is more than what is left on this invoice.",
    ar: "المبلغ المسترد أكبر من المتبقي على هذه الفاتورة.",
  },
  void_reason_required: {
    en: "Write a reason for voiding the invoice.",
    ar: "اكتب سبب إلغاء الفاتورة.",
  },
  idempotency_key_required: {
    en: "The request could not be sent safely. Reload the page and try again.",
    ar: "تعذّر إرسال الطلب بأمان. أعد تحميل الصفحة وحاول مجددًا.",
  },
  invalid_payload: {
    en: "The request is not valid. Reload the page and try again.",
    ar: "الطلب غير صالح. أعد تحميل الصفحة وحاول مجددًا.",
  },
  invalid_items: { en: "Add at least one valid item.", ar: "أضف صنفًا صالحًا واحدًا على الأقل." },
  invalid_item: { en: "One of the items is not valid.", ar: "أحد الأصناف غير صالح." },
  invalid_quantity: { en: "Enter a valid quantity.", ar: "أدخل كمية صحيحة." },
  duplicate_variant: {
    en: "The same product appears twice. Combine it into one line.",
    ar: "المنتج نفسه مكرر. اجمعه في سطر واحد.",
  },
  invalid_pricing: {
    en: "The price of one of the items is not valid.",
    ar: "سعر أحد الأصناف غير صالح.",
  },
  mixed_currency_order: {
    en: "All items must be in the same currency.",
    ar: "يجب أن تكون كل الأصناف بالعملة نفسها.",
  },
  invalid_serials: {
    en: "The serial/IMEI list is not valid for this item.",
    ar: "قائمة الأرقام التسلسلية/IMEI غير صالحة لهذا الصنف.",
  },
  serials_not_tracked: {
    en: "This product does not use serial numbers. Remove the serials.",
    ar: "هذا المنتج لا يستخدم أرقامًا تسلسلية. احذف الأرقام التسلسلية.",
  },
  invalid_payments: { en: "The payments are not valid.", ar: "الدفعات غير صالحة." },
  invalid_payment_method: {
    en: "That payment method is not accepted.",
    ar: "طريقة الدفع هذه غير مقبولة.",
  },
  invalid_payment_reference: {
    en: "The payment reference is too long or not valid.",
    ar: "مرجع الدفع طويل جدًا أو غير صالح.",
  },
  invalid_register: { en: "Enter a valid register name.", ar: "أدخل اسم صندوق صحيحًا." },
  invalid_opening_cash: {
    en: "Enter a valid opening cash amount.",
    ar: "أدخل مبلغ افتتاح صحيحًا للصندوق.",
  },
  invalid_counted_cash: {
    en: "Enter a valid counted cash amount.",
    ar: "أدخل مبلغ النقد المعدود بشكل صحيح.",
  },
  invalid_cash_movement: {
    en: "The cash movement is not valid.",
    ar: "حركة النقد غير صالحة.",
  },
  "authentication required": {
    en: "Your session has ended. Sign in to continue.",
    ar: "انتهت جلستك. سجّل الدخول للمتابعة.",
  },
  "dashboard staff required": {
    en: "Your session needs verification again. Sign in to continue.",
    ar: "تحتاج جلستك إلى تحقق جديد. سجّل الدخول للمتابعة.",
  },
};

export class BillingError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function billingErrorCodes(): string[] {
  return Object.keys(ERROR_MESSAGES);
}

/**
 * Finds the known code in a database error message. An exact match wins; otherwise the
 * longest code contained in the message, so "invalid_items" never resolves to "invalid_item".
 */
export function billingErrorCode(message: string): string | null {
  const text = message.trim();
  if (Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, text)) return text;
  let best: string | null = null;
  for (const key of Object.keys(ERROR_MESSAGES)) {
    if (text.includes(key) && (!best || key.length > best.length)) best = key;
  }
  return best;
}

export function billingErrorMessage(error: unknown, lang: "en" | "ar"): string {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const known =
    error instanceof BillingError && Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, error.code)
      ? error.code
      : billingErrorCode(raw);
  if (known) return ERROR_MESSAGES[known][lang];
  if (/failed to fetch|network/i.test(raw)) {
    return lang === "ar"
      ? "انقطع الاتصال. لم يُسجَّل شيء مرتين: أعد المحاولة بأمان."
      : "Connection lost. Nothing is recorded twice: it is safe to retry.";
  }
  return raw || (lang === "ar" ? "حدث خطأ غير متوقع." : "Something went wrong.");
}

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await looseSupabase.rpc(fn, args);
  if (error) {
    const message = String(error.message ?? error);
    const code = billingErrorCode(message) ?? "unknown";
    throw new BillingError(code, message);
  }
  return data as T;
}

export async function getBillingSettings() {
  return normalizeSettings(await call("get_billing_settings"));
}

export async function updateBillingSettings(
  settings: Partial<BillingSettings>,
  expectedVersion: number,
) {
  return normalizeSettings(
    await call("update_billing_settings", {
      p_settings: settings,
      p_expected_version: expectedVersion,
    }),
  );
}

export async function getCurrentShift(registerLabel: string) {
  return normalizeShift(await call("pos_current_shift", { p_register_label: registerLabel }));
}

export async function openShift(
  registerLabel: string,
  openingUsd: number,
  openingSecondary: number,
) {
  return normalizeShift(
    await call("pos_open_shift", {
      p_register_label: registerLabel,
      p_opening_usd: openingUsd,
      p_opening_secondary: openingSecondary,
    }),
  ) as PosShift;
}

export async function recordCashMovement(input: {
  shiftId: string;
  kind: "pay_in" | "pay_out";
  currency: string;
  amount: number;
  reason: string;
}) {
  return normalizeShift(
    await call("pos_record_cash_movement", {
      p_shift_id: input.shiftId,
      p_kind: input.kind,
      p_currency: input.currency,
      p_amount: input.amount,
      p_reason: input.reason,
    }),
  ) as PosShift;
}

export async function closeShift(input: {
  shiftId: string;
  countedUsd: number;
  countedSecondary: number;
  notes: string;
}) {
  return normalizeShift(
    await call("pos_close_shift", {
      p_shift_id: input.shiftId,
      p_counted_usd: input.countedUsd,
      p_counted_secondary: input.countedSecondary,
      p_notes: input.notes || null,
    }),
  ) as PosShift;
}

export async function getShiftSummary(shiftId: string) {
  return normalizeShift(await call("pos_shift_summary", { p_shift_id: shiftId }));
}

export async function searchPosCatalog(query: string, limit = 20) {
  const rows = await call<unknown[]>("pos_catalog_search", { p_query: query, p_limit: limit });
  return (rows ?? []).map(normalizeCatalogItem);
}

export async function createPosSale(payload: Record<string, unknown>) {
  return normalizeInvoice(await call("pos_create_sale", { p_payload: payload }));
}

export async function createPosReturn(payload: {
  idempotency_key: string;
  invoice_id: string;
  shift_id: string | null;
  reason: string;
  restock: boolean;
  lines: { line_id: string; quantity: number; serials: string[] }[];
  refunds: { method: string; currency: string; amount: number; reference: string | null }[];
}) {
  return normalizeInvoice(await call("pos_create_return", { p_payload: payload }));
}

export async function getInvoice(id: string) {
  const raw = await call("get_invoice", { p_invoice_id: id });
  return raw ? normalizeInvoice(raw) : null;
}

export async function issueOrderInvoice(orderId: string) {
  return normalizeInvoice(await call("issue_order_invoice", { p_order_id: orderId }));
}

export async function recordInvoicePayment(
  invoiceId: string,
  payments: { method: string; currency: string; amount: number; reference: string | null }[],
  shiftId: string | null,
) {
  return normalizeInvoice(
    await call("record_invoice_payment", {
      p_invoice_id: invoiceId,
      p_payments: payments,
      p_shift_id: shiftId,
    }),
  );
}

export async function voidInvoice(invoiceId: string, reason: string) {
  return normalizeInvoice(
    await call("void_invoice", { p_invoice_id: invoiceId, p_reason: reason }),
  );
}

export async function listInvoices(filters: {
  search?: string;
  kind?: Invoice["kind"] | null;
  status?: Invoice["status"] | null;
  channel?: Invoice["channel"] | null;
  from?: string | null;
  to?: string | null;
  limit?: number;
  offset?: number;
}): Promise<InvoiceList> {
  /* eslint-disable @typescript-eslint/no-explicit-any -- normalized right away. */
  const raw: any = await call("list_invoices", {
    p_search: filters.search?.trim() || null,
    p_kind: filters.kind ?? null,
    p_status: filters.status ?? null,
    p_channel: filters.channel ?? null,
    p_from: filters.from ?? null,
    p_to: filters.to ?? null,
    p_limit: filters.limit ?? 25,
    p_offset: filters.offset ?? 0,
  });
  return {
    total: num(raw?.total),
    summary: {
      invoiced: num(raw?.summary?.invoiced),
      credited: num(raw?.summary?.credited),
      outstanding: num(raw?.summary?.outstanding),
      tax: num(raw?.summary?.tax),
    },
    rows: (raw?.rows ?? []).map((row: any) => ({
      ...row,
      total: num(row.total),
      paidTotal: num(row.paidTotal),
      creditedTotal: num(row.creditedTotal),
      taxTotal: num(row.taxTotal),
    })),
  };
  /* eslint-enable @typescript-eslint/no-explicit-any */
}

export function newIdempotencyKey(prefix: string) {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}
