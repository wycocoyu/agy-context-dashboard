import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PreferencesStore, validateQuotaMount, QUOTA_MOUNTS } from '../../../compat/preferences.mjs';

const require = createRequire(import.meta.url);
const createI18n = require('../../../compat/i18n.cjs');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'pulse-quota-mount-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'preferences.json');
  return { file, store: new PreferencesStore({ file }) };
}

test('quotaMount defaults to the original bar chip, persists both choices, and rejects invalid values', async t => {
  const { file, store } = await fixture(t);
  assert.equal(Object.hasOwn(await store.get(), 'quotaMount'), false);
  assert.deepEqual(QUOTA_MOUNTS, ['bar', 'left']);

  await store.set({ quotaMount: 'left' });
  assert.equal((await new PreferencesStore({ file }).get()).quotaMount, 'left');
  await store.set({ language: 'zh-CN' });
  assert.equal((await new PreferencesStore({ file }).get()).quotaMount, 'left');
  await store.set({ quotaMount: 'bar' });
  assert.equal((await new PreferencesStore({ file }).get()).quotaMount, 'bar');

  for (const bad of ['floating', '', null, true, 1]) {
    assert.throws(() => validateQuotaMount(bad));
    await assert.rejects(store.set({ quotaMount: bad }));
  }

  await writeFile(file, JSON.stringify({ schema: 1, language: 'en', quotaMount: 'floating', revision: 4 }));
  assert.equal(Object.hasOwn(await store.get(), 'quotaMount'), false, 'Corrupt stored quota mounts are ignored');
});

test('runtime bridges allow the quotaMount preference key', async () => {
  for (const rel of ['../../../compat/ipc-host.cjs', '../../../compat/runtime-ui.mjs']) {
    const src = await readFile(new URL(rel, import.meta.url), 'utf8');
    assert.ok(src.includes("'quotaMount'"), `${rel} should whitelist quotaMount`);
  }
});

test('quota mount copy and controller expose a bar default with an explicit left opt-in', async () => {
  for (const locale of ['en', 'zh-CN', 'zh-TW']) {
    const i18n = createI18n(locale);
    for (const key of ['quotaMount', 'quotaMountBar', 'quotaMountLeft', 'quotaMountSaveFailed']) {
      assert.notEqual(i18n.t(key), key, `${locale} missing ${key}`);
      assert.ok(i18n.t(key).length > 0);
    }
    assert.equal(i18n.normalizeQuotaMount(undefined), 'bar');
    assert.equal(i18n.normalizeQuotaMount('left'), 'left');
    assert.equal(i18n.normalizeQuotaMount('invalid'), 'bar');
  }

  let revision = 1;
  const writes = [];
  const changes = [];
  const ctrl = createI18n('en').connectQuotaMount({
    initial: null,
    cache: () => {},
    changed: value => changes.push(value),
    write: async input => {
      writes.push(input);
      return { ...input, revision: ++revision };
    },
  });
  assert.equal(ctrl.value, 'bar');
  ctrl.sync({ quotaMount: 'left', revision: 2 });
  assert.equal(ctrl.value, 'left');
  await ctrl.choose('bar');
  assert.equal(ctrl.value, 'bar');
  assert.deepEqual(writes.at(-1), { quotaMount: 'bar' });
  ctrl.sync({ quotaMount: 'left', revision: 1 });
  assert.equal(ctrl.value, 'bar', 'stale sync cannot undo a newer choice');
  assert.ok(changes.length > 0);
  ctrl.dispose();
});

test('inline widget gates the left host behind quotaMount and exposes a settings choice', async () => {
  const widget = await readFile(join(ROOT, 'compat', 'inline-widget.cjs'), 'utf8');
  assert.ok(widget.includes("quotaMount.value==='left'"), 'left-mounted quota requires the explicit left preference');
  assert.ok(widget.includes('data-quota-mount-choice'), 'settings expose the quota mount choice');
});
