import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const CLI_GATEWAY = 'http://127.0.0.1:3436';
const WINDOW_KEYS = new Map([['7 days', 'weekly'], ['Total credits', 'credits']]);
const PROVIDER_ID = /^[a-z][a-z0-9-]{0,31}$/;
const PLAN_LABEL = /^[a-z][a-z0-9]*(?:[ _.-][a-z0-9]+){0,3}$/i;
const UNIT_LABEL = /^[a-z][a-z0-9 _-]{0,15}$/i;
const LABEL_SEPARATOR = '\u00b7';
const EFFORT_SUFFIX = /\s*\([^()]{1,24}\)$/;
const EFFORT_TAIL = /^ [a-z0-9][a-z0-9 ._-]{0,23}$/i;

function localGateway(value) {
  if (typeof value !== 'string') return null;
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url?.protocol !== 'http:' || url.username || url.password) return null;
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return null;
  url.hostname = '127.0.0.1';
  return url.origin;
}

async function readSettings(file) {
  try {
    return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

async function configuredGateway(home) {
  const desktop = await readSettings(join(home, '.antigravity', 'settings.json'));
  if (desktop?.gateway) return desktop.gateway.enabled === true ? localGateway(desktop.gateway.url) : null;
  const cli = await readSettings(join(home, '.gemini', 'antigravity-cli', 'settings.json'));
  const models = Object.keys(cli?.customModelsConfig?.customModels ?? {});
  return models.some(model => model.startsWith('magpie/')) ? CLI_GATEWAY : null;
}

function projectQuotas(payload) {
  if (payload?.object !== 'list' || !Array.isArray(payload.data)) return null;
  const providers = new Map();
  const names = new Map();
  for (const entry of payload.data) {
    const provider = entry?.provider;
    if (typeof provider !== 'string' || !PROVIDER_ID.test(provider)) continue;
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    const key = name.toLowerCase();
    if (name) {
      const known = names.get(key);
      names.set(key, { name: known?.name ?? name, ids: new Set([...(known?.ids ?? []), provider]) });
    }
    if (providers.has(provider)) {
      providers.set(provider, null);
      continue;
    }
    const windows = {};
    if (entry.kind === 'subscription' && !entry.error && Array.isArray(entry.windows)) {
      for (const window of entry.windows) {
        const windowKey = WINDOW_KEYS.get(window?.name);
        if (!windowKey) continue;
        const { remaining, resetsAt, amount, limit, unit } = window;
        const reset = typeof resetsAt === 'string' ? Date.parse(resetsAt) : NaN;
        const available = typeof remaining === 'number' && remaining >= 0 && remaining <= 100;
        // The gateway reports the spent amount against the pool limit, so what
        // is left is the difference. Anything that is not a plain credit count
        // stays out of the UI.
        const credits = typeof amount === 'number' && Number.isFinite(amount) && amount >= 0
          && typeof limit === 'number' && Number.isFinite(limit) && limit > 0 && amount <= limit
          && typeof unit === 'string' && UNIT_LABEL.test(unit)
          ? { left: limit - amount, limit, unit } : null;
        windows[windowKey] = Object.hasOwn(windows, windowKey) ? null : {
          available,
          remaining: available ? remaining / 100 : null,
          resetsAt: Number.isFinite(reset) ? new Date(reset).toISOString() : null,
          credits,
        };
      }
    }
    const plan = typeof entry.plan === 'string' && entry.plan.length <= 24 && PLAN_LABEL.test(entry.plan) ? entry.plan : null;
    providers.set(provider, { plan, error: Boolean(entry.error), windows });
  }
  return { providers, names };
}

// The host labels a gateway-served model "<model> · <provider name> [(effort)]",
// so the provider comes from that suffix matched against the gateway's own
// names. Gateway recency (last / lastServedAt) is never used: another client
// may have served the most recent request.
function providerLabel(composerModel) {
  if (typeof composerModel !== 'string') return null;
  const index = composerModel.lastIndexOf(LABEL_SEPARATOR);
  if (index < 0) return null;
  const label = composerModel.slice(index + 1).replace(EFFORT_SUFFIX, '').trim();
  return label && label.length <= 64 ? label : null;
}

// The effort may also follow the name without parentheses ("· Qoder Max"), so
// the suffix is matched by prefix. Names that disagree on the provider stay
// unknown.
function matchProvider(names, suffix) {
  const key = suffix.toLowerCase();
  const matched = [...names].filter(([name]) =>
    key === name || (key.startsWith(name) && EFFORT_TAIL.test(key.slice(name.length))));
  const ids = new Set(matched.flatMap(([, entry]) => [...entry.ids]));
  if (ids.size !== 1) return null;
  const [provider] = ids;
  const [, { name: label }] = matched.reduce((longest, candidate) =>
    (candidate[0].length > longest[0].length ? candidate : longest));
  return { provider, label };
}

function modelQuota({ providers, names }, composerModel, now) {
  const suffix = providerLabel(composerModel);
  const match = suffix ? matchProvider(names, suffix) : null;
  if (!match) return {};
  const account = providers.get(match.provider);
  if (!account) return match;
  const windows = Object.fromEntries(Object.entries(account.windows).filter(([, window]) =>
    window && (!window.resetsAt || Date.parse(window.resetsAt) > now)));
  return { ...match, plan: account.plan, error: account.error, windows };
}

export function createMagpieQuotaReader({ home = homedir(), fetchImpl = fetch, now = Date.now } = {}) {
  let cache;
  return async function readMagpieQuota({ enabled, composerModel } = {}) {
    const origin = await configuredGateway(home);
    if (!origin) return { status: 'unconfigured' };
    if (enabled !== true) return { status: 'off' };
    if (cache?.origin !== origin || now() >= cache.expiresAt) {
      const next = { origin, expiresAt: Infinity };
      next.pending = (async () => {
        let quotas = null;
        try {
          const response = await fetchImpl(origin + '/v1/magpie/quotas', {
            redirect: 'error', signal: AbortSignal.timeout(1200),
          });
          if (response.ok) quotas = projectQuotas(await response.json());
        } catch {}
        next.expiresAt = now() + (quotas ? 45000 : 15000);
        return quotas;
      })();
      cache = next;
    }
    const quotas = await cache.pending;
    return quotas ? { status: 'ready', ...modelQuota(quotas, composerModel, now()) } : { status: 'unavailable' };
  };
}
