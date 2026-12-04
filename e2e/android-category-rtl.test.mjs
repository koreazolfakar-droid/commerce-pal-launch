import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';

const owner = 'store.spacecallapp.app.debug';
const n = (attrs, children = '') => '<node ' + Object.entries({package: owner, enabled: 'true', ...attrs})
  .map(([k,v]) => `${k}="${v}"`).join(' ') + '>' + children + '</node>';

function snapshot({right = true, dark = true, selected = true, targetHeight = 126,
    foreign = false, clickable = true} = {}) {
  const [left, edge] = right ? [900,1069] : [11,180];
  const label = n({'content-desc':'عرض كل المنتجات', bounds:`[${left},582][${edge},698]`});
  const button = n({clickable: String(clickable), checkable:'true', checked:String(selected),
    package: foreign ? 'other.app' : owner, bounds:`[${left},577][${edge},${577+targetHeight}]`}, label);
  return '<hierarchy>' + n({'content-desc': dark ? 'الوضع الفاتح' : 'الوضع الداكن'})
    + n({'content-desc':'تصنيفات المنتجات', bounds:'[0,582][1080,698]'}, button) + '</hierarchy>';
}

test('Arabic dark category QA checks the mirrored, selectable native touch target', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spacecall-rtl-'));
  try {
    const file = join(dir, 'ui.xml');
    function check(options) {
      writeFileSync(file, snapshot(options));
      return spawnSync('python3', ['android/parity/check-category-rtl.py', file, owner], {encoding:'utf8'});
    }
    const normal = check({});
    assert.equal(normal.status, 0, normal.stderr);
    for (const [options,error] of [
      [{right:false}, /logical right edge/], [{dark:false}, /dark theme not active/],
      [{selected:false}, /not selected/], [{targetHeight:110}, /below 44 dp/],
      [{foreign:true}, /app-owned rail action/], [{clickable:false}, /app-owned rail action/],
    ]) {
      const failure = check(options);
      assert.equal(failure.status, 1);
      assert.match(failure.stderr, error);
    }
  } finally {
    rmSync(dir, {recursive:true, force:true});
  }
});

test('CI passes RTL as an emulator-step environment flag without altering the collection smoke command', () => {
  const workflow = readFileSync('.github/workflows/android-storefront-ci.yml', 'utf8');
  const step = workflow.match(/    - name: Install and exercise native routes\n([\s\S]*?)\n      - name:/)?.[1];
  assert.ok(step, 'emulator step missing');
  const env = step.match(/\n        env:\n([\s\S]*?)\n        with:/)?.[1];
  assert.ok(env, 'emulator step environment missing');
  assert.match(env, /^ {10}SPACE_CALL_QA_CATEGORY_RTL: "1"$/m);
  assert.match(env, /^ {10}SPACE_CALL_QA_STOREFRONT_PARITY: "1"$/m);
  assert.match(step, /\n          script: bash android\/parity\/smoke\.sh[ \t]/);
  assert.match(readFileSync('android/parity/smoke.sh', 'utf8'), /SPACE_CALL_QA_CATEGORY_RTL:-0/);
});
