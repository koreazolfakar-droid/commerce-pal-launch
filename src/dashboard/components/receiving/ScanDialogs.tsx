import { useState, type FormEvent } from "react";
import { toast } from "@/dashboard/lib/toast";
import DashboardModal from "@/dashboard/components/DashboardModal";
import {
  dismissScanException,
  saveProductBarcode,
  type ProductBarcode,
  type ScanException,
  type ScanLine,
} from "@/dashboard/data/receivingScan";
import { useLanguage } from "@/dashboard/i18n";
import { scanErrorMessage } from "@/dashboard/lib/receivingScan";

const field =
  "mt-1.5 h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

export function LinkBarcodeDialog({
  code,
  supplierId,
  supplierName,
  lines,
  isAdmin,
  onClose,
  onSaved,
}: {
  code: string;
  supplierId: string;
  supplierName: string;
  lines: ScanLine[];
  isAdmin: boolean;
  onClose: () => void;
  onSaved: (barcode: ProductBarcode) => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const linkable = lines.filter((line) => line.variantId);
  const [variantId, setVariantId] = useState("");
  const [units, setUnits] = useState("1");
  const [packageLabel, setPackageLabel] = useState("");
  const [supplierOnly, setSupplierOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const saved = await saveProductBarcode({
        code,
        variantId,
        supplierId: supplierOnly ? supplierId : null,
        unitsPerScan: Number(units),
        packageLabel: packageLabel.trim(),
      });
      toast.success(
        saved.status === "approved"
          ? L("Code linked. Scan it again to count it.", "تم ربط الكود. امسحه من جديد لعدّه.")
          : L("Sent to an admin for approval.", "أُرسل للمدير للموافقة."),
      );
      onSaved(saved);
    } catch (failure) {
      setError(scanErrorMessage(failure, ar));
      setSaving(false);
    }
  }

  return (
    <DashboardModal
      title={L("Link this code to a product", "ربط الكود بمنتج")}
      subtitle={
        isAdmin
          ? L("It works for every scan from now on.", "سيعمل في كل عمليات المسح من الآن.")
          : L("An admin approves it before it works.", "يوافق عليه المدير قبل أن يعمل.")
      }
      onClose={onClose}
    >
      <form onSubmit={submit} className="grid gap-4 text-sm">
        <p className="rounded-lg bg-muted px-3 py-2.5 font-mono text-base" dir="ltr">
          {code}
        </p>
        <label className="font-medium">
          {L("Product on this order", "المنتج ضمن هذا الطلب")}
          <select
            required
            value={variantId}
            onChange={(event) => setVariantId(event.target.value)}
            className={field}
          >
            <option value="">{L("Choose a product", "اختر منتجاً")}</option>
            {linkable.map((line) => (
              <option key={line.poItemId} value={line.variantId ?? ""}>
                {line.title}
                {line.sku ? ` (${line.sku})` : ""}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="font-medium">
            {L("Pieces per scan", "عدد القطع بالمسحة")}
            <input
              required
              type="number"
              min={1}
              max={10000}
              step={1}
              inputMode="numeric"
              value={units}
              onChange={(event) => setUnits(event.target.value)}
              className={field}
            />
          </label>
          <label className="font-medium">
            {L("Package (optional)", "نوع العبوة (اختياري)")}
            <input
              value={packageLabel}
              maxLength={60}
              placeholder={L("Box of 12", "علبة 12 قطعة")}
              onChange={(event) => setPackageLabel(event.target.value)}
              className={field}
            />
          </label>
        </div>
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            className="size-5"
            checked={supplierOnly}
            onChange={(event) => setSupplierOnly(event.target.checked)}
          />
          {L(`This code is used only by ${supplierName}`, `هذا الكود خاص بالمورّد ${supplierName}`)}
        </label>
        {error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={saving}
          className="dashboard-button dashboard-button-primary"
        >
          {isAdmin ? L("Link code", "ربط الكود") : L("Send for approval", "إرسال للموافقة")}
        </button>
      </form>
    </DashboardModal>
  );
}

export function DismissExceptionDialog({
  exception,
  onClose,
  onDone,
}: {
  exception: ScanException;
  onClose: () => void;
  onDone: () => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await dismissScanException(exception.scanId, note);
      onDone();
    } catch (failure) {
      setError(scanErrorMessage(failure, ar));
      setSaving(false);
    }
  }

  return (
    <DashboardModal
      title={L("Close this refused item", "إغلاق العنصر المرفوض")}
      subtitle={L("Your note stays in the receiving log.", "تبقى ملاحظتك في سجل الاستلام.")}
      onClose={onClose}
    >
      <form onSubmit={submit} className="grid gap-4 text-sm">
        <p className="rounded-lg bg-muted px-3 py-2.5">
          {exception.product?.title ?? L("Unknown product", "منتج غير معروف")}
          {exception.code ? (
            <span className="block font-mono text-xs text-muted-foreground" dir="ltr">
              {exception.code}
            </span>
          ) : null}
        </p>
        <label className="font-medium">
          {L("What happened to it?", "ماذا حصل له؟")}
          <textarea
            required
            maxLength={500}
            rows={3}
            value={note}
            placeholder={L("Sent back with the driver", "أُعيد مع السائق")}
            onChange={(event) => setNote(event.target.value)}
            className={`${field} h-auto py-2.5`}
          />
        </label>
        {error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={saving}
          className="dashboard-button dashboard-button-primary"
        >
          {L("Close item", "إغلاق العنصر")}
        </button>
      </form>
    </DashboardModal>
  );
}

export type RejectedUnits = { poItemId: string; quantity: number; reason: string };

/** Units sent back at the door. They never enter stock and are saved on the receipt. */
export function RejectUnitsDialog({
  lines,
  onClose,
  onAdd,
}: {
  lines: ScanLine[];
  onClose: () => void;
  onAdd: (units: RejectedUnits) => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const [poItemId, setPoItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");

  return (
    <DashboardModal
      title={L("Record rejected units", "تسجيل قطع مرفوضة")}
      subtitle={L(
        "They go back to the supplier and do not enter stock.",
        "ترجع للمورّد ولا تدخل المخزون.",
      )}
      onClose={onClose}
    >
      <form
        className="grid gap-4 text-sm"
        onSubmit={(event) => {
          event.preventDefault();
          if (reason.trim()) onAdd({ poItemId, quantity: Number(quantity), reason: reason.trim() });
        }}
      >
        <label className="font-medium">
          {L("Product", "المنتج")}
          <select
            required
            value={poItemId}
            onChange={(event) => setPoItemId(event.target.value)}
            className={field}
          >
            <option value="">{L("Choose a product", "اختر منتجاً")}</option>
            {lines.map((line) => (
              <option key={line.poItemId} value={line.poItemId}>
                {line.title}
              </option>
            ))}
          </select>
        </label>
        <label className="font-medium">
          {L("Rejected quantity", "الكمية المرفوضة")}
          <input
            required
            type="number"
            min={1}
            max={10000}
            step={1}
            inputMode="numeric"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            className={field}
          />
        </label>
        <label className="font-medium">
          {L("Reason", "السبب")}
          <textarea
            required
            maxLength={500}
            rows={2}
            value={reason}
            placeholder={L("Wrong color", "لون غير مطابق")}
            onChange={(event) => setReason(event.target.value)}
            className={`${field} h-auto py-2.5`}
          />
        </label>
        <button type="submit" className="dashboard-button dashboard-button-primary">
          {L("Add to receipt", "إضافة للاستلام")}
        </button>
      </form>
    </DashboardModal>
  );
}
