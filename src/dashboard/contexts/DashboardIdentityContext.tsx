import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getDashboardRole, getDashboardUser, type DashboardRole } from "@/dashboard/data/catalog";
const Context = createContext<{ role: DashboardRole | null; name: string; loading: boolean }>({
  role: null,
  name: "",
  loading: true,
});
export const useDashboardIdentity = () => useContext(Context);
export function DashboardIdentityProvider({ children }: { children: ReactNode }) {
  const [identity, setIdentity] = useState({
    role: null as DashboardRole | null,
    name: "",
    loading: true,
  });
  useEffect(() => {
    let cancelled = false;
    // Both reuse the gate's server-validated user and role, so opening the
    // dashboard no longer sends a second /auth/v1/user and user_roles read.
    Promise.all([getDashboardRole(), getDashboardUser()])
      .then(([role, user]) => {
        if (cancelled) return;
        const name =
          user?.user_metadata?.full_name ||
          user?.user_metadata?.name ||
          user?.email ||
          "Staff";
        setIdentity({ role, name: String(name), loading: false });
      })
      .catch(() => {
        if (!cancelled) setIdentity({ role: null, name: "Staff", loading: false });
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return <Context.Provider value={identity}>{children}</Context.Provider>;
}
