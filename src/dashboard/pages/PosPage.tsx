import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Link } from "wouter";
import {
  ArrowLeftRight,
  Barcode,
  Expand,
  FileText,
  Loader2,
  LockKeyhole,
  Minus,
  Package,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  ScanLine,
  Search,
  Settings2,
  ShoppingCart,
  Tag,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import DashboardModal from "@/dashboard/components/DashboardModal";
import { BillingPrintRoot, InvoiceDocument } from "@/dashboard/components/billing/InvoiceDocument";
import {
  printBillingDocument,
  type PrintFormat,
} from "@/dashboard/components/billing/billingPrint";
import {
  CashMovementDialog,
  CloseShiftDialog,
  OpenShiftPanel,
} from "@/dashboard/components/billing/ShiftDialogs";
import { ReturnDialog } from "@/dashboard/components/billing/ReturnDialog";
import { TenderEditor } from "@/dashboard/components/billing/TenderEditor";
import "@/dashboard/components/billing/billing.css";
import {
  billingErrorMessage,
  createPosSale,
  getBillingSettings,
  getCurrentShift,
  getInvoice,
  getShiftSummary,
  listInvoices,
  newIdempotencyKey,
  searchPosCatalog,
  type BillingSettings,
  type Invoice,
  type PosCatalogItem,
  type PosShift,
} from "@/dashboard/data/billing";
import { useLanguage } from "@/dashboard/i18n";
import {
  currencyLabel,
  formatMoney,
  formatNumber,
  parseAmount,
} from "@/dashboard/lib/billingFormat";
import {
  addToCart,
  cartIssues,
  computeTotals,
  discountAmount,
  fromUsd,
  lineGross,
  lineNet,
  salePayload,
  setLineQuantity,
  summarizeTenders,
  type PosCartLine,
  type PosTender,
} from "@/dashboard/lib/posCart";
import { readPreference, writePreference } from "@/dashboard/lib/preferenceStorage";

const REGISTER_KEY = "space-call:pos-register";
const CART_KEY = "space-call:pos-cart";
const AUTO_PRINT_KEY = "space-call:pos-auto-print";

type SavedCart = {
  lines: PosCartLine[];
  cartDiscount: number;
  customerName: string;
  customerTaxNumber: string;
  notes: string;
};

function readCart(): SavedCart {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(CART_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedCart>;
      if (Array.isArray(parsed.lines)) {
        return {
          lines: parsed.lines,
          cartDiscount: Number(parsed.cartDiscount) || 0,
          customerName: parsed.customerName ?? "",
          customerTaxNumber: parsed.customerTaxNumber ?? "",
          notes: parsed.notes ?? "",
        };
      }
    }
  } catch {
    // A damaged saved cart is discarded.
  }
  return { lines: [], cartDiscount: 0, customerName: "", customerTaxNumber: "", notes: "" };
}

function toCartItem(item: PosCatalogItem, lang: "en" | "ar") {
  return {
    variantId: item.variantId,
    productId: item.productId,
    title: lang === "ar" && item.titleAr ? item.titleAr : item.title,
    variantTitle: item.variantTitle && item.variantTitle !== "Default" ? item.variantTitle : "",
    sku: item.sku ?? "",
    imageUrl: item.imageUrl ?? "",
    unitPrice: item.price,
    serialTracking: item.serialTracking,
    stock: item.stock,
    trackInventory: item.trackInventory,
    allowBackorder: item.allowBackorder,
  };
}

function isExactCode(item: PosCatalogItem, query: string) {
  const q = query.trim().toLowerCase();
  return (
    Boolean(item.matchedSerial) ||
    item.barcode?.toLowerCase() === q ||
    item.sku?.toLowerCase() === q
  );
}

export default function PosPage() {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);

  const [settings, setSettings] = useState<BillingSettings | null>(null);
  const [shift, setShift] = useState<PosShift | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [registerLabel, setRegisterLabel] = useState(() => readPreference(REGISTER_KEY) || "Main");

  const initialCart = useMemo(readCart, []);
  const [lines, setLines] = useState<PosCartLine[]>(initialCart.lines);
  const [cartDiscount, setCartDiscount] = useState(initialCart.cartDiscount);
  const [customerName, setCustomerName] = useState(initialCart.customerName);
  const [customerTaxNumber, setCustomerTaxNumber] = useState(initialCart.customerTaxNumber);
  const [notes, setNotes] = useState(initialCart.notes);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PosCatalogItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [activeResult, setActiveResult] = useState(0);
  const scanRef = useRef<HTMLInputElement>(null);
  const searchSeq = useRef(0);

  const [dialog, setDialog] = useState<
    | null
    | { kind: "checkout" }
    | { kind: "receipt"; invoice: Invoice }
    | { kind: "discount"; variantId: string | null }
    | { kind: "cash" }
    | { kind: "close" }
    | { kind: "return-lookup" }
    | { kind: "return"; invoice: Invoice }
  >(null);
  const [autoPrint, setAutoPrint] = useState(() => readPreference(AUTO_PRINT_KEY) === "1");

  const focusScan = useCallback(
    () => window.requestAnimationFrame(() => scanRef.current?.focus()),
    [],
  );

  // When a dialog closes it hands focus back to whatever opened it; this runs
  // after that hand-back, so the next scan always lands in the scan field.
  const dialogOpen = dialog !== null;
  useEffect(() => {
    if (!dialogOpen) scanRef.current?.focus();
  }, [dialogOpen]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [nextSettings, nextShift] = await Promise.all([
        getBillingSettings(),
        getCurrentShift(registerLabel),
      ]);
      setSettings(nextSettings);
      setShift(nextShift);
    } catch (error) {
      setLoadError(billingErrorMessage(error, lang));
    } finally {
      setLoading(false);
    }
    // registerLabel is read when the register is (re)opened, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        CART_KEY,
        JSON.stringify({
          lines,
          cartDiscount,
          customerName,
          customerTaxNumber,
          notes,
        } satisfies SavedCart),
      );
    } catch {
      // Storage is optional.
    }
  }, [lines, cartDiscount, customerName, customerTaxNumber, notes]);

  const totals = useMemo(
    () =>
      computeTotals(
        lines,
        cartDiscount,
        settings ?? { taxEnabled: false, taxRate: 0, taxInclusive: false },
      ),
    [lines, cartDiscount, settings],
  );
  const issues = useMemo(
    () =>
      settings ? cartIssues(lines, cartDiscount, settings, { isAdmin: settings.canEdit }) : [],
    [lines, cartDiscount, settings],
  );
  const blocking = issues.filter((issue) => issue.kind !== "empty");
  const needsShift = Boolean(settings?.requireOpenShift) && !shift;
  const canCharge = lines.length > 0 && blocking.length === 0 && !needsShift;

  const addItem = useCallback(
    (item: PosCatalogItem, serial?: string | null) => {
      setLines((current) => {
        const result = addToCart(current, toCartItem(item, lang), serial);
        if (result.error === "duplicate_serial") {
          toast.error(L("This device is already in the cart.", "هذا الجهاز موجود في السلة."));
        }
        return result.lines;
      });
      setQuery("");
      setResults([]);
      focusScan();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang, focusScan],
  );

  // Typing shows suggestions; a scanner (or Enter) adds the exact match.
  useEffect(() => {
    const value = query.trim();
    if (value.length < 2) {
      setResults([]);
      return;
    }
    const seq = ++searchSeq.current;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const found = await searchPosCatalog(value, 12);
        if (seq === searchSeq.current) {
          setResults(found);
          setActiveResult(0);
        }
      } catch {
        // Suggestions are best effort; Enter reports errors.
      } finally {
        if (seq === searchSeq.current) setSearching(false);
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query]);

  const submitScan = async (event: FormEvent) => {
    event.preventDefault();
    const value = query.trim();
    if (!value) return;
    if (
      results.length &&
      results[activeResult] &&
      !isExactCode(results[0], value) &&
      activeResult > 0
    ) {
      addItem(results[activeResult], results[activeResult].matchedSerial);
      return;
    }
    const seq = ++searchSeq.current;
    setSearching(true);
    try {
      const found = await searchPosCatalog(value, 12);
      if (seq !== searchSeq.current) return;
      const exact = found.find((item) => isExactCode(item, value));
      if (exact) {
        addItem(exact, exact.matchedSerial);
      } else if (found.length === 1) {
        addItem(found[0], found[0].matchedSerial);
      } else if (found.length === 0) {
        toast.error(L(`Nothing matches “${value}”.`, `لا يوجد ما يطابق «${value}».`));
        setResults([]);
        scanRef.current?.select();
      } else {
        setResults(found);
        setActiveResult(0);
      }
    } catch (error) {
      toast.error(billingErrorMessage(error, lang));
    } finally {
      if (seq === searchSeq.current) setSearching(false);
    }
  };

  const onScanKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!results.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveResult((index) => Math.min(results.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveResult((index) => Math.max(0, index - 1));
    } else if (event.key === "Escape") {
      setResults([]);
    }
  };

  // Keyboard: F2 scan, F4 discount, F9 pay. Scanners type into the page even
  // when nothing is focused, so stray printable keys go to the scan field.
  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent) => {
      if (dialog) return;
      const target = event.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, select, [contenteditable='true']");
      if (event.key === "F2") {
        event.preventDefault();
        focusScan();
      } else if (event.key === "F9") {
        event.preventDefault();
        if (canCharge) setDialog({ kind: "checkout" });
      } else if (event.key === "F4") {
        event.preventDefault();
        if (lines.length) setDialog({ kind: "discount", variantId: null });
      } else if (
        !typing &&
        event.key.length === 1 &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        scanRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [dialog, canCharge, lines.length, focusScan]);

  const clearCart = () => {
    setLines([]);
    setCartDiscount(0);
    setCustomerName("");
    setCustomerTaxNumber("");
    setNotes("");
    focusScan();
  };

  const refreshShift = useCallback(async () => {
    if (!shift) return;
    try {
      const next = await getShiftSummary(shift.id);
      if (next) setShift(next);
    } catch {
      // The header summary can wait for the next refresh.
    }
  }, [shift]);

  const onSaleComplete = (invoice: Invoice) => {
    clearCart();
    setDialog({ kind: "receipt", invoice });
    void refreshShift();
    if (autoPrint) printBillingDocument("receipt");
  };

  if (loading && !settings) {
    return (
      <div
        role="status"
        className="grid min-h-[360px] place-items-center text-sm text-muted-foreground"
      >
        <span className="flex items-center gap-2">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />{" "}
          {L("Loading register…", "جارٍ تحميل نقطة البيع…")}
        </span>
      </div>
    );
  }

  if (!settings) {
    return (
      <div
        role="alert"
        className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
      >
        <p>{loadError || L("The register could not load.", "تعذّر تحميل نقطة البيع.")}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-3 rounded-lg border border-current px-3 py-1.5 text-xs font-semibold"
        >
          {L("Retry", "إعادة المحاولة")}
        </button>
      </div>
    );
  }

  const secondary = settings.secondaryCurrency;
  const lineIssue = (variantId: string) =>
    issues.filter((issue) => "variantId" in issue && issue.variantId === variantId);

  return (
    <div className="pos-page" data-testid="pos-page">
      <PageHeader
        eyebrow={L("Sales / Register", "المبيعات / الصندوق")}
        title={L("Point of sale", "نقطة البيع")}
        description={
          shift
            ? L(
                `${shift.registerLabel} · shift #${shift.number} · ${shift.salesCount} sales · ${formatMoney(shift.salesTotal)}`,
                `${shift.registerLabel} · وردية #${shift.number} · ${shift.salesCount} مبيعات · ${formatMoney(shift.salesTotal)}`,
              )
            : L("Scan, charge and print in seconds.", "امسح واقبض واطبع خلال ثوانٍ.")
        }
      >
        <span
          className="hidden items-center rounded-lg border border-border px-3 text-xs font-semibold tabular-nums text-muted-foreground sm:inline-flex sm:h-9"
          dir="ltr"
        >
          1 USD = {formatNumber(settings.exchangeRate)} {currencyLabel(secondary)}
        </span>
        <button
          type="button"
          className="dashboard-button"
          onClick={() => setDialog({ kind: "return-lookup" })}
        >
          <RotateCcw className="size-3.5" aria-hidden="true" /> {L("Return", "إرجاع")}
        </button>
        {shift ? (
          <>
            <button
              type="button"
              className="dashboard-button"
              onClick={() => setDialog({ kind: "cash" })}
            >
              <ArrowLeftRight className="size-3.5" aria-hidden="true" />{" "}
              {L("Cash in/out", "إدخال/إخراج")}
            </button>
            <button
              type="button"
              className="dashboard-button"
              onClick={() => void refreshShift().then(() => setDialog({ kind: "close" }))}
            >
              <LockKeyhole className="size-3.5" aria-hidden="true" />{" "}
              {L("Close shift", "إغلاق الوردية")}
            </button>
          </>
        ) : null}
        <Link href="/dashboard/invoices" className="dashboard-button">
          <FileText className="size-3.5" aria-hidden="true" /> {L("Invoices", "الفواتير")}
        </Link>
        {settings.canEdit ? (
          <Link
            href="/dashboard/billing-settings"
            className="dashboard-button"
            aria-label={L("Billing settings", "إعدادات الفوترة")}
          >
            <Settings2 className="size-3.5" aria-hidden="true" />
          </Link>
        ) : null}
        {/* .dashboard-button sets display itself, so the wrapper carries the breakpoint. */}
        <span className="hidden lg:inline-flex">
          <button
            type="button"
            className="dashboard-button"
            aria-label={L("Full screen", "ملء الشاشة")}
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else void document.documentElement.requestFullscreen?.().catch(() => undefined);
            }}
          >
            <Expand className="size-3.5" aria-hidden="true" />
          </button>
        </span>
      </PageHeader>

      {needsShift ? (
        <OpenShiftPanel
          registerLabel={registerLabel}
          onRegisterLabelChange={(value) => {
            setRegisterLabel(value);
            writePreference(REGISTER_KEY, value);
          }}
          settings={settings}
          lang={lang}
          onOpened={(next) => {
            setShift(next);
            focusScan();
          }}
        />
      ) : (
        <div className="pos-shell">
          <section className="grid min-w-0 gap-3" aria-label={L("Cart", "السلة")}>
            <form onSubmit={submitScan} role="search" className="pos-scan relative">
              <ScanLine
                aria-hidden="true"
                className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
              />
              <input
                ref={scanRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onScanKey}
                autoFocus
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint="search"
                aria-label={L(
                  "Scan barcode, IMEI or search products",
                  "امسح الباركود أو IMEI أو ابحث عن منتج",
                )}
                placeholder={L(
                  "Scan barcode, IMEI or type a product name",
                  "امسح الباركود أو IMEI أو اكتب اسم المنتج",
                )}
                className="h-14 w-full rounded-2xl border border-border bg-card pe-24 ps-11 text-foreground shadow-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary/15"
                data-testid="pos-scan"
                role="combobox"
                aria-expanded={results.length > 0}
                aria-controls="pos-results"
                aria-activedescendant={results.length ? `pos-result-${activeResult}` : undefined}
              />
              <span className="absolute end-3 top-1/2 flex -translate-y-1/2 items-center gap-2 text-muted-foreground">
                {searching ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="size-4" aria-hidden="true" />
                )}
                <span className="pos-key hidden lg:inline-grid">F2</span>
              </span>
              {results.length ? (
                <ul
                  id="pos-results"
                  role="listbox"
                  className="absolute inset-x-0 top-[calc(100%+6px)] z-30 max-h-[min(60dvh,420px)] overflow-y-auto rounded-2xl border border-border bg-card p-1.5 shadow-xl"
                >
                  {results.map((item, index) => {
                    const out = item.trackInventory && !item.allowBackorder && item.stock <= 0;
                    return (
                      <li
                        key={`${item.variantId}-${item.matchedSerial ?? ""}`}
                        id={`pos-result-${index}`}
                        role="option"
                        aria-selected={index === activeResult}
                      >
                        <button
                          type="button"
                          disabled={out}
                          onMouseEnter={() => setActiveResult(index)}
                          onClick={() => addItem(item, item.matchedSerial)}
                          className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-start disabled:opacity-50 ${index === activeResult ? "bg-muted" : ""}`}
                        >
                          <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted">
                            {item.imageUrl ? (
                              <img
                                src={item.imageUrl}
                                alt=""
                                className="size-full object-cover"
                                loading="lazy"
                              />
                            ) : (
                              <Barcode
                                className="size-4 text-muted-foreground"
                                aria-hidden="true"
                              />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-foreground">
                              {ar && item.titleAr ? item.titleAr : item.title}
                              {item.variantTitle && item.variantTitle !== "Default"
                                ? ` · ${item.variantTitle}`
                                : ""}
                            </span>
                            <span
                              className="block truncate text-xs text-muted-foreground"
                              dir="ltr"
                            >
                              {[
                                item.sku,
                                item.barcode,
                                item.matchedSerial ? `S/N ${item.matchedSerial}` : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </span>
                          <span className="text-end">
                            <span className="block text-sm font-bold tabular-nums text-foreground">
                              {formatMoney(item.price)}
                            </span>
                            <span
                              className={`block text-[11px] ${out ? "text-rose-600" : "text-muted-foreground"}`}
                            >
                              {item.trackInventory
                                ? `${L("Stock", "المخزون")} ${formatNumber(item.stock)}`
                                : L("Not tracked", "غير متتبع")}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </form>

            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              {lines.length === 0 ? (
                <div className="grid min-h-[280px] place-items-center px-6 py-10 text-center">
                  <div>
                    <ShoppingCart
                      className="mx-auto size-9 text-muted-foreground/50"
                      aria-hidden="true"
                    />
                    <p className="mt-3 text-sm font-semibold text-foreground">
                      {L("The cart is empty", "السلة فارغة")}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {L(
                        "Scan a barcode or IMEI, or search by name.",
                        "امسح باركود أو IMEI، أو ابحث بالاسم.",
                      )}
                    </p>
                  </div>
                </div>
              ) : (
                <ul className="divide-y divide-border" data-testid="pos-cart">
                  {lines.map((line) => {
                    const problems = lineIssue(line.variantId);
                    return (
                      <li key={line.variantId} className="grid gap-2 p-3 sm:p-4">
                        <div className="flex items-start gap-3">
                          <span className="hidden size-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted sm:grid">
                            {line.imageUrl ? (
                              <img src={line.imageUrl} alt="" className="size-full object-cover" />
                            ) : (
                              <Package
                                className="size-5 text-muted-foreground/60"
                                aria-hidden="true"
                              />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-foreground">
                              {line.title}
                              {line.variantTitle ? (
                                <span className="text-muted-foreground">
                                  {" "}
                                  · {line.variantTitle}
                                </span>
                              ) : null}
                            </div>
                            <div className="text-xs tabular-nums text-muted-foreground">
                              {formatMoney(line.unitPrice)}
                              {line.sku ? (
                                <>
                                  {" · "}
                                  <span dir="ltr">{line.sku}</span>
                                </>
                              ) : null}
                              {line.discount > 0 ? (
                                <span className="text-emerald-700 dark:text-emerald-400">
                                  {" "}
                                  · −{formatMoney(line.discount)}
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <div className="text-end">
                            <div className="text-sm font-bold tabular-nums text-foreground">
                              {formatMoney(lineNet(line))}
                            </div>
                            {line.discount > 0 ? (
                              <div className="text-[11px] tabular-nums text-muted-foreground line-through">
                                {formatMoney(lineGross(line))}
                              </div>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={L("Decrease quantity", "إنقاص الكمية")}
                              onClick={() =>
                                setLines((current) =>
                                  setLineQuantity(current, line.variantId, line.quantity - 1),
                                )
                              }
                              className="grid size-10 place-items-center rounded-lg border border-border text-foreground hover:bg-muted"
                            >
                              <Minus className="size-4" />
                            </button>
                            <input
                              aria-label={L("Quantity", "الكمية")}
                              inputMode="numeric"
                              value={line.quantity}
                              onChange={(event) => {
                                const next = Number.parseInt(
                                  event.target.value.replace(/\D/g, "") || "0",
                                  10,
                                );
                                setLines((current) =>
                                  setLineQuantity(current, line.variantId, next || 1),
                                );
                              }}
                              className="h-10 w-14 rounded-lg border border-border bg-card text-center text-sm font-semibold tabular-nums text-foreground"
                              dir="ltr"
                            />
                            <button
                              type="button"
                              aria-label={L("Increase quantity", "زيادة الكمية")}
                              onClick={() =>
                                setLines((current) =>
                                  setLineQuantity(current, line.variantId, line.quantity + 1),
                                )
                              }
                              className="grid size-10 place-items-center rounded-lg border border-border text-foreground hover:bg-muted"
                            >
                              <Plus className="size-4" />
                            </button>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setDialog({ kind: "discount", variantId: line.variantId })
                              }
                              className="flex h-10 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              <Tag className="size-3.5" aria-hidden="true" /> {L("Discount", "خصم")}
                            </button>
                            <button
                              type="button"
                              aria-label={L("Remove item", "حذف الصنف")}
                              onClick={() =>
                                setLines((current) =>
                                  current.filter((entry) => entry.variantId !== line.variantId),
                                )
                              }
                              className="grid size-10 place-items-center rounded-lg text-muted-foreground hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </div>
                        </div>
                        {line.serialTracking ? (
                          <SerialCapture
                            line={line}
                            lang={lang}
                            onAdd={(serial) =>
                              setLines((current) =>
                                current.map((entry) =>
                                  entry.variantId === line.variantId
                                    ? { ...entry, serials: [...entry.serials, serial] }
                                    : entry,
                                ),
                              )
                            }
                            onRemove={(serial) =>
                              setLines((current) =>
                                current.map((entry) =>
                                  entry.variantId === line.variantId
                                    ? {
                                        ...entry,
                                        serials: entry.serials.filter((value) => value !== serial),
                                      }
                                    : entry,
                                ),
                              )
                            }
                          />
                        ) : null}
                        {problems.map((problem) =>
                          problem.kind === "stock" ? (
                            <p
                              key="stock"
                              className="text-xs font-semibold text-rose-600 dark:text-rose-400"
                            >
                              {L(
                                `Only ${problem.available} in stock.`,
                                `المتوفر ${problem.available} فقط.`,
                              )}
                            </p>
                          ) : null,
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          <aside className="pos-side grid gap-3" aria-label={L("Totals", "المجاميع")}>
            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="grid gap-2">
                <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                  {L("Customer (optional)", "الزبون (اختياري)")}
                  <input
                    value={customerName}
                    onChange={(event) => setCustomerName(event.target.value)}
                    maxLength={120}
                    placeholder={L("Walk-in customer", "زبون مباشر")}
                    className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary"
                  />
                </label>
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer py-1 font-medium">
                    {L("Invoice details", "تفاصيل الفاتورة")}
                  </summary>
                  <div className="mt-2 grid gap-2">
                    <input
                      value={customerTaxNumber}
                      onChange={(event) => setCustomerTaxNumber(event.target.value)}
                      maxLength={60}
                      placeholder={L("Customer tax number", "الرقم الضريبي للزبون")}
                      className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary"
                      dir="ltr"
                    />
                    <textarea
                      value={notes}
                      onChange={(event) => setNotes(event.target.value)}
                      maxLength={1000}
                      rows={2}
                      placeholder={L("Note on the invoice", "ملاحظة على الفاتورة")}
                      className="rounded-xl border border-border bg-card p-3 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </div>
                </details>
              </div>

              <dl className="mt-4 grid gap-1.5 border-t border-border pt-4 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">
                    {L("Subtotal", "المجموع الفرعي")} · {formatNumber(totals.itemCount)}{" "}
                    {totals.itemCount === 1 ? L("item", "قطعة") : L("items", "قطعة")}
                  </dt>
                  <dd className="tabular-nums text-foreground">{formatMoney(totals.subtotal)}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt>
                    <button
                      type="button"
                      disabled={!lines.length}
                      onClick={() => setDialog({ kind: "discount", variantId: null })}
                      className="flex items-center gap-1.5 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:no-underline"
                    >
                      {L("Discount", "الخصم")}{" "}
                      <span className="pos-key hidden lg:inline-grid">F4</span>
                    </button>
                  </dt>
                  <dd className="tabular-nums text-emerald-700 dark:text-emerald-400">
                    {totals.discountTotal > 0
                      ? `−${formatMoney(totals.discountTotal)}`
                      : formatMoney(0)}
                  </dd>
                </div>
                {settings.taxEnabled && settings.taxRate > 0 ? (
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">
                      {settings.taxLabel}{" "}
                      {formatNumber(settings.taxRate, settings.taxRate % 1 ? 2 : 0)}%
                      {settings.taxInclusive ? ` (${L("included", "ضمن السعر")})` : ""}
                    </dt>
                    <dd className="tabular-nums text-foreground">{formatMoney(totals.tax)}</dd>
                  </div>
                ) : null}
                <div className="mt-2 flex items-end justify-between border-t border-border pt-3">
                  <dt className="text-base font-semibold text-foreground">
                    {L("Total", "الإجمالي")}
                  </dt>
                  <dd className="text-end">
                    <div
                      className="text-2xl font-bold tabular-nums text-foreground"
                      data-testid="pos-total"
                    >
                      {formatMoney(totals.total)}
                    </div>
                    <div className="text-xs tabular-nums text-muted-foreground">
                      {formatMoney(
                        fromUsd(totals.total, settings.exchangeRate, settings.secondaryRounding),
                        secondary,
                      )}
                    </div>
                  </dd>
                </div>
              </dl>

              {blocking.length ? (
                <ul className="mt-3 grid gap-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                  {blocking.map((issue, index) => (
                    <li key={index}>
                      {issue.kind === "serials"
                        ? L(
                            `Scan ${issue.missing} more serial/IMEI.`,
                            `امسح ${issue.missing} رقم تسلسلي/IMEI إضافي.`,
                          )
                        : issue.kind === "stock"
                          ? L(
                              "Some items are out of stock.",
                              "بعض الأصناف غير متوفرة بالكمية المطلوبة.",
                            )
                          : issue.kind === "discount_limit"
                            ? L(
                                `Discounts above ${issue.limit}% need an admin.`,
                                `الخصم فوق ${issue.limit}% يحتاج موافقة المدير.`,
                              )
                            : L("A discount is not valid.", "أحد الخصومات غير صالح.")}
                    </li>
                  ))}
                </ul>
              ) : null}

              <button
                type="button"
                disabled={!canCharge}
                onClick={() => setDialog({ kind: "checkout" })}
                className="dashboard-button dashboard-button-primary mt-4 h-14 w-full justify-center text-base"
                data-testid="pos-charge"
              >
                <Wallet className="size-5" aria-hidden="true" />
                {L("Charge", "قبض")} {formatMoney(totals.total)}
                <span className="pos-key hidden lg:inline-grid">F9</span>
              </button>
              <div className="mt-2 flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={!lines.length}
                  onClick={clearCart}
                  className="h-10 rounded-lg px-2 text-xs font-semibold text-muted-foreground hover:text-rose-600 disabled:opacity-40"
                >
                  {L("Clear cart", "تفريغ السلة")}
                </button>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={autoPrint}
                    onChange={(event) => {
                      setAutoPrint(event.target.checked);
                      writePreference(AUTO_PRINT_KEY, event.target.checked ? "1" : "0");
                    }}
                  />
                  {L("Print receipt automatically", "اطبع الإيصال تلقائيًا")}
                </label>
              </div>
            </div>
          </aside>

          {lines.length ? (
            <div className="pos-charge-bar">
              <button
                type="button"
                disabled={!canCharge}
                onClick={() => setDialog({ kind: "checkout" })}
                className="dashboard-button dashboard-button-primary h-14 w-full justify-between px-5 text-base shadow-lg"
              >
                <span>
                  {L("Charge", "قبض")} · {formatNumber(totals.itemCount)}{" "}
                  {totals.itemCount === 1 ? L("item", "قطعة") : L("items", "قطعة")}
                </span>
                <span className="tabular-nums">{formatMoney(totals.total)}</span>
              </button>
            </div>
          ) : null}
        </div>
      )}

      {dialog?.kind === "discount" ? (
        <DiscountDialog
          lang={lang}
          base={
            dialog.variantId
              ? lineGross(
                  lines.find((line) => line.variantId === dialog.variantId) ?? {
                    unitPrice: 0,
                    quantity: 0,
                  },
                )
              : Math.max(0, totals.subtotal - totals.lineDiscounts)
          }
          current={
            dialog.variantId
              ? (lines.find((line) => line.variantId === dialog.variantId)?.discount ?? 0)
              : cartDiscount
          }
          limit={settings.canEdit ? null : settings.maxCashierDiscountPercent}
          onClose={() => {
            setDialog(null);
            focusScan();
          }}
          onApply={(amount) => {
            if (dialog.variantId) {
              setLines((current) =>
                current.map((line) =>
                  line.variantId === dialog.variantId ? { ...line, discount: amount } : line,
                ),
              );
            } else {
              setCartDiscount(amount);
            }
            setDialog(null);
            focusScan();
          }}
        />
      ) : null}

      {dialog?.kind === "checkout" ? (
        <CheckoutDialog
          lang={lang}
          settings={settings}
          total={totals.total}
          onClose={() => {
            setDialog(null);
            focusScan();
          }}
          buildPayload={(tenders, changeCurrency, idempotencyKey) =>
            salePayload({
              idempotencyKey,
              shiftId: shift?.id ?? null,
              lines,
              cartDiscount,
              total: totals.total,
              tenders,
              changeCurrency,
              customerName,
              customerTaxNumber,
              notes,
            })
          }
          onDone={onSaleComplete}
          onPricingChanged={() => void load()}
        />
      ) : null}

      {dialog?.kind === "receipt" ? (
        <ReceiptDialog
          invoice={dialog.invoice}
          settings={settings}
          lang={lang}
          onClose={() => {
            setDialog(null);
            focusScan();
          }}
        />
      ) : null}

      {dialog?.kind === "cash" && shift ? (
        <CashMovementDialog
          shift={shift}
          settings={settings}
          lang={lang}
          onClose={() => setDialog(null)}
          onSaved={(next) => {
            setShift(next);
            setDialog(null);
          }}
        />
      ) : null}

      {dialog?.kind === "close" && shift ? (
        <CloseShiftDialog
          shift={shift}
          settings={settings}
          lang={lang}
          onClose={() => setDialog(null)}
          onClosed={() => {
            setShift(null);
            setDialog(null);
          }}
        />
      ) : null}

      {dialog?.kind === "return-lookup" ? (
        <ReturnLookupDialog
          lang={lang}
          onClose={() => setDialog(null)}
          onFound={(invoice) => setDialog({ kind: "return", invoice })}
        />
      ) : null}

      {dialog?.kind === "return" ? (
        <ReturnDialog
          invoice={dialog.invoice}
          settings={settings}
          shiftId={shift?.id ?? null}
          lang={lang}
          onClose={() => setDialog(null)}
          onDone={(note) => {
            setDialog({ kind: "receipt", invoice: note });
            void refreshShift();
          }}
        />
      ) : null}
    </div>
  );
}

function SerialCapture({
  line,
  lang,
  onAdd,
  onRemove,
}: {
  line: PosCartLine;
  lang: "en" | "ar";
  onAdd: (serial: string) => void;
  onRemove: (serial: string) => void;
}) {
  const ar = lang === "ar";
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const missing = line.quantity - line.serials.length;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const code = value.trim();
    if (!code) return;
    if (line.serials.some((serial) => serial.toLowerCase() === code.toLowerCase())) {
      toast.error(ar ? "هذا الجهاز موجود في السلة." : "This device is already in the cart.");
      return;
    }
    setBusy(true);
    try {
      const found = await searchPosCatalog(code, 5);
      const match = found.find((item) => item.variantId === line.variantId && item.matchedSerial);
      if (!match?.matchedSerial) {
        toast.error(
          ar
            ? "هذا الرقم غير متوفر في المخزون لهذا المنتج."
            : "That serial/IMEI is not in stock for this product.",
        );
        return;
      }
      onAdd(match.matchedSerial);
      setValue("");
    } catch (error) {
      toast.error(billingErrorMessage(error, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-2 rounded-xl bg-muted/50 p-2.5">
      {line.serials.length ? (
        <div className="flex flex-wrap gap-1.5">
          {line.serials.map((serial) => (
            <span
              key={serial}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-card ps-2 text-xs font-semibold text-foreground"
              dir="ltr"
            >
              {serial}
              <button
                type="button"
                aria-label={ar ? `إزالة ${serial}` : `Remove ${serial}`}
                onClick={() => onRemove(serial)}
                className="grid size-8 place-items-center text-muted-foreground hover:text-rose-600"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {missing > 0 ? (
        <form onSubmit={submit} className="flex gap-2">
          <input
            value={value}
            onChange={(event) => setValue(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder={ar ? `امسح ${missing} رقم تسلسلي / IMEI` : `Scan ${missing} serial / IMEI`}
            className="h-10 min-w-0 flex-1 rounded-lg border border-amber-300 bg-card px-3 text-sm text-foreground outline-none focus:border-primary dark:border-amber-700"
            dir="ltr"
          />
          <button type="submit" disabled={busy || !value.trim()} className="dashboard-button h-10">
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : ar ? (
              "تحقق"
            ) : (
              "Check"
            )}
          </button>
        </form>
      ) : null}
    </div>
  );
}

function DiscountDialog({
  lang,
  base,
  current,
  limit,
  onClose,
  onApply,
}: {
  lang: "en" | "ar";
  base: number;
  current: number;
  limit: number | null;
  onClose: () => void;
  onApply: (amount: number) => void;
}) {
  const ar = lang === "ar";
  const [mode, setMode] = useState<"percent" | "amount">("percent");
  const [value, setValue] = useState(current > 0 ? String(current) : "");
  useEffect(() => {
    if (current > 0) setMode("amount");
  }, [current]);
  const amount = discountAmount(base, parseAmount(value || "0"), mode);
  const percent = base > 0 ? (amount / base) * 100 : 0;

  return (
    <DashboardModal
      title={ar ? "خصم" : "Discount"}
      subtitle={
        limit === null
          ? ar
            ? `على ${formatMoney(base)}`
            : `On ${formatMoney(base)}`
          : ar
            ? `على ${formatMoney(base)} · الحد للكاشير ${limit}%`
            : `On ${formatMoney(base)} · cashier limit ${limit}%`
      }
      onClose={onClose}
    >
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          onApply(amount);
        }}
      >
        <div role="radiogroup" className="grid grid-cols-2 gap-2">
          {(["percent", "amount"] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={mode === option}
              onClick={() => setMode(option)}
              className={`h-11 rounded-xl border text-sm font-semibold ${mode === option ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground"}`}
            >
              {option === "percent" ? "%" : "USD"}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {[5, 10, 15, 20].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setMode("percent");
                setValue(String(preset));
              }}
              className="h-10 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-muted"
            >
              {preset}%
            </button>
          ))}
        </div>
        <input
          inputMode="decimal"
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="h-12 rounded-xl border border-border bg-card px-3 text-lg font-semibold tabular-nums text-foreground outline-none focus:border-primary"
          dir="ltr"
          aria-label={ar ? "قيمة الخصم" : "Discount value"}
        />
        <p
          className={`text-sm ${limit !== null && percent > limit + 0.001 ? "text-rose-600" : "text-muted-foreground"}`}
        >
          {ar ? "الخصم" : "Discount"}:{" "}
          <strong className="tabular-nums">{formatMoney(amount)}</strong> (
          {formatNumber(percent, 1)}%)
        </p>
        <div className="flex justify-between gap-2">
          <button type="button" onClick={() => onApply(0)} className="dashboard-button h-11">
            {ar ? "إزالة الخصم" : "Remove discount"}
          </button>
          <button type="submit" className="dashboard-button dashboard-button-primary h-11">
            {ar ? "تطبيق" : "Apply"}
          </button>
        </div>
      </form>
    </DashboardModal>
  );
}

function CheckoutDialog({
  lang,
  settings,
  total,
  onClose,
  buildPayload,
  onDone,
  onPricingChanged,
}: {
  lang: "en" | "ar";
  settings: BillingSettings;
  total: number;
  onClose: () => void;
  buildPayload: (
    tenders: PosTender[],
    changeCurrency: string,
    key: string,
  ) => Record<string, unknown>;
  onDone: (invoice: Invoice) => void;
  onPricingChanged: () => void;
}) {
  const ar = lang === "ar";
  const [tenders, setTenders] = useState<PosTender[]>([]);
  const [changeCurrency, setChangeCurrency] = useState("USD");
  const [busy, setBusy] = useState(false);
  // One key per checkout: retrying after a lost response never charges twice.
  const keyRef = useRef(newIdempotencyKey("pos"));
  const summary = summarizeTenders(tenders, total, settings);
  const ready = summary.complete && (total === 0 || tenders.length > 0);

  const complete = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      const invoice = await createPosSale(buildPayload(tenders, changeCurrency, keyRef.current));
      onDone(invoice);
    } catch (error) {
      const message = billingErrorMessage(error, lang);
      toast.error(message);
      if (/pricing_changed/.test(String((error as Error)?.message))) {
        onPricingChanged();
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <DashboardModal
      title={ar ? "الدفع" : "Payment"}
      subtitle=""
      onClose={busy ? () => undefined : onClose}
      size="lg"
    >
      <div
        className="grid gap-4"
        onKeyDown={(event) => {
          if (event.key === "F9" || (event.key === "Enter" && (event.ctrlKey || event.metaKey))) {
            event.preventDefault();
            void complete();
          }
        }}
      >
        <TenderEditor
          amountDue={total}
          settings={settings}
          tenders={tenders}
          onChange={setTenders}
          mode="sale"
          lang={lang}
        />
        {summary.change > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3">
            <span className="text-sm font-medium text-foreground">
              {ar ? "أعطِ الباقي بـ" : "Give change in"}
            </span>
            <div role="radiogroup" className="flex gap-2">
              {["USD", settings.secondaryCurrency].map((currency) => (
                <button
                  key={currency}
                  type="button"
                  role="radio"
                  aria-checked={changeCurrency === currency}
                  onClick={() => setChangeCurrency(currency)}
                  className={`h-10 rounded-lg border px-3 text-sm font-semibold tabular-nums ${changeCurrency === currency ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground"}`}
                >
                  {currency === "USD"
                    ? formatMoney(summary.change)
                    : formatMoney(
                        fromUsd(summary.change, settings.exchangeRate, settings.secondaryRounding),
                        currency,
                      )}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <button
          type="button"
          disabled={!ready || busy}
          onClick={() => void complete()}
          className="dashboard-button dashboard-button-primary h-14 justify-center text-base"
          data-testid="pos-complete"
        >
          {busy ? (
            <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          ) : (
            <Receipt className="size-5" aria-hidden="true" />
          )}
          {ar ? "إتمام البيع" : "Complete sale"}
          <span className="pos-key hidden lg:inline-grid">F9</span>
        </button>
      </div>
    </DashboardModal>
  );
}

export function ReceiptDialog({
  invoice,
  settings,
  lang,
  onClose,
}: {
  invoice: Invoice;
  settings: BillingSettings;
  lang: "en" | "ar";
  onClose: () => void;
}) {
  const ar = lang === "ar";
  const [docLang, setDocLang] = useState<"en" | "ar">(lang);
  const [format, setFormat] = useState<PrintFormat>("receipt");
  const change = invoice.payments.find((payment) => payment.kind === "change");
  const doneRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    doneRef.current?.focus();
  }, []);

  return (
    <DashboardModal
      title={
        invoice.kind === "credit_note"
          ? ar
            ? "صدر إشعار دائن"
            : "Credit note issued"
          : ar
            ? "تمت عملية البيع"
            : "Sale complete"
      }
      subtitle={invoice.number}
      onClose={onClose}
      size="lg"
    >
      {change ? (
        <div
          className="mb-4 rounded-xl bg-emerald-50 p-4 text-center dark:bg-emerald-950/40"
          role="status"
        >
          <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            {ar ? "الباقي للزبون" : "Change due"}
          </div>
          <div
            className="text-3xl font-bold tabular-nums text-emerald-900 dark:text-emerald-200"
            data-testid="receipt-change"
          >
            {formatMoney(change.amount, change.currency)}
          </div>
        </div>
      ) : null}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div
          role="radiogroup"
          aria-label={ar ? "الشكل" : "Format"}
          className="flex gap-1 rounded-lg border border-border p-1"
        >
          {(["receipt", "a4"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={format === value}
              onClick={() => setFormat(value)}
              className={`h-9 rounded-md px-3 text-xs font-semibold ${format === value ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
            >
              {value === "receipt" ? (ar ? "إيصال 80mm" : "Receipt 80mm") : "A4"}
            </button>
          ))}
        </div>
        <div
          role="radiogroup"
          aria-label={ar ? "لغة المستند" : "Document language"}
          className="flex gap-1 rounded-lg border border-border p-1"
        >
          {(["ar", "en"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={docLang === value}
              onClick={() => setDocLang(value)}
              className={`h-9 rounded-md px-3 text-xs font-semibold ${docLang === value ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
            >
              {value === "ar" ? "عربي" : "English"}
            </button>
          ))}
        </div>
      </div>
      <div className="billing-preview">
        <InvoiceDocument invoice={invoice} settings={settings} format={format} lang={docLang} />
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Link href={`/dashboard/invoices/${invoice.id}`} className="dashboard-button h-11">
          <FileText className="size-4" aria-hidden="true" /> {ar ? "فتح الفاتورة" : "Open invoice"}
        </Link>
        <button
          type="button"
          className="dashboard-button h-11"
          onClick={() => printBillingDocument(format)}
        >
          <Printer className="size-4" aria-hidden="true" /> {ar ? "طباعة" : "Print"}
        </button>
        <button
          ref={doneRef}
          type="button"
          className="dashboard-button dashboard-button-primary h-11"
          onClick={onClose}
        >
          {ar ? "بيع جديد" : "New sale"}
        </button>
      </div>
      <BillingPrintRoot>
        <InvoiceDocument invoice={invoice} settings={settings} format={format} lang={docLang} />
      </BillingPrintRoot>
    </DashboardModal>
  );
}

function ReturnLookupDialog({
  lang,
  onClose,
  onFound,
}: {
  lang: "en" | "ar";
  onClose: () => void;
  onFound: (invoice: Invoice) => void;
}) {
  const ar = lang === "ar";
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [matches, setMatches] = useState<
    { id: string; number: string; customerName: string; total: number; issuedAt: string }[]
  >([]);

  const open = async (id: string) => {
    setBusy(true);
    try {
      const invoice = await getInvoice(id);
      if (!invoice) throw new Error(ar ? "الفاتورة غير موجودة." : "Invoice not found.");
      if (invoice.kind !== "invoice" || !["paid", "partial"].includes(invoice.status)) {
        toast.error(ar ? "لا يمكن إرجاع هذه الفاتورة." : "This invoice cannot be returned.");
        return;
      }
      onFound(invoice);
    } catch (error) {
      toast.error(billingErrorMessage(error, lang));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim()) return;
    setBusy(true);
    try {
      const list = await listInvoices({ search: value, kind: "invoice", limit: 10 });
      const exact = list.rows.find(
        (row) => row.number.toLowerCase() === value.trim().toLowerCase(),
      );
      if (exact) {
        await open(exact.id);
        return;
      }
      setMatches(list.rows);
      if (!list.rows.length) toast.error(ar ? "لا توجد فاتورة مطابقة." : "No matching invoice.");
    } catch (error) {
      toast.error(billingErrorMessage(error, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DashboardModal
      title={ar ? "إرجاع" : "Return"}
      subtitle={
        ar
          ? "امسح رقم الفاتورة من الإيصال أو ابحث باسم الزبون."
          : "Scan the invoice number on the receipt or search by customer."
      }
      onClose={onClose}
    >
      <form onSubmit={submit} className="flex gap-2">
        <input
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="INV-000123"
          className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary"
          dir="ltr"
        />
        <button
          type="submit"
          disabled={busy}
          className="dashboard-button dashboard-button-primary h-11"
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : ar ? (
            "بحث"
          ) : (
            "Find"
          )}
        </button>
      </form>
      {matches.length ? (
        <ul className="mt-4 divide-y divide-border rounded-xl border border-border">
          {matches.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                onClick={() => void open(row.id)}
                className="flex w-full items-center justify-between gap-3 px-3 py-3 text-start text-sm hover:bg-muted"
              >
                <span>
                  <span className="font-semibold text-foreground" dir="ltr">
                    {row.number}
                  </span>
                  <span className="text-muted-foreground"> · {row.customerName}</span>
                </span>
                <span className="font-semibold tabular-nums text-foreground">
                  {formatMoney(row.total)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </DashboardModal>
  );
}
