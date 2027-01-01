// Release safety: no GitHub workflow or package script may deploy the Worker,
// Edge Functions or migrations. wrangler.jsonc routes the Worker to the
// production custom domains, so any `wrangler deploy` from CI would be a
// production release. Production frontend deploys happen only through
// Cloudflare Workers Builds on `main`, configured in Cloudflare, not here.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

/** Commands and actions that would deploy or change production. */
export const FORBIDDEN_RELEASE_PATTERNS = [
  [/\bwrangler\s+(?:deploy|publish)\b/, "wrangler deploy"],
  [/\bwrangler\s+versions\s+(?:upload|deploy)\b/, "wrangler versions upload/deploy"],
  [/\bwrangler\s+pages\s+deploy\b/, "wrangler pages deploy"],
  [/\bwrangler\s+(?:secret|kv|r2|d1)\b/, "wrangler account changes"],
  [/cloudflare\/(?:wrangler-action|pages-action)/, "Cloudflare deploy action"],
  [/\bCLOUDFLARE_(?:API_TOKEN|ACCOUNT_ID)\b/, "Cloudflare credentials"],
  [
    /\bsupabase\s+(?:functions\s+deploy|db\s+push|migration\s+up|secrets\s+set|link)\b/,
    "Supabase production change",
  ],
  [/\bSUPABASE_ACCESS_TOKEN\b/, "Supabase management token"],
];

/** Returns the names of the forbidden patterns found in the text. */
export function releaseViolations(text) {
  return FORBIDDEN_RELEASE_PATTERNS.filter(([pattern]) => pattern.test(text)).map(
    ([, name]) => name,
  );
}

async function workflowFiles() {
  const dir = new URL(".github/workflows/", root);
  const names = (await readdir(dir)).filter((name) => /\.ya?ml$/.test(name));
  return Promise.all(names.map(async (name) => [name, await readFile(new URL(name, dir), "utf8")]));
}

test("the guard recognises every deploy route it is meant to block", () => {
  for (const line of [
    "run: npx wrangler deploy",
    "run: bunx wrangler versions upload",
    "run: wrangler pages deploy dist",
    "uses: cloudflare/wrangler-action@v3",
    "CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}",
    "run: supabase functions deploy care-public",
    "run: supabase db push",
    "SUPABASE_ACCESS_TOKEN: x",
  ]) {
    assert.notDeepEqual(releaseViolations(line), [], line);
  }
  for (const line of [
    "run: bun run build:cloudflare",
    "wrangler types --config wrangler.jsonc",
    '- "wrangler.jsonc"',
  ]) {
    assert.deepEqual(releaseViolations(line), [], line);
  }
});

test("no GitHub workflow can deploy the Worker, Edge Functions or migrations", async () => {
  const files = await workflowFiles();
  assert.ok(files.length > 0);
  for (const [name, text] of files) {
    assert.deepEqual(releaseViolations(text), [], `.github/workflows/${name}`);
  }
});

test("no package script deploys", async () => {
  const { scripts } = JSON.parse(await read("package.json"));
  for (const [name, command] of Object.entries(scripts)) {
    assert.deepEqual(releaseViolations(command), [], `script ${name}`);
  }
});

test("the staging workflow only builds: pull requests or manual runs, read-only token", async () => {
  const text = await read(".github/workflows/cloudflare-workers-staging.yml");
  const on = text.slice(text.indexOf("\non:"), text.indexOf("\npermissions:"));
  assert.doesNotMatch(on, /^\s{2}push:/m, "staging must not run on push");
  assert.match(on, /^\s{2}pull_request:/m);
  assert.match(text, /\npermissions:\n\s+contents: read\n/);
  assert.doesNotMatch(text, /contents: write|deployments: write|id-token: write/);
  assert.match(text, /bun run build:cloudflare/);
  assert.match(text, /CLOUDFLARE_STAGING=1 bun run build:cloudflare/);
  assert.match(text, /CLOUDFLARE_STAGING=1 \.\/node_modules\/\.bin\/vite preview/);
  assert.match(text, /node --test e2e\/cloudflare-release-guard\.test\.mjs/);
});

test("wrangler.jsonc still routes to the production domains (documented, not a staging target)", async () => {
  const config = JSON.parse(await read("wrangler.jsonc"));
  const patterns = config.routes.map((route) => route.pattern);
  assert.deepEqual(patterns, [
    "spacecallapp.store",
    "www.spacecallapp.store",
    "app.spacecallapp.store",
  ]);
  const doc = await read("docs/cloudflare-workers-migration.md");
  assert.match(doc, /## Release safety/);
  assert.match(doc, /wrangler\.jsonc[^\n]*production custom domains/);
});

test("staging Worker config cannot bind production domains", async () => {
  const config = JSON.parse(await read("wrangler.staging.jsonc"));
  assert.equal(config.workers_dev, true);
  assert.equal(config.routes, undefined);
  assert.doesNotMatch(JSON.stringify(config), /spacecallapp\.store/);
});
