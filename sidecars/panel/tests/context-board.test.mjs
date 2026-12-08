import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  heatmapLevel,
  apportionContextCells,
  adjustCompositionWidths,
  extractTopContextItems,
  buildContextReport,
} from '../format.mjs';
const createI18n = createRequire(import.meta.url)('../../../compat/i18n.cjs');

test('heatmapLevel applies sqrt bucketing so moderate activity stays distinguishable from peak spikes', () => {
  assert.equal(heatmapLevel(0, 100), 0);
  assert.equal(heatmapLevel(-5, 100), 0);
  assert.equal(heatmapLevel(10, 0), 0);
  assert.equal(heatmapLevel(1, 100), 1);   // sqrt(0.01)*4 = 0.4 -> 1
  assert.equal(heatmapLevel(10, 100), 2);  // sqrt(0.10)*4 = 1.26 -> 2 (linear would be 1)
  assert.equal(heatmapLevel(30, 100), 3);  // sqrt(0.30)*4 = 2.19 -> 3 (linear would be 2)
  assert.equal(heatmapLevel(60, 100), 4);  // sqrt(0.60)*4 = 3.10 -> 4 (linear would be 3)
  assert.equal(heatmapLevel(100, 100), 4);
  assert.equal(heatmapLevel(250, 100), 4); // clamped
});

test('apportionContextCells apportions exactly 100 cells via Hamilton method and preserves tiny non-zero slices', () => {
  const segments = [
    { id: 'systemPrompt', tokens: 5200, fraction: 5200 / 512000 },
    { id: 'mcpTools', tokens: 160, fraction: 160 / 512000 },     // 0.03% -> still gets 1 cell
    { id: 'subagents', tokens: 340, fraction: 340 / 512000 },   // 0.07% -> still gets 1 cell
    { id: 'skills', tokens: 9347, fraction: 9347 / 512000 },
    { id: 'plugins', tokens: 1400, fraction: 1400 / 512000 },
    { id: 'rules', tokens: 6642, fraction: 6642 / 512000 },
    { id: 'tools', tokens: 7400, fraction: 7400 / 512000 },
    { id: 'chatMessages', tokens: 89511, fraction: 89511 / 512000 },
    { id: 'remaining', tokens: 392000, fraction: 392000 / 512000 },
  ];
  const cells = apportionContextCells(segments, 100);
  assert.equal(cells.length, segments.length);
  assert.equal(cells.reduce((sum, c) => sum + c.cells, 0), 100);
  assert.ok(cells.find(c => c.id === 'mcpTools').cells >= 1);
  assert.ok(cells.find(c => c.id === 'subagents').cells >= 1);
  assert.ok(cells.find(c => c.id === 'remaining').cells > 50);
  assert.deepEqual(apportionContextCells([], 100), []);
});

test('adjustCompositionWidths enforces minimum visible floor for thin slices without exceeding 100%', () => {
  const segments = [
    { id: 'mcpTools', tokens: 160, fraction: 160 / 512000 },
    { id: 'subagents', tokens: 340, fraction: 340 / 512000 },
    { id: 'chatMessages', tokens: 89511, fraction: 89511 / 512000 },
    { id: 'remaining', tokens: 421989, fraction: 421989 / 512000 },
  ];
  const widths = adjustCompositionWidths(segments, 1.6);
  assert.equal(widths.length, 4);
  assert.ok(widths[0] >= 1.6);
  assert.ok(widths[1] >= 1.6);
  const total = widths.reduce((sum, w) => sum + w, 0);
  assert.ok(total <= 100.001, `total width ${total} must not exceed 100%`);
  // Full window (no remaining) also stays <= 100%
  const full = adjustCompositionWidths([
    { id: 'mcpTools', tokens: 100, fraction: 0.001 },
    { id: 'rules', tokens: 200, fraction: 0.002 },
    { id: 'chatMessages', tokens: 99700, fraction: 0.997 },
  ], 1.6);
  assert.ok(full[0] >= 1.59 && full[1] >= 1.59);
  assert.ok(full.reduce((s, w) => s + w, 0) <= 100.001);
});

test('extractTopContextItems and buildContextReport return sanitized Top-5 items and privacy-safe plain text', () => {
  const composition = {
    usedTokens: 120000,
    maxTokens: 512000,
    segments: [
      { id: 'rules', tokens: 6642, fraction: 6642 / 512000 },
      { id: 'skills', tokens: 9347, fraction: 9347 / 512000 },
      { id: 'chatMessages', tokens: 104011, fraction: 104011 / 512000 },
      { id: 'remaining', tokens: 392000, fraction: 392000 / 512000 },
    ],
    customization: {
      available: true,
      tokens: 15989,
      drilldown: [
        {
          id: 'rules',
          name: 'Rules',
          tokens: 6642,
          children: [
            { name: '/Users/alice/.gemini/AGENTS.md', tokens: 2767 },
            { name: 'C:\\Users\\bob\\.gemini\\rules\\team.md', tokens: 3875 },
          ],
        },
        {
          id: 'skills',
          name: 'Skills',
          tokens: 9347,
          children: [
            { name: 'skill-a', tokens: 3100 },
            { name: 'skill-b', tokens: 2100 },
            { name: 'skill-c', tokens: 1900 },
            { name: 'skill-d', tokens: 1200 },
          ],
        },
      ],
    },
  };

  const top = extractTopContextItems(composition, 5);
  assert.equal(top.length, 5);
  assert.equal(top[0].name, 'team.md');
  assert.equal(top[0].path, '~\\.gemini\\rules\\team.md');
  assert.equal(top[2].name, 'AGENTS.md');
  assert.equal(top[2].path, '~/.gemini/AGENTS.md');
  assert.ok(top.every((it, i) => i === 0 || top[i - 1].tokens >= it.tokens));

  const report = buildContextReport({
    composition,
    model: 'Gemini 4 Neon (High)',
    labels: { rules: 'Rules', skills: 'Skills', chatMessages: 'Chat messages' },
  });
  assert.match(report, /Context Report · Gemini 4 Neon \(High\)/);
  assert.match(report, /120,000 \/ 512,000 tokens \(23\.4% used · 392,000 free\)/);
  assert.match(report, /- Rules: 6,642/);
  assert.match(report, /- \[Rules\] team\.md: 3,875/);
  assert.doesNotMatch(report, /alice|bob/i, 'Report must not leak local OS usernames');
});

test('compositionPieSlices builds 360-degree SVG sectors, preserves tiny slices, and handles single 100% circle', () => {
  const en = createI18n('en'), zh = createI18n('zh-CN'), tw = createI18n('zh-TW');
  assert.equal(en.t('compositionViewPie'), 'Pie');
  assert.equal(zh.t('compositionViewPie'), '饼图');
  assert.equal(tw.t('compositionViewPie'), '圓餅圖');
  assert.deepEqual(en.compositionPieSlices([]), []);
  assert.deepEqual(en.compositionPieSlices([{ id: 'chatMessages', tokens: 0, fraction: 0 }]), []);

  const multi = en.compositionPieSlices([
    { id: 'chatMessages', tokens: 89511, fraction: 89511 / 512000 },
    { id: 'skills', tokens: 9347, fraction: 9347 / 512000 },
    { id: 'mcpTools', tokens: 160, fraction: 160 / 512000 },
    { id: 'remaining', tokens: 412982, fraction: 412982 / 512000 },
  ]);
  assert.equal(multi.length, 4);
  const totalSpan = multi.reduce((sum, s) => sum + s.span, 0);
  assert.ok(Math.abs(totalSpan - 360) < 0.01, `expected 360deg total, got ${totalSpan}`);
  assert.ok(multi.find(s => s.id === 'mcpTools').span >= 3.9, 'tiny non-remaining slice keeps visible minimum angle');
  assert.equal(multi[0].startAngle, -90);
  assert.ok(multi.every(s => s.path.startsWith('M ') && s.path.endsWith(' Z') && !s.isFullCircle));

  const single = en.compositionPieSlices([{ id: 'chatMessages', tokens: 512000, fraction: 1 }]);
  assert.equal(single.length, 1);
  assert.equal(single[0].isFullCircle, true);
  assert.equal(single[0].span, 360);
  assert.match(single[0].path, /^M 70 12\.00 A 58 58 0 1 1 70 128\.00 A 58 58 0 1 1 70 12\.00 Z$/);

  const overflow = en.compositionPieSlices([
    { id: 'chatMessages', tokens: 400000, fraction: 0.78 },
    { id: 'tools', tokens: 200000, fraction: 0.39 },
  ]);
  assert.ok(Math.abs(overflow.reduce((sum, s) => sum + s.span, 0) - 360) < 0.01);
});
