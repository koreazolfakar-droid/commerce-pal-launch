import { lazy, Suspense, useId, useState } from "react";
import { Camera, Search } from "lucide-react";
import Dialog from "@/dashboard/components/page/Dialog";
import { useLanguage } from "@/dashboard/i18n";

const CameraScanner = lazy(() =>
  import("@/dashboard/components/receiving/CameraScanner").then((module) => ({
    default: module.CameraScanner,
  })),
);

/** Finds an item by its code: the camera, a barcode reader or typing. */
export default function InventoryScanDialog({
  onCode,
  onClose,
}: {
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const formId = useId();
  const [code, setCode] = useState("");
  const [camera, setCamera] = useState(true);
  const find = (value: string) => {
    if (value.trim()) onCode(value.trim());
  };
  return (
    <Dialog
      title={ar ? "مسح باركود" : "Scan a barcode"}
      subtitle={
        ar ? "وجّه الكاميرا على الباركود، أو اكتبو." : "Point the camera at the barcode, or type it."
      }
      typed={code !== ""}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="sc-btn is-tall" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button
            type="submit"
            form={formId}
            className="sc-btn is-tall is-primary"
            disabled={!code.trim()}
          >
            {ar ? "لاقي المنتج" : "Find item"}
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="sc-inv-form"
        onSubmit={(event) => {
          event.preventDefault();
          find(code);
        }}
      >
        {camera ? (
          <Suspense fallback={<div className="sc-inv-camera-wait" role="status" />}>
            <CameraScanner onCode={find} onClose={() => setCamera(false)} />
          </Suspense>
        ) : (
          <button type="button" className="sc-btn is-tall" onClick={() => setCamera(true)}>
            <Camera aria-hidden="true" />
            {ar ? "شغّل الكاميرا" : "Turn on the camera"}
          </button>
        )}
        <label className="sc-field-line">
          <span>{ar ? "الباركود أو SKU" : "Barcode or SKU"}</span>
          <span className="sc-field">
            <Search className="size-4" aria-hidden="true" />
            <input
              value={code}
              onChange={(event) => setCode(event.target.value)}
              dir="ltr"
              autoComplete="off"
              className="sc-field-input"
            />
          </span>
        </label>
      </form>
    </Dialog>
  );
}
