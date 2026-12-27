import { useState, type DragEvent } from "react";
import { Image as ImageIcon } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";

/** The main photo, a drop area of the same size and two small slots, on one row. */
export default function ProductGalleryTiles({
  images,
  disabled,
  onBrowse,
  onFiles,
}: {
  /** Preview addresses, main photo first. */
  images: readonly string[];
  disabled: boolean;
  onBrowse: () => void;
  onFiles: (files: File[]) => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const [dragging, setDragging] = useState(false);
  const browse = ar ? "اختر صورة" : "Browse image";
  const drop = {
    onDragOver: (event: DragEvent) => {
      if (disabled || !event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setDragging(false);
      if (!disabled) onFiles(Array.from(event.dataTransfer.files));
    },
  };
  const tile = (index: number) => {
    const image = images[index];
    return (
      <button
        key={index}
        type="button"
        onClick={onBrowse}
        disabled={disabled}
        className={image ? "has-image" : undefined}
        aria-label={image
          ? ar ? `الصورة ${index + 1}، أضف صوراً` : `Image ${index + 1}, add images`
          : index === 0 ? (ar ? "اختر الصورة الرئيسية" : "Browse main image") : browse}
      >
        {image
          ? <img src={image} alt="" />
          : <><ImageIcon aria-hidden="true" /><span>{browse}</span></>}
      </button>
    );
  };
  return (
    <div className="pf-gallery" data-dragging={dragging} {...drop}>
      {tile(0)}
      {tile(1)}
      <div className="pf-gallery-stack">
        {tile(2)}
        {tile(3)}
      </div>
    </div>
  );
}
