/** Skeletons use the same horizontal geometry as the live product and brand rails.
 * This reserves media and copy space before deferred sections hydrate. */
export function ProductRailSkeleton() {
  return (
    <div className="product-rail min-w-0 overflow-hidden" aria-hidden="true" data-testid="product-rail-skeleton">
      <div className="scroll-rail product-rail-items product-swipe-rail">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="flex min-w-0 flex-col">
            {/* Same 5:4 stage and spacing as the home card, so nothing jumps when it loads. */}
            <div className="shimmer aspect-[5/4] w-full rounded-[12px] bg-surface" />
            <div className="shimmer mt-2.5 h-3.5 w-4/5 rounded bg-surface" />
            <div className="shimmer mt-6 h-3 w-1/2 rounded bg-surface sm:mt-7" />
            <div className="shimmer mt-2.5 h-4 w-2/5 rounded bg-surface sm:mt-3" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function BrandRailSkeleton() {
  return (
    <div aria-hidden="true" className="home-rail-section overflow-hidden">
      <div className="home-section-header">
        <span className="shimmer h-[calc(1.25*var(--sc-text-title))] w-32 rounded-md bg-surface" />
      </div>
      <div className="flex gap-3 py-1 sm:gap-4">
        {Array.from({ length: 5 }, (_, index) => (
          <div
            key={index}
            className="shimmer h-14 w-[5.75rem] shrink-0 rounded-xl bg-surface sm:h-16"
          />
        ))}
      </div>
    </div>
  );
}

/** Shares one category-placeholder geometry with the CMS category rail. */
export function HomeCategorySkeletonItems() {
  return (
    <>
      {Array.from({ length: 5 }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className="flex w-[4rem] shrink-0 snap-start flex-col items-center gap-2 px-0 py-1 sm:w-[6.65rem] sm:gap-2.5 sm:px-0.5 lg:w-[7.15rem]"
        >
          <span className="shimmer h-[4rem] w-[4rem] rounded-xl bg-surface sm:h-[5.65rem] sm:w-[5.65rem] lg:h-[6rem] lg:w-[6rem]" />
          <span className="flex min-h-[2.1rem] w-full justify-center sm:min-h-[2.2rem]">
            <span className="shimmer mt-0.5 h-3 w-14 rounded bg-surface" />
          </span>
        </div>
      ))}
    </>
  );
}

/** Matches the real category-section dimensions while navigation data loads. */
export function HomeCategorySkeleton() {
  return (
    <section
      aria-hidden="true"
      className="home-rail-section overflow-hidden"
      data-testid="home-category-skeleton"
    >
      <div className="home-section-header">
        <span className="shimmer h-[calc(1.25*var(--sc-text-title))] w-40 rounded-md bg-surface" />
      </div>
      <div className="relative -mx-4 sm:mx-0">
        <div className="category-home-rail flex snap-x snap-proximity gap-3 overflow-x-auto px-4 pe-10 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-4 sm:px-0 sm:pe-0 lg:gap-5">
          <HomeCategorySkeletonItems />
        </div>
      </div>
    </section>
  );
}
