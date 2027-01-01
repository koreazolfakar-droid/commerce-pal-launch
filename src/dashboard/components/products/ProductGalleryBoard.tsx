import { useState, type DragEvent, type ReactNode } from "react";
import { Image, ImagePlus, Images, Loader2, Star, Upload } from "lucide-react";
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
 * one add tile. With no photo yet there is the drop area with the places that
 * wait for photos beside it. The controls of the selected photo are the children.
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
  onLibrary,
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
  /** Opens the media library, where the page can take photos from it. */
  onLibrary?: () => void;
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
          aria-label={ar ? "اختر الصورة الرئيسية" : "Browse main image"}
        >
          <span className="pf-gallery-empty-icon">
            <Upload aria-hidden="true" className="size-5" />
          </span>
          <span className="pf-gallery-empty-title">
            <span>{ar ? "اسحب الصور لهون" : "Drop the photos here"}</span>
            <span>{ar ? "أضف صور" : "Add photos"}</span>
          </span>
          <span className="pf-gallery-empty-hint">
            {onLibrary
              ? ar ? "أو اختار من جهازك أو مكتبة الوسائط" : "or choose from your device or the media library"
              : ar ? "أو اختار من جهازك" : "or choose from your device"}
          </span>
        </button>
        {onLibrary ? (
          <button type="button" className="pf-gallery-library" onClick={onLibrary} disabled={disabled}>
            <Images aria-hidden="true" />
            <span>{ar ? "من المكتبة" : "From library"}</span>
          </button>
        ) : null}
        {[1, 2, 3].map((place) => (
          <span key={place} aria-hidden="true">
            <Image />
          </span>
        ))}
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
          {canAdd && onLibrary ? (
            <li className="pf-gallery-library-item">
              <button
                type="button"
                className="pf-gallery-add"
                onClick={onLibrary}
                disabled={disabled}
                aria-label={ar ? "أضف من المكتبة" : "Add from the library"}
                title={ar ? "أضف من المكتبة" : "Add from the library"}
              >
                <Images aria-hidden="true" className="size-5" />
              </button>
            </li>
          ) : null}
        </ul>
        {children}
      </div>
    </div>
  );
}
