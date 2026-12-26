import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

const workflowPath = new URL("../.github/workflows/security-gate.yml", import.meta.url);

test("Deep GitHub security scan runs on every main pull request and push", async () => {
  const workflow = await readFile(workflowPath, "utf8");

  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /\n  pull_request:\n    branches:\n      - main\n/);
  assert.match(workflow, /\n  push:\n    branches:\n      - main\n/);
  assert.doesNotMatch(workflow, /\n  pull_request_target:/);
  assert.doesNotMatch(workflow, /\n\s+paths(?:-ignore)?:/);
  assert.match(workflow, /cancel-in-progress: true/);
  assert.match(workflow, /permissions:\n\s+contents: read/);
});

test("Deep Security Scan covers code, secrets, dependencies and regression checks", async () => {
  const workflow = await readFile(workflowPath, "utf8");

  assert.match(workflow, /semgrep==1\.177\.0/);
  assert.match(workflow, /--config p\/owasp-top-ten/);
  assert.match(workflow, /--config p\/typescript/);
  assert.doesNotMatch(workflow, /--config auto/);
  assert.match(workflow, /gitleaks\/gitleaks-action@e0c47f4f8be36e29cdc102c57e68cb5cbf0e8d1e # v3\n/);
  assert.match(workflow, /aquasecurity\/trivy-action@ed142fd0673e97e23eac54620cfb913e5ce36c25/);
  assert.match(workflow, /severity: HIGH,CRITICAL/);
  assert.match(workflow, /exit-code: "1"/);
  assert.match(workflow, /node --test e2e\/dashboard-\*\.test\.mjs/);
  assert.match(workflow, /bun run test:unit/);
  assert.match(workflow, /bun run build/);
  assert.match(workflow, /bun run test:ssr/);
  assert.match(workflow, /node scripts\/security-gate\.mjs/);
  assert.match(workflow, /node scripts\/android-security-gate\.mjs/);
  assert.match(workflow, /bun audit --audit-level=high/);
  assert.match(workflow, /--config p\/javascript/);
  assert.match(workflow, /--config p\/nodejs/);
  assert.doesNotMatch(workflow, /continue-on-error:\s*true/);
});

test("Deep Security Scan has one aggregator job", async () => {
  const workflow = await readFile(workflowPath, "utf8");

  assert.match(workflow, /deep-security-scan:\n\s+name: Deep Security Scan/);
  assert.match(workflow, /needs:\n\s+- quality\n\s+- application-security\n\s+- secrets\n\s+- sast\n\s+- supply-chain/);
  assert.match(workflow, /if: always\(\)/);
  assert.match(workflow, /APPLICATION_SECURITY: \$\{\{ needs\.application-security\.result \}\}/);
  for (const result of ["QUALITY", "APPLICATION_SECURITY", "SECRETS", "SAST", "SUPPLY_CHAIN"]) {
    assert.ok(workflow.includes(`"$${result}" != "success"`), `${result} must fail closed`);
  }
  assert.match(workflow, /exit 1/);
  assert.match(workflow, /Deep Security Scan blocked this run/);
});

// N-05: every action in every workflow is pinned to a full commit SHA (a tag can be moved by
// whoever controls the action's repository); the human-readable version stays in a comment.
const PINNED_ACTIONS = {
  "actions/checkout": { d23441a48e516b6c34aea4fa41551a30e30af803: "v6.1.0", "11d5960a326750d5838078e36cf38b85af677262": "v4" },
  "actions/upload-artifact": { ea165f8d65b6e75b540449e92b4886f43607fa02: "v4" },
  "oven-sh/setup-bun": { "0c5077e51419868618aeaa5fe8019c62421857d6": ["v2.2.0", "v2"] },
  "gitleaks/gitleaks-action": { e0c47f4f8be36e29cdc102c57e68cb5cbf0e8d1e: "v3" },
  "denoland/setup-deno": { "22d081ff2d3a40755e97629de92e3bcbfa7cf2ed": "v2.0.5" },
  "aquasecurity/trivy-action": { ed142fd0673e97e23eac54620cfb913e5ce36c25: "v0.36.0" },
};

test("every GitHub Action is pinned to a full commit SHA with its version in a comment (N-05)", async () => {
  const dir = new URL("../.github/workflows/", import.meta.url);
  const files = (await readdir(dir)).filter((name) => /\.ya?ml$/.test(name));
  assert.ok(files.length > 0);
  let count = 0;
  for (const name of files) {
    const workflow = await readFile(new URL(name, dir), "utf8");
    for (const line of workflow.split("\n")) {
      const match = line.match(/^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/);
      if (!match) continue;
      count += 1;
      const [, ref, rest] = match;
      if (ref.startsWith("./")) continue; // local action in this repo
      const pinned = ref.match(/^([\w.-]+\/[\w.-]+)@([0-9a-f]{40})$/);
      assert.ok(pinned, `${name}: "${ref}" must be pinned to a 40-hex commit SHA`);
      const [, action, sha] = pinned;
      const comment = rest.match(/^\s+# (v[\w.]+)\s*$/);
      assert.ok(comment, `${name}: ${action} must keep "# vX" after the SHA`);
      const known = PINNED_ACTIONS[action]?.[sha];
      assert.ok(known, `${name}: ${action}@${sha} is not a reviewed pin`);
      assert.ok([known].flat().includes(comment[1]), `${name}: ${action}@${sha} is ${known}, not ${comment[1]}`);
    }
  }
  assert.ok(count >= 40, `expected every uses: line to be checked, saw ${count}`);
});
