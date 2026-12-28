import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCollectionText } from "./useCollectionText";

export default function CollectionPager({
  offset,
  shown,
  total,
  limit,
  busy,
  onOffset,
}: {
  offset: number;
  shown: number;
  total: number;
  limit: number;
  busy: boolean;
  onOffset: (offset: number) => void;
}) {
  const { t, tr } = useCollectionText();
  if (total <= limit && offset === 0) return null;
  const last = offset + shown >= total;
  return (
    <nav className="sc-col-pager" aria-label={tr("Product pages", "صفحات المنتجات")}>
      <span role="status">
        {tr("Showing", "المعروض")}{" "}
        <bdi dir="ltr">
          {shown ? offset + 1 : 0}–{offset + shown}
        </bdi>{" "}
        {tr("of", "من")} <bdi>{total}</bdi>
      </span>
      <span className="sc-col-pager-buttons">
        <button
          type="button"
          className="sc-catalog-button"
          disabled={busy || offset === 0}
          onClick={() => onOffset(Math.max(0, offset - limit))}
        >
          <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
          {t("Previous")}
        </button>
        <button
          type="button"
          className="sc-catalog-button"
          disabled={busy || last}
          onClick={() => onOffset(offset + limit)}
        >
          {t("Next")}
          <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
        </button>
      </span>
    </nav>
  );
}
