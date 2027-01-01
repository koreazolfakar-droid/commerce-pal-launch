import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  ArrowLeftRight,
  ClipboardList,
  Expand,
  House,
  Info,
  Keyboard,
  Loader2,
  LockKeyhole,
  ReceiptText,
  RotateCcw,
  ScanLine,
  Search,
  Settings2,
} from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import Dialog from "@/dashboard/components/page/Dialog";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import Pill from "@/dashboard/components/page/Pill";
import Thumb from "@/dashboard/components/page/Thumb";
import { printBillingDocument } from "@/dashboard/components/billing/billingPrint";
import {
  CashMovementDialog,
  CloseShiftDialog,
  OpenShiftPanel,
  ShiftDetailsDialog,
} from "@/dashboard/components/billing/ShiftDialogs";
import { ReturnDialog } from "@/dashboard/components/billing/ReturnDialog";
import {
  CustomerDialog,
  ReturnLookupDialog,
  ScanDialog,
  VariantDialog,
} from "@/dashboard/components/pos/PickDialogs";
import ProductGrid from "@/dashboard/components/pos/ProductGrid";
import {
  CheckoutDialog,
  DiscountDialog,
  ReceiptDialog,
} from "@/dashboard/components/pos/SaleDialogs";
import { Ticket, type PosPayMethod } from "@/dashboard/components/pos/Ticket";
import "@/dashboard/components/billing/billing.css";
import "@/dashboard/styles/pos.css";
import {
  billingErrorMessage,
  getBillingSettings,
  getCurrentShift,
  getShiftSummary,
  searchPosCatalog,
  type BillingSettings,
  type Invoice,
  type PosCatalogItem,
  type PosShift,
} from "@/dashboard/data/billing";
import {
  loadPosBrowse,
  posItemIsOut,
  type PosBrowse,
  type PosBrowseProduct,
} from "@/dashboard/data/posCatalog";
import { useMediaQuery } from "@/dashboard/hooks/useMediaQuery";
import { useLanguage } from "@/dashboard/i18n";
import { formatMoney } from "@/dashboard/lib/billingFormat";
import {
  addToCart,
  cartIssues,
  computeTotals,
  lineGross,
  roundMoney,
  salePayload,
  type PosCartLine,
} from "@/dashboard/lib/posCart";
import { blockingText, piecesLabel, stockLabel } from "@/dashboard/lib/posText";
import { readPreference, writePreference } from "@/dashboard/lib/preferenceStorage";
import { shownVariantTitle } from "@/dashboard/lib/variantTitle";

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
    variantTitle: shownVariantTitle(item.variantTitle),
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

/** "9:02 ص", with the day when the shift was not opened today. */
function openedLabel(value: string, lang: "en" | "ar") {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const today = date.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-LB-u-nu-latn" : "en-US", {
    hour: "numeric",
    minute: "2-digit",
    ...(today ? {} : { day: "numeric", month: "short" }),
  }).format(date);
}

/** Cart lines with the prices and stock the store has now; quantities stay. */
function refreshedLines(lines: PosCartLine[], browse: PosBrowse) {
  const now = new Map(
    browse.products.flatMap((product) =>
      product.items.map((item) => [item.variantId, item] as const),
    ),
  );
  return lines.map((line) => {
    const item = now.get(line.variantId);
    if (!item) return line;
    return {
      ...line,
      unitPrice: item.price,
      stock: item.stock,
      trackInventory: item.trackInventory,
      allowBackorder: item.allowBackorder,
      discount: Math.min(line.discount, roundMoney(item.price * line.quantity)),
    };
  });
}

type PosDialog =
  | { kind: "checkout"; method: PosPayMethod }
  | { kind: "receipt"; invoice: Invoice }
  | { kind: "discount"; variantId: string | null }
  | { kind: "variant"; product: PosBrowseProduct }
  | { kind: "return"; invoice: Invoice }
  | {
      kind: "cash" | "close" | "customer" | "return-lookup" | "scan" | "shift" | "shortcuts";
    };

export default function PosPage() {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const desktop = useMediaQuery("(min-width: 1024px)");
  // From here the cart sits beside the products; below it opens from the bar.
  const beside = useMediaQuery("(min-width: 768px)");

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
  // The cart as it is this moment: two quick scans must both see the first one.
  const linesRef = useRef(lines);
  const changeLines = useCallback((change: (current: PosCartLine[]) => PosCartLine[]) => {
    linesRef.current = change(linesRef.current);
    setLines(linesRef.current);
  }, []);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PosCatalogItem[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [codesInFlight, setCodesInFlight] = useState(0);
  const [activeResult, setActiveResult] = useState(0);
  const scanRef = useRef<HTMLInputElement>(null);
  const queryRef = useRef(query);
  queryRef.current = query;
  const searchSeq = useRef(0);
  const scanQueue = useRef<Promise<void>>(Promise.resolve());

  const [dialog, setDialog] = useState<PosDialog | null>(null);
  const [cartSheet, setCartSheet] = useState(false);
  const cartOpen = cartSheet && !beside;
  const [added, setAdded] = useState<{ variantId: string } | null>(null);
  const [lastScan, setLastScan] = useState("");
  const [autoPrint, setAutoPrint] = useState(() => readPreference(AUTO_PRINT_KEY) === "1");

  const browse = useQuery({
    queryKey: ["pos-browse"],
    queryFn: loadPosBrowse,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    retry: 1,
  });
  const { refetch: refetchBrowse } = browse;

  // The next scan always lands in the scan field, except behind an open dialog
  // and on touch screens, where it would bring up the on-screen keyboard: there
  // a scanner's first key finds the field by itself (see the key handler).
  const covered = useRef(false);
  covered.current = dialog !== null || cartOpen;
  const focusScan = useCallback((force = false) => {
    window.requestAnimationFrame(() => {
      if (covered.current) return;
      if (!force && window.matchMedia("(pointer: coarse)").matches) return;
      scanRef.current?.focus({ preventScroll: true });
    });
  }, []);

  // When a dialog closes it hands focus back to whatever opened it; this runs
  // after that hand-back.
  const isCovered = covered.current;
  useEffect(() => {
    if (!isCovered) focusScan();
  }, [isCovered, focusScan]);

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
      const entry = toCartItem(item, lang);
      const result = addToCart(linesRef.current, entry, serial);
      if (result.error === "duplicate_serial") {
        toast.error(
          lang === "ar" ? "هذا الجهاز موجود في السلة." : "This device is already in the cart.",
        );
      } else {
        changeLines(() => result.lines);
        setAdded({ variantId: item.variantId });
        setLastScan([entry.title, entry.variantTitle, serial].filter(Boolean).join(" · "));
      }
      focusScan();
    },
    [lang, changeLines, focusScan],
  );
  const clearSearch = () => {
    setQuery("");
    setResults([]);
  };

  // Typing shows suggestions; a scanner (or Enter) adds the exact match.
  useEffect(() => {
    const value = query.trim();
    const seq = ++searchSeq.current;
    if (value.length < 2) {
      setResults([]);
      setSuggesting(false);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSuggesting(true);
      try {
        const found = await searchPosCatalog(value, 12);
        if (seq === searchSeq.current) {
          setResults(found);
          setActiveResult(0);
        }
      } catch {
        // Suggestions are best effort; Enter reports errors.
      } finally {
        if (seq === searchSeq.current) setSuggesting(false);
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query]);

  const lookUpCode = async (value: string) => {
    // What was typed comes back when it needs another look, unless the next
    // code is already being typed.
    const giveBack = (found: PosCatalogItem[]) => {
      if (queryRef.current || covered.current) return;
      setQuery(value);
      setResults(found);
      setActiveResult(0);
      window.requestAnimationFrame(() => {
        if (document.activeElement === scanRef.current && !found.length) scanRef.current?.select();
      });
    };
    try {
      const found = await searchPosCatalog(value, 12);
      const match =
        found.find((item) => isExactCode(item, value)) ?? (found.length === 1 ? found[0] : null);
      if (match) {
        addItem(match, match.matchedSerial);
      } else {
        if (found.length === 0) {
          const message = L(`Nothing matches “${value}”.`, `لا يوجد ما يطابق «${value}».`);
          toast.error(message);
          setLastScan(message);
        }
        giveBack(found);
      }
    } catch (error) {
      toast.error(billingErrorMessage(error, lang));
      giveBack([]);
    }
  };
  /** Codes go in one after the other, so a fast scanner loses none. */
  const scanCode = (value: string) => {
    setCodesInFlight((count) => count + 1);
    scanQueue.current = scanQueue.current
      .then(() => lookUpCode(value))
      .finally(() => setCodesInFlight((count) => count - 1));
  };

  const submitScan = (event: FormEvent) => {
    event.preventDefault();
    const value = query.trim();
    if (!value) return;
    const picked = results[activeResult];
    clearSearch();
    if (picked && activeResult > 0 && !isExactCode(results[0], value) && !posItemIsOut(picked)) {
      addItem(picked, picked.matchedSerial);
      return;
    }
    scanCode(value);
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

  const pickProduct = useCallback(
    (product: PosBrowseProduct) => {
      if (product.items.every(posItemIsOut)) {
        toast.error(lang === "ar" ? "نفد هالصنف من المخزون." : "This product is out of stock.");
        focusScan();
        return;
      }
      if (product.items.length > 1) setDialog({ kind: "variant", product });
      else addItem(product.items[0]);
    },
    [addItem, focusScan, lang],
  );

  // Keyboard: F2 scan, F4 discount, F9 pay. Scanners type into the page even
  // when nothing is focused, so stray printable keys go to the scan field.
  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent) => {
      if (dialog || cartOpen || needsShift) return;
      const target = event.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, select, [contenteditable='true']");
      // Space presses the focused button or tile; it is not the start of a code.
      const pressing = event.key === " " && target?.closest("button, a, summary");
      if (event.key === "F2") {
        event.preventDefault();
        focusScan(true);
      } else if (event.key === "F9") {
        event.preventDefault();
        if (canCharge && !event.repeat) setDialog({ kind: "checkout", method: "cash-usd" });
      } else if (event.key === "F4") {
        event.preventDefault();
        if (lines.length) setDialog({ kind: "discount", variantId: null });
      } else if (
        !typing &&
        !pressing &&
        event.key.length === 1 &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        scanRef.current?.focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [dialog, cartOpen, needsShift, canCharge, lines.length, focusScan]);

  const fillCart = (cart: SavedCart) => {
    changeLines(() => cart.lines);
    setCartDiscount(cart.cartDiscount);
    setCustomerName(cart.customerName);
    setCustomerTaxNumber(cart.customerTaxNumber);
    setNotes(cart.notes);
    focusScan();
  };
  const clearCart = () =>
    fillCart({ lines: [], cartDiscount: 0, customerName: "", customerTaxNumber: "", notes: "" });
  const emptyCart = () => {
    const before = { lines, cartDiscount, customerName, customerTaxNumber, notes };
    clearCart();
    setCartSheet(false);
    toast.success(L("Cart cleared.", "تفضّت السلة."), {
      action: {
        label: L("Undo", "تراجع"),
        // Only into a cart that is still empty: a new sale is never overwritten.
        onClick: () => {
          if (!linesRef.current.length) fillCart(before);
        },
      },
    });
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
    setCartSheet(false);
    setDialog({ kind: "receipt", invoice });
    void refreshShift();
    void refetchBrowse();
    if (autoPrint) printBillingDocument("receipt");
  };
  /** The sale was refused because a price or the tax changed: show the cart as it costs now. */
  const onPricingChanged = () => {
    void load();
    void refetchBrowse().then(({ data }) => {
      if (data) changeLines((current) => refreshedLines(current, data));
    });
  };

  if (loading && !settings) {
    return (
      <div className="sc-page sc-pos" data-testid="pos-loading">
        <div role="status" className="grid gap-3.5" aria-live="polite">
          <span className="sr-only">{L("Loading register…", "جارٍ تحميل نقطة البيع…")}</span>
          <span className="sc-pos-ghost" style={{ height: 32, maxWidth: "18rem" }} />
          <div className="sc-pos-shell">
            <div className="grid content-start gap-3">
              <span className="sc-pos-ghost" style={{ height: 46 }} />
              <span className="sc-pos-ghost" style={{ height: "20rem" }} />
            </div>
            <span className="sc-pos-ghost sc-pos-ticket" style={{ height: "26rem" }} />
          </div>
        </div>
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="sc-page sc-pos">
        <div role="alert" className="sc-box sc-empty">
          <p className="sc-strong">{L("The register could not load.", "تعذّر تحميل نقطة البيع.")}</p>
          {loadError ? <p>{loadError}</p> : null}
          <button type="button" onClick={() => void load()} className="sc-btn">
            <RotateCcw aria-hidden="true" /> {L("Retry", "إعادة المحاولة")}
          </button>
        </div>
      </div>
    );
  }

  const pieces = piecesLabel(totals.itemCount, lang);
  const closeDialog = () => setDialog(null);
  const openCamera = () => {
    setLastScan("");
    setDialog({ kind: "scan" });
  };
  const closeShift = () => void refreshShift().then(() => setDialog({ kind: "close" }));
  const clearButton = (
    <button
      type="button"
      disabled={!lines.length}
      onClick={emptyCart}
      className="sc-link"
      aria-label={L("Clear cart", "تفريغ السلة")}
    >
      {L("Clear", "تفريغ")}
    </button>
  );
  const ticket = (
    <Ticket
      lines={lines}
      issues={issues}
      blocking={blocking}
      totals={totals}
      settings={settings}
      lang={lang}
      customer={customerName.trim()}
      hasInvoiceDetails={Boolean(customerTaxNumber.trim() || notes.trim())}
      added={added}
      canCharge={canCharge}
      autoPrint={autoPrint}
      clear={beside ? undefined : clearButton}
      onAutoPrint={(value) => {
        setAutoPrint(value);
        writePreference(AUTO_PRINT_KEY, value ? "1" : "0");
      }}
      onLines={changeLines}
      onCustomer={() => setDialog({ kind: "customer" })}
      onDiscount={(variantId) => setDialog({ kind: "discount", variantId })}
      onPay={(method) => setDialog({ kind: "checkout", method })}
    />
  );
  const discounted =
    dialog?.kind === "discount" && dialog.variantId
      ? lines.find((line) => line.variantId === dialog.variantId)
      : undefined;

  return (
    <div className="sc-page sc-pos" data-testid="pos-page">
      <header className="sc-pos-top">
        <h1 className="dashboard-page-title">{L("Point of sale", "الكاشير")}</h1>
        {shift ? (
          <button
            type="button"
            className="sc-pos-state"
            aria-label={`${L("Shift details", "تفاصيل الوردية")} #${shift.number}`}
            title={L("Shift details", "تفاصيل الوردية")}
            onClick={() => {
              setDialog({ kind: "shift" });
              void refreshShift();
            }}
          >
            <Pill tone="good">
              {desktop ? L("Shift open", "الوردية مفتوحة") : L("Open", "مفتوحة")}
            </Pill>
            <span className="sc-pos-state-text">
              {L("since", "من")} {openedLabel(shift.openedAt, lang)} · {L("Drawer", "الصندوق")}{" "}
              {formatMoney(shift.expectedUsd)}
            </span>
          </button>
        ) : needsShift ? (
          <Pill tone="neutral">{L("Shift closed", "الوردية مغلقة")}</Pill>
        ) : null}
        <div className="sc-pos-actions">
          {desktop ? null : (
            <Link
              href="/dashboard/invoices"
              className="sc-btn is-icon is-ghost"
              aria-label={L("Invoices", "الفواتير")}
            >
              <ReceiptText aria-hidden="true" />
            </Link>
          )}
          <MoreMenu
            label={L("More register actions", "إجراءات الكاشير")}
            triggerClassName="sc-btn is-icon is-ghost"
            items={[
              !desktop && {
                key: "return",
                label: L("Return", "إرجاع"),
                icon: RotateCcw,
                onSelect: () => setDialog({ kind: "return-lookup" }),
              },
              !desktop &&
                shift && {
                  key: "cash",
                  label: L("Cash in/out", "إدخال/إخراج نقدي"),
                  icon: ArrowLeftRight,
                  onSelect: () => setDialog({ kind: "cash" }),
                },
              shift && {
                key: "shift",
                label: L("Shift details", "تفاصيل الوردية"),
                icon: Info,
                onSelect: () => {
                  setDialog({ kind: "shift" });
                  void refreshShift();
                },
              },
              !desktop &&
                shift && {
                  key: "close",
                  label: L("Close shift", "إغلاق الوردية"),
                  icon: LockKeyhole,
                  onSelect: closeShift,
                },
              beside &&
                !needsShift && {
                  key: "camera",
                  label: L("Scan with the camera", "مسح بالكاميرا"),
                  icon: ScanLine,
                  onSelect: openCamera,
                },
              settings.canEdit && {
                key: "settings",
                label: L("Billing settings", "إعدادات الفوترة"),
                icon: Settings2,
                href: "/dashboard/billing-settings",
              },
              desktop && {
                key: "full",
                label: L("Full screen", "ملء الشاشة"),
                icon: Expand,
                onSelect: () => {
                  if (document.fullscreenElement) void document.exitFullscreen();
                  else void document.documentElement.requestFullscreen?.().catch(() => undefined);
                },
              },
              desktop && {
                key: "keys",
                label: L("Keyboard shortcuts", "اختصارات لوحة المفاتيح"),
                icon: Keyboard,
                onSelect: () => setDialog({ kind: "shortcuts" }),
              },
              // The phone's bottom menu steps aside here, so the way out is in this one.
              !desktop && {
                key: "home",
                label: L("Dashboard home", "الرئيسية"),
                icon: House,
                href: "/dashboard",
              },
              !desktop && {
                key: "orders",
                label: L("Orders", "الطلبات"),
                icon: ClipboardList,
                href: "/dashboard/orders",
              },
            ]}
          />
          {desktop ? (
            <>
              <Link href="/dashboard/invoices" className="sc-btn is-ghost">
                <ReceiptText aria-hidden="true" />
                {L("Invoices", "الفواتير")}
              </Link>
              <button
                type="button"
                className="sc-btn is-ghost"
                onClick={() => setDialog({ kind: "return-lookup" })}
              >
                {L("Return", "إرجاع")}
              </button>
              {shift ? (
                <>
                  <button
                    type="button"
                    className="sc-btn is-ghost"
                    onClick={() => setDialog({ kind: "cash" })}
                  >
                    {L("Cash in/out", "إدخال/إخراج نقدي")}
                  </button>
                  <button type="button" className="sc-btn" onClick={closeShift}>
                    {L("Close shift", "إغلاق الوردية")}
                  </button>
                </>
              ) : null}
            </>
          ) : null}
        </div>
      </header>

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
        <div className="sc-pos-shell">
          <section className="sc-pos-sale" aria-label={L("Products", "المنتجات")}>
            <form onSubmit={submitScan} role="search" className="sc-pos-scan">
              <Search aria-hidden="true" />
              <input
                ref={scanRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onScanKey}
                autoFocus={desktop}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint="search"
                aria-label={L(
                  "Scan barcode, IMEI or search products",
                  "امسح الباركود أو IMEI أو ابحث عن منتج",
                )}
                placeholder={
                  beside
                    ? L(
                        "Scan barcode, IMEI or type a product name",
                        "امسح الباركود أو IMEI، أو اكتب اسم المنتج",
                      )
                    : L("Scan or type a product name", "امسح أو اكتب اسم المنتج")
                }
                data-testid="pos-scan"
                role="combobox"
                aria-expanded={results.length > 0}
                aria-controls="pos-results"
                aria-activedescendant={results.length ? `pos-result-${activeResult}` : undefined}
              />
              {suggesting || codesInFlight ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : null}
              {beside ? (
                <kbd>F2</kbd>
              ) : (
                <button
                  type="button"
                  className="sc-btn is-primary"
                  aria-label={L("Scan with the camera", "مسح بالكاميرا")}
                  onClick={openCamera}
                >
                  {L("Scan", "مسح")}
                </button>
              )}
              {results.length ? (
                <ul id="pos-results" role="listbox" className="sc-pos-results">
                  {results.map((item, index) => {
                    const out = posItemIsOut(item);
                    const variant = shownVariantTitle(item.variantTitle);
                    const codes = [
                      item.sku,
                      item.barcode,
                      item.matchedSerial ? `S/N ${item.matchedSerial}` : null,
                    ].filter(Boolean);
                    return (
                      <li
                        key={`${item.variantId}-${item.matchedSerial ?? ""}`}
                        id={`pos-result-${index}`}
                        role="option"
                        aria-selected={index === activeResult}
                      >
                        <button
                          type="button"
                          tabIndex={-1}
                          disabled={out}
                          onMouseEnter={() => setActiveResult(index)}
                          onClick={() => {
                            clearSearch();
                            addItem(item, item.matchedSerial);
                          }}
                          className="sc-pos-option"
                          data-active={index === activeResult || undefined}
                        >
                          <Thumb src={item.imageUrl} size={40} />
                          <span className="grow">
                            <span className="sc-strong block w-fit max-w-full" dir="auto">
                              {ar && item.titleAr ? item.titleAr : item.title}
                              {variant ? <span className="sc-ink2"> · {variant}</span> : null}
                            </span>
                            {codes.length ? (
                              <bdi className="sc-muted" dir="ltr">
                                {codes.join(" · ")}
                              </bdi>
                            ) : null}
                          </span>
                          <span className="sc-pos-option-end">
                            <bdi className="sc-strong" dir="ltr">
                              {formatMoney(item.price)}
                            </bdi>
                            <span className={out ? "sc-bad text-xs" : "sc-muted"}>
                              {stockLabel(item, lang)}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </form>
            <ProductGrid
              browse={browse.data}
              loading={browse.isPending}
              failed={browse.isError}
              phone={!beside}
              lang={lang}
              onPick={pickProduct}
              onRetry={() => void refetchBrowse()}
            />
          </section>

          {beside ? (
            <aside className="sc-box sc-pos-ticket" aria-label={L("Cart", "السلة")}>
              <div className="sc-pos-ticket-head">
                <h2>{L("Cart", "السلة")}</h2>
                {lines.length ? <span className="sc-muted">{pieces}</span> : null}
                {clearButton}
              </div>
              {ticket}
            </aside>
          ) : null}
        </div>
      )}

      {!beside && !needsShift ? (
        <div className="sc-pos-bar">
          <div className="sc-pos-bar-row">
            <span role="status" className={blocking.length ? "sc-pos-line-warn" : "sc-ink2"}>
              {blocking.length
                ? blockingText(blocking[0], lang)
                : lines.length
                  ? `${L("Cart:", "السلة:")} ${pieces}`
                  : L("The cart is empty", "السلة فارغة")}
            </span>
            <button type="button" className="sc-link" onClick={() => setCartSheet(true)}>
              {L("View cart", "عرض السلة")}
            </button>
          </div>
          <div className="pos-charge-bar">
            <button
              type="button"
              disabled={!canCharge}
              onClick={() => setDialog({ kind: "checkout", method: "cash-usd" })}
              className="sc-btn is-primary"
            >
              {L("Charge", "قبض")} <bdi dir="ltr">{formatMoney(totals.total)}</bdi>
            </button>
          </div>
        </div>
      ) : null}
      {cartOpen ? (
        <Dialog
          title={L("Cart", "السلة")}
          subtitle={lines.length ? `${pieces} · ${formatMoney(totals.total)}` : undefined}
          onClose={() => setCartSheet(false)}
        >
          <div className="sc-pos-sheet">{ticket}</div>
        </Dialog>
      ) : null}

      {dialog?.kind === "discount" ? (
        <DiscountDialog
          lang={lang}
          title={discounted?.title}
          base={
            dialog.variantId
              ? lineGross(discounted ?? { unitPrice: 0, quantity: 0 })
              : Math.max(0, totals.subtotal - totals.lineDiscounts)
          }
          current={dialog.variantId ? (discounted?.discount ?? 0) : cartDiscount}
          limit={settings.canEdit ? null : settings.maxCashierDiscountPercent}
          onClose={closeDialog}
          onApply={(amount) => {
            const { variantId } = dialog;
            if (variantId)
              changeLines((current) =>
                current.map((line) =>
                  line.variantId === variantId ? { ...line, discount: amount } : line,
                ),
              );
            else setCartDiscount(amount);
            closeDialog();
          }}
        />
      ) : null}

      {dialog?.kind === "variant" ? (
        <VariantDialog
          product={dialog.product}
          lang={lang}
          onClose={closeDialog}
          onPick={(item) => {
            addItem(item);
            closeDialog();
          }}
        />
      ) : null}

      {dialog?.kind === "customer" ? (
        <CustomerDialog
          lang={lang}
          name={customerName}
          taxNumber={customerTaxNumber}
          notes={notes}
          onClose={closeDialog}
          onSave={(value) => {
            setCustomerName(value.name);
            setCustomerTaxNumber(value.taxNumber);
            setNotes(value.notes);
            closeDialog();
          }}
        />
      ) : null}

      {dialog?.kind === "scan" ? (
        <ScanDialog
          lang={lang}
          pieces={totals.itemCount}
          last={lastScan}
          busy={codesInFlight > 0}
          onCode={scanCode}
          onClose={closeDialog}
        />
      ) : null}

      {dialog?.kind === "shortcuts" ? (
        <Dialog title={L("Keyboard shortcuts", "اختصارات لوحة المفاتيح")} onClose={closeDialog}>
          <dl className="sc-pos-facts sc-pos-shortcuts">
            {[
              ["F2", L("Go to the scan box", "رجوع لخانة المسح")],
              ["F4", L("Discount on the whole cart", "خصم على كل السلة")],
              ["F9", L("Charge, then complete the sale", "قبض، وبعدها إتمام البيع")],
              ["↑ ↓ Enter", L("Choose from the search results", "اختيار من نتائج البحث")],
              ["Esc", L("Close the results or a window", "إغلاق النتائج أو النافذة")],
            ].map(([keys, text]) => (
              <div key={keys}>
                <dt>{text}</dt>
                <dd>
                  <kbd dir="ltr">{keys}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </Dialog>
      ) : null}

      {dialog?.kind === "shift" && shift ? (
        <ShiftDetailsDialog shift={shift} settings={settings} lang={lang} onClose={closeDialog} />
      ) : null}

      {dialog?.kind === "checkout" ? (
        <CheckoutDialog
          lang={lang}
          settings={settings}
          total={totals.total}
          method={dialog.method}
          onClose={closeDialog}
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
          onPricingChanged={onPricingChanged}
        />
      ) : null}

      {dialog?.kind === "receipt" ? (
        <ReceiptDialog
          invoice={dialog.invoice}
          settings={settings}
          lang={lang}
          onClose={closeDialog}
        />
      ) : null}

      {dialog?.kind === "cash" && shift ? (
        <CashMovementDialog
          shift={shift}
          settings={settings}
          lang={lang}
          onClose={closeDialog}
          onSaved={(next) => {
            setShift(next);
            closeDialog();
          }}
        />
      ) : null}

      {dialog?.kind === "close" && shift ? (
        <CloseShiftDialog
          shift={shift}
          settings={settings}
          lang={lang}
          onClose={closeDialog}
          onClosed={() => {
            setShift(null);
            closeDialog();
          }}
        />
      ) : null}

      {dialog?.kind === "return-lookup" ? (
        <ReturnLookupDialog
          lang={lang}
          onClose={closeDialog}
          onFound={(invoice) => setDialog({ kind: "return", invoice })}
        />
      ) : null}

      {dialog?.kind === "return" ? (
        <ReturnDialog
          invoice={dialog.invoice}
          settings={settings}
          shiftId={shift?.id ?? null}
          lang={lang}
          onClose={closeDialog}
          onDone={(note) => {
            setDialog({ kind: "receipt", invoice: note });
            void refreshShift();
            void refetchBrowse();
          }}
        />
      ) : null}
    </div>
  );
}
