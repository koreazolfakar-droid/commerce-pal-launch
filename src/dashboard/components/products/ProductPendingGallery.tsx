import { useState } from "react";
import { ArrowLeft, ArrowRight, Star, Trash2 } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import ProductGalleryBoard from "./ProductGalleryBoard";

type GalleryImage = { file: File; preview: string; altText: string };

/**
 * Photos of a product that is not saved yet. The first photo is the main one;
 * order, main photo, alternative text and removal act on the selected photo.
 */
export default function ProductPendingGallery({
  images,
  max,
  disabled,
  isUploaded,
  orderLocked,
  onBrowse,
  onLibrary,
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
  onLibrary: () => void;
  onFiles: (files: File[]) => void;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
  onAltText: (preview: string, altText: string) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const index = Math.max(
    0,
    images.findIndex((item) => item.preview === selectedId),
  );
  const image = images[index];
  const hint = ar
    ? "صورة أمامية واضحة أول شي، وبعدها الخلف والجوانب. بترتفع بعد حفظ المسودة."
    : "Add a clear front photo first, then the back and sides. They upload once the draft is saved.";
  return (
    <div className="pf-gallery-wrap" id="product-gallery-options">
      <ProductGalleryBoard
        photos={images.map((item, position) => ({
          id: item.preview,
          url: item.preview,
          alt: item.altText || item.file.name,
          primary: position === 0,
        }))}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onBrowse={onBrowse}
        onLibrary={onLibrary}
        onFiles={onFiles}
        onReorder={onMove}
        canReorder={(from, to) => !orderLocked && from !== to}
        canAdd={images.length < max}
        disabled={disabled}
      >
        {image ? (
          <div className="pf-photo-detail">
            <div
              className="pf-photo-actions"
              role="group"
              aria-label={ar ? `خيارات الصورة ${index + 1}` : `Options for image ${index + 1}`}
            >
              <span>
                <button
                  type="button"
                  disabled={disabled || orderLocked || index === 0}
                  onClick={() => onMove(index, 0)}
                >
                  <Star aria-hidden="true" className="size-3.5" />
                  {ar ? "اجعلها رئيسية" : "Set as main"}
                </button>
              </span>
              <span>
                <button
                  type="button"
                  className="is-icon"
                  disabled={disabled || orderLocked || index === 0}
                  aria-label={t("Move image earlier")}
                  title={t("Move image earlier")}
                  onClick={() => onMove(index, index - 1)}
                >
                  <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
                </button>
                <button
                  type="button"
                  className="is-icon"
                  disabled={disabled || orderLocked || index === images.length - 1}
                  aria-label={t("Move image later")}
                  title={t("Move image later")}
                  onClick={() => onMove(index, index + 1)}
                >
                  <ArrowRight aria-hidden="true" className="size-4 rtl:rotate-180" />
                </button>
                <button
                  type="button"
                  className="is-icon is-danger"
                  disabled={disabled || isUploaded(image.preview)}
                  aria-label={t("Remove image")}
                  title={t("Remove image")}
                  onClick={() => onRemove(index)}
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                </button>
              </span>
            </div>
            <label className="pf-photo-alt-field">
              <span>{ar ? "النص البديل للصورة" : "Image alternative text"}</span>
              <input
                placeholder={ar ? "وصف قصير للصورة" : "Short description of the photo"}
                maxLength={500}
                dir={image.altText ? "auto" : undefined}
                value={image.altText}
                disabled={isUploaded(image.preview)}
                onChange={(event) => onAltText(image.preview, event.target.value)}
              />
            </label>
          </div>
        ) : null}
      </ProductGalleryBoard>
      {images.length ? (
        <p className="pf-hint">
          <bdi dir="ltr">
            {images.length}/{max}
          </bdi>{" "}
          · {hint}
        </p>
      ) : null}
    </div>
  );
}
