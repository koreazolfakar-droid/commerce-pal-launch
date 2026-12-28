import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, Loader2, Search, X } from "lucide-react";

import { ProductImage } from "@/components/ProductImage";
import { collectionTitle } from "@/lib/collectionText";
import { storefrontSearchQueryOptions } from "@/lib/queries";
import { formatPrice, productPrimaryVariant } from "@/lib/productPricing";
import { useLanguage } from "@/lib/i18n";
import { warmSearch } from "@/lib/searchWarmup";
import { clearRecentSearches, readRecentSearches, rememberSearch } from "@/lib/recentSearches";

const MAX_PRODUCTS = 8;

/** Wraps each occurrence of the typed words in <mark> so shoppers see why a result matched. */
function Highlighted({ text, query }: { text: string; query: string }) {
  const words = query
    .split(/\s+/)
    .filter((word) => word.length > 1)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return <>{text}</>;
  const pattern = new RegExp(`(${words.join("|")})`, "giu");
  return (
    <>
      {text.split(pattern).map((part, index) =>
        index % 2 === 1 ? (
          <mark key={index} className="bg-transparent font-semibold text-foreground">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

export function SearchOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [returnFocusTo] = useState<HTMLElement | null>(() =>
    typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null),
  );
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [recent, setRecent] = useState<string[]>(() => readRecentSearches());
  const navigate = useNavigate();
  const { language, direction, t } = useLanguage();
  const ar = language === "ar";
  const query = term.trim();
  const listId = useId();

  useEffect(() => {
    // The catalogue is searched in the browser; start loading it the moment search opens.
    if (open) warmSearch();
  }, [open]);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), 150);
    return () => clearTimeout(timer);
  }, [query]);

  const { data, isFetching, isError, refetch } = useQuery({
    ...storefrontSearchQueryOptions(debounced),
    enabled: open && Boolean(debounced),
  });
  const busy = query !== debounced || isFetching;
  const products = useMemo(() => data?.products.slice(0, MAX_PRODUCTS) ?? [], [data]);
  const collections = data?.collections.slice(0, 6) ?? [];
  const totalProducts = data?.products.length ?? 0;

  useEffect(() => setActiveIndex(-1), [debounced]);

  const popular = ar
    ? ["آيفون", "سامسونج", "شاومي", "سماعات", "شاحن", "باور بانك"]
    : ["iPhone", "Samsung", "Xiaomi", "Earbuds", "Charger", "Power bank"];

  const goToResults = (value: string) => {
    const next = value.trim();
    if (!next) return;
    setRecent(rememberSearch(next));
    onClose();
    void navigate({ to: "/search", search: { q: next } });
  };

  const openProduct = (handle: string) => {
    if (query) setRecent(rememberSearch(query));
    onClose();
    void navigate({ to: "/product/$handle", params: { handle } });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const active = products[activeIndex];
    if (active && !busy) openProduct(active.node.handle);
    else goToResults(query);
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!products.length || busy) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % products.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (index <= 0 ? products.length - 1 : index - 1));
    }
  };

  const showResults = Boolean(query) && !busy && !isError && products.length > 0;
  const optionId = (index: number) => `${listId}-option-${index}`;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 hidden bg-foreground/30 backdrop-blur-sm sm:block" />
        <Dialog.Content
          dir={direction}
          aria-describedby={undefined}
          data-testid="search-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (returnFocusTo?.isConnected) returnFocusTo.focus();
          }}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-background focus:outline-none sm:inset-x-auto sm:left-1/2 sm:top-16 sm:bottom-auto sm:max-h-[calc(100dvh-8rem)] sm:w-[calc(100%-2rem)] sm:max-w-2xl sm:-translate-x-1/2 sm:rounded-xl sm:border sm:shadow-float"
        >
          <Dialog.Title className="sr-only">
            {ar ? "البحث عن المنتجات" : "Search products"}
          </Dialog.Title>
          <form
            onSubmit={submit}
            role="search"
            className="flex shrink-0 items-center gap-1 border-b px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-3 sm:py-2"
          >
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label={ar ? "إغلاق البحث" : "Close search"}
                className="grid size-11 shrink-0 place-items-center rounded-lg text-foreground hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring sm:hidden"
              >
                <ArrowLeft className="size-5 rtl:rotate-180" aria-hidden="true" />
              </button>
            </Dialog.Close>
            <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-lg bg-surface px-3 focus-within:ring-2 focus-within:ring-ring/40 sm:bg-transparent sm:px-1 sm:focus-within:ring-0">
              {busy && query ? (
                <Loader2
                  className="size-4 shrink-0 animate-spin text-muted-foreground"
                  aria-hidden="true"
                />
              ) : (
                <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              <input
                autoFocus
                type="search"
                role="combobox"
                aria-expanded={showResults}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={
                  showResults && activeIndex >= 0 ? optionId(activeIndex) : undefined
                }
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                onKeyDown={onInputKeyDown}
                placeholder={ar ? "ابحث عن منتج أو علامة تجارية…" : "Search for products..."}
                aria-label={ar ? "البحث عن المنتجات" : "Search products"}
                enterKeyHint="search"
                autoComplete="off"
                className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-[15px] [&::-webkit-search-cancel-button]:hidden"
              />
              {term ? (
                <button
                  type="button"
                  onClick={() => setTerm("")}
                  aria-label={ar ? "مسح البحث" : "Clear search"}
                  className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="hidden h-9 shrink-0 rounded-md px-3 text-sm font-medium text-muted-foreground hover:bg-surface hover:text-foreground sm:block"
              >
                {ar ? "إغلاق" : "Close"}
              </button>
            </Dialog.Close>
          </form>

          <div
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:flex-initial"
            aria-busy={busy}
          >
            {!query ? (
              <div className="space-y-6">
                {recent.length > 0 && (
                  <section>
                    <div className="mb-1 flex items-center justify-between gap-3">
                      <h3 className="text-xs font-semibold text-muted-foreground">
                        {ar ? "عمليات البحث الأخيرة" : "Recent searches"}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setRecent(clearRecentSearches())}
                        className="min-h-9 text-xs font-medium text-primary hover:underline"
                      >
                        {ar ? "مسح" : "Clear"}
                      </button>
                    </div>
                    <ul>
                      {recent.map((item) => (
                        <li key={item}>
                          <button
                            type="button"
                            onClick={() => setTerm(item)}
                            className="flex min-h-11 w-full items-center gap-3 rounded-md px-1 text-start text-sm text-foreground hover:bg-surface"
                          >
                            <Search
                              className="size-4 shrink-0 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <span className="truncate">{item}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                <section>
                  <h3 className="mb-2 text-xs font-semibold text-muted-foreground">
                    {ar ? "الأكثر بحثًا" : "Popular"}
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {popular.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => setTerm(suggestion)}
                        className="min-h-10 rounded-md border px-3.5 py-2 text-[13px] font-medium text-foreground hover:border-primary/40 hover:text-primary"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            ) : busy && !data ? (
              <p role="status" className="py-8 text-center text-sm text-muted-foreground">
                {ar ? "جارٍ البحث…" : "Searching…"}
              </p>
            ) : isError ? (
              <div role="alert" className="py-6 text-center text-sm">
                <p>
                  {ar
                    ? "تعذّر تحميل النتائج. حاول مجددًا."
                    : "Search could not load. Please try again."}
                </p>
                <button
                  type="button"
                  onClick={() => void refetch()}
                  className="mt-3 min-h-11 rounded-md border px-4 text-primary"
                >
                  {t("tryAgain")}
                </button>
              </div>
            ) : !data || (data.products.length === 0 && data.collections.length === 0) ? (
              <div role="status" className="py-8 text-center">
                <p className="text-sm font-medium text-foreground">
                  {ar ? `لا نتائج لـ "${query}"` : `No results for "${query}"`}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {ar
                    ? "جرّب اسم المنتج أو الماركة أو نوعه، مثل شاحن أو سماعات."
                    : "Try a product name, brand or type, like charger or earbuds."}
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {collections.length > 0 && (
                  <section>
                    <h3 className="mb-2 text-xs font-semibold text-muted-foreground">
                      {ar ? "المجموعات" : "Collections"}
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {collections.map((collection) => (
                        <Link
                          key={collection.id}
                          to="/collections/$handle"
                          params={{ handle: collection.handle }}
                          onClick={() => {
                            setRecent(rememberSearch(query));
                            onClose();
                          }}
                          className="inline-flex min-h-10 items-center rounded-md border px-3.5 py-2 text-[13px] font-medium hover:border-primary/40 hover:text-primary"
                        >
                          <bdi>{collectionTitle(collection, language)}</bdi>
                        </Link>
                      ))}
                    </div>
                  </section>
                )}
                {products.length > 0 && (
                  <section>
                    <h3 className="mb-1 text-xs font-semibold text-muted-foreground">
                      {ar ? "المنتجات" : "Products"}
                    </h3>
                    <ul
                      id={listId}
                      role="listbox"
                      aria-label={ar ? "المنتجات" : "Products"}
                      className="divide-y"
                    >
                      {products.map((product, index) => {
                        const node = product.node;
                        const displayTitle = ar && node.titleAr?.trim() ? node.titleAr : node.title;
                        const image = node.images.edges[0]?.node;
                        const price =
                          productPrimaryVariant(product)?.price ?? node.priceRange.minVariantPrice;
                        const active = index === activeIndex;
                        return (
                          <li
                            key={node.id}
                            id={optionId(index)}
                            role="option"
                            aria-selected={active}
                          >
                            <Link
                              to="/product/$handle"
                              params={{ handle: node.handle }}
                              tabIndex={-1}
                              onClick={() => {
                                setRecent(rememberSearch(query));
                                onClose();
                              }}
                              onMouseEnter={() => setActiveIndex(index)}
                              className={
                                "flex min-w-0 items-center gap-3 rounded-md px-2 py-2.5 " +
                                (active ? "bg-surface" : "hover:bg-surface")
                              }
                            >
                              <ProductImage
                                url={image?.thumbnailUrl ?? image?.url}
                                fallbackUrl={image?.url}
                                alt={image?.altText ?? displayTitle}
                                size={96}
                                className="!size-12 shrink-0 rounded-md"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="line-clamp-2 break-words text-sm text-foreground/85">
                                  <Highlighted text={displayTitle} query={query} />
                                </p>
                                {node.vendor && (
                                  <p className="truncate text-xs text-muted-foreground">
                                    {node.vendor}
                                  </p>
                                )}
                              </div>
                              <bdi className="shrink-0 text-sm font-semibold tabular-nums">
                                {formatPrice(price.amount, price.currencyCode)}
                              </bdi>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}
              </div>
            )}
          </div>
          {query && totalProducts > 0 ? (
            <div className="shrink-0 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => goToResults(query)}
                className="flex min-h-11 w-full items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
              >
                {ar
                  ? `عرض كل النتائج (${totalProducts})`
                  : `View all ${totalProducts} result${totalProducts === 1 ? "" : "s"}`}
              </button>
            </div>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
