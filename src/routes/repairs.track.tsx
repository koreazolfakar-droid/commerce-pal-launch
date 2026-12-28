import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2, MessageCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { CareRepairStatus } from "@/components/care/CareRepairStatus";
import { CareSkeleton } from "@/components/care/CareSkeleton";
import { CareTrackForm } from "@/components/care/CareTrackForm";
import { CareUnavailable } from "@/components/care/CareUnavailable";
import { careErrorText } from "@/components/care/careErrorText";
import { useCareCopy } from "@/components/care/useCareCopy";
import { useCareEntries } from "@/components/care/useCareEntries";
import { StoreLayout } from "@/components/StoreLayout";
import { Button } from "@/components/ui/button";
import { linkCareRepair, trackCareRepair } from "@/lib/care/api";
import { CareApiError } from "@/lib/care/apiErrors";
import {
  clearStoredCareTrack,
  readStoredCareTrack,
  storeCareTrack,
  type CareTrackPair,
} from "@/lib/care/trackingLink";
import type { CarePublicRepair } from "@/lib/care/types";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { STORE_NAME } from "@/lib/storeConfig";
import { whatsappUrl } from "@/lib/whatsapp";

export const Route = createFileRoute("/repairs/track")({
  head: () => ({
    meta: [
      { title: `Track a repair — ${STORE_NAME}` },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: TrackRepairPage,
});

type View =
  | { kind: "loading" }
  | { kind: "form"; message?: string }
  | { kind: "result"; repair: CarePublicRepair; pair: CareTrackPair };

function TrackRepairPage() {
  const { copy } = useCareCopy();
  const entries = useCareEntries();
  const [view, setView] = useState<View>({ kind: "loading" });

  // The head script already moved a link's pair from the fragment into this
  // tab's session storage; the page only ever reads it from there.
  useEffect(() => {
    if (!entries.ready || !entries.trackingOn) return;
    const pair = readStoredCareTrack(window.sessionStorage);
    if (!pair) {
      setView({ kind: "form" });
      return;
    }
    let cancelled = false;
    trackCareRepair(pair.reference, pair.code).then(
      (repair) => !cancelled && setView({ kind: "result", repair, pair }),
      (error: unknown) => {
        if (cancelled) return;
        if (error instanceof CareApiError && error.code === "not_found") {
          clearStoredCareTrack(window.sessionStorage);
        }
        setView({ kind: "form", message: careErrorText(copy, error, copy["track.notFound"]) });
      },
    );
    return () => {
      cancelled = true;
    };
    // copy only changes with the language; the lookup must not repeat for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries.ready, entries.trackingOn]);

  if (!entries.ready) {
    return (
      <StoreLayout>
        <CareSkeleton />
      </StoreLayout>
    );
  }
  if (!entries.trackingOn) {
    return (
      <StoreLayout>
        <CareUnavailable />
      </StoreLayout>
    );
  }

  return (
    <StoreLayout>
      <div className="store-page-shell mx-auto max-w-2xl px-4 py-8 sm:py-12">
        {view.kind === "result" ? (
          <TrackResult
            repair={view.repair}
            pair={view.pair}
            portalOn={entries.portalOn}
            signedIn={entries.signedIn}
            onAnother={() => {
              clearStoredCareTrack(window.sessionStorage);
              setView({ kind: "form" });
            }}
          />
        ) : (
          <>
            <h1 className="store-page-title text-2xl font-semibold tracking-tight">{copy["track.title"]}</h1>
            <p className="mt-2 text-sm text-muted-foreground text-pretty">{copy["track.lead"]}</p>
            {view.kind === "loading" ? (
              <div className="mt-8 flex justify-center" aria-busy="true">
                <Loader2
                  className="h-6 w-6 animate-spin text-muted-foreground"
                  aria-hidden="true"
                />
              </div>
            ) : (
              <div className="mt-6 rounded-xl border border-border bg-card p-5 sm:p-6">
                {view.message ? (
                  <p role="alert" className="mb-4 text-sm text-destructive">
                    {view.message}
                  </p>
                ) : null}
                <CareTrackForm
                  onTracked={(repair, pair) => {
                    storeCareTrack(window.sessionStorage, pair);
                    setView({ kind: "result", repair, pair });
                  }}
                />
              </div>
            )}
          </>
        )}
      </div>
    </StoreLayout>
  );
}

function TrackResult({
  repair,
  pair,
  portalOn,
  signedIn,
  onAnother,
}: {
  repair: CarePublicRepair;
  pair: CareTrackPair;
  portalOn: boolean;
  signedIn: boolean;
  onAnother: () => void;
}) {
  const { copy } = useCareCopy();
  const { openAuth } = useCustomerAuth();
  const { data: cms } = useQuery(cmsQueryOptions());
  const rawWhatsApp = cms?.settings["whatsapp_number"];
  const digits = typeof rawWhatsApp === "string" ? rawWhatsApp.replace(/\D/g, "") : "";
  const [linkState, setLinkState] = useState<
    { kind: "idle" } | { kind: "busy" } | { kind: "done" } | { kind: "error"; message: string }
  >({ kind: "idle" });

  const addToAccount = async () => {
    if (!signedIn) {
      openAuth();
      return;
    }
    setLinkState({ kind: "busy" });
    try {
      await linkCareRepair(pair.reference, pair.code);
      clearStoredCareTrack(window.sessionStorage);
      setLinkState({ kind: "done" });
    } catch (error) {
      setLinkState({ kind: "error", message: careErrorText(copy, error, copy["link.notFound"]) });
    }
  };

  return (
    <div data-testid="care-track-result">
      <h1 className="store-page-title sr-only">{copy["track.title"]}</h1>
      <CareRepairStatus repair={repair} />
      <div className="mt-8 grid gap-3 border-t border-border pt-6">
        {portalOn ? (
          linkState.kind === "done" ? (
            <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400" role="status">
              {copy["track.added"]}{" "}
              <Link
                to="/my-repairs/$reference"
                params={{ reference: repair.reference }}
                className="underline underline-offset-4"
              >
                {copy["nav.myRepairs"]}
              </Link>
            </p>
          ) : (
            <div className="grid gap-1.5">
              <Button
                type="button"
                onClick={addToAccount}
                disabled={linkState.kind === "busy"}
                className="h-11 justify-self-start"
              >
                {linkState.kind === "busy" ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                {copy["track.addToAccount"]}
              </Button>
              {!signedIn ? (
                <p className="text-xs text-muted-foreground">{copy["track.addToAccountHint"]}</p>
              ) : null}
              {linkState.kind === "error" ? (
                <p role="alert" className="text-sm text-destructive">
                  {linkState.message}
                </p>
              ) : null}
            </div>
          )
        ) : null}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <Button type="button" variant="outline" onClick={onAnother} className="h-11">
            {copy["track.another"]}
          </Button>
          <a
            href={whatsappUrl(
              `${copy["track.reference"]}: ${repair.reference}`,
              digits || undefined,
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-primary"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            {copy["unavailable.whatsapp"]}
          </a>
        </div>
        <p className="text-xs text-muted-foreground">{copy["track.privacy"]}</p>
        <p className="text-xs">
          <Link to="/repairs" className="text-muted-foreground hover:text-primary">
            {copy["hub.title"]}
          </Link>
        </p>
      </div>
    </div>
  );
}
