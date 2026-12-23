/** Scan-session rules shared by the page and its tests. No I/O here. */

export type ScanCondition = "usable" | "damaged";
export type ScanOutcome =
  | "accepted"
  | "unknown_code"
  | "not_on_po"
  | "inactive_product"
  | "supplier_link_inactive"
  | "exceeds_remaining"
  | "ambiguous";

export type ScanRequest = {
  requestId: string;
  code: string | null;
  poItemId: string | null;
  quantity: number;
  condition: ScanCondition;
};

export type ScanResult = {
  scanId: string;
  result: ScanOutcome;
  code: string | null;
  units: number;
  condition: ScanCondition;
  poItemId: string | null;
  counted: number | null;
  remaining: number | null;
  product: { title: string; imageUrl: string | null } | null;
  candidates: string[];
  replayed: boolean;
};

const ARABIC_LETTER = /[\u0621-\u064a\u066e-\u06d3]/;

/**
 * HID scanners type through the computer's keyboard layout. Arabic digits are
 * converted; Arabic letters cannot be mapped back safely, so they are reported.
 */
export function normalizeScanCode(raw: string): { code: string; wrongLayout: boolean } {
  const code = raw
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    // Scanner prefixes/suffixes, line ends and invisible direction marks.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .trim();
  return { code, wrongLayout: ARABIC_LETTER.test(code) };
}

/** Exact line amount: prices have two decimals, so whole cents never round. */
export function lineAmount(units: number, unitCost: number) {
  return (units * Math.round(unitCost * 100)) / 100;
}

/**
 * A rule answered by the database is final; anything else may not have arrived
 * or may pass later. The SQLSTATE decides before the HTTP status, because
 * PostgREST answers some rule errors (class 55) with status 500.
 */
export function isRetryableScanError(error: unknown) {
  const { code, status } = (error ?? {}) as { code?: unknown; status?: unknown };
  // An expired session never reached the rules: keep the scan until sign-in is renewed.
  if (status === 401 || status === 408 || status === 429) return true;
  if (typeof code === "string" && code !== "")
    // Connection, resources, shutdown/timeout, deadlock, lock wait; API connection or token.
    return /^(08|53|57|40)...$|^55P03$|^PGRST[03]/.test(code);
  return !(typeof status === "number" && status >= 400 && status < 500);
}

const MESSAGES: Record<string, [string, string]> = {
  dashboard_staff_required: ["Sign in again to continue.", "سجّل الدخول من جديد للمتابعة."],
  dashboard_admin_required: ["Only an admin can do this.", "هذا الإجراء للمدير فقط."],
  purchase_order_not_found: ["Purchase order not found.", "طلب الشراء غير موجود."],
  purchase_order_not_open: [
    "This purchase order is not open for receiving.",
    "طلب الشراء غير مفتوح للاستلام.",
  ],
  receiving_draft_exists: [
    "This order already has a receiving draft. Approve or void it first.",
    "يوجد مسودة استلام لهذا الطلب. اعتمدها أو ألغها أولاً.",
  ],
  scan_line_mismatch: ["That code belongs to another product.", "هذا الكود لمنتج آخر."],
  scan_quantity_invalid: ["Quantity must be 1 to 10,000.", "الكمية يجب أن تكون بين 1 و10,000."],
  scan_code_too_long: ["This code is too long.", "الكود طويل جداً."],
  scan_locked: ["This scan is already part of a receipt.", "هذه القراءة أصبحت ضمن إيصال استلام."],
  scan_count_exceeds_remaining: [
    "Some of this stock was received another way. Undo the extra scans, then continue.",
    "جزء من البضاعة استُلم بطريقة أخرى. تراجع عن القراءات الزائدة ثم تابع.",
  ],
  nothing_scanned: ["Scan at least one item first.", "امسح عنصراً واحداً على الأقل."],
  exception_note_required: ["Write what happened to this item.", "اكتب ماذا حصل لهذا العنصر."],
  barcode_in_use: ["This code already belongs to another product.", "هذا الكود مرتبط بمنتج آخر."],
  barcode_units_invalid: [
    "Units per scan must be 1 to 10,000.",
    "عدد القطع بالعبوة يجب أن يكون بين 1 و10,000.",
  ],
  barcode_not_pending: ["This link was already reviewed.", "تمت مراجعة هذا الربط من قبل."],
  store_receivings_supplier_invoice_unique: [
    "This invoice number was already received from this supplier.",
    "رقم الفاتورة مستخدم سابقاً لنفس المورّد.",
  ],
  gift_request_required: ["Try adding the gift again.", "حاول إضافة الهدية من جديد."],
  gift_request_reused: [
    "This gift was already sent. Reload the page.",
    "أُرسلت هذه الهدية من قبل. أعد تحميل الصفحة.",
  ],
  gift_quantity_invalid: ["Quantity must be 1 to 10,000.", "الكمية يجب أن تكون بين 1 و10,000."],
  gift_reason_required: ["Write why you accepted this gift.", "اكتب سبب قبول الهدية."],
  gift_reason_too_long: ["Keep the reason under 500 characters.", "السبب يجب ألا يتجاوز 500 حرف."],
  gift_product_ambiguous: [
    "More than one product uses this code. Scan its own barcode.",
    "أكثر من منتج يستخدم هذا الكود. امسح الباركود الخاص بالمنتج.",
  ],
  gift_product_not_found: [
    "This product is not in the system. Add it to the catalog first.",
    "هذا المنتج غير موجود بالنظام. أضفه للكتالوج أولاً.",
  ],
  gift_product_inactive: [
    "This product is archived or not tracked in stock.",
    "المنتج مؤرشف أو غير متتبّع بالمخزون.",
  ],
  gift_serial_tracked: [
    "Products with IMEI cannot be added as a gift yet. Order them at zero cost instead.",
    "لا يمكن إضافة منتج له IMEI كهدية حالياً. أضفه بطلب شراء بتكلفة صفر.",
  ],
  gift_on_purchase_order: [
    "This product is on the order. Record it as free units on its line.",
    "هذا المنتج ضمن الطلب. سجّله كقطع مجانية على سطره.",
  ],
  gift_not_found: ["This gift was already removed.", "حُذفت هذه الهدية من قبل."],
  receiving_not_found: ["This receipt was not found.", "إيصال الاستلام غير موجود."],
  receiving_not_draft: ["This receipt is no longer a draft.", "هذا الإيصال لم يعد مسودة."],
  "admin approval is required for a price difference above 2%": [
    "The price differs from the order by more than 2%. An admin must approve this receipt.",
    "السعر مختلف عن الطلب بأكثر من 2%. يجب أن يعتمد المدير هذا الاستلام.",
  ],
  "admin approval is required when free units differ from the order": [
    "The free units differ from the order. An admin must approve this receipt.",
    "القطع المجانية مختلفة عن الطلب. يجب أن يعتمد المدير هذا الاستلام.",
  ],
  "admin approval is required for excess delivery": [
    "More units arrived than ordered. An admin must approve this receipt.",
    "الكمية المستلمة أكثر من المطلوب. يجب أن يعتمد المدير هذا الاستلام.",
  ],
  "rejected units need a reason": ["Write why the units were rejected.", "اكتب سبب رفض القطع."],
  "rejection reason must be 500 characters or fewer": [
    "Keep the reason under 500 characters.",
    "السبب يجب ألا يتجاوز 500 حرف.",
  ],
  "free units cannot exceed received units": [
    "Free units cannot be more than the received units.",
    "القطع المجانية لا يمكن أن تتجاوز المستلمة.",
  ],
  "free units must be between zero and the ordered quantity": [
    "Free units cannot be more than the ordered units.",
    "القطع المجانية لا يمكن أن تتجاوز الكمية المطلوبة.",
  ],
  stock_level_invalid: [
    "Enter whole numbers, with the maximum above the minimum.",
    "اكتب أعداداً صحيحة، والحد الأعلى أكبر من الأدنى.",
  ],
  variant_not_found: ["This product was not found.", "المنتج غير موجود."],
  "invoice number is required": ["Enter the supplier invoice number.", "أدخل رقم فاتورة المورّد."],
};

const errorText = (error: unknown) =>
  String((error as { message?: unknown })?.message ?? error ?? "");

/** The explanation of a refusal this app knows, or null. */
export function knownScanError(error: unknown, arabic: boolean) {
  const text = errorText(error);
  const known = Object.keys(MESSAGES).find((key) => text.includes(key));
  return known ? MESSAGES[known][arabic ? 1 : 0] : null;
}

export function scanErrorMessage(error: unknown, arabic: boolean) {
  const known = knownScanError(error, arabic);
  if (known) return known;
  const text = errorText(error);
  if (/PGRST202|schema cache|42883/.test(`${text} ${(error as { code?: string })?.code ?? ""}`))
    return arabic
      ? "ميزة المسح غير مفعّلة على قاعدة البيانات بعد."
      : "Scanning is not enabled on the database yet.";
  return arabic ? "تعذّر إكمال العملية. حاول مرة ثانية." : "That did not work. Try again.";
}

export type QueueSnapshot = { pending: ScanRequest[]; stalled: boolean };

/**
 * Sends scans one at a time in the order they were made. A scan leaves the
 * queue only when the database answered, so a dropped connection or a reload
 * repeats the same requestId and the database counts it once.
 */
export function createScanQueue(options: {
  send: (request: ScanRequest) => Promise<ScanResult>;
  onResult: (result: ScanResult, request: ScanRequest) => void;
  onRefused: (error: unknown, request: ScanRequest) => void;
  onChange: (snapshot: QueueSnapshot) => void;
  initial?: ScanRequest[];
}) {
  let pending = [...(options.initial ?? [])];
  let running = false;
  let stalled = false;
  let closed = false;
  const changed = () => {
    if (!closed) options.onChange({ pending: [...pending], stalled });
  };

  async function run() {
    if (running || closed || !pending.length) return;
    running = true;
    stalled = false;
    changed();
    while (pending.length && !closed) {
      const request = pending[0];
      try {
        const result = await options.send(request);
        if (closed) break;
        pending = pending.slice(1);
        options.onResult(result, request);
      } catch (error) {
        if (closed) break;
        if (isRetryableScanError(error)) {
          stalled = true;
          break;
        }
        pending = pending.slice(1);
        options.onRefused(error, request);
      }
      changed();
    }
    running = false;
    changed();
  }

  return {
    add(request: ScanRequest) {
      pending = [...pending, request];
      changed();
      // While the connection is down, keep collecting; retry() resumes.
      if (!stalled) void run();
    },
    retry: () => void run(),
    close() {
      closed = true;
    },
  };
}
