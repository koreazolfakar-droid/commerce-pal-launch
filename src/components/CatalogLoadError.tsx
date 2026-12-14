import { Link, useRouter } from "@tanstack/react-router";
import { RotateCcw } from "lucide-react";
import { useEffect } from "react";

import { StoreLayout } from "@/components/StoreLayout";
import { useLanguage } from "@/lib/i18n";
import { reportRuntimeError } from "@/lib/runtime-error-reporting";

/**
 * Route-level error state for catalog pages. Keeps the store header and bottom
 * navigation so a temporary catalog outage never strands the shopper on a bare
 * error screen.
 */
export function CatalogLoadError({ error, reset }: { error: unknown; reset: () => void }) {
  const router = useRouter();
  const { t } = useLanguage();

  useEffect(() => {
    reportRuntimeError(error, { boundary: "catalog_route_error_component" });
  }, [error]);

  return (
    <StoreLayout>
      <section
        role="alert"
        data-testid="catalog-load-error"
        className="mx-auto flex w-full max-w-md flex-col items-center px-4 py-16 text-center sm:py-24"
      >
        <h1 className="text-lg font-semibold text-foreground">{t("catalogLoadError")}</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {t("catalogLoadErrorDetail")}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              void router.invalidate();
              reset();
            }}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            {t("tryAgain")}
          </button>
          <Link
            to="/"
            className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("goHome")}
          </Link>
        </div>
      </section>
    </StoreLayout>
  );
}
