import { RefreshCw } from "lucide-react";
import { useCollectionText } from "./useCollectionText";

/** What could not be read, why, and the way to read it again. */
export default function CollectionLoadError({
  message,
  busy = false,
  onRetry,
}: {
  message: string;
  busy?: boolean;
  onRetry: () => void;
}) {
  const { t } = useCollectionText();
  return (
    <div role="alert" className="sc-notice sc-col-load-error" data-tone="bad">
      <div className="grow">
        <b className="sc-strong">{t("Unable to refresh this section")}</b>
        <p>{message}</p>
        <p>
          {t(
            "Your existing data and unsaved edits are kept. Try again when the connection is available.",
          )}
        </p>
      </div>
      <button type="button" className="sc-btn" onClick={onRetry} disabled={busy}>
        <RefreshCw className={busy ? "animate-spin" : undefined} aria-hidden="true" />
        {t("Try again")}
      </button>
    </div>
  );
}
