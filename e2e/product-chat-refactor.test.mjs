import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function loadHelper(name) {
  const source = await readFile(new URL(`../src/components/support/${name}.ts`, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
}

const { dayKey, dayLabel, displayMessage } = await loadHelper("supportThreadPresentation");
const { firstArchiveStart, searchSupportArchive } = await loadHelper("supportArchiveSearch");

test("message display folds only exact bilingual product snapshots and never changes the source body", () => {
  const context = { title: "Phone", title_ar: "هاتف", variant: "Black" };
  const original = { body: "Inquiry about: Phone · Black\nOrder reference: 12345-67890\n\nQuestion", product_context: context };
  assert.deepEqual(displayMessage(original), { body: "Order reference: 12345-67890\nQuestion", folded: true });
  assert.equal(original.body, "Inquiry about: Phone · Black\nOrder reference: 12345-67890\n\nQuestion");
  assert.deepEqual(displayMessage({ body: "استفسار عن: هاتف\nرقم الطلب: 12345-67890\n\nسؤال", product_context: context }), { body: "رقم الطلب: 12345-67890\nسؤال", folded: true });
  const mismatch = { ...original, body: original.body.replace("Phone", "Other") };
  assert.deepEqual(displayMessage(mismatch), { body: mismatch.body, folded: false });
  assert.deepEqual(displayMessage({ body: original.body }), { body: original.body, folded: false });
  const defaultVariant = { body: "Inquiry about: Phone\nOrder reference: 12345-67890\n\nQuestion", product_context: { ...context, variant: "Default Title" } };
  assert.equal(displayMessage(defaultVariant).folded, true);
});

test("date grouping and labels preserve local day boundaries and bilingual today/yesterday", () => {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  assert.notEqual(dayKey(today.toISOString()), dayKey(yesterday.toISOString()));
  assert.equal(dayLabel(today.toISOString(), false), "Today");
  assert.equal(dayLabel(today.toISOString(), true), "اليوم");
  assert.equal(dayLabel(yesterday.toISOString(), false), "Yesterday");
  assert.equal(dayLabel(yesterday.toISOString(), true), "أمس");
});

test("structured archive search is bounded to ten pages, forwards cancellation and offers next cursor", async () => {
  const signal = new AbortController().signal;
  const calls = [];
  const loader = async (customer, page, cursor, receivedSignal) => {
    calls.push({ customer, page, cursor });
    assert.equal(receivedSignal, signal);
    return { structured: true, has_older: true, messages: [
      { id: String(page), body: "irrelevant", product_context: { title_ar: "هاتف" } },
      { id: "duplicate", body: "هاتف" },
    ] };
  };
  const result = await searchSupportArchive("customer", firstArchiveStart, "هاتف", signal, loader);
  assert.equal(calls.length, 10);
  assert.deepEqual(calls[0], { customer: "customer", page: 0, cursor: null });
  assert.deepEqual(calls[1].cursor, { direction: "older", id: "0" });
  assert.deepEqual(result.next, { offset: 10, cursor: { direction: "older", id: "9" } });
  assert.equal(result.messages.length, 11);
  assert.equal(result.messages[0].id, "9");
});

test("legacy archive search uses page offsets, stops at exhaustion and matches case-insensitively", async () => {
  const calls = [];
  const signal = new AbortController().signal;
  const loader = async (_customer, page, cursor) => {
    calls.push([page, cursor]);
    return { structured: false, has_older: page === 4, messages: [{ id: String(page), body: page === 4 ? "PHONE" : "other" }] };
  };
  const result = await searchSupportArchive("customer", { offset: 4, cursor: null }, "phone", signal, loader);
  assert.deepEqual(calls, [[4, null], [5, null]]);
  assert.deepEqual(result.messages.map(message => message.id), ["4"]);
  assert.equal(result.next, null);
});

test("aborted archive search performs no request and propagates loader errors", async () => {
  const controller = new AbortController();
  controller.abort();
  let called = false;
  await assert.rejects(searchSupportArchive("customer", firstArchiveStart, "phone", controller.signal, async () => { called = true; }), /Search canceled/);
  assert.equal(called, false);
  await assert.rejects(searchSupportArchive("customer", firstArchiveStart, "phone", new AbortController().signal, async () => { throw new Error("offline"); }), /offline/);
});
