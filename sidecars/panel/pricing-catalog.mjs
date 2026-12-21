// Safe, bounded synchronization of official public Gemini API pricing.
// Fetches only the pinned anonymous HTTPS markdown page on ai.google.dev,
// validates all parsed rates fail-closed, caches atomically in local dataDir,
// and never sends user credentials, telemetry, or conversation metadata.
import { mkdir, open, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  normalizePricingLookupKey,
  sanitizeDynamicPricingRule,
  setDynamicPricingRules,
} from './pricing.mjs';

export const OFFICIAL_GEMINI_PRICING_URL = 'https://aistudio.google.com/docs/pricing';
const ALLOWED_PRICING_PATHS = new Map([
  ['aistudio.google.com', '/docs/pricing'],
  ['ai.google.dev', '/gemini-api/docs/pricing'],
]);
export const MAX_PRICING_DOC_BYTES = 512 * 1024;
const MAX_CACHE_BYTES = 64 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 2;
export const MIN_VALID_CATALOG_MODELS = 4;
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const BASE_RETRY_MS = 15 * 60 * 1000;
const MAX_RETRY_MS = 6 * 60 * 60 * 1000;
const CACHE_FILENAME = 'pricing-catalog-v1.json';

const EXCLUDED_SECTION_RE = /\b(?:tts|image|live|transcribe|omni|embedding|lyria|genie|decision|robotics|nano[\s-]*banana|gemma)\b/i;
const STORAGE_OR_NON_TOKEN_RE = /storage price|per hour|per image|per 10s|per 1,000|\/min\b|requests? per/i;
const MONTHS = new Map([
  ['january', '01'], ['february', '02'], ['march', '03'], ['april', '04'],
  ['may', '05'], ['june', '06'], ['july', '07'], ['august', '08'],
  ['september', '09'], ['october', '10'], ['november', '11'], ['december', '12'],
]);

/**
 * Enforce strict HTTPS allowlist for official Gemini pricing fetches.
 */
export function assertSafePricingUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || ''));
  } catch {
    throw Object.assign(new Error('Invalid pricing URL'), { code: 'INVALID_URL' });
  }
  if (parsed.protocol !== 'https:') {
    throw Object.assign(new Error('Pricing URL must use HTTPS'), { code: 'UNSAFE_PROTOCOL' });
  }
  const host = parsed.hostname.toLowerCase();
  const allowedPathPrefix = ALLOWED_PRICING_PATHS.get(host);
  if (!allowedPathPrefix || parsed.port !== '' || parsed.username !== '' || parsed.password !== '') {
    throw Object.assign(new Error('Pricing URL host is not allowlisted'), { code: 'UNSAFE_HOST' });
  }
  if (!parsed.pathname.startsWith(allowedPathPrefix)) {
    throw Object.assign(new Error('Pricing URL path is not allowlisted'), { code: 'UNSAFE_PATH' });
  }
  return parsed.toString();
}

function decodeHtmlText(raw) {
  return String(raw || '')
    // Strip only real HTML tags so comparison operators like "<= 200k" survive.
    .replace(/<\/?[a-z][a-z0-9]*(?:\s[^>]*)?>/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\\+/g, '\n');
}

function parseMonthDayYear(text) {
  const m = String(text || '').match(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2}),\s*(20\d{2})\b/i);
  if (!m) return null;
  const month = MONTHS.get(m[1].toLowerCase());
  const day = Number(m[2]);
  const year = Number(m[3]);
  if (!month || !Number.isInteger(day) || day < 1 || day > 31) return null;
  const iso = `${year}-${month}-${String(day).padStart(2, '0')}`;
  const check = new Date(`${iso}T00:00:00Z`);
  if (!Number.isFinite(check.getTime()) || check.toISOString().slice(0, 10) !== iso) return null;
  return iso;
}

function parseTokenThreshold(text) {
  const m = String(text || '').match(/>\s*(\d+(?:\.\d+)?)\s*([km])\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  const mult = m[2].toLowerCase() === 'm' ? 1_000_000 : 1_000;
  const tokens = Math.round(n * mult);
  return Number.isSafeInteger(tokens) && tokens >= 10_000 && tokens <= 10_000_000 ? tokens : null;
}

function parseUsdTokenRate(clause) {
  const m = String(clause || '').match(/\$(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const value = Number(m[1]);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function parseRateCell(rawCell, { isCache = false } = {}) {
  const decoded = decodeHtmlText(rawCell);
  const trimmed = decoded.replace(/\s+/g, ' ').trim();
  if (!trimmed || /^not (?:available|applicable)\b/i.test(trimmed)) {
    return isCache ? { base: 0 } : null;
  }

  // Split into individual pricing statements while preserving line structure.
  const clauses = decoded
    .split(/\r?\n|(?<=\.)\s+(?=\$)/)
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  let base = null;
  let longAt = null;
  let longRate = null;
  let scheduledFrom = null;
  let scheduledRate = null;

  for (const clause of clauses) {
    if (STORAGE_OR_NON_TOKEN_RE.test(clause)) continue;
    // Skip audio-only lines when a text rate exists on another line.
    if (/\(audio\)/i.test(clause) && !/\btext\b/i.test(clause)) continue;
    const rate = parseUsdTokenRate(clause);
    if (rate === null) continue;

    if (/\bstarting\b/i.test(clause)) {
      const iso = parseMonthDayYear(clause);
      if (iso && scheduledRate === null) {
        scheduledFrom = iso;
        scheduledRate = rate;
        continue;
      }
    }
    if (/prompts?\s*>/i.test(clause)) {
      const threshold = parseTokenThreshold(clause);
      if (threshold !== null && longRate === null) {
        longAt = threshold;
        longRate = rate;
        continue;
      }
    }
    if (base === null) {
      base = rate;
    }
  }

  if (base === null) return isCache ? { base: 0 } : null;
  return {
    base,
    ...(longAt !== null && longRate !== null ? { longAt, longRate } : {}),
    ...(scheduledFrom !== null && scheduledRate !== null ? { scheduledFrom, scheduledRate } : {}),
  };
}

function extractFirstStandardTable(section) {
  const tableMatch = section.match(/<table>([\s\S]*?)<\/table>/i);
  if (!tableMatch) return null;
  const beforeTable = section.slice(0, tableMatch.index);
  const lastLines = beforeTable.split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(-3).join(' ');
  if (/\b(?:batch|flex|priority)\b/i.test(lastLines) && !/\bstandard\b/i.test(lastLines)) return null;

  const tableHtml = tableMatch[1];
  const rows = [];
  for (const trMatch of tableHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [];
    for (const cellMatch of trMatch[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)) {
      cells.push(cellMatch[1]);
    }
    if (cells.length >= 2) rows.push(cells);
  }
  return rows.length ? rows : null;
}

/**
 * Parse official Google Gemini API pricing markdown into validated dynamic pricing entries.
 * Only parses standard paid-tier token rates for chat/text Gemini models.
 */
export function parseOfficialGeminiPricingMarkdown(markdown) {
  if (typeof markdown !== 'string' || !markdown || markdown.length > MAX_PRICING_DOC_BYTES) return [];

  const sections = markdown.split(/\r?\n(?=##\s)/);
  const entries = [];
  const seenKeys = new Set();

  for (const section of sections) {
    const firstNewline = section.indexOf('\n');
    const heading = (firstNewline === -1 ? section : section.slice(0, firstNewline)).trim();
    const headMatch = heading.match(/^##\s+(.+?)(?:\s*\{#([^}]+)\})?\s*$/);
    if (!headMatch) continue;

    const rawTitle = headMatch[1].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
    const anchor = (headMatch[2] || '').trim().toLowerCase();
    if (!/^gemini\b/i.test(rawTitle) && !/^gemini-/i.test(anchor)) continue;
    if (EXCLUDED_SECTION_RE.test(rawTitle) || EXCLUDED_SECTION_RE.test(anchor)) continue;

    const rows = extractFirstStandardTable(section);
    if (!rows) continue;

    // Identify the Paid Tier column from the header row.
    const headerCells = rows[0].map(cell => decodeHtmlText(cell).replace(/\s+/g, ' ').trim());
    let paidCol = headerCells.findIndex(h => /paid tier/i.test(h));
    if (paidCol < 0) paidCol = headerCells.length >= 3 ? 2 : 1;

    const findRow = labelRe => rows.find(cells => labelRe.test(decodeHtmlText(cells[0]).replace(/\s+/g, ' ').trim()));
    const inputRow = findRow(/^input price\b/i);
    const outputRow = findRow(/^output price\b/i);
    const cacheRow = findRow(/^context caching price\b/i);
    if (!inputRow || !outputRow) continue;

    const inputParsed = parseRateCell(inputRow[paidCol] ?? inputRow[inputRow.length - 1]);
    const outputParsed = parseRateCell(outputRow[paidCol] ?? outputRow[outputRow.length - 1]);
    if (!inputParsed || !outputParsed) continue;
    const cacheParsed = cacheRow
      ? parseRateCell(cacheRow[paidCol] ?? cacheRow[cacheRow.length - 1], { isCache: true })
      : { base: 0 };

    // Collect model slugs from the section intro (before the first table).
    const tablePos = section.search(/<table\b/i);
    const intro = section.slice(0, tablePos > 0 ? Math.min(tablePos, 900) : 900);
    const slugs = [];
    for (const slugMatch of intro.matchAll(/`([a-z0-9][a-z0-9._-]+)`/gi)) {
      const slug = slugMatch[1].toLowerCase();
      if (/^gemini-/i.test(slug) && !EXCLUDED_SECTION_RE.test(slug)) slugs.push(slug);
    }

    const canonicalKey = normalizePricingLookupKey(slugs[0] || anchor || rawTitle);
    if (!canonicalKey || seenKeys.has(canonicalKey)) continue;

    const matchKeys = [];
    for (const candidate of [...slugs, anchor, rawTitle]) {
      const norm = normalizePricingLookupKey(candidate);
      if (!norm) continue;
      matchKeys.push(norm);
      if (norm.endsWith('-preview') && norm.length > 15) {
        matchKeys.push(norm.slice(0, -'-preview'.length));
      }
    }

    const candidateRule = {
      key: canonicalKey,
      matchKeys,
      input: inputParsed.base,
      cacheRead: cacheParsed?.base ?? 0,
      cacheWrite: 0,
      output: outputParsed.base,
    };

    const longAt = inputParsed.longAt ?? outputParsed.longAt ?? cacheParsed?.longAt ?? null;
    if (longAt !== null && (inputParsed.longRate !== undefined || outputParsed.longRate !== undefined)) {
      candidateRule.longAt = longAt;
      candidateRule.long = {
        input: inputParsed.longRate ?? inputParsed.base,
        cacheRead: cacheParsed?.longRate ?? cacheParsed?.base ?? 0,
        cacheWrite: 0,
        output: outputParsed.longRate ?? outputParsed.base,
      };
    }

    const scheduledFrom = inputParsed.scheduledFrom || outputParsed.scheduledFrom || cacheParsed?.scheduledFrom || null;
    if (scheduledFrom && (inputParsed.scheduledRate !== undefined || outputParsed.scheduledRate !== undefined)) {
      candidateRule.scheduledFrom = scheduledFrom;
      candidateRule.scheduled = {
        input: inputParsed.scheduledRate ?? inputParsed.base,
        cacheRead: cacheParsed?.scheduledRate ?? cacheParsed?.base ?? 0,
        cacheWrite: 0,
        output: outputParsed.scheduledRate ?? outputParsed.base,
      };
    }

    const sanitized = sanitizeDynamicPricingRule(candidateRule);
    if (!sanitized) continue;
    seenKeys.add(sanitized.key);
    entries.push(sanitized);
  }

  return entries;
}

async function readBoundedResponseText(response, maxBytes = MAX_PRICING_DOC_BYTES) {
  const contentLength = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw Object.assign(new Error('Pricing document exceeds byte budget'), { code: 'RESPONSE_TOO_LARGE' });
  }
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch {}
          throw Object.assign(new Error('Pricing document exceeds byte budget'), { code: 'RESPONSE_TOO_LARGE' });
        }
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
      }
    } finally {
      try { reader.releaseLock(); } catch {}
    }
    return Buffer.concat(chunks, total).toString('utf8');
  }
  const buf = Buffer.from(await response.arrayBuffer());
  if (buf.byteLength > maxBytes) {
    throw Object.assign(new Error('Pricing document exceeds byte budget'), { code: 'RESPONSE_TOO_LARGE' });
  }
  return buf.toString('utf8');
}

/**
 * Fetch and parse official Gemini pricing markdown with strict allowlist,
 * redirect validation, timeout, and response byte bounds.
 */
export async function fetchOfficialGeminiPricing({
  url = OFFICIAL_GEMINI_PRICING_URL,
  fetchImpl = globalThis.fetch,
  timeoutMs = FETCH_TIMEOUT_MS,
  maxBytes = MAX_PRICING_DOC_BYTES,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw Object.assign(new Error('Fetch API unavailable'), { code: 'FETCH_UNAVAILABLE' });
  }
  let currentUrl = assertSafePricingUrl(url);
  let response = null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
    response = await fetchImpl(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      credentials: 'omit',
      headers: {
        Accept: 'text/markdown, text/plain;q=0.9',
      },
      ...(signal ? { signal } : {}),
    });

    const status = Number(response?.status || 0);
    if (status >= 300 && status < 400) {
      const location = response.headers?.get?.('location');
      if (!location || hop === MAX_REDIRECTS) {
        throw Object.assign(new Error('Too many or empty redirects'), { code: 'UNSAFE_REDIRECT' });
      }
      currentUrl = assertSafePricingUrl(new URL(location, currentUrl).toString());
      continue;
    }
    if (status !== 200) {
      throw Object.assign(new Error(`Unexpected HTTP status ${status}`), { code: 'HTTP_ERROR', status });
    }
    break;
  }

  const contentType = String(response.headers?.get?.('content-type') || '').toLowerCase();
  if (contentType && !/^text\/(?:markdown|plain)\b/.test(contentType)) {
    throw Object.assign(new Error('Unexpected pricing content type'), { code: 'UNEXPECTED_CONTENT_TYPE' });
  }

  const markdown = await readBoundedResponseText(response, maxBytes);
  const models = parseOfficialGeminiPricingMarkdown(markdown);
  if (models.length < MIN_VALID_CATALOG_MODELS) {
    throw Object.assign(new Error('Parsed pricing catalog failed minimum model count check'), { code: 'INSUFFICIENT_MODELS' });
  }
  return { source: currentUrl, models };
}

async function readBoundedFile(file, maxBytes = MAX_CACHE_BYTES) {
  const handle = await open(file, 'r');
  try {
    const info = await handle.stat();
    if (info.size > maxBytes) throw Object.assign(new Error('Pricing cache exceeds read budget'), { code: 'CACHE_TOO_LARGE' });
    const buf = Buffer.allocUnsafe(info.size);
    let offset = 0;
    while (offset < info.size) {
      const { bytesRead } = await handle.read(buf, offset, info.size - offset, null);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    return buf.subarray(0, offset).toString('utf8');
  } finally {
    await handle.close();
  }
}

async function atomicWriteJson(file, payload) {
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    await writeFile(temp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    await rename(temp, file);
  } catch (err) {
    try { await unlink(temp); } catch {}
    throw err;
  }
}

/**
 * Manages cached and passively refreshed official Gemini pricing rules.
 * Always fails closed to cached or built-in rates without disrupting callers.
 */
export class GeminiPricingCatalog {
  constructor({
    dataDir = null,
    file = null,
    url = OFFICIAL_GEMINI_PRICING_URL,
    fetchImpl = globalThis.fetch,
    now = Date.now,
    ttlMs = DEFAULT_TTL_MS,
    retryMs = BASE_RETRY_MS,
    onUpdate = setDynamicPricingRules,
  } = {}) {
    this.file = file || (dataDir ? join(dataDir, CACHE_FILENAME) : null);
    this.url = url;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.ttlMs = ttlMs;
    this.retryMs = retryMs;
    this.onUpdate = onUpdate;
    this.pending = null;
    this.fetchedAt = 0;
    this.lastFailureAt = 0;
    this.failures = 0;
    this.lastError = null;
    this.loadedCount = 0;
  }

  status() {
    return {
      source: OFFICIAL_GEMINI_PRICING_URL,
      loadedCount: this.loadedCount,
      fetchedAt: this.fetchedAt > 0 ? new Date(this.fetchedAt).toISOString() : null,
      lastError: this.lastError,
    };
  }

  async load() {
    if (!this.file) return 0;
    try {
      const raw = await readBoundedFile(this.file, MAX_CACHE_BYTES);
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
      if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.models)) return 0;
      const valid = parsed.models.map(sanitizeDynamicPricingRule).filter(Boolean);
      if (valid.length < MIN_VALID_CATALOG_MODELS) return 0;
      const count = typeof this.onUpdate === 'function' ? this.onUpdate(valid) : valid.length;
      this.loadedCount = count;
      const savedMs = typeof parsed.fetchedAt === 'string' ? Date.parse(parsed.fetchedAt) : NaN;
      if (Number.isFinite(savedMs) && savedMs > 0) this.fetchedAt = savedMs;
      return count;
    } catch {
      return 0;
    }
  }

  async sync({ force = false } = {}) {
    if (this.pending) return this.pending;
    const now = this.now();
    if (!force) {
      if (this.fetchedAt > 0 && now - this.fetchedAt < this.ttlMs) {
        return { synced: false, skipped: 'fresh', loadedCount: this.loadedCount };
      }
      if (this.failures > 0 && this.lastFailureAt > 0) {
        const backoff = Math.min(MAX_RETRY_MS, this.retryMs * (2 ** Math.min(this.failures - 1, 4)));
        if (now - this.lastFailureAt < backoff) {
          return { synced: false, skipped: 'backoff', loadedCount: this.loadedCount };
        }
      }
    }

    this.pending = (async () => {
      try {
        const { source, models } = await fetchOfficialGeminiPricing({
          url: this.url,
          fetchImpl: this.fetchImpl,
        });
        const count = typeof this.onUpdate === 'function' ? this.onUpdate(models) : models.length;
        const ts = this.now();
        this.loadedCount = count;
        this.fetchedAt = ts;
        this.failures = 0;
        this.lastFailureAt = 0;
        this.lastError = null;
        if (this.file) {
          await atomicWriteJson(this.file, {
            version: 1,
            source,
            fetchedAt: new Date(ts).toISOString(),
            models,
          }).catch(() => {});
        }
        return { synced: true, loadedCount: count };
      } catch (err) {
        this.failures++;
        this.lastFailureAt = this.now();
        this.lastError = typeof err?.code === 'string' ? err.code : 'FETCH_ERROR';
        return { synced: false, error: this.lastError, loadedCount: this.loadedCount };
      } finally {
        this.pending = null;
      }
    })();
    return this.pending;
  }
}
