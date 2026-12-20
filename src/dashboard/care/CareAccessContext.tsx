import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { getCareAccess, getCareUserId } from "@/dashboard/data/care";
import { CARE_ACCESS_LOADING, CARE_ACCESS_UNAVAILABLE, type CareAccess } from "./domain";

type CareAccessValue = CareAccess & { userId: string | null; refresh: () => void };

// Outside the provider nothing is allowed: the default fails closed.
const CareAccessContext = createContext<CareAccessValue>({
  ...CARE_ACCESS_UNAVAILABLE,
  userId: null,
  refresh: () => undefined,
});

export function CareAccessProvider({ children }: { children: ReactNode }) {
  const [access, setAccess] = useState<CareAccess>(CARE_ACCESS_LOADING);
  const [userId, setUserId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void Promise.all([getCareAccess(), getCareUserId().catch(() => null)]).then(([next, id]) => {
      if (!active) return;
      setAccess(next);
      setUserId(id);
    });
    return () => {
      active = false;
    };
  }, [attempt]);

  const refresh = useCallback(() => setAttempt((value) => value + 1), []);
  const value = useMemo(() => ({ ...access, userId, refresh }), [access, refresh, userId]);

  return <CareAccessContext.Provider value={value}>{children}</CareAccessContext.Provider>;
}

export function useCareAccess() {
  return useContext(CareAccessContext);
}
