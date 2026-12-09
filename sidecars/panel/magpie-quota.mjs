import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const CLI_GATEWAY = 'http://127.0.0.1:3436';
const CODEX_WINDOWS = new Map([['5 hours', '5h'], ['7 days', 'weekly']]);
const PROVIDER_ID = /^[a-z][a-z0-9-]{0,31}$/;
const PLAN_LABEL = /^(?:chatgpt )?(?:free|plus|pro|team|business|enterprise)(?: ([a-z0-9 .×-]{1,16}))?$/i;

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
    return JSON.parse((await readFile(file, 'utf8')).replace(/^﻿/, ''));
  } catch {
    return null;
  }
}

async function configuredGateway(home) {
  const desktop = await readSettings(join(home, '.antigravity', 'settings.json'));
  if (desktop?.gateway) {
    const origin = desktop.gateway.enabled === true ? localGateway(desktop.gateway.url) : null;
    return origin ? { origin, source: 'desktop' } : null;
  }
  const cli = await readSettings(join(home, '.gemini', 'antigravity-cli', 'settings.json'));
  const models = Object.keys(cli?.customModelsConfig?.customModels ?? {});
  return models.some(model => model.startsWith('magpie/')) ? { origin: CLI_GATEWAY, source: 'cli' } : null;
}

function projectQuotas(payload) {
  if (payload?.object !== 'list' || !Array.isArray(payload.data)) return null;
  const providers = new Map();
  for (const entry of payload.data) {
    const provider = entry?.provider;
    if (typeof provider !== 'string' || !PROVIDER_ID.test(provider)) continue;
    if (providers.has(provider)) {
      providers.set(provider, null);
      continue;
    }
    const windows = {};
    if (provider === 'codex' && entry.kind === 'subscription' && !entry.error && Array.isArray(entry.windows)) {
      for (const window of entry.windows) {
        const key = CODEX_WINDOWS.get(window?.name);
        if (!key) continue;
        const { remaining, resetsAt } = window;
        const reset = typeof resetsAt === 'string' ? Date.parse(resetsAt) : NaN;
        const available = typeof remaining === 'number' && remaining >= 0 && remaining <= 100;
        windows[key] = Object.hasOwn(windows, key) ? null : {
          available,
          remaining: available ? remaining / 100 : null,
          resetsAt: Number.isFinite(reset) ? new Date(reset).toISOString() : null,
        };
      }
    }
    providers.set(provider, {
      plan: typeof entry.plan === 'string' && PLAN_LABEL.test(entry.plan) ? entry.plan : null,
      error: Boolean(entry.error),
      windows,
    });
  }
  return providers;
}

function modelQuota(providers, source, composerModel, now) {
  const parts = typeof composerModel === 'string' ? composerModel.split('/') : [];
  const qualified = parts[0] === 'magpie' ? parts.slice(1) : source === 'desktop' ? parts : [];
  const [provider, model] = qualified;
  if (qualified.length !== 2 || !model || provider === 'group' || !providers.has(provider)) return {};
  const account = providers.get(provider);
  if (!account) return { provider };
  const windows = Object.fromEntries(Object.entries(account.windows).filter(([, window]) =>
    window && (!window.resetsAt || Date.parse(window.resetsAt) > now)));
  return { provider, plan: account.plan, error: account.error, windows };
}

export function createMagpieQuotaReader({ home = homedir(), fetchImpl = fetch, now = Date.now } = {}) {
  let cache;
  return async function readMagpieQuota({ enabled, composerModel } = {}) {
    const gateway = await configuredGateway(home);
    if (!gateway) return { status: 'unconfigured' };
    if (enabled !== true) return { status: 'off' };
    const { origin, source } = gateway;
    if (cache?.origin !== origin || now() >= cache.expiresAt) {
      const next = { origin, expiresAt: Infinity };
      next.pending = (async () => {
        let providers = null;
        try {
          const response = await fetchImpl(origin + '/v1/magpie/quotas', {
            redirect: 'error', signal: AbortSignal.timeout(1200),
          });
          if (response.ok) providers = projectQuotas(await response.json());
        } catch {}
        next.expiresAt = now() + (providers ? 45000 : 15000);
        return providers;
      })();
      cache = next;
    }
    const providers = await cache.pending;
    return providers ? { status: 'ready', ...modelQuota(providers, source, composerModel, now()) } : { status: 'unavailable' };
  };
}
