// Real browser regression for Side Panel Issue #34 P1-Panel/P2/P3 and Issue #29 Phase 2:
// - 8-category host composition bar & list view toggle
// - Interactive GetTokenBase drilldown (Rules / Skills / nested MCP tools)
// - Trend Total vs Delta toggle + compaction reclaimed markers
// - Lazy On-Demand Session Audit (Files, Commands, Steps + filters + jump-to-step)
// - Lazy Cross-Session Insights tab (KPIs, 7d bars, heatmap toggle, distributions, session jump)
// - Trilingual switching (en / zh-CN / zh-TW) & zero Trusted Types CSP errors
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { panelAppSource, panelPageSource } from '../sidecars/panel/panel-source.mjs';
import { trajectoryMetrics } from '../sidecars/panel/metrics.mjs';
import { compositionMetrics, tokenBaseMetrics, hostContextMetrics, attachTokenBase, attachHostContextUsage } from '../sidecars/panel/composition.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const createTheme = createRequire(import.meta.url)('../compat/theme.cjs');
const cidA = '11111111-1111-1111-1111-111111111111';
const cidB = '22222222-2222-2222-2222-222222222222';

const tokenBase = tokenBaseMetrics({
  customizationTokenBase: {
    totalTokens: 16489,
    groups: [
      { name: 'Rules', type: 'TOKEN_TYPE_RULES', numTokens: 6642, children: [{ name: '/Users/mac/.gemini/AGENTS.md', numTokens: 2767 }, { name: '/Users/mac/.gemini/config/rules/team-resident.md', numTokens: 3875 }] },
      { name: 'Skills', type: 'TOKEN_TYPE_SKILLS', numTokens: 9347, children: [
        { name: 'tabbit', numTokens: 210 },
        { name: 'team-github-bilingual', numTokens: 185 },
        { name: 'lark-drive', numTokens: 170 },
        { name: 'lark-wiki', numTokens: 160 },
        { name: 'openviking-skills', numTokens: 150 },
        { name: 'ov-kanban', numTokens: 140 },
        { name: 'team-retro', numTokens: 130 },
        { name: 'team-orca-collab', numTokens: 120 },
      ] },
      { name: 'Subagents', type: 'TOKEN_TYPE_SUBAGENTS', numTokens: 340, children: [{ name: 'research', numTokens: 120 }] },
      { name: 'Mcp Tools', type: 'TOKEN_TYPE_MCP_TOOLS', numTokens: 160, children: [{ name: 'openviking', numTokens: 102, children: [{ name: 'find', numTokens: 2 }, { name: 'remember', numTokens: 4 }] }] },
    ],
  },
  customizationBudget: 20000,
  remainingBudget: 10153,
  rulesBudget: 20000,
  remainingRulesBudget: 13358,
});

const hostUsage = hostContextMetrics({
  contextWindowUsage: {
    estimatedTokensUsed: 120000,
    maxContextTokens: 512000,
    tokenGroups: [
      { name: 'System Prompt', type: 'TOKEN_TYPE_SYSTEM_PROMPT', numTokens: 5200 },
      { name: 'Mcp Tools', type: 'TOKEN_TYPE_MCP_TOOLS', numTokens: 160 },
      { name: 'Subagents', type: 'TOKEN_TYPE_SUBAGENTS', numTokens: 340 },
      { name: 'Skills', type: 'TOKEN_TYPE_SKILLS', numTokens: 9347 },
      { name: 'Plugins', type: 'TOKEN_TYPE_PLUGINS', numTokens: 1400 },
      { name: 'Rules', type: 'TOKEN_TYPE_RULES', numTokens: 6642 },
      { name: 'Tools', type: 'TOKEN_TYPE_TOOLS', numTokens: 7400 },
      { name: 'Chat Messages', type: 'TOKEN_TYPE_CHAT_MESSAGES', numTokens: 89511 },
    ],
  },
});

const makeSession = (id, modelName, vals) => {
  const steps = [{ type: 'CORTEX_STEP_TYPE_USER_INPUT', metadata: {} }];
  const generators = [];
  vals.forEach((v, idx) => {
    const idxStep = steps.length;
    steps.push({ type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', metadata: { modelUsage: { inputTokens: String(v), thinkingOutputTokens: '900', responseOutputTokens: '300', outputTokens: '1200' } } });
    generators.push({
      stepIndices: [idxStep],
      chatModel: {
        modelDisplayName: modelName,
        streamingDuration: '2s',
        timeToFirstToken: '0.5s',
        usage: { messageId: `${id}-${idx}`, inputTokens: String(Math.round(v * 0.2)), cacheReadTokens: String(Math.round(v * 0.8)), outputTokens: '1200', responseOutputTokens: '300', thinkingOutputTokens: '900', apiProvider: 'API_PROVIDER_GOOGLE_GEMINI' },
        chatStartMetadata: { contextWindowMetadata: { estimatedTokensUsed: 120000, maxContextTokens: 512000 } },
      },
    });
    if (idx === 1) steps.push({ type: 'CORTEX_STEP_TYPE_COMPACTION', metadata: {} });
  });
  const base = trajectoryMetrics({ trajectory: { cascadeId: id, steps, generatorMetadata: generators } });
  const comp = compositionMetrics({
    context: base.context,
    steps,
    generators,
    transcript: { status: 'ready', matchedSteps: steps.length, userTokens: 2500, assistantTokens: 4800, toolTokens: 35000, systemTokens: 1200, totalTokens: 43500, compactionMarkers: 1 },
  });
  return {
    ...base,
    estimatedCost: { totalUsd: 0.42, hasPriced: true, complete: true, estimated: true },
    contextComposition: comp,
  };
};

const sessions = {
  [cidA]: makeSession(cidA, 'Gemini 4 Neon (High)', [40000, 120000, 35000, 75000]),
  [cidB]: makeSession(cidB, 'Claude Sonnet 4.6 (Thinking)', [25000, 65000, 90000]),
};

const auditById = {
  [cidA]: {
    version: 1,
    conversationId: cidA,
    totalSteps: 5,
    totalFiles: 2,
    totalCommands: 1,
    spikeCount: 1,
    counts: { user: 1, thinking: 1, tools: 3, answer: 1, compactions: 1 },
    truncated: false,
    files: [
      { path: '/repo/sidecars/panel/legacy.js', name: 'legacy.js', ops: ['read', 'edit'], reads: 3, edits: 6, writes: 0, searches: 0, thrashing: true, additions: 40, deletions: 28, stepIndices: [4], lastStepIndex: 1 },
      { path: '/repo/sidecars/panel/app.js', name: 'app.js', ops: ['read', 'edit'], reads: 1, edits: 1, writes: 0, searches: 0, thrashing: false, additions: 14, deletions: 3, stepIndices: [1, 2], lastStepIndex: 2 },
    ],
    commands: [{ stepIndex: 3, command: 'npm test', cwd: '/repo', exitCode: 0, shell: 'zsh', durationMs: 1250, outputTokens: 16400, status: 'DONE' }],
    steps: [
      { index: 0, type: 'USER_INPUT', categories: ['user'], model: null, contextDeltaTokens: 400, deltaEstimated: true, label: 'User message' },
      { index: 1, type: 'PLANNER_RESPONSE', categories: ['thinking', 'tools', 'answer'], model: 'Gemini 4 Neon (High)', thinkingTokens: 900, responseTokens: 300, contextDeltaTokens: 40000, deltaEstimated: false, label: 'Tools: read_file' },
      { index: 2, type: 'CODE_ACTION', categories: ['tools'], model: 'Gemini 4 Neon (High)', contextDeltaTokens: 800, deltaEstimated: true, label: 'edit: app.js' },
      { index: 3, type: 'RUN_COMMAND', categories: ['tools'], model: 'Gemini 4 Neon (High)', contextDeltaTokens: 250, deltaEstimated: true, label: '$ npm test' },
      { index: 4, type: 'PLANNER_RESPONSE', categories: ['tools', 'spikes'], model: 'Gemini 4 Hydrogen (High)', contextDeltaTokens: 5000, deltaEstimated: false, label: 'Tools: run_command', spike: { kind: 'cache-miss', cause: 'model-switch', uncachedTokens: 180000, fromModel: 'Gemini 4 Neon (High)', toModel: 'Gemini 4 Hydrogen (High)' } },
    ],
  },
  [cidB]: {
    version: 1,
    conversationId: cidB,
    totalSteps: 2,
    totalFiles: 1,
    totalCommands: 0,
    counts: { user: 1, thinking: 1, tools: 1, answer: 1, compactions: 0 },
    truncated: false,
    files: [{ path: '/repo/sidecars/panel/store.mjs', name: 'store.mjs', ops: ['read'], reads: 1, edits: 0, writes: 0, searches: 0, additions: 0, deletions: 0, stepIndices: [1], lastStepIndex: 1 }],
    commands: [],
    steps: [
      { index: 0, type: 'USER_INPUT', categories: ['user'], model: null, contextDeltaTokens: 300, deltaEstimated: true, label: 'User message' },
      { index: 1, type: 'PLANNER_RESPONSE', categories: ['thinking', 'tools', 'answer'], model: 'Claude Sonnet 4.6 (Thinking)', thinkingTokens: 500, responseTokens: 200, contextDeltaTokens: 25000, deltaEstimated: false, label: 'read: store.mjs' },
    ],
  },
};

const insightsPayload = {
  version: 1,
  today: '2026-11-21',
  timeZone: 'Asia/Shanghai',
  accountCredits: { planName: 'Pro', tierName: 'Google AI Ultra', availablePromptCredits: 500, monthlyPromptCredits: 50000, availableFlowCredits: 100, monthlyFlowCredits: 150000 },
  kpis: {
    totalSessions: 2, activeSessions: 1, archivedSessions: 1,
    totalTokens: 540000, uncachedTokens: 108000, cacheReadTokens: 432000, cacheWriteTokens: 0, outputTokens: 8400,
    totalRounds: 9, totalModelCalls: 7, totalToolCalls: 14, totalActiveMs: 92000,
    avgCacheHitRate: 0.8, estimatedCostUsd: 1.28, pricedSessions: 2, totalSessionsForPricing: 2,
  },
  last7Days: Array.from({ length: 7 }, (_, i) => ({
    date: `2026-11-${String(15 + i).padStart(2, '0')}`,
    sessions: i === 6 ? 2 : 1,
    totalTokens: (i + 1) * 50000,
    estimatedCostUsd: (i + 1) * 0.15,
  })),
  heatmap: Array.from({ length: 112 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 7, 3 + i));
    return {
      date: d.toISOString().slice(0, 10),
      sessions: i >= 109 ? (i === 111 ? 3 : 2) : (i % 17 === 0 ? 1 : 0),
      tokens: i >= 109 ? (i - 108) * 60000 : (i % 17 === 0 ? 25000 : 0),
    };
  }),
  composition: { uncached: 108000, cacheRead: 432000, cacheWrite: 0, output: 8400 },
  distributions: {
    projects: [{ name: 'agy-context-dashboard', sessions: 2, tokens: 540000 }],
    skills: [{ name: 'tabbit', count: 4, sessions: 2 }],
    tools: [{ name: 'read_file', count: 8 }, { name: 'run_command', count: 6 }],
    commands: [{ name: 'npm', count: 4 }, { name: 'git', count: 2 }],
    models: [],
  },
  totalMatchingSessions: 2,
  sessions: [
    { id: cidA, title: 'Session Alpha', project: 'agy-context-dashboard', model: 'Gemini 4 Neon (High)', status: 'IDLE', archived: false, rounds: 5, steps: 20, totalTokens: 320000, currentContextTokens: 120000, cacheHitRate: 0.8, estimatedCostUsd: 0.42, activeDates: ['2026-11-22'] },
    { id: cidB, title: 'Session Beta', project: 'agy-context-dashboard', model: 'Claude Sonnet 4.6', status: 'ARCHIVED', archived: true, rounds: 4, steps: 15, totalTokens: 220000, currentContextTokens: 90000, cacheHitRate: 0.8, estimatedCostUsd: 0.86, activeDates: ['2026-11-20'] },
  ],
  cacheInfo: { totalScanned: 2, parsedNow: 0, cacheHits: 2, scanMs: 12, shardCount: 64 },
};

let prefs = { language: 'en', revision: 1 };
const calls = { metrics: [], audit: [], insights: [], requestLogs: [] };
const requestLogsFixture = [
  {
    id: 'req-01',
    at: Date.parse('2026-12-04T08:26:23Z'),
    timeBasis: 'request-start',
    conversationId: cidB,
    sessionTitle: 'Refactor panel metrics',
    model: 'Gemini 4 Carbon (High)',
    role: 'main',
    uncached: 5644,
    cacheRead: 470000,
    cacheWrite: 0,
    inputTokens: 475644,
    output: 692,
    responseOutput: 212,
    thinkingOutput: 480,
    totalTokens: 476336,
    cacheHitRate: 470000 / 475644,
    duration: 5.58,
    ttft: 9.9,
    tps: 124.0,
    rawDecodeTps: 124.0,
    e2eTps: 44.7,
    rateStatus: 'ok',
    rateReasons: [],
    estimatedCostUsd: 0.1304,
    costBreakdown: { inputUsd: 0.011288, cacheReadUsd: 0.094, cacheWriteUsd: 0, outputUsd: 0.008304, rateKey: 'gemini-4-carbon' },
    priced: true,
    stepIndex: 2,
    partial: false,
  },
  {
    id: 'req-02',
    at: Date.parse('2026-12-04T08:26:12Z'),
    timeBasis: 'request-start',
    conversationId: cidA,
    sessionTitle: 'Current active session',
    model: 'Gemini 4 Neon (XHigh)',
    role: 'worker',
    uncached: 5717,
    cacheRead: 163000,
    cacheWrite: 0,
    inputTokens: 168717,
    output: 22,
    responseOutput: 22,
    thinkingOutput: 0,
    totalTokens: 168739,
    cacheHitRate: 163000 / 168717,
    duration: 0.32,
    ttft: 5.7,
    tps: null,
    rawDecodeTps: 68.8,
    e2eTps: null,
    rateStatus: 'short',
    rateReasons: ['short-duration', 'small-output'],
    estimatedCostUsd: 0.0485,
    costBreakdown: { inputUsd: 0.011434, cacheReadUsd: 0.0326, cacheWriteUsd: 0, outputUsd: 0.000264, rateKey: 'gemini-4-neon' },
    priced: true,
    stepIndex: 1,
    partial: false,
  },
  {
    id: 'req-03',
    at: Date.parse('2026-12-04T08:20:00Z'),
    timeBasis: 'planner-created',
    conversationId: cidA,
    sessionTitle: 'Current active session',
    model: 'gpt-6.2-astra',
    role: 'main',
    uncached: 1255,
    cacheRead: 409000,
    cacheWrite: 0,
    inputTokens: 410255,
    output: 467,
    responseOutput: null,
    thinkingOutput: null,
    totalTokens: 410722,
    cacheHitRate: 409000 / 410255,
    duration: null,
    ttft: null,
    tps: null,
    rawDecodeTps: null,
    e2eTps: null,
    rateStatus: 'unavailable',
    rateReasons: [],
    estimatedCostUsd: null,
    costBreakdown: null,
    priced: false,
    stepIndex: null,
    partial: false,
  },
];
const usagePayloadLocal = {
  scope: 'local',
  accountKey: 'acct-1',
  accountAvailable: true,
  today: '2026-11-22',
  timeZone: 'Asia/Shanghai',
  firstDate: '2026-11-01',
  todayTokens: 480000,
  weekTokens: 960000,
  monthTokens: 1850000,
  totalTokens: 1850000,
  requests: 142,
  models: ['gemini-4-hydrogen-xhigh', 'claude-sonnet-4-6'],
  days: [
    {
      date: '2026-11-22',
      models: {
        'gemini-4-hydrogen-xhigh': { total: 320000, requests: 28, uncached: 40000, cacheRead: 270000, cacheWrite: 0, output: 10000 },
        'claude-sonnet-4-6': { total: 160000, requests: 14, uncached: 20000, cacheRead: 130000, cacheWrite: 5000, output: 5000 },
      },
    },
    {
      date: '2026-11-21',
      models: {
        'gemini-4-hydrogen-xhigh': { total: 480000, requests: 40, uncached: 60000, cacheRead: 405000, cacheWrite: 0, output: 15000 },
        'claude-sonnet-4-6': { total: 890000, requests: 60, uncached: 90000, cacheRead: 760000, cacheWrite: 20000, output: 20000 },
      },
    },
  ],
};
const usagePayloadAccount = {
  scope: 'account',
  accountKey: 'acct-1',
  accountAvailable: true,
  today: '2026-11-22',
  timeZone: 'Asia/Shanghai',
  firstDate: '2026-11-01',
  todayTokens: 320000,
  weekTokens: 640000,
  monthTokens: 1200000,
  totalTokens: 1200000,
  requests: 90,
  models: ['gemini-4-hydrogen-xhigh'],
  days: [
    {
      date: '2026-11-22',
      models: {
        'gemini-4-hydrogen-xhigh': { total: 320000, requests: 28, uncached: 40000, cacheRead: 270000, cacheWrite: 0, output: 10000 },
      },
    },
    {
      date: '2026-11-21',
      models: {
        'gemini-4-hydrogen-xhigh': { total: 880000, requests: 62, uncached: 80000, cacheRead: 775000, cacheWrite: 0, output: 25000 },
      },
    },
  ],
};
const windows = {
  '5h': { available: true, remaining: 0.85, resetAt: new Date(Date.now() + 3600000).toISOString() },
  weekly: { available: true, remaining: 0.72, resetAt: new Date(Date.now() + 86400000).toISOString() },
};

const html = panelPageSource().replace(
  '<head>',
  `<head><meta http-equiv="Content-Security-Policy" content="script-src 'self' 'unsafe-inline'; style-src 'self'; require-trusted-types-for 'script'; trusted-types 'none'">`,
);
const appJs = panelAppSource();
const stylesCss = await readFile(join(repo, 'sidecars/panel/styles.css'), 'utf8');
const themeCss = createTheme().css(':root');

const [i18nSrc, themeSrc, widgetSrc, surfaceSrc] = await Promise.all([
  'compat/i18n.cjs', 'compat/theme.cjs', 'compat/inline-widget.cjs', 'ide/surface.cjs',
].map(file => readFile(join(repo, file), 'utf8')));
const extract = s => s.slice(s.indexOf('module.exports = ') + 17).trim().replace(/;$/, '');
const inlineBundle = `window.__agPulseSurface=(${extract(surfaceSrc)})();window.__agPulseI18nFactory=(${extract(i18nSrc)});window.__agPulseThemeFactory=(${extract(themeSrc)});(${extract(widgetSrc)})();`;
const inlineHostHtml = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; require-trusted-types-for 'script'; trusted-types 'none'"><style>body{margin:0;background:#202124;color:#eee;font:12px Arial}.panel{width:100%;box-sizing:border-box;padding:16px}.box{border-radius:16px;background:#292a2d;padding:4px}.editor{height:40px;padding:8px}.row{display:flex;align-items:center;justify-content:space-between;gap:4px;padding:2px}.native{display:flex;flex:1;min-width:0;align-items:center;gap:1px}.model-wrap{display:flex;min-width:0;gap:4px}.model{display:flex;min-width:0;align-items:center;padding:0 8px;gap:4px;height:28px}.protected{flex:none;width:28px;height:28px;border:0;color:inherit;background:transparent}.controls{display:flex;flex:none;gap:4px}.top{height:240px}</style></head><body><div class="antigravity-agent-side-panel panel"><div class="top"></div><div id="conversation" role="region"><div id="antigravity.agentSidePanelInputBox" class="box"><div class="editor" contenteditable="true" role="combobox"></div><div class="row"><div class="native"><button class="protected">＋</button><div class="model-wrap"><button class="model" data-testid="model-selector-trigger">Gemini 4 Neon (High)</button></div></div><div class="controls"><button class="protected">➤</button></div></div></div></div></div><script>
const box=document.getElementById('antigravity.agentSidePanelInputBox'),panel=document.querySelector('.panel');
const owner={props:{cascadeId:${JSON.stringify(cidA)}},__k:[]},vnode={type:'div',__e:box,props:{id:box.id},__:owner,__k:[]};owner.__k=[vnode];panel.__k=owner;
window.agPulseHost={
  getPreferences:async()=>({language:'en',languageGuideDismissed:true,quotaDisplay:'both',revision:1}),
  setPreferences:async input=>({language:'en',languageGuideDismissed:true,quotaDisplay:'both',...input,revision:2}),
  getMetrics:async()=>window.__inlineHostMetrics,
};
</script><script defer src="/inline-bundle.js"></script></body></html>`;

let forceDegradedCidB = false;
let omitUsage = false;
let tokenBaseOverride = null;

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); return; }
  if (url.pathname === '/host-nav-embed') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(`<!doctype html><html><body style="margin:0"><iframe id="dash-frame" src="/?hostNav=1&conversationId=${cidA}" style="width:900px;height:720px;border:0"></iframe><script>window.__hostNavEvents=[];window.addEventListener("message",e=>{if(e?.data?.type==="ag-pulse-navigate-conversation")window.__hostNavEvents.push(e.data.conversationId);});</script></body></html>`);
    return;
  }
  if (url.pathname === '/inline-host') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(inlineHostHtml); return; }
  if (url.pathname === '/inline-bundle.js') { res.setHeader('Content-Type', 'application/javascript'); res.end(inlineBundle); return; }
  if (url.pathname === '/styles.css') { res.setHeader('Content-Type', 'text/css'); res.end(stylesCss); return; }
  if (url.pathname === '/theme.css') { res.setHeader('Content-Type', 'text/css'); res.end(themeCss); return; }
  if (url.pathname === '/app.js') { res.setHeader('Content-Type', 'application/javascript'); res.end(appJs); return; }
  if (url.pathname === '/preload.js') { res.setHeader('Content-Type', 'application/javascript'); res.end(''); return; }
  if (url.pathname === '/api/preferences') {
    if (req.method === 'POST') {
      let body = ''; for await (const c of req) body += c;
      prefs = { ...prefs, ...JSON.parse(body), revision: prefs.revision + 1 };
    }
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(prefs)); return;
  }
  if (url.pathname === '/api/metrics') {
    const cid = url.searchParams.get('conversationId') || cidA;
    const contextDetail = url.searchParams.get('contextDetail') === '1';
    const usageSync = url.searchParams.get('usageSync') === '1';
    const usageOnly = url.searchParams.get('usageOnly') === '1';
    const requestedScope = url.searchParams.get('usageScope') || prefs.usageScope || 'local';
    calls.metrics.push({ cid, contextDetail, usageSync, usageOnly, usageScope: requestedScope });
    const usagePayload = omitUsage ? null : (requestedScope === 'account' ? usagePayloadAccount : usagePayloadLocal);
    if (usageOnly) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        connection: 'live',
        groups: [{ id: 'gemini', name: 'Gemini', windows }],
        speed: null,
        usage: usagePayload,
        preferences: prefs,
      }));
      return;
    }
    if (forceDegradedCidB && cid === cidB) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        connection: 'live',
        serverTime: new Date().toISOString(),
        quotaUpdatedAt: new Date().toISOString(),
        groups: [{ id: 'gemini', name: 'Gemini', windows }],
        accountCredits: insightsPayload.accountCredits,
        preferences: prefs,
        speed: null,
        usage: usagePayload,
        sessionError: '会话暂时没有可用统计',
      }));
      return;
    }
    let speed = sessions[cid] || sessions[cidA];
    if (contextDetail) {
      const tb = tokenBaseOverride !== null ? { ...tokenBase, ...tokenBaseOverride } : tokenBase;
      speed = { ...speed, contextComposition: attachHostContextUsage(attachTokenBase(speed.contextComposition, tb), hostUsage) };
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      connection: 'live',
      serverTime: new Date().toISOString(),
      quotaUpdatedAt: new Date().toISOString(),
      groups: [{ id: 'gemini', name: 'Gemini', windows }],
      accountCredits: insightsPayload.accountCredits,
      preferences: prefs,
      conversationTitle: cid === cidB ? 'Background worker session' : 'Current active session',
      speed,
      usage: usagePayload,
      ...(url.searchParams.get('includeLiveSessions') === '1' ? {
        runningSessions: [
          { id: cidA, title: 'Current active session', durationSec: 180, stepCount: 5, tps: 88.2, contextPercent: 24, activity: { kind: 'thinking', detail: 'Active turn' } },
          { id: cidB, title: 'Background worker session', durationSec: 95, stepCount: 3, tps: 71.4, contextPercent: 18, activity: { kind: 'command', detail: 'npm test' } },
        ],
      } : {}),
    }));
    return;
  }
  if (url.pathname === '/api/session-audit') {
    const cid = url.searchParams.get('conversationId') || cidA;
    calls.audit.push({ cid });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(auditById[cid] || auditById[cidA]));
    return;
  }
  if (url.pathname === '/api/insights') {
    const status = url.searchParams.get('status') || 'all';
    const sort = url.searchParams.get('sort') || 'recent';
    const date = url.searchParams.get('date') || '';
    calls.insights.push({ status, sort, date });
    let filtered = status === 'archived' ? insightsPayload.sessions.filter(s => s.archived) : insightsPayload.sessions;
    if (date) filtered = filtered.filter(s => Array.isArray(s.activeDates) && s.activeDates.includes(date));
    const manySessions = sort === 'tokens' && !date && status === 'all'
      ? Array.from({ length: 15 }, (_, idx) => ({
          ...insightsPayload.sessions[idx % insightsPayload.sessions.length],
          id: `${idx.toString().padStart(8, '0')}-1111-1111-1111-111111111111`,
          title: `Paged Session ${idx + 1}`,
        }))
      : null;
    const total = manySessions ? manySessions.length : (sort === 'cost' && !date ? 201 : filtered.length);
    const rows = manySessions || (sort === 'cost' && !date ? filtered.slice(0, 1) : filtered);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ...insightsPayload, sessions: rows, totalMatchingSessions: total }));
    return;
  }
  if (url.pathname === '/api/request-logs') {
    const scope = url.searchParams.get('scope') || 'session';
    const model = url.searchParams.get('model') || '';
    const role = url.searchParams.get('role') || 'all';
    const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1);
    const pageSize = Math.max(10, Math.min(100, Number.parseInt(url.searchParams.get('pageSize') || '50', 10) || 50));
    const cid = url.searchParams.get('conversationId') || cidA;
    calls.requestLogs.push({ scope, model, role, page, pageSize, cid });
    const baseList = scope === 'local'
      ? [
          ...requestLogsFixture,
          ...Array.from({ length: 52 }, (_, idx) => ({
            ...requestLogsFixture[idx % 2],
            id: `req-local-${idx + 4}`,
            at: Date.parse('2026-12-04T08:19:00Z') - idx * 5000,
          })),
        ]
      : requestLogsFixture;
    const models = [...new Set(baseList.map(r => r.model))].sort();
    const filtered = baseList.filter(r => {
      if (model && r.model !== model) return false;
      if (role === 'main' && r.role !== 'main') return false;
      if (role === 'worker' && r.role !== 'worker') return false;
      return true;
    });
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      version: 1,
      scope,
      accountAvailable: true,
      conversationId: scope === 'session' ? cid : null,
      page: safePage,
      pageSize,
      total,
      totalPages,
      models,
      items: filtered.slice(start, start + pageSize),
      unreadableFiles: 0,
    }));
    return;
  }
  res.writeHead(404); res.end();
});

await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const launchOpts = process.env.PLAYWRIGHT_CHANNEL
  ? { channel: process.env.PLAYWRIGHT_CHANNEL, headless: true }
  : process.platform === 'win32' && !process.env.CI ? { channel: 'msedge', headless: true } : { headless: true };
const browser = await chromium.launch(launchOpts);
const errors = [];

try {
  const page = await browser.newPage({ viewport: { width: 460, height: 700 } });
  page.on('pageerror', err => errors.push(err.message));
  await page.goto(base + '/');
  await page.locator('#strip-tps').waitFor();

  // 1. Plain poll on Speed tab never triggers contextDetail, audit, or insights
  assert.equal(calls.metrics.some(c => c.contextDetail), false);
  assert.equal(calls.audit.length, 0);
  assert.equal(calls.insights.length, 0);
  assert.equal(await page.locator('#account-credits-badge').textContent(), '500P · 100F');

  // 2. Open Context tab -> 8-category breakdown + Bar/List toggle + GetTokenBase drilldown + Trend Total/Delta
  await page.locator('#context-tab').click();
  await page.locator('#panel-context-composition').waitFor({ state: 'visible' });
  await page.locator('#panel-composition-source').filter({ hasText: 'host 8-category' }).waitFor();
  assert.equal(await page.locator('#panel-composition-meter i').count(), 9); // 8 categories + remaining
  assert.equal(await page.locator('#panel-composition-pie').isVisible(), true);

  await page.locator('#comp-view-list').click();
  assert.equal(await page.locator('#panel-composition-legend').evaluate(el => el.classList.contains('is-list')), true);
  assert.match(await page.locator('#panel-composition-legend').textContent(), /System prompt.*exact/);

  await page.locator('#token-base-toggle').click();
  await page.locator('#token-base-tree').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#token-base-toggle-label').textContent(), 'Rules & skills config');
  assert.equal(await page.locator('#token-base-toggle-summary').getAttribute('data-level'), null);
  assert.equal(await page.locator('#token-base-tree .is-danger').count(), 0);
  const normalTone = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--pulse-accent)';
    document.body.append(probe);
    const accent = getComputedStyle(probe).color;
    probe.remove();
    return {
      accent,
      summary: getComputedStyle(document.getElementById('token-base-toggle-summary')).color,
      budget: getComputedStyle(document.querySelector('#token-base-tree .drilldown-budget-pct')).color,
    };
  });
  assert.equal(normalTone.summary, normalTone.accent);
  assert.equal(normalTone.budget, normalTone.accent);
  assert.equal(await page.locator('#token-base-tree .drilldown-budget-card').count(), 2);
  const firstRule = await page.locator('#token-base-tree .drilldown-item').first().evaluate(el => ({
    name: el.querySelector('.drilldown-item-name')?.textContent,
    sub: el.querySelector('.drilldown-item-sub')?.textContent,
    title: el.getAttribute('title'),
  }));
  assert.deepEqual(firstRule, { name: 'team-resident.md', sub: '~/.gemini/config/rules', title: '/Users/mac/.gemini/config/rules/team-resident.md' });
  await page.locator('.drilldown-group-btn', { hasText: 'Skills' }).click();
  const skillsBlock = page.locator('#token-base-tree .drilldown-group').filter({ hasText: 'Skills' });
  assert.equal(await skillsBlock.locator('.drilldown-item').count(), 6);
  assert.equal(await skillsBlock.locator('.drilldown-more-btn').textContent(), 'Show 2 more');
  await skillsBlock.locator('.drilldown-more-btn').focus();
  await page.keyboard.press('Enter');
  assert.equal(await skillsBlock.locator('.drilldown-item').count(), 8);
  assert.equal(await skillsBlock.locator('.drilldown-more-btn').textContent(), 'Show less');
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('drilldown-more-btn')), true);
  await skillsBlock.locator('.drilldown-more-btn').click();
  assert.equal(await skillsBlock.locator('.drilldown-item').count(), 6);
  await page.locator('.drilldown-group-btn', { hasText: 'MCP tools' }).click();
  await page.locator('.drilldown-group-btn', { hasText: 'openviking' }).click();
  assert.match(await page.locator('#token-base-tree').textContent(), /remember/);

  await page.locator('#trend-mode-delta').click();
  assert.ok(await page.locator('#panel-trend-svg .trend-bar-neg').count() >= 1);
  assert.match(await page.locator('#panel-trend-markers').textContent(), /Compaction: 120K → 35K/);
  assert.match((await page.locator('#panel-trend-markers .trend-marker-badge').first().getAttribute('title')) || '', /\(-85K reclaimed\)/);

  // 3. On-Demand Session Audit (Files -> step jump, Commands, Steps + filters)
  assert.equal(calls.audit.length, 0);
  await page.locator('#context-audit-toggle').click();
  await page.locator('#panel-audit-section').waitFor({ state: 'visible' });
  await page.locator('#audit-pane-files .audit-row').first().waitFor();
  assert.equal(calls.audit.length, 1);
  const firstAuditFileText = await page.locator('#audit-pane-files .audit-row').first().textContent();
  assert.match(firstAuditFileText, /legacy\.js.*High churn.*Read ×3.*Edit ×6/);
  assert.match(await page.locator('#audit-pane-files').textContent(), /app\.js.*Read ×1.*Edit ×1.*\+14.*-3/);

  await page.locator('#audit-tab-commands').click();
  await page.locator('#audit-pane-commands .audit-row').first().waitFor();
  assert.match(await page.locator('#audit-pane-commands').textContent(), /npm test.*exit 0/);
  assert.match(await page.locator('#audit-pane-commands .audit-row.is-warn .audit-badge.is-warn').textContent(), /~16\.4K/);

  await page.locator('#audit-tab-files').click();
  await page.setViewportSize({ width: 460, height: 340 });
  await page.locator('.audit-step-link', { hasText: 'S2' }).click();
  await page.locator('#audit-pane-steps').waitFor({ state: 'visible' });
  const auditJump = await page.locator('#audit-steps-list [data-step-index="2"]').evaluate(el => {
    const row = el.getBoundingClientRect(), head = document.getElementById('panel-sticky-head').getBoundingClientRect();
    const pane = document.getElementById('audit-pane-steps');
    return { highlighted: el.classList.contains('is-highlighted'), top: row.top, bottom: row.bottom, stickyBottom: head.bottom,
      viewportBottom: document.documentElement.clientHeight, documentScroll: document.scrollingElement.scrollTop, paneOverflow: getComputedStyle(pane).overflowY };
  });
  assert.equal(auditJump.highlighted, true);
  assert.equal(auditJump.paneOverflow, 'visible');
  assert.ok(auditJump.documentScroll > 0 && auditJump.top >= auditJump.stickyBottom - 1 && auditJump.bottom <= auditJump.viewportBottom + 1, JSON.stringify(auditJump));
  await page.setViewportSize({ width: 460, height: 700 });
  assert.equal(await page.locator('#audit-filter-spikes').textContent(), 'Spikes (1)');
  await page.locator('[data-step-filter="thinking"]').click();
  assert.equal(await page.locator('#audit-steps-list .audit-row').count(), 1);
  await page.locator('#audit-filter-spikes').click();
  assert.equal(await page.locator('#audit-steps-list .audit-row').count(), 1);
  assert.match(await page.locator('#audit-steps-list').textContent(), /Neon \(High\) → Hydrogen \(High\).*Uncached 180K/);
  const wasDeltaTrend = await page.locator('#trend-mode-delta').getAttribute('aria-pressed') === 'true';
  await page.locator('#context-audit-toggle').click();
  assert.equal(await page.locator('#panel-audit-section').isVisible(), false);
  await page.locator('#trend-mode-delta').click();
  await page.locator('#panel-trend-svg rect.trend-bar-clickable[data-anchor-step="1"]').click();
  assert.equal(await page.locator('#panel-audit-section').isVisible(), true);
  assert.equal(await page.locator('#audit-tab-steps').getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('#audit-steps-list [data-step-index="1"]').evaluate(el => el.classList.contains('is-highlighted')), true);
  assert.equal(calls.audit.length, 1);
  await page.locator('#context-audit-toggle').click();
  assert.equal(await page.locator('#panel-audit-section').isVisible(), false);
  await page.locator('#trend-mode-total').click();
  await page.locator('#panel-trend-svg circle.trend-point-hit[data-anchor-step="1"]').click();
  assert.equal(await page.locator('#panel-audit-section').isVisible(), true);
  assert.equal(await page.locator('#audit-tab-steps').getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('#audit-steps-list [data-step-index="1"]').evaluate(el => el.classList.contains('is-highlighted')), true);
  assert.equal(calls.audit.length, 1);
  if (wasDeltaTrend) await page.locator('#trend-mode-delta').click();

  // 3b. Global Token Usage overview bar at top of Session tab + By Model tab (with inner Activity toggle)
  assert.equal(await page.locator('#quota-overview,#five-summary,#week-summary,#view-activity-tab').count(), 0);
  await page.locator('#session-usage-overview').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#panel-usage-today').textContent(), '480K');
  assert.equal(await page.locator('#panel-usage-week').textContent(), '960K');
  assert.equal(await page.locator('#panel-usage-month').textContent(), '1.9M');
  assert.equal(await page.locator('#panel-usage-total').textContent(), '1.9M');
  await page.locator('#open-panel-models').click();
  await page.locator('#usage-panel-view').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#view-models-tab').getAttribute('aria-selected'), 'true');
  assert.equal(calls.metrics.some(c => c.usageSync), true);
  // Switch to inner Activity overview tab inside By model view
  await page.evaluate(() => document.querySelector('#usage-embed > div').shadowRoot.getElementById('overview-tab').click());
  await page.waitForFunction(() => Boolean(document.querySelector('#usage-embed > div')?.shadowRoot?.querySelector('#heat button')));
  const activityCheck = await page.evaluate(() => {
    const sr = document.querySelector('#usage-embed > div').shadowRoot;
    const wrap = sr.querySelector('.heat-wrap');
    const firstBtn = sr.querySelector('#heat button');
    const r = firstBtn?.getBoundingClientRect();
    return {
      overviewHidden: sr.getElementById('overview').hidden,
      detailsHidden: sr.getElementById('details').hidden,
      heatCount: sr.querySelectorAll('#heat button').length,
      heatOverflow: wrap ? wrap.scrollWidth > wrap.clientWidth : true,
      cellW: r ? r.width : 0,
      cellDiff: r ? Math.abs(r.width - r.height) : 99,
      tabsHidden: sr.querySelector('.tabs-bar')?.dataset.hideTabs,
    };
  });
  assert.equal(activityCheck.overviewHidden, false);
  assert.equal(activityCheck.detailsHidden, true);
  assert.ok(activityCheck.heatCount >= 84 && activityCheck.heatCount <= 140 && activityCheck.heatCount % 7 === 0, `Expected responsive 12-20 week window in embedded sidebar, got ${activityCheck.heatCount}`);
  assert.equal(activityCheck.heatOverflow, false, 'Embedded Token activity heatmap must not overflow horizontally');
  assert.ok(activityCheck.cellW >= 12 && activityCheck.cellDiff <= 1.5, `Expected crisp square cells, got ${JSON.stringify(activityCheck)}`);
  assert.notEqual(activityCheck.tabsHidden, 'true');

  // Clicking "View breakdown" inside embedded Activity switches to Details and resets scroll
  await page.setViewportSize({ width: 460, height: 340 });
  const usageSwitch = await page.evaluate(() => {
    const doc = document.scrollingElement;
    doc.scrollTop = 24;
    const before = doc.scrollTop;
    document.querySelector('#usage-embed > div').shadowRoot.getElementById('selection-details').click();
    return { before, after: doc.scrollTop };
  });
  assert.ok(usageSwitch.before > 0);
  assert.equal(usageSwitch.after, 0, 'Switching usage views resets document scroll');
  await page.setViewportSize({ width: 460, height: 700 });
  await page.locator('#view-models-tab[aria-selected="true"]').waitFor();
  const modelsText = await page.evaluate(() => {
    const sr = document.querySelector('#usage-embed > div').shadowRoot;
    return {
      detailsHidden: sr.getElementById('details').hidden,
      tableText: sr.getElementById('table-body').textContent,
      totalsText: sr.getElementById('totals').textContent,
    };
  });
  assert.equal(modelsText.detailsHidden, false);
  assert.match(modelsText.tableText, /Gemini 4 Hydrogen/);
  assert.doesNotMatch(modelsText.tableText, /\(XHigh\)/);
  assert.match(modelsText.tableText, /Claude Sonnet 4\.6/);
  assert.match(modelsText.totalsText, /480K/);

  // Scope switch (local -> account) uses usageOnly=1&usageScope=account and updates totals in place
  await page.evaluate(() => document.querySelector('#usage-embed > div').shadowRoot.querySelector('[data-usage-scope="account"]').click());
  await page.waitForFunction(() => document.querySelector('#usage-embed > div')?.shadowRoot?.getElementById('totals')?.textContent?.includes('320K'));
  assert.equal(calls.metrics.some(c => c.usageOnly && c.usageScope === 'account'), true);
  assert.equal(await page.locator('#view-models-tab').getAttribute('aria-selected'), 'true');
  const rangeMenu = page.locator('#usage-embed #range-menu');
  const rangeTrigger = page.locator('#usage-embed #range-preset');
  await rangeTrigger.scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await rangeTrigger.evaluate(el => el.click());
  await page.waitForFunction(() => document.querySelector('#usage-embed > div')?.shadowRoot?.getElementById('range-menu')?.matches(':popover-open') === true);
  assert.equal(await rangeMenu.evaluate(e => e.matches(':popover-open')), true);
  await page.locator('#view-session-tab').evaluate(e => e.click());
  assert.equal(await rangeMenu.evaluate(e => e.matches(':popover-open')), false, 'Leaving usage dismisses its top-layer menu');
  await page.locator('#view-session-tab[aria-selected="true"]').waitFor();

  // 4. Cross-Session Insights tab
  assert.equal(calls.insights.length, 0);
  await page.locator('#view-insights-tab').click();
  await page.locator('#insights-view').waitFor({ state: 'visible' });
  await page.locator('#insights-kpis .kpi-card').first().waitFor();
  assert.equal(calls.insights.length, 1);
  assert.match(await page.locator('#insights-kpis').textContent(), /540K/);
  assert.match(await page.locator('#insights-kpis').textContent(), /\$1\.28/);
  assert.match(await page.locator('#insights-dist-skills').textContent(), /tabbit/);
  const distEn = await page.evaluate(() => ({
    subs: [
      document.getElementById('insights-dist-projects-sub')?.textContent?.trim() || '',
      document.getElementById('insights-dist-skills-sub')?.textContent?.trim() || '',
      document.getElementById('insights-dist-tools-sub')?.textContent?.trim() || '',
      document.getElementById('insights-dist-commands-sub')?.textContent?.trim() || '',
    ],
    items: [...document.querySelectorAll('.insights-dist-card .dist-item')].length,
    barWidths: [...document.querySelectorAll('.insights-dist-card .dist-bar > i')].map(el => el.getBoundingClientRect().width),
    projectsText: document.getElementById('insights-dist-projects')?.textContent || '',
    skillsText: document.getElementById('insights-dist-skills')?.textContent || '',
    toolsText: document.getElementById('insights-dist-tools')?.textContent || '',
    commandsText: document.getElementById('insights-dist-commands')?.textContent || '',
  }));
  assert.ok(distEn.subs.every(Boolean), `Expected non-empty dist subtotals in en: ${JSON.stringify(distEn.subs)}`);
  assert.match(distEn.subs[0], /projects.*toks/);
  assert.match(distEn.subs[1], /skills.*runs/);
  assert.match(distEn.subs[2], /tools.*calls/);
  assert.match(distEn.subs[3], /cmds.*runs/);
  assert.match(distEn.projectsText, /sess.*toks/);
  assert.match(distEn.skillsText, /runs.*sess/);
  assert.match(distEn.toolsText, /calls/);
  assert.match(distEn.commandsText, /runs/);
  assert.equal(distEn.items, 6);
  assert.ok(distEn.barWidths.length === 6 && distEn.barWidths.every(w => w > 0), `Expected positive dist-bar widths in en: ${JSON.stringify(distEn.barWidths)}`);

  assert.equal(await page.locator('#insights-heatmap-section').count(), 0, 'Redundant activity heatmap removed from Insights tab');
  const compLegendGeom = await page.locator('#insights-comp-legend .composition-legend-item').evaluateAll(items => items.map(el => {
    const dot = el.querySelector('.composition-legend-dot')?.getBoundingClientRect();
    const name = el.querySelector('.composition-legend-name')?.getBoundingClientRect();
    const val = el.querySelector('.composition-legend-val')?.getBoundingClientRect();
    return {
      dotGap: dot && name ? Math.round(name.left - dot.right) : 999,
      valGap: name && val ? Math.round(val.left - name.right) : 999,
      text: el.textContent?.trim() || '',
    };
  }));
  assert.ok(compLegendGeom.length >= 2, `Expected insights token composition legend items: ${JSON.stringify(compLegendGeom)}`);
  assert.ok(compLegendGeom.every(g => g.dotGap >= 0 && g.dotGap <= 12 && g.valGap >= 0 && g.valGap <= 16), `Expected tight dot-label-value alignment in #insights-comp-legend: ${JSON.stringify(compLegendGeom)}`);
  assert.equal(await page.locator('#insights-view #insights-sessions-list').count(), 0, 'Sessions list moved out of Insights tab into dedicated Sessions tab');

  // 4b. Dedicated Sessions tab shares cached /api/insights payload & supports pagination/filter/sort
  await page.locator('#view-sessions-tab').click();
  await page.locator('#sessions-view').waitFor({ state: 'visible' });
  assert.equal(calls.insights.length, 1, 'Switching from Insights to Sessions reuses cached insights payload');
  // Verify paginated sessions list: 12 initially, +12 per "Show more", collapsible via "Show less" with keyboard focus preserved
  await page.locator('#insights-sort').selectOption('tokens');
  await page.locator('#insights-sessions-title').filter({ hasText: 'Sessions (15)' }).waitFor();
  assert.equal(await page.locator('#insights-sessions-list .session-row').count(), 12);
  assert.equal(await page.locator('#insights-sessions-more').textContent(), 'Show more');
  assert.equal(await page.locator('#insights-sessions-less').count(), 0);
  assert.equal(await page.locator('.insights-sessions-foot-meta').textContent(), '12 / 15');
  await page.locator('#insights-sessions-more').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#insights-sessions-list .session-row').count(), 15);
  assert.equal(await page.locator('#insights-sessions-more').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'insights-sessions-less');
  assert.equal(await page.locator('#insights-sessions-less').textContent(), 'Show less');
  assert.equal(await page.locator('.insights-sessions-foot-meta').textContent(), '15 / 15');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#insights-sessions-list .session-row').count(), 12);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'insights-sessions-more');
  await page.locator('#insights-sort').selectOption('recent');
  await page.locator('#insights-sessions-title').filter({ hasText: 'Sessions (2)' }).waitFor();
  assert.equal(await page.locator('#insights-sessions-list .session-row').count(), 2);
  assert.equal(await page.locator('#insights-sessions-foot').isVisible(), false);

  await page.locator('#insights-status-filter').selectOption('archived');
  await page.locator('#insights-sessions-list .session-row').filter({ hasText: 'Session Beta' }).waitFor();
  await page.locator('#insights-sessions-list .session-row').first().click();
  await page.locator('#context-card').waitFor({ state: 'visible' });
  await page.locator('#context-model').filter({ hasText: 'Claude Sonnet 4.6 (Thinking)' }).waitFor();
  assert.equal(await page.locator('#context-model').textContent(), 'Claude Sonnet 4.6 (Thinking)');
  await page.locator('#strip-session-reset').click();
  await page.locator('#context-model').filter({ hasText: 'Gemini 4 Neon (High)' }).waitFor();

  // 5. Language switching + narrow viewport overflow check (all 6 top-level tabs)
  await page.locator('[data-language-picker]').click();
  await page.locator('[data-language-menu]:popover-open [data-language="zh-CN"]').click();
  await page.locator('#view-insights-tab').filter({ hasText: '全局洞察' }).waitFor();
  assert.deepEqual(
    await page.locator('.panel-view-tab').evaluateAll(els => els.map(el => {
      const r = el.getBoundingClientRect();
      return { id: el.id, text: el.textContent, left: r.left, top: r.top };
    })).then(items => {
      for (let i = 1; i < items.length; i++) {
        assert.ok(items[i].top > items[i - 1].top + 1 || items[i].left >= items[i - 1].left);
      }
      return items.map(i => [i.id, i.text]);
    }),
    [
      ['view-session-tab', '当前会话'],
      ['view-sessions-tab', '会话列表'],
      ['view-requests-tab', '请求日志'],
      ['view-insights-tab', '全局洞察'],
      ['view-models-tab', '模型用量'],
    ],
  );
  await page.locator('#view-insights-tab').click();
  assert.match(await page.locator('#insights-kpis').textContent(), /预估费用/);

  await page.setViewportSize({ width: 280, height: 700 });
  const overflow = await page.locator('.widget').evaluate(el => el.scrollWidth > el.clientWidth);
  assert.equal(overflow, false);
  const distZh = await page.evaluate(() => ({
    subs: [
      document.getElementById('insights-dist-projects-sub')?.textContent?.trim() || '',
      document.getElementById('insights-dist-skills-sub')?.textContent?.trim() || '',
      document.getElementById('insights-dist-tools-sub')?.textContent?.trim() || '',
      document.getElementById('insights-dist-commands-sub')?.textContent?.trim() || '',
    ],
    items: [...document.querySelectorAll('.insights-dist-card .dist-item')].length,
    barWidths: [...document.querySelectorAll('.insights-dist-card .dist-bar > i')].map(el => el.getBoundingClientRect().width),
    projectsText: document.getElementById('insights-dist-projects')?.textContent || '',
    skillsText: document.getElementById('insights-dist-skills')?.textContent || '',
    toolsText: document.getElementById('insights-dist-tools')?.textContent || '',
    commandsText: document.getElementById('insights-dist-commands')?.textContent || '',
    insightsOverflow: document.getElementById('insights-view').scrollWidth > document.getElementById('insights-view').clientWidth,
  }));
  assert.ok(distZh.subs.every(Boolean), `Expected non-empty dist subtotals in zh-CN: ${JSON.stringify(distZh.subs)}`);
  assert.match(distZh.subs[0], /项目.*toks/);
  assert.match(distZh.subs[1], /技能.*次/);
  assert.match(distZh.subs[2], /工具.*次/);
  assert.match(distZh.subs[3], /命令.*次/);
  assert.match(distZh.projectsText, /会话.*toks/);
  assert.match(distZh.skillsText, /次.*会话/);
  assert.match(distZh.toolsText, /次/);
  assert.match(distZh.commandsText, /次/);
  assert.equal(distZh.items, 6);
  assert.ok(distZh.barWidths.length === 6 && distZh.barWidths.every(w => w > 0), `Expected positive dist-bar widths in zh-CN: ${JSON.stringify(distZh.barWidths)}`);
  assert.equal(distZh.insightsOverflow, false);

  await page.locator('#view-models-tab').click();
  await page.locator('#usage-panel-view').waitFor({ state: 'visible' });
  await page.evaluate(() => document.querySelector('#usage-embed > div').shadowRoot.getElementById('overview-tab').click());
  await page.waitForFunction(() => document.querySelector('#usage-embed > div')?.shadowRoot?.getElementById('overview')?.hidden === false);
  const activityZhOverflow = await page.evaluate(() => ({
    overflow: document.querySelector('.widget').scrollWidth > document.querySelector('.widget').clientWidth,
    title: document.querySelector('#usage-embed > div').shadowRoot.getElementById('activity-title').textContent,
  }));
  assert.equal(activityZhOverflow.overflow, false);
  assert.equal(activityZhOverflow.title, 'Token 活动');

  await page.evaluate(() => document.querySelector('#usage-embed > div').shadowRoot.getElementById('details-tab').click());
  await page.waitForFunction(() => document.querySelector('#usage-embed > div')?.shadowRoot?.getElementById('details')?.hidden === false);
  const modelsZhOverflow = await page.evaluate(() => ({
    overflow: document.querySelector('.widget').scrollWidth > document.querySelector('.widget').clientWidth,
    title: document.querySelector('#usage-embed > div').shadowRoot.getElementById('detail-title').textContent,
  }));
  assert.equal(modelsZhOverflow.overflow, false);
  assert.equal(modelsZhOverflow.title, '按模型统计');
  for (const [per, expectedCols] of [['week', 8], ['month', 6], ['day', 30]]) {
    await page.evaluate((p) => {
      document.querySelector('#usage-embed > div').shadowRoot.querySelector(`[data-period="${p}"]`).click();
    }, per);
    const periodCheck = await page.evaluate(() => {
      const sr = document.querySelector('#usage-embed > div').shadowRoot;
      const activeBtn = sr.getElementById('period-controls').querySelector('button[aria-pressed="true"]');
      return {
        cols: sr.querySelectorAll('#plot .bar-column').length,
        activePeriod: activeBtn?.dataset.period || null,
        firstLegend: sr.querySelector('#legend button')?.textContent || '',
        firstRowModel: sr.querySelector('#table-body tr td')?.textContent || '',
      };
    });
    assert.equal(periodCheck.cols, expectedCols, `${per} column count`);
    assert.equal(periodCheck.activePeriod, per, `${per} aria-pressed`);
    assert.equal(periodCheck.firstLegend, periodCheck.firstRowModel, `${per} legend sorted by usage`);
  }

  await page.locator('#view-session-tab').click();
  await page.locator('#context-tab').click();
  await page.locator('#token-base-tree').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#token-base-toggle-label').textContent(), '规则与技能配置');
  assert.match(await page.locator('#token-base-tree').textContent(), /技能与工具预算.*规则预算/);
  assert.equal(await page.locator('#context-card').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true, '280px zh-CN drilldown tree must fit without horizontal overflow');

  await page.locator('#view-sessions-tab').click();
  await page.locator('#sessions-view').waitFor({ state: 'visible' });

  // 6. Clicking an archived row must keep Audit toggle visible even when speed is null
  forceDegradedCidB = true;
  await page.locator('#insights-sessions-list .session-row').first().click();
  await page.locator('#context-card').waitFor({ state: 'visible' });
  await page.locator('#context-model').filter({ hasText: /^—$/ }).waitFor();
  assert.equal(await page.locator('#context-audit-toggle').isVisible(), true);
  await page.locator('#context-audit-toggle').click();
  await page.locator('#panel-audit-section').waitFor({ state: 'visible' });
  await page.locator('[data-audit-tab="files"]').click();
  await page.locator('#audit-pane-files .audit-row').filter({ hasText: 'store.mjs' }).waitFor();

  // 7. Inline widget host-token-groups source omits Injection prefix and labels host categories as exact
  const inlinePage = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  inlinePage.on('pageerror', err => errors.push(err.message));
  const inlineSpeed = {
    ...sessions[cidA],
    contextComposition: attachHostContextUsage(attachTokenBase(sessions[cidA].contextComposition, tokenBase), hostUsage),
  };
  await inlinePage.addInitScript(payload => {
    window.__inlineHostMetrics = payload;
  }, {
    connection: 'live',
    serverTime: new Date().toISOString(),
    quotaUpdatedAt: new Date().toISOString(),
    groups: [{ id: 'gemini', name: 'Gemini', windows }],
    speed: inlineSpeed,
  });
  await inlinePage.goto(`${base}/inline-host`);
  await inlinePage.waitForFunction(() => document.getElementById('ag-pulse-status-bar')?.shadowRoot?.getElementById('composition-source')?.textContent);
  await inlinePage.locator('#ag-pulse-status-bar').locator('[data-card="context"]').click();
  await inlinePage.locator('#ag-pulse-status-bar').locator('#context-card').waitFor({ state: 'visible' });
  const inlineHostCheck = await inlinePage.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const rows = [...sr.querySelectorAll('#composition-list .composition-row')];
    return {
      source: sr.getElementById('composition-source').textContent,
      titles: rows.map(r => r.getAttribute('title')),
    };
  });
  assert.equal(inlineHostCheck.source, 'host 8-category breakdown');
  assert.ok(inlineHostCheck.titles.length === 8);
  assert.ok(inlineHostCheck.titles.every(t => t && t.endsWith('· exact')), `Expected exact tag on all 8 host categories, got: ${inlineHostCheck.titles.join(', ')}`);

  // 7b. Verify #context-remaining, alert colors, and /compact button dispatch
  await inlinePage.keyboard.press('Escape');
  await inlinePage.locator('#ag-pulse-status-bar').locator('#context-card').waitFor({ state: 'hidden' });
  const updateInlineContext = async (used, max, compactionState = 'idle') => {
    const expectedPct = `${Math.min(100, Math.round((used / max) * 100))}%`;
    await inlinePage.evaluate(({ used, max, compactionState }) => {
      const m = window.__inlineHostMetrics;
      m.speed = {
        ...m.speed,
        compactionState,
        context: {
          ...m.speed.context,
          usedTokens: used,
          maxTokens: max,
          remainingTokens: Math.max(0, max - used),
          usedFraction: used / max,
          remainingFraction: Math.max(0, 1 - used / max),
        },
      };
    }, { used, max, compactionState });
    await inlinePage.waitForFunction(pct => document.getElementById('ag-pulse-status-bar')?.shadowRoot?.getElementById('context-percent')?.textContent === pct, expectedPct);
  };
  await inlinePage.evaluate(() => {
    window.__agPulseOnPreferences?.({
      language: 'en',
      languageGuideDismissed: true,
      quotaDisplay: 'both',
      barColors: { context: '#16a34a' },
      revision: 2,
    });
  });
  await updateInlineContext(368600, 512000);
  const inlineDefault = await inlinePage.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const chip = sr.querySelector('[data-card="context"]');
    return {
      alert: chip.getAttribute('data-alert'),
      remHidden: sr.getElementById('context-remaining').hidden,
      remText: sr.getElementById('context-remaining').textContent,
      btnHidden: sr.getElementById('context-compact-btn').hidden,
      advisorPill: sr.getElementById('context-advisor-pill'),
      compactBubble: sr.getElementById('compact-bubble'),
    };
  });
  assert.deepEqual(inlineDefault, {
    alert: null,
    remHidden: false,
    remText: '· 143.4K left',
    btnHidden: false,
    advisorPill: null,
    compactBubble: null,
  });

  await updateInlineContext(409600, 512000);
  const inlineWarning = await inlinePage.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const chip = sr.querySelector('[data-card="context"]');
    const pctEl = sr.getElementById('context-percent');
    const probe = document.createElement('span');
    probe.style.color = 'var(--pulse-warning)';
    chip.append(probe);
    const warningColor = getComputedStyle(probe).color;
    probe.remove();
    return {
      alert: chip.getAttribute('data-alert'),
      pctColor: getComputedStyle(pctEl).color,
      warningColor,
    };
  });
  assert.equal(inlineWarning.alert, 'warning');
  assert.equal(inlineWarning.pctColor, inlineWarning.warningColor);

  await updateInlineContext(460800, 512000);
  const inlineDanger = await inlinePage.evaluate(() => {
    const sr = document.getElementById('ag-pulse-status-bar').shadowRoot;
    const chip = sr.querySelector('[data-card="context"]');
    const pctEl = sr.getElementById('context-percent');
    const probe = document.createElement('span');
    probe.style.color = 'var(--pulse-danger)';
    chip.append(probe);
    const dangerColor = getComputedStyle(probe).color;
    probe.remove();
    return {
      alert: chip.getAttribute('data-alert'),
      pctColor: getComputedStyle(pctEl).color,
      dangerColor,
    };
  });
  assert.equal(inlineDanger.alert, 'danger');
  assert.equal(inlineDanger.pctColor, inlineDanger.dangerColor);
  await inlinePage.locator('#ag-pulse-status-bar').locator('[data-card="context"]').click();
  await inlinePage.locator('#ag-pulse-status-bar').locator('#context-compact-btn').waitFor({ state: 'visible' });
  await inlinePage.locator('#ag-pulse-status-bar').locator('#context-compact-btn').click();
  await inlinePage.waitForFunction(() => document.getElementById('ag-pulse-status-bar')?.shadowRoot?.getElementById('context-percent')?.textContent === 'Compacting');
  await inlinePage.close();

  const panelContextPage = await browser.newPage({ viewport: { width: 410, height: 680 } });
  panelContextPage.on('pageerror', err => errors.push(err.message));
  const origCidA = sessions[cidA];
  sessions[cidA] = {
    ...origCidA,
    context: {
      ...origCidA.context,
      usedTokens: 360000,
      maxTokens: 512000,
      remainingTokens: 152000,
      usedFraction: 360000 / 512000,
      remainingFraction: 152000 / 512000,
    },
  };
  await panelContextPage.goto(base + '/');
  await panelContextPage.locator('#context-tab').click();
  await panelContextPage.locator('#context-remaining').waitFor({ state: 'visible' });
  assert.equal(await panelContextPage.locator('#context-remaining').textContent(), '· 剩 152K');
  assert.equal(await panelContextPage.locator('#context-advisor-pill').count(), 0);
  sessions[cidA] = origCidA;
  await panelContextPage.close();

  // 8. Cold-start open(null) -> update(usage) initializes year/anchor cleanly with zero errors
  omitUsage = true;
  const coldPage = await browser.newPage({ viewport: { width: 410, height: 680 } });
  coldPage.on('pageerror', err => errors.push(err.message));
  await coldPage.goto(base + '/');
  await coldPage.locator('#view-models-tab').click();
  await coldPage.waitForFunction(() => document.querySelector('#usage-embed > div')?.shadowRoot?.getElementById('usage-waiting')?.hidden === false);
  omitUsage = false;
  await coldPage.locator('#refresh-button').click();
  await coldPage.waitForFunction(() => (document.querySelector('#usage-embed > div')?.shadowRoot?.querySelectorAll('#plot .bar-column')?.length || 0) > 0);
  await coldPage.evaluate(() => document.querySelector('#usage-embed > div').shadowRoot.getElementById('overview-tab').click());
  await coldPage.waitForFunction(() => document.querySelector('#usage-embed > div')?.shadowRoot?.getElementById('year-label')?.textContent?.startsWith('2026'));
  await coldPage.close();

  // 9. Dual 20K pools: combined 24.2K/40K stays blue, single-pool >=90% turns red, and truncated entries alert clearly
  // Case A: Rules 11410 (57%) + Skills 12746 (64%) = 24156 / 40000 (60%) must NOT false-alarm 121%
  tokenBaseOverride = {
    totalTokens: 24156,
    remainingBudget: 7254,
    remainingRulesBudget: 8590,
    drilldown: [
      { id: 'rules', name: 'Rules', type: 'TOKEN_TYPE_RULES', tokens: 11410, children: [{ name: '/repo/AGENTS.md', tokens: 11410 }] },
      { id: 'skills', name: 'Skills', type: 'TOKEN_TYPE_SKILLS', tokens: 12746, children: [{ name: 'tabbit', tokens: 12746 }] },
    ],
  };
  const dualNormalPage = await browser.newPage({ viewport: { width: 410, height: 680 } });
  dualNormalPage.on('pageerror', err => errors.push(err.message));
  await dualNormalPage.goto(base + '/');
  await dualNormalPage.locator('#context-tab').click();
  await dualNormalPage.locator('#token-base-toggle').waitFor({ state: 'visible' });
  await dualNormalPage.locator('#token-base-toggle').click();
  await dualNormalPage.locator('#token-base-tree').waitFor({ state: 'visible' });
  assert.equal(await dualNormalPage.locator('#token-base-toggle-summary').textContent(), '24.2K / 40K · 60%');
  assert.equal(await dualNormalPage.locator('#token-base-toggle-summary').getAttribute('data-level'), null);
  assert.equal(await dualNormalPage.locator('#token-base-tree .is-danger').count(), 0);
  const dualCards = await dualNormalPage.locator('#token-base-tree .drilldown-budget-card').allTextContents();
  assert.match(dualCards[0], /技能与工具预算.*64%.*12,746 \/ 20,000/);
  assert.match(dualCards[1], /规则预算.*57%.*11,410 \/ 20,000/);
  await dualNormalPage.close();

  // Case B1: Single pool at 89.5% (17900/20000) stays blue
  tokenBaseOverride = {
    totalTokens: 6642 + 17900,
    drilldown: [
      { id: 'rules', name: 'Rules', type: 'TOKEN_TYPE_RULES', tokens: 6642, children: [{ name: '/repo/AGENTS.md', tokens: 6642 }] },
      { id: 'skills', name: 'Skills', type: 'TOKEN_TYPE_SKILLS', tokens: 17900, children: [{ name: 'tabbit', tokens: 17900 }] },
    ],
  };
  const boundaryPage = await browser.newPage({ viewport: { width: 410, height: 680 } });
  boundaryPage.on('pageerror', err => errors.push(err.message));
  await boundaryPage.goto(base + '/');
  await boundaryPage.locator('#context-tab').click();
  await boundaryPage.locator('#token-base-toggle').waitFor({ state: 'visible' });
  await boundaryPage.locator('#token-base-toggle').click();
  await boundaryPage.locator('#token-base-tree').waitFor({ state: 'visible' });
  assert.equal(await boundaryPage.locator('#token-base-toggle-summary').getAttribute('data-level'), null);
  assert.equal(await boundaryPage.locator('#token-base-tree .is-danger').count(), 0);
  await boundaryPage.close();

  // Case B2: Skills/MCP pool at 93% (18600/20000) turns danger even when combined 25.2K/40K is 63%
  tokenBaseOverride = {
    totalTokens: 6642 + 18600,
    drilldown: [
      { id: 'rules', name: 'Rules', type: 'TOKEN_TYPE_RULES', tokens: 6642, children: [{ name: '/repo/AGENTS.md', tokens: 6642 }] },
      { id: 'skills', name: 'Skills', type: 'TOKEN_TYPE_SKILLS', tokens: 18600, children: [{ name: 'tabbit', tokens: 18600 }] },
    ],
  };
  const tightPage = await browser.newPage({ viewport: { width: 410, height: 680 } });
  tightPage.on('pageerror', err => errors.push(err.message));
  await tightPage.goto(base + '/');
  await tightPage.locator('#context-tab').click();
  await tightPage.locator('#token-base-toggle').waitFor({ state: 'visible' });
  await tightPage.locator('#token-base-toggle').click();
  await tightPage.locator('#token-base-tree').waitFor({ state: 'visible' });
  assert.equal(await tightPage.locator('#token-base-toggle-summary').getAttribute('data-level'), 'danger');
  assert.equal(await tightPage.locator('#token-base-tree .drilldown-budget-pct.is-danger').count(), 1);
  assert.equal(await tightPage.locator('#token-base-tree .drilldown-budget-track i.is-danger').count(), 1);
  await tightPage.close();

  // Case C: Populated truncatedCustomizationTokenBase renders demoted entries in red alert box
  tokenBaseOverride = {
    truncated: {
      totalTokens: 3200,
      totalItems: 1,
      groups: [{ id: 'rules', name: 'Rules', type: 'TOKEN_TYPE_RULES', tokens: 3200, items: [{ name: '/repo/overflow-rule.md', tokens: 3200 }] }],
    },
  };
  const truncPage = await browser.newPage({ viewport: { width: 410, height: 680 } });
  truncPage.on('pageerror', err => errors.push(err.message));
  await truncPage.goto(base + '/');
  await truncPage.locator('#context-tab').click();
  await truncPage.locator('#token-base-toggle').waitFor({ state: 'visible' });
  await truncPage.locator('#token-base-toggle').click();
  await truncPage.locator('#token-base-tree .drilldown-truncated-alert').waitFor({ state: 'visible' });
  assert.match(await truncPage.locator('#token-base-toggle-summary').textContent(), /截断 1 项/);
  assert.equal(await truncPage.locator('#token-base-toggle-summary').getAttribute('data-level'), 'danger');
  assert.match(await truncPage.locator('#token-base-tree .drilldown-truncated-alert').textContent(), /overflow-rule\.md.*3,200 toks/);
  tokenBaseOverride = null;
  await truncPage.close();

  // 10. Issue #183: Wide 2-column Bento cockpit, 100-cell DotMatrix Map, hover dimming, Top-5, Copy /context, and 200K trend guide
  const origSessionA = sessions[cidA];
  sessions[cidA] = makeSession(cidA, 'Gemini 4 Neon (High)', [80000, 240000, 120000, 260000]);
  prefs = { language: 'en', revision: prefs.revision + 1 };
  const widePage = await browser.newPage({ viewport: { width: 1000, height: 860 } });
  widePage.on('pageerror', err => errors.push(err.message));
  await widePage.addInitScript(() => {
    window.__copiedReport = '';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async text => { window.__copiedReport = text; } },
    });
  });
  await widePage.goto(base + '/');
  await widePage.locator('#strip-tps').waitFor();
  const bentoBoxes = await widePage.evaluate(() => ['speed', 'cache', 'quota', 'context'].map(name => {
    const el = document.getElementById(`${name}-card`);
    const r = el.getBoundingClientRect();
    return { name, visible: r.width > 0 && r.height > 0, left: Math.round(r.left), top: Math.round(r.top) };
  }));
  assert.equal(bentoBoxes.every(b => b.visible), true, 'Wide >=720px Bento mode shows all 4 cards simultaneously');
  assert.ok(bentoBoxes[1].left > bentoBoxes[0].left + 100, 'Speed and Cache sit side-by-side in 2-column Bento grid');
  await widePage.locator('#context-tab').click();
  await widePage.locator('#panel-composition-source').filter({ hasText: 'host 8-category' }).waitFor();
  assert.equal(await widePage.locator('#panel-trend-svg').evaluate(el => Math.round(el.getBoundingClientRect().height)), 88, 'Wide Bento mode expands trend chart to 88px');
  assert.equal(await widePage.locator('#panel-trend-svg .trend-ref-200k').count(), 1, 'Trend chart shows 200K reference guide when max > 200K');
  assert.equal(await widePage.locator('#panel-trend-ref-200k').isVisible(), true);

  assert.equal(await widePage.locator('#panel-composition-pie').isVisible(), true, 'Wide Bento mode defaults to Pie donut view');
  assert.equal(await widePage.evaluate(() => localStorage.getItem('ag-pulse-panel-composition-view')), null);
  await widePage.locator('#comp-view-bar').click();
  await widePage.locator('#comp-view-pie').click();
  await widePage.locator('#panel-composition-pie').waitFor({ state: 'visible' });
  const panelPie = await widePage.evaluate(() => {
    const svg = document.getElementById('panel-composition-pie-svg');
    const r = svg.getBoundingClientRect();
    const slices = [...svg.querySelectorAll('.composition-pie-slice')];
    return {
      stored: localStorage.getItem('ag-pulse-panel-composition-view'),
      meterHidden: document.getElementById('panel-composition-meter').hidden,
      matrixHidden: document.getElementById('panel-composition-matrix').hidden,
      hasTrackCircle: Boolean(svg.querySelector('circle.composition-pie-track')),
      sliceCount: slices.length,
      sliceIds: slices.map(s => s.dataset.segId),
      legendCount: document.querySelectorAll('#panel-composition-legend .composition-legend-item').length,
      distinctFills: new Set(slices.map(s => getComputedStyle(s).fill)).size,
      width: Math.round(r.width),
      height: Math.round(r.height),
      idleReadout: document.getElementById('panel-composition-pie-readout').textContent,
    };
  });
  assert.equal(panelPie.stored, 'pie');
  assert.equal(panelPie.meterHidden, true);
  assert.equal(panelPie.matrixHidden, true);
  assert.equal(panelPie.hasTrackCircle, true, 'Donut renders soft background track circle');
  assert.ok(panelPie.sliceCount >= 2 && panelPie.sliceCount <= 5, `Donut aggregates sub-2% host categories into a clean ring, got ${panelPie.sliceCount} (${JSON.stringify(panelPie.sliceIds)})`);
  assert.ok(panelPie.sliceIds.includes('configGroup'));
  assert.equal(panelPie.legendCount, 8, 'Legend still preserves all 8 exact host categories');
  assert.equal(panelPie.distinctFills, panelPie.sliceCount);
  assert.ok(panelPie.width >= 120 && panelPie.height >= 120);
  await widePage.locator('#panel-composition-pie-svg .composition-pie-slice').first().hover();
  const panelPieHover = await widePage.evaluate(() => ({
    hasHover: document.getElementById('panel-context-composition').classList.contains('has-hover'),
    activeSliceId: document.querySelector('#panel-composition-pie-svg .composition-pie-slice.is-seg-active')?.dataset.segId || null,
    activeLegendId: document.querySelector('#panel-composition-legend .composition-legend-item.is-seg-active')?.dataset.segId || null,
    readout: document.getElementById('panel-composition-pie-readout').textContent,
  }));
  assert.equal(panelPieHover.hasHover, true);
  assert.ok(panelPieHover.activeSliceId && panelPieHover.activeSliceId === panelPieHover.activeLegendId);
  assert.notEqual(panelPieHover.readout, panelPie.idleReadout);
  await widePage.locator('#panel-composition-legend .composition-legend-item[data-seg-id="rules"]').hover();
  const panelTailHover = await widePage.evaluate(() => ({
    activeSliceId: document.querySelector('#panel-composition-pie-svg .composition-pie-slice.is-seg-active')?.dataset.segId || null,
    readout: document.getElementById('panel-composition-pie-readout').textContent,
  }));
  assert.equal(panelTailHover.activeSliceId, 'configGroup');
  assert.match(panelTailHover.readout, /Rules/);

  await widePage.locator('#comp-view-map').click();
  await widePage.locator('#panel-composition-matrix').waitFor({ state: 'visible' });
  assert.equal(await widePage.locator('#panel-composition-matrix .composition-matrix-cell').count(), 100, 'DotMatrix map renders exactly 100 cells');
  await widePage.locator('#panel-composition-matrix .composition-matrix-cell').first().hover();
  assert.equal(await widePage.locator('#panel-context-composition').evaluate(el => el.classList.contains('has-hover')), true);
  assert.ok(await widePage.locator('#panel-composition-legend .composition-legend-item.is-seg-active').count() >= 1);

  // Hovering a static-injection legend item opens the scrollable drilldown popover (#204)
  const panelDrillTarget = widePage.locator('#panel-composition-legend .composition-legend-item[data-drilldown-id]').first();
  assert.equal(await panelDrillTarget.count(), 1, 'Panel legend marks drilldown-capable categories');
  assert.equal(await panelDrillTarget.locator('.has-drilldown').count(), 1);
  await panelDrillTarget.hover();
  const panelPopover = widePage.locator('#panel-composition-popover');
  await panelPopover.waitFor({ state: 'visible' });
  assert.ok(await panelPopover.locator('.comp-pop-row').count() >= 1, 'Drilldown popover lists concrete items');
  await widePage.keyboard.press('Escape');
  await panelPopover.waitFor({ state: 'hidden' });

  await widePage.locator('#panel-composition-top > summary').click();
  assert.equal(await widePage.locator('#panel-composition-top-list .composition-top-row').count(), 5, 'Top items section lists top 5 config entries');
  await widePage.locator('#comp-copy-report').click();
  await widePage.waitForFunction(() => window.__copiedReport.includes('Context Report'));
  const copied = await widePage.evaluate(() => window.__copiedReport);
  assert.match(copied, /Context Report · Gemini 4 Neon/);
  assert.match(copied, /Breakdown:/);
  assert.doesNotMatch(copied, /\/Users\/mac\//, 'Copied /context report must not leak raw home path');

  // Issue #275: panel handoff entry is absent outside beta.
  assert.equal(await widePage.locator('#comp-handoff-btn').count(), 0);

  sessions[cidA] = origSessionA;
  await widePage.close();

  // 11. Issue #187: Lazy Request Logs tab, table metrics, clickable detail drawer, filters, pagination, Inspect session, and 280px zh-CN layout
  forceDegradedCidB = false;
  assert.equal(calls.requestLogs.length, 0, 'Session/Insights/Activity/Models tabs must never eagerly fetch /api/request-logs');
  prefs = { language: 'en', revision: prefs.revision + 1 };
  const reqPage = await browser.newPage({ viewport: { width: 1000, height: 860 } });
  reqPage.on('pageerror', err => errors.push(err.message));
  await reqPage.goto(base + '/');
  await reqPage.locator('#strip-tps').waitFor();
  assert.equal(calls.requestLogs.length, 0);

  await reqPage.locator('#view-requests-tab').click();
  await reqPage.locator('#requests-tbody tr').first().waitFor({ state: 'visible' });
  assert.equal(calls.requestLogs.length, 1);
  assert.equal(calls.requestLogs[0].scope, 'session');
  assert.equal(await reqPage.locator('#requests-tbody tr').count(), 3);
  const firstRowText = await reqPage.locator('#requests-tbody tr').nth(0).textContent();
  assert.match(firstRowText, /Gemini 4 Carbon \(High\)/);
  assert.match(firstRowText, /\$0\.1304/);
  assert.match(firstRowText, /124 tok\/s/);
  assert.match(firstRowText, /9\.9s/);
  const secondRowText = await reqPage.locator('#requests-tbody tr').nth(1).textContent();
  assert.match(secondRowText, /Worker/);
  assert.match(secondRowText, /\$0\.0485/);
  assert.match(secondRowText, /—/);

  // Click qualified row -> opens detail drawer with exact breakdown + disclaimers
  await reqPage.locator('#requests-tbody tr').nth(0).click();
  await reqPage.locator('#requests-detail-drawer').waitFor({ state: 'visible' });
  const detailText1 = await reqPage.locator('#requests-detail-body').textContent();
  assert.match(detailText1, /5,644/);
  assert.match(detailText1, /470,000/);
  assert.match(detailText1, /212 \/ 480/);
  assert.match(detailText1, /cache read ÷/i);
  assert.match(detailText1, /API-equivalent/i);

  // Click short-burst row -> shows raw decode speed and short-burst explanation
  await reqPage.locator('#requests-tbody tr').nth(1).click();
  const detailText2 = await reqPage.locator('#requests-detail-body').textContent();
  assert.match(detailText2, /68\.8 raw/);
  assert.match(detailText2, /Excluded \(<1s or <30 out tok\)/);

  // Click historical unpriced row -> shows unpriced label and unavailable timing
  await reqPage.locator('#requests-tbody tr').nth(2).click();
  const detailText3 = await reqPage.locator('#requests-detail-body').textContent();
  assert.match(detailText3, /Model pricing unknown/);
  assert.match(detailText3, /Timing not recorded/);

  // Switch scope to All local via custom themed dropdown -> 55 rows across 2 pages; verify Next / Prev pagination
  await reqPage.locator('#requests-scope').click();
  await reqPage.locator('#requests-scope-menu').waitFor({ state: 'visible' });
  await reqPage.locator('#requests-scope-menu [data-value="local"]').click();
  await reqPage.locator('#requests-page-info').filter({ hasText: '1 / 2' }).waitFor();
  assert.equal(await reqPage.locator('#requests-tbody tr').count(), 50);
  await reqPage.locator('#requests-next-btn').click();
  await reqPage.locator('#requests-page-info').filter({ hasText: '2 / 2' }).waitFor();
  assert.equal(await reqPage.locator('#requests-tbody tr').count(), 5);
  await reqPage.locator('#requests-prev-btn').click();
  await reqPage.locator('#requests-page-info').filter({ hasText: '1 / 2' }).waitFor();

  // Filter by role=worker and model via custom themed dropdowns
  await reqPage.locator('#requests-role').click();
  await reqPage.locator('#requests-role-menu [data-value="worker"]').click();
  await reqPage.waitForFunction(() => document.querySelectorAll('#requests-tbody tr').length > 0 && document.querySelectorAll('#requests-tbody .req-role-pill[data-role="main"]').length === 0);
  assert.equal(await reqPage.locator('#requests-tbody .req-role-pill[data-role="main"]').count(), 0);
  await reqPage.locator('#requests-role').click();
  await reqPage.locator('#requests-role-menu [data-value="all"]').click();
  await reqPage.locator('#requests-model').click();
  await reqPage.locator('#requests-model-menu [data-value="Gemini 4 Carbon (High)"]').click();
  await reqPage.waitForFunction(() => {
    const rows = [...document.querySelectorAll('#requests-tbody tr')];
    return rows.length > 0 && rows.every(r => r.textContent.includes('Gemini 4 Carbon (High)'));
  });
  assert.equal(await reqPage.locator('#requests-tbody tr').first().textContent().then(s => s.includes('Gemini 4 Carbon (High)')), true);

  // Click row & Inspect session -> returns to Session view targeting cidB
  await reqPage.locator('#requests-tbody tr').first().click();
  await reqPage.locator('#requests-inspect-session').click();
  await reqPage.locator('#context-card').waitFor({ state: 'visible' });
  await reqPage.locator('#context-model').filter({ hasText: 'Claude Sonnet 4.6 (Thinking)' }).waitFor();

  // Switch to zh-CN at narrow 280px viewport -> zero overflow & translated headers
  await reqPage.setViewportSize({ width: 280, height: 700 });
  await reqPage.locator('[data-language-picker]').click();
  await reqPage.locator('[data-language-menu]:popover-open [data-language="zh-CN"]').click();
  await reqPage.locator('#view-requests-tab').filter({ hasText: '请求日志' }).waitFor();
  await reqPage.locator('#view-requests-tab').click();
  await reqPage.locator('#requests-tbody tr').first().waitFor({ state: 'visible' });
  assert.match(await reqPage.locator('.requests-table thead').textContent(), /模型[\s\S]*预估成本/);
  assert.equal(await reqPage.locator('#requests-view').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true, '280px zh-CN Requests view must fit without horizontal overflow');
  await reqPage.close();

  // Issue #244 real embedded panel (?hostNav=1) + IDE unreachable inline-notice E2E verification
  const embedPage = await browser.newPage({ viewport: { width: 960, height: 760 } });
  embedPage.on('pageerror', e => errors.push(`embed:${e.message}`));
  await embedPage.goto(`${base}/host-nav-embed`, { waitUntil: 'networkidle' });
  const embedFrame = embedPage.frameLocator('#dash-frame');
  await embedFrame.locator('#view-sessions-tab').click();
  await embedFrame.locator('#panel-live-sessions').waitFor({ state: 'visible' });
  const panelLiveCardB = embedFrame.locator(`#panel-live-list [data-live-session-id="${cidB}"]`);
  await panelLiveCardB.waitFor({ state: 'visible' });
  assert.equal(await panelLiveCardB.locator('.panel-live-jump-hint').count(), 1, 'embedded hostNav panel live card must render jump hint');
  const panelCidChip = panelLiveCardB.locator('.panel-live-top .panel-cid-chip');
  assert.equal(await panelCidChip.textContent(), `会话 ID：${cidB.slice(0, 8)}`);
  assert.ok((await panelCidChip.getAttribute('title') || '').includes(cidB));
  assert.equal((await panelLiveCardB.locator('.panel-live-foot').textContent() || '').includes('steps'), false, 'panel live footer must omit fallback step count');
  await panelCidChip.click();
  assert.equal(await embedPage.evaluate(() => window.__hostNavEvents.length), 0, 'clicking Conversation ID chip must not trigger host jump');
  await panelLiveCardB.locator('.panel-live-name').click();
  await embedPage.waitForFunction((expected) => Array.isArray(window.__hostNavEvents) && window.__hostNavEvents.length === 1 && window.__hostNavEvents[0] === expected, cidB);
  assert.equal(await embedFrame.locator('#panel-live-sessions').isVisible(), true, 'card jump must postMessage host without hijacking panel into session detail');
  await panelLiveCardB.locator('.panel-live-detail-btn').click();
  await embedFrame.locator('#cache-card').waitFor({ state: 'visible' });
  await embedFrame.locator('#context-model').filter({ hasText: 'Claude Sonnet 4.6 (Thinking)' }).waitFor();
  assert.equal(await embedFrame.locator('#cache-tab').getAttribute('aria-selected'), 'true', 'Details entry must highlight session Token/Cache card');
  assert.equal(await embedFrame.locator('#view-session-tab').textContent(), '已选会话', 'Tab 1 must rename to 已选会话 when inspecting another session in zh-CN');
  assert.equal(await embedFrame.locator('#session-usage-overview').isVisible(), false, 'global usage overview must auto-hide while inspecting another session');
  await embedFrame.locator('#session-context-bar.is-inspected').waitFor({ state: 'visible' });
  assert.equal(await embedFrame.locator('#session-context-title').textContent(), 'Background worker session');
  assert.equal(await embedFrame.locator('#session-context-cid').textContent(), `会话 ID：${cidB.slice(0, 8)}`);
  assert.equal(await embedFrame.locator('#session-context-jump').isVisible(), true);
  assert.equal(await embedFrame.locator('#session-context-reset').isVisible(), true);
  assert.equal(await embedPage.evaluate(() => window.__hostNavEvents.length), 1, 'Details button must stay in panel and not emit host navigate postMessage');

  // Jump button in inspected identity bar emits host navigate postMessage for cidB
  await embedFrame.locator('#session-context-jump').click();
  await embedPage.waitForFunction((expected) => Array.isArray(window.__hostNavEvents) && window.__hostNavEvents.length === 2 && window.__hostNavEvents[1] === expected, cidB);

  // Back to active button restores Session tab label, shows global usage again, and displays active cidA
  await embedFrame.locator('#session-context-reset').click();
  await embedFrame.locator('#view-session-tab').filter({ hasText: '当前会话' }).waitFor();
  await embedFrame.locator('#session-usage-overview').waitFor({ state: 'visible' });
  assert.equal(await embedFrame.locator('#session-context-cid').textContent(), `会话 ID：${cidA.slice(0, 8)}`);
  assert.equal(await embedFrame.locator('#session-context-jump').isVisible(), false);
  assert.equal(await embedFrame.locator('#session-context-reset').isVisible(), false);

  // postMessage inspect from host updates banner without iframe reload and resets cleanly on null
  await embedPage.evaluate(([idB, idA]) => {
    document.getElementById('dash-frame').contentWindow.postMessage({
      type: 'ag-pulse-inspect-conversation',
      conversationId: idB,
      hostConversationId: idA,
      title: 'Worker Via Msg',
      focusCard: 'cache',
    }, '*');
  }, [cidB, cidA]);
  await embedFrame.locator('#session-context-title').filter({ hasText: 'Worker Via Msg' }).waitFor();
  assert.equal(await embedFrame.locator('#session-usage-overview').isVisible(), false);
  await embedPage.evaluate((idA) => {
    document.getElementById('dash-frame').contentWindow.postMessage({
      type: 'ag-pulse-inspect-conversation',
      conversationId: null,
      hostConversationId: idA,
      title: '',
      focusCard: null,
    }, '*');
  }, cidA);
  await embedFrame.locator('#view-session-tab').filter({ hasText: '当前会话' }).waitFor();
  await embedFrame.locator('#session-usage-overview').waitFor({ state: 'visible' });
  await embedPage.close();

  const ideUnreachPage = await browser.newPage({ viewport: { width: 720, height: 520 } });
  ideUnreachPage.on('pageerror', e => errors.push(`ide-live:${e.message}`));
  await ideUnreachPage.addInitScript(({ idA, idB }) => {
    window.__inlineHostMetrics = {
      connection: 'live',
      groups: [{ id: 'gemini', name: 'Gemini', windows: { '5h': { available: true, remaining: 0.8 }, weekly: { available: true, remaining: 0.9 } } }],
      runningSessions: [
        { id: idA, title: 'IDE Current Chat', durationSec: 120, stepCount: 4, activity: { kind: 'thinking', detail: 'Active' } },
        { id: idB, title: 'IDE Other Chat', durationSec: 60, stepCount: 2, activity: { kind: 'tool', detail: 'read_file' } },
      ],
      speed: { conversationId: idA, rounds: 2, steps: 4, tps: 50, latestTps: 50, measuredRequests: 2, requests: 2, model: 'Gemini 4 Neon (High)', context: { usedTokens: 60000, maxTokens: 512000, usedFraction: 0.12, remainingFraction: 0.88, model: 'Gemini 4 Neon (High)' } },
    };
  }, { idA: cidA, idB: cidB });
  await ideUnreachPage.goto(`${base}/inline-host`, { waitUntil: 'networkidle' });
  const ideBar = ideUnreachPage.locator('#ag-pulse-status-bar');
  await ideBar.locator('#live-sessions-chip').waitFor({ state: 'visible' });
  await ideBar.locator('#live-sessions-chip').click();
  const ideCardB = ideBar.locator(`#live-card [data-live-session-id="${cidB}"]`);
  await ideCardB.waitFor({ state: 'visible' });
  await ideCardB.locator('.live-item-name').click();
  await ideCardB.locator('.live-nav-notice').waitFor({ state: 'visible' });
  assert.equal(await ideBar.locator('#live-card').isVisible(), true, 'unreachable IDE jump must keep popover visible to show inline feedback');
  await ideUnreachPage.close();

  assert.deepEqual(errors, [], 'Trusted Types CSP must produce zero page errors');
  console.log(JSON.stringify({ ok: true, auditCalls: calls.audit.length, insightsCalls: calls.insights.length, requestLogCalls: calls.requestLogs.length, pageErrors: errors }));
} finally {
  await browser.close();
  server.close();
}
