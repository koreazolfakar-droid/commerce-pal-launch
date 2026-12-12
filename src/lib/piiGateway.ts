// Client for the customer-pii Edge Function, the only place customer phone
// numbers, addresses and precise locations are decrypted. The browser never
// sees ciphertext or keys: it sends row ids (or plaintext to be encrypted) and
// receives plaintext for rows the caller is authorised to read.

import { supabase } from "@/integrations/supabase/client";

export type PiiGatewayRow = Record<string, unknown>;

export type DecryptedOrderPii = {
  id: string;
  customer_phone: string;
  delivery_address: string | null;
  delivery_location: { latitude: number; longitude: number; accuracy?: number } | null;
};

export type DecryptedCustomerPii = {
  id: string;
  phone: string;
  default_address: string | null;
};

export type DecryptedSalePii = {
  id: string;
  customer_phone: string;
};

export class PiiGatewayError extends Error {
  code: string;
  status: number;
  constructor(code: string, status: number) {
    super(code);
    this.name = "PiiGatewayError";
    this.code = code;
    this.status = status;
  }
}

const MAX_IDS_PER_REQUEST = 100;

async function errorCode(error: unknown): Promise<{ code: string; status: number }> {
  const context = (error as { context?: unknown } | null)?.context;
  if (typeof Response !== "undefined" && context instanceof Response) {
    try {
      const payload = (await context.clone().json()) as { error?: unknown };
      if (typeof payload.error === "string") return { code: payload.error, status: context.status };
    } catch {
      // Fall through to the generic code.
    }
    return { code: "pii_gateway_failed", status: context.status };
  }
  return { code: "pii_gateway_failed", status: 0 };
}

export async function callPiiGateway<T extends PiiGatewayRow>(
  op: string,
  body: PiiGatewayRow = {},
): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T & { ok?: boolean; error?: string }>(
    "customer-pii",
    { body: { ...body, op } },
  );
  if (error) {
    const { code, status } = await errorCode(error);
    throw new PiiGatewayError(code, status);
  }
  if (!data || data.ok !== true) {
    throw new PiiGatewayError(
      typeof data?.error === "string" ? data.error : "pii_gateway_failed",
      0,
    );
  }
  return data;
}

function chunks<T>(values: T[], size: number) {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size)
    result.push(values.slice(index, index + size));
  return result;
}

async function decryptRecords<T extends { id: string }>(op: string, ids: string[]) {
  const unique = [...new Set(ids.filter(Boolean))];
  const records = new Map<string, T>();
  for (const batch of chunks(unique, MAX_IDS_PER_REQUEST)) {
    const data = await callPiiGateway<{ records?: T[] }>(op, { ids: batch });
    for (const record of data.records ?? []) records.set(String(record.id), record);
  }
  return records;
}

/** Staff only: decrypted phone, address and location for the given orders. */
export function decryptOrderPii(ids: string[]) {
  return decryptRecords<DecryptedOrderPii>("orders.decrypt", ids);
}

/** Staff only: decrypted phone and default address for CRM customers. */
export function decryptCustomerPii(ids: string[]) {
  return decryptRecords<DecryptedCustomerPii>("customers.decrypt", ids);
}

/** Staff only: decrypted customer phone for sales records. */
export function decryptSalePii(ids: string[]) {
  return decryptRecords<DecryptedSalePii>("sales.decrypt", ids);
}

/** Phone-like search terms are matched exactly through a keyed blind index. */
export function phoneSearchDigits(term: string) {
  const trimmed = term.trim();
  // Public order numbers (12345-67890) are searched as order numbers, not phones.
  if (/^\d{5}-\d{5}$/.test(trimmed)) return null;
  if (!/^[+\d\s().-]+$/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 6 && digits.length <= 32 ? digits : null;
}

/**
 * Staff only: blind-index tokens for an exact phone match (the number as
 * typed plus its local/international spellings), or [] for non-phone terms.
 */
export async function phoneSearchTokens(term: string): Promise<string[]> {
  const digits = phoneSearchDigits(term);
  if (!digits) return [];
  const data = await callPiiGateway<{ tokens?: unknown }>("search.token", { phone: digits });
  return Array.isArray(data.tokens)
    ? data.tokens.filter(
        (token): token is string =>
          typeof token === "string" && /^pb1\.[A-Za-z0-9_-]{43}$/.test(token),
      )
    : [];
}

/** PostgREST `or` clause matching any of the tokens in a blind-index column. */
export function blindIndexFilter(column: string, tokens: string[]) {
  return tokens.length ? `${column}.in.(${tokens.map((token) => `"${token}"`).join(",")})` : "";
}
