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
const chatgptModel = 'GPT-6.2-Sol · ChatGPT (Medium)';
const codex = {
  provider: 'codex', name: 'ChatGPT', kind: 'subscription', plan: 'plus', user: 'private@example.invalid',
  windows: [{ name: '7 days', used: 28, remaining: 72, resetsAt }, { name: '5 hours', used: 10, remaining: 90 }],
};
const qoder = {
  provider: 'qoder', name: 'Qoder', kind: 'subscription', plan: 'personal_ultra', last: true,
  windows: [{ name: 'Total credits', used: 54, remaining: 46, resetsAt: '2027-01-01T16:00:00Z', amount: 11070, limit: 20500, unit: 'credits' },
    { name: 'Credits', used: 55.55, remaining: 44.45, resetsAt: '2027-01-01T16:00:00Z', amount: 11070, limit: 20000, unit: 'credits' },
    { name: 'SOTA Exclusive Credits', used: 100, remaining: 0 }],
};
const qoderQuota = {
  status: 'ready', provider: 'qoder', label: 'Qoder', plan: 'personal_ultra', error: false,
  windows: { credits: { available: true, remaining: 0.46, resetsAt: '2027-01-01T16:00:00.000Z',
    credits: { left: 9430, limit: 20500, unit: 'credits' } } },
};
const ready = { status: 'ready' };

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
  assert.deepEqual(await read({ enabled: control.enabled, composerModel: chatgptModel }), { status: 'off' });
  assert.equal(calls.length, 0);
  await assert.rejects(prefs.set({ magpieQuota: 'true' }));
  await control.choose(true);
  await prefs.set({ language: 'en' });
  const enabled = (await new PreferencesStore({ file }).snapshot()).magpieQuota;
  assert.equal(enabled, true);
  const [result, same] = await Promise.all([read({ enabled, composerModel: chatgptModel }), read({ enabled, composerModel: chatgptModel })]);
  assert.deepEqual(result, { status: 'ready', provider: 'codex', label: 'ChatGPT', plan: 'plus', error: false,
    windows: { weekly: { available: true, remaining: 0.72, resetsAt, credits: null } } });
  assert.deepEqual(same, result);
  assert.ok(!JSON.stringify(result).includes('test-secret') && !JSON.stringify(result).includes('private@'));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:4349/v1/magpie/quotas');
  assert.equal(calls[0].options.headers, undefined);
  assert.equal(calls[0].options.redirect, 'error');
  advance(45000);
  await control.choose(false);
  assert.equal((await new PreferencesStore({ file }).get()).magpieQuota, false);
  assert.deepEqual(await read({ enabled: control.enabled, composerModel: chatgptModel }), { status: 'off' });
  assert.equal(calls.length, 1);
  await read({ enabled, composerModel: chatgptModel });
  assert.equal(calls.length, 2);
});

test('the provider comes from the label the host shows, never from gateway recency', async t => {
  const { read } = await fixture(t);
  for (const model of ['', 'Gemini 4 Hydrogen (High)', 'GPT-OSS 120B (Medium)', 'sonus-then-m4 · routing group (Max)',
    'magpie/codex/direct-model', 'codex/direct-model', 'MiniMax-M4 · QoderMax']) {
    assert.deepEqual(await read({ enabled: true, composerModel: model }), ready, model);
  }
  for (const model of ['Step-5 · Qoder', 'Ultimate · Qoder (High)', 'MiniMax-M4 · Qoder Max']) {
    assert.deepEqual(await read({ enabled: true, composerModel: model }), qoderQuota, model);
  }
  assert.deepEqual((await read({ enabled: true, composerModel: 'gpt-6.2-astra · chatgpt' })).windows,
    { weekly: { available: true, remaining: 0.72, resetsAt, credits: null } });
});

test('several accounts or a name shared by two providers never supply a percentage', async t => {
  const multiple = await fixture(t, { entries: [{ ...codex, last: true }, { ...codex, error: 'private@example.invalid' }] });
  assert.deepEqual(await multiple.read({ enabled: true, composerModel: chatgptModel }), { status: 'ready', provider: 'codex', label: 'ChatGPT' });
  const collision = await fixture(t, { entries: [codex, { ...codex, provider: 'codex-mirror', name: 'ChatGPT' }] });
  assert.deepEqual(await collision.read({ enabled: true, composerModel: chatgptModel }), ready);
  const prefixed = await fixture(t, { entries: [qoder, { ...qoder, provider: 'qoder-max', name: 'Qoder Max' }] });
  assert.deepEqual(await prefixed.read({ enabled: true, composerModel: 'MiniMax-M4 · Qoder Max' }), ready);
});

test('only a verified window name, an unexpired reset and a healthy account supply a percentage', async t => {
  const revoked = await fixture(t, { entries: [{ ...codex, error: 'private@example.invalid' }] });
  assert.deepEqual(await revoked.read({ enabled: true, composerModel: chatgptModel }), {
    status: 'ready', provider: 'codex', label: 'ChatGPT', plan: 'plus', error: true, windows: {},
  });
  const expired = await fixture(t);
  expired.advance(Date.parse(resetsAt) - fixedTime);
  assert.deepEqual((await expired.read({ enabled: true, composerModel: chatgptModel })).windows, {});
  const duplicated = await fixture(t, { entries: [{ ...codex, windows: [{ name: '7 days', remaining: 72, resetsAt }, { name: '7 days', remaining: 10, resetsAt }] }] });
  assert.deepEqual((await duplicated.read({ enabled: true, composerModel: chatgptModel })).windows, {});
  const outOfRange = await fixture(t, { entries: [{ ...codex, windows: [{ name: '7 days', remaining: 7200, resetsAt }] }] });
  assert.equal((await outOfRange.read({ enabled: true, composerModel: chatgptModel })).windows.weekly.remaining, null);
  const creditsOutOfRange = await fixture(t, { entries: [{ ...qoder, windows: [{ name: 'Total credits', remaining: 4580, resetsAt: '2027-01-01T16:00:00Z' }] }] });
  assert.equal((await creditsOutOfRange.read({ enabled: true, composerModel: 'MiniMax-M4 · Qoder Max' })).windows.credits.remaining, null);
});

test('credit amounts stay numeric and never echo an account identifier', async t => {
  for (const credits of [{ amount: 30000, limit: 20500, unit: 'credits' }, { amount: -1, limit: 20500, unit: 'credits' },
    { amount: 100, limit: 0, unit: 'credits' }, { amount: 100, limit: 200, unit: 'private@example.invalid' },
    { amount: '100', limit: 200, unit: 'credits' }, { amount: 100, limit: 200 }]) {
    const { read } = await fixture(t, { entries: [{ ...qoder, windows: [{ name: 'Total credits', remaining: 46, resetsAt: '2027-01-01T16:00:00Z', ...credits }] }] });
    assert.equal((await read({ enabled: true, composerModel: 'MiniMax-M4 · Qoder Max' })).windows.credits.credits, null, JSON.stringify(credits));
  }
  const { read } = await fixture(t);
  const out = await read({ enabled: true, composerModel: 'MiniMax-M4 · Qoder Max' });
  assert.deepEqual(out.windows.credits.credits, { left: 9430, limit: 20500, unit: 'credits' });
  assert.ok(!JSON.stringify(out).includes('private@'));
});

test('plan labels stay generic and never echo an account identifier', async t => {
  for (const plan of ['plus', 'prolite', 'personal_ultra', 'ChatGPT Plus']) {
    const { read } = await fixture(t, { entries: [{ ...codex, plan }] });
    assert.equal((await read({ enabled: true, composerModel: chatgptModel })).plan, plan);
  }
  for (const plan of ['private@example.invalid', 'Plus (beta)', 'pro 1234567890123456789012345', '', 'pro\nplus']) {
    const { read } = await fixture(t, { entries: [{ ...codex, plan }] });
    assert.equal((await read({ enabled: true, composerModel: chatgptModel })).plan, null, JSON.stringify(plan));
  }
});

test('only an eligible local AGY setup reaches the quota endpoint', async t => {
  const { read, save, calls } = await fixture(t, { gateway: null, status: 503 });
  assert.deepEqual(await read({ enabled: true, composerModel: chatgptModel }), { status: 'unconfigured' });
  for (const url of ['https://localhost:4349', 'http://remote.invalid:4349', 'http://name:key@localhost:4349']) {
    await save('.antigravity', { gateway: { enabled: true, url } });
    assert.deepEqual(await read({ enabled: true, composerModel: chatgptModel }), { status: 'unconfigured' });
  }
  assert.equal(calls.length, 0);
  await save('.antigravity', {});
  await save('.gemini/antigravity-cli', { customModelsConfig: { customModels: { 'magpie/codex/direct-model': {} } } });
  assert.deepEqual(await read({ enabled: true, composerModel: chatgptModel }), { status: 'unavailable' });
  assert.deepEqual(await read({ enabled: true, composerModel: chatgptModel }), { status: 'unavailable' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:3436/v1/magpie/quotas');
});
