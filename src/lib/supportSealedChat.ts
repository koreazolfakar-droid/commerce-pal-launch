/**
 * The page's side of sealed support chats. The database returns `null` for sealed text; this
 * asks the site's Worker (`/api/support-chat`) for exactly the messages that this tab has not
 * opened yet, so polling costs no Worker requests. Opened text stays in memory only and is
 * dropped when the account changes.
 */
export type SealedContent<Context> = { body: string; context: Context | null };
type Session = { userId: string; token: string } | null;
type Rpc = (
  name: string,
  args?: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;
type Row = { id: string; customer: string; created_at: string };
type OpenedRow = Row & { body?: string; context?: unknown; failed?: boolean };

export class SealedChatError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const BATCH = 100;
const CACHE_LIMIT = 6000;
const MODE_MS = 60_000;
const SEARCH_IDS_MS = 15_000;
const RETRY_MS = 10_000;

const chunks = <T>(list: T[]) =>
  Array.from({ length: Math.ceil(list.length / BATCH) }, (_, i) =>
    list.slice(i * BATCH, (i + 1) * BATCH),
  );
const latestKey = (customer: string, createdAt: string) => `${customer}|${createdAt}`;

export function createSealedChat<Context extends { title?: string; title_ar?: string | null }>({
  rpc,
  session,
  send = (input, init) => fetch(input, init),
  now = Date.now,
}: {
  rpc: Rpc;
  session: () => Promise<Session>;
  send?: (input: string, init: RequestInit) => Promise<Response>;
  now?: () => number;
}) {
  let account = "";
  let mode: { sealed: boolean; until: number } | null = null;
  let searchIds: { rows: { id: string; customer_id: string }[]; until: number } | null = null;
  const opened = new Map<string, SealedContent<Context>>();
  const retryAt = new Map<string, number>();
  const pending = new Map<string, Promise<void>>();

  async function signedIn() {
    const current = await session();
    if ((current?.userId ?? "") !== account) {
      account = current?.userId ?? "";
      mode = null;
      searchIds = null;
      opened.clear();
      retryAt.clear();
      pending.clear();
    }
    if (!current) throw new SealedChatError(401, "42501", "Sign-in required");
    return current;
  }

  async function call<T>(input: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    const { token } = await signedIn();
    let response: Response;
    let data: unknown = null;
    try {
      response = await send("/api/support-chat", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(input),
        signal: signal ?? AbortSignal.timeout(15_000),
      });
      data = await response.json().catch(() => null);
    } catch {
      throw new SealedChatError(0, "", "Support chat is unavailable");
    }
    if (!response.ok || data === null) {
      const { code = "", message = "Support chat is unavailable" } = (data ?? {}) as {
        code?: string;
        message?: string;
      };
      if (code === "SEAL_OFF") mode = { sealed: false, until: now() + MODE_MS };
      throw new SealedChatError(response.ok ? 502 : response.status, code, message);
    }
    return data as T;
  }

  function remember(key: string, content: SealedContent<Context>) {
    if (opened.size >= CACHE_LIMIT) {
      const oldest = opened.keys().next().value;
      if (oldest !== undefined) opened.delete(oldest);
    }
    opened.set(key, content);
    retryAt.delete(key);
  }

  /** Opens what is not open yet. Failures are not thrown: the caller shows them as closed. */
  async function openKeys(keys: string[], purpose: "open" | "search", latest = false) {
    await signedIn();
    const user = account;
    const missing = [...new Set(keys)].filter(
      (key) => !opened.has(key) && !pending.has(key) && (retryAt.get(key) ?? 0) <= now(),
    );
    for (const batch of chunks(missing)) {
      const request = latest
        ? { latest: batch.map((key) => key.split("|")[0]) }
        : { messages: batch };
      const work = call<{ messages: OpenedRow[] }>({ action: "open", purpose, ...request })
        .then(({ messages }) => {
          if (user !== account) return;
          for (const row of messages) {
            if (row.failed || typeof row.body !== "string") continue;
            const content = { body: row.body, context: (row.context ?? null) as Context | null };
            remember(row.id, content);
            remember(latestKey(row.customer, row.created_at), content);
          }
        })
        .catch(() => undefined)
        .then(() => {
          if (user !== account) return;
          for (const key of batch) {
            pending.delete(key);
            if (!opened.has(key)) retryAt.set(key, now() + RETRY_MS);
          }
        });
      for (const key of batch) pending.set(key, work);
    }
    await Promise.all(new Set(keys.map((key) => pending.get(key)).filter(Boolean)));
  }

  return {
    /** Whether new content must go through the Worker. */
    async sealed(): Promise<boolean> {
      await signedIn();
      if (mode && mode.until > now()) return mode.sealed;
      const { data, error } = await rpc("support_sealed_mode");
      // PGRST202: the database has no sealed chats yet.
      if (error && error.code !== "PGRST202") throw new SealedChatError(503, "", error.message);
      mode = { sealed: !error && data === true, until: now() + MODE_MS };
      return mode.sealed;
    },
    /** The database refused readable text: sealing was turned on after the last check. */
    noteSealed() {
      mode = { sealed: true, until: now() + MODE_MS };
    },
    call,
    async open(ids: string[]): Promise<Map<string, SealedContent<Context>>> {
      if (ids.length) await openKeys(ids, "open");
      return opened;
    },
    async openLatest(rows: { customer_id: string; created_at: string }[]) {
      const keys = rows.map((row) => latestKey(row.customer_id, row.created_at));
      if (keys.length) await openKeys(keys, "open", true);
      return keys.map((key) => opened.get(key));
    },
    /** Customers whose sealed messages contain the term, among the newest 1000 messages. */
    async matches(term: string, signal?: AbortSignal): Promise<string[]> {
      await signedIn();
      if (!searchIds || searchIds.until <= now()) {
        const { data, error } = await rpc("support_sealed_search_ids");
        if (error?.code === "PGRST202") return [];
        if (error) throw new SealedChatError(503, "", error.message);
        searchIds = {
          rows: (data ?? []) as { id: string; customer_id: string }[],
          until: now() + SEARCH_IDS_MS,
        };
      }
      const { rows } = searchIds;
      for (const batch of chunks(rows.map((row) => row.id))) {
        if (signal?.aborted) throw new Error("Search canceled");
        await openKeys(batch, "search");
      }
      const needle = term.trim().toLowerCase();
      const found = rows.filter(({ id }) => {
        const content = opened.get(id);
        return [content?.body, content?.context?.title, content?.context?.title_ar].some((text) =>
          text?.toLowerCase().includes(needle),
        );
      });
      return [...new Set(found.map((row) => row.customer_id))];
    },
  };
}
