import { Input } from "@/components/ui/input";
import type { CareCopyKey } from "@/lib/care/copy";
import { CARE_REQUEST_CHANNELS, type CareRequestDraft } from "@/lib/care/request";

import { useCareCopy } from "../useCareCopy";
import { FieldShell } from "./FieldShell";
import { controlId, describedBy, problemText, type Problems } from "./shared";

export function ContactStep({
  draft,
  problems,
  onChange,
}: {
  draft: CareRequestDraft;
  problems: Problems;
  onChange: (change: (draft: CareRequestDraft) => CareRequestDraft) => void;
}) {
  const { copy } = useCareCopy();
  const error = (field: string) =>
    problems[field] ? problemText(copy, field, problems[field]) : undefined;
  const set = (key: keyof CareRequestDraft["contact"], value: string) =>
    onChange((current) => ({ ...current, contact: { ...current.contact, [key]: value } }));

  return (
    <div className="grid gap-5">
      <FieldShell field="contact.name" label={copy["request.name"]} error={error("contact.name")}>
        <Input
          {...describedBy("contact.name", error("contact.name"))}
          dir="auto"
          className="h-11"
          autoComplete="name"
          value={draft.contact.name}
          onChange={(event) => set("name", event.target.value)}
        />
      </FieldShell>
      <div className="grid gap-5 sm:grid-cols-2">
        <FieldShell
          field="contact.phone"
          label={copy["request.phone"]}
          error={error("contact.phone")}
        >
          <Input
            {...describedBy("contact.phone", error("contact.phone"))}
            type="tel"
            dir="ltr"
            inputMode="tel"
            className="h-11"
            autoComplete="tel"
            value={draft.contact.phone}
            onChange={(event) => set("phone", event.target.value)}
          />
        </FieldShell>
        <FieldShell
          field="contact.email"
          label={copy["request.email"]}
          optionalLabel={copy["request.optional"]}
          error={error("contact.email")}
        >
          <Input
            {...describedBy("contact.email", error("contact.email"))}
            type="email"
            dir="ltr"
            inputMode="email"
            className="h-11"
            autoComplete="email"
            value={draft.contact.email}
            onChange={(event) => set("email", event.target.value)}
          />
        </FieldShell>
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">{copy["request.channel"]}</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {CARE_REQUEST_CHANNELS.map((channel, index) => (
            <label
              key={channel}
              className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-border px-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5"
            >
              <input
                type="radio"
                name="care-channel"
                id={index === 0 ? controlId("contact.preferredChannel") : undefined}
                className="h-4 w-4 accent-primary"
                checked={draft.contact.preferredChannel === channel}
                onChange={() => set("preferredChannel", channel)}
              />
              {copy[`request.channel.${channel}` as CareCopyKey] as string}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
