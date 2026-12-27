import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";

import { CareOwnerAttachments } from "@/components/care/CareOwnerAttachments";
import { CareOwnerFindings } from "@/components/care/CareOwnerFindings";
import { CareRepairStatus } from "@/components/care/CareRepairStatus";
import { CareSignInPrompt } from "@/components/care/CareSignInPrompt";
import { CareSkeleton } from "@/components/care/CareSkeleton";
import { CareUnavailable } from "@/components/care/CareUnavailable";
import { careErrorText } from "@/components/care/careErrorText";
import { useCareCopy } from "@/components/care/useCareCopy";
import { useCareEntries } from "@/components/care/useCareEntries";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { StoreLayout } from "@/components/StoreLayout";
import { getMyCareRepair } from "@/lib/care/api";
import type { CareCopyKey } from "@/lib/care/copy";
import type { CareOwnerRepair } from "@/lib/care/types";
import { STORE_NAME } from "@/lib/storeConfig";

export const Route = createFileRoute("/my-repairs_/$reference")({
  head: () => ({
    meta: [
      { title: `My repairs — ${STORE_NAME}` },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: MyRepairPage,
});

function MyRepairPage() {
  const entries = useCareEntries();
  const { loading } = useCustomerAuth();
  const { reference } = Route.useParams();
  let content;
  if (!entries.ready || loading) content = <CareSkeleton />;
  else if (!entries.portalOn) content = <CareUnavailable />;
  else if (!entries.signedIn) content = <CareSignInPrompt />;
  else content = <RepairDetail reference={reference} />;
  return <StoreLayout>{content}</StoreLayout>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  if (children === null || children === undefined || children === "") return null;
  return (
    <div className="grid gap-0.5 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd dir="auto" className="min-w-0 whitespace-pre-line break-words">
        {children}
      </dd>
    </div>
  );
}

function accessoriesText(value: unknown): string {
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string").join(", ");
  return typeof value === "string" ? value : "";
}

function RepairDetail({ reference }: { reference: string }) {
  const { copy } = useCareCopy();
  const query = useQuery({
    queryKey: ["care-repairs", "detail", reference],
    queryFn: () => getMyCareRepair(reference),
    retry: 0,
  });

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:py-12">
      <Link
        to="/my-repairs"
        className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground hover:text-primary"
      >
        <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        {copy["mine.back"]}
      </Link>
      <h1 className="sr-only">{copy["mine.title"]}</h1>
      <div className="mt-4">
        {query.isPending ? (
          <div className="h-64 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
        ) : query.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {careErrorText(copy, query.error, copy["mine.notFound"])}
          </p>
        ) : (
          <Detail repair={query.data} />
        )}
      </div>
    </div>
  );
}

function Detail({ repair }: { repair: CareOwnerRepair }) {
  const { copy } = useCareCopy();
  const channel = repair.contact?.preferred_channel;
  return (
    <div className="grid gap-8">
      <CareRepairStatus repair={repair} />
      {repair.status === "awaiting_approval" ? (
        <p className="rounded-xl bg-muted/60 p-4 text-sm">{copy["mine.awaitingHint"]}</p>
      ) : null}
      <CareOwnerFindings findings={Array.isArray(repair.findings) ? repair.findings : []} />
      <CareOwnerAttachments
        reference={repair.reference}
        attachments={Array.isArray(repair.attachments) ? repair.attachments : []}
      />
      <section
        className="grid gap-5 rounded-xl border border-border p-4 sm:p-5"
        data-testid="care-owner-details"
      >
        <div>
          <h2 className="text-sm font-semibold">{copy["mine.problem"]}</h2>
          <dl className="mt-2 grid gap-2 text-sm">
            <Row label={copy["request.description"]}>{repair.problem_description}</Row>
            <Row label={copy["request.symptoms"]}>{repair.symptoms}</Row>
            <Row label={copy["request.note"]}>{repair.customer_note}</Row>
            <Row label={copy["mine.accessories"]}>{accessoriesText(repair.accessories)}</Row>
          </dl>
        </div>
        <div>
          <h2 className="text-sm font-semibold">{copy["mine.contact"]}</h2>
          <dl className="mt-2 grid gap-2 text-sm">
            <Row label={copy["request.name"]}>{repair.contact?.name}</Row>
            <Row label={copy["request.phone"]}>
              {repair.contact?.phone ? <span dir="ltr">{repair.contact.phone}</span> : null}
            </Row>
            <Row label={copy["request.email"]}>
              {repair.contact?.email ? <span dir="ltr">{repair.contact.email}</span> : null}
            </Row>
            <Row label={copy["request.channel"]}>
              {channel
                ? ((copy[`request.channel.${channel}` as CareCopyKey] as string | undefined) ?? "")
                : ""}
            </Row>
          </dl>
        </div>
        {repair.device_identifiers?.serial_number || repair.device_identifiers?.imei ? (
          <div>
            <h2 className="text-sm font-semibold">{copy["mine.identifiers"]}</h2>
            <dl className="mt-2 grid gap-2 text-sm">
              <Row label={copy["request.serial"]}>
                {repair.device_identifiers.serial_number ? (
                  <span dir="ltr" className="font-mono">
                    {repair.device_identifiers.serial_number}
                  </span>
                ) : null}
              </Row>
              <Row label={copy["request.imei"]}>
                {repair.device_identifiers.imei ? (
                  <span dir="ltr" className="font-mono">
                    {repair.device_identifiers.imei}
                  </span>
                ) : null}
              </Row>
            </dl>
          </div>
        ) : null}
      </section>
    </div>
  );
}
