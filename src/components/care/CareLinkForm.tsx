import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { linkCareRepair } from "@/lib/care/api";
import { CareApiError } from "@/lib/care/apiErrors";
import {
  clearStoredCareTrack,
  normalizeCareCode,
  normalizeCareReference,
} from "@/lib/care/trackingLink";

import { careErrorText } from "./careErrorText";
import { useCareCopy } from "./useCareCopy";

/** "Add a repair to my account": the reference and code from a store receipt. */
export function CareLinkForm() {
  const { copy } = useCareCopy();
  const queryClient = useQueryClient();
  const id = useId();
  const [reference, setReference] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ reference?: string; code?: string }>({});

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const ref = normalizeCareReference(reference);
    const secret = normalizeCareCode(code);
    setFieldErrors({
      ...(ref ? {} : { reference: copy["track.invalidReference"] }),
      ...(secret ? {} : { code: copy["track.invalidCode"] }),
    });
    setResult(null);
    if (!ref || !secret) return;
    setBusy(true);
    try {
      const linked = await linkCareRepair(ref, secret);
      clearStoredCareTrack(window.sessionStorage);
      setResult({
        ok: true,
        text: linked.alreadyOwned ? copy["link.alreadyOwned"] : copy["link.done"],
      });
      setReference("");
      setCode("");
      await queryClient.invalidateQueries({ queryKey: ["care-repairs"] });
    } catch (error) {
      const text =
        error instanceof CareApiError && error.code === "rate_limited"
          ? copy["link.locked"]
          : careErrorText(copy, error, copy["link.notFound"]);
      setResult({ ok: false, text });
    } finally {
      setBusy(false);
    }
  };

  const field =
    "h-11 font-mono tracking-wide uppercase placeholder:font-sans placeholder:normal-case placeholder:tracking-normal";
  return (
    <section
      className="rounded-xl border border-border bg-card p-5 sm:p-6"
      aria-labelledby={`${id}-title`}
    >
      <h2 id={`${id}-title`} className="text-base font-semibold">
        {copy["link.title"]}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{copy["link.lead"]}</p>
      <form
        method="post"
        onSubmit={submit}
        noValidate
        className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-start"
        data-testid="care-link-form"
      >
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-ref`}>{copy["track.reference"]}</Label>
          <Input
            id={`${id}-ref`}
            dir={reference ? "ltr" : undefined}
            autoComplete="off"
            spellCheck={false}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            placeholder={copy["track.referenceHint"]}
            aria-invalid={fieldErrors.reference ? true : undefined}
            className={field}
          />
          {fieldErrors.reference ? (
            <p className="text-[13px] text-destructive">{fieldErrors.reference}</p>
          ) : null}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-code`}>{copy["track.code"]}</Label>
          <Input
            id={`${id}-code`}
            dir={code ? "ltr" : undefined}
            autoComplete="off"
            spellCheck={false}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder={copy["track.codeHint"]}
            aria-invalid={fieldErrors.code ? true : undefined}
            className={field}
          />
          {fieldErrors.code ? (
            <p className="text-[13px] text-destructive">{fieldErrors.code}</p>
          ) : null}
        </div>
        <Button type="submit" disabled={busy} className="h-11 sm:mt-[1.375rem]">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {copy["link.submit"]}
        </Button>
      </form>
      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={`mt-3 text-sm ${result.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}`}
        >
          {result.text}
        </p>
      ) : null}
    </section>
  );
}
