import { createFileRoute, Link } from "@tanstack/react-router";

import { CategoryGlyph } from "@/components/CategoryGlyph";
import { CatalogLoadError } from "@/components/CatalogLoadError";
import { StoreLayout } from "@/components/StoreLayout";
import { publicSupabase } from "@/integrations/supabase/publicClient";
import { categoryLabel, useLanguage } from "@/lib/i18n";
import { cdnImage } from "@/lib/image";
import { catalogQueryOptions } from "@/lib/queries";
import { absoluteUrl, canonicalLink } from "@/lib/seo";
import { STORE_NAME } from "@/lib/storeConfig";
import type { CatalogFacet } from "@/lib/taxonomy";
import { cn } from "@/lib/utils";

type ManagedStoreCategory = {
  name: string;
  name_ar: string | null;
  slug: string;
  image_url: string | null;
  sort_order: number;
};

type CategoryDisplayItem = {
  slug: string;
  label: string;
  imageUrl: string | undefined;
  glyphSlug: string;
};

async function fetchManagedStoreCategories(): Promise<ManagedStoreCategory[] | null> {
  const { data, error } = await publicSupabase
    .from("store_categories")
    .select("name,name_ar,slug,image_url,sort_order")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (error) return null;
  return (data ?? []) as ManagedStoreCategory[];
}

export const Route = createFileRoute("/categories")({
  errorComponent: CatalogLoadError,
  loader: async ({ context }) => {
    const managedCategories = await context.queryClient.fetchQuery({
      queryKey: ["supabase", "category-directory"],
      queryFn: fetchManagedStoreCategories,
      staleTime: 60_000,
    });
    // Serialize only plain fallback labels, never the catalogue's React icons.
    const categories = managedCategories === null
      ? (await context.queryClient.fetchQuery(catalogQueryOptions())).categories.map(
          ({ slug, label, count }) => ({ slug, label, count }),
        )
      : [];
    return { managedCategories, categories };
  },
  head: () => ({
    meta: [
      { title: `Categories — ${STORE_NAME}` },
      {
        name: "description",
        content: `Browse all product categories available at ${STORE_NAME}.`,
      },
      { property: "og:title", content: `Categories — ${STORE_NAME}` },
      { property: "og:type", content: "website" },
      { property: "og:url", content: absoluteUrl("/categories") },
    ],
    links: [canonicalLink("/categories")],
  }),
  component: CategoriesPage,
});

function CategoriesPage() {
  const { managedCategories, categories } = Route.useLoaderData();
  const { language } = useLanguage();

  const items: CategoryDisplayItem[] =
    managedCategories !== null
      ? managedCategories.map((category: ManagedStoreCategory) => ({
          slug: category.slug,
          label:
            language === "ar" && category.name_ar?.trim()
              ? category.name_ar.trim()
              : category.name,
          imageUrl: cdnImage(category.image_url || undefined, 240),
          glyphSlug: category.slug,
        }))
      : categories.map((category: CatalogFacet) => ({
          slug: category.slug,
          label: categoryLabel(category, language),
          imageUrl: undefined,
          glyphSlug: category.slug,
        }));

  return (
    <StoreLayout>
      <div className="store-page-shell mx-auto w-full max-w-7xl px-4 py-5 sm:py-9 lg:px-6">
        <header className="mb-4 max-w-2xl sm:mb-7">
          <h1 className="store-page-title text-[1.625rem] font-bold leading-[1.2] tracking-[-0.025em] sm:text-4xl">
            {language === "ar" ? "الفئات" : "Categories"}
          </h1>
        </header>

        <div
          className="grid grid-cols-3 gap-x-3 gap-y-[1.125rem] min-[480px]:grid-cols-4 sm:grid-cols-5 sm:gap-x-4 sm:gap-y-6 lg:grid-cols-7"
          role="list"
          aria-label={language === "ar" ? "تصنيفات المتجر" : "Store categories"}
        >
          {items.map((category: CategoryDisplayItem) => (
            <Link
              key={category.slug}
              to="/category/$slug"
              params={{ slug: category.slug }}
              role="listitem"
              aria-label={category.label}
              className="group flex min-w-0 flex-col gap-2 rounded-xl text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <span
                className={cn(
                  "grid aspect-square w-full place-items-center overflow-hidden rounded-xl border border-border transition-colors duration-150 group-hover:border-foreground/30",
                  // Dashboard artwork has a white background, so its tile stays white in dark mode.
                  category.imageUrl ? "bg-white" : "bg-card",
                )}
                aria-hidden="true"
              >
                {category.imageUrl ? (
                  <img
                    src={category.imageUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    width={240}
                    height={240}
                    className="h-full w-full object-contain p-2"
                  />
                ) : (
                  <CategoryGlyph slug={category.glyphSlug} className="h-4/5 w-4/5" />
                )}
              </span>

              <h2 className="line-clamp-2 max-w-full text-[13px] font-semibold leading-[1.3] tracking-[-0.01em] text-foreground transition-colors group-hover:text-primary sm:text-sm">
                {category.label}
              </h2>
            </Link>
          ))}
        </div>
      </div>
    </StoreLayout>
  );
}
