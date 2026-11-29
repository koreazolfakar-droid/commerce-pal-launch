import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/supportDrafts.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
const { createSupportDraftStore } = await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));

test("unsent staff drafts survive conversation changes but never cross accounts", () => {
  const drafts = createSupportDraftStore();
  drafts.setAccount("staff-a");
  drafts.write("staff-a", "customer-a", "first draft");
  drafts.write("staff-a", "customer-b", "second draft");
  assert.equal(drafts.read("staff-a", "customer-a"), "first draft");
  assert.equal(drafts.read("staff-a", "customer-b"), "second draft");
  assert.equal(drafts.read("staff-b", "customer-a"), "");
  drafts.setAccount("staff-a");
  assert.equal(drafts.read("staff-a", "customer-a"), "first draft");
  drafts.setAccount("staff-b");
  drafts.write("staff-a", "customer-a", "stale write");
  assert.equal(drafts.read("staff-b", "customer-a"), "");
  drafts.setAccount("staff-a");
  assert.equal(drafts.read("staff-a", "customer-a"), "");
  drafts.write("staff-a", "customer-a", "another draft");
  drafts.setAccount(null);
  drafts.setAccount("staff-a");
  assert.equal(drafts.read("staff-a", "customer-a"), "");
});

test("draft storage is bounded, and clearing a draft removes its data", () => {
  const drafts = createSupportDraftStore();
  drafts.setAccount("staff");
  for (let i = 0; i <= 100; i++) drafts.write("staff", String(i), "x".repeat(3000));
  assert.equal(drafts.read("staff", "0"), "");
  assert.equal(drafts.read("staff", "100").length, 2000);
  drafts.write("staff", "100", "");
  assert.equal(drafts.read("staff", "100"), "");
});
