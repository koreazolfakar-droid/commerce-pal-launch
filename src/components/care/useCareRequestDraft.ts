import { useCallback, useEffect, useState } from "react";

import {
  careDraftStorageKey,
  emptyCareRequestDraft,
  newCareIdempotencyKey,
  parseStoredCareDraft,
  type CareRequestDraft,
  type CareRequestStep,
  type StoredCareDraft,
} from "@/lib/care/request";

type Profile = { fullName: string; phone: string; email: string } | null | undefined;

function fresh(identity: string, profile: Profile, draft?: CareRequestDraft): StoredCareDraft {
  return {
    identity,
    idempotencyKey: newCareIdempotencyKey(),
    step: 1,
    draft: draft ?? emptyCareRequestDraft(profile ?? undefined),
  };
}

function write(state: StoredCareDraft) {
  try {
    window.sessionStorage.setItem(careDraftStorageKey(state.identity), JSON.stringify(state));
  } catch {
    // Private mode or full storage: the draft lives only in memory.
  }
}

/**
 * The request draft for one identity (an account id or "guest"), kept in this
 * tab's session storage so a refresh or a sign-in redirect does not lose it.
 * The auth provider removes other identities' drafts when the session changes.
 */
export function useCareRequestDraft(identity: string | null, profile: Profile) {
  const [state, setState] = useState<StoredCareDraft | null>(null);

  useEffect(() => {
    if (!identity) {
      setState(null);
      return;
    }
    let stored: StoredCareDraft | null = null;
    try {
      stored = parseStoredCareDraft(
        window.sessionStorage.getItem(careDraftStorageKey(identity)),
        identity,
      );
    } catch {
      stored = null;
    }
    setState(stored ?? fresh(identity, profile));
    // The profile only pre-fills a new draft; it must not reset one in progress.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity]);

  const update = useCallback(
    (change: (draft: CareRequestDraft) => CareRequestDraft, step?: CareRequestStep) => {
      setState((current) => {
        if (!current) return current;
        const next = { ...current, draft: change(current.draft), step: step ?? current.step };
        write(next);
        return next;
      });
    },
    [],
  );

  const goTo = useCallback((step: CareRequestStep) => {
    setState((current) => {
      if (!current) return current;
      const next = { ...current, step };
      write(next);
      return next;
    });
  }, []);

  /** Same answers under a new idempotency key (after a conflict). */
  const renewKey = useCallback(() => {
    setState((current) => {
      if (!current) return current;
      const next = { ...current, idempotencyKey: newCareIdempotencyKey(), step: 4 as const };
      write(next);
      return next;
    });
  }, []);

  /** Removes the stored draft (after success or "Start over"). */
  const clear = useCallback(() => {
    if (!identity) return;
    try {
      window.sessionStorage.removeItem(careDraftStorageKey(identity));
    } catch {
      // Nothing stored.
    }
    setState(fresh(identity, profile));
  }, [identity, profile]);

  return { state, update, goTo, renewKey, clear };
}
