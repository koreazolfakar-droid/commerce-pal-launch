import { useCallback, useEffect, useRef, useState } from "react";
import {
  listCollectionProducts,
  type CollectionProduct,
  type CollectionProductQuery,
} from "@/dashboard/data/collections";

type Page = { items: CollectionProduct[]; total: number };

/**
 * One page of products at a time. The old page stays visible while the next one
 * loads, and an answer that arrives after a newer question is dropped.
 */
export function useCollectionProductPage(
  collectionId: string,
  { membership, search, brandId, categoryId, status, offset, limit }: CollectionProductQuery,
) {
  const [page, setPage] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const next = await listCollectionProducts(collectionId, {
        membership,
        search,
        brandId,
        categoryId,
        status,
        offset,
        limit,
      });
      if (current === request.current) setPage(next);
      return true;
    } catch (cause) {
      if (current === request.current) setError(cause);
      return false;
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [collectionId, membership, search, brandId, categoryId, status, offset, limit]);

  useEffect(() => {
    void load();
    return () => {
      request.current += 1;
    };
  }, [load]);

  // "Undo" can be pressed long after it was offered: always read the page on screen.
  const latest = useRef(load);
  latest.current = load;
  const reload = useCallback(() => latest.current(), []);

  /** False when staff asked for another page or search meanwhile: read that one instead. */
  const showPage = useCallback(
    (next: Page) => {
      if (latest.current !== load) return false;
      setPage(next);
      return true;
    },
    [load],
  );

  return { page, showPage, loading, error, reload };
}
