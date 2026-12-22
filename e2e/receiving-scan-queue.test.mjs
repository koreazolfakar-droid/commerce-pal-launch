import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/dashboard/lib/receivingScan.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { createScanQueue, isRetryableScanError, knownScanError, lineAmount, normalizeScanCode, scanErrorMessage } =
  await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);

const request = (requestId) => ({ requestId, code: requestId, poItemId: null, quantity: 1, condition: "usable" });
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test("scanner text is cleaned; Arabic digits convert and Arabic letters are reported", () => {
  assert.deepEqual(normalizeScanCode("  ٠١٢٣٤۵\r\n"), { code: "012345", wrongLayout: false });
  assert.deepEqual(normalizeScanCode("\u200fAB-12\t"), { code: "AB-12", wrongLayout: false });
  assert.equal(normalizeScanCode("شلا-12").wrongLayout, true);
});

test("line amounts have no floating-point drift", () => {
  assert.equal(lineAmount(3, 19.99), 59.97);
  assert.equal(lineAmount(3, 0.1), 0.3);
  assert.equal(lineAmount(1000, 1.15), 1150);
});

test("a database answer is final, a lost request is not", () => {
  assert.equal(isRetryableScanError({ message: "TypeError: Failed to fetch", code: "", status: 0 }), true);
  assert.equal(isRetryableScanError({ message: "Bad gateway", status: 502 }), true);
  assert.equal(isRetryableScanError({ message: "no connection", code: "PGRST002", status: 503 }), true);
  assert.equal(isRetryableScanError({ message: "deadlock detected", code: "40P01", status: 500 }), true);
  assert.equal(isRetryableScanError({ message: "purchase_order_not_open", code: "55000", status: 500 }), false);
  assert.equal(isRetryableScanError({ message: "dashboard_staff_required", code: "42501", status: 403 }), false);
  assert.equal(isRetryableScanError({ message: "scan_locked", code: "55000", status: 400 }), false);
  assert.equal(isRetryableScanError({ message: "JWT expired", code: "PGRST303", status: 401 }), true);
});

test("scans are sent one at a time, in order", async () => {
  const log = [];
  let active = 0;
  const queue = createScanQueue({
    send: async (r) => {
      assert.equal(++active, 1);
      await settle();
      active--;
      return { scanId: r.requestId };
    },
    onResult: (r) => log.push(r.scanId), onRefused: assert.fail, onChange: () => {},
  });
  ["a", "b", "c"].forEach((id) => queue.add(request(id)));
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(log, ["a", "b", "c"]);
});

test("a dropped connection keeps every scan and retries with the same id", async () => {
  const sent = [];
  let online = false;
  let last;
  const queue = createScanQueue({
    send: async (r) => {
      sent.push(r.requestId);
      if (!online) throw { message: "Failed to fetch", code: "" };
      return { scanId: r.requestId };
    },
    onResult: () => {}, onRefused: assert.fail, onChange: (s) => (last = s),
  });
  queue.add(request("a"));
  await settle();
  queue.add(request("b"));
  await settle();
  assert.deepEqual([last.stalled, last.pending.length, sent], [true, 2, ["a"]]);
  online = true;
  queue.retry();
  await settle();
  assert.deepEqual([last.stalled, last.pending.length, sent], [false, 0, ["a", "a", "b"]]);
});

test("a refusal is reported and does not block the next scan; saved scans resume", async () => {
  const refused = [];
  const done = [];
  const queue = createScanQueue({
    initial: [request("bad"), request("ok")],
    send: async (r) => {
      if (r.requestId === "bad") throw { message: "purchase_order_not_open", code: "55000" };
      return { scanId: r.requestId };
    },
    onResult: (r) => done.push(r.scanId), onRefused: (e) => refused.push(e.message), onChange: () => {},
  });
  queue.retry();
  await settle();
  assert.deepEqual([refused, done], [["purchase_order_not_open"], ["ok"]]);
});

test("database error names never reach the user", () => {
  assert.match(scanErrorMessage(new Error("scan_locked"), false), /already part of a receipt/);
  assert.match(scanErrorMessage(new Error("scan_locked"), true), /إيصال/);
  assert.doesNotMatch(scanErrorMessage(new Error('relation "x" violates'), false), /relation/);
});

test("every refusal of the gift, rejection, approval and stock-level rules is explained", async () => {
  const sql = (await Promise.all(["20261223100000_receiving_terms", "20261223100100_stock_levels"].map((name) =>
    readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8")))).join("\n");
  const raised = [...sql.matchAll(/raise exception '((?:gift_|stock_level|variant_not_found|admin approval|rejected units|rejection reason|free units)[^']*)'/g)]
    .map((match) => match[1].replace("%%", "%"));
  assert.ok(raised.length >= 18, String(raised.length));
  for (const code of raised) for (const arabic of [false, true])
    assert.ok(knownScanError(new Error(code), arabic), `${code} (${arabic ? "ar" : "en"})`);
  assert.equal(knownScanError(new Error("something else"), false), null);
});
