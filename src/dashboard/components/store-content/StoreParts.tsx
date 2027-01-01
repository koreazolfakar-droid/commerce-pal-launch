import { useLanguage } from "@/dashboard/i18n";
import { localizeMessage } from "@/dashboard/lib/toast";
import { ChevronDown, ImageOff } from "lucide-react";
import type { ReactNode } from "react";

/** On or off for one row; it changes at once. */
export function RowSwitch({
  label,
  checked,
  busy = false,
  disabled = false,
  onChange,
}: {
  label: string;
  checked: boolean;
  busy?: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={onChange}
      className="st-switch"
    >
      <i aria-hidden="true" />
    </button>
  );
}

/** The picture of a banner or card, or the words "No image". */
export function RowPicture({ src, children }: { src?: string; children?: ReactNode }) {
  const { t } = useLanguage();
  return (
    <span className="st-picture" data-empty={src ? undefined : ""}>
      {src ? (
        (children ?? <img src={src} alt="" loading="lazy" decoding="async" />)
      ) : (
        <>
          <ImageOff aria-hidden="true" />
          <span className="sr-only">{t("No image")}</span>
        </>
      )}
    </span>
  );
}

/** One titled part of an editor that folds away. */
export function Fold({
  title,
  text,
  badge,
  open,
  children,
}: {
  title: string;
  text?: ReactNode;
  badge?: ReactNode;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details open={open || undefined} className="st-fold">
      <summary>
        <span className="grow">
          <span className="st-fold-title">{title}</span>
          {text ? <span className="sc-sub-line">{text}</span> : null}
        </span>
        {badge}
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="st-fold-body">{children}</div>
    </details>
  );
}

/** Rows that stand in while a list loads. */
export function RowsSkeleton({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} className="st-rows st-skeleton">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} aria-hidden="true">
          <i className="is-picture" />
          <span>
            <i />
            <i className="is-short" />
          </span>
        </div>
      ))}
    </div>
  );
}

/** What failed, why, and the way to try again; what was loaded stays on the page. */
export function StoreLoadError({
  title,
  error,
  busy,
  onRetry,
}: {
  title: string;
  error: string;
  busy: boolean;
  onRetry: () => void;
}) {
  const { t } = useLanguage();
  const known = t(error);
  const detail = known === error ? localizeMessage(error) : known;
  return (
    <div role="alert" className="sc-notice" data-tone="bad">
      <span className="grow st-error">
        <b className="sc-strong">{title}</b>
        <span>{detail}</span>
      </span>
      <button type="button" className="sc-btn" disabled={busy} onClick={onRetry}>
        {t("Try again")}
      </button>
    </div>
  );
}

/** The phone in the preview panel: the store's home page with the live parts in place. */
export function PhoneFrame({ children }: { children: ReactNode }) {
  return (
    <div className="st-phone">
      <div className="st-phone-screen">{children}</div>
    </div>
  );
}

/** Grey tiles where the store shows its products. */
export function PhoneTiles({ count = 3 }: { count?: number }) {
  return (
    <div className="st-phone-tiles" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <i key={index} />
      ))}
    </div>
  );
}
