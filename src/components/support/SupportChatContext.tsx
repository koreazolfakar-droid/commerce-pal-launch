import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { SupportProductContext } from "@/lib/supportChat";

type ChatState = {
  ready: boolean;
  open: boolean;
  product: SupportProductContext | null;
  setOpen: (value: boolean) => void;
  setProduct: (value: SupportProductContext | null) => void;
  askProduct: (value: SupportProductContext) => void;
};
const SupportChatContext = createContext<ChatState | null>(null);

/** Request state is scoped to the mounted storefront, not a transient global DOM event. */
export function SupportChatProvider({ children, enabled }: { children: ReactNode; enabled: boolean }) {
  const [hydrated, setHydrated] = useState(false);
  const [open, setOpen] = useState(false);
  const [product, setProduct] = useState<SupportProductContext | null>(null);
  useEffect(() => setHydrated(true), []);
  return <SupportChatContext.Provider value={{
    ready: hydrated && enabled, open, product, setOpen, setProduct,
    askProduct: value => { setProduct(value); setOpen(true); },
  }}>{children}</SupportChatContext.Provider>;
}

export function useSupportChat() { return useContext(SupportChatContext); }
