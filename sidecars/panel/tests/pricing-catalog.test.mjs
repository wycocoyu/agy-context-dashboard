import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  clearDynamicPricingRules,
  estimateModelsCost,
  estimateTokenCost,
  getDynamicPricingRules,
  modelPricingRule,
  normalizePricingLookupKey,
  sanitizeDynamicPricingRule,
  setDynamicPricingRules,
} from '../pricing.mjs';
import {
  assertSafePricingUrl,
  fetchOfficialGeminiPricing,
  GeminiPricingCatalog,
  OFFICIAL_GEMINI_PRICING_URL,
  parseOfficialGeminiPricingMarkdown,
} from '../pricing-catalog.mjs';

const SAMPLE_OFFICIAL_MARKDOWN = `
# Gemini API Pricing

## Gemini Carbon {#gemini-4-carbon}

*[\`gemini-4-carbon\`](/docs/models/gemini-4-carbon)*

Standard

<table>
<thead><tr><th>Feature</th><th>Free Tier</th><th>Paid Tier, per 1M tokens in USD</th></tr></thead>
<tbody>
<tr><th>Input price</th><th>Not available</th><th>$4.00</th></tr>
<tr><td>Output price (including thinking tokens)</td><td>Not available</td><td>$20.00</td></tr>
<tr><td>Context caching price</td><td>Not available</td><td>$0.20\nImplicit caching only (explicit caching is not supported).</td></tr>
</tbody>
</table>

## Gemini Neon {#gemini-4-neon}

*[\`gemini-4-neon\`](/docs/models/gemini-4-neon)*

Standard

<table>
<thead><tr><th>Feature</th><th>Free Tier</th><th>Paid Tier, per 1M tokens in USD</th></tr></thead>
<tbody>
<tr><th>Input price</th><th>Not available</th><th>$3.00</th></tr>
<tr><td>Output price (including thinking tokens)</td><td>Not available</td><td>$15.00</td></tr>
<tr><td>Context caching price</td><td>Not available</td><td>$0.15\nImplicit caching only.</td></tr>
</tbody>
</table>

## Gemini Helium {#gemini-helium}

*[\`gemini-helium\`](/docs/models/gemini-helium)*

Standard

<table>
<thead><tr><th>Feature</th><th>Free Tier</th><th>Paid Tier, per 1M tokens in USD</th></tr></thead>
<tbody>
<tr><th>Input price</th><th>Free of charge</th><th>$1.50</th></tr>
<tr><td>Output price (including thinking tokens)</td><td>Free of charge</td><td>$7.50</td></tr>
<tr><td>Context caching price</td><td>Free of charge</td><td>$0.075\nImplicit caching only.</td></tr>
</tbody>
</table>

## Gemini Lithium {#gemini-lithium}

*[\`gemini-lithium\`](/docs/models/gemini-lithium)*

Standard

<table>
<thead><tr><th>Feature</th><th>Free Tier</th><th>Paid Tier, per 1M tokens in USD</th></tr></thead>
<tbody>
<tr><th>Input price</th><th>Free of charge</th><th>$0.80 (text / image / video)\n$1.20 (audio)</th></tr>
<tr><td>Output price (including thinking tokens)</td><td>Free of charge</td><td>$4.00</td></tr>
<tr><td>Context caching price</td><td>Free of charge</td><td>$0.04 (text / image / video)\n$0.08 (audio)\n$1.00 / 1,000,000 tokens per hour (storage price)</td></tr>
</tbody>
</table>

## Gemini 3.8 Flash {#gemini-3.8-flash}

*[\`gemini-3.8-flash\`](/docs/models/gemini-3.8-flash)*

Standard

<table>
<thead><tr><th>Feature</th><th>Free Tier</th><th>Paid Tier, per 1M tokens in USD</th></tr></thead>
<tbody>
<tr><th>Input price</th><th>Free of charge</th><th>$0.75 through December 31, 2026.\n$1.50 starting January 1, 2027.</th></tr>
<tr><td>Output price (including thinking tokens)</td><td>Free of charge</td><td>$3.75 through December 31, 2026.\n$7.50 starting January 1, 2027.</td></tr>
<tr><td>Context caching price</td><td>Free of charge</td><td>$0.075 through December 31, 2026.\n$0.15 starting January 1, 2027.\n$0.50 / 1,000,000 tokens per hour (storage price) through December 31, 2026.</td></tr>
</tbody>
</table>

## Gemini 3.1 Pro Preview {#gemini-3.1-pro-preview}

*[\`gemini-3.1-pro-preview\`](/docs/models/gemini-3.1-pro-preview)*

Standard

<table>
<thead><tr><th>Feature</th><th>Free Tier</th><th>Paid Tier, per 1M tokens in USD</th></tr></thead>
<tbody>
<tr><th>Input price</th><th>Not available</th><th>$2.00, prompts <= 200k tokens\n$4.00, prompts > 200k tokens</th></tr>
<tr><td>Output price (including thinking tokens)</td><td>Not available</td><td>$12.00, prompts <= 200k tokens\n$18.00, prompts > 200k</td></tr>
<tr><td>Context caching price</td><td>Not available</td><td>$0.20, prompts <= 200k tokens\n$0.40, prompts > 200k\n$4.50 / 1,000,000 tokens per hour (storage price)</td></tr>
</tbody>
</table>

## Gemini 3.8 Flash TTS {#gemini-3.8-flash-tts}

*[\`gemini-3.8-flash-tts\`](/docs/models/gemini-3.8-flash-tts)*

Standard

<table>
<thead><tr><th>Feature</th><th>Free Tier</th><th>Paid Tier, per 1M tokens in USD</th></tr></thead>
<tbody>
<tr><th>Input price</th><th>Free</th><th>$0.50 (text)</th></tr>
<tr><td>Output price</td><td>Free</td><td>$9.00 (audio)</td></tr>
</tbody>
</table>

## Gemini Nano Banana 3 {#gemini-nano-banana-3}

*[\`gemini-nano-banana-3\`](/docs/models/gemini-nano-banana-3)*

Standard

<table>
<thead><tr><th>Feature</th><th>Free Tier</th><th>Paid Tier, per 1M tokens in USD</th></tr></thead>
<tbody>
<tr><th>Input price</th><th>Free</th><th>$1.50</th></tr>
<tr><td>Output price</td><td>Free</td><td>$7.50</td></tr>
</tbody>
</table>

## Gemini 4 Live {#gemini-4-live}

*[\`gemini-4-live\`](/docs/models/gemini-4-live)*

Standard

<table>
<thead><tr><th>Feature</th><th>Free Tier</th><th>Paid Tier, per 1M tokens in USD</th></tr></thead>
<tbody>
<tr><th>Input price</th><th>Free</th><th>$0.75 (text)</th></tr>
<tr><td>Output price</td><td>Free</td><td>$4.50 (text)</td></tr>
</tbody>
</table>

## Gemini Embedding 2 {#gemini-embedding-2}

*[\`gemini-embedding-2\`](/docs/models/gemini-embedding-2)*

Standard

<table>
<thead><tr><th>Feature</th><th>Free Tier</th><th>Paid Tier, per 1M tokens in USD</th></tr></thead>
<tbody>
<tr><th>Input price</th><th>Free</th><th>$0.15</th></tr>
<tr><td>Output price</td><td>Free</td><td>Not applicable</td></tr>
</tbody>
</table>
`;

function mockResponse(body, { status = 200, contentType = 'text/markdown; charset=utf-8', headers = {} } = {}) {
  const bytes = Buffer.from(body, 'utf8');
  const map = new Map(Object.entries({
    'content-type': contentType,
    ...headers,
  }).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    headers: { get: name => map.get(String(name).toLowerCase()) ?? null },
    body: {
      getReader() {
        let sent = false;
        return {
          async read() {
            if (sent) return { done: true, value: undefined };
            sent = true;
            return { done: false, value: new Uint8Array(bytes) };
          },
          async cancel() {},
          releaseLock() {},
        };
      },
    },
    async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); },
  };
}

test('parseOfficialGeminiPricingMarkdown parses standard, scheduled, and long-context Gemini models while excluding media models', () => {
  const parsed = parseOfficialGeminiPricingMarkdown(SAMPLE_OFFICIAL_MARKDOWN);
  const byKey = new Map(parsed.map(item => [item.key, item]));

  assert.equal(byKey.has('gemini-4-carbon'), true);
  assert.equal(byKey.has('gemini-4-neon'), true);
  assert.equal(byKey.has('gemini-helium'), true);
  assert.equal(byKey.has('gemini-lithium'), true);
  assert.equal(byKey.has('gemini-3.8-flash'), true);
  assert.equal(byKey.has('gemini-3.1-pro-preview'), true);

  // Non-chat models are strictly excluded.
  assert.equal(byKey.has('gemini-3.8-flash-tts'), false);
  assert.equal(byKey.has('gemini-nano-banana-3'), false);
  assert.equal(byKey.has('gemini-4-live'), false);
  assert.equal(byKey.has('gemini-embedding-2'), false);

  // Renamed title without "4" is automatically indexed alongside the slug.
  assert.ok(byKey.get('gemini-4-carbon').matchKeys.includes('gemini-carbon'));
  assert.ok(byKey.get('gemini-4-neon').matchKeys.includes('gemini-neon'));

  // Text rate wins over audio rate and storage-per-hour rate is ignored.
  const lithium = byKey.get('gemini-lithium');
  assert.equal(lithium.input, 0.80);
  assert.equal(lithium.cacheRead, 0.04);
  assert.equal(lithium.cacheWrite, 0);
  assert.equal(lithium.output, 4.00);

  // Scheduled cutover parsed accurately.
  const flash38 = byKey.get('gemini-3.8-flash');
  assert.equal(flash38.input, 0.75);
  assert.equal(flash38.output, 3.75);
  assert.equal(flash38.cacheRead, 0.075);
  assert.equal(flash38.scheduledFrom, '2027-01-01');
  assert.deepEqual(flash38.scheduled, { input: 1.50, cacheRead: 0.15, cacheWrite: 0, output: 7.50 });

  // Long-context threshold (> 200k) preserved without HTML tag stripping corrupting "<= 200k".
  const pro31 = byKey.get('gemini-3.1-pro-preview');
  assert.equal(pro31.input, 2.00);
  assert.equal(pro31.output, 12.00);
  assert.equal(pro31.cacheRead, 0.20);
  assert.equal(pro31.longAt, 200_000);
  assert.deepEqual(pro31.long, { input: 4.00, cacheRead: 0.40, cacheWrite: 0, output: 18.00 });
  assert.ok(pro31.matchKeys.includes('gemini-3.1-pro'));
});

test('dynamic pricing rules price newly synced Gemini models safely without affecting negative boundaries', t => {
  t.after(() => clearDynamicPricingRules());

  // Before syncing, hypothetical future Gemini Lithium is unknown.
  assert.equal(modelPricingRule('Gemini Lithium (High)'), null);

  const parsed = parseOfficialGeminiPricingMarkdown(SAMPLE_OFFICIAL_MARKDOWN);
  const count = setDynamicPricingRules(parsed);
  assert.equal(count, 6);
  assert.equal(getDynamicPricingRules().length, 6);

  for (const variant of [
    'Gemini Lithium (High)',
    'Gemini Lithium (XHigh)',
    'Gemini Lithium (Medium) (Trial)',
    'gemini-lithium-low',
    'word/gemini-lithium-high@default',
  ]) {
    assert.equal(modelPricingRule(variant)?.key, 'gemini-lithium', variant);
  }

  const cost = estimateTokenCost('Gemini Lithium (High)', {
    uncached: 1_000_000,
    cacheRead: 1_000_000,
    cacheWrite: 500_000,
    output: 1_000_000,
  });
  assert.equal(cost.rateKey, 'gemini-lithium');
  assert.ok(Math.abs(cost.totalUsd - (0.80 + 0.04 + 4.00)) < 1e-9);

  const agg = estimateModelsCost({
    'Gemini Lithium (High)': { uncached: 1_000_000, cacheRead: 0, cacheWrite: 0, output: 100_000 },
    'Gemini Helium (High)': { uncached: 1_000_000, cacheRead: 0, cacheWrite: 0, output: 100_000 },
  });
  assert.equal(agg.complete, true);
  assert.equal(agg.pricedModels, 2);
  assert.ok(Math.abs(agg.totalUsd - ((0.80 + 0.40) + (1.50 + 0.75))) < 1e-9);

  // Built-in historical scheduled cutover remains intact even when dynamic catalog is loaded.
  const carbonPre = estimateTokenCost('Gemini 4 Carbon (High)', {
    uncached: 1_000_000,
    cacheRead: 1_000_000,
    cacheWrite: 0,
    output: 1_000_000,
  }, { date: '2026-11-30' });
  assert.ok(Math.abs(carbonPre.totalUsd - (2.00 + 0.10 + 10.00)) < 1e-9);

  // Negative boundaries: lite variants, non-text media, BYOM, perplexity wrappers stay unpriced.
  for (const unknown of [
    'Gemini Lithium-Lite (High)',
    'gemini-lithium-tts',
    'gemini-lithium-live',
    'perplexity/gemini-lithium',
    'Gemini Lithium (Internal BYOM)',
  ]) {
    assert.equal(modelPricingRule(unknown), null, unknown);
  }

  // Sanitizer rejects out-of-bounds, non-Gemini, or poisoned entries.
  assert.equal(sanitizeDynamicPricingRule({ key: 'claude-opus-9', input: 1, output: 5 }), null);
  assert.equal(sanitizeDynamicPricingRule({ key: 'gemini-poison', input: 9999, output: 5 }), null);
  assert.equal(sanitizeDynamicPricingRule({ key: 'gemini-poison', input: -1, output: 5 }), null);
  assert.equal(sanitizeDynamicPricingRule({ key: 'gemini-poison', input: 1, cacheRead: 5, output: 5 }), null);
  assert.equal(normalizePricingLookupKey('Gemini 4.5 Flash (XHigh)'), 'gemini-4.5-flash');
});

test('fetchOfficialGeminiPricing enforces HTTPS allowlist, safe redirects, content-type, and byte caps', async () => {
  assert.throws(() => assertSafePricingUrl('http://aistudio.google.com/docs/pricing'), { code: 'UNSAFE_PROTOCOL' });
  assert.throws(() => assertSafePricingUrl('https://evil.example/docs/pricing'), { code: 'UNSAFE_HOST' });
  assert.throws(() => assertSafePricingUrl('https://aistudio.google.com:8443/docs/pricing'), { code: 'UNSAFE_HOST' });
  assert.throws(() => assertSafePricingUrl('https://user:pass@aistudio.google.com/docs/pricing'), { code: 'UNSAFE_HOST' });
  assert.throws(() => assertSafePricingUrl('https://aistudio.google.com/other/path'), { code: 'UNSAFE_PATH' });
  assert.equal(assertSafePricingUrl(OFFICIAL_GEMINI_PRICING_URL), OFFICIAL_GEMINI_PRICING_URL);
  assert.equal(assertSafePricingUrl('https://ai.google.dev/gemini-api/docs/pricing.md'), 'https://ai.google.dev/gemini-api/docs/pricing.md');

  // Cross-host redirect to non-allowlisted host is blocked.
  await assert.rejects(
    fetchOfficialGeminiPricing({
      fetchImpl: async () => mockResponse('', { status: 302, headers: { location: 'https://evil.example/pricing.md' } }),
    }),
    { code: 'UNSAFE_HOST' },
  );

  // Allowlisted redirect from ai.google.dev -> aistudio.google.com succeeds with anonymous GET.
  let calls = 0;
  const seenOpts = [];
  const res = await fetchOfficialGeminiPricing({
    url: 'https://ai.google.dev/gemini-api/docs/pricing.md',
    fetchImpl: async (url, opts) => {
      calls++;
      seenOpts.push({ url, opts });
      if (calls === 1) {
        return mockResponse('', { status: 301, headers: { location: 'https://aistudio.google.com/docs/pricing' } });
      }
      return mockResponse(SAMPLE_OFFICIAL_MARKDOWN);
    },
  });
  assert.equal(calls, 2);
  assert.equal(res.models.length, 6);
  assert.equal(seenOpts[0].opts.credentials, 'omit');
  assert.equal(seenOpts[0].opts.redirect, 'manual');

  // HTML error/CAPTCHA pages are rejected.
  await assert.rejects(
    fetchOfficialGeminiPricing({
      fetchImpl: async () => mockResponse('<html>blocked</html>', { contentType: 'text/html' }),
    }),
    { code: 'UNEXPECTED_CONTENT_TYPE' },
  );

  // Oversized response is rejected.
  await assert.rejects(
    fetchOfficialGeminiPricing({
      maxBytes: 1024,
      fetchImpl: async () => mockResponse(SAMPLE_OFFICIAL_MARKDOWN),
    }),
    { code: 'RESPONSE_TOO_LARGE' },
  );

  // Truncated/insufficient model catalog is rejected fail-closed.
  await assert.rejects(
    fetchOfficialGeminiPricing({
      fetchImpl: async () => mockResponse('## Gemini OnlyOne {#gemini-only}\n<table><tr><th>Feature</th><th>Free</th><th>Paid Tier</th></tr><tr><td>Input price</td><td>-</td><td>$1</td></tr><tr><td>Output price</td><td>-</td><td>$2</td></tr></table>'),
    }),
    { code: 'INSUFFICIENT_MODELS' },
  );
});

test('GeminiPricingCatalog caches atomically, respects TTL and backoff, and recovers from corrupt cache', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ag-pricing-cat-'));
  t.after(async () => {
    clearDynamicPricingRules();
    await rm(dir, { recursive: true, force: true });
  });

  let clock = Date.parse('2026-12-20T00:00:00Z');
  let fetchCount = 0;
  let shouldFail = false;

  const catalog = new GeminiPricingCatalog({
    dataDir: dir,
    now: () => clock,
    ttlMs: 24 * 60 * 60 * 1000,
    retryMs: 15 * 60 * 1000,
    fetchImpl: async () => {
      fetchCount++;
      if (shouldFail) throw new Error('offline');
      return mockResponse(SAMPLE_OFFICIAL_MARKDOWN);
    },
  });

  // First sync fetches and persists cache.
  const first = await catalog.sync();
  assert.equal(first.synced, true);
  assert.equal(first.loadedCount, 6);
  assert.equal(fetchCount, 1);

  const saved = JSON.parse(await readFile(join(dir, 'pricing-catalog-v1.json'), 'utf8'));
  assert.equal(saved.version, 1);
  assert.equal(saved.models.length, 6);

  // Second sync inside TTL is skipped without hitting network.
  clock += 60 * 60 * 1000;
  const skipped = await catalog.sync();
  assert.equal(skipped.skipped, 'fresh');
  assert.equal(fetchCount, 1);

  // Cold restart loads persisted cache without any network call.
  clearDynamicPricingRules();
  assert.equal(modelPricingRule('Gemini Lithium (High)'), null);
  const cold = new GeminiPricingCatalog({
    dataDir: dir,
    now: () => clock,
    fetchImpl: async () => { throw new Error('must not fetch during load'); },
  });
  assert.equal(await cold.load(), 6);
  assert.equal(modelPricingRule('Gemini Lithium (High)')?.key, 'gemini-lithium');

  // After TTL expires and network fails, backoff prevents hammering and existing rules survive.
  clock += 25 * 60 * 60 * 1000;
  shouldFail = true;
  const failed = await catalog.sync();
  assert.equal(failed.synced, false);
  assert.equal(fetchCount, 2);
  assert.equal(modelPricingRule('Gemini Lithium (High)')?.key, 'gemini-lithium');

  clock += 5 * 60 * 1000;
  const backedOff = await catalog.sync();
  assert.equal(backedOff.skipped, 'backoff');
  assert.equal(fetchCount, 2);

  // Corrupt disk cache fails closed safely with zero throw.
  await writeFile(join(dir, 'pricing-catalog-v1.json'), '{not-valid-json', 'utf8');
  const corrupt = new GeminiPricingCatalog({ dataDir: dir });
  assert.equal(await corrupt.load(), 0);
});
