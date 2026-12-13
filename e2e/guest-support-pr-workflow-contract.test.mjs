import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(
  new URL("../.github/workflows/dashboard-workflows.yml", import.meta.url),
  "utf8",
);

test("guest-support PRs always run CI without path-filter blind spots", () => {
  const pullRequest = workflow.match(/  pull_request:\n([\s\S]*?)(?=  push:)/)?.[1] ?? "";
  assert.match(pullRequest, /branches:\s*\[main\]/);
  assert.doesNotMatch(pullRequest, /^\s+paths:/m);
});

test("guest-support CI retains main Dashboard and support regression coverage", () => {
  assert.match(workflow, /e2e\/support-message-long-press\.test\.mjs/);
  assert.match(workflow, /e2e\/support-order-additions\.test\.mjs/);
  assert.match(workflow, /e2e\/dashboard-analytics\.test\.mjs/);
  assert.match(workflow, /e2e\/dashboard-session-security\.test\.mjs/);
  assert.match(workflow, /e2e\/guest-support-\*\.test\.mjs/);
  assert.match(workflow, /e2e\/support-message-\*\.test\.mjs/);
});
