import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("automatic CI uses one PR gate without duplicate responsive runners", async () => {
  const [storefront, hero, bottomNav] = await Promise.all([
    read(".github/workflows/storefront-ci.yml"),
    read(".github/workflows/hero-responsive-ci.yml"),
    read(".github/workflows/bottom-nav-responsive-ci.yml"),
  ]);

  assert.match(storefront, /pull_request:[\s\S]*?branches:[\s\S]*?- main/);
  assert.match(storefront, /workflow_dispatch:/);
  assert.match(storefront, /\n  push:\n[\s\S]*?branches:[\s\S]*?- main/);

  assert.match(storefront, /bun run test:unit/);

  assert.match(storefront, /ui-polish-responsive-check\.mjs/);
  assert.match(storefront, /hero-responsive-check\.mjs/);
  assert.match(storefront, /bottom-nav-responsive-check\.mjs/);

  for (const workflow of [hero, bottomNav]) {
    assert.match(workflow, /^name:[\s\S]*?\non:\n  workflow_dispatch:/);
    assert.doesNotMatch(workflow, /\n  pull_request:\n/);
    assert.doesNotMatch(workflow, /\n  push:\n/);
  }
});

/** The text of one job, from its key to the next job. */
function jobText(workflow, id) {
  const jobs = workflow.slice(workflow.indexOf("\njobs:\n") + "\njobs:".length);
  const start = jobs.indexOf(`\n  ${id}:\n`);
  assert.ok(start >= 0, `job ${id} must exist`);
  const rest = jobs.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[\w-]+:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

/** The check name GitHub reports for every job: its `name:`, or else its key. */
function checkNames(workflow) {
  const jobs = workflow.slice(workflow.indexOf("\njobs:\n") + "\njobs:".length);
  return [...jobs.matchAll(/\n {2}([\w-]+):\n/g)].map(([, id]) => {
    const name = jobText(workflow, id).match(/\n {4}name: (.+)/);
    return name ? name[1].trim() : id;
  });
}

test("the required check is one job that always runs and covers every quality step", async () => {
  const [storefront, gate, pkg] = await Promise.all([
    read(".github/workflows/storefront-ci.yml"),
    read(".github/workflows/security-gate.yml"),
    read("package.json"),
  ]);
  const triggers = (text) => text.slice(text.indexOf("\non:\n"), text.indexOf("\npermissions:"));
  for (const text of [storefront, gate]) {
    assert.doesNotMatch(triggers(text), /paths(?:-ignore)?:/, "a path filter would skip the check");
    assert.match(
      triggers(text),
      /pull_request:\n {4}branches:\n {6}- main\n[\s\S]*- "claude\/\*\*"/,
    );
    assert.match(triggers(text), /\n {2}push:\n {4}branches:\n {6}- main\n/);
  }

  const validate = jobText(storefront, "validate");
  // GitHub counts a skipped job as passed, and continue-on-error hides a failure.
  assert.doesNotMatch(validate, /\n\s+(?:- )?if:/);
  assert.doesNotMatch(validate, /continue-on-error/);
  for (const command of [
    "bun run typecheck",
    "bun run lint",
    "node scripts/security-gate.mjs",
    "node scripts/android-security-gate.mjs",
    "bun run test:unit",
    "bun run build",
    "bun run test:ssr",
    "bun audit --audit-level=high",
  ]) {
    assert.ok(validate.includes(command), `validate must run: ${command}`);
  }
  // This glob is what makes a separate dashboard-*.test.mjs step unnecessary.
  assert.equal(JSON.parse(pkg).scripts["test:unit"], "node --test e2e/*.test.mjs");
});

test("the merge-gate check names each belong to exactly one job", async () => {
  const dir = new URL("../.github/workflows/", import.meta.url);
  const owners = { validate: [], "Deep Security Scan": [] };
  for (const file of (await readdir(dir)).filter((name) => /\.ya?ml$/.test(name))) {
    for (const name of checkNames(await readFile(new URL(file, dir), "utf8"))) {
      owners[name]?.push(file);
    }
  }
  assert.deepEqual(owners, {
    validate: ["storefront-ci.yml"],
    "Deep Security Scan": ["security-gate.yml"],
  });
});

test("the backend container check runs on every backend change", async () => {
  const backend = await read(".github/workflows/rust-backend-ci.yml");
  assert.equal(backend.match(/- "backend\/\*\*"/g)?.length, 2, "pull requests and pushes");
  const container = jobText(backend, "container");
  assert.match(container, /docker build -t spacecall-security-runtime backend/);
  assert.match(container, /id -u\)" = 10001/);
});

test("the isolated database suites all still run", async () => {
  const commerce = await read(".github/workflows/dashboard-commerce-acceptance.yml");
  for (const command of [
    "node e2e/dashboard-commerce-acceptance.mjs",
    "bun run test:care",
    "bun run test:record-pages",
    "bun run test:section-banners",
    "bun run test:ad-cards",
  ]) {
    assert.ok(commerce.includes(`run: ${command}\n`), command);
  }
  assert.doesNotMatch(commerce, /continue-on-error/);
});

test("a change to the Care store pages runs the Care suites", async () => {
  const commerce = await read(".github/workflows/dashboard-commerce-acceptance.yml");
  for (const path of [
    "src/components/care/**",
    "src/lib/care/**",
    "src/routes/my-repairs*",
    "src/routes/repairs*",
    "supabase/**",
  ]) {
    assert.equal(commerce.split(`"${path}",`).length - 1, 2, `${path}: pull requests and pushes`);
  }
});
