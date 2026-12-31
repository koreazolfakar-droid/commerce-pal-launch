import { useId, useState, type FormEvent } from "react";
import { Loader2, Minus, Plus, Tag, Trash2, X } from "lucide-react";
import Thumb from "@/dashboard/components/page/Thumb";
import { toast } from "@/dashboard/lib/toast";
import { billingErrorMessage, searchPosCatalog } from "@/dashboard/data/billing";
import { formatMoney, formatNumber } from "@/dashboard/lib/billingFormat";
import { lineGross, lineNet, type PosCartIssue, type PosCartLine } from "@/dashboard/lib/posCart";
import type { PosLang } from "./parts";

/** Enough of a device number to recognise it: 35•••••••4821. */
function shortSerial(serial: string) {
  return serial.length < 10 ? serial : `${serial.slice(0, 2)}•••••••${serial.slice(-4)}`;
}
const isImei = (serial: string) => /^\d{14,16}$/.test(serial);

/**
 * One line of the cart. Pressing its name opens what is needed less often:
 * price of one, SKU, discount, remove and the device numbers. What still
 * stops the sale (a missing IMEI, too little stock) always shows.
 */
export function CartLine({
  line,
  issues,
  lang,
  onQuantity,
  onSerials,
  onDiscount,
  onRemove,
}: {
  line: PosCartLine;
  issues: PosCartIssue[];
  lang: PosLang;
  onQuantity: (quantity: number) => void;
  onSerials: (serials: string[]) => void;
  onDiscount: () => void;
  onRemove: () => void;
}) {
  const ar = lang === "ar";
  const [open, setOpen] = useState(false);
  const id = useId();
  const stock = issues.find((issue) => issue.kind === "stock");
  const missing = line.serialTracking ? Math.max(0, line.quantity - line.serials.length) : 0;
  const gross = lineGross(line);
  const net = lineNet(line);
  const [first, ...others] = line.serials;

  return (
    <li className="sc-pos-line" data-line={line.variantId} data-open={open || undefined}>
      <div className="sc-pos-line-row">
        <button
          type="button"
          className="sc-pos-line-open"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          title={ar ? "خصم، حذف وتفاصيل الصنف" : "Discount, remove and details"}
          onClick={() => setOpen((current) => !current)}
        >
          <Thumb src={line.imageUrl} size={40} />
          <span className="sc-pos-line-text">
            <span className="sc-pos-line-title" dir="auto">
              {line.title}
            </span>
            {line.variantTitle || first ? (
              <span className="sc-pos-line-sub">
                {line.variantTitle ? <bdi>{line.variantTitle}</bdi> : null}
                {line.variantTitle && first ? " · " : null}
                {first ? (
                  <>
                    {isImei(first) ? "IMEI" : "S/N"} {/* The whole number for screen readers. */}
                    <span className="sr-only">{first}</span>
                    <bdi dir="ltr" aria-hidden="true" title={first}>
                      {shortSerial(first)}
                    </bdi>
                    {others.length ? ` +${others.length}` : null}
                  </>
                ) : null}
              </span>
            ) : null}
            {line.discount > 0 ? (
              <span className="sc-pos-line-sub">
                {ar ? "خصم" : "Discount"} <bdi dir="ltr">−{formatMoney(line.discount)}</bdi>
              </span>
            ) : null}
          </span>
        </button>
        <span className="sc-pos-stepper">
          <button
            type="button"
            aria-label={ar ? "إنقاص الكمية" : "Decrease quantity"}
            onClick={() => onQuantity(line.quantity - 1)}
          >
            <Minus aria-hidden="true" />
          </button>
          <input
            aria-label={ar ? "الكمية" : "Quantity"}
            inputMode="numeric"
            value={line.quantity}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) =>
              onQuantity(Number.parseInt(event.target.value.replace(/\D/g, "") || "0", 10) || 1)
            }
            dir="ltr"
          />
          <button
            type="button"
            aria-label={ar ? "زيادة الكمية" : "Increase quantity"}
            onClick={() => onQuantity(line.quantity + 1)}
          >
            <Plus aria-hidden="true" />
          </button>
        </span>
        <span className="sc-pos-line-net">
          <bdi dir="ltr">{formatMoney(net)}</bdi>
          {net !== gross ? (
            <s>
              <bdi dir="ltr">{formatMoney(gross)}</bdi>
            </s>
          ) : null}
        </span>
      </div>

      {stock ? (
        <p className="sc-pos-line-warn">
          {ar
            ? `المتوفر ${formatNumber(line.stock)} فقط.`
            : `Only ${formatNumber(line.stock)} in stock.`}
        </p>
      ) : null}
      {missing ? (
        <SerialCapture
          line={line}
          missing={missing}
          lang={lang}
          onAdd={(serial) => onSerials([...line.serials, serial])}
        />
      ) : null}

      {open ? (
        <div id={id} className="sc-pos-line-more">
          <span className="sc-muted">
            <bdi dir="ltr">{formatMoney(line.unitPrice)}</bdi> {ar ? "للقطعة" : "each"}
            {line.sku ? (
              <>
                {" · "}
                <bdi dir="ltr">{line.sku}</bdi>
              </>
            ) : null}
          </span>
          <span className="sc-pos-line-actions">
            <button type="button" className="sc-btn" onClick={onDiscount}>
              <Tag aria-hidden="true" /> {ar ? "خصم" : "Discount"}
            </button>
            <button
              type="button"
              className="sc-btn is-danger"
              aria-label={ar ? "حذف الصنف" : "Remove item"}
              onClick={onRemove}
            >
              <Trash2 aria-hidden="true" /> {ar ? "حذف" : "Remove"}
            </button>
          </span>
        </div>
      ) : null}
      {line.serials.length && (open || missing) ? (
        <ul className="sc-pos-serials" aria-label={ar ? "الأرقام التسلسلية" : "Serial numbers"}>
          {line.serials.map((serial) => (
            <li key={serial} className="sc-chip" dir="ltr">
              <span className="sc-chip-text">{serial}</span>
              <button
                type="button"
                aria-label={ar ? `إزالة ${serial}` : `Remove ${serial}`}
                onClick={() => onSerials(line.serials.filter((value) => value !== serial))}
              >
                <X aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function SerialCapture({
  line,
  missing,
  lang,
  onAdd,
}: {
  line: PosCartLine;
  missing: number;
  lang: PosLang;
  onAdd: (serial: string) => void;
}) {
  const ar = lang === "ar";
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const code = value.trim();
    if (!code || busy) return;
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
    <form onSubmit={submit} className="sc-pos-capture">
      <span className="sc-pos-line-warn">
        {ar
          ? `رقم IMEI / تسلسلي: ${line.serials.length} من ${line.quantity}`
          : `Serial / IMEI: ${line.serials.length} of ${line.quantity} scanned`}
      </span>
      <span className="sc-field grow">
        <input
          value={value}
          onChange={(event) => setValue(event.target.value)}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder={ar ? `امسح ${missing} رقم IMEI` : `Scan ${missing} serial / IMEI`}
          aria-label={ar ? "رقم تسلسلي أو IMEI" : "Serial or IMEI"}
          className="sc-field-input"
          dir={value ? "ltr" : undefined}
        />
      </span>
      <button type="submit" disabled={busy || !value.trim()} className="sc-btn is-tall">
        {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        {ar ? "تحقق" : "Check"}
      </button>
    </form>
  );
}
