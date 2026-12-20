import { Loader2, ShieldOff } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "wouter";

import { useCareText } from "@/dashboard/care/useCareText";
import { useCareAccess } from "@/dashboard/care/CareAccessContext";
import { canUseCareArea, type CareArea } from "@/dashboard/care/domain";

export function CareUnavailable() {
  const { t } = useCareText();
  return (
    <section
      aria-labelledby="care-unavailable-title"
      className="dashboard-catalog-panel grid min-h-[320px] place-items-center rounded-2xl border border-border bg-card px-6 py-14 text-center"
    >
      <div className="max-w-md">
        <ShieldOff className="mx-auto size-8 text-slate-300" aria-hidden="true" />
        <h1 id="care-unavailable-title" className="mt-3 text-base font-bold text-foreground">
          {t("Repairs are not available to you")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("Ask a Care administrator to give you access to this area.")}
        </p>
        <Link href="/dashboard" className="dashboard-button mt-5 inline-flex">
          {t("Back to dashboard")}
        </Link>
      </div>
    </section>
  );
}

export function CareLoading() {
  const { t } = useCareText();
  return (
    <div
      role="status"
      className="grid min-h-[320px] place-items-center rounded-2xl border border-border bg-card"
    >
      <Loader2 className="size-6 animate-spin text-primary" aria-hidden="true" />
      <span className="sr-only">{t("Loading…")}</span>
    </div>
  );
}

/**
 * Renders the page only for staff whose capabilities cover the area. Pages
 * behind it call no data functions otherwise; the server enforces access too.
 */
export function CareGate({ area, children }: { area: CareArea; children: ReactNode }) {
  const access = useCareAccess();
  if (access.status === "loading") return <CareLoading />;
  if (!canUseCareArea(access.capabilities, area)) return <CareUnavailable />;
  return <>{children}</>;
}
