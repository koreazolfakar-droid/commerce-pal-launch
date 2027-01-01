import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2, Search } from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import Dialog from "@/dashboard/components/page/Dialog";
import Pill from "@/dashboard/components/page/Pill";
import Thumb from "@/dashboard/components/page/Thumb";
import { CameraScanner } from "@/dashboard/components/receiving/CameraScanner";
import {
  billingErrorMessage,
  getInvoice,
  listInvoices,
  type Invoice,
  type InvoiceListRow,
  type PosCatalogItem,
} from "@/dashboard/data/billing";
import { listDashboardCustomers, type DashboardCustomerListItem } from "@/dashboard/data/customers";
import { posItemIsOut, type PosBrowseProduct } from "@/dashboard/data/posCatalog";
import { formatDateTime, formatMoney } from "@/dashboard/lib/billingFormat";
import { shownVariantTitle } from "@/dashboard/lib/variantTitle";
import { piecesLabel, stockLabel } from "@/dashboard/lib/posText";
import { PosField, type PosLang } from "./parts";

/** Which colour or size of a product goes in the cart. */
export function VariantDialog({
  product,
  lang,
  onClose,
  onPick,
}: {
  product: PosBrowseProduct;
  lang: PosLang;
  onClose: () => void;
  onPick: (item: PosCatalogItem) => void;
}) {
  const ar = lang === "ar";
  return (
    <Dialog
      title={(ar && product.titleAr) || product.title}
      subtitle={ar ? "أي خيار بدّه الزبون؟" : "Which option does the customer want?"}
      onClose={onClose}
    >
      <ul className="sc-pos-options">
        {product.items.map((item) => {
          const out = posItemIsOut(item);
          return (
            <li key={item.variantId}>
              <button
                type="button"
                className="sc-pos-option"
                disabled={out}
                onClick={() => onPick(item)}
              >
                <Thumb src={item.imageUrl} size={40} />
                <span className="grow">
                  <span className="sc-strong block w-fit max-w-full" dir="auto">
                    {shownVariantTitle(item.variantTitle) || (ar ? "الأساسي" : "Standard")}
                  </span>
                  {item.sku ? (
                    <bdi className="sc-muted" dir="ltr">
                      {item.sku}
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
    </Dialog>
  );
}

/** Who the invoice is for, with the tax number and note that go on it. */
export function CustomerDialog({
  lang,
  name: savedName,
  taxNumber: savedTaxNumber,
  notes: savedNotes,
  onClose,
  onSave,
}: {
  lang: PosLang;
  name: string;
  taxNumber: string;
  notes: string;
  onClose: () => void;
  onSave: (value: { name: string; taxNumber: string; notes: string }) => void;
}) {
  const ar = lang === "ar";
  const [name, setName] = useState(savedName);
  const [taxNumber, setTaxNumber] = useState(savedTaxNumber);
  const [notes, setNotes] = useState(savedNotes);
  const [found, setFound] = useState<DashboardCustomerListItem[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const seq = useRef(0);
  const search = name.trim();

  // The last buyers first; typing narrows them down.
  useEffect(() => {
    const current = ++seq.current;
    const timer = window.setTimeout(
      () => {
        setState("loading");
        listDashboardCustomers({ search, sort: "recent", pageSize: 5 }).then(
          (result) => {
            if (current !== seq.current) return;
            setFound(result.customers);
            setState("ready");
          },
          () => {
            if (current !== seq.current) return;
            setFound([]);
            setState("failed");
          },
        );
      },
      search ? 250 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [search]);
  useEffect(
    () => () => {
      seq.current += 1;
    },
    [],
  );

  return (
    <Dialog
      title={ar ? "الزبون" : "Customer"}
      subtitle={
        ar
          ? "بينكتب الاسم على الفاتورة بس، وما بينزاد على سجل الزبون."
          : "The name is only written on the invoice; the customer's record does not change."
      }
      typed={name !== savedName || taxNumber !== savedTaxNumber || notes !== savedNotes}
      onClose={onClose}
      footer={
        <>
          {savedName ? (
            <button
              type="button"
              className="sc-btn is-tall me-auto"
              onClick={() => onSave({ name: "", taxNumber, notes })}
            >
              {ar ? "زبون مباشر" : "Walk-in customer"}
            </button>
          ) : null}
          <button type="submit" form="pos-customer" className="sc-btn is-tall is-primary">
            {ar ? "تم" : "Done"}
          </button>
        </>
      }
    >
      <form
        id="pos-customer"
        className="grid gap-3.5"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({ name, taxNumber, notes });
        }}
      >
        <PosField label={ar ? "اسم الزبون" : "Customer name"}>
          <Search aria-hidden="true" className="size-4 flex-none" />
          <input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
            autoComplete="off"
            placeholder={ar ? "الاسم، أو الهاتف للبحث" : "Name, or a phone to search"}
            className="sc-field-input"
            dir={name ? "auto" : undefined}
          />
        </PosField>
        <ul
          className="sc-pos-options"
          aria-label={ar ? "الزبائن" : "Customers"}
          aria-busy={state === "loading"}
        >
          {found.map((customer) => (
            <li key={customer.id}>
              <button
                type="button"
                className="sc-pos-option"
                onClick={() => onSave({ name: customer.name, taxNumber, notes })}
              >
                <span className="grow">
                  <bdi className="sc-strong">{customer.name}</bdi>
                </span>
                {customer.isBlocked ? <Pill tone="bad">{ar ? "محظور" : "Blocked"}</Pill> : null}
                <bdi className="sc-muted" dir="ltr">
                  {customer.phone}
                </bdi>
              </button>
            </li>
          ))}
          {!found.length && state !== "loading" ? (
            <li className="sc-muted">
              {state === "failed"
                ? ar
                  ? "ما قدرنا نحمّل الزبائن. فيك تكتب الاسم."
                  : "Customers could not load. You can type the name."
                : ar
                  ? "ما في زبون بهالاسم. بينحفظ متل ما كتبته."
                  : "No customer by that name. It is kept as you typed it."}
            </li>
          ) : null}
        </ul>
        <PosField label={ar ? "الرقم الضريبي للزبون" : "Customer tax number"}>
          <input
            value={taxNumber}
            onChange={(event) => setTaxNumber(event.target.value)}
            maxLength={60}
            autoComplete="off"
            className="sc-field-input"
            dir={taxNumber ? "ltr" : undefined}
          />
        </PosField>
        <label className="grid gap-1.5">
          <span className="sc-pos-label">{ar ? "ملاحظة على الفاتورة" : "Note on the invoice"}</span>
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={1000}
            rows={2}
            className="sc-pos-textarea"
          />
        </label>
      </form>
    </Dialog>
  );
}

/** Scans with the device's camera; every code goes in as if a scanner read it. */
export function ScanDialog({
  lang,
  pieces,
  last,
  busy,
  onCode,
  onClose,
}: {
  lang: PosLang;
  pieces: number;
  last: string;
  busy: boolean;
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  const ar = lang === "ar";
  return (
    <Dialog
      title={ar ? "مسح بالكاميرا" : "Scan with the camera"}
      subtitle={ar ? "وجّه الكاميرا على الباركود أو IMEI." : "Point it at a barcode or IMEI."}
      onClose={onClose}
      footer={
        <button type="button" className="sc-btn is-tall is-primary" onClick={onClose}>
          {ar ? "تم" : "Done"}
        </button>
      }
    >
      <CameraScanner onCode={onCode} onClose={onClose} />
      <p role="status" className="sc-pos-scan-status">
        <span className="grow" dir="auto">
          {last || (ar ? "ما انمسح شي بعد." : "Nothing scanned yet.")}
        </span>
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
        <span className="sc-muted">
          {ar ? "السلة:" : "Cart:"} {piecesLabel(pieces, lang)}
        </span>
      </p>
    </Dialog>
  );
}

export function ReturnLookupDialog({
  lang,
  onClose,
  onFound,
}: {
  lang: PosLang;
  onClose: () => void;
  onFound: (invoice: Invoice) => void;
}) {
  const ar = lang === "ar";
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [matches, setMatches] = useState<InvoiceListRow[]>([]);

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
    if (!value.trim() || busy) return;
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
    <Dialog
      title={ar ? "إرجاع" : "Return"}
      subtitle={
        ar
          ? "امسح رقم الفاتورة من الإيصال أو ابحث باسم الزبون."
          : "Scan the invoice number on the receipt or search by customer."
      }
      typed={Boolean(value)}
      onClose={onClose}
    >
      <form onSubmit={submit} className="flex gap-2" role="search">
        <span className="sc-field grow">
          <Search aria-hidden="true" className="size-4 flex-none" />
          <input
            autoFocus
            value={value}
            onChange={(event) => setValue(event.target.value)}
            aria-label={ar ? "رقم الفاتورة أو اسم الزبون" : "Invoice number or customer"}
            placeholder="INV-000123"
            autoComplete="off"
            className="sc-field-input"
            dir={value ? "auto" : undefined}
          />
        </span>
        <button
          type="submit"
          disabled={busy || !value.trim()}
          className="sc-btn is-tall is-primary"
        >
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {ar ? "بحث" : "Find"}
        </button>
      </form>
      {matches.length ? (
        <ul className="sc-pos-options mt-3">
          {matches.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void open(row.id)}
                className="sc-pos-option"
              >
                <span className="grow">
                  <bdi className="sc-strong block w-fit" dir="ltr">
                    {row.number}
                  </bdi>
                  <span className="sc-muted">
                    <bdi>{row.customerName}</bdi> · {formatDateTime(row.issuedAt, lang)}
                  </span>
                </span>
                <bdi className="sc-strong" dir="ltr">
                  {formatMoney(row.total)}
                </bdi>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </Dialog>
  );
}
