import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const owner = "store.spacecallapp.app.debug";
function card(handle, title, { enabled = true, packageName = owner, bounds = "[40,1500][440,1630]", brand = false } = {}) {
  const marker = brand ? "home-brand-product:apple:" : "home-product:";
  return `<node package="${owner}">
    <node package="${owner}" clickable="true"><node package="${owner}" content-desc="${marker}${handle}"/></node>
    <node package="${packageName}" enabled="${enabled}" clickable="true" bounds="${bounds}">
      <node package="${owner}" content-desc="Add ${title} to cart"/><node package="${owner}" text="Add to cart"/>
    </node></node>`;
}
function select(t, xml, handle) {
  const dir = mkdtempSync(join(tmpdir(), "spacecall-home-action-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "nodes.xml");
  writeFileSync(path, `<hierarchy>${xml}</hierarchy>`);
  return spawnSync("python3", ["android/parity/home-quick-add-target.py", path, owner, handle], { encoding: "utf8" });
}
test("Home quick-add selects the action in the exact product card", t => {
  const r = select(t, card("unrelated", "Not the selected item") + card("target", "Target", { brand: true }), "target");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "240\t1565\tTarget");
});
test("Home quick-add rejects clipped, foreign and disabled buttons", t => {
  for (const options of [{ enabled: false }, { packageName: "foreign" }, { bounds: "[40,1500][55,1630]" }]) {
    assert.equal(select(t, card("unrelated", "Other") + card("target", "Target", options), "target").status, 1);
  }
});
