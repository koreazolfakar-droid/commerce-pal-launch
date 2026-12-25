/** What the server renders for a Care page: no Care data is fetched on the server. */
export function CareSkeleton() {
  return (
    <div className="store-page-shell mx-auto max-w-5xl px-4 py-10" aria-busy="true">
      <div className="h-7 w-48 animate-pulse rounded bg-muted motion-reduce:animate-none" />
      <div className="mt-3 h-4 w-72 max-w-full animate-pulse rounded bg-muted motion-reduce:animate-none" />
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <div className="h-56 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
        <div className="h-56 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
      </div>
    </div>
  );
}
