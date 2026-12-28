import { ProductGridSkeleton } from "@/components/ProductGrid";
import { StoreLayout } from "@/components/StoreLayout";

export function CatalogPending() {
  return (
    <StoreLayout>
      <div aria-busy="true" className="store-page-shell mx-auto w-full max-w-7xl px-4 py-6">
        <div className="mb-6 h-8 w-48 rounded bg-muted motion-safe:animate-pulse" />
        <ProductGridSkeleton />
      </div>
    </StoreLayout>
  );
}
