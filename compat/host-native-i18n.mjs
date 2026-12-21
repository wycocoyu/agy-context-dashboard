// Experimental opt-in gate for Antigravity's built-in Simplified Chinese UI.
// The host reads jetski.developer.customFlagOverrides from app_storage.json at
// window load (hydrated into localStorage by the bundled preload). This module
// only ever touches that user-level storage file: never the signed app bundle,
// never any binary. Every mutation is atomic (temp + fsync + rename), preceded
// by a timestamped verbatim backup, and merges into the live document so no
// other key or unrelated flag override is lost.
import { readFile, writeFile, mkdir, open, rename, rm, readdir, lstat } from 'node:fs/promises';
import { dirname, join, posix, win32 } from 'node:path';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';

export const FLAG_OVERRIDES_KEY = 'jetski.developer.customFlagOverrides';
export const I18N_FLAG = 'enable-i18n';
export const LOCALE_KEY = 'agy.locale';
export const NATIVE_LOCALE = 'zh-CN';

const RENAME_REFUSED_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RENAME_RETRY_DELAYS_MS = [50, 100, 150, 200];
const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function appStoragePath({ platform = process.platform, home = homedir(), env = process.env } = {}) {
  const pathJoin = platform === 'win32' ? win32.join : posix.join;
  const base = platform === 'win32'
    ? (env.APPDATA || pathJoin(home, 'AppData', 'Roaming'))
    : platform === 'darwin'
      ? pathJoin(home, 'Library', 'Application Support')
      : platform === 'linux'
        ? (env.XDG_CONFIG_HOME || pathJoin(home, '.config'))
        : null;
  if (!base) throw new Error('Supported platforms: Windows, Linux, macOS');
  return pathJoin(base, 'Antigravity', 'app_storage.json');
}

// Error codes surfaced to the settings UI and API layer. Every failure leaves
// app_storage.json byte-identical: fail-closed, never a partial write.
function fail(code, detail) {
  const error = new Error(detail || code);
  error.code = code;
  return error;
}

async function readStorage(file) {
  let raw;
  try {
    raw = await readFile(file, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, raw: null, items: {} };
    throw fail('storage-unreadable', 'Host storage could not be read');
  }
  if (!raw.trim()) return { exists: true, raw, items: {} };
  let parsed;
  try {
    parsed = JSON.parse(raw.replace(/^﻿/, ''));
  } catch {
    throw fail('storage-corrupt', 'Host storage is not valid JSON; refusing to overwrite it');
  }
  if (!isRecord(parsed)) throw fail('storage-corrupt', 'Host storage is not a JSON object; refusing to overwrite it');
  return { exists: true, raw, items: parsed };
}

function parseOverrides(items) {
  if (!Object.hasOwn(items, FLAG_OVERRIDES_KEY)) return { overrides: {}, absent: true };
  const raw = items[FLAG_OVERRIDES_KEY];
  if (raw === null || (typeof raw === 'string' && !raw.trim())) return { overrides: {}, absent: false };
  if (typeof raw !== 'string') throw fail('overrides-corrupt', 'Host flag overrides have an unexpected shape; refusing to overwrite them');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw fail('overrides-corrupt', 'Host flag overrides are malformed JSON; refusing to overwrite them');
  }
  if (!isRecord(parsed)) throw fail('overrides-corrupt', 'Host flag overrides are malformed; refusing to overwrite them');
  return { overrides: parsed, absent: false };
}

async function writeAtomic(file, text) {
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    const handle = await open(temporary, 'wx', 0o600);
    try {
      await handle.writeFile(text, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    let attempts = 0;
    for (;;) {
      try {
        await rename(temporary, file);
        return;
      } catch (error) {
        if (!RENAME_REFUSED_CODES.has(error?.code) || attempts >= RENAME_RETRY_DELAYS_MS.length) throw error;
        await sleep(RENAME_RETRY_DELAYS_MS[attempts++]);
      }
    }
  } finally {
    await rm(temporary, { force: true });
  }
}

const serialize = items => `${JSON.stringify(items, null, 2)}\n`;

export class NativeI18nStore {
  constructor({ storageFile, stateFile, backupDir } = {}) {
    if (!storageFile) throw new Error('Host storage path is required');
    this.storageFile = storageFile;
    this.stateFile = stateFile || join(dirname(storageFile), 'native-i18n-state.json');
    this.backupDir = backupDir || join(dirname(storageFile), 'native-i18n-backups');
    this.queue = Promise.resolve();
  }

  run(operation) {
    const pending = this.queue.then(operation, operation);
    this.queue = pending.catch(() => {});
    return pending;
  }

  // boundary: a missing or malformed plugin provenance file means there is no
  // recorded original to restore, which disable() treats as no-op by design.
  async readState() {
    let parsed;
    try {
      parsed = JSON.parse((await readFile(this.stateFile, 'utf8')).replace(/^﻿/, ''));
    } catch { return null; } // boundary: missing or malformed provenance file means no original recorded; disable() no-ops
    return isRecord(parsed) && parsed.schema === 1 ? parsed : null;
  }

  async writeState(state) {
    if (state === null) {
      await rm(this.stateFile, { force: true });
      return;
    }
    await writeAtomic(this.stateFile, `${JSON.stringify({ schema: 1, ...state })}\n`);
  }

  async readCurrent() {
    const { items } = await readStorage(this.storageFile);
    const { overrides } = parseOverrides(items);
    return {
      flag: Object.hasOwn(overrides, I18N_FLAG) ? overrides[I18N_FLAG] : undefined,
      locale: typeof items[LOCALE_KEY] === 'string' ? items[LOCALE_KEY] : undefined,
    };
  }

  async status() {
    return this.run(async () => {
      try {
        const [state, current, backupCount] = await Promise.all([this.readState(), this.readCurrent(), this.backupCount()]);
        return { ok: true, enabled: current.flag === true, locale: current.locale ?? null, managed: Boolean(state), backupCount };
      } catch (error) {
        return { ok: false, error: error?.code || 'storage-error' };
      }
    });
  }

  // boundary: an unreadable backup directory means no restore can be offered,
  // never that backups exist.
  async backupEntries() {
    let names;
    try {
      names = await readdir(this.backupDir);
    } catch { return []; } // boundary: unreadable backup directory means no restore is offered, never that backups exist
    return names.filter(name => /^app_storage\.json\.\d{8}T\d{6}Z(?:-\d+)?\.bak$/.test(name)).sort();
  }

  async backupCount() {
    return (await this.backupEntries()).length;
  }

  async latestBackup() {
    const names = await this.backupEntries();
    return names.length ? join(this.backupDir, names[names.length - 1]) : null;
  }

  async backup(rawText) {
    await mkdir(this.backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    for (let suffix = 0; ; suffix++) {
      const file = join(this.backupDir, `app_storage.json.${stamp}${suffix ? `-${suffix}` : ''}.bak`);
      try {
        await writeFile(file, rawText, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
        return file;
      } catch (error) {
        if (error?.code !== 'EEXIST' || suffix > 20) throw error;
      }
    }
  }

  // Enables the host enable-i18n override and pins the persisted UI locale.
  // Records the pre-enable originals on first activation only, so a later
  // disable() restores exactly what the user had before the plugin acted.
  async enable() {
    return this.run(async () => {
      const { raw, items } = await readStorage(this.storageFile);
      const { overrides } = parseOverrides(items);
      const prior = await this.readState();
      const record = prior || {
        flagPresent: Object.hasOwn(overrides, I18N_FLAG),
        flagOriginal: Object.hasOwn(overrides, I18N_FLAG) ? overrides[I18N_FLAG] : undefined,
        localePresent: Object.hasOwn(items, LOCALE_KEY),
        localeOriginal: Object.hasOwn(items, LOCALE_KEY) ? items[LOCALE_KEY] : undefined,
      };
      const nextOverrides = { ...overrides, [I18N_FLAG]: true };
      const next = { ...items, [FLAG_OVERRIDES_KEY]: JSON.stringify(nextOverrides), [LOCALE_KEY]: NATIVE_LOCALE };
      if (raw !== null) await this.backup(raw);
      await writeAtomic(this.storageFile, serialize(next));
      await this.writeState({ ...record, enabledAt: record.enabledAt || new Date().toISOString() });
      return { ok: true, changed: true };
    });
  }

  // Restores exactly the keys this plugin wrote: enable-i18n returns to its
  // pre-enable value (or is removed when it was absent), the pinned locale is
  // restored only while it still holds the value the plugin wrote, and every
  // unrelated key and flag override passes through untouched.
  async disable() {
    return this.run(async () => {
      const record = await this.readState();
      if (!record) return { ok: true, changed: false };
      const { items } = await readStorage(this.storageFile);
      const { overrides, absent } = parseOverrides(items);
      const nextOverrides = { ...overrides };
      const flagOwned = Object.hasOwn(nextOverrides, I18N_FLAG) && nextOverrides[I18N_FLAG] === true;
      if (flagOwned) {
        if (record.flagPresent) nextOverrides[I18N_FLAG] = record.flagOriginal;
        else delete nextOverrides[I18N_FLAG];
      }
      const next = { ...items };
      if (flagOwned) {
        if (!record.flagPresent && !Object.keys(nextOverrides).length) delete next[FLAG_OVERRIDES_KEY];
        else next[FLAG_OVERRIDES_KEY] = JSON.stringify(nextOverrides);
      }
      else if (absent) delete next[FLAG_OVERRIDES_KEY];
      if (items[LOCALE_KEY] === NATIVE_LOCALE) {
        if (record.localePresent) next[LOCALE_KEY] = record.localeOriginal;
        else delete next[LOCALE_KEY];
      }
      await writeAtomic(this.storageFile, serialize(next));
      await this.writeState(null);
      return { ok: true, changed: true };
    });
  }

  // Emergency verbatim restore of the newest timestamped backup. This is the
  // one-click escape hatch: it rewinds app_storage.json wholesale to the backup
  // snapshot, so host keys written after that backup are lost. Prefer disable()
  // for surgical rollback. Callers must also reset the preference afterwards.
  async restoreBackup() {
    return this.run(async () => {
      const file = await this.latestBackup();
      if (!file) throw fail('no-backup', 'No backup snapshot exists yet');
      const info = await lstat(file);
      if (info.isSymbolicLink() || !info.isFile()) throw fail('no-backup', 'Backup snapshot is not a regular file');
      const raw = await readFile(file, 'utf8');
      try {
        if (!isRecord(JSON.parse(raw.replace(/^﻿/, '')))) throw new Error('Backup is not an object');
      } catch {
        throw fail('backup-corrupt', 'Backup snapshot is not valid JSON; refusing to restore it');
      }
      await writeAtomic(this.storageFile, raw.endsWith('\n') ? raw : `${raw}\n`);
      await this.writeState(null);
      return { ok: true, restored: file };
    });
  }
}
