type PageResult<T> = { data: T[] | null; error: { message: string } | null };
type PagedQuery<T> = {
  order(
    column: string,
    options?: { ascending?: boolean },
  ): {
    range(from: number, to: number): PromiseLike<PageResult<T>>;
  };
};

/**
 * Rows per request. Must stay at or below the API's max-rows cap
 * (Supabase default 1000; the live API returned 393 rows in one response on
 * 2026-12-23), so a page with fewer rows than this is always the last page.
 */
export const LOAD_ALL_ROWS_PAGE_SIZE = 100;

/**
 * Read every page. A short page ends the read, so a table that fits in one
 * page costs one round trip instead of two (the old loop always fetched one
 * extra, empty page, which added a full Beirut-Sydney round trip per table).
 */
export async function loadAllRows<T>(query: PagedQuery<T>): Promise<PageResult<T>> {
  const ordered = query.order("id", { ascending: true });
  const data: T[] = [];
  while (true) {
    const page = await ordered.range(data.length, data.length + LOAD_ALL_ROWS_PAGE_SIZE - 1);
    if (page.error) return { data: null, error: page.error };
    const rows = page.data ?? [];
    data.push(...rows);
    if (rows.length < LOAD_ALL_ROWS_PAGE_SIZE) return { data, error: null };
  }
}

/** Keep IN filters within a bounded URL size, and paginate each batch. */
export async function loadRowsByIds<T>(
  ids: string[],
  query: (ids: string[]) => PagedQuery<T>,
): Promise<PageResult<T>> {
  const data: T[] = [];
  const unique = [...new Set(ids)];
  for (let start = 0; start < unique.length; start += 100) {
    const result = await loadAllRows(query(unique.slice(start, start + 100)));
    if (result.error) return { data: null, error: result.error };
    data.push(...(result.data ?? []));
  }
  return { data, error: null };
}
