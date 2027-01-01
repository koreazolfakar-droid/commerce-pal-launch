import "@/dashboard/styles/care.css";
import { Loader2, ShieldOff } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "wouter";

import { useCareText } from "@/dashboard/care/useCareText";
import { useCareAccess } from "@/dashboard/care/CareAccessContext";
import { canUseCareArea, type CareArea } from "@/dashboard/care/domain";

export function CareUnavailable() {
  const { t } = useCareText();
  return (
    <section aria-labelledby="care-unavailable-title" className="sc-box sc-empty">
      <ShieldOff className="size-8" aria-hidden="true" />
      <div>
        <h1 id="care-unavailable-title" className="sc-side-title">
          {t("Repairs are not available to you")}
        </h1>
        <p>{t("Ask a Care administrator to give you access to this area.")}</p>
      </div>
      <Link href="/dashboard" className="sc-btn">
        {t("Back to dashboard")}
      </Link>
    </section>
  );
}

export function CareLoading() {
  const { t } = useCareText();
  return (
    <div role="status" className="sc-box sc-empty">
      <Loader2 className="size-5 animate-spin" aria-hidden="true" />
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
