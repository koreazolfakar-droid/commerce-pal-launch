// Resumable, idempotent maintenance runner for customer PII.
//
//   backfill           encrypt plaintext that has no ciphertext yet
//   verify             decrypt every unverified ciphertext, compare it with the
//                      retained plaintext (or check it is well formed when the
//                      row is ciphertext-only) and stamp pii_verified_at
//   verify_all         same, including rows that were already verified
//   rewrap             re-encrypt ciphertext under the active key (rotation)
//   restore_plaintext  rewrite missing plaintext from ciphertext (rollback)
//
// Every write is guarded in SQL by digests of the plaintext and ciphertext that
// were read, so concurrent edits are skipped rather than overwritten, and the
// runner can be interrupted and re-run at any time. Results contain counts only.

import {
  decryptPii,
  envelopeKeyId,
  encryptPii,
  phoneBlindIndex,
  rewrapPii,
  type PiiKeyring,
} from "./piiCrypto.ts";
import { canonicalPlaintext, PII_GROUPS, PII_TABLES, type PiiTable } from "./piiRecords.ts";

export type MaintenanceOperation =
  "backfill" | "verify" | "verify_all" | "rewrap" | "restore_plaintext";

export type RpcCaller = (name: string, args: Record<string, unknown>) => Promise<unknown>;

export type TableReport = {
  read: number;
  updated: number;
  skipped: number;
  mismatched: number;
  failed: number;
};

type ExportRow = {
  key: string;
  plain: Record<string, unknown>;
  enc: Record<string, unknown>;
  src_digest: string;
  enc_digest: string;
};

const PAGE_SIZE = 100;
const MAX_PAGES_PER_TABLE = 500;

function emptyReport(): TableReport {
  return { read: 0, updated: 0, skipped: 0, mismatched: 0, failed: 0 };
}

async function planRow(
  keyring: PiiKeyring,
  table: PiiTable,
  operation: MaintenanceOperation,
  row: ExportRow,
): Promise<{ values?: Record<string, unknown>; verified?: boolean; mismatch?: boolean }> {
  const groups = PII_GROUPS[table];

  if (operation === "backfill") {
    const values: Record<string, unknown> = {};
    for (const group of groups) {
      const plaintext = group.plaintext(row.plain);
      if (plaintext === null || row.enc[group.enc] !== null) continue;
      const envelope = await encryptPii(keyring, group.field, plaintext);
      // Verify-after-write in memory before anything is persisted.
      if ((await decryptPii(keyring, group.field, envelope)) !== plaintext) {
        return { mismatch: true };
      }
      values[group.enc] = envelope;
      if (group.bidx && row.enc[group.bidx] === null) {
        const bidx = await phoneBlindIndex(keyring, plaintext);
        if (bidx) values[group.bidx] = bidx;
      }
    }
    return Object.keys(values).length ? { values } : {};
  }

  if (operation === "verify" || operation === "verify_all") {
    for (const group of groups) {
      const envelope = row.enc[group.enc];
      const plaintext = group.plaintext(row.plain);
      if (typeof envelope !== "string") {
        if (plaintext !== null) return { mismatch: true };
        continue;
      }
      const decrypted = canonicalPlaintext(
        group.field,
        await decryptPii(keyring, group.field, envelope),
      );
      if (decrypted === null) return { mismatch: true };
      if (plaintext !== null && decrypted !== plaintext) return { mismatch: true };
      if (group.bidx) {
        const expected = await phoneBlindIndex(keyring, decrypted);
        if ((row.enc[group.bidx] ?? null) !== expected) return { mismatch: true };
      }
    }
    return { verified: true };
  }

  if (operation === "rewrap") {
    const values: Record<string, unknown> = {};
    for (const group of groups) {
      const envelope = row.enc[group.enc];
      if (typeof envelope !== "string" || envelopeKeyId(envelope) === keyring.activeKeyId) continue;
      const before = await decryptPii(keyring, group.field, envelope);
      const rewrapped = await rewrapPii(keyring, group.field, envelope);
      if ((await decryptPii(keyring, group.field, rewrapped)) !== before) return { mismatch: true };
      values[group.enc] = rewrapped;
    }
    return Object.keys(values).length ? { values } : {};
  }

  // restore_plaintext
  const values: Record<string, unknown> = {};
  for (const group of groups) {
    const envelope = row.enc[group.enc];
    if (typeof envelope !== "string" || group.plaintext(row.plain) !== null) continue;
    Object.assign(values, group.restore(await decryptPii(keyring, group.field, envelope)));
  }
  return Object.keys(values).length ? { values } : {};
}

export async function runPiiMaintenance(
  keyring: PiiKeyring,
  rpc: RpcCaller,
  operation: MaintenanceOperation,
  tables: readonly PiiTable[] = PII_TABLES,
): Promise<Record<string, TableReport>> {
  const reports: Record<string, TableReport> = {};
  const applyMode =
    operation === "backfill" ? "encrypt" : operation === "verify_all" ? "verify" : operation;

  for (const table of tables) {
    const report = emptyReport();
    reports[table] = report;
    let after: string | null = null;

    for (let page = 0; page < MAX_PAGES_PER_TABLE; page += 1) {
      const rows = (await rpc("pii_maintenance_rows", {
        p_table: table,
        p_mode: operation,
        p_after: after,
        p_limit: PAGE_SIZE,
        p_active_key_id: operation === "rewrap" ? keyring.activeKeyId : null,
      })) as ExportRow[] | null;
      if (!Array.isArray(rows) || rows.length === 0) break;

      const writes: Record<string, unknown>[] = [];
      for (const row of rows) {
        report.read += 1;
        try {
          const plan = await planRow(keyring, table, operation, row);
          if (plan.mismatch) {
            report.mismatched += 1;
          } else if (plan.values || plan.verified) {
            writes.push({
              key: row.key,
              src_digest: row.src_digest,
              enc_digest: row.enc_digest,
              ...(plan.values ? { values: plan.values } : {}),
            });
          } else {
            report.skipped += 1;
          }
        } catch {
          report.failed += 1;
        }
      }

      if (writes.length) {
        const result = (await rpc("pii_maintenance_apply", {
          p_table: table,
          p_mode: applyMode,
          p_rows: writes,
        })) as { updated?: number; skipped?: number } | null;
        report.updated += Number(result?.updated ?? 0);
        report.skipped += Number(result?.skipped ?? 0);
      }

      after = rows[rows.length - 1].key;
      if (rows.length < PAGE_SIZE) break;
    }
  }
  return reports;
}
