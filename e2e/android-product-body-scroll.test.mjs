import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const owner = "store.spacecallapp.app.debug";
function run(t, xml, ...directions) {
  const directory = mkdtempSync(join(tmpdir(), "spacecall-product-body-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const snapshot = join(directory, "product.xml");
  writeFileSync(snapshot, `<hierarchy>${xml}</hierarchy>`);
  return spawnSync("python3", ["android/parity/product-body-scroll.py", owner, snapshot, ...directions], { encoding: "utf8" });
}

test("the sticky purchase rail and horizontal gallery are excluded from the product swipe", (t) => {
  const result = run(t, `<node package="${owner}" bounds="[0,0][1080,2340]" scrollable="false">
    <node package="${owner}" bounds="[0,286][1080,1730]" scrollable="true">
      <node package="${owner}" bounds="[42,412][1038,1159]" scrollable="true"/>
    </node>
    <node package="${owner}" bounds="[0,1730][1080,2043]" scrollable="false"/>
  </node>`);
  assert.equal(result.status, 0, result.stderr);
  const [x1, y1, x2, y2] = result.stdout.trim().split(" ").map(Number);
  assert.ok(x1 > 0 && x1 < 42 && x2 === x1);
  assert.ok(y2 > 286 && y1 > y2 && y1 < 1730);
});

test("foreign and ambiguous hierarchies cannot be swiped as a product", (t) => {
  assert.equal(run(t, '<node package="com.android.chrome" bounds="[0,286][1080,1730]" scrollable="true"/>').status, 1);
  const scroll = `<node package="${owner}" bounds="[0,286][1080,1730]" scrollable="true"/>`;
  assert.equal(run(t, scroll.repeat(2)).status, 1);
});

test("short product swipes stay inside the same body without skipping a shelf", (t) => {
  const node = `<node package="${owner}" bounds="[0,286][1080,1730]" scrollable="true"/>`;
  const norm = run(t, node);
  const short = run(t, node, "short");
  assert.equal(short.status, 0, short.stderr);
  const [,, , normalEnd] = norm.stdout.trim().split(" ").map(Number);
  const [, start,, shortEnd] = short.stdout.trim().split(" ").map(Number);
  assert.ok(start < 1730 && normalEnd < shortEnd && shortEnd < start);
});
