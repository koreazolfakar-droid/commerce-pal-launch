import { useState } from "react";
import { ChevronDown, Star, Trash2 } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import ProductGalleryTiles from "./ProductGalleryTiles";

type GalleryImage = { file: File; preview: string; altText: string };

/**
 * Photos of a product that is not saved yet: the main photo, one drop area and
 * two small slots on one row. Order, main photo, alternative text and removal
 * are under "More gallery options".
 */
export default function ProductPendingGallery({
  images,
  max,
  disabled,
  isUploaded,
  orderLocked,
  onBrowse,
  onFiles,
  onMove,
  onRemove,
  onAltText,
}: {
  images: readonly GalleryImage[];
  max: number;
  disabled: boolean;
  /** Photos already sent to the store during an unfinished save. */
  isUploaded: (preview: string) => boolean;
  orderLocked: boolean;
  onBrowse: () => void;
  onFiles: (files: File[]) => void;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
  onAltText: (preview: string, altText: string) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2.5">
      <ProductGalleryTiles
        images={images.map((image) => image.preview)}
        disabled={disabled}
        onBrowse={onBrowse}
        onFiles={onFiles}
      />
      <button
        type="button"
        className="pf-link"
        aria-expanded={open && images.length > 0}
        aria-controls="product-gallery-options"
        disabled={!images.length}
        onClick={() => setOpen((current) => !current)}
      >
        {ar ? "خيارات إضافية للصور" : "More gallery options"}
        <bdi dir="ltr">({images.length}/{max})</bdi>
        <ChevronDown aria-hidden="true" className={`size-3.5 transition-transform ${open && images.length ? "rotate-180" : ""}`} />
      </button>
      <p className="pf-hint">
        {ar ? "حطّ صورة أمامية واضحة أول شي، وبعدها الخلف والجوانب. بترتفع بعد حفظ المسودة." : "Add a clear front photo first, then the back and sides. They upload once the draft is saved."}
      </p>
      <ul id="product-gallery-options" className="pf-gallery-options" hidden={!open || !images.length}>
        {images.map((image, index) => (
          <li key={image.preview}>
            <img src={image.preview} alt={image.file.name} />
            <input
              aria-label={`${ar ? "النص البديل للصورة" : "Image alternative text"} ${index + 1}`}
              placeholder={ar ? "النص البديل" : "Alt text"}
              maxLength={500}
              value={image.altText}
              disabled={isUploaded(image.preview)}
              onChange={(event) => onAltText(image.preview, event.target.value)}
            />
            <span className="pf-gallery-tools">
              {index === 0 ? (
                <span className="pf-gallery-primary">{t("Primary")}</span>
              ) : (
                <button type="button" disabled={disabled || orderLocked} onClick={() => onMove(index, 0)}
                  aria-label={ar ? `اجعل الصورة ${index + 1} رئيسية` : `Set image ${index + 1} as main`}>
                  <Star aria-hidden="true" className="size-3.5" />
                </button>
              )}
              <button type="button" disabled={disabled || orderLocked || index === 0}
                aria-label={t("Move image earlier")} onClick={() => onMove(index, index - 1)}>↑</button>
              <button type="button" disabled={disabled || orderLocked || index === images.length - 1}
                aria-label={t("Move image later")} onClick={() => onMove(index, index + 1)}>↓</button>
              <button type="button" disabled={disabled || isUploaded(image.preview)}
                aria-label={t("Remove image")} onClick={() => onRemove(index)} className="is-danger">
                <Trash2 aria-hidden="true" className="size-3.5" />
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
