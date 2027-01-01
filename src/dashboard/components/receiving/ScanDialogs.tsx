import { useState } from "react";
import { toast } from "@/dashboard/lib/toast";
import FormDialog from "@/dashboard/components/purchasing/FormDialog";
import {
  PurchaseInput,
  PurchaseSelect,
  PurchaseTextarea,
} from "@/dashboard/components/purchasing/PurchaseField";
import {
  dismissScanException,
  saveProductBarcode,
  type ProductBarcode,
  type ScanException,
  type ScanLine,
} from "@/dashboard/data/receivingScan";
import { useLanguage } from "@/dashboard/i18n";
import { scanErrorMessage } from "@/dashboard/lib/receivingScan";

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

  async function submit() {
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
    <FormDialog
      title={L("Link this code to a product", "ربط الكود بمنتج")}
      subtitle={
        isAdmin
          ? L("It works for every scan from now on.", "رح يشتغل بكل مسحة من هلق.")
          : L("An admin approves it before it works.", "المدير بيوافق عليه قبل ما يشتغل.")
      }
      submitLabel={isAdmin ? L("Link code", "ربط الكود") : L("Send for approval", "إرسال للموافقة")}
      busy={saving}
      typed={Boolean(variantId || packageLabel)}
      error={error}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <p className="rc-code">
        <bdi dir="ltr">{code}</bdi>
      </p>
      <PurchaseSelect
        label={L("Product on this order", "المنتج ضمن هذا الطلب")}
        required
        value={variantId}
        onChange={(event) => setVariantId(event.target.value)}
      >
        <option value="">{L("Choose a product", "اختر منتجاً")}</option>
        {linkable.map((line) => (
          <option key={line.poItemId} value={line.variantId ?? ""}>
            {line.title}
            {line.sku ? ` (${line.sku})` : ""}
          </option>
        ))}
      </PurchaseSelect>
      <div className="sc-pu-fields">
        <PurchaseInput
          label={L("Pieces per scan", "عدد القطع بالمسحة")}
          required
          type="number"
          min={1}
          max={10000}
          step={1}
          inputMode="numeric"
          value={units}
          onChange={(event) => setUnits(event.target.value)}
        />
        <PurchaseInput
          label={L("Package (optional)", "نوع العبوة (اختياري)")}
          value={packageLabel}
          maxLength={60}
          dir="auto"
          placeholder={L("Box of 12", "علبة 12 قطعة")}
          onChange={(event) => setPackageLabel(event.target.value)}
        />
      </div>
      <label className="sc-pu-tick">
        <input
          type="checkbox"
          className="sc-check"
          checked={supplierOnly}
          onChange={(event) => setSupplierOnly(event.target.checked)}
        />
        {L(`This code is used only by ${supplierName}`, `هذا الكود خاص بالمورّد ${supplierName}`)}
      </label>
    </FormDialog>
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

  async function submit() {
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
    <FormDialog
      title={L("Close this refused item", "إغلاق العنصر المرفوض")}
      subtitle={L("Your note stays in the receiving log.", "ملاحظتك بتبقى بسجل الاستلام.")}
      submitLabel={L("Close item", "إغلاق العنصر")}
      busy={saving}
      typed={Boolean(note)}
      error={error}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <p className="rc-code">
        <bdi>{exception.product?.title ?? L("Unknown product", "منتج غير معروف")}</bdi>
        {exception.code ? (
          <span className="sc-sub-line">
            <bdi dir="ltr">{exception.code}</bdi>
          </span>
        ) : null}
      </p>
      <PurchaseTextarea
        label={L("What happened to it?", "شو صار فيه؟")}
        required
        autoFocus
        rows={3}
        value={note}
        placeholder={L("Sent back with the driver", "رجع مع السائق")}
        onChange={(event) => setNote(event.target.value)}
      />
    </FormDialog>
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
    <FormDialog
      title={L("Record rejected units", "تسجيل قطع مرفوضة")}
      subtitle={L(
        "They go back to the supplier and do not enter stock.",
        "بترجع للمورّد وما بتدخل المخزون.",
      )}
      submitLabel={L("Add to receipt", "إضافة للاستلام")}
      typed={Boolean(poItemId || reason)}
      onClose={onClose}
      onSubmit={() => {
        if (reason.trim()) onAdd({ poItemId, quantity: Number(quantity), reason: reason.trim() });
      }}
    >
      <PurchaseSelect
        label={L("Product", "المنتج")}
        required
        value={poItemId}
        onChange={(event) => setPoItemId(event.target.value)}
      >
        <option value="">{L("Choose a product", "اختر منتجاً")}</option>
        {lines.map((line) => (
          <option key={line.poItemId} value={line.poItemId}>
            {line.title}
          </option>
        ))}
      </PurchaseSelect>
      <PurchaseInput
        label={L("Rejected quantity", "الكمية المرفوضة")}
        required
        type="number"
        min={1}
        max={10000}
        step={1}
        inputMode="numeric"
        value={quantity}
        onChange={(event) => setQuantity(event.target.value)}
      />
      <PurchaseTextarea
        label={L("Reason", "السبب")}
        required
        value={reason}
        placeholder={L("Wrong color", "لون غير مطابق")}
        onChange={(event) => setReason(event.target.value)}
      />
    </FormDialog>
  );
}
