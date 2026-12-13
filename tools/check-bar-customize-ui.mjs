// Browser E2E verification for Issue #60: inline status bar chip visibility toggles,
// Context ring secondary label 3-way switcher, chip reordering, >=1 visible guard,
// zero-lockout footer migration, and reset to defaults.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const extract = s => s.slice(s.indexOf('module.exports = ') + 17).trim().replace(/;$/, '');
const sources = await Promise.all(['compat/i18n.cjs', 'compat/theme.cjs', 'compat/inline-widget.cjs', 'compat/usage-ui.cjs'].map(p => readFile(join(repo, p), 'utf8')));

const cid = '11111111-1111-1111-1111-111111111111';
let prefs = { language: 'zh-CN', languageGuideDismissed: true, revision: 1 };
const snapshot = () => ({
  connection: 'live',
  serverTime: new Date().toISOString(),
  quotaUpdatedAt: new Date().toISOString(),
  preferences: prefs,
  groups: [{ id: 'gemini', name: 'Gemini', windows: { '5h': { available: true, remaining: 0.74 }, weekly: { available: true, remaining: 0.89 } } }],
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
body{margin:0;background:#ffffff;color:#202631;font:13px sans-serif}
.desktop-shell{display:flex;width:100vw;height:100vh}
.conv-pane{flex:1;min-width:0;display:flex;flex-direction:column}
.pane-titlebar{display:flex;align-items:center;justify-content:space-between;height:40px;padding:0 8px;border-bottom:1px solid #e5e7eb;-webkit-app-region:drag}
.pane-breadcrumb{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#596575}
[data-testid="pane-titlebar-toolbar"]{display:flex;align-items:center;justify-content:flex-end;flex:none;gap:4px;width:72px;height:28px}
.right-sidebar{width:200px;flex:none;border-left:1px solid #e5e7eb;background:#f9fafb}
.rounded-composer{max-width:860px;width:calc(100% - 40px);margin:260px auto 0;background:#f6f7f9;padding:12px;border-radius:18px;box-sizing:border-box}
.editor{height:40px}.actions{display:flex;align-items:center;gap:6px}.left{display:flex;flex:1;min-width:0;gap:6px}.right{display:flex;gap:5px}button{background:transparent;border:0;color:inherit;height:28px}
</style></head><body><div class="desktop-shell"><div class="conv-pane"><div class="pane-titlebar"><div class="pane-breadcrumb">Workspace / Current Conversation</div><div data-testid="pane-titlebar-toolbar"><button aria-label="Pane action">⋮</button></div></div><div class="rounded-composer"><div class="editor" contenteditable="true" role="combobox" aria-label="Message input"></div><div class="actions"><div class="left"><button aria-label="Add context">＋</button><button data-testid="model-selector-trigger">Gemini 4 Hydrogen (High)</button></div><div class="right"><button aria-label="Record voice memo">♩</button><button aria-label="Send message">➜</button></div></div></div></div><aside class="right-sidebar"></aside></div><script>
history.replaceState({}, '', '/c/${cid}');
window.agPulseHost = {
  getMetrics: async () => await (await fetch('/api/metrics')).json(),
  getPreferences: async () => await (await fetch('/api/preferences')).json(),
  setPreferences: async input => await (await fetch('/api/preferences', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })).json(),
};
window.__agPulseI18nFactory = (${extract(sources[0])});
window.__agPulseThemeFactory = (${extract(sources[1])});
window.__agPulseUsageFactory = (${extract(sources[3])});
(${extract(sources[2])})();
</script></body></html>`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/metrics') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(snapshot())); return; }
  if (url.pathname === '/api/preferences') {
    if (req.method === 'POST') { let b = ''; for await (const c of req) b += c; prefs = { ...prefs, ...JSON.parse(b), revision: prefs.revision + 1 }; }
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(prefs)); return;
  }
  res.setHeader('Content-Type', 'text/html;charset=utf-8');
  res.end(html);
});

await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch(process.platform === 'win32' && !process.env.CI ? { channel: 'msedge', headless: true } : { headless: true, ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : {}) });
const errors = [];

try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/');
  const s = page.locator('#ag-pulse-status-bar');
  await s.waitFor();
  await s.locator('[data-card=context]').waitFor({ state: 'visible' });
  await s.locator('#context-rounds').waitFor({ state: 'visible' });

  const chipOrder = () => s.locator('.bar > [data-card]').evaluateAll(els => els.map(e => e.dataset.card));
  const visibleChips = () => s.locator('.bar > [data-card]').evaluateAll(els => els.filter(e => !e.hidden).map(e => e.dataset.card));
  const waitForPref = async (key, value) => {
    for (let i = 0; i < 80 && prefs[key] !== value; i++) await page.waitForTimeout(25);
    assert.equal(prefs[key], value, `preference ${key} should become ${JSON.stringify(value)}`);
  };

  assert.deepEqual(await chipOrder(), ['speed', 'cache', 'quota', 'context']);
  assert.deepEqual(await visibleChips(), ['speed', 'cache', 'quota', 'context']);
  assert.equal(await s.getAttribute('data-quota-left'), null, 'quota ring stays in the right-side bar by default');
  assert.equal(await page.locator('[data-ag-pulse-quota-left]').count(), 0, 'default mount does not create the left quota host');
  assert.equal(await s.locator('.bar > [data-card=quota]').isVisible(), true, 'default quota chip remains visible in the bar');
  assert.equal(await s.locator('#context-rounds').isVisible(), true);
  assert.equal(await s.locator('[data-card=context] .context-label').isVisible(), false);

  // Verify default pill style is transparent & borderless at rest, reveals a soft borderless pill on hover, and clears when pointer leaves
  assert.equal(await s.getAttribute('data-visual-style'), 'pill');
  await page.mouse.move(4, 4);
  const idleBarBg = await s.locator('.bar').evaluate(el => getComputedStyle(el).backgroundColor);
  const idleBarBorder = await s.locator('.bar').evaluate(el => getComputedStyle(el).borderTopWidth);
  const idleBarShadow = await s.locator('.bar').evaluate(el => getComputedStyle(el).boxShadow);
  const idleBarRadius = await s.locator('.bar').evaluate(el => getComputedStyle(el).borderRadius);
  assert.equal(idleBarBg, 'rgba(0, 0, 0, 0)');
  assert.equal(idleBarBorder, '0px');
  assert.equal(idleBarShadow, 'none');
  assert.equal(idleBarRadius, '999px');
  await s.locator('.bar').hover();
  await page.waitForFunction(() => {
    const bar = document.getElementById('ag-pulse-status-bar')?.shadowRoot?.querySelector('.bar');
    return bar && getComputedStyle(bar).backgroundColor !== 'rgba(0, 0, 0, 0)';
  });
  assert.equal(await s.locator('.bar').evaluate(el => getComputedStyle(el).borderTopWidth), '0px');
  assert.equal(await s.locator('.bar').evaluate(el => getComputedStyle(el).boxShadow), 'none');
  await page.mouse.move(4, 4);
  await page.waitForFunction(() => {
    const bar = document.getElementById('ag-pulse-status-bar')?.shadowRoot?.querySelector('.bar');
    return bar && getComputedStyle(bar).backgroundColor === 'rgba(0, 0, 0, 0)';
  });

  // Open Context card: verify pill stays softly revealed while an inline card is expanded, and no migration banner exists
  await s.locator('[data-card=context]').click();
  assert.equal(await s.locator('#pill-style-tip').count(), 0, 'the pill-style migration banner is removed');
  await page.mouse.move(4, 4);
  const expandedBar = await s.locator('.bar').evaluate(el => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, borderTop: cs.borderTopWidth, shadow: cs.boxShadow };
  });
  assert.notEqual(expandedBar.bg, 'rgba(0, 0, 0, 0)');
  assert.equal(expandedBar.borderTop, '0px');
  assert.equal(expandedBar.shadow, 'none');
  const contextCardBox = await s.locator('#context-card:not([hidden])').boundingBox();
  if (contextCardBox) await page.mouse.move(contextCardBox.x + contextCardBox.width / 2, contextCardBox.y + contextCardBox.height / 2);
  try {
    await s.locator('#pulse-settings-toggle').click({ timeout: 8000 });
  } catch {
    await s.locator('#pulse-settings-toggle').evaluate(el => el.click());
  }
  await s.locator('#pulse-settings-dialog').waitFor({ state: 'visible' });
  assert.equal(await s.locator('[data-setting-key="barVisualStyle"]').isVisible(), true, 'Settings still exposes the bar style row');
  assert.equal(await s.locator('#pulse-settings-dialog').getAttribute('data-open'), 'true');
  assert.equal(await s.locator('#pulse-settings-dialog').getAttribute('aria-modal'), 'false');
  const box = await s.locator('#pulse-settings-dialog').boundingBox();
  const barBox = await s.locator('.bar').boundingBox();
  assert.ok(box && barBox && box.y + box.height <= barBox.y + 1, `settings panel (${box?.y}+${box?.height}) must stay above bar (${barBox?.y}) without covering it`);

  // Feature-toggle segments must highlight in the theme accent with a contrast-safe foreground.
  const segProbe = await s.locator('.language-button[aria-pressed="true"]').first().evaluate(el => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, fg: cs.color, label: (el.textContent || '').trim() };
  });
  assert.equal(segProbe.bg, 'rgb(227, 231, 241)', `active segment "${segProbe.label}" must fill with the soft accent tint, got ${segProbe.bg}`);
  assert.equal(segProbe.fg, 'rgb(49, 95, 196)', `active segment "${segProbe.label}" must use the readable deep-accent foreground, got ${segProbe.fg}`);

  // Verify bar stays transparent once card closes, classic stays transparent on hover, and context ring renders visibly before/during/after customization
  assert.equal(await s.getAttribute('data-visual-style'), 'pill');
  await page.mouse.move(4, 4);
  await page.waitForFunction(() => {
    const bar = document.getElementById('ag-pulse-status-bar')?.shadowRoot?.querySelector('.bar');
    return bar && getComputedStyle(bar).backgroundColor === 'rgba(0, 0, 0, 0)';
  });
  const initialCtxRingBg = await s.locator('#context-ring').evaluate(el => getComputedStyle(el).backgroundImage);
  assert.match(initialCtxRingBg, /^conic-gradient\(/);
  await s.locator('[data-bar-visual-style-choice=classic]').click();
  await page.waitForFunction(() => document.getElementById('ag-pulse-status-bar')?.getAttribute('data-visual-style') === 'classic');
  await s.locator('.bar').hover();
  assert.equal(await s.locator('.bar').evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
  assert.equal(await s.locator('.bar').evaluate(el => getComputedStyle(el).borderTopWidth), '0px');

  await s.locator('[data-bar-color-slot=speed][data-bar-color-preset="#7c3aed"]').click();
  await page.waitForFunction(() => getComputedStyle(document.getElementById('ag-pulse-status-bar')).getPropertyValue('--pulse-bar-speed') !== '');
  const customLightSpeed = await s.locator('#tps').evaluate(el => getComputedStyle(el).color);
  await s.locator('[data-bar-color-picker=token]').fill('#d97706');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('ag-pulse-status-bar')).getPropertyValue('--pulse-bar-token') !== '');
  await s.locator('[data-bar-color-slot=quota][data-bar-color-preset="#0284c7"]').click();
  await s.locator('[data-bar-color-slot=context][data-bar-color-preset="#16a34a"]').click();
  await s.locator('[data-bar-color-slot=cacheHit][data-bar-color-preset="#16a34a"]').click();
  await page.waitForFunction(() => getComputedStyle(document.getElementById('ag-pulse-status-bar')).getPropertyValue('--pulse-bar-context') !== '');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('ag-pulse-status-bar')).getPropertyValue('--pulse-bar-cacheHit') !== '');
  const customCtxRingBg = await s.locator('#context-ring').evaluate(el => getComputedStyle(el).backgroundImage);
  assert.match(customCtxRingBg, /^conic-gradient\(/);
  assert.notEqual(customCtxRingBg, initialCtxRingBg);
  await page.waitForTimeout(100);
  assert.deepEqual(prefs.barColors, { speed: '#7c3aed', token: '#d97706', quota: '#0284c7', context: '#16a34a', cacheHit: '#16a34a' });

  await s.locator('[data-theme-mode-choice=dark]').click();
  assert.equal(await s.getAttribute('data-pulse-theme'), 'dark');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('ag-pulse-status-bar')).getPropertyValue('--pulse-bar-speed') !== '');
  const customDarkSpeed = await s.locator('#tps').evaluate(el => getComputedStyle(el).color);
  assert.notEqual(customLightSpeed, customDarkSpeed);
  assert.equal(await s.locator('.bar').evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
  await page.waitForTimeout(80);
  assert.equal(prefs.themeMode, 'dark');

  await s.locator('[data-bar-color-default=speed]').click();
  await page.waitForFunction(() => getComputedStyle(document.getElementById('ag-pulse-status-bar')).getPropertyValue('--pulse-bar-speed') === '');
  await page.waitForTimeout(80);
  assert.equal(prefs.barColors.speed, undefined);
  assert.equal(s.locator('[data-cache-hit-tone-choice]').count ? await s.locator('[data-cache-hit-tone-choice]').count() : 0, 0);

  // Switch Context ring secondary label: rounds -> label -> compact -> rounds
  // and verify scrolling the inline settings modal does not jump back to the top on change
  const modalScrollBefore = await s.locator('#pulse-settings-body').evaluate(el => {
    el.scrollTop = 180;
    return el.scrollTop;
  });
  await s.locator('[data-ctx-chip-mode=label]').click();
  await s.locator('[data-card=context] .context-label').waitFor({ state: 'visible' });
  assert.equal(await s.locator('#context-rounds').isVisible(), false);
  if (modalScrollBefore > 50) {
    const modalScrollAfter = await s.locator('#pulse-settings-body').evaluate(el => el.scrollTop);
    assert.ok(modalScrollAfter > 50, `expected inline settings scrollTop to stay near ${modalScrollBefore}, got ${modalScrollAfter}`);
  }

  await s.locator('[data-ctx-chip-mode=compact]').click();
  assert.equal(await s.locator('[data-card=context] .context-label').isVisible(), false);
  assert.equal(await s.locator('#context-rounds').isVisible(), false);

  await s.locator('[data-ctx-chip-mode=rounds]').click();
  await s.locator('#context-rounds').waitFor({ state: 'visible' });

  // Move 'context' up one slot -> ['speed', 'cache', 'context', 'quota']
  await s.locator('[data-bar-row="context"] [data-bar-move="-1"]').click();
  assert.deepEqual(await chipOrder(), ['speed', 'cache', 'context', 'quota']);
  assert.deepEqual(prefs.barOrder, ['speed', 'cache', 'context', 'quota']);

  // Hide speed, cache, quota -> context stays visible and its switch becomes disabled (>= 1 guard)
  for (const id of ['speed', 'cache', 'quota']) {
    await s.locator(`[data-bar-row=${id}] .bar-switch`).click();
  }
  assert.deepEqual(await visibleChips(), ['context']);
  assert.equal(await s.locator('[data-bar-row=context] .bar-switch').isDisabled(), true);

  // Re-enable speed, then hide context -> footer migrates cleanly into #speed-card (zero lockout)
  await s.locator('[data-bar-row=speed] .bar-switch').click();
  await s.locator('[data-bar-row=context] .bar-switch').click();
  assert.deepEqual(await visibleChips(), ['speed']);
  await s.locator('#pulse-settings-close').click();
  await s.locator('[data-card=speed]').click();
  await s.locator('#speed-card #pulse-settings-toggle').waitFor({ state: 'visible' });

  // Test Back button returns directly from Settings to Context card, and click outside closes Settings
  await s.locator('#speed-card #pulse-settings-toggle').click();
  assert.equal(await s.locator('[data-setting-key="quotaMount"]').isVisible(), true, 'Settings expose the quota mount choice');
  await s.locator('[data-bar-row=quota] .bar-switch').click();
  assert.deepEqual(await visibleChips(), ['speed', 'quota']);
  await s.locator('[data-quota-mount-choice=left]').click();
  await page.waitForFunction(() => {
    const bar = document.getElementById('ag-pulse-status-bar');
    const left = document.querySelector('[data-ag-pulse-quota-left]');
    const quota = bar?.shadowRoot?.querySelector('.bar > [data-card="quota"]');
    return bar?.dataset.quotaLeft === 'true' && left && !left.hidden && quota && getComputedStyle(quota).display === 'none';
  });
  await waitForPref('quotaMount', 'left');

  await s.locator('#bar-customize-reset').click();
  await page.waitForFunction(() => {
    const bar = document.getElementById('ag-pulse-status-bar');
    const quota = bar?.shadowRoot?.querySelector('.bar > [data-card="quota"]');
    return bar?.dataset.quotaLeft !== 'true' && !document.querySelector('[data-ag-pulse-quota-left]') && quota && getComputedStyle(quota).display !== 'none';
  });
  assert.deepEqual(await chipOrder(), ['speed', 'cache', 'quota', 'context']);
  assert.deepEqual(await visibleChips(), ['speed', 'cache', 'quota', 'context']);
  assert.deepEqual(prefs.barColors, {});
  assert.equal(prefs.themeMode, 'auto');
  assert.equal(prefs.cacheHitTone, 'accent');
  await waitForPref('quotaMount', 'bar');

  await s.locator('[data-quota-mount-choice=left]').click();
  await page.waitForFunction(() => {
    const bar = document.getElementById('ag-pulse-status-bar');
    const left = document.querySelector('[data-ag-pulse-quota-left]');
    return bar?.dataset.quotaLeft === 'true' && left && !left.hidden;
  });
  assert.match(await s.locator('#context-ring').evaluate(el => getComputedStyle(el).backgroundImage), /^conic-gradient\(/);
  await page.waitForTimeout(280);
  await s.locator('#pulse-settings-back').click();
  await page.waitForTimeout(220);
  await s.locator('#context-card #pulse-settings-toggle').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await s.locator('#pulse-settings-dialog').isVisible(), false);

  // Verify quota ring card does not render a duplicate Settings button when context is visible
  await page.locator('[data-ag-pulse-quota-left] [data-card=quota]').click();
  await s.locator('#quota-card').waitFor({ state: 'visible' });
  assert.equal(await s.locator('#quota-card #quota-settings-toggle').count(), 0);
  assert.equal(await s.locator('#quota-card #pulse-settings-toggle').count(), 0);

  // Verify #cache-card inline hit-rate quick toggle stays visible and syncs bidirectionally with Settings
  await s.locator('[data-card=cache]').click();
  await s.locator('#cache-inline-hit-row').waitFor({ state: 'visible' });
  assert.equal(await s.locator('#cache-hit').isVisible(), true);
  await s.locator('#cache-card-hit-off').click();
  await page.waitForFunction(() => document.getElementById('ag-pulse-status-bar')?.getAttribute('data-inline-cache-hit') === 'false');
  assert.equal(await s.locator('#cache-hit').isVisible(), false);
  await s.locator('[data-card=context]').click();
  await s.locator('#pulse-settings-toggle').click();
  await s.locator('#pulse-settings-dialog').waitFor({ state: 'visible' });
  assert.equal(await s.locator('#pulse-settings-dialog [data-inline-cache-hit-choice=false]').getAttribute('aria-pressed'), 'true');
  await s.locator('#pulse-settings-dialog [data-inline-cache-hit-choice=true]').click();
  await page.waitForFunction(() => document.getElementById('ag-pulse-status-bar')?.getAttribute('data-inline-cache-hit') === 'true');
  assert.equal(await s.locator('#cache-hit').isVisible(), true);
  assert.equal(await s.locator('#cache-card-hit-on').getAttribute('aria-pressed'), 'true');

  // Verify switching barPlacement to topbar anchors cleanly inside .pane-titlebar before [data-testid="pane-titlebar-toolbar"]
  await s.locator('#pulse-settings-dialog [data-bar-placement-choice=topbar]').click();
  await page.waitForFunction(() => document.getElementById('ag-pulse-status-bar')?.getAttribute('data-placement') === 'topbar');
  const topbarCheck = await page.evaluate(() => {
    const bar = document.getElementById('ag-pulse-status-bar');
    const titlebar = document.querySelector('.pane-titlebar');
    const toolbar = document.querySelector('[data-testid="pane-titlebar-toolbar"]');
    const br = bar.getBoundingClientRect(), tr = toolbar.getBoundingClientRect(), pr = titlebar.getBoundingClientRect();
    const innerBar = bar.shadowRoot.querySelector('.bar');
    return {
      topbarMode: bar.dataset.topbarMode,
      inTitlebar: bar.parentElement === titlebar,
      beforeToolbar: bar.nextElementSibling === toolbar,
      barRight: br.right,
      toolbarLeft: tr.left,
      titlebarRight: pr.right,
      noDrag: bar.style.cssText.includes('no-drag'),
      clipped: innerBar.scrollWidth > innerBar.clientWidth + 1,
    };
  });
  assert.equal(topbarCheck.topbarMode, 'titlebar');
  assert.equal(topbarCheck.inTitlebar, true);
  assert.equal(topbarCheck.beforeToolbar, true);
  assert.equal(topbarCheck.noDrag, true);
  assert.equal(topbarCheck.clipped, false, 'topbar pill must never clip text');
  assert.ok(topbarCheck.barRight <= topbarCheck.toolbarLeft + 1, `topbar pill (${topbarCheck.barRight}) must sit left of native toolbar (${topbarCheck.toolbarLeft})`);
  assert.ok(topbarCheck.barRight <= topbarCheck.titlebarRight + 1, 'topbar pill must stay inside conversation pane titlebar');
  await s.locator('#pulse-settings-close').click();
  await s.locator('[data-card=context]').click();
  await s.locator('#context-card').waitFor({ state: 'visible' });
  const dropBox = await s.locator('#context-card').boundingBox();
  const topBarBox = await s.locator('.bar').boundingBox();
  assert.ok(dropBox && topBarBox && dropBox.y >= topBarBox.y + topBarBox.height, `topbar popover (${dropBox?.y}) must open below titlebar (${topBarBox?.y}+${topBarBox?.height})`);
  await s.locator('#pulse-settings-toggle').click();
  await s.locator('#pulse-settings-dialog [data-bar-placement-choice=inline]').click();
  await page.waitForFunction(() => document.getElementById('ag-pulse-status-bar')?.getAttribute('data-placement') === 'inline');
  assert.equal(await page.evaluate(() => document.getElementById('ag-pulse-status-bar')?.parentElement?.className), 'actions');

  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ barCustomizeUi: true, reorder: true, labelModes: true, keepOneGuard: true, footerMigration: true, reset: true, quotaMountToggle: true, cacheHitQuickSync: true, nativeTopbarMount: true, pageErrors: [] }));
} finally {
  await browser.close();
  server.closeAllConnections?.();
  await new Promise(r => server.close(r));
}
