import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ClipboardList, PackageSearch, Wrench } from "lucide-react";
import type { ReactNode } from "react";

import { CareSkeleton } from "@/components/care/CareSkeleton";
import { CareTrackForm } from "@/components/care/CareTrackForm";
import { CareUnavailable } from "@/components/care/CareUnavailable";
import { useCareCopy } from "@/components/care/useCareCopy";
import { useCareEntries } from "@/components/care/useCareEntries";
import { StoreLayout } from "@/components/StoreLayout";
import { Button } from "@/components/ui/button";
import { storeCareTrack } from "@/lib/care/trackingLink";
import { STORE_NAME } from "@/lib/storeConfig";

export const Route = createFileRoute("/repairs/")({
  head: () => ({
    meta: [
      { title: `Repair service — ${STORE_NAME}` },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: RepairsHub,
});

function HubCard({
  icon: Icon,
  title,
  body,
  children,
  testId,
}: {
  icon: typeof Wrench;
  title: string;
  body: string;
  children: ReactNode;
  testId: string;
}) {
  return (
    <section
      className="flex flex-col rounded-xl border border-border bg-card p-5 sm:p-6"
      aria-labelledby={`${testId}-title`}
      data-testid={testId}
    >
      <span className="flex items-center gap-2.5">
        <Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" strokeWidth={1.8} />
        <h2 id={`${testId}-title`} className="text-base font-semibold">
          {title}
        </h2>
      </span>
      <p className="mt-2 text-sm text-muted-foreground text-pretty">{body}</p>
      <div className="mt-5 flex flex-1 flex-col justify-end">{children}</div>
    </section>
  );
}

function RepairsHub() {
  const { copy } = useCareCopy();
  const entries = useCareEntries();
  const navigate = useNavigate();

  if (!entries.ready) {
    return (
      <StoreLayout>
        <CareSkeleton />
      </StoreLayout>
    );
  }
  if (!entries.anyCare) {
    return (
      <StoreLayout>
        <CareUnavailable />
      </StoreLayout>
    );
  }
  const mine = entries.portalOn && entries.signedIn;

  return (
    <StoreLayout>
      <div className="store-page-shell mx-auto max-w-5xl px-4 py-8 sm:py-12">
        <h1 className="store-page-title text-2xl font-semibold tracking-tight">{copy["hub.title"]}</h1>
        <p className="mt-2 max-w-prose text-sm text-muted-foreground text-pretty">
          {copy["hub.lead"]}
        </p>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {entries.trackingOn ? (
            <HubCard
              icon={PackageSearch}
              title={copy["hub.trackTitle"]}
              body={copy["hub.trackBody"]}
              testId="care-hub-track"
            >
              <CareTrackForm
                compact
                onTracked={(_repair, pair) => {
                  storeCareTrack(window.sessionStorage, pair);
                  void navigate({ to: "/repairs/track" });
                }}
              />
            </HubCard>
          ) : null}
          {entries.requestsOn ? (
            <HubCard
              icon={Wrench}
              title={copy["hub.requestTitle"]}
              body={copy["hub.requestBody"]}
              testId="care-hub-request"
            >
              <Button asChild className="h-11 self-start">
                <Link to="/repairs/new">{copy["hub.requestAction"]}</Link>
              </Button>
            </HubCard>
          ) : null}
          {mine ? (
            <HubCard
              icon={ClipboardList}
              title={copy["hub.mineTitle"]}
              body={copy["hub.mineBody"]}
              testId="care-hub-mine"
            >
              <Button asChild variant="outline" className="h-11 self-start">
                <Link to="/my-repairs">{copy["hub.mineAction"]}</Link>
              </Button>
            </HubCard>
          ) : null}
        </div>
        <p className="mt-8 text-sm text-muted-foreground">
          <Link to="/contact" className="underline-offset-4 hover:text-primary hover:underline">
            {copy["unavailable.contact"]}
          </Link>
        </p>
      </div>
    </StoreLayout>
  );
}
