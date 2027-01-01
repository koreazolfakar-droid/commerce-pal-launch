import { useLanguage } from "@/dashboard/i18n";
import { SlidersHorizontal, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** A picture chosen on this device, before it is uploaded. */
export function useFilePreview(file: File | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) {
      setUrl("");
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

/** A picture with what can be done with it: choose, adjust, remove. */
export default function PictureField({
  title,
  hint,
  wide = false,
  preview,
  hasPicture,
  uploadLabel,
  removeLabel,
  adjustLabel,
  accept,
  disabled,
  onFile,
  onAdjust,
  onRemove,
  children,
}: {
  title: string;
  hint?: string;
  /** A cover: a strip instead of a tile. */
  wide?: boolean;
  preview: ReactNode;
  hasPicture: boolean;
  uploadLabel: string;
  removeLabel: string;
  adjustLabel: string;
  accept: string;
  disabled: boolean;
  onFile: (file: File) => void;
  onAdjust: () => void;
  onRemove: () => void;
  children?: ReactNode;
}) {
  const { t } = useLanguage();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="cb-picture" data-wide={wide || undefined}>
      {wide ? <p className="sc-strong">{title}</p> : null}
      <div className="cb-picture-frame">{preview}</div>
      <div className="cb-picture-text">
        {wide ? null : <p className="sc-strong">{title}</p>}
        {hint ? <p className="sc-muted">{hint}</p> : null}
        <div className="cb-picture-actions">
          <input
            ref={input}
            type="file"
            accept={accept}
            aria-label={`${title}: ${t("Upload")}`}
            className="sr-only"
            tabIndex={-1}
            disabled={disabled}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.currentTarget.value = "";
              if (file) onFile(file);
            }}
          />
          <button
            type="button"
            className="sc-btn"
            disabled={disabled}
            onClick={() => input.current?.click()}
          >
            <Upload aria-hidden="true" />
            {uploadLabel}
          </button>
          {hasPicture ? (
            <>
              <button type="button" className="sc-btn" disabled={disabled} onClick={onAdjust}>
                <SlidersHorizontal aria-hidden="true" />
                {adjustLabel}
              </button>
              <button
                type="button"
                className="sc-btn is-ghost is-danger"
                disabled={disabled}
                onClick={onRemove}
              >
                <Trash2 aria-hidden="true" />
                {removeLabel}
              </button>
            </>
          ) : null}
        </div>
        {children}
      </div>
    </div>
  );
}
