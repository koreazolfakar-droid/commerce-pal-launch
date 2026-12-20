import { useCareCopy } from "@/components/care/useCareCopy";
import type { CareCopyKey } from "@/lib/care/copy";
import type { CareOwnerFinding } from "@/lib/care/types";

/** The summaries a technician chose to share with the owner, newest first. */
export function CareOwnerFindings({ findings }: { findings: CareOwnerFinding[] }) {
  const { copy, ar } = useCareCopy();
  if (!findings.length) return null;
  return (
    <section
      aria-labelledby="care-findings-heading"
      className="rounded-xl border border-border p-4 sm:p-5"
      data-testid="care-owner-findings"
    >
      <h2 id="care-findings-heading" className="text-sm font-semibold">
        {copy["mine.findings"]}
      </h2>
      <ol className="mt-3 grid gap-3">
        {findings.map((finding, index) => (
          <li key={`${finding.submitted_at}-${index}`} className="rounded-lg bg-muted/50 p-3">
            <div className="text-xs text-muted-foreground">
              {(copy[`mine.finding.${finding.kind}` as CareCopyKey] as string | undefined) ??
                copy["mine.finding.initial"]}
              {" · "}
              <time dateTime={finding.submitted_at}>
                {new Date(finding.submitted_at).toLocaleDateString(ar ? "ar" : "en-US", {
                  dateStyle: "medium",
                })}
              </time>
            </div>
            <p dir="auto" className="mt-1 whitespace-pre-line break-words text-sm">
              {finding.summary}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
