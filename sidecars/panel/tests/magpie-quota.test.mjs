import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PreferencesStore } from '../../../compat/preferences.mjs';
import createI18n from '../../../compat/i18n.cjs';
import { createMagpieQuotaReader } from '../magpie-quota.mjs';

const fixedTime = Date.parse('2026-12-09T00:00:00Z');
const resetsAt = '2026-12-11T00:00:00.000Z';
const composerModel = 'magpie/codex/direct-model';
const codex = {
  provider: 'codex', kind: 'subscription', plan: 'Plus', user: 'private@example.invalid',
  windows: [{ name: '7 days', used: 28, remaining: 72, resetsAt }],
};
const qoder = {
  provider: 'qoder', kind: 'subscription', last: true,
  windows: [{ name: 'Credits', remaining: 72 }, { name: 'SOTA Exclusive Credits', remaining: 0 }],
};

async function fixture(t, { entries = [codex, qoder], gateway = 'http://localhost:4349/v1', status = 200 } = {}) {
  const home = await mkdtemp(join(tmpdir(), 'pulse-magpie-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const save = async (directory, value) => {
    const dir = join(home, directory);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'settings.json'), JSON.stringify(value));
  };
  if (gateway) await save('.antigravity', { gateway: { enabled: true, url: gateway, key: 'test-secret' } });
  const calls = [];
  let time = fixedTime;
  const read = createMagpieQuotaReader({ home, now: () => time, fetchImpl: async (url, options) => {
    calls.push({ url, options });
    return Response.json({ object: 'list', data: entries }, { status });
  } });
  return { home, calls, read, save, advance: ms => { time += ms; } };
}

test('persisted opt-in alone enables one cached, concurrent-safe loopback GET', async t => {
  const { home, read, calls, advance } = await fixture(t);
  const file = join(home, 'preferences.json');
  const prefs = new PreferencesStore({ file });
  const control = createI18n().connectMagpieQuota({ write: input => prefs.set(input) });
  control.sync(await prefs.get());
  assert.equal(control.enabled, false);
  assert.deepEqual(await read({ enabled: control.enabled, composerModel }), { status: 'off' });
  assert.equal(calls.length, 0);
  await assert.rejects(prefs.set({ magpieQuota: 'true' }));
  await control.choose(true);
  await prefs.set({ language: 'en' });
  const enabled = (await new PreferencesStore({ file }).snapshot()).magpieQuota;
  assert.equal(enabled, true);
  const [result, same] = await Promise.all([read({ enabled, composerModel }), read({ enabled, composerModel })]);
  assert.deepEqual(result, { status: 'ready', provider: 'codex', plan: 'Plus', error: false,
    windows: { weekly: { available: true, remaining: 0.72, resetsAt } } });
  assert.deepEqual(same, result);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:4349/v1/magpie/quotas');
  assert.equal(calls[0].options.headers, undefined);
  assert.equal(calls[0].options.redirect, 'error');
  advance(45000);
  await control.choose(false);
  assert.equal((await new PreferencesStore({ file }).get()).magpieQuota, false);
  assert.deepEqual(await read({ enabled: control.enabled, composerModel }), { status: 'off' });
  assert.equal(calls.length, 1);
  await read({ enabled, composerModel });
  assert.equal(calls.length, 2);
});

test('gateway recency cannot claim an unqualified, grouped or different selected model', async t => {
  const { read } = await fixture(t);
  for (const model of ['', 'Gemini', 'group/team:high', 'magpie/group/team:high', 'magpie/unknown/model']) {
    assert.deepEqual(await read({ enabled: true, composerModel: model }), { status: 'ready' });
  }
  const qoderQuota = await read({ enabled: true, composerModel: 'magpie/qoder/model' });
  assert.equal(qoderQuota.provider, 'qoder');
  assert.deepEqual(qoderQuota.windows, {});
});

test('multiple accounts, expired windows and account errors never supply a percentage', async t => {
  const multiple = await fixture(t, { entries: [{ ...codex, last: true }, { ...codex, error: 'private@example.invalid' }] });
  assert.deepEqual(await multiple.read({ enabled: true, composerModel }), { status: 'ready', provider: 'codex' });
  const revoked = await fixture(t, { entries: [{ ...codex, error: 'private@example.invalid' }] });
  assert.deepEqual(await revoked.read({ enabled: true, composerModel }), {
    status: 'ready', provider: 'codex', plan: 'Plus', error: true, windows: {},
  });
  const expired = await fixture(t);
  expired.advance(Date.parse(resetsAt) - fixedTime);
  assert.deepEqual((await expired.read({ enabled: true, composerModel })).windows, {});
});

test('only an eligible local AGY setup reaches the quota endpoint', async t => {
  const { read, save, calls } = await fixture(t, { gateway: null, status: 503 });
  assert.deepEqual(await read({ enabled: true, composerModel }), { status: 'unconfigured' });
  for (const url of ['https://localhost:4349', 'http://remote.invalid:4349', 'http://name:key@localhost:4349']) {
    await save('.antigravity', { gateway: { enabled: true, url } });
    assert.deepEqual(await read({ enabled: true, composerModel }), { status: 'unconfigured' });
  }
  assert.equal(calls.length, 0);
  await save('.antigravity', {});
  await save('.gemini/antigravity-cli', { customModelsConfig: { customModels: { [composerModel]: {} } } });
  assert.deepEqual(await read({ enabled: true, composerModel }), { status: 'unavailable' });
  assert.deepEqual(await read({ enabled: true, composerModel }), { status: 'unavailable' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:3436/v1/magpie/quotas');
});
