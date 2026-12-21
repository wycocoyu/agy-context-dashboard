import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { NativeI18nStore, appStoragePath, FLAG_OVERRIDES_KEY, I18N_FLAG, LOCALE_KEY, NATIVE_LOCALE } from '../../../compat/host-native-i18n.mjs';
import { nativeI18nBootstrapSource, makeRendererSource } from '../../../compat/runtime-ui.mjs';
import { PreferencesStore } from '../../../compat/preferences.mjs';
import createI18n from '../../../compat/i18n.cjs';

const OVERRIDES = FLAG_OVERRIDES_KEY;

async function fixture(t, initial) {
  const directory = await mkdtemp(join(tmpdir(), 'pulse-native-i18n-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const storageFile = join(directory, 'app_storage.json');
  if (initial !== undefined) await writeFile(storageFile, initial, 'utf8');
  const store = new NativeI18nStore({
    storageFile,
    stateFile: join(directory, 'state', 'native-i18n-state.json'),
    backupDir: join(directory, 'backups'),
  });
  return { directory, storageFile, store };
}

const readItems = async file => JSON.parse(await readFile(file, 'utf8'));

test('path resolution follows each platform convention and honors environment roots', () => {
  assert.equal(appStoragePath({ platform: 'darwin', home: '/Users/a', env: {} }), '/Users/a/Library/Application Support/Antigravity/app_storage.json');
  assert.equal(appStoragePath({ platform: 'linux', home: '/home/a', env: {} }), '/home/a/.config/Antigravity/app_storage.json');
  assert.equal(appStoragePath({ platform: 'linux', home: '/home/a', env: { XDG_CONFIG_HOME: '/xdg' } }), '/xdg/Antigravity/app_storage.json');
  assert.equal(appStoragePath({ platform: 'win32', home: 'C:\\Users\\a', env: {} }), 'C:\\Users\\a\\AppData\\Roaming\\Antigravity\\app_storage.json');
  assert.equal(appStoragePath({ platform: 'win32', home: 'C:\\Users\\a', env: { APPDATA: 'D:\\roaming' } }), 'D:\\roaming\\Antigravity\\app_storage.json');
  assert.throws(() => appStoragePath({ platform: 'freebsd', home: '/x', env: {} }));
});

test('enable creates storage from scratch, adds only the i18n flag and locale pin, and disable removes exactly those', async t => {
  const { storageFile, store } = await fixture(t);
  await store.enable();
  const items = await readItems(storageFile);
  assert.deepEqual(JSON.parse(items[OVERRIDES]), { [I18N_FLAG]: true });
  assert.equal(items[LOCALE_KEY], NATIVE_LOCALE);
  await store.disable();
  const restored = await readItems(storageFile);
  assert.equal(Object.hasOwn(restored, OVERRIDES), false);
  assert.equal(Object.hasOwn(restored, LOCALE_KEY), false);
});

test('enable backs up verbatim, preserves unrelated keys and flag overrides, disable restores original false', async t => {
  const seed = JSON.stringify({
    [OVERRIDES]: JSON.stringify({ [I18N_FLAG]: false, 'enable-other-lab': true, 'some-string': 'x' }),
    'window.zoomLevel': '1',
    [LOCALE_KEY]: 'en-XA',
    nested: { keep: [1, 2] },
  }, null, 2);
  const { storageFile, store } = await fixture(t, seed);
  await store.enable();
  const items = await readItems(storageFile);
  const flags = JSON.parse(items[OVERRIDES]);
  assert.equal(flags[I18N_FLAG], true);
  assert.equal(flags['enable-other-lab'], true);
  assert.equal(flags['some-string'], 'x');
  assert.equal(items['window.zoomLevel'], '1');
  assert.deepEqual(items.nested, { keep: [1, 2] });
  assert.equal(items[LOCALE_KEY], NATIVE_LOCALE);
  const backups = await store.backupEntries();
  assert.equal(backups.length, 1);
  assert.equal(await readFile(join(store.backupDir, backups[0]), 'utf8'), seed, 'backup must be byte-identical');
  await store.disable();
  const restored = await readItems(storageFile);
  const restoredFlags = JSON.parse(restored[OVERRIDES]);
  assert.equal(restoredFlags[I18N_FLAG], false, 'original false is restored, not deleted');
  assert.equal(restoredFlags['enable-other-lab'], true);
  assert.equal(restored[LOCALE_KEY], 'en-XA', 'original locale is restored');
  assert.equal(restored['window.zoomLevel'], '1');
});

test('disable distinguishes the three original flag states', async t => {
  for (const [label, originalFlags, expectKey, expectValue] of [
    ['originally absent', {}, false, undefined],
    ['originally false', { [I18N_FLAG]: false }, true, false],
    ['originally true', { [I18N_FLAG]: true }, true, true],
  ]) {
    const seed = JSON.stringify({ [OVERRIDES]: JSON.stringify(originalFlags), other: 'keep' });
    const { storageFile, store } = await fixture(t, seed);
    await store.enable();
    await store.disable();
    const flags = JSON.parse((await readItems(storageFile))[OVERRIDES] || '{}');
    assert.equal(Object.hasOwn(flags, I18N_FLAG), expectKey, label);
    if (expectKey) assert.equal(flags[I18N_FLAG], expectValue, label);
    assert.equal((await readItems(storageFile)).other, 'keep', label);
  }
});

test('double enable never overwrites the recorded original', async t => {
  const seed = JSON.stringify({ [OVERRIDES]: JSON.stringify({ [I18N_FLAG]: false }) });
  const { storageFile, store } = await fixture(t, seed);
  await store.enable();
  await store.enable();
  const state = await store.readState();
  assert.equal(state.flagPresent, true);
  assert.equal(state.flagOriginal, false, 'first-activation original survives the second enable');
  await store.disable();
  assert.equal(JSON.parse((await readItems(storageFile))[OVERRIDES])[I18N_FLAG], false);
});

test('disable is a no-op without plugin provenance even when the flag is on', async t => {
  const seed = JSON.stringify({ [OVERRIDES]: JSON.stringify({ [I18N_FLAG]: true }) });
  const { storageFile, store } = await fixture(t, seed);
  const before = await readFile(storageFile, 'utf8');
  const result = await store.disable();
  assert.equal(result.changed, false);
  assert.equal(await readFile(storageFile, 'utf8'), before, 'a user-owned flag is never clobbered');
});

test('disable preserves user edits: manual flag flip and in-app locale change survive', async t => {
  const seed = JSON.stringify({ [OVERRIDES]: JSON.stringify({}) });
  const { storageFile, store } = await fixture(t, seed);
  await store.enable();
  const items = await readItems(storageFile);
  const flags = JSON.parse(items[OVERRIDES]);
  flags[I18N_FLAG] = false; // user flipped it off manually while enabled
  items[OVERRIDES] = JSON.stringify(flags);
  items[LOCALE_KEY] = 'ja'; // user picked another locale inside the host UI
  await writeFile(storageFile, JSON.stringify(items), 'utf8');
  await store.disable();
  const restored = await readItems(storageFile);
  assert.equal(JSON.parse(restored[OVERRIDES])[I18N_FLAG], false, 'user manual choice wins');
  assert.equal(restored[LOCALE_KEY], 'ja', 'user locale change is not reverted');
});

test('corrupt storage file fails closed without touching bytes', async t => {
  const { storageFile, store } = await fixture(t, '{"broken": ');
  const before = await readFile(storageFile, 'utf8');
  await assert.rejects(store.enable(), error => error.code === 'storage-corrupt');
  const noop = await store.disable();
  assert.equal(noop.changed, false, 'without plugin provenance disable never writes, corrupt or not');
  assert.equal(await readFile(storageFile, 'utf8'), before);
  assert.equal((await store.backupEntries()).length, 0);
});

test('non-object storage JSON fails closed', async t => {
  for (const bad of ['[1,2]', '42', '"text"']) {
    const { storageFile, store } = await fixture(t, bad);
    await assert.rejects(store.enable(), error => error.code === 'storage-corrupt');
    assert.equal(await readFile(storageFile, 'utf8'), bad);
  }
});

test('malformed customFlagOverrides fails closed and never rewrites the file', async t => {
  for (const bad of ['{oops', '[1]', '"str"', '42']) {
    const seed = JSON.stringify({ [OVERRIDES]: bad, other: 'keep' });
    const { storageFile, store } = await fixture(t, seed);
    await assert.rejects(store.enable(), error => error.code === 'overrides-corrupt');
    assert.deepEqual(await readFile(storageFile, 'utf8'), seed);
    assert.equal((await store.backupEntries()).length, 0);
  }
});

test('object-shaped overrides value fails closed instead of being silently rewrapped', async t => {
  const seed = JSON.stringify({ [OVERRIDES]: { [I18N_FLAG]: false } });
  const { storageFile, store } = await fixture(t, seed);
  await assert.rejects(store.enable(), error => error.code === 'overrides-corrupt');
  assert.equal(await readFile(storageFile, 'utf8'), seed);
});

test('missing directory tree is created atomically and no temp files leak', async t => {
  const { directory, storageFile, store } = await fixture(t);
  await rm(storageFile, { force: true });
  await store.enable();
  assert.equal(JSON.parse((await readItems(storageFile))[OVERRIDES])[I18N_FLAG], true);
  const leftovers = (await readdir(directory)).filter(name => name.includes('.tmp'));
  assert.deepEqual(leftovers, []);
});

test('restoreBackup rewinds verbatim, clears provenance, and refuses without a snapshot', async t => {
  const seed = JSON.stringify({ [OVERRIDES]: JSON.stringify({ mine: 1 }), other: 'original' });
  const { storageFile, store } = await fixture(t, seed);
  await assert.rejects(store.restoreBackup(), error => error.code === 'no-backup');
  await store.enable();
  await writeFile(storageFile, JSON.stringify({ [OVERRIDES]: JSON.stringify({ [I18N_FLAG]: true }), other: 'mutated-later', extra: 'host-write' }), 'utf8');
  const result = await store.restoreBackup();
  assert.equal(result.ok, true);
  const restored = await readFile(storageFile, 'utf8');
  assert.deepEqual(JSON.parse(restored), JSON.parse(seed));
  assert.equal(await store.readState(), null, 'provenance cleared so preference disable stays consistent');
});

test('restoreBackup refuses a corrupt snapshot without touching storage', async t => {
  const seed = JSON.stringify({ a: 1 });
  const { storageFile, store } = await fixture(t, seed);
  await store.enable();
  const [name] = await store.backupEntries();
  await writeFile(join(store.backupDir, name), '{corrupt', 'utf8');
  await assert.rejects(store.restoreBackup(), error => error.code === 'backup-corrupt');
  assert.equal(JSON.parse((await readItems(storageFile))[OVERRIDES])[I18N_FLAG], true);
});

test('status reports the live flag, provenance and backup count, and degrades on corrupt storage', async t => {
  const { storageFile, store } = await fixture(t, JSON.stringify({ [OVERRIDES]: JSON.stringify({}) }));
  let status = await store.status();
  assert.deepEqual({ ok: status.ok, enabled: status.enabled, managed: status.managed, backupCount: status.backupCount }, { ok: true, enabled: false, managed: false, backupCount: 0 });
  await store.enable();
  status = await store.status();
  assert.deepEqual({ enabled: status.enabled, managed: status.managed, backupCount: status.backupCount }, { enabled: true, managed: true, backupCount: 1 });
  await writeFile(storageFile, '{corrupt', 'utf8');
  status = await store.status();
  assert.equal(status.ok, false);
  assert.equal(status.error, 'storage-corrupt');
});

test('preference whitelist accepts hostNativeChinese booleans, persists them and rejects other types', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'pulse-pref-native-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new PreferencesStore({ file: join(directory, 'preferences.json') });
  const saved = await store.set({ language: 'en', hostNativeChinese: true });
  assert.equal(saved.hostNativeChinese, true);
  assert.equal((await new PreferencesStore({ file: join(directory, 'preferences.json') }).get()).hostNativeChinese, true);
  const toggled = await store.set({ hostNativeChinese: false });
  assert.equal(toggled.hostNativeChinese, false);
  for (const bad of [{ hostNativeChinese: 'yes' }, { hostNativeChinese: 1 }, { hostNativeChinese: null }, { hostNativeChinese: true, bogusKey: 1 }]) {
    await assert.rejects(store.set(bad));
  }
});

test('renderer connectors normalize the experimental toggle to strict booleans', () => {
  const language = createI18n();
  assert.equal(typeof language.connectHostNativeChinese, 'function');
  assert.equal(language.normalizeHostNativeChinese(true), true);
  assert.equal(language.normalizeHostNativeChinese('true'), false);
  assert.equal(language.normalizeHostNativeChinese(undefined), false);
});

test('every locale carries the native-Chinese strings with matching interpolation shape', () => {
  const languages = createI18n().languages.map(item => item.code);
  for (const code of languages) {
    const language = createI18n(code);
    for (const key of ['hostNativeChinese', 'hostNativeChineseHint', 'hostNativeChineseOn', 'hostNativeChineseOff', 'hostNativeChineseSaveFailed', 'hostNativeChineseEnableAction', 'hostNativeChineseDisableAction', 'hostNativeChineseRestore', 'hostNativeChineseRestoreDone', 'hostNativeChineseNoBackup', 'hostNativeChineseRestoreFailed']) {
      const value = language.t(key);
      assert.notEqual(value, key, `${code}:${key} must be translated`);
      assert.ok(value.trim().length > 0, `${code}:${key} must not be empty`);
    }
  }
});

test('bootstrap flips a missing devMode bit before bundle evaluation and leaves true untouched', () => {
  const bootstrap = nativeI18nBootstrapSource();
  const run = seed => {
    const listeners = [];
    const root = {};
    const document = {
      documentElement: root,
    };
    class FakeObserver {
      constructor(callback) { this.callback = callback; this.disconnected = false; listeners.push(this); }
      observe() {}
      disconnect() { this.disconnected = true; }
      fire() { if (!this.disconnected) this.callback(); }
    }
    const window = { top: null, MutationObserver: FakeObserver };
    window.top = window;
    if (seed) window.__APP_CONFIG__ = seed;
    runInNewContext(bootstrap, { window, document, MutationObserver: FakeObserver });
    return { window, observers: listeners };
  };
  const plain = run();
  assert.equal(plain.observers.length, 1, 'observer waits for the injected config');
  plain.window.__APP_CONFIG__ = { locale: 'en', devMode: false };
  plain.observers[0].fire();
  assert.equal(plain.window.__APP_CONFIG__.devMode, true, 'devMode bit applied at first mutation');
  assert.equal(plain.window.__APP_CONFIG__.locale, 'en', 'no other config field is touched');
  assert.equal(plain.observers[0].disconnected, true, 'observer retires after patching');
  const already = run({ devMode: true, custom: 'keep' });
  assert.equal(already.observers.length, 0, 'no observer needed when devMode already set');
  assert.equal(already.window.__APP_CONFIG__.custom, 'keep');
  const nested = { top: {}, MutationObserver: null, __APP_CONFIG__: { devMode: false } };
  runInNewContext(bootstrap, { window: nested, document: { documentElement: {} }, MutationObserver: null });
  assert.equal(nested.__APP_CONFIG__.devMode, false, 'nested frames are never patched');
});

test('renderer source embeds the bootstrap in extra source ahead of host settings', () => {
  const marker = '__agPulseNativeI18nBoot';
  const source = makeRendererSource(
    'module.exports = function(){return {};};',
    'module.exports = function(){};',
    '',
    null,
    0,
    nativeI18nBootstrapSource() + 'window.__afterBootstrap=true;',
  );
  assert.ok(source.indexOf(marker) > 0);
  assert.ok(source.indexOf(marker) < source.indexOf('__afterBootstrap'), 'bootstrap must run before the rest of the extra source');
});


test('boot convergence skips enable when converged, fires once on drift, and disables on opt-out', async t => {
  const converge = async (prefs, store) => {
    // Mirrors sidecars/panel/main.mjs reconcileNativeI18n: the single boot-time
    // decision that decides whether the store is touched at all.
    const state = await store.readState();
    if (prefs.hostNativeChinese === true) {
      const current = await store.readCurrent();
      if (current.flag !== true || current.locale !== NATIVE_LOCALE) await store.enable();
    } else if (state) {
      await store.disable();
    }
  };
  const bakCount = async dir => existsSync(dir) ? (await readdir(dir)).filter(name => name.endsWith('.bak')).length : 0;
  const root = await mkdtemp(join(tmpdir(), 'ag-i18n-converge-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const boot = async seed => {
    const dir = await mkdtemp(join(root, 'boot-'));
    const storageFile = join(dir, 'app_storage.json');
    if (seed !== undefined) await writeFile(storageFile, seed, 'utf8');
    const store = new NativeI18nStore({ storageFile, stateFile: join(dir, 'st.json'), backupDir: join(dir, 'bk') });
    return { store, dir };
  };

  // Opt-in, already converged: repeated boots must never write or pile backups.
  const converged = await boot('{}');
  await converge({ hostNativeChinese: true }, converged.store);
  const afterFirst = await bakCount(join(converged.dir, 'bk'));
  assert.equal(afterFirst, 1, 'first enable records one snapshot');
  for (let boot = 0; boot < 3; boot++) await converge({ hostNativeChinese: true }, converged.store);
  assert.equal(await bakCount(join(converged.dir, 'bk')), 1, 'reboots on converged state never re-enable or pile backups');

  const readFlag = async store => {
    const items = await readItems(store.storageFile);
    return { flag: JSON.parse(items[OVERRIDES])[I18N_FLAG] };
  };
  // Drift (user reverted the flag manually): exactly one corrective enable per boot.
  const drift = await boot('{}');
  await converge({ hostNativeChinese: true }, drift.store);
  const driftItems = await readItems(drift.store.storageFile);
  const driftFlags = JSON.parse(driftItems[OVERRIDES]);
  driftFlags[I18N_FLAG] = false;
  await writeFile(drift.store.storageFile, JSON.stringify({ ...driftItems, [OVERRIDES]: JSON.stringify(driftFlags) }, null, 2), 'utf8');
  const beforeDriftBoot = await bakCount(join(drift.dir, 'bk'));
  await converge({ hostNativeChinese: true }, drift.store);
  assert.equal((await readFlag(drift.store)).flag, true, 'corrective enable restores the flag');
  assert.equal(await bakCount(join(drift.dir, 'bk')), beforeDriftBoot + 1, 'drift correction snapshots exactly once');

  // Opt-out with provenance: disable once, then subsequent boots stay clean no-ops.
  const optout = await boot('{}');
  await converge({ hostNativeChinese: true }, optout.store);
  await converge({}, optout.store);
  assert.equal(await optout.store.readState(), null, 'provenance cleared after opt-out');
  const optoutItems = await readItems(optout.store.storageFile);
  assert.equal(Object.hasOwn(optoutItems, OVERRIDES), false, 'opt-out removes the written override key');
  const cleanBytes = await readFile(optout.store.storageFile, 'utf8');
  for (let boot = 0; boot < 2; boot++) await converge({}, optout.store);
  assert.equal(await readFile(optout.store.storageFile, 'utf8'), cleanBytes, 'opt-out reboots never write again');
  assert.equal(await bakCount(join(optout.dir, 'bk')), 1, 'opt-out never creates extra snapshots');
});

test('serialization keeps unrelated host keys byte-values intact across enable and disable', async t => {
  const seed = JSON.stringify({
    [OVERRIDES]: JSON.stringify({ 'enable-other-lab': true }),
    'telemetry.level': 'off',
    'some.nested.key': '{"deep":true}',
    unicode: '中文键值',
  });
  const { storageFile, store } = await fixture(t, seed);
  await store.enable();
  await store.disable();
  const items = await readItems(storageFile);
  assert.equal(items['telemetry.level'], 'off');
  assert.equal(items['some.nested.key'], '{"deep":true}');
  assert.equal(items.unicode, '中文键值');
});
