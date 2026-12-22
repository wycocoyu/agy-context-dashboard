import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileMenuPatch, wrapMenuPatchAutoState } from '../../../compat/menu-patch-client.mjs';

// Deterministic unit coverage for the boot-time menu-patch self-healing
// decision. The python CLI is never spawned: the client is a stub recording
// calls, and preferences are plain objects behind the snapshot contract.

function stubClient({ statuses = [], applyPayload = null, applyFailed = false } = {}) {
  const calls = [];
  const queue = [...statuses];
  return {
    calls,
    manualCommand: action => `python3 "menu_patch.py" --${action}`,
    async status() {
      calls.push('status');
      const payload = queue.length > 1 ? queue.shift() : queue[0];
      return { payload: payload ? JSON.parse(JSON.stringify(payload)) : null, failed: false, stderr: '' };
    },
    async apply() {
      calls.push('apply');
      return { payload: applyPayload ? JSON.parse(JSON.stringify(applyPayload)) : null, failed: applyFailed, stderr: '' };
    },
    async restore() {
      calls.push('restore');
      return { payload: { ok: true, action: 'restore' }, failed: false, stderr: '' };
    },
  };
}

const prefsOf = value => ({ snapshot: async () => value });

const unpatched = { available: true, state: 'unpatched', current: false, supported: true, backups: [] };
const unpatchedWithBackups = { ...unpatched, backups: ['20261220-101010-menu'] };
const stalePatched = { available: true, state: 'patched', current: false, supported: true, backups: ['b1'] };
const currentPatched = { available: true, state: 'patched', current: true, supported: true, backups: ['b1'] };
const foreign = { available: true, state: 'foreign', current: false, supported: true, backups: [] };

test('host upgrade wiped the patch: desired user gets an automatic reinstall once', async () => {
  const client = stubClient({
    statuses: [unpatchedWithBackups],
    applyPayload: { ok: true, action: 'apply', state: 'applied', backup: 'b2' },
  });
  const autoState = {};
  const outcome = await reconcileMenuPatch({
    menuPatch: client,
    preferences: prefsOf({ hostUiLocalization: true, hostMenuPatchDesired: true }),
    autoState,
  });
  assert.equal(outcome.payload.state, 'applied');
  assert.deepEqual(client.calls, ['status', 'apply'], 'desired users skip the backup probe and patch once');
  assert.equal(autoState.autoRepatched, true);
  assert.equal(autoState.needsRelaunch, true);
  assert.equal(autoState.autoRepatchError, undefined);

  // A second boot over a converged host is a no-op: the patch is current.
  const converged = stubClient({ statuses: [currentPatched] });
  const secondState = {};
  await reconcileMenuPatch({
    menuPatch: converged,
    preferences: prefsOf({ hostUiLocalization: true, hostMenuPatchDesired: true }),
    autoState: secondState,
  });
  assert.deepEqual(converged.calls, ['status'], 'converged hosts never trigger apply');
  assert.deepEqual(secondState, {});
});

test('legacy upgrade user: undefined intent plus historical backups heals automatically', async () => {
  const client = stubClient({
    statuses: [unpatchedWithBackups],
    applyPayload: { ok: true, action: 'apply', state: 'applied', backup: 'b2' },
  });
  const autoState = {};
  await reconcileMenuPatch({
    menuPatch: client,
    preferences: prefsOf({ hostUiLocalization: true }),
    autoState,
  });
  assert.deepEqual(client.calls, ['status', 'apply'], 'legacy users reuse the backup probe status before applying');
  assert.equal(autoState.autoRepatched, true);
});

test('legacy user without backups is left untouched', async () => {
  const client = stubClient({ statuses: [unpatched] });
  const autoState = {};
  await reconcileMenuPatch({
    menuPatch: client,
    preferences: prefsOf({ hostUiLocalization: true }),
    autoState,
  });
  assert.deepEqual(client.calls, ['status'], 'no backups means no evidence the user ever wanted the patch');
  assert.deepEqual(autoState, {});
});

test('explicit restore (desired false) never auto-reinstalls', async () => {
  const client = stubClient({ statuses: [unpatchedWithBackups] });
  const autoState = {};
  const outcome = await reconcileMenuPatch({
    menuPatch: client,
    preferences: prefsOf({ hostUiLocalization: true, hostMenuPatchDesired: false }),
    autoState,
  });
  assert.equal(outcome, null);
  assert.deepEqual(client.calls, [], 'an explicit restore is respected without even probing the host');
  assert.deepEqual(autoState, {});
});

test('localization off never touches the host archive', async () => {
  const client = stubClient({ statuses: [unpatchedWithBackups] });
  await reconcileMenuPatch({
    menuPatch: client,
    preferences: prefsOf({ hostUiLocalization: false, hostMenuPatchDesired: true }),
    autoState: {},
  });
  assert.deepEqual(client.calls, []);
});

test('foreign patch is never overwritten', async () => {
  const client = stubClient({ statuses: [foreign] });
  const autoState = {};
  const outcome = await reconcileMenuPatch({
    menuPatch: client,
    preferences: prefsOf({ hostUiLocalization: true, hostMenuPatchDesired: true }),
    autoState,
  });
  assert.equal(outcome, null);
  assert.deepEqual(client.calls, ['status'], 'foreign state stops before apply');
  assert.deepEqual(autoState, {});
});

test('unsupported host build is never touched', async () => {
  const client = stubClient({ statuses: [{ ...unpatched, supported: false }] });
  await reconcileMenuPatch({
    menuPatch: client,
    preferences: prefsOf({ hostUiLocalization: true, hostMenuPatchDesired: true }),
    autoState: {},
  });
  assert.deepEqual(client.calls, ['status']);
});

test('eperm failure surfaces error and manual command without throwing', async () => {
  const client = stubClient({
    statuses: [unpatchedWithBackups],
    applyPayload: { ok: false, error: 'eperm', message: 'blocked' },
  });
  const autoState = {};
  const outcome = await reconcileMenuPatch({
    menuPatch: client,
    preferences: prefsOf({ hostUiLocalization: true, hostMenuPatchDesired: true }),
    autoState,
  });
  assert.equal(outcome.payload.ok, false, 'the failure is returned, not swallowed');
  assert.equal(autoState.autoRepatched, undefined);
  assert.equal(autoState.autoRepatchError, 'eperm');
  assert.match(autoState.manualCommand, /--apply$/);
});

test('stale patch on a desired install refreshes the dictionary injection', async () => {
  const client = stubClient({
    statuses: [stalePatched],
    applyPayload: { ok: true, action: 'apply', state: 'applied', backup: 'b3' },
  });
  const autoState = {};
  await reconcileMenuPatch({
    menuPatch: client,
    preferences: prefsOf({ hostUiLocalization: true, hostMenuPatchDesired: true }),
    autoState,
  });
  assert.deepEqual(client.calls, ['status', 'apply']);
  assert.equal(autoState.autoRepatched, true);
});

test('apply returning current is convergence, not a fresh repatch banner', async () => {
  const client = stubClient({
    statuses: [unpatchedWithBackups],
    applyPayload: { ok: true, action: 'apply', state: 'current', backup: null },
  });
  const autoState = {};
  await reconcileMenuPatch({
    menuPatch: client,
    preferences: prefsOf({ hostUiLocalization: true, hostMenuPatchDesired: true }),
    autoState,
  });
  assert.equal(autoState.autoRepatched, undefined);
  assert.equal(autoState.autoRepatchError, undefined);
});

test('unreadable CLI output never blocks boot and never throws', async () => {
  const client = stubClient({ statuses: [null] });
  const outcome = await reconcileMenuPatch({
    menuPatch: client,
    preferences: prefsOf({ hostUiLocalization: true, hostMenuPatchDesired: true }),
    autoState: {},
  });
  assert.equal(outcome, null);
});

test('wrapMenuPatchAutoState merges boot outcome into status and clears it on manual actions', async () => {
  const client = stubClient({ statuses: [currentPatched] });
  const autoState = { autoRepatched: true, needsRelaunch: true };
  const wrapped = wrapMenuPatchAutoState(client, autoState);

  const status = await wrapped.status();
  assert.equal(status.payload.autoRepatched, true);
  assert.equal(status.payload.needsRelaunch, true);
  assert.equal(status.payload.state, 'patched', 'original payload fields survive the merge');

  await wrapped.apply();
  assert.deepEqual(autoState, {}, 'a manual apply retires the stale boot banner');
  const after = await wrapped.status();
  assert.equal(after.payload.autoRepatched, false);
  assert.equal(Object.hasOwn(after.payload, 'needsRelaunch'), false);
});

test('wrapMenuPatchAutoState exposes auto-repatch failure details in status', async () => {
  const client = stubClient({ statuses: [unpatched] });
  const autoState = { autoRepatchError: 'eperm', manualCommand: 'python3 "menu_patch.py" --apply' };
  const wrapped = wrapMenuPatchAutoState(client, autoState);
  const status = await wrapped.status();
  assert.equal(status.payload.autoRepatchError, 'eperm');
  assert.equal(status.payload.autoRepatchManualCommand, 'python3 "menu_patch.py" --apply');
  assert.equal(status.payload.autoRepatched, false);

  await wrapped.restore();
  assert.deepEqual(autoState, {}, 'a manual restore retires the failure banner');
});
