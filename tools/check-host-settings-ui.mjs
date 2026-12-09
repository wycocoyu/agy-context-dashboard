// Browser E2E verification for Antigravity Dashboard settings integrated
// into Antigravity's main left sidebar below Customizations,
// syncing live with the inline status bar without disturbing native workspace nodes.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const extract = s => s.slice(s.indexOf('module.exports = ') + 17).trim().replace(/;$/, '');
const sources = await Promise.all([
  'compat/i18n.cjs',
  'compat/theme.cjs',
  'compat/inline-widget.cjs',
  'compat/usage-ui.cjs',
  'compat/host-i18n.cjs',
  'compat/host-settings.cjs',
].map(p => readFile(join(repo, p), 'utf8')));
const dict = JSON.parse(await readFile(join(repo, 'compat', 'host-i18n-dict.json'), 'utf8'));

const cid = '11111111-1111-1111-1111-111111111111';
const cidMounted = '22222222-2222-4222-8222-222222222222';
const cidUnmounted = '33333333-3333-4333-8333-333333333333';
let prefs = { language: 'zh-CN', languageGuideDismissed: true, revision: 1 };
let magpieReads = 0;
let accountApiCalls = 0;
let scanLocalCount = 0;
let refreshQuotaCount = 0;
let mockPanelLoads = 0;
let mockAccounts = {
  ok: true,
  supported: true,
  platform: 'darwin',
  cliAvailable: true,
  currentAccountId: null,
  restartRequired: false,
  switchIncomplete: false,
  accounts: [
    {
      id: 'bbbbbbbbbbbbbbbb',
      maskedLabel: 'b***@corp.dev',
      active: false,
      addedAt: '2026-12-03T08:00:00Z',
      planTag: 'Ultra',
      quotaLive: false,
      quotaUpdatedAt: '2026-12-07T10:00:00Z',
      groups: [{ id: 'gemini', name: 'Gemini Models', windows: { '5h': { available: true, remaining: 0.92, resetAt: '2026-12-08T04:00:00Z' }, weekly: { available: true, remaining: 0.96, resetAt: '2026-12-13T00:00:00Z' } } }],
    },
  ],
  uncollectedLogin: { id: 'aaaaaaaaaaaaaaaa', maskedLabel: 'a***@gmail.com', planTag: 'Pro' },
  stashedLogin: null,
  activeLogin: null,
  lastLoginOutcome: null,
};
const geminiGroup = { id: 'gemini', name: 'Gemini', windows: { '5h': { available: true, remaining: 0.74 }, weekly: { available: true, remaining: 0.89 } } };
const claudeGroup = { id: 'claude', name: 'Claude', windows: { '5h': { available: true, remaining: 0.5 }, weekly: { available: true, remaining: 0.6 } } };
let quotaGroups = [geminiGroup];
const magpieSnapshot = model => {
  if (prefs.magpieQuota !== true) return { status: 'off' };
  magpieReads++;
  if (model.includes('· Qoder')) return { status: 'ready', provider: 'qoder', label: 'Qoder', plan: 'personal_ultra',
    windows: { credits: { available: true, remaining: 0.458, resetsAt: '2099-01-01T00:00:00Z', credits: { left: 9430, limit: 20500, unit: 'credits' } } } };
  if (!model.includes('· ChatGPT')) return { status: 'ready' };
  return { status: 'ready', provider: 'codex', label: 'ChatGPT', plan: 'plus',
    windows: { weekly: { available: true, remaining: 0.72, resetsAt: '2099-01-01T00:00:00Z' } } };
};
const snapshot = model => ({
  magpie: magpieSnapshot(model),
  connection: 'live',
  serverTime: new Date().toISOString(),
  quotaUpdatedAt: new Date().toISOString(),
  preferences: prefs,
  groups: quotaGroups,
  runningSessions: [
    { id: cid, title: 'Current Running Session', durationSec: 240, stepCount: 6, activity: { kind: 'thinking', detail: 'Analyzing current session' } },
    { id: cidMounted, title: 'Mounted Sidebar Session', durationSec: 180, stepCount: 4, activity: { kind: 'command', detail: 'npm test' } },
    { id: cidUnmounted, title: 'Unmounted Folded Session', durationSec: 120, stepCount: 3, activity: { kind: 'thinking', detail: 'Planning pelican SVG' } },
  ],
  speed: {
    conversationId: cid,
    rounds: 18,
    steps: 76,
    tps: 120.5,
    e2eTps: 80.2,
    latestTps: 125.4,
    peakTps: 150.0,
    measuredRequests: 12,
    requests: 12,
    model: 'Gemini 4 Hydrogen (High)',
    counts: { output: 2400, responseOutput: 1800, thinkingOutput: 600 },
    cache: { hitRate: 0.85, totalTokens: 1200000, readTokens: 1020000, missTokens: 180000, outputTokens: 2400, measuredRequests: 12 },
    context: { usedTokens: 343000, maxTokens: 512000, usedFraction: 343000 / 512000, remainingFraction: 169000 / 512000, model: 'Gemini 4 Hydrogen (High)' },
  },
});

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#ffffff;color:#202631;font:13px sans-serif;padding:24px}
[data-testid="sidebar-split"]{display:flex;width:960px;height:520px;border:1px solid #d0d7de;border-radius:12px;overflow:hidden;margin:0 auto 24px;background:#fff}
[role="navigation"]{width:230px;padding:12px;border-right:1px solid #e5e7eb;display:flex;flex-direction:column;gap:8px;box-sizing:border-box}
[data-testid="sidebar-navigation-items"]{display:flex;flex-direction:column;gap:6px}
[data-testid="sidebar-navigation-items"] a,[data-testid="sidebar-navigation-items"] button{display:flex;align-items:center;text-align:left;padding:6px 8px;height:32px;border:0;border-radius:8px;background:transparent;color:inherit;text-decoration:none;font:inherit;cursor:pointer;box-sizing:border-box}
.split-resizer{width:1px;flex-shrink:0}
.workspace-content{flex:1;min-width:0;overflow:auto;padding:20px}
.rounded-composer{max-width:820px;margin:0 auto;background:#f6f7f9;padding:12px;border-radius:18px}
.editor{height:36px}.actions{display:flex;align-items:center;gap:6px}.left{display:flex;flex:1;min-width:0;gap:6px}.right{display:flex;gap:5px}button{background:transparent;border:0;color:inherit;height:28px}
</style></head><body>
<div data-testid="sidebar-split">
  <div class="split-first-pane">
    <div role="navigation">
      <div class="px-2">
        <div data-testid="sidebar-navigation-items">
          <button type="button">New Conversation</button>
          <a href="/automations" onclick="event.preventDefault()">Automations</a>
          <a href="/customizations" onclick="event.preventDefault()">Customizations</a>
        </div>
      </div>
      <div class="conversations-list">
        <button type="button" data-testid="conversation-row-sidebar">Recent Conversation</button>
      </div>
    </div>
  </div>
  <div class="split-resizer"><div class="resizer-handle"></div></div>
  <div class="workspace-content">
    <div id="native-workspace-pane"><h2>Workspace</h2><p>Native host controls stay mounted.</p></div>
  </div>
</div>
<div class="rounded-composer"><div class="editor" contenteditable="true" role="combobox" aria-label="Message input"></div><div class="actions"><div class="left"><button aria-label="Add context">＋</button><button data-testid="model-selector-trigger">Gemini 4 Hydrogen (High)</button></div><div class="right"><button aria-label="Record voice memo">♩</button><button aria-label="Send message">➜</button></div></div></div>
<script>
if (location.pathname === '/') history.replaceState({}, '', '/c/${cid}');
window.agPulseHost = {
  getMetrics: async input => await (await fetch('/api/metrics?model=' + encodeURIComponent(input?.composerModel || ''))).json(),
  getPreferences: async () => await (await fetch('/api/preferences')).json(),
  setPreferences: async input => await (await fetch('/api/preferences', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })).json(),
  getHostI18nOverrides: async () => ({ overrides: {} }),
  accounts: async input => await (await fetch('/api/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input || { action: 'status' }) })).json(),
};
window.__agPulseVersion = '1.0.3';
window.__agPulsePanelUrl = location.origin + '/mock-panel';
window.__agPulseHostI18nDict = ${JSON.stringify(dict)};
window.__agPulseHostI18nFactory = (${extract(sources[4])});
window.__agPulseHostSettingsFactory = (${extract(sources[5])});
window.__agPulseI18nFactory = (${extract(sources[0])});
window.__agPulseThemeFactory = (${extract(sources[1])});
window.__agPulseUsageFactory = (${extract(sources[3])});
(${extract(sources[2])})();
</script></body></html>`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/metrics') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(snapshot(url.searchParams.get('model')))); return; }
  if (url.pathname === '/api/preferences') {
    if (req.method === 'POST') { let b = ''; for await (const c of req) b += c; prefs = { ...prefs, ...JSON.parse(b), revision: prefs.revision + 1 }; }
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(prefs)); return;
  }
  if (url.pathname === '/api/accounts') {
    accountApiCalls++;
    let payload = { action: 'status' };
    if (req.method === 'POST') { let b = ''; for await (const c of req) b += c; payload = JSON.parse(b || '{}'); }
    if (prefs.accountSwitcher !== true) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(
        payload.action === 'status'
          ? { ok: true, enabled: false, supported: true, accounts: [] }
          : { ok: false, code: 'ACCOUNT_SWITCHER_DISABLED', error: 'Disabled' },
      ));
      return;
    }
    if (payload.action === 'import-current') {
      mockAccounts = {
        ...mockAccounts,
        currentAccountId: 'aaaaaaaaaaaaaaaa',
        uncollectedLogin: null,
        accounts: [
          {
            id: 'aaaaaaaaaaaaaaaa',
            maskedLabel: 'a***@gmail.com',
            active: true,
            planTag: 'Pro',
            groups: [{ id: 'gemini', name: 'Gemini', windows: { '5h': { available: true, remaining: 0.74 }, weekly: { available: true, remaining: 0.89 } } }],
          },
          ...mockAccounts.accounts.filter(a => a.id !== 'aaaaaaaaaaaaaaaa'),
        ],
      };
      res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true, accountId: 'aaaaaaaaaaaaaaaa', status: mockAccounts })); return;
    }
    if (payload.action === 'switch') {
      mockAccounts = {
        ...mockAccounts,
        currentAccountId: payload.accountId,
        restartRequired: true,
        accounts: mockAccounts.accounts.map(a => ({ ...a, active: a.id === payload.accountId })),
      };
      res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true, restartRequired: true, status: mockAccounts })); return;
    }
    if (payload.action === 'remove') {
      mockAccounts = {
        ...mockAccounts,
        accounts: mockAccounts.accounts.filter(a => a.id !== payload.accountId),
      };
      res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true, removedId: payload.accountId, status: mockAccounts })); return;
    }
    if (payload.action === 'scan-local') {
      scanLocalCount++;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        ok: true,
        mode: payload.path ? 'path' : 'native',
        displayPath: payload.path || '~/.gemini',
        totalFound: 2,
        newCount: 1,
        candidates: [
          { id: 'cccccccccccccccc', maskedLabel: 'c***@gmail.com', planTag: 'Pro', alreadySaved: false, requiresReauth: false, hasRefreshToken: true, sourceName: 'accounts.json' },
          { id: 'bbbbbbbbbbbbbbbb', maskedLabel: 'b***@corp.dev', planTag: 'Ultra', alreadySaved: true, requiresReauth: false, hasRefreshToken: true, sourceName: 'accounts.json' },
        ],
      }));
      return;
    }
    if (payload.action === 'refresh-quota') {
      refreshQuotaCount++;
      mockAccounts = {
        ...mockAccounts,
        accounts: mockAccounts.accounts.map(a => a.active ? { ...a, quotaLive: true, quotaUpdatedAt: new Date().toISOString() } : a),
      };
      res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true, status: mockAccounts })); return;
    }
    if (payload.action === 'import-local') {
      if (!mockAccounts.accounts.some(a => a.id === 'cccccccccccccccc')) {
        mockAccounts = {
          ...mockAccounts,
          accounts: [
            ...mockAccounts.accounts,
            { id: 'cccccccccccccccc', maskedLabel: 'c***@gmail.com', active: false, planTag: 'Pro', groups: [] },
          ],
        };
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, importedCount: 1, skippedCount: 1, importedLabels: ['c***@gmail.com'], status: mockAccounts }));
      return;
    }
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(mockAccounts)); return;
  }
  if (url.pathname === '/mock-panel') {
    mockPanelLoads++;
    res.setHeader('Content-Type', 'text/html;charset=utf-8');
    res.end('<!doctype html><html><body style="margin:0;padding:16px;font:13px sans-serif"><h3 id="mock-panel-title">Antigravity Dashboard Panel</h3><p id="mock-panel-cid">' + (url.searchParams.get('conversationId') || '') + '</p><p id="mock-panel-hostnav">' + (url.searchParams.get('hostNav') || '') + '</p><pre id="mock-panel-inspect"></pre><button id="mock-jump-cur" type="button">Jump Current</button><button id="mock-jump-mounted" type="button">Jump Mounted</button><script>window.__inspectMsgs=[];window.addEventListener("message",e=>{if(e?.data?.type==="ag-pulse-inspect-conversation"){window.__inspectMsgs.push(e.data);document.getElementById("mock-panel-inspect").textContent=JSON.stringify(e.data);}});document.getElementById("mock-jump-cur").onclick=()=>window.parent.postMessage({type:"ag-pulse-navigate-conversation",conversationId:"' + cid + '"},"*");document.getElementById("mock-jump-mounted").onclick=()=>window.parent.postMessage({type:"ag-pulse-navigate-conversation",conversationId:"' + cidMounted + '"},"*");</script></body></html>');
    return;
  }
  res.setHeader('Content-Type', 'text/html;charset=utf-8');
  res.end(html);
});

await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
if (process.argv.includes('--serve')) {
  console.log(base);
  await new Promise(resolve => server.once('close', resolve));
}
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch(process.platform === 'win32' && !process.env.CI ? { channel: 'msedge', headless: true } : { headless: true, ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : {}) });
const errors = [];

try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 840 } });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/');

  const bar = page.locator('#ag-pulse-status-bar');
  await bar.waitFor();
  await bar.locator('[data-card=context]').waitFor({ state: 'visible' });

  const navBtn = page.locator('[data-testid="sidebar-nav-item-antigravity-pulse"]');
  await navBtn.waitFor({ state: 'visible' });
  assert.equal(await navBtn.locator('.ag-pulse-sidebar-nav-label').textContent(), 'agy 数据看板');
  assert.equal(await page.evaluate(() => {
    const group = document.querySelector('[data-testid="sidebar-navigation-items"]');
    const children = [...group.children];
    const custIdx = children.findIndex(el => el.matches('a[href="/customizations"]'));
    const pulseIdx = children.findIndex(el => el.matches('[data-testid="sidebar-nav-item-antigravity-pulse"]'));
    return custIdx >= 0 && pulseIdx === custIdx + 1;
  }), true);
  assert.equal(await page.locator('#native-workspace-pane').isVisible(), true);

  // Open Antigravity Dashboard from left sidebar -> defaults to unified Dashboard tab
  await navBtn.click();
  const panel = page.locator('[data-ag-pulse-settings-panel="true"]');
  await panel.waitFor({ state: 'visible' });
  const panelBox = await panel.boundingBox();
  assert.ok(panelBox && panelBox.width > 400 && panelBox.height > 300, 'settings panel must mount in main workspace pane, not 1px resizer');
  assert.equal(await navBtn.getAttribute('data-active'), 'true');
  assert.equal(await page.locator('#native-workspace-pane').isVisible(), false);
  assert.equal(await page.locator('#native-workspace-pane').count(), 1);

  const dashTab = panel.locator('[data-workspace-tab="dashboard"]');
  const settingsTab = panel.locator('[data-workspace-tab="settings"]');
  const dashFrame = panel.locator('[data-ag-pulse-dashboard-frame="true"]');
  await dashFrame.waitFor({ state: 'visible' });
  const frameBox = await dashFrame.boundingBox();
  assert.ok(frameBox && frameBox.width > 400 && frameBox.height > 300, 'embedded dashboard iframe must fill workspace pane');
  assert.equal(await dashTab.getAttribute('aria-selected'), 'true');
  assert.ok((await dashFrame.getAttribute('src') || '').includes(`conversationId=${cid}`));

  // Switch to Settings tab inside unified workspace
  await settingsTab.click();
  assert.equal(await settingsTab.getAttribute('aria-selected'), 'true');
  assert.equal(await dashFrame.isVisible(), false);

  const magpieToggle = panel.locator('[data-setting-key="magpieQuota"] [role="switch"]');
  const magpieChip = bar.locator('[data-card="magpie"]');
  const model = page.getByTestId('model-selector-trigger');
  await magpieToggle.waitFor();
  assert.equal(await magpieToggle.getAttribute('aria-checked'), 'false');
  assert.equal(magpieReads, 0);
  assert.equal(await magpieChip.count(), 0);
  quotaGroups = [geminiGroup, claudeGroup];
  await model.evaluate(element => { element.textContent = 'GPT-6.2-Sol · ChatGPT (Medium)'; });
  await magpieToggle.click();
  await magpieChip.waitFor({ state: 'visible' });
  assert.equal(prefs.magpieQuota, true);
  assert.ok(magpieReads > 0);
  assert.equal(await magpieChip.innerText(), '72%');
  assert.ok((await magpieChip.getAttribute('title')).includes('ChatGPT · plus'));
  assert.equal(await magpieChip.evaluate(element => element.previousElementSibling.dataset.card), 'quota');
  assert.equal(await magpieChip.locator('.ring-arc').getAttribute('stroke-dasharray'), '36.191 50.265');
  const gemini = bar.locator('[data-card="quota"]');
  await gemini.click();
  await bar.locator('[data-quota-bar-mode="used"]').click();
  assert.equal(await magpieChip.innerText(), '28%');
  await bar.locator('[data-quota-bar-mode="remaining"]').click();
  await page.keyboard.press('Escape');
  await model.evaluate(element => { element.textContent = 'sonus-then-m4 · routing group (Max)'; });
  assert.equal(await magpieChip.innerText(), '—');
  assert.equal(await magpieChip.locator('.ring-arc').getAttribute('stroke-dasharray'), '2 3');
  await model.evaluate(element => { element.textContent = 'MiniMax-M4 · Qoder Max'; });
  await page.waitForFunction(() => document.querySelector('#ag-pulse-status-bar')?.shadowRoot?.getElementById('magpie-text')?.textContent === '46%');
  assert.ok((await magpieChip.getAttribute('title')).includes('Qoder · personal_ultra'));
  assert.ok((await magpieChip.getAttribute('title')).includes('Credits'));
  assert.ok((await magpieChip.getAttribute('title')).includes('9430 / 20500 credits'));
  await magpieChip.hover();
  const magpieCard = bar.locator('#magpie-card');
  await magpieCard.waitFor({ state: 'visible' });
  assert.equal(await magpieChip.getAttribute('aria-expanded'), 'true');
  assert.equal(await magpieCard.locator('#magpie-card-plan').innerText(), 'Qoder · personal_ultra');
  assert.ok((await magpieCard.innerText()).includes('Credits'));
  assert.ok((await magpieCard.innerText()).includes('46%'));
  assert.equal(await magpieCard.locator('.quota-meta').first().innerText(), '9430');
  assert.ok(!(await magpieCard.innerText()).includes('20500') && !(await magpieCard.innerText()).includes('9,430'));
  const magpieRow = magpieCard.locator('.magpie-row');
  assert.equal(await magpieRow.evaluate(element => getComputedStyle(element).whiteSpace), 'nowrap');
  const rowBox = await magpieRow.boundingBox();
  assert.ok(rowBox && rowBox.height <= 20, `magpie card row must stay on one line (height ${rowBox?.height})`);
  assert.equal(await magpieCard.locator('.quota-meta').evaluateAll(elements => elements.every(element => element.scrollWidth <= element.clientWidth)), true, 'card meta text must not be truncated');
  await page.mouse.move(2, 2);
  await magpieCard.waitFor({ state: 'hidden' });
  assert.equal(await magpieChip.getAttribute('aria-expanded'), 'false');
  await model.evaluate(element => { element.textContent = 'GPT-6.2-Sol · ChatGPT (Medium)'; });
  await page.waitForFunction(() => document.querySelector('#ag-pulse-status-bar')?.shadowRoot?.getElementById('magpie-text')?.textContent === '72%');
  const narrow = await page.evaluate(async () => {
    const composer = document.querySelector('.rounded-composer');
    const widget = document.querySelector('#ag-pulse-status-bar');
    const frame = () => new Promise(requestAnimationFrame);
    let pair = null;
    try {
      for (let width = 500; width >= 230; width -= 5) {
        composer.style.width = width + 'px';
        await frame();
        await frame();
        const ring = widget.shadowRoot.querySelector('#magpie-chip svg');
        if (widget.dataset.density === 'icons' && widget.dataset.layout === 'ready') {
          const quota = widget.shadowRoot.querySelector('[data-card="quota"] svg').getBoundingClientRect();
          const magpie = ring.getBoundingClientRect();
          if (!pair && magpie.width > 0) pair = { geminiWidth: quota.width, magpieWidth: magpie.width, separates: quota.right <= magpie.left };
          if (pair && !magpie.width && quota.width > 0) return { ...pair, keptGemini: true };
        }
      }
      return null;
    } finally { composer.style.removeProperty('width'); }
  });
  assert.ok(narrow, 'both rings fit in icons-only density and Gemini stays visible at tighter widths');
  assert.equal(narrow.keptGemini, true);
  assert.equal(narrow.magpieWidth, narrow.geminiWidth);
  assert.equal(narrow.separates, true);
  if (!await panel.isVisible()) {
    await navBtn.click();
    await settingsTab.click();
  }
  await magpieToggle.click();
  await magpieChip.waitFor({ state: 'detached' });
  quotaGroups = [geminiGroup];
  await model.evaluate(element => { element.textContent = 'Gemini 4 Hydrogen (High)'; });
  assert.equal(prefs.magpieQuota, false);

  // Accounts section (#229): default OFF with zero /api/accounts calls and official Chinese Google policy links; explicit On enables collect/switch/remove
  const accountsSec = panel.locator('[data-accounts-section="true"]');
  await accountsSec.waitFor({ state: 'visible' });
  await accountsSec.locator('[data-accounts-disabled-note="true"]').waitFor({ state: 'visible' });
  assert.equal(accountApiCalls, 0, 'disabled-by-default account switcher must make zero /api/accounts requests');
  assert.equal(await accountsSec.locator('[data-account-switcher-choice="false"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await accountsSec.locator('[data-account-switcher-choice="true"]').getAttribute('aria-pressed'), 'false');
  assert.equal(await accountsSec.locator('[data-accounts-policy-google="true"]').getAttribute('href'), 'https://policies.google.com/terms?hl=zh-CN');
  assert.equal(await accountsSec.locator('[data-accounts-policy-agy="true"]').getAttribute('href'), 'https://antigravity.google/terms/');

  await accountsSec.locator('[data-account-switcher-choice="true"]').click();
  await accountsSec.locator('[data-account-uncollected-banner="true"]').waitFor({ state: 'visible' });
  assert.equal(prefs.accountSwitcher, true);
  assert.ok(accountApiCalls >= 1);
  await accountsSec.locator('[data-account-action="collect-banner"]').click();
  await accountsSec.locator('[data-account-row="aaaaaaaaaaaaaaaa"][data-account-active="true"]').waitFor({ state: 'visible' });
  await accountsSec.locator('[data-account-switch="bbbbbbbbbbbbbbbb"]').click();
  await accountsSec.locator('[data-account-row="bbbbbbbbbbbbbbbb"][data-account-active="true"]').waitFor({ state: 'visible' });
  const quotaBarGeometry = await page.evaluate(() => {
    const sr = document.querySelector('[data-ag-pulse-settings-panel="true"]')?.shadowRoot;
    const rows = [...(sr?.querySelectorAll('[data-account-row="bbbbbbbbbbbbbbbb"] .hs-acc-qrow') || [])];
    return rows.map(row => {
      const name = row.querySelector('.hs-acc-qname');
      const track = row.querySelector('.hs-acc-track');
      const val = row.querySelector('.hs-acc-qval');
      const nr = name.getBoundingClientRect();
      const tr = track.getBoundingClientRect();
      const vr = val.getBoundingClientRect();
      return {
        label: name.textContent,
        noNameTrackOverlap: nr.right <= tr.left + 0.5,
        noTrackValOverlap: tr.right <= vr.left + 0.5,
        noNameOverflow: name.scrollWidth <= name.clientWidth + 1,
        trackLeft: Math.round(tr.left),
      };
    });
  });
  assert.equal(quotaBarGeometry.length, 2);
  assert.equal(quotaBarGeometry[0].label, 'Gemini 5 小时');
  assert.equal(quotaBarGeometry[1].label, 'Gemini 每周');
  assert.ok(quotaBarGeometry.every(g => g.noNameTrackOverlap && g.noTrackValOverlap && g.noNameOverflow), JSON.stringify(quotaBarGeometry));
  assert.ok(Math.abs(quotaBarGeometry[0].trackLeft - quotaBarGeometry[1].trackLeft) <= 1, '5h and weekly progress tracks must align vertically');
  await accountsSec.locator('[data-account-restart-banner="true"]').waitFor({ state: 'visible' });
  await accountsSec.locator('[data-account-remove="aaaaaaaaaaaaaaaa"]').click();
  await accountsSec.locator('[data-account-remove-confirm="aaaaaaaaaaaaaaaa"]').click();
  await page.waitForFunction(() => !document.querySelector('[data-ag-pulse-settings-panel="true"]')?.shadowRoot?.querySelector('[data-account-row="aaaaaaaaaaaaaaaa"]'));

  // Local import drawer: opening MUST NOT auto-scan; clicking "Scan ~/.gemini" explicitly scans -> preview -> import -> inactive card shows switch-to-check-quota hint
  await accountsSec.locator('[data-account-action="import-local-toggle"]').click();
  await accountsSec.locator('[data-account-import-box="true"]').waitFor({ state: 'visible' });
  assert.equal(scanLocalCount, 0, 'opening import drawer must never auto-scan local files');
  await accountsSec.locator('[data-account-import-native="true"]').click();
  await accountsSec.locator('[data-account-import-row="cccccccccccccccc"]').waitFor({ state: 'visible' });
  assert.equal(scanLocalCount, 1);
  await accountsSec.locator('[data-account-import-all="true"]').click();
  await accountsSec.locator('[data-account-row="cccccccccccccccc"]').waitFor({ state: 'visible' });
  await accountsSec.locator('[data-account-row="cccccccccccccccc"] [data-account-quota-empty="true"]').waitFor({ state: 'visible' });
  await accountsSec.locator('[data-account-refresh-quota="bbbbbbbbbbbbbbbb"]').click();
  await page.waitForTimeout(100);
  assert.equal(refreshQuotaCount, 1);
  await accountsSec.locator('[data-account-import-close="true"]').click();

  // Toggle sidebarDashboard -> false and back to true
  await panel.locator('[data-sidebar-dashboard-choice="false"]').click();
  assert.equal(prefs.sidebarDashboard, false);
  assert.equal(await dashTab.isVisible(), false);
  await panel.locator('[data-sidebar-dashboard-choice="true"]').click();
  assert.equal(prefs.sidebarDashboard, true);
  assert.equal(await dashTab.isVisible(), true);

  // Toggle themeMode -> dark, syncs to both settings panel and inline bar
  await panel.locator('[data-theme-mode-choice="dark"]').click();
  await page.waitForFunction(() => document.getElementById('ag-pulse-status-bar')?.getAttribute('data-pulse-theme') === 'dark');
  assert.equal(prefs.themeMode, 'dark');

  // Set speed bar color -> #7c3aed, syncs to inline bar CSS variable
  await panel.locator('[data-bar-color-slot="speed"][data-bar-color-preset="#7c3aed"]').click();
  await page.waitForFunction(() => getComputedStyle(document.getElementById('ag-pulse-status-bar')).getPropertyValue('--pulse-bar-speed') !== '');
  assert.equal(prefs.barColors?.speed, '#7c3aed');

  // Toggle host UI localization -> true
  await panel.locator('[data-host-i18n-choice="true"]').click();
  assert.equal(prefs.hostUiLocalization, true);
  assert.equal(await navBtn.locator('.ag-pulse-sidebar-nav-label').textContent(), 'agy 数据看板');

  // Hide speed chip from sidebar settings -> inline bar hides speed chip
  await panel.locator('[data-bar-switch="speed"]').click();
  await page.waitForFunction(() => document.getElementById('ag-pulse-status-bar')?.shadowRoot?.querySelector('[data-card="speed"]')?.hidden === true);
  assert.deepEqual(prefs.barHidden, ['speed']);

  assert.equal(await panel.locator('.hs-title').textContent(), 'Antigravity Dashboard 设置');
  assert.equal(await accountsSec.locator('[data-accounts-experimental="true"]').textContent(), '实验功能版');
  assert.equal(await panel.locator('.hs-row-title', { hasText: '仪表盘语言' }).count(), 1);
  await panel.locator('[data-language-picker]').click();
  await panel.locator('[data-language-menu]:popover-open [data-language="en"]').click();
  await page.waitForFunction(() => document.querySelector('[data-ag-pulse-settings-panel="true"]')?.getAttribute('lang') === 'en');
  assert.equal(prefs.language, 'en');
  assert.equal(await panel.locator('[data-language-label]').textContent(), 'English');
  assert.equal(await navBtn.locator('.ag-pulse-sidebar-nav-label').textContent(), 'agy Dashboard');
  assert.equal(await panel.locator('.hs-title').textContent(), 'Antigravity Dashboard Settings');
  assert.equal(await accountsSec.locator('[data-accounts-experimental="true"]').textContent(), 'Experimental');
  assert.equal(await accountsSec.locator('[data-accounts-policy-google="true"]').getAttribute('href'), 'https://policies.google.com/terms?hl=en');
  assert.equal(await panel.locator('.hs-row-title', { hasText: 'Dashboard language' }).count(), 1);

  // Turning account switcher back Off hides account list and shows disabled compliance notice
  await accountsSec.locator('[data-account-switcher-choice="false"]').click();
  await accountsSec.locator('[data-accounts-disabled-note="true"]').waitFor({ state: 'visible' });
  assert.equal(prefs.accountSwitcher, false);

  // Handoff & bundled Handoff Skill both default off (opt-in) and toggle independently from sidebar settings (#214)
  // while verifying scrolling down before toggling does not jump back to the top
  assert.equal(await panel.locator('[data-handoff-choice="false"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await panel.locator('[data-handoff-skill-choice="false"]').getAttribute('aria-pressed'), 'true');
  const beforeScrollTop = await panel.locator('.hs-settings-scroll').evaluate(el => {
    el.scrollTop = 260;
    return el.scrollTop;
  });
  assert.ok(beforeScrollTop > 100, `expected settings scroll container to scroll (${beforeScrollTop})`);
  await panel.locator('[data-handoff-choice="true"]').click();
  assert.equal(prefs.handoff, true);
  const afterScrollTop = await panel.locator('.hs-settings-scroll').evaluate(el => el.scrollTop);
  assert.ok(afterScrollTop > 100, `expected settings scrollTop to stay near ${beforeScrollTop}, got ${afterScrollTop}`);
  await panel.locator('[data-handoff-skill-choice="true"]').click();
  assert.equal(prefs.handoffSkill, true);
  await panel.locator('[data-handoff-choice="false"]').click();
  assert.equal(prefs.handoff, false);
  await panel.locator('[data-handoff-skill-choice="false"]').click();
  assert.equal(prefs.handoffSkill, false);

  // Switch back to Customizations link -> native workspace restores cleanly, our panel hides
  await page.locator('a[href="/customizations"]').click();
  assert.equal(await page.locator('#native-workspace-pane').isVisible(), true);
  assert.equal(await panel.isVisible(), false);
  assert.equal(await navBtn.getAttribute('data-active'), null);

  // Antigravity 2.38.0 regression (#192): when a[href="/customizations"] sits inside a horizontal
  // row wrapper inside sidebar-navigation-items, navBtn must still mount on the vertical list
  // directly below the row at full sidebar width (not side-by-side to the right of Plugins).
  await page.evaluate(() => {
    const group = document.querySelector('[data-testid="sidebar-navigation-items"]');
    const oldLink = group.querySelector('a[href="/customizations"]');
    const row = document.createElement('div');
    row.className = 'flex items-center';
    row.style.cssText = 'display:flex;flex-direction:row;align-items:center;gap:4px;width:100%';
    row.setAttribute('data-testid', 'plugins-horizontal-row');
    const link = document.createElement('a');
    link.href = '/customizations';
    link.textContent = 'Plugins';
    link.style.flex = '1';
    link.onclick = e => e.preventDefault();
    const aux = document.createElement('button');
    aux.type = 'button';
    aux.textContent = '+';
    row.append(link, aux);
    oldLink.replaceWith(row);
  });
  await page.waitForFunction(() => {
    const group = document.querySelector('[data-testid="sidebar-navigation-items"]');
    const row = group?.querySelector('[data-testid="plugins-horizontal-row"]');
    const btn = document.querySelector('[data-testid="sidebar-nav-item-antigravity-pulse"]');
    return Boolean(group && row && btn && btn.parentElement === group && row.nextSibling === btn);
  });
  const nestedGeometry = await page.evaluate(() => {
    const group = document.querySelector('[data-testid="sidebar-navigation-items"]').getBoundingClientRect();
    const row = document.querySelector('[data-testid="plugins-horizontal-row"]').getBoundingClientRect();
    const btn = document.querySelector('[data-testid="sidebar-nav-item-antigravity-pulse"]').getBoundingClientRect();
    return {
      belowRow: btn.top >= row.bottom - 1,
      sameLeft: Math.abs(btn.left - group.left) <= 2,
      fullWidth: Math.abs(btn.width - group.width) <= 2,
    };
  });
  assert.deepEqual(nestedGeometry, { belowRow: true, sameLeft: true, fullWidth: true });

  // Issue #244 regression: Live running sessions card body jumps to conversation (never silently opens
  // Dashboard token detail), Details button opens Dashboard token detail, and embedded panel cards
  // can postMessage back to jump to the conversation cleanly.
  await bar.locator('#live-sessions-chip').click();
  const liveCard = bar.locator('#live-card');
  await liveCard.waitFor({ state: 'visible' });
  await bar.locator('#live-pin-btn').click();

  // Current session card has no jump hint, default cursor, and clicking it never opens Dashboard
  const curCard = liveCard.locator(`[data-live-session-id="${cid}"]`);
  assert.equal(await curCard.locator('.live-jump-hint').count(), 0);
  assert.equal(await curCard.evaluate(el => getComputedStyle(el).cursor), 'default');
  await curCard.click();
  assert.equal(await panel.isVisible(), false, 'clicking current session card must never open Dashboard detail');

  // Non-current card hover shows jump hint; hovering Details suppresses jump hint so click zones do not fight
  const unmountedCard = liveCard.locator(`[data-live-session-id="${cidUnmounted}"]`);
  const unmountedHint = unmountedCard.locator('.live-jump-hint');
  await unmountedCard.locator('.live-item-name').hover();
  await page.waitForFunction((id) => {
    const sr = document.getElementById('ag-pulse-status-bar')?.shadowRoot;
    const hint = sr?.querySelector(`[data-live-session-id="${id}"] .live-jump-hint`);
    return hint && parseFloat(getComputedStyle(hint).opacity) > 0.9 && hint.getBoundingClientRect().width > 10;
  }, cidUnmounted);
  await unmountedCard.locator('.live-detail-btn').hover();
  await page.waitForFunction((id) => {
    const sr = document.getElementById('ag-pulse-status-bar')?.shadowRoot;
    const hint = sr?.querySelector(`[data-live-session-id="${id}"] .live-jump-hint`);
    return hint && parseFloat(getComputedStyle(hint).opacity) < 0.1;
  }, cidUnmounted);

  // Conversation ID chip sits beside session name with localized ID prefix, suppresses jump hint, and footer omits steps count
  const cidChip = unmountedCard.locator('.live-item-top .live-cid-chip');
  assert.equal(await cidChip.textContent(), `ID: ${cidUnmounted.slice(0, 8)}`);
  assert.ok((await cidChip.getAttribute('title') || '').includes(cidUnmounted));
  assert.equal((await unmountedCard.locator('.live-foot').textContent() || '').includes('steps'), false, 'footer must omit fallback step count');
  await cidChip.hover();
  await page.waitForFunction((id) => {
    const sr = document.getElementById('ag-pulse-status-bar')?.shadowRoot;
    const hint = sr?.querySelector(`[data-live-session-id="${id}"] .live-jump-hint`);
    return hint && parseFloat(getComputedStyle(hint).opacity) < 0.1;
  }, cidUnmounted);
  await cidChip.click();
  assert.equal(await panel.isVisible(), false, 'clicking Conversation ID chip must not open Dashboard or navigate');

  // Clicking Details button opens Dashboard overlay reusing the already-loaded iframe via postMessage (zero reload)
  const loadsBeforeDetail = mockPanelLoads;
  const dashSrcBeforeDetail = await dashFrame.getAttribute('src') || '';
  await unmountedCard.locator('.live-detail-btn').click();
  await panel.waitFor({ state: 'visible' });
  const dashSrcAfterDetail = await dashFrame.getAttribute('src') || '';
  assert.equal(dashSrcAfterDetail, dashSrcBeforeDetail, 'Details click must reuse loaded iframe without mutating src');
  assert.equal(mockPanelLoads, loadsBeforeDetail, 'Details click must not reload /mock-panel');
  assert.ok(dashSrcAfterDetail.includes('hostNav=1'), `expected hostNav=1 in ${dashSrcAfterDetail}`);
  const frameLoc = page.frameLocator('[data-ag-pulse-dashboard-frame="true"]');
  await frameLoc.locator('#mock-panel-inspect').filter({ hasText: cidUnmounted }).waitFor();
  const receivedInspect = JSON.parse(await frameLoc.locator('#mock-panel-inspect').textContent());
  assert.deepEqual(receivedInspect, {
    type: 'ag-pulse-inspect-conversation',
    conversationId: cidUnmounted,
    hostConversationId: cid,
    title: 'Unmounted Folded Session',
    focusCard: 'cache',
  });

  // Clicking Jump Current inside embedded Dashboard closes overlay without reloading page
  await frameLoc.locator('#mock-jump-cur').click();
  await panel.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#native-workspace-pane').isVisible(), true);
  assert.equal(new URL(page.url()).pathname, `/c/${cid}`);

  // Mount one real sidebar link (cidMounted) and one dead outer div with no inner <a> (cidUnmounted)
  await page.evaluate(([mountedId, unmountedId]) => {
    window.testLiveNavClicks = [];
    const list = document.querySelector('.conversations-list');
    const mountedRow = document.createElement('div');
    mountedRow.setAttribute('data-testid', 'conversation-row-sidebar');
    mountedRow.setAttribute('data-cascade-id', mountedId);
    const link = document.createElement('a');
    link.href = `/c/${mountedId}`;
    link.textContent = 'Mounted Sidebar Session';
    link.addEventListener('click', e => { e.preventDefault(); window.testLiveNavClicks.push(`mounted:${mountedId}`); });
    mountedRow.append(link);

    const deadRow = document.createElement('div');
    deadRow.setAttribute('data-testid', 'conversation-row-sidebar');
    deadRow.setAttribute('data-cascade-id', unmountedId);
    deadRow.textContent = 'Dead Outer Row';
    deadRow.addEventListener('click', () => window.testLiveNavClicks.push('dead-outer-div'));
    list.append(mountedRow, deadRow);
  }, [cidMounted, cidUnmounted]);

  // Embedded Dashboard jumping to cidMounted closes overlay and clicks inner sidebar <a>
  await navBtn.click();
  await panel.waitFor({ state: 'visible' });
  assert.equal(mockPanelLoads, loadsBeforeDetail, 'reopening Dashboard via sidebar must not reload iframe');
  await frameLoc.locator('#mock-panel-inspect').filter({ hasText: '"conversationId":null' }).waitFor();
  await frameLoc.locator('#mock-jump-mounted').click();
  await panel.waitFor({ state: 'hidden' });
  assert.deepEqual(await page.evaluate(() => window.testLiveNavClicks), [`mounted:${cidMounted}`]);

  // Clicking mounted card body in popover clicks inner <a> and never opens Dashboard
  await bar.locator('#live-sessions-chip').click();
  await liveCard.waitFor({ state: 'visible' });
  await liveCard.locator(`[data-live-session-id="${cidMounted}"] .live-item-name`).click();
  assert.equal(await panel.isVisible(), false);
  assert.deepEqual(await page.evaluate(() => window.testLiveNavClicks), [`mounted:${cidMounted}`, `mounted:${cidMounted}`]);

  // Clicking unmounted/dead-div card body navigates via Desktop route /c/<cidUnmounted> instead of opening Dashboard
  await bar.locator('#live-sessions-chip').click();
  await liveCard.waitFor({ state: 'visible' });
  await Promise.all([
    page.waitForURL(`**/c/${cidUnmounted}`),
    liveCard.locator(`[data-live-session-id="${cidUnmounted}"] .live-item-name`).click(),
  ]);
  assert.equal(new URL(page.url()).pathname, `/c/${cidUnmounted}`);

  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ hostSettingsUi: true, magpieQuotaUi: true, liveSessionJumpUi: true, accountsSectionUi: true, nested238Layout: true, themeSync: true, colorSync: true, hostI18nSync: true, chipToggle: true, tabSwitchClean: true, pageErrors: [] }));
} finally {
  await browser.close();
  server.closeAllConnections?.();
  await new Promise(r => server.close(r));
}
