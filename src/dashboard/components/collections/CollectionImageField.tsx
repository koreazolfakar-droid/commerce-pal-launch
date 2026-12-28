import { useState } from "react";
import { ImageOff, Layers3, Loader2 } from "lucide-react";
import CollectionTextField from "./CollectionTextField";
import { useCollectionText } from "./useCollectionText";
import { DashboardMediaPicker } from "@/dashboard/components/DashboardMediaPicker";
import { isImageAddress } from "@/dashboard/lib/collectionForm";
import { useDebouncedValue } from "@/dashboard/hooks/useDebouncedValue";

/** The picture as the store's Collections page shows it, and three ways to choose it. */
export default function CollectionImageField({
  value,
  title,
  error,
  onChange,
  onBlur,
}: {
  value: string;
  title: string;
  error?: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
}) {
  const { t, tr } = useCollectionText();
  // Not at every letter while an address is typed.
  const address = useDebouncedValue(value.trim(), 350);
  const shown = isImageAddress(address) ? address : "";
  // The result names its picture: a stored picture can load before any effect runs.
  const [result, setResult] = useState({ src: "", state: "loading" });
  const loaded = result.src === shown ? result.state : "loading";

  return (
    <div className="sc-col-media">
      <figure className="sc-col-tile" data-image-state={shown ? loaded : "empty"}>
        <div className="sc-col-tile-image">
          {shown && loaded !== "failed" ? (
            <img
              key={shown}
              src={shown}
              alt={title}
              onLoad={() => setResult({ src: shown, state: "ready" })}
              onError={() => setResult({ src: shown, state: "failed" })}
            />
          ) : null}
          {!shown ? (
            <Layers3 aria-hidden="true" />
          ) : loaded === "failed" ? (
            <ImageOff aria-hidden="true" />
          ) : loaded === "loading" ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : null}
        </div>
        <figcaption>
          <bdi>{title || t("Collection")}</bdi>
        </figcaption>
      </figure>
      <div className="sc-col-media-controls">
        <DashboardMediaPicker
          value={value}
          onChange={onChange}
          label="Collection image"
          preview={null}
        />
        <CollectionTextField
          name="imageUrl"
          label={t("Image URL")}
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          error={error}
          dir="ltr"
          placeholder="https://"
          hint={tr(
            "Shown on the store's Collections page and when the link is shared.",
            "تظهر في صفحة المجموعات في المتجر وعند مشاركة الرابط.",
          )}
        />
        {shown && loaded === "failed" ? (
          <p role="status" className="sc-col-warning">
            {tr(
              "This picture did not load, so shoppers may see an empty tile. Check the address, or upload the picture to the library.",
              "لم تُحمَّل هذه الصورة، وقد يرى الزبائن مكاناً فارغاً. تحقق من الرابط أو ارفع الصورة إلى المكتبة.",
            )}
          </p>
        ) : null}
      </div>
    </div>
  );
}
