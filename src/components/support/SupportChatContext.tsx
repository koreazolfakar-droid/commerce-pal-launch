import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { SupportProductContext } from "@/lib/supportChat";

/** An order the customer opened chat about. The number is only message text, never an authorization claim. */
export type SupportOrderContext = { orderId: string; number: string; status: string };

type ChatState = {
  ready: boolean;
  open: boolean;
  product: SupportProductContext | null;
  order: SupportOrderContext | null;
  setOpen: (value: boolean) => void;
  setProduct: (value: SupportProductContext | null) => void;
  setOrder: (value: SupportOrderContext | null) => void;
  askProduct: (value: SupportProductContext) => void;
  askOrder: (value: SupportOrderContext) => void;
};
type ChatRegistry = ChatState & { attachHost: () => () => void };
const SupportChatContext = createContext<ChatRegistry | null>(null);

/**
 * Holds chat state for everything under it. Mounted once at the root so overlays that live
 * outside the store layout (the account sheet) share it; it reports ready only while a store
 * layout, which renders the chat dialog, is mounted below it.
 */
function SupportChatState({ children, enabled, hosted }: { children: ReactNode; enabled: boolean; hosted: boolean }) {
  const [hydrated, setHydrated] = useState(false);
  const [hosts, setHosts] = useState(0);
  const [open, setOpen] = useState(false);
  const [product, setProduct] = useState<SupportProductContext | null>(null);
  const [order, setOrder] = useState<SupportOrderContext | null>(null);
  useEffect(() => setHydrated(true), []);
  return <SupportChatContext.Provider value={{
    ready: hydrated && enabled && (hosted || hosts > 0), open, product, order, setOpen, setProduct, setOrder,
    askProduct: value => { setOrder(null); setProduct(value); setOpen(true); },
    askOrder: value => { setProduct(null); setOrder(value); setOpen(true); },
    // Leaving a page closes the chat, as it did when each page owned its own chat state.
    attachHost: () => { setHosts(count => count + 1); return () => { setHosts(count => count - 1); setOpen(false); setProduct(null); setOrder(null); }; },
  }}>{children}</SupportChatContext.Provider>;
}

/** Root-level holder: ready only while a store layout below it renders the chat. */
export function SupportChatRoot({ children, enabled }: { children: ReactNode; enabled: boolean }) {
  return <SupportChatState enabled={enabled} hosted={false}>{children}</SupportChatState>;
}

function SupportChatHost({ registry, children }: { registry: ChatRegistry; children: ReactNode }) {
  const { attachHost } = registry;
  // attachHost is recreated each render; attach once per mount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => attachHost(), []);
  return <>{children}</>;
}

/** Request state is scoped to the mounted storefront, not a transient global DOM event. */
export function SupportChatProvider({ children, enabled }: { children: ReactNode; enabled: boolean }) {
  const outer = useContext(SupportChatContext);
  if (outer && enabled) return <SupportChatHost registry={outer}>{children}</SupportChatHost>;
  return <SupportChatState enabled={enabled} hosted>{children}</SupportChatState>;
}

export function useSupportChat(): ChatState | null { return useContext(SupportChatContext); }
