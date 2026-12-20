import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { CareRequestDraft } from "@/lib/care/request";

import { useCareCopy } from "../useCareCopy";
import { FieldShell } from "./FieldShell";
import { describedBy, problemText, type Problems } from "./shared";

export function ProblemStep({
  draft,
  today,
  problems,
  onChange,
}: {
  draft: CareRequestDraft;
  today: string;
  problems: Problems;
  onChange: (change: (draft: CareRequestDraft) => CareRequestDraft) => void;
}) {
  const { copy } = useCareCopy();
  const error = (field: string) =>
    problems[field] ? problemText(copy, field, problems[field]) : undefined;
  const setProblem = (key: keyof CareRequestDraft["problem"], value: string) =>
    onChange((current) => ({ ...current, problem: { ...current.problem, [key]: value } }));

  return (
    <div className="grid gap-5">
      <FieldShell
        field="problem.description"
        label={copy["request.description"]}
        hint={copy["request.descriptionHint"]}
        error={error("problem.description")}
      >
        <Textarea
          {...describedBy(
            "problem.description",
            error("problem.description"),
            copy["request.descriptionHint"],
          )}
          dir="auto"
          rows={5}
          value={draft.problem.description}
          onChange={(event) => setProblem("description", event.target.value)}
        />
      </FieldShell>
      <FieldShell
        field="problem.symptoms"
        label={copy["request.symptoms"]}
        optionalLabel={copy["request.optional"]}
        error={error("problem.symptoms")}
      >
        <Textarea
          {...describedBy("problem.symptoms", error("problem.symptoms"))}
          dir="auto"
          rows={3}
          value={draft.problem.symptoms}
          onChange={(event) => setProblem("symptoms", event.target.value)}
        />
      </FieldShell>
      <FieldShell
        field="problem.startedOn"
        label={copy["request.startedOn"]}
        optionalLabel={copy["request.optional"]}
        error={error("problem.startedOn")}
      >
        <Input
          {...describedBy("problem.startedOn", error("problem.startedOn"))}
          type="date"
          max={today}
          className="h-11 sm:max-w-56"
          value={draft.problem.startedOn}
          onChange={(event) => setProblem("startedOn", event.target.value)}
        />
      </FieldShell>
      <FieldShell
        field="customerNote"
        label={copy["request.note"]}
        optionalLabel={copy["request.optional"]}
        error={error("customerNote")}
      >
        <Textarea
          {...describedBy("customerNote", error("customerNote"))}
          dir="auto"
          rows={3}
          value={draft.customerNote}
          onChange={(event) =>
            onChange((current) => ({ ...current, customerNote: event.target.value }))
          }
        />
      </FieldShell>
    </div>
  );
}
