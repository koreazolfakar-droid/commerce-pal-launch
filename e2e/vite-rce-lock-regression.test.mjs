import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const lock = JSON.parse(
  readFileSync(new URL("../bun.lock", import.meta.url), "utf8").replace(/,\s*([}\]])/g, "$1"),
);

const packages = lock.packages;
const vite = packages.vite;
const rolldownKey = packages["vite/rolldown"] ? "vite/rolldown" : "rolldown";
const rolldown = packages[rolldownKey];

function versionParts(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  assert.ok(match, `Expected a stable version, got ${version}`);
  return match.slice(1).map(Number);
}

function assertVersionFloor(version, minimum) {
  const actual = versionParts(version);
  const required = versionParts(minimum);
  const difference = actual.findIndex((part, index) => part !== required[index]);
  assert.ok(difference < 0 || actual[difference] > required[difference], `${version} < ${minimum}`);
}

test("Vite dev-server RCE advisory GHSA-p4f5-76q4-ffq7 stays patched", () => {
  assertVersionFloor(manifest.devDependencies.vite.replace(/^\^/, ""), "8.2.6");
  assert.equal(lock.workspaces[""].devDependencies.vite, manifest.devDependencies.vite);
  assertVersionFloor(vite[0].replace(/^vite@/, ""), "8.2.6");
  assert.match(vite[3], /^sha512-[A-Za-z0-9+/]{86}==$/);
});

test("Vite resolves patched Rolldown and its matching OXC types", () => {
  const minimum = vite[2].dependencies.rolldown.replace(/^~/, "");
  const version = rolldown[0].replace(/^rolldown@/, "");
  assertVersionFloor(minimum, "1.2.18");
  assertVersionFloor(version, minimum);
  assert.deepEqual(versionParts(version).slice(0, 2), versionParts(minimum).slice(0, 2));
  const typesName = "@oxc-project/types";
  const typesVersion = rolldown[2].dependencies[typesName].replace(/^=/, "");
  const types = packages[`${rolldownKey}/${typesName}`] ?? packages[typesName];
  assert.equal(types[0], `${typesName}@${typesVersion}`);
  assert.match(rolldown[3], /^sha512-[A-Za-z0-9+/]{86}==$/);
});

test("all native bindings resolve to Vite's locked Rolldown version with integrity", () => {
  const bindings = Object.entries(rolldown[2].optionalDependencies).filter(([name]) =>
    name.startsWith("@rolldown/binding-"),
  );
  assert.ok(bindings.length >= 15);
  for (const [name, version] of bindings) {
    assert.equal(`rolldown@${version}`, rolldown[0], name);
    const entry = packages[`${rolldownKey}/${name}`] ?? packages[name];
    assert.ok(entry, `Missing ${name}`);
    assert.equal(entry[0], `${name}@${version}`, name);
    assert.match(entry[3], /^sha512-[A-Za-z0-9+/]{86}==$/, name);
  }
});
