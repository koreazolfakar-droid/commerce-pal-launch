import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { useCustomerAccount } from "@/components/customer-account/CustomerAccountProvider";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import CustomerTurnstile from "@/components/customer-auth/CustomerTurnstile";
import { Button } from "@/components/ui/button";
import { fetchCareCatalog, submitCareRequest, submitGuestCareRequest } from "@/lib/care/api";
import { CareApiError } from "@/lib/care/apiErrors";
import type { CareCopyKey } from "@/lib/care/copy";
import { careTurnstileSiteKey } from "@/lib/care/env";
import { effectiveCareFields } from "@/lib/care/fields";
import {
  buildCareRequestPayload,
  stepForCareError,
  validateCareRequestStep,
  type CareRequestStep,
} from "@/lib/care/request";

import { CareSkeleton } from "../CareSkeleton";
import { CareUnavailable } from "../CareUnavailable";
import { careErrorText } from "../careErrorText";
import { useCareCopy } from "../useCareCopy";
import { useCareEntries } from "../useCareEntries";
import { useCareRequestDraft } from "../useCareRequestDraft";
import { CareRequestDone } from "./CareRequestDone";
import { ContactStep } from "./ContactStep";
import { DeviceStep } from "./DeviceStep";
import { ProblemStep } from "./ProblemStep";
import { ReviewStep } from "./ReviewStep";
import { controlId, fieldForServerCode, problemMap, type Problems } from "./shared";

const STEP_TITLES: Record<CareRequestStep, CareCopyKey> = {
  1: "request.stepDevice",
  2: "request.stepProblem",
  3: "request.stepContact",
  4: "request.stepReview",
};

type Notice = { kind: "conflict" | "session" | "error"; text: string } | null;

function localToday() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function CareRequestWizard() {
  const { copy } = useCareCopy();
  const entries = useCareEntries();
  const { user, loading: authLoading, openAuth } = useCustomerAuth();
  const { profile } = useCustomerAccount();
  const queryClient = useQueryClient();
  const [guestChosen, setGuestChosen] = useState(false);

  const signedIn = entries.signedIn;
  const mode: "customer" | "guest" | null =
    signedIn && entries.portalOn
      ? "customer"
      : entries.guestOn && (!entries.portalOn || !signedIn)
        ? "guest"
        : null;
  const needsChoice = !signedIn && entries.portalOn && !guestChosen;
  const identity =
    authLoading || !mode || needsChoice ? null : mode === "customer" && user ? user.id : "guest";
  const prefill = useMemo(
    () =>
      profile
        ? {
            fullName: profile.fullName ?? "",
            phone: profile.phone ?? "",
            email: profile.email ?? "",
          }
        : null,
    [profile],
  );
  const { state, update, goTo, renewKey, clear } = useCareRequestDraft(identity, prefill);

  const catalogQuery = useQuery({
    queryKey: ["care-catalog"],
    queryFn: fetchCareCatalog,
    enabled: entries.requestsOn && Boolean(identity),
    staleTime: 5 * 60 * 1000,
    retry: 0,
  });

  const [problems, setProblems] = useState<Problems>({});
  const [terms, setTerms] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [resetNonce, setResetNonce] = useState(0);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [done, setDone] = useState<{ reference: string; code: string | null } | null>(null);
  const [focusField, setFocusField] = useState<string | null>(null);
  const today = useMemo(localToday, []);

  const catalog = catalogQuery.data;
  const device = state?.draft.device;
  const fields = useMemo(
    () =>
      catalog && device
        ? effectiveCareFields({
            fields: catalog.fields,
            categories: catalog.categories,
            types: catalog.types,
            categoryId: device.categoryId || null,
            deviceTypeId: device.deviceTypeId || null,
          })
        : [],
    [catalog, device],
  );
  const type = catalog?.types.find((item) => item.id === device?.deviceTypeId);
  const identifiers = type
    ? { imei_policy: type.imei_policy, serial_policy: type.serial_policy }
    : null;

  useEffect(() => {
    if (!focusField) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(controlId(focusField))?.focus();
      setFocusField(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusField, state?.step]);

  if (!entries.ready || authLoading) return <CareSkeleton />;
  if (done) {
    return (
      <div className="store-page-shell mx-auto max-w-3xl px-4 py-8 sm:py-12">
        <CareRequestDone
          reference={done.reference}
          trackingCode={done.code}
          trackingOn={entries.trackingOn}
        />
      </div>
    );
  }
  if (!entries.requestsOn) return <CareUnavailable />;

  if (needsChoice || !mode) {
    return (
      <div className="store-page-shell mx-auto max-w-xl px-4 py-10 sm:py-14">
        <h1 className="text-2xl font-semibold tracking-tight">{copy["request.title"]}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {entries.guestOn ? copy["request.signInOrGuest"] : copy["request.signInRequired"]}
        </p>
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
          {entries.portalOn ? (
            <Button type="button" className="h-11" onClick={openAuth}>
              {copy["request.signIn"]}
            </Button>
          ) : null}
          {entries.guestOn ? (
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() => setGuestChosen(true)}
            >
              {copy["request.continueGuest"]}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  if (!state || catalogQuery.isPending) return <CareSkeleton />;
  if (catalogQuery.isError || !catalog) {
    return (
      <div className="store-page-shell mx-auto max-w-xl px-4 py-10">
        <p role="alert" className="text-sm text-destructive">
          {careErrorText(copy, catalogQuery.error, copy["error.notAvailable"])}
        </p>
        <Button
          type="button"
          variant="outline"
          className="mt-4 h-11"
          onClick={() => void catalogQuery.refetch()}
        >
          {copy["error.retry"]}
        </Button>
      </div>
    );
  }

  const step = state.step;
  const draft = state.draft;
  const ctx = { fields, identifiers, today };

  const showProblems = (list: { field: string; code: string }[]) => {
    setProblems(problemMap(list));
    if (list[0]) setFocusField(list[0].field);
  };

  const next = () => {
    const list = validateCareRequestStep(step, draft, ctx);
    if (list.length) {
      setNotice({ kind: "error", text: copy["request.fixErrors"] });
      showProblems(list);
      return;
    }
    setProblems({});
    setNotice(null);
    goTo((step + 1) as CareRequestStep);
    window.scrollTo({ top: 0 });
  };

  const send = async () => {
    if (sendingRef.current) return;
    for (const earlier of [1, 2, 3] as const) {
      const list = validateCareRequestStep(earlier, draft, ctx);
      if (list.length) {
        goTo(earlier);
        setNotice({ kind: "error", text: copy["request.fixErrors"] });
        showProblems(list);
        return;
      }
    }
    if (!terms) {
      setProblems({ terms: "care_terms_required" });
      setNotice({ kind: "error", text: copy["request.fixErrors"] });
      return;
    }
    if (mode === "guest" && !token) {
      setNotice({ kind: "error", text: copy["request.verify"] });
      return;
    }
    sendingRef.current = true;
    setSending(true);
    setNotice(null);
    setProblems({});
    try {
      const payload = buildCareRequestPayload(draft, fields);
      if (mode === "customer") {
        const result = await submitCareRequest(payload, state.idempotencyKey);
        setDone({ reference: result.reference, code: null });
        void queryClient.invalidateQueries({ queryKey: ["care-repairs"] });
      } else {
        const result = await submitGuestCareRequest(payload, state.idempotencyKey, token ?? "");
        setDone({ reference: result.reference, code: result.trackingCode || null });
      }
      clear();
      setTerms(false);
      window.scrollTo({ top: 0 });
    } catch (error) {
      const code = error instanceof CareApiError ? error.code : "";
      if (error instanceof CareApiError && error.status === 422 && code.startsWith("care_")) {
        const target = stepForCareError(code);
        const field = fieldForServerCode(code, error.field);
        if (code.startsWith("care_device_")) {
          void queryClient.invalidateQueries({ queryKey: ["care-catalog"] });
        }
        goTo(target);
        setProblems(field ? { [field]: code } : {});
        setNotice({ kind: "error", text: copy["request.fixErrors"] });
        if (field) setFocusField(field);
      } else if (code === "idempotency_conflict") {
        setNotice({ kind: "conflict", text: copy["request.conflict"] });
      } else if (code === "invalid_session" || code === "authentication_required") {
        setNotice({ kind: "session", text: copy["error.sessionExpired"] });
      } else if (code === "captcha_failed" || code === "captcha_unavailable") {
        setNotice({ kind: "error", text: copy["request.verify"] });
      } else {
        setNotice({ kind: "error", text: careErrorText(copy, error, copy["error.generic"]) });
      }
      if (mode === "guest") {
        setToken(null);
        setResetNonce((value) => value + 1);
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (step < 4) next();
    else void send();
  };

  return (
    <div className="store-page-shell mx-auto max-w-3xl px-4 py-8 sm:py-12">
      <h1 className="text-2xl font-semibold tracking-tight">{copy["request.title"]}</h1>
      <div className="mt-4">
        <p className="text-sm text-muted-foreground">
          {copy["request.step"](step, 4)} ·{" "}
          <span className="font-medium text-foreground">{copy[STEP_TITLES[step]] as string}</span>
        </p>
        <div className="mt-2 grid grid-cols-4 gap-1.5" aria-hidden="true">
          {[1, 2, 3, 4].map((index) => (
            <span
              key={index}
              className={`h-1.5 rounded-full ${index <= step ? "bg-primary" : "bg-muted"}`}
            />
          ))}
        </div>
      </div>

      <form method="post" onSubmit={onSubmit} noValidate className="mt-6 grid gap-6">
        <h2 className="sr-only">{copy[STEP_TITLES[step]] as string}</h2>
        {notice ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm"
          >
            <p className="text-destructive">{notice.text}</p>
            {notice.kind === "conflict" ? (
              <Button
                type="button"
                variant="outline"
                className="mt-3 h-10"
                onClick={() => {
                  renewKey();
                  setNotice(null);
                }}
              >
                {copy["request.startOver"]}
              </Button>
            ) : null}
            {notice.kind === "session" ? (
              <Button type="button" variant="outline" className="mt-3 h-10" onClick={openAuth}>
                {copy["request.signIn"]}
              </Button>
            ) : null}
          </div>
        ) : null}

        {step === 1 ? (
          <DeviceStep
            catalog={catalog}
            device={draft.device}
            fields={fields}
            identifiers={identifiers}
            problems={problems}
            onChange={(change) =>
              update((current) => ({ ...current, device: change(current.device) }))
            }
          />
        ) : step === 2 ? (
          <ProblemStep draft={draft} today={today} problems={problems} onChange={update} />
        ) : step === 3 ? (
          <ContactStep draft={draft} problems={problems} onChange={update} />
        ) : (
          <ReviewStep
            catalog={catalog}
            draft={draft}
            fields={fields}
            termsAccepted={terms}
            onTerms={(value) => {
              setTerms(value);
              if (value) setProblems((current) => ({ ...current, terms: "" }));
            }}
            onEdit={(target) => {
              setNotice(null);
              setProblems({});
              goTo(target);
            }}
            verification={
              <>
                {problems.terms ? (
                  <p className="text-[13px] text-destructive">{copy["request.required"]}</p>
                ) : null}
                {mode === "guest" ? (
                  <CustomerTurnstile
                    siteKey={careTurnstileSiteKey}
                    action="care_submit"
                    onTokenChange={setToken}
                    resetNonce={resetNonce}
                  />
                ) : null}
              </>
            }
          />
        )}

        <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-10 -mx-4 flex items-center justify-between gap-3 border-t border-border bg-background/95 px-4 py-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
          {step > 1 ? (
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() => {
                setNotice(null);
                setProblems({});
                goTo((step - 1) as CareRequestStep);
              }}
            >
              {copy["request.back"]}
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" className="h-11 min-w-32" disabled={sending}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            {step < 4
              ? copy["request.next"]
              : sending
                ? copy["request.sending"]
                : copy["request.submit"]}
          </Button>
        </div>
      </form>
    </div>
  );
}
