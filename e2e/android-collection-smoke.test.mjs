import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';

const owner = 'store.spacecallapp.app.debug';
const run = (...args) => spawnSync('python3', ['android/parity/collection-evidence.py', ...args], {encoding: 'utf8'});

function evidence(t) {
  const dir = mkdtempSync(join(tmpdir(), 'collection-evidence-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const snapshot = join(dir, 'catalog.json');
  writeFileSync(snapshot, JSON.stringify([
    {title:'Samsung', handles:['samsung-only', 'shared']},
    {title:'ACEFAST', handles:['acefast-only', 'shared']},
  ]));
  const write = (filename, nodes) => {
    const xml = join(dir, filename);
    writeFileSync(xml, '<hierarchy>' + nodes.join('') + '</hierarchy>');
    return xml;
  };
  const card = (handle, pkg = owner) => `<node package="${pkg}" content-desc="catalog-product:${handle}"/>`;
  return {snapshot, write, card};
}

test('a collection filter must show exclusive real members of both groups without outside products', (t) => {
  const {snapshot, write, card} = evidence(t);
  const first = write('first.xml', [card('samsung-only'), card('shared')]);
  const second = write('second.xml', [card('acefast-only')]);
  const leaked = write('leaked.xml', [card('not-a-member')]);
  const foreign = write('foreign.xml', [card('acefast-only', 'different.package')]);
  assert.equal(run('visible', snapshot, owner, first).status, 3);
  assert.equal(run('visible', snapshot, owner, first, foreign).status, 3);
  assert.equal(run('visible', snapshot, owner, first, second).status, 0);
  assert.match(run('visible', snapshot, owner, first, second, leaked).stderr, /outside the selected collections/);
});

test('both expected library-owned collection checkboxes must actually be checked', (t) => {
  const {snapshot, write} = evidence(t);
  const choice = (title, checked, pkg = owner) =>
    `<node package="${pkg}" text="${title}" checkable="true" checked="${checked}"/>`;
  const good = write('good.xml', [choice('Samsung', true), choice('ACEFAST', true)]);
  const wrong = write('wrong.xml', [choice('Samsung', true), choice('ACEFAST', true, 'other'), choice('ACEFAST', false)]);
  assert.equal(run('checked', snapshot, owner, good).status, 0);
  assert.notEqual(run('checked', snapshot, owner, wrong).status, 0);
});

test('the actual CI smoke requires the collection phase and captures results and the reset', () => {
  const workflow = readFileSync('.github/workflows/android-storefront-ci.yml','utf8');
  const script = readFileSync('android/parity/smoke.sh','utf8');
  assert.match(workflow, /script: bash android\/parity\/smoke\.sh/);
  assert.match(script, /SPACE_CALL_QA_COLLECTIONS:-1/);
  assert.match(script, /shop-collections-selected/);
  assert.match(script, /shop-collections-cleared/);
  assert.match(script, /collection-evidence\.py/);
});
