import Dialog from "@/dashboard/components/page/Dialog";
import { useLanguage } from "@/dashboard/i18n";
import { Loader2 } from "lucide-react";

/** One product changes its category or its brand. */
export default function MoveProductDialog({
  productName,
  kind,
  options,
  value,
  busy,
  onChange,
  onClose,
  onConfirm,
}: {
  productName: string;
  kind: "category" | "brand";
  options: { value: string; label: string }[];
  value: string;
  busy: boolean;
  onChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  return (
    <Dialog
      title={t("Move Product")}
      subtitle={
        <>
          <bdi>{productName}</bdi>{" "}
          {kind === "category"
            ? ar
              ? "بيضل متل ما هو، بس تصنيفو بيتغيّر."
              : "will stay intact; only its category changes."
            : ar
              ? "بيضل متل ما هو، بس علامتو بتتغيّر."
              : "stays intact; only its brand changes."}
        </>
      }
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="sc-btn is-tall" disabled={busy} onClick={onClose}>
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="sc-btn is-tall is-primary"
            disabled={busy || !value}
            aria-busy={busy}
            onClick={onConfirm}
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {t("Move Product")}
          </button>
        </>
      }
    >
      <label className="sc-field-line">
        <span>{t("Destination")}</span>
        <select value={value} disabled={busy} onChange={(event) => onChange(event.target.value)}>
          <option value="">{kind === "category" ? t("Choose category") : t("Choose brand")}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </Dialog>
  );
}
