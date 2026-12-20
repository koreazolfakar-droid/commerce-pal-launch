import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { getCareAccess } from "@/dashboard/data/care";
import { CARE_ACCESS_LOADING, CARE_ACCESS_UNAVAILABLE, type CareAccess } from "./domain";

type CareAccessValue = CareAccess & { refresh: () => void };

// Outside the provider nothing is allowed: the default fails closed.
const CareAccessContext = createContext<CareAccessValue>({
  ...CARE_ACCESS_UNAVAILABLE,
  refresh: () => undefined,
});

export function CareAccessProvider({ children }: { children: ReactNode }) {
  const [access, setAccess] = useState<CareAccess>(CARE_ACCESS_LOADING);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void getCareAccess().then((next) => {
      if (active) setAccess(next);
    });
    return () => {
      active = false;
    };
  }, [attempt]);

  const refresh = useCallback(() => setAttempt((value) => value + 1), []);
  const value = useMemo(() => ({ ...access, refresh }), [access, refresh]);

  return <CareAccessContext.Provider value={value}>{children}</CareAccessContext.Provider>;
}

export function useCareAccess() {
  return useContext(CareAccessContext);
}
