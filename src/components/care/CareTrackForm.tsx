import { useId, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trackCareRepair } from "@/lib/care/api";
import {
  normalizeCareCode,
  normalizeCareReference,
  type CareTrackPair,
} from "@/lib/care/trackingLink";
import type { CarePublicRepair } from "@/lib/care/types";

import { careErrorText } from "./careErrorText";
import { useCareCopy } from "./useCareCopy";

/**
 * Reference + tracking code. The inputs have no name and the form posts
 * nowhere, so the code can never end up in a URL even before hydration.
 */
export function CareTrackForm({
  initialReference = "",
  onTracked,
  compact = false,
}: {
  initialReference?: string;
  onTracked: (repair: CarePublicRepair, pair: CareTrackPair) => void;
  compact?: boolean;
}) {
  const { copy } = useCareCopy();
  const id = useId();
  const [reference, setReference] = useState(initialReference);
  const [code, setCode] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ reference?: string; code?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const ref = normalizeCareReference(reference);
    const secret = normalizeCareCode(code);
    const errors = {
      ...(ref ? {} : { reference: copy["track.invalidReference"] }),
      ...(secret ? {} : { code: copy["track.invalidCode"] }),
    };
    setFieldErrors(errors);
    setError(null);
    if (!ref || !secret) return;
    setBusy(true);
    try {
      const repair = await trackCareRepair(ref, secret);
      onTracked(repair, { reference: ref, code: secret });
    } catch (failure) {
      setError(careErrorText(copy, failure, copy["track.notFound"]));
    } finally {
      setBusy(false);
    }
  };

  const field =
    "h-11 font-mono tracking-wide uppercase placeholder:font-sans placeholder:normal-case placeholder:tracking-normal";
  return (
    <form
      method="post"
      onSubmit={submit}
      noValidate
      className={compact ? "grid gap-3" : "grid gap-4"}
      data-testid="care-track-form"
    >
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-ref`}>{copy["track.reference"]}</Label>
        <Input
          id={`${id}-ref`}
          // Codes read left to right; an empty field keeps the page direction for its hint.
          dir={reference ? "ltr" : undefined}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          inputMode="text"
          value={reference}
          onChange={(event) => setReference(event.target.value)}
          placeholder={copy["track.referenceHint"]}
          aria-invalid={fieldErrors.reference ? true : undefined}
          aria-describedby={fieldErrors.reference ? `${id}-ref-error` : undefined}
          className={field}
        />
        {fieldErrors.reference ? (
          <p id={`${id}-ref-error`} className="text-[13px] text-destructive">
            {fieldErrors.reference}
          </p>
        ) : null}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-code`}>{copy["track.code"]}</Label>
        <Input
          id={`${id}-code`}
          dir={code ? "ltr" : undefined}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder={copy["track.codeHint"]}
          aria-invalid={fieldErrors.code ? true : undefined}
          aria-describedby={fieldErrors.code ? `${id}-code-error` : undefined}
          className={field}
        />
        {fieldErrors.code ? (
          <p id={`${id}-code-error`} className="text-[13px] text-destructive">
            {fieldErrors.code}
          </p>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy} className="h-11 w-full sm:w-auto sm:justify-self-start">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
        {busy ? copy["track.checking"] : copy["track.submit"]}
      </Button>
    </form>
  );
}
