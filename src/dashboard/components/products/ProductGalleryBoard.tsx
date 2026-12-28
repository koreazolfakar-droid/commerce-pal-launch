import { useState, type DragEvent, type ReactNode } from "react";
import { ImagePlus, Loader2, Star, UploadCloud } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";

export type GalleryPhoto = {
  id: string;
  url: string;
  alt: string;
  primary: boolean;
  busy?: boolean;
};

const PHOTO_DRAG_TYPE = "application/x-space-call-photo";

/**
 * The product's photos: the selected one large, every photo as a thumbnail and
 * one add tile. With no photo yet there is one short drop area, never a row of
 * empty frames. The controls of the selected photo are the children.
 */
export default function ProductGalleryBoard({
  photos,
  selectedId,
  onSelect,
  onBrowse,
  onFiles,
  onReorder,
  canReorder,
  disabled,
  canAdd = true,
  hint,
  onSelectedLoad,
  children,
}: {
  /** In the order customers see them, main photo first. */
  photos: readonly GalleryPhoto[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onBrowse: () => void;
  onFiles: (files: File[]) => void;
  onReorder: (from: number, to: number) => void;
  canReorder: (from: number, to: number) => boolean;
  disabled: boolean;
  canAdd?: boolean;
  hint?: string;
  onSelectedLoad?: (image: HTMLImageElement) => void;
  children?: ReactNode;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [dragging, setDragging] = useState(false);
  const [draggedPhoto, setDraggedPhoto] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<number | null>(null);
  const selected = photos.find((photo) => photo.id === selectedId) ?? photos[0];
  const position = selected ? photos.indexOf(selected) + 1 : 0;

  const fileDrop = {
    onDragOver: (event: DragEvent) => {
      if (disabled || !canAdd || !event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setDragging(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setDragging(false);
      if (!disabled && canAdd) onFiles(Array.from(event.dataTransfer.files));
    },
  };

  if (!selected) {
    return (
      <div className="pf-gallery pf-gallery-empty" data-dragging={dragging} {...fileDrop}>
        <button
          type="button"
          onClick={onBrowse}
          disabled={disabled}
          data-add-image
          aria-label={ar ? "اختر الصورة الرئيسية" : "Browse main image"}
        >
          <span className="pf-gallery-empty-icon">
            <UploadCloud aria-hidden="true" className="size-5" />
          </span>
          <span className="pf-gallery-empty-title">
            {ar ? "اختر صور المنتج" : "Browse product images"}
          </span>
          <span className="pf-gallery-empty-hint">
            {hint ?? (ar ? "أو اسحبها لهون" : "or drop them here")}
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="pf-gallery" data-dragging={dragging} {...fileDrop}>
      <figure className="pf-gallery-stage">
        <img
          key={selected.url}
          src={selected.url}
          alt={selected.alt}
          onLoad={(event) => onSelectedLoad?.(event.currentTarget)}
        />
        <figcaption>
          {selected.primary ? (
            <span className="pf-gallery-badge">
              <Star aria-hidden="true" className="size-3 fill-current" /> {t("Primary")}
            </span>
          ) : (
            <span />
          )}
          <bdi dir="ltr" className="pf-gallery-count">
            {position}/{photos.length}
          </bdi>
        </figcaption>
        {selected.busy ? (
          <span className="pf-gallery-busy">
            <Loader2 aria-hidden="true" className="size-5 animate-spin" />
          </span>
        ) : null}
      </figure>
      <div className="pf-gallery-side">
        <ul className="pf-gallery-rail" aria-label={ar ? "كل صور المنتج" : "All product images"}>
          {photos.map((photo, index) => (
            <li
              key={photo.id}
              data-drop={dropTarget === index}
              draggable={!disabled && photos.some((_, to) => canReorder(index, to))}
              onDragStart={(event) => {
                event.dataTransfer.setData(PHOTO_DRAG_TYPE, String(index));
                event.dataTransfer.effectAllowed = "move";
                setDraggedPhoto(index);
              }}
              onDragEnd={() => {
                setDraggedPhoto(null);
                setDropTarget(null);
              }}
              onDragOver={(event) => {
                if (draggedPhoto === null || disabled || !canReorder(draggedPhoto, index)) return;
                event.preventDefault();
                setDropTarget(index);
              }}
              onDragLeave={() => setDropTarget((current) => (current === index ? null : current))}
              onDrop={(event) => {
                if (draggedPhoto === null) return;
                event.preventDefault();
                if (!disabled && canReorder(draggedPhoto, index)) onReorder(draggedPhoto, index);
                setDraggedPhoto(null);
                setDropTarget(null);
              }}
            >
              <button
                type="button"
                className="pf-gallery-thumb"
                aria-pressed={photo.id === selected.id}
                aria-label={`${ar ? `الصورة ${index + 1} من ${photos.length}` : `Image ${index + 1} of ${photos.length}`}${photo.primary ? ` (${t("Primary")})` : ""}`}
                onClick={() => onSelect(photo.id)}
              >
                <img src={photo.url} alt="" draggable={false} />
                {photo.primary ? (
                  <Star aria-hidden="true" className="pf-gallery-thumb-star" />
                ) : null}
                {photo.busy ? (
                  <Loader2 aria-hidden="true" className="pf-gallery-thumb-busy animate-spin" />
                ) : null}
              </button>
            </li>
          ))}
          {canAdd ? (
            <li>
              <button
                type="button"
                className="pf-gallery-add"
                onClick={onBrowse}
                disabled={disabled}
                aria-label={ar ? "أضف صوراً" : "Add images"}
                title={ar ? "أضف صوراً" : "Add images"}
              >
                <ImagePlus aria-hidden="true" className="size-5" />
              </button>
            </li>
          ) : null}
        </ul>
        {children}
      </div>
    </div>
  );
}
