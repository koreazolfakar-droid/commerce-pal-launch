import { useLanguage } from "@/dashboard/i18n";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** Previous and next with "2 / 5" between them; nothing when one page holds all. */
export default function CatalogPager({
  page,
  pageCount,
  onChange,
}: {
  /** Counted from 0. */
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
}) {
  const { t } = useLanguage();
  if (pageCount <= 1) return null;
  return (
    <>
      <button
        type="button"
        className="sc-btn is-icon"
        aria-label={t("Previous page")}
        disabled={page <= 0}
        onClick={() => onChange(page - 1)}
      >
        <ChevronLeft className="dashboard-directional" aria-hidden="true" />
      </button>
      <span dir="ltr" aria-live="polite">
        {page + 1} / {pageCount}
      </span>
      <button
        type="button"
        className="sc-btn is-icon"
        aria-label={t("Next page")}
        disabled={page + 1 >= pageCount}
        onClick={() => onChange(page + 1)}
      >
        <ChevronRight className="dashboard-directional" aria-hidden="true" />
      </button>
    </>
  );
}
