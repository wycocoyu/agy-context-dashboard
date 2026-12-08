// Real Chromium regression for side-panel theme presets, lightweight wallpaper
// backdrop (dark frosted glass vs light porcelain veil), custom image upload/delete,
// WCAG AA >= 4.5 contrast across all presets, and zero truncation in the popover.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { PreferencesStore } from '../compat/preferences.mjs';
import { WallpaperStore } from '../sidecars/panel/wallpaper-store.mjs';
import { panelAppSource, panelPageSource } from '../sidecars/panel/panel-source.mjs';
import { trajectoryMetrics } from '../sidecars/panel/metrics.mjs';
import { compositionMetrics, hostContextMetrics, attachHostContextUsage } from '../sidecars/panel/composition.mjs';

const root = new URL('..', import.meta.url);
const read = rel => readFile(new URL(rel, root), 'utf8');
const require = createRequire(import.meta.url);
const theme = require('../compat/theme.cjs')();

const css = await read('sidecars/panel/styles.css');
const tempDir = await mkdtemp(join(tmpdir(), 'ag-pulse-appearance-ui-'));
const prefs = new PreferencesStore({ file: join(tempDir, 'preferences.json') });
const wpStore = new WallpaperStore({ dir: tempDir });

const hostUsage = hostContextMetrics({
  contextWindowUsage: {
    estimatedTokensUsed: 375900,
    maxContextTokens: 512000,
    tokenGroups: [
      { name: 'Chat Messages', type: 'TOKEN_TYPE_CHAT_MESSAGES', numTokens: 336900 },
      { name: 'Tools', type: 'TOKEN_TYPE_TOOLS', numTokens: 12300 },
      { name: 'Rules', type: 'TOKEN_TYPE_RULES', numTokens: 5200 },
      { name: 'Skills', type: 'TOKEN_TYPE_SKILLS', numTokens: 5100 },
      { name: 'System Prompt', type: 'TOKEN_TYPE_SYSTEM_PROMPT', numTokens: 5100 },
      { name: 'Subagents', type: 'TOKEN_TYPE_SUBAGENTS', numTokens: 4600 },
      { name: 'Plugins', type: 'TOKEN_TYPE_PLUGINS', numTokens: 3600 },
      { name: 'Mcp Tools', type: 'TOKEN_TYPE_MCP_TOOLS', numTokens: 3100 },
    ],
  },
});

const cid = '11111111-1111-1111-1111-111111111111';
const steps = [
  { type: 'CORTEX_STEP_TYPE_USER_INPUT', metadata: {} },
  { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', metadata: { modelUsage: { inputTokens: '375900', thinkingOutputTokens: '900', responseOutputTokens: '1200', outputTokens: '2100' } } },
];
const generators = [{
  stepIndices: [1],
  chatModel: {
    modelDisplayName: 'Gemini 3.1 Pro',
    streamingDuration: '2s',
    timeToFirstToken: '0.4s',
    usage: { messageId: `${cid}-1`, inputTokens: '37590', cacheReadTokens: '338310', outputTokens: '2100', responseOutputTokens: '1200', thinkingOutputTokens: '900', apiProvider: 'API_PROVIDER_GOOGLE_GEMINI' },
    chatStartMetadata: { contextWindowMetadata: { estimatedTokensUsed: 375900, maxContextTokens: 512000 } },
  },
}];
const speedBase = trajectoryMetrics({ trajectory: { cascadeId: cid, steps, generatorMetadata: generators } });
speedBase.contextComposition = attachHostContextUsage(
  compositionMetrics({ context: speedBase.context, steps, generators }),
  hostUsage
);

const sampleMetrics = async () => ({
  connection: 'live',
  serverTime: new Date().toISOString(),
  preferences: await prefs.snapshot(),
  theme: {},
  groups: [
    {
      id: 'gemini',
      name: 'Gemini',
      windows: {
        '5h': { available: true, remaining: 0.83, resetAt: new Date(Date.now() + 7200e3).toISOString() },
        weekly: { available: true, remaining: 0.64, resetAt: new Date(Date.now() + 345600e3).toISOString() },
      },
    },
  ],
  speed: speedBase,
  usage: { scope: 'local', todayTokens: 1840000, weekTokens: 14200000, monthTokens: 48600000, totalTokens: 124000000 },
});

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(panelPageSource()); return; }
  if (url.pathname === '/styles.css') { res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' }); res.end(css); return; }
  if (url.pathname === '/theme.css') { res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' }); res.end(theme.css(':root')); return; }
  if (url.pathname === '/app.js') { res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' }); res.end(panelAppSource()); return; }
  if (url.pathname === '/preload.js') { res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' }); res.end(''); return; }
  if (url.pathname === '/api/metrics') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(await sampleMetrics()));
    return;
  }
  if (url.pathname === '/api/preferences') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    if (req.method === 'GET') { res.end(JSON.stringify(await prefs.snapshot())); return; }
    let body = '';
    for await (const c of req) body += c;
    res.end(JSON.stringify(await prefs.set(JSON.parse(body))));
    return;
  }
  if (url.pathname === '/api/wallpaper') {
    if (req.method === 'GET') {
      const item = await wpStore.read();
      if (!item) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end('{"error":"none"}'); return; }
      res.writeHead(200, { 'Content-Type': item.mime, 'X-Content-Type-Options': 'nosniff' });
      res.end(item.buffer);
      return;
    }
    if (req.method === 'POST') {
      let body = '';
      for await (const c of req) body += c;
      const data = JSON.parse(body || '{}');
      if (data.action === 'upload') {
        const stored = await wpStore.saveFromBase64(data.dataBase64);
        const cur = (await prefs.get()).panelWallpaper || {};
        const saved = await prefs.set({
          panelWallpaper: { type: 'custom', scrim: cur.scrim ?? 68, blur: cur.blur ?? 4, cardOpacity: cur.cardOpacity ?? 82, rev: stored.rev },
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, ...stored, preferences: saved }));
        return;
      }
      if (data.action === 'delete') {
        await wpStore.remove();
        const cur = (await prefs.get()).panelWallpaper || {};
        const saved = await prefs.set({
          panelWallpaper: { type: 'none', scrim: cur.scrim ?? 68, blur: cur.blur ?? 4, cardOpacity: cur.cardOpacity ?? 82, rev: 0 },
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, preferences: saved }));
        return;
      }
    }
  }
  res.writeHead(404); res.end();
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();

try {
  const page = await browser.newPage({ viewport: { width: 420, height: 740 }, deviceScaleFactor: 2 });
  const pageErrors = [];
  page.on('pageerror', err => pageErrors.push(String(err)));

  await page.goto(baseUrl);
  await page.waitForSelector('#panel-appearance-toggle');
  await page.waitForFunction(() => /^\d+%$/.test((document.querySelector('#strip-context')?.textContent || '').trim()), null, { timeout: 10000 });

  // Switch to context tab + pie view so we verify donut + wallpaper together
  await page.click('#context-tab');
  await page.click('#comp-view-pie');
  await page.waitForSelector('#panel-composition-pie-svg .composition-pie-slice');

  // 1. Default baseline: flat, wallpaper off, zero backdrop-filter, plain text Theme button
  const baseline = await page.evaluate(() => ({
    wp: document.documentElement.dataset.pulseWallpaper,
    cardBlur: getComputedStyle(document.querySelector('#context-card')).backdropFilter,
    btnText: document.querySelector('#panel-appearance-toggle')?.textContent?.trim(),
    btnHasSvg: Boolean(document.querySelector('#panel-appearance-toggle svg')),
  }));
  assert.equal(baseline.wp, 'off');
  assert.equal(baseline.cardBlur, 'none');
  assert.equal(baseline.btnText, 'Theme');
  assert.equal(baseline.btnHasSvg, false);

  // 2. Open popover, verify all 6 presets fit cleanly without text truncation
  await page.click('#panel-appearance-toggle');
  await page.waitForSelector('#panel-appearance-popover:not([hidden])');
  const truncated = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#panel-appearance-popover .ap-chip > span'))
      .filter(s => s.scrollWidth > s.clientWidth)
      .map(s => s.textContent)
  );
  assert.deepEqual(truncated, []);

  // Helper to verify WCAG AA >= 4.5 contrast on active preset
  const measureMinContrast = () => page.evaluate(() => {
    const rootStyle = getComputedStyle(document.documentElement);
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const rgb = token => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = rootStyle.getPropertyValue(`--pulse-${token}`).trim();
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3));
    };
    const lum = c => c.map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
      .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    let min = Infinity;
    for (const fg of ['foreground', 'chip', 'muted', 'subtle', 'label', 'control-text', 'emphasis']) {
      for (const bg of ['background', 'card', 'control']) {
        min = Math.min(min, ratio(rgb(fg), rgb(bg)));
      }
    }
    return +min.toFixed(2);
  });

  // 3. Test all 5 non-host presets pass WCAG AA >= 4.5
  const contrastMap = {};
  for (const id of ['tokyo-night', 'catppuccin', 'nord', 'warm-paper', 'matcha']) {
    await page.click(`[data-panel-theme-choice="${id}"]`);
    await page.waitForFunction(expected => document.documentElement.dataset.pulsePanelTheme === expected, id);
    const min = await measureMinContrast();
    contrastMap[id] = min;
    assert.ok(min >= 4.5, `Preset ${id} contrast ${min} < 4.5`);
  }

  // 4. Dark preset (Tokyo Night) + Aurora wallpaper -> frosted dark glass + isolation: isolate
  await page.click('[data-panel-theme-choice="tokyo-night"]');
  await page.click('[data-panel-wallpaper-choice="aurora"]');
  await page.waitForFunction(() => document.documentElement.dataset.pulseWallpaper === 'on');
  const darkWpState = await page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('#context-card'));
    return {
      theme: document.documentElement.dataset.pulseTheme,
      blur: cs.backdropFilter,
      isolation: cs.isolation,
      bgImage: document.querySelector('#panel-wp-image').style.backgroundImage,
    };
  });
  assert.equal(darkWpState.theme, 'dark');
  assert.ok(darkWpState.blur.includes('blur('));
  assert.equal(darkWpState.isolation, 'isolate');
  assert.ok(darkWpState.bgImage.includes('radial-gradient'));

  if (process.env.CAPTURE_DIR) {
    await page.click('#panel-appearance-close');
    await page.screenshot({ path: join(process.env.CAPTURE_DIR, 'prod-panel-tokyo-aurora.png') });
    await page.click('#panel-appearance-toggle');
  }

  // 5. Light preset (Warm Paper) + Paper Grain tile -> porcelain veil, NO card backdrop-filter (Windows tile guard)
  await page.click('[data-panel-theme-choice="warm-paper"]');
  await page.click('[data-panel-wallpaper-choice="paper-grain"]');
  await page.waitForFunction(() => document.querySelector('#panel-wp-image')?.dataset.wpTile === 'true');
  const lightWpState = await page.evaluate(() => ({
    theme: document.documentElement.dataset.pulseTheme,
    blur: getComputedStyle(document.querySelector('#context-card')).backdropFilter,
    tile: document.querySelector('#panel-wp-image').dataset.wpTile,
  }));
  assert.equal(lightWpState.theme, 'light');
  assert.equal(lightWpState.blur, 'none');
  assert.equal(lightWpState.tile, 'true');

  if (process.env.CAPTURE_DIR) {
    await page.screenshot({ path: join(process.env.CAPTURE_DIR, 'prod-panel-paper-grain-pop.png') });
  }

  // 6. Upload custom PNG via file input -> served by /api/wallpaper -> remove cleanly
  const tinyPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVR4nGP4z8DAwMAAABQBAf9y2q5MAAAAAElFTkSuQmCC';
  await page.setInputFiles('#panel-wp-file', {
    name: 'desk.png',
    mimeType: 'image/png',
    buffer: Buffer.from(tinyPngBase64, 'base64'),
  });
  await page.waitForFunction(() =>
    (document.querySelector('#panel-wp-image')?.style.backgroundImage || '').includes('/api/wallpaper?v=')
  );
  const fetchStatus = await page.evaluate(async () => {
    const m = /url\("?([^")]+)"?\)/.exec(document.querySelector('#panel-wp-image').style.backgroundImage);
    const res = await fetch(m[1]);
    return { status: res.status, ct: res.headers.get('content-type') };
  });
  assert.equal(fetchStatus.status, 200);
  assert.ok(/^image\/(webp|png)$/.test(fetchStatus.ct), `Unexpected content-type ${fetchStatus.ct}`);

  await page.click('#panel-wp-remove-btn');
  await page.waitForFunction(() => document.documentElement.dataset.pulseWallpaper === 'off');

  // 7. Reset back to host default
  await page.click('#panel-wp-reset-btn');
  await page.waitForFunction(() => !document.documentElement.dataset.pulsePanelTheme);

  assert.deepEqual(pageErrors, []);
  console.log(JSON.stringify({ ok: true, contrastMap, fetchStatus, pageErrors }));
} finally {
  await browser.close();
  server.close();
  await rm(tempDir, { recursive: true, force: true });
}
