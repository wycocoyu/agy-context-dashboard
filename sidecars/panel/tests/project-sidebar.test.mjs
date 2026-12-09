import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { PreferencesStore } from '../../../compat/sidebar-preferences.mjs';
import { SidebarCollector, assignRequirements, buildSidebarSnapshot } from '../sidebar-collector.mjs';
import { RuntimeUi } from '../../../compat/runtime-ui.mjs';

const require = createRequire(import.meta.url);
const mountSidebarWidget = require('../../../compat/sidebar-widget.cjs');

test('sidebar widget exposes AGY 2.39 customize-menu selectors alongside legacy selectors', () => {
  const source = readFileSync(new URL('../../../compat/sidebar-widget.cjs', import.meta.url), 'utf8');
  assert.equal(source.includes('customize-group-by-option-project'), true);
  assert.equal(source.includes('customize-group-by'), true);
  assert.equal(source.includes('group-by-option-project'), true);
  assert.equal(source.includes('customize-archived-only'), true);
  assert.equal(source.includes('agy-enhancement-toggle-button'), true);
  const api = mountSidebarWidget({ __unitTestOnly: true });
  assert.equal(typeof api.assignRequirements, 'function');
  assert.equal(typeof api.buildVirtualItemsForDims, 'function');
  assert.equal(api.shouldUseCustomGrouping({ prefs: { sidebarEnabled: false, groupByDimensions: ['status'] }, detectedNativeDim: 'status' }), false);
  assert.equal(api.shouldUseCustomGrouping({ prefs: { sidebarEnabled: true, groupByDimensions: ['requirement'] }, detectedNativeDim: 'status' }), false);
  assert.equal(api.assignRequirements([{ id: 'c-topic', title: '1209 | 功能 | COC-4 测试' }])[0].reqKey, 'INBOX');
});

test('sidebar preferences persist conversation-first mode, filters, and chunked inbox state atomically', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-sidebar-prefs-'));
  try {
    const file = join(dir, 'project-sidebar-preferences.json');
    const store = new PreferencesStore(file);
    const saved = await store.set({
      groupByDimensions: ['status', 'requirement', 'project', 'status'],
      sidebarMode: 'inbox',
      inboxTab: 'done',
      sidebarFilters: { projects: ['p1'], statuses: ['idle'], envs: ['local'], recent: '7d', hideNested: true, hideSettled: true },
      explicitTopicsOnly: true,
      requirementOverrides: { 'c-1': { key: 'TOPIC:legacy', label: 'legacy' } },
      inboxSnoozed: { 'c-1': { untilMs: 1, setAtMs: 1 } },
    });
    assert.deepEqual(saved.groupByDimensions, ['status', 'project']);
    assert.equal(saved.sidebarMode, 'inbox');
    assert.equal(saved.inboxTab, 'done');
    assert.deepEqual(saved.sidebarFilters.statuses, ['idle']);
    assert.equal('explicitTopicsOnly' in saved, false);
    assert.equal('requirementOverrides' in saved, false);
    assert.equal('inboxSnoozed' in saved, false);
    assert.equal((await store.set({ sidebarEnabled: false })).sidebarEnabled, false);
    assert.equal((await store.set({ sidebarEnabled: true })).sidebarEnabled, true);

    const settle = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`c-${i}`, { atMs: 1700000000000 + i, updatedMs: 1700000000000 + i }]));
    const patched = await store.patchInboxState({ settle, followUp: { 'c-1': 1700000001000 } });
    assert.equal(Object.keys(patched.inboxSettled).length, 80);
    assert.equal(patched.inboxFollowUp['c-1'], 1700000001000);
    const reread = await new PreferencesStore(file).get();
    assert.equal(Object.keys(reread.inboxSettled).length, 80);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('SidebarCollector reads AGY SQLite conversations as first-class conversations without topic grouping', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-sidebar-db-'));
  const dbPath = join(dir, 'conversation_summaries.db');
  const prefsPath = join(dir, 'preferences.json');
  try {
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE conversation_summaries (
        conversation_id TEXT PRIMARY KEY,
        title TEXT,
        status TEXT,
        project_id TEXT,
        workspace_uris TEXT,
        not_fully_idle INTEGER,
        nesting_depth INTEGER,
        killed INTEGER,
        last_modified_time TEXT,
        group_id TEXT
      );
      CREATE TABLE conversations_fts (conversation_id TEXT, archived INTEGER);
      INSERT INTO conversation_summaries VALUES
        ('c-topic', 'uncategorized', 'CASCADE_RUN_STATUS_IDLE', 'p1', '["file:///tmp/ws/p1"]', 0, 0, 0, '2026-12-01 10:00:00+00:00', ''),
        ('c-native', 'uncategorized', 'CASCADE_RUN_STATUS_IDLE', 'p1', '["file:///tmp/ws/p1"]', 0, 0, 0, '2026-12-01 09:00:00+00:00', 'convgroup:native'),
        ('c-running', 'uncategorized', 'CASCADE_RUN_STATUS_RUNNING', 'p1', '["file:///tmp/ws/p1"]', 1, 0, 0, '2026-12-01 08:00:00+00:00', '');
    `);
    db.close();
    writeFileSync(prefsPath, JSON.stringify({
      explicitTopicsOnly: true,
      requirementOverrides: { 'c-topic': { key: 'TOPIC:legacy', label: 'legacy' } },
    }));
    const collector = new SidebarCollector({ conversationsDb: dbPath, preferences: prefsPath, pluginConfig: join(dir, 'missing.json') });
    collector.fetchProjectsCached = async () => ({ fetchedAt: Date.now(), rawProjects: [], sidecarProjectIds: new Set() });
    const snapshot = await collector.snapshot({ force: true });
    const byId = Object.fromEntries(snapshot.conversations.map(c => [c.id, c]));
    assert.equal(byId['c-topic'].reqKey, 'INBOX');
    assert.equal(byId['c-topic'].reqSource, 'inbox');
    assert.equal(byId['c-native'].reqKey, 'INBOX');
    assert.equal(byId['c-native'].groupId, 'convgroup:native');
    assert.equal(byId['c-running'].status, 'running');
    assert.equal(byId['c-running'].statusGroup, 'in_progress');

    const assigned = assignRequirements([{ id: 'native', title: 'plain', projectKey: 'p1', groupId: 'convgroup:native' }]);
    assert.equal(assigned[0].reqKey, 'INBOX');
    assert.equal(assigned[0].reqSource, 'inbox');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('RuntimeUi routes sidebar tree, preferences, and large inbox patches over the existing dashboard binding', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-sidebar-runtime-'));
  const target = { type: 'page', url: 'https://127.0.0.1:5000/c/chat', webSocketDebuggerUrl: 'ws://127.0.0.1:9123/devtools/page/one' };
  const connections = [];
  class FakeConnection {
    constructor(options) { this.options = options; this.calls = []; this.closed = false; }
    async open() { return this; }
    async command(method, params = {}) {
      this.calls.push({ method, params });
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'main' } } };
      if (method === 'Runtime.enable') this.options.onEvent({ method: 'Runtime.executionContextCreated', params: { context: { id: 7, origin: 'https://127.0.0.1:5000', auxData: { isDefault: true, frameId: 'main' } } } });
      if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 'script' };
      if (method === 'Runtime.evaluate') return { result: { value: { mounted: true, installed: true, bridge: true } } };
      return {};
    }
    close() { this.closed = true; }
  }
  try {
    const sidebarPreferences = new PreferencesStore(join(dir, 'prefs.json'));
    const calls = [];
    const ui = new RuntimeUi({
      snapshot: async () => ({ connection: 'live', groups: [], speed: null }),
      sidebarSnapshot: async input => { calls.push(input); return { projects: [], conversations: [], stats: { totalProjects: 0, totalConversations: 0, runningCount: 0 } }; },
      sidebarPreferences,
      source: 'safe-widget',
      discover: async () => [target],
      connect: (_, options) => { const c = new FakeConnection(options); connections.push(c); return c; },
    });
    await ui.tick();
    const conn = connections[0];
    const send = (id, type, input) => ui.event(conn, { method: 'Runtime.bindingCalled', params: { name: ui.binding, executionContextId: 7, payload: JSON.stringify({ id, type, input }) } });
    await send(1, 'sidebar-tree', { force: true });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].force, true);
    assert.equal('explicitTopicsOnly' in calls[0], false);
    assert.equal('requirementOverrides' in calls[0], false);
    await send(2, 'sidebar-preferences', { groupByDimensions: ['requirement', 'status'] });
    assert.deepEqual((await sidebarPreferences.get()).groupByDimensions, ['status']);
    const settle = Object.fromEntries(Array.from({ length: 90 }, (_, i) => [`bulk-${i}`, { atMs: 1700000000000 + i, updatedMs: 1700000000000 + i }]));
    await send(3, 'sidebar-inbox-patch', { settle });
    assert.equal(Object.keys((await sidebarPreferences.get()).inboxSettled).length, 90);
    await ui.stop();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('dashboard renderer source embeds the sidebar bridge adapter and widget', () => {
  const main = readFileSync(new URL('../main.mjs', import.meta.url), 'utf8');
  assert.equal(main.includes('sidebarRuntimeSource'), true);
  assert.equal(main.includes('window.__agyProjectSidebarHost'), true);
  assert.equal(main.includes('sidebarPatchInbox'), true);
  assert.equal(main.includes('sidebarCollector.snapshot'), true);
});
