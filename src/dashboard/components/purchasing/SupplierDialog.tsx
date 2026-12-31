import Dialog from "@/dashboard/components/page/Dialog";
import { PurchaseInput } from "@/dashboard/components/purchasing/PurchaseField";
import {
  createReceivingSupplier,
  updateReceivingSupplier,
  type ReceivingSupplier,
} from "@/dashboard/data/receiving";
import { useDashboardFormGuard } from "@/dashboard/hooks/useDashboardFormGuard";
import { useLanguage } from "@/dashboard/i18n";
import { toast } from "@/dashboard/lib/toast";
import { Link2, Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import "@/dashboard/styles/order-detail.css";
import "@/dashboard/styles/purchase-orders.css";

/** One supplier: new, or an existing one to change. */
export default function SupplierDialog({
  supplier,
  onClose,
  onSaved,
  onShowProducts,
}: {
  supplier?: ReceivingSupplier;
  onClose: () => void;
  /** Runs once the supplier is stored, with its id. */
  onSaved: (supplierId: string, isActive: boolean) => void;
  onShowProducts?: (supplierId: string) => void;
}) {
  const { t, lang } = useLanguage();
  const [draft, setDraft] = useState({
    name: supplier?.name ?? "",
    code: supplier?.code ?? "",
    phone: supplier?.phone ?? "",
    email: supplier?.email ?? "",
    notes: supplier?.notes ?? "",
    isActive: supplier?.isActive ?? true,
  });
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  const formId = useId();
  const guard = useDashboardFormGuard(true, draft, saving, onClose);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const save = async () => {
    if (lock.current) return;
    if (!draft.name.trim()) {
      toast.error(t("Supplier name is required."));
      return;
    }
    lock.current = true;
    setSaving(true);
    try {
      const id = supplier?.id ?? (await createReceivingSupplier(draft)).id;
      if (supplier) await updateReceivingSupplier({ id, ...draft });
      if (!mounted.current) return;
      toast.success(t(supplier ? "Supplier updated." : "Supplier created."));
      guard.markSaved();
      onSaved(id, draft.isActive);
    } catch (cause) {
      if (mounted.current)
        toast.error(cause instanceof Error ? cause.message : t("Saving supplier failed."));
    } finally {
      lock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const field = (
    key: "name" | "code" | "phone" | "email" | "notes",
    label: string,
    props: Partial<React.ComponentProps<"input">> = {},
  ) => (
    <PurchaseInput
      type="text"
      label={label}
      value={draft[key]}
      autoComplete="off"
      dir="auto"
      onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
      {...props}
      className={key === "name" || key === "notes" ? "is-wide" : ""}
    />
  );

  return (
    <Dialog
      title={t(supplier ? "Edit supplier" : "New supplier")}
      closeLabel={t("Close supplier form")}
      busy={saving}
      typed={guard.dirty}
      onClose={guard.close}
      footer={
        <>
          {supplier && onShowProducts ? (
            <button
              type="button"
              className="sc-btn is-ghost sc-pu-foot-start"
              disabled={saving}
              onClick={() => {
                if (guard.close()) onShowProducts(supplier.id);
              }}
            >
              <Link2 aria-hidden="true" />
              {lang === "ar" ? "منتجات هالمورّد" : "This supplier's products"}
            </button>
          ) : null}
          <button type="button" className="sc-btn" disabled={saving} onClick={guard.close}>
            {t("Cancel")}
          </button>
          <button
            type="submit"
            form={formId}
            className="sc-btn is-primary"
            disabled={saving || !draft.name.trim()}
          >
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {t("Save supplier")}
          </button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={saving} className="sc-pu-fields">
          {field("name", t("Supplier name"), { placeholder: t("Supplier name") })}
          {field("phone", t("Phone"), { type: "tel", dir: "ltr" })}
          {field("email", t("Email"), { type: "email", dir: "ltr" })}
          {field("code", t("Code (optional)"), { dir: "ltr", placeholder: "SUP-001" })}
          <label className="sc-pu-tick">
            <input
              type="checkbox"
              className="sc-check"
              checked={draft.isActive}
              onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })}
            />
            {t("Active supplier")}
          </label>
          {field("notes", t("Internal notes"))}
        </fieldset>
      </form>
    </Dialog>
  );
}
