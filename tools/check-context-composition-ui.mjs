// Real browser regression for issue #34 single-session context composition,
// quota/context card split, dual-mode (list/bar) toggle, lazy GetTokenBase loading,
// avg cache hit rate row, SVG trend updates, and idle DOM stability.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { trajectoryMetrics } from '../sidecars/panel/metrics.mjs';
import { compositionMetrics, tokenBaseMetrics } from '../sidecars/panel/composition.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const [i18nSrc, themeSrc, widgetSrc, surfaceSrc] = await Promise.all([
  'compat/i18n.cjs', 'compat/theme.cjs', 'compat/inline-widget.cjs', 'ide/surface.cjs',
].map(file => readFile(join(repo, file), 'utf8')));
const extract = s => s.slice(s.indexOf('module.exports = ') + 17).trim().replace(/;$/, '');
const install = `window.__agPulseSurface=(${extract(surfaceSrc)})();window.__agPulseI18nFactory=(${extract(i18nSrc)});window.__agPulseThemeFactory=(${extract(themeSrc)});(${extract(widgetSrc)})();`;

const cidA = '11111111-1111-1111-1111-111111111111';
const cidB = '22222222-2222-2222-2222-222222222222';
const tokenBase = tokenBaseMetrics({
  customizationTokenBase: {
    totalTokens: 16500,
    groups: [
      { name: 'Rules', numTokens: 6600, children: [{ name: '/repo/.rules/global.md', numTokens: 4600 }, { name: '/repo/.rules/style.md', numTokens: 2000 }] },
      { name: 'Skills', numTokens: 9300, children: [{ name: 'devflow', numTokens: 800 }, ...Array.from({ length: 34 }, (_, i) => ({ name: `skill-item-${String(i + 1).padStart(2, '0')}`, numTokens: 250 }))] },
      { name: 'Mcp Tools', numTokens: 600 },
    ],
  },
  customizationBudget: 20000,
  remainingBudget: 3500,
});
const makeSample = (id, values, markerKind = 'compaction') => {
  const steps = [{ type: 'CORTEX_STEP_TYPE_USER_INPUT', metadata: {} }];
  const generators = [];
  values.forEach((v, idx) => {
    const stepIdx = steps.length;
    steps.push({ type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', metadata: { modelUsage: { inputTokens: String(v), thinkingOutputTokens: '1200', responseOutputTokens: '800', outputTokens: '2000' } } });
    generators.push({
      stepIndices: [stepIdx],
      chatModel: {
        modelDisplayName: 'Gemini 4 Neon (High)',
        chatStartMetadata: { contextWindowMetadata: { estimatedTokensUsed: 120000, maxContextTokens: 512000 } },
        usage: { messageId: `${id}-m${idx}`, inputTokens: String(Math.round(v * 0.2)), cacheReadTokens: String(Math.round(v * 0.8)), outputTokens: '2000', responseOutputTokens: '800', thinkingOutputTokens: '1200', apiProvider: 'API_PROVIDER_GOOGLE_GEMINI' },
        streamingDuration: '2s',
      },
    });
    if (idx === 1) steps.push({ type: markerKind === 'checkpoint' ? 'CORTEX_STEP_TYPE_CHECKPOINT' : 'CORTEX_STEP_TYPE_COMPACTION', metadata: {} });
  });
  const base = trajectoryMetrics({ trajectory: { cascadeId: id, steps, generatorMetadata: generators } });
  base.transcriptStats = {
    status: 'partial', matchedSteps: steps.length, userTokens: 3000, assistantTokens: 4000,
    toolTokens: 42000, systemTokens: 1500, compactionMarkers: markerKind === 'compaction' ? 1 : 0, totalTokens: 50500,
  };
  const comp = compositionMetrics({
    context: base.context,
    steps,
    generators,
    transcript: base.transcriptStats,
  });
  return { base, comp };
};

const sampleA = makeSample(cidA, [30000, 75000, 42000, 118000], 'compaction');
const sampleB = makeSample(cidB, [95000, 80000, 60000, 35000], 'checkpoint');

const css = `body{margin:0;background:#202124;color:#eee;font:12px Arial}.panel{width:100%;box-sizing:border-box;padding:16px}.box{border-radius:16px;background:#292a2d;padding:4px}.editor{height:40px;padding:8px}.row{display:flex;align-items:center;justify-content:space-between;gap:4px;padding:2px}.native{display:flex;flex:1;min-width:0;align-items:center;gap:1px}.model-wrap{display:flex;min-width:0;gap:4px}.model{display:flex;min-width:0;align-items:center;padding:0 8px;gap:4px;height:28px}.protected{flex:none;width:28px;height:28px;border:0;color:inherit;background:transparent}.controls{display:flex;flex:none;gap:4px}.top{height:240px}`;
const html = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="script-src 'unsafe-inline'; style-src 'unsafe-inline'; require-trusted-types-for 'script'; trusted-types 'none'"><style>${css}</style></head><body><div class="antigravity-agent-side-panel panel"><div class="top"></div><div id="conversation" role="region"><div id="antigravity.agentSidePanelInputBox" class="box"><div class="editor" contenteditable="true" role="combobox"></div><div class="row"><div class="native"><button class="protected">＋</button><div class="model-wrap"><button class="model" data-testid="model-selector-trigger">Gemini 4 Neon (High)</button></div></div><div class="controls"><button class="protected">➤</button></div></div></div></div></div><script>
const box=document.getElementById('antigravity.agentSidePanelInputBox'),panel=document.querySelector('.panel');
const owner={props:{cascadeId:${JSON.stringify(cidA)}},__k:[]},vnode={type:'div',__e:box,props:{id:box.id},__:owner,__k:[]};owner.__k=[vnode];panel.__k=owner;
window.testOwner=owner;
window.testPrefs={language:'en',languageGuideDismissed:true,quotaDisplay:'both',revision:1};
window.testTokenBaseBroken=false;
window.testTokenBaseFetched=false;
window.testContextFractionOverride=null;
window.testRequests=[];
window.testHandoffPrompts=[];
const samples=${JSON.stringify({ [cidA]: sampleA, [cidB]: sampleB })};
const tokenBase=${JSON.stringify(tokenBase)};
const attach=(comp)=>{
  if(!window.testTokenBaseFetched)return comp;
  const custom=tokenBase.totalTokens,max=comp.maxTokens,used=comp.usedTokens;
  const room=Math.max(0,used-custom);
  const sum=comp.parts.reduce((n,[,v])=>n+v,0);
  const scale=sum>0?room/sum:0;
  const segs=[{id:'customization',tokens:custom,fraction:custom/max}];
  for(const [id,val] of comp.parts)if(val>0)segs.push({id,tokens:val,fraction:(val*scale)/max});
  const filled=segs.reduce((n,s)=>n+s.fraction,0);
  segs.push({id:'remaining',tokens:Math.max(0,max-used),fraction:Math.max(0,1-filled)});
  return {...comp,customization:{available:true,tokens:custom,budget:tokenBase.budget,remainingBudget:tokenBase.remainingBudget,groups:tokenBase.groups,drilldown:tokenBase.drilldown},segments:segs};
};
const windows={'5h':{remaining:0.874,available:true,resetAt:new Date(Date.now()+3600000).toISOString()},weekly:{remaining:0.399,available:true,resetAt:new Date(Date.now()+86400000).toISOString()}};
window.agPulseHost={
  getPreferences:async()=>window.testPrefs,
  setPreferences:async input=>(window.testPrefs={...window.testPrefs,...input,revision:window.testPrefs.revision+1}),
  handoffModels:async()=>({
    ok:true,
    defaultModelId:'MODEL_PLACEHOLDER_M532',
    currentModelId:'MODEL_PLACEHOLDER_M532',
    models:[
      {id:'MODEL_PLACEHOLDER_M532',label:'Gemini 4 Neon (High)',tag:'New'},
      {id:'MODEL_PLACEHOLDER_M535',label:'Gemini 4 Neon (XHigh)',tag:'New'},
      {id:'MODEL_PLACEHOLDER_M438',label:'Gemini 4 Carbon (Low)',tag:'New'},
      {id:'MODEL_PLACEHOLDER_M437',label:'Gemini 4 Carbon (Medium)',tag:'New'},
      {id:'MODEL_PLACEHOLDER_M427',label:'Gemini 4 Carbon (High)',tag:'New'},
      {id:'MODEL_PLACEHOLDER_M538',label:'Claude Opus 5.5',tag:'Paid Pro',disabled:true},
    ],
  }),
  handoffChat:async input=>{
    window.testHandoffPrompts.push(input);
    const seq=window.testHandoffPrompts.length;
    const newCid='33333333-3333-4333-8333-33333333333'+seq;
    return {ok:true,conversationId:newCid,url:'conversation://'+newCid,modelId:input?.model||'MODEL_PLACEHOLDER_M532',modelLabel:input?.model==='MODEL_PLACEHOLDER_M427'?'Gemini 4 Carbon (High)':'Gemini 4 Neon (High)'};
  },
  getMetrics:async(input={})=>{
    window.testRequests.push({conversationId:input.conversationId||null,contextDetail:input.contextDetail===true});
    if(input.contextDetail===true&&!window.testTokenBaseBroken)window.testTokenBaseFetched=true;
    const s=samples[input.conversationId];
    const baseSpeed=s?(window.testContextFractionOverride!=null?{...s.base,context:{...s.base.context,usedFraction:window.testContextFractionOverride}}:s.base):null;
    return {
      connection:'live',
      preferences:window.testPrefs,
      groups:[{id:'gemini',name:'Gemini',windows}],
      quotaUpdatedAt:'2026-11-21T08:00:00Z',
      speed:baseSpeed?{...baseSpeed,contextComposition:attach(s.comp)}:null,
    };
  },
};
${install}
</script></body></html>`;

const server = createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch(process.platform === 'win32' && !process.env.CI ? { channel: 'msedge', headless: true } : { headless: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 850 } });
  page.on('pageerror', err => errors.push(err.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => document.getElementById('ag-pulse-status-bar')?.shadowRoot?.getElementById('context-percent')?.textContent === '23%');

  // 1. Plain polls never request contextDetail; quota chip opens #quota-card without contextDetail
  await page.locator('#ag-pulse-status-bar').locator('[data-card="quota"]').click();
  await page.locator('#ag-pulse-status-bar').locator('#quota-card').waitFor({ state: 'visible' });
  const quotaOnlyCheck = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    return {
      detailCalls: window.testRequests.filter(r => r.contextDetail).length,
      quotaOpen: !sr.getElementById('quota-card').hidden,
      contextHidden: sr.getElementById('context-card').hidden,
      contextHasQuota: Boolean(sr.getElementById('context-card').querySelector('.quota-details')),
    };
  });
  assert.equal(quotaOnlyCheck.detailCalls, 0, 'Opening quota card must not trigger contextDetail:true');
  assert.equal(quotaOnlyCheck.quotaOpen, true);
  assert.equal(quotaOnlyCheck.contextHidden, true);
  assert.equal(quotaOnlyCheck.contextHasQuota, false, 'Context card must not render quota details');
  await page.keyboard.press('Escape');

  // 2. Opening context chip with broken GetTokenBase triggers contextDetail and degrades silently
  await page.evaluate(() => { window.testTokenBaseBroken = true; });
  await page.locator('#ag-pulse-status-bar').locator('[data-card="context"]').click();
  await page.locator('#ag-pulse-status-bar').locator('#context-card').waitFor({ state: 'visible' });
  await page.waitForFunction(() => window.testRequests.some(r => r.contextDetail));
  const degraded = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const rows = [...sr.querySelectorAll('#composition-list .composition-row')];
    const pcts = rows.map(r => {
      const m = r.querySelector('.composition-row-pct').textContent.match(/(\d+(?:\.\d+)?)%$/);
      return m ? parseFloat(m[1]) : 0;
    });
    const viewOrder = [...sr.querySelectorAll('[data-composition-view]')].map(b => b.dataset.compositionView);
    return {
      source: sr.getElementById('composition-source').textContent,
      trackHidden: sr.getElementById('context-track').hidden,
      pieHidden: sr.getElementById('composition-pie').hidden,
      meterHidden: sr.getElementById('composition-meter').hidden,
      listHidden: sr.getElementById('composition-list').hidden,
      legendHidden: sr.getElementById('composition-legend').hidden,
      viewOrder,
      rowLabels: rows.map(r => r.querySelector('.composition-row-label').textContent),
      descending: pcts.every((v, i) => i === 0 || pcts[i - 1] >= v),
      compactionPillText: sr.getElementById('context-compaction-pill').textContent,
      compactionPillSvg: sr.getElementById('context-compaction-pill').querySelector('svg'),
      cacheRowHidden: sr.getElementById('context-cache-row').hidden,
      cacheRate: sr.getElementById('context-cache-rate').textContent,
      markerTitle: sr.querySelector('#context-trend-svg .trend-marker-group title')?.textContent,
      pathD: sr.querySelector('#context-trend-svg .trend-line')?.getAttribute('d'),
      sample: sr.getElementById('trend-sample').textContent,
    };
  });
  assert.equal(degraded.source, 'Config — · steps + logged text');
  assert.equal(degraded.trackHidden, true, 'Plain track is hidden when composition meter is active');
  assert.deepEqual(degraded.viewOrder, ['pie', 'bar', 'list'], 'Pie button must appear first before Bar and List');
  assert.equal(degraded.pieHidden, false, 'Pie donut mode is active by default');
  assert.equal(degraded.meterHidden, true, 'Bar meter is hidden when Pie mode is active by default');
  assert.equal(degraded.listHidden, true, 'List mode is hidden when Pie mode is active by default');
  assert.equal(degraded.legendHidden, false, '2-col legend is active by default');
  assert.equal(degraded.descending, true, 'List rows must be sorted descending by share');
  assert.equal(degraded.compactionPillText, '1× compacted');
  assert.equal(degraded.compactionPillSvg, null, 'Compaction pill must be plain text with no SVG icon');
  assert.equal(degraded.cacheRowHidden, false);
  assert.equal(degraded.cacheRate, '80.0%');
  assert.equal(degraded.markerTitle, 'Compaction: 75,000 → 42,000');
  assert.equal(degraded.sample, '4 requests');
  assert.ok(degraded.pathD && degraded.pathD.startsWith('M'));

  // 3. Recover GetTokenBase -> unfolds Rules, Skills, MCP tools in list mode
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.testTokenBaseBroken = false; window.testTokenBaseFetched = true; });
  await page.waitForFunction(() => document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('composition-source').textContent.includes('16.5K'));
  await page.locator('#ag-pulse-status-bar').locator('[data-card="context"]').click();
  await page.locator('#ag-pulse-status-bar').locator('#context-card').waitFor({ state: 'visible' });
  const enrichedList = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const rows = [...sr.querySelectorAll('#composition-list .composition-row')];
    return {
      labels: rows.map(r => r.querySelector('.composition-row-label').textContent),
      skillsTitle: rows.find(r => r.querySelector('.composition-row-label').textContent === 'Skills')?.getAttribute('title'),
      meterClasses: [...sr.getElementById('composition-meter').children].map(el => el.className),
    };
  });
  assert.ok(enrichedList.labels.includes('Rules') && enrichedList.labels.includes('Skills') && enrichedList.labels.includes('MCP tools'));
  assert.match(enrichedList.skillsTitle, /^Skills: 9,300 toks .* · exact$/);
  assert.ok(enrichedList.meterClasses.includes('composition-seg-group-skills'));

  // 4. Verify default Pie donut, then toggle Bar -> Pie -> List -> Bar and verify persistence in localStorage
  assert.equal(await page.evaluate(() => localStorage.getItem('ag-pulse-composition-view')), null);
  await page.locator('#ag-pulse-status-bar').locator('[data-composition-view="bar"]').click();
  await page.locator('#ag-pulse-status-bar').locator('[data-composition-view="pie"]').click();
  await page.waitForTimeout(150);
  const pieState = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const svg = sr.getElementById('composition-pie-svg');
    const svgRect = svg?.getBoundingClientRect();
    const slices = [...sr.querySelectorAll('#composition-pie-svg .composition-pie-slice')];
    const fills = slices.map(el => getComputedStyle(el).fill);
    return {
      stored: localStorage.getItem('ag-pulse-composition-view'),
      pieHidden: sr.getElementById('composition-pie').hidden,
      meterHidden: sr.getElementById('composition-meter').hidden,
      listHidden: sr.getElementById('composition-list').hidden,
      legendHidden: sr.getElementById('composition-legend').hidden,
      svgWidth: Math.round(svgRect?.width || 0),
      svgHeight: Math.round(svgRect?.height || 0),
      hasTrackCircle: Boolean(sr.querySelector('#composition-pie-svg circle.composition-pie-track')),
      sliceCount: slices.length,
      sliceIds: slices.map(el => el.dataset.segId),
      allPathsValid: slices.every(el => /^M .+ Z$/.test(el.getAttribute('d') || '')),
      distinctFills: new Set(fills).size,
      idleReadout: sr.getElementById('composition-pie-readout').textContent,
    };
  });
  assert.equal(pieState.stored, 'pie');
  assert.equal(pieState.pieHidden, false);
  assert.equal(pieState.meterHidden, true);
  assert.equal(pieState.listHidden, true);
  assert.equal(pieState.legendHidden, false);
  assert.equal(pieState.hasTrackCircle, true, 'donut SVG must render subtle background track ring');
  assert.ok(pieState.svgWidth >= 115 && pieState.svgHeight >= 115, `pie SVG must override base 13px icon rule, got ${pieState.svgWidth}x${pieState.svgHeight}`);
  assert.ok(pieState.sliceCount >= 2 && pieState.sliceCount <= 5, `donut must stay uncluttered by grouping sub-2% tail categories, got ${pieState.sliceCount} (${JSON.stringify(pieState.sliceIds)})`);
  assert.ok(pieState.sliceIds.includes('configGroup'), `expected sub-2% categories to group into configGroup arc, got ${JSON.stringify(pieState.sliceIds)}`);
  assert.equal(pieState.allPathsValid, true);
  assert.equal(pieState.distinctFills, pieState.sliceCount, 'each donut arc must render a distinct fill color');
  assert.match(pieState.idleReadout, /23\.4%/);
  assert.match(pieState.idleReadout, /392K left/);
  await page.locator('#ag-pulse-status-bar').locator('#composition-pie-svg .composition-pie-slice').first().hover();
  const pieHoverState = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    return {
      hasHover: sr.getElementById('context-composition').classList.contains('has-hover'),
      activeSliceId: sr.querySelector('#composition-pie-svg .composition-pie-slice.is-seg-active')?.dataset.segId || null,
      activeLegendId: sr.querySelector('#composition-legend .composition-legend-item.is-seg-active')?.dataset.segId || null,
      readout: sr.getElementById('composition-pie-readout').textContent,
    };
  });
  assert.equal(pieHoverState.hasHover, true);
  assert.ok(pieHoverState.activeSliceId && pieHoverState.activeSliceId === pieHoverState.activeLegendId, 'hovering donut arc must highlight matching legend item');
  assert.notEqual(pieHoverState.readout, pieState.idleReadout, 'hovering donut arc must update center readout to active slice details');
  // Hovering a grouped tail legend item highlights the configGroup donut arc while showing that item's exact details in the center
  await page.locator('#ag-pulse-status-bar').locator('#composition-legend [data-seg-id="group-rules"]').hover();
  const tailHoverState = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    return {
      activeSliceId: sr.querySelector('#composition-pie-svg .composition-pie-slice.is-seg-active')?.dataset.segId || null,
      readout: sr.getElementById('composition-pie-readout').textContent,
    };
  });
  assert.equal(tailHoverState.activeSliceId, 'configGroup', 'hovering a sub-2% legend item must highlight the grouped donut arc');
  assert.match(tailHoverState.readout, /Rules/, 'center readout must display the hovered tail category name');

  await page.locator('#ag-pulse-status-bar').locator('[data-composition-view="list"]').click();
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => localStorage.getItem('ag-pulse-composition-view')), 'list');
  await page.locator('#ag-pulse-status-bar').locator('[data-composition-view="bar"]').click();
  await page.waitForTimeout(250);
  const barState = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const card = sr.getElementById('context-card');
    return {
      cardVisible: Boolean(card && !card.hidden && card.offsetHeight > 0),
      listHidden: sr.getElementById('composition-list').hidden,
      legendHidden: sr.getElementById('composition-legend').hidden,
      legendCount: sr.getElementById('composition-legend').children.length,
      stored: localStorage.getItem('ag-pulse-composition-view'),
    };
  });
  assert.equal(barState.cardVisible, true);
  assert.equal(barState.listHidden, true);
  assert.equal(barState.legendHidden, false);
  assert.ok(barState.legendCount >= 6);
  assert.equal(barState.stored, 'bar');
  await page.locator('#ag-pulse-status-bar').locator('[data-composition-view="list"]').click();
  assert.equal(await page.evaluate(() => localStorage.getItem('ag-pulse-composition-view')), 'list');

  // 4b. Value segmented buttons default to both and switch percent / tokens / both with persistence
  const readValueMode = () => page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const group = sr.getElementById('composition-value-toggle');
    const active = group.querySelector('[aria-pressed="true"]');
    return {
      mode: group.dataset.valueMode,
      label: active?.textContent,
      title: group.getAttribute('title'),
      aria: group.getAttribute('aria-label'),
      stored: localStorage.getItem('ag-pulse-composition-value-mode'),
      values: [...sr.querySelectorAll('#composition-list .composition-row-pct')].map(n => n.textContent),
    };
  });
  const defaultBothState = await readValueMode();
  assert.equal(defaultBothState.mode, 'both');
  assert.equal(defaultBothState.label, 'Both');
  assert.equal(defaultBothState.stored, null, 'Value mode must default to both without a stored preference');
  assert.ok(defaultBothState.title && defaultBothState.aria, 'Value toggle group must expose a tooltip and accessible label');
  assert.ok(defaultBothState.values.length >= 6 && defaultBothState.values.every(v => /^[\d.]+[KMB]? · (\d+(\.\d+)?|<0\.1)%$/.test(v)), `token + percent values expected by default, got ${JSON.stringify(defaultBothState.values)}`);
  await page.locator('#ag-pulse-status-bar').locator('[data-composition-value-mode="pct"]').click();
  const pctState = await readValueMode();
  assert.equal(pctState.mode, 'pct');
  assert.equal(pctState.label, 'Percent');
  assert.equal(pctState.stored, 'pct');
  assert.ok(pctState.values.every(v => /^(\d+(\.\d+)?|<0\.1)%$/.test(v)), `percent values expected, got ${JSON.stringify(pctState.values)}`);
  await page.locator('#ag-pulse-status-bar').locator('[data-composition-value-mode="tokens"]').click();
  const tokensState = await readValueMode();
  assert.equal(tokensState.mode, 'tokens');
  assert.equal(tokensState.label, 'Tokens');
  assert.equal(tokensState.stored, 'tokens');
  assert.ok(tokensState.values.every(v => /^[\d.]+[KMB]?$/.test(v)), `token values expected, got ${JSON.stringify(tokensState.values)}`);
  await page.locator('#ag-pulse-status-bar').locator('[data-composition-value-mode="both"]').click();
  const bothState = await readValueMode();
  assert.equal(bothState.mode, 'both');
  assert.equal(bothState.label, 'Both');
  assert.equal(bothState.stored, 'both');
  assert.deepEqual(bothState.values, defaultBothState.values);
  await page.locator('#ag-pulse-status-bar').locator('[data-composition-view="bar"]').click();
  await page.waitForTimeout(250);
  const barChips = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    return [...sr.querySelectorAll('#composition-legend .composition-legend-item')].map(n => n.textContent);
  });
  assert.ok(barChips.length >= 6 && barChips.every(c => /^.+ [\d.]+[KMB]? · (\d+|<1)%$/.test(c)), `bar legend must follow the value mode, got ${JSON.stringify(barChips)}`);
  await page.locator('#ag-pulse-status-bar').locator('[data-composition-view="list"]').click();
  await page.locator('#ag-pulse-status-bar').locator('[data-composition-value-mode="pct"]').click();
  const backState = await readValueMode();
  assert.equal(backState.mode, 'pct');
  assert.equal(backState.stored, 'pct');
  assert.deepEqual(backState.values, pctState.values, 'clicking Percent must restore the percent column');

  // 5. Steady-state idle DOM stability across a full 2.6s poll window (must be 0 mutations)
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    window.__compIdleMutations = 0;
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    window.__compObs = new MutationObserver(list => { window.__compIdleMutations += list.length; });
    window.__compObs.observe(sr, { attributes: true, childList: true, subtree: true, characterData: true });
  });
  await page.waitForTimeout(2600);
  const idleMutations = await page.evaluate(() => { window.__compObs.disconnect(); return window.__compIdleMutations; });
  assert.equal(idleMutations, 0, 'steady-state polling must emit zero idle DOM mutations');

  // 6. Switching conversations with identical point count updates SVG trend path & marker kind
  await page.evaluate(nextId => { window.testOwner.props.cascadeId = nextId; }, cidB);
  await page.waitForFunction(() => document.getElementById('ag-pulse-status-bar').shadowRoot.querySelector('#context-trend-svg .trend-marker-group title')?.textContent.includes('Checkpoint'));
  const switched = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    return {
      pathD: sr.querySelector('#context-trend-svg .trend-line')?.getAttribute('d'),
      markerTitle: sr.querySelector('#context-trend-svg .trend-marker-group title')?.textContent,
    };
  });
  assert.notEqual(switched.pathD, degraded.pathD, 'trend SVG path must re-render when point values change with same length');
  assert.equal(switched.markerTitle, 'Checkpoint: 80,000 → 60,000');

  // 7. Language switching translates group labels, toggle pills, cache row, and marker title
  await page.locator('#ag-pulse-status-bar').locator('[data-card="context"]').click();
  await page.locator('#ag-pulse-status-bar').locator('#card-language-zh').click();
  await page.waitForFunction(() => document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('composition-source').textContent.includes('步级桶 + 日志估算'));
  const zhCheck = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const labels = [...sr.querySelectorAll('#composition-list .composition-row-label')].map(n => n.textContent);
    return {
      source: sr.getElementById('composition-source').textContent,
      labels,
      viewBtnList: sr.querySelector('[data-composition-view="list"]').textContent,
      viewBtnBar: sr.querySelector('[data-composition-view="bar"]').textContent,
      viewBtnPie: sr.querySelector('[data-composition-view="pie"]').textContent,
      valueBtn: sr.querySelector('[data-composition-value-mode="pct"]').textContent,
      cacheLabel: sr.querySelector('#context-cache-row span').textContent,
      markerTitle: sr.querySelector('#context-trend-svg .trend-marker-group title')?.textContent,
    };
  });
  assert.equal(zhCheck.source, '配置 16.5K · 步级桶 + 日志估算');
  assert.ok(zhCheck.labels.includes('规则') && zhCheck.labels.includes('技能') && zhCheck.labels.includes('MCP 工具'));
  assert.equal(zhCheck.viewBtnList, '清单');
  assert.equal(zhCheck.viewBtnBar, '条形');
  assert.equal(zhCheck.viewBtnPie, '饼图');
  assert.equal(zhCheck.valueBtn, '百分比');
  assert.equal(zhCheck.cacheLabel, '平均缓存命中率');
  assert.equal(zhCheck.markerTitle, '检查点: 80,000 → 60,000');

  // Verify zh-CN plain-text compaction badge without SVG icon on cidA
  await page.evaluate(nextId => { window.testOwner.props.cascadeId = nextId; }, cidA);
  await page.waitForFunction(() => document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('context-compaction-pill').textContent === '压缩 1 次');
  const zhCompaction = await page.evaluate(() => {
    const pill = document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('context-compaction-pill');
    return { text: pill.textContent, hasSvg: Boolean(pill.querySelector('svg')) };
  });
  assert.equal(zhCompaction.text, '压缩 1 次');
  assert.equal(zhCompaction.hasSvg, false);

  // 7b. Hovering a drilldown-capable category shows the scrollable item popover (#204)
  await page.locator('#ag-pulse-status-bar').locator('[data-card="context"]').click();
  await page.locator('#ag-pulse-status-bar').locator('[data-composition-view="bar"]').click();
  const inlineDrillTarget = page.locator('#ag-pulse-status-bar').locator('#composition-legend [data-drilldown-id="rules"]');
  assert.equal(await inlineDrillTarget.count(), 1, 'Rules legend item exposes hover drilldown');
  assert.equal(await inlineDrillTarget.locator('.has-drilldown').count(), 1);
  await inlineDrillTarget.hover();
  const inlinePopover = page.locator('#ag-pulse-status-bar').locator('#composition-drilldown-popover');
  await inlinePopover.waitFor({ state: 'visible' });
  const inlinePopText = await inlinePopover.textContent();
  assert.match(inlinePopText, /global\.md/);
  assert.match(inlinePopText, /style\.md/);
  // Verify drilldown popover renders above Top-Layer #context-card (never occluded even over left/right columns)
  const popTopLayer = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const pop = sr.getElementById('composition-drilldown-popover');
    const r = pop.getBoundingClientRect();
    const hitLeft = sr.elementFromPoint(r.left + 12, r.top + 12);
    const hitCenter = sr.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      popoverAttr: pop.getAttribute('popover'),
      popoverOpen: pop.matches(':popover-open'),
      leftCoveredByPop: Boolean(hitLeft && (hitLeft === pop || pop.contains(hitLeft))),
      centerCoveredByPop: Boolean(hitCenter && (hitCenter === pop || pop.contains(hitCenter))),
    };
  });
  assert.deepEqual(popTopLayer, { popoverAttr: 'manual', popoverOpen: true, leftCoveredByPop: true, centerCoveredByPop: true }, 'drilldown popover must stack above Top-Layer context card');
  // Verify Skills item also reveals unoccluded above #context-card
  const skillsDrillTarget = page.locator('#ag-pulse-status-bar').locator('#composition-legend [data-drilldown-id="skills"]');
  await page.mouse.move(4, 4);
  await inlinePopover.waitFor({ state: 'hidden' });
  await page.locator('#ag-pulse-status-bar').locator('[data-card="context"]').click();
  await skillsDrillTarget.hover();
  await page.waitForFunction(() => document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('composition-drilldown-popover')?.dataset.activeId === 'skills');
  const skillsHitOk = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const pop = sr.getElementById('composition-drilldown-popover');
    const r = pop.getBoundingClientRect();
    const hit = sr.elementFromPoint(r.left + 12, r.top + 12);
    const list = pop.querySelector('.comp-pop-list');
    const rowHeights = [...pop.querySelectorAll('.comp-pop-row')].map(el => Math.round(el.getBoundingClientRect().height));
    return {
      hitOk: Boolean(hit && (hit === pop || pop.contains(hit))),
      listDisplay: list ? getComputedStyle(list).display : '',
      rowCount: rowHeights.length,
      minRowHeight: rowHeights.length ? Math.min(...rowHeights) : 0,
      scrollable: Boolean(list && list.scrollHeight > list.clientHeight + 100),
    };
  });
  assert.equal(skillsHitOk.hitOk, true, 'skills drilldown popover must stay unoccluded above context card');
  assert.equal(skillsHitOk.listDisplay, 'flex', 'drilldown list must use flex column so long lists scroll without squashing rows');
  assert.ok(skillsHitOk.rowCount >= 35, `expected >=35 skill drilldown rows, got ${skillsHitOk.rowCount}`);
  assert.equal(skillsHitOk.scrollable, true, 'long skill drilldown list must scroll inside popover');
  assert.ok(skillsHitOk.minRowHeight >= 22, `drilldown rows must keep >=22px height without vertical clipping, got ${skillsHitOk.minRowHeight}px`);
  await page.keyboard.press('Escape');
  await inlinePopover.waitFor({ state: 'hidden' });

  // 7c. Handoff and bundled agy-handoff skill both default off (opt-in); enabling Handoff shows button & opens goal + model popover (#214)
  await page.locator('#ag-pulse-status-bar').locator('[data-card="context"]').click();
  const handoffBtn = page.locator('#ag-pulse-status-bar').locator('#context-handoff-btn');
  assert.equal(await handoffBtn.isVisible(), false, 'inline handoff button must default hidden (opt-in)');
  await page.locator('#ag-pulse-status-bar').locator('#pulse-settings-toggle').click();
  assert.equal(await page.locator('#ag-pulse-status-bar').locator('[data-handoff-choice="false"]').getAttribute('aria-pressed'), 'true', 'handoff must default to off (opt-in)');
  assert.equal(await page.locator('#ag-pulse-status-bar').locator('[data-handoff-skill-choice="false"]').getAttribute('aria-pressed'), 'true', 'bundled agy-handoff skill must default to disabled (0-skill install)');
  await page.locator('#ag-pulse-status-bar').locator('[data-handoff-choice="true"]').click();
  await page.locator('#ag-pulse-status-bar').locator('#pulse-settings-close').click();
  await page.locator('#ag-pulse-status-bar').locator('[data-card="context"]').click();
  await handoffBtn.waitFor({ state: 'visible' });
  await handoffBtn.click();
  const handoffPop = page.locator('#ag-pulse-status-bar').locator('#handoff-popover');
  await handoffPop.waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => window.testHandoffPrompts.length), 0, 'opening goal popover must not spawn before Send click');
  const hpBox = await handoffPop.boundingBox();
  const barRect = await page.locator('#ag-pulse-status-bar').locator('.bar').boundingBox();
  assert.ok(hpBox && barRect && hpBox.y + hpBox.height <= barRect.y + 1, 'handoff goal popover must stay above bar without covering it');
  await page.waitForFunction(() => (document.getElementById('ag-pulse-status-bar').shadowRoot.getElementById('handoff-model-menu')?.querySelectorAll('button.handoff-model-option')?.length || 0) === 2);
  // Blank input + clicking Send defaults goal to 继续 and renders Open/Copy actions without touching current editor
  await page.locator('#ag-pulse-status-bar').locator('#handoff-send-btn').click();
  await page.waitForFunction(() => window.testHandoffPrompts.length === 1);
  const firstCall = await page.evaluate(() => window.testHandoffPrompts[0]);
  assert.equal(firstCall.conversationId, cidA);
  assert.equal(firstCall.goal, '继续');
  assert.equal(firstCall.model, 'MODEL_PLACEHOLDER_M532');
  assert.equal(firstCall.locale, 'zh-CN');
  await page.locator('#ag-pulse-status-bar').locator('#handoff-open-btn').waitFor({ state: 'visible' });
  await page.locator('#ag-pulse-status-bar').locator('#handoff-copy-link-btn').waitFor({ state: 'visible' });
  const editorAfterSpawn = await page.evaluate(() => document.querySelector('[contenteditable="true"]')?.textContent || '');
  assert.equal(editorAfterSpawn, '', 'direct new-session handoff must never inject text into current composer');
  // Verify "Open session" clicks the inner React Router <a href="/c/<cid>"> rather than the dead outer [data-cascade-id] div
  await page.evaluate(() => {
    window.testNavClicks = [];
    const newCid = '33333333-3333-4333-8333-333333333331';
    const row = document.createElement('div');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', newCid);
    row.addEventListener('click', e => { if (e.target === row) window.testNavClicks.push('outer-div'); });
    const link = document.createElement('a');
    link.setAttribute('href', `/c/${newCid}`);
    link.textContent = 'Spawned Session';
    link.addEventListener('click', e => { e.preventDefault(); window.testNavClicks.push(`anchor:${newCid}`); });
    row.append(link);
    document.body.append(row);
  });
  await page.locator('#ag-pulse-status-bar').locator('#handoff-open-btn').click();
  await handoffPop.waitFor({ state: 'hidden' });
  const navClicks = await page.evaluate(() => window.testNavClicks);
  assert.deepEqual(navClicks, ['anchor:33333333-3333-4333-8333-333333333331'], 'Open session must click inner <a href="/c/<cid>"> instead of outer data-cascade-id div');
  // Re-open handoff popover for 2-level cascading model picker check
  await page.locator('#ag-pulse-status-bar').locator('[data-card="context"]').click();
  await handoffBtn.click();
  await handoffPop.waitFor({ state: 'visible' });
  // Open 2-level cascading model menu (never native <select>), hover Gemini 4 Carbon -> pick High in submenu + custom goal + Enter
  assert.equal(await page.evaluate(() => Boolean(document.getElementById('ag-pulse-status-bar').shadowRoot.querySelector('#handoff-popover select'))), false, 'handoff model picker must use custom menu instead of native select');
  await page.locator('#ag-pulse-status-bar').locator('#handoff-model-trigger').click();
  const modelMenu = page.locator('#ag-pulse-status-bar').locator('#handoff-model-menu');
  await modelMenu.waitFor({ state: 'visible' });
  const menuTopLayer = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const menu = sr.getElementById('handoff-model-menu');
    const r = menu.getBoundingClientRect();
    const hit = sr.elementFromPoint(r.left + 12, r.top + 12);
    const opusHidden = !sr.querySelector('#handoff-model-menu [data-family-key="claude opus 5.5"]');
    return { popoverOpen: menu.matches(':popover-open'), unoccluded: Boolean(hit && (hit === menu || menu.contains(hit))), opusHidden };
  });
  assert.deepEqual(menuTopLayer, { popoverOpen: true, unoccluded: true, opusHidden: true }, 'custom cascading model menu must stack in Top Layer and hide disabled Paid Pro models');
  await modelMenu.locator('[data-family-key="gemini 4 carbon"]').hover();
  const modelSubmenu = page.locator('#ag-pulse-status-bar').locator('#handoff-model-submenu');
  await modelSubmenu.waitFor({ state: 'visible' });
  const submenuTiers = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const sub = sr.getElementById('handoff-model-submenu');
    const r = sub.getBoundingClientRect();
    const hit = sr.elementFromPoint(r.left + 12, r.top + 12);
    return {
      popoverOpen: sub.matches(':popover-open'),
      unoccluded: Boolean(hit && (hit === sub || sub.contains(hit))),
      tiers: [...sub.querySelectorAll('.handoff-model-opt-label')].map(n => n.textContent),
    };
  });
  assert.deepEqual(submenuTiers, { popoverOpen: true, unoccluded: true, tiers: ['Low', 'Medium', 'High'] }, 'thinking effort submenu must be ordered Low -> Medium -> High and unoccluded');
  await modelSubmenu.locator('[data-model-id="MODEL_PLACEHOLDER_M427"]').click();
  await modelMenu.waitFor({ state: 'hidden' });
  await modelSubmenu.waitFor({ state: 'hidden' });
  const goalInput = page.locator('#ag-pulse-status-bar').locator('#handoff-goal-input');
  await goalInput.fill('只验证 /Users/alice/repo 发布清单 token=sk-secret1234567890');
  await goalInput.press('Enter');
  await page.waitForFunction(() => window.testHandoffPrompts.length === 2);
  const secondCall = await page.evaluate(() => window.testHandoffPrompts[1]);
  assert.equal(secondCall.model, 'MODEL_PLACEHOLDER_M427');
  assert.equal(secondCall.goal, '只验证 ~/repo 发布清单 token=[REDACTED]');
  await page.locator('#ag-pulse-status-bar').locator('#handoff-pop-close').click();
  await handoffPop.waitFor({ state: 'hidden' });

  // 7d. Bundled agy-handoff skill defaults off (opt-in) and is decoupled from the Handoff button; disabling handoff hides the button (#214)
  await page.locator('#ag-pulse-status-bar').locator('[data-card="context"]').click();
  await page.locator('#ag-pulse-status-bar').locator('#pulse-settings-toggle').click();
  assert.equal(await page.locator('#ag-pulse-status-bar').locator('[data-handoff-skill-choice="false"]').getAttribute('aria-pressed'), 'true', 'bundled agy-handoff skill must default to disabled (0-skill install)');
  await page.locator('#ag-pulse-status-bar').locator('[data-handoff-skill-choice="true"]').click();
  await page.locator('#ag-pulse-status-bar').locator('[data-handoff-skill-choice="false"]').click();
  await page.locator('#ag-pulse-status-bar').locator('#pulse-settings-close').click();
  await page.locator('#ag-pulse-status-bar').locator('[data-card="context"]').click();
  assert.equal(await handoffBtn.isVisible(), true, 'inline handoff button must keep working standalone when bundled skill is disabled');
  await page.locator('#ag-pulse-status-bar').locator('#pulse-settings-toggle').click();
  await page.locator('#ag-pulse-status-bar').locator('[data-handoff-choice="false"]').click();
  await page.locator('#ag-pulse-status-bar').locator('#pulse-settings-close').click();
  await page.locator('#ag-pulse-status-bar').locator('[data-card="context"]').click();
  assert.equal(await handoffBtn.isVisible(), false, 'disabling handoff must hide inline handoff button');
  await page.locator('#ag-pulse-status-bar').locator('#pulse-settings-toggle').click();
  await page.locator('#ag-pulse-status-bar').locator('[data-handoff-choice="true"]').click();
  await page.locator('#ag-pulse-status-bar').locator('#pulse-settings-close').click();

  // 7e. 80% waterline bubble appears when >=80% and its Settings shortcut opens & highlights handoff row
  await page.evaluate(() => { window.testContextFractionOverride = 0.85; });
  const wlTip = page.locator('#ag-pulse-status-bar').locator('#context-waterline-tip');
  await wlTip.waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('#ag-pulse-status-bar').locator('#waterline-settings-btn').click();
  await wlTip.waitFor({ state: 'hidden' });
  const highlighted = await page.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    return {
      settingsOpen: sr.getElementById('pulse-settings-dialog')?.getAttribute('data-open'),
      highlighted: sr.querySelector('[data-setting-key="handoff"]')?.getAttribute('data-highlighted'),
      skillHighlighted: sr.querySelector('[data-setting-key="handoffSkill"]')?.getAttribute('data-highlighted'),
    };
  });
  assert.deepEqual(highlighted, { settingsOpen: 'true', highlighted: 'true', skillHighlighted: 'true' });
  await page.evaluate(() => { window.testContextFractionOverride = null; });
  await page.locator('#ag-pulse-status-bar').locator('#pulse-settings-close').click();

  // 8. Composition segment colors stay distinct per category in both themes (#196)
  const SEG_CLASSES = { chat: ['chatMessages', 'user'], tool: ['tools', 'tool'], system: ['systemPrompt', 'system'], rules: ['rules', 'customization', 'group-rules'], skills: ['skills', 'group-skills'], subagents: ['subagents', 'group-subagents'], plugins: ['plugins'], mcp: ['mcpTools', 'group-mcp'], thinking: ['thinking'], reply: ['reply'], assistant: ['assistant'], other: ['other'] };
  const SEG_SETS = { host: ['chat', 'tool', 'system', 'rules', 'skills', 'subagents', 'plugins', 'mcp'], steps: ['chat', 'tool', 'system', 'rules', 'skills', 'subagents', 'mcp', 'thinking', 'reply', 'other'] };
  const toRgb = color => {
    const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
    if (hex) return [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16));
    const nums = color.match(/[\d.]+/g);
    assert.ok(nums && nums.length >= 3, `unparsed color: ${color}`);
    return nums.slice(0, 3).map(Number);
  };
  const oklab = ([r, g, b]) => {
    const lin = c => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const l = Math.cbrt(0.4122214708 * lin(r) + 0.5363325363 * lin(g) + 0.0514459929 * lin(b));
    const m = Math.cbrt(0.2119034982 * lin(r) + 0.6806995451 * lin(g) + 0.1073969566 * lin(b));
    const s = Math.cbrt(0.0883024619 * lin(r) + 0.2817188376 * lin(g) + 0.6299787005 * lin(b));
    return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
  };
  const minDistance = (colors, cats) => {
    let min = Infinity;
    for (let i = 0; i < cats.length; i++) for (let j = i + 1; j < cats.length; j++) {
      const a = oklab(toRgb(colors[cats[i]])), b = oklab(toRgb(colors[cats[j]]));
      min = Math.min(min, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
    }
    return min;
  };
  const cardColors = await page.evaluate(classes => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const out = {};
    for (const list of Object.values(classes)) for (const cls of list) {
      const probe = document.createElement('i');
      probe.className = `composition-seg-${cls}`;
      sr.append(probe);
      out[cls] = getComputedStyle(probe).backgroundColor;
      probe.remove();
    }
    return out;
  }, SEG_CLASSES);
  for (const [key, list] of Object.entries(SEG_CLASSES)) for (const cls of list) {
    assert.equal(cardColors[cls], cardColors[list[0]], `${cls} must reuse the ${key} color`);
  }
  const cardByCategory = Object.fromEntries(Object.entries(SEG_CLASSES).map(([key, list]) => [key, cardColors[list[0]]]));
  const themeColors = await page.evaluate(keys => {
    const theme = window.__agPulseThemeFactory();
    const out = {};
    for (const mode of ['dark', 'light']) {
      const host = document.createElement('div');
      document.body.append(host);
      const ctrl = theme.attach(host, { embedded: false });
      ctrl.setThemeMode(mode);
      const style = getComputedStyle(host);
      out[mode] = Object.fromEntries(keys.map(key => [key, style.getPropertyValue(`--pulse-seg-${key}`).trim()]));
      ctrl.dispose();
      host.remove();
    }
    return out;
  }, Object.keys(SEG_CLASSES));
  for (const [name, cats] of Object.entries(SEG_SETS)) {
    const cardDistance = minDistance(cardByCategory, cats);
    assert.ok(cardDistance >= 0.05, `card ${name} colors must stay distinct (min OKLab distance ${cardDistance.toFixed(3)})`);
    for (const mode of ['dark', 'light']) {
      const distance = minDistance(themeColors[mode], cats);
      assert.ok(distance >= 0.05, `${mode} ${name} palette must stay distinct (min OKLab distance ${distance.toFixed(3)})`);
    }
  }
  for (const [key, color] of Object.entries(cardByCategory)) {
    assert.deepEqual(toRgb(color), toRgb(themeColors.dark[key]), `card ${key} color must come from the dark palette`);
  }

  assert.deepEqual(errors, [], 'Trusted Types CSP must produce zero page errors');
  console.log(JSON.stringify({ ok: true, idleMutations, zhLabels: zhCheck.labels, markerTitle: zhCheck.markerTitle, pageErrors: errors }));
} finally {
  await browser.close();
  server.close();
}
