import { useLanguage } from "@/dashboard/i18n";
import { localizeMessage } from "@/dashboard/lib/toast";
import { Loader2 } from "lucide-react";

/** The list and the open record while they load. */
export function CatalogSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="cb-split">
      <div className="sc-box cb-skeleton" aria-hidden="true">
        {Array.from({ length: 7 }, (_, index) => (
          <div key={index}>
            <i className="is-mark" />
            <span>
              <i />
              <i className="is-short" />
            </span>
          </div>
        ))}
      </div>
      <div className="sc-box cb-skeleton cb-record" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index}>
            <i className="is-mark" />
            <span>
              <i />
              <i className="is-short" />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CatalogLoadError({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: string;
  onRetry: () => void;
}) {
  const { t } = useLanguage();
  const detail = localizeMessage(error);
  return (
    <div role="alert" className="sc-notice" data-tone="bad">
      <span className="grow">
        <b className="sc-strong">{title}</b>
        {detail && detail !== title ? <span className="cb-error-detail">{detail}</span> : null}
      </span>
      <button type="button" className="sc-btn" onClick={onRetry}>
        {t("Retry")}
      </button>
    </div>
  );
}

/** Says that a change is on its way, over the page so nothing moves. */
export function CatalogSaving({ label }: { label: string }) {
  return (
    <p role="status" className="cb-saving">
      <Loader2 className="animate-spin" aria-hidden="true" />
      {label}
    </p>
  );
}
