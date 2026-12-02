import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { test } from "node:test";

const workflow = readFileSync(new URL("../.github/workflows/android-ci.yml", import.meta.url), "utf8");

test("Android CI explicitly overrides the retired tools package default", () => {
  const setup = workflow.match(/- name: Setup Android SDK\n([\s\S]*?)(?=\n\s+- name:)/)?.[1];
  assert.ok(setup, "SDK setup step must exist");
  const packages = setup.match(/^\s+packages:\s*([^\n]+)$/m)?.[1].trim();
  assert.equal(packages, "platform-tools", "do not inherit the obsolete tools package from setup-android");
  assert.match(workflow, /sdkmanager "platform-tools" "platforms;android-36" "build-tools;36\.0\.0"/);
});
