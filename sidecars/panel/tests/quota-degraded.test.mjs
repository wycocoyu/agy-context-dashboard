import test from 'node:test';
import assert from 'node:assert/strict';
import {MetricsStore} from '../store.mjs';

// A host session can degrade into an entitled-but-identity-less state:
// GetUserStatus succeeds with plan data but no email, and the quota summary
// comes back empty. Quota must surface as an explicit error state instead of
// silently vanishing from the bar.
function setup(t, userStatus) {
  const state = { userStatus, quotaCalls: 0 };
  const client = {
    server: { pid: 1, port: 1234, csrf: 'test' },
    reader: { summaries: {}, summary: async () => null },
    discover: async () => ({ pid: 1 }),
    call: async method => {
      if (method === 'GetUserStatus') return { userStatus: state.userStatus };
      state.quotaCalls++;
      return { response: {} };
    },
    resetTrajectories() {},
  };
  const store = new MetricsStore(client, { background: null, transcripts: null, history: { load: async () => null, save: async () => ({}) } });
  t.after(() => store.dispose());
  return { state, store };
}

const entitled = { planStatus: { planInfo: { planName: 'Pro' }, availablePromptCredits: 500 } };

test('entitled session missing identity surfaces quotaError while connection stays live', async t => {
  const { store } = setup(t, { ...entitled });
  const snapshot = await store.snapshot({ conversationId: null });
  assert.equal(snapshot.connection, 'live');
  assert.equal(snapshot.error, null);
  assert.equal(snapshot.quotaError, 'Antigravity 会话缺少账户身份，重启应用即可恢复额度显示');
  assert.deepEqual(snapshot.groups, []);
  assert.equal(snapshot.account, null);
});

test('session without entitlement and without email stays silent', async t => {
  const { store } = setup(t, { disableTelemetry: false });
  const snapshot = await store.snapshot({ conversationId: null });
  assert.equal(snapshot.quotaError, null);
  assert.deepEqual(snapshot.groups, []);
});

test('healthy session populates identity and never raises quotaError', async t => {
  const { store } = setup(t, { email: 'user@example.test', ...entitled });
  const snapshot = await store.snapshot({ conversationId: null });
  assert.equal(snapshot.quotaError, null);
  assert.ok(snapshot.account);
});

test('quotaError clears once the session regains identity', async t => {
  const { state, store } = setup(t, { ...entitled });
  const degraded = await store.snapshot({ conversationId: null });
  assert.ok(degraded.quotaError);
  state.userStatus = { email: 'user@example.test', ...entitled };
  const healed = await store.snapshot({ conversationId: null, force: true, quotaRefresh: true });
  assert.equal(healed.quotaError, null);
});
