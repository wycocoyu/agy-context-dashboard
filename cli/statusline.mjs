#!/usr/bin/env node
import { normalize } from './metrics.mjs';
import { render } from './render.mjs';
import { PreferencesStore, validateLanguage } from '../compat/preferences.mjs';
import createI18n from '../compat/i18n.cjs';

const MAX_INPUT = 4 * 1024 * 1024;
const help = `Antigravity Dashboard for Antigravity CLI (Node.js 20+)
Reads the official statusLine JSON from stdin. No network or transcript access.
  --preview           Render synthetic data; does not write statistics
  --preview-argon     Render synthetic Gemini, Argon weekly and Claude quotas
  --language ${createI18n().languages.map(item => item.code).join('|')}
                      Override shared desktop language preference
  --width 1..500       Override terminal columns
  --details           Include capacity and current request token counts
  --hide-claude       Hide Claude (3p) quota row
  --show-model        Show active model name on top line (skipped with --details)
  --reset-time countdown|exact
                      Show quota resets as a countdown (default) or a local clock time
  --no-color          Disable ANSI (also honors NO_COLOR and TERM=dumb)
  --json              Print only normalized, whitelisted metrics
  --help              Show this help
`;

function options(args) {
  const result = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (['--preview', '--preview-argon', '--details', '--json', '--help', '--no-color', '--hide-claude', '--show-model'].includes(arg)) result[arg.slice(2)] = true;
    else if (arg === '--language') {
      const value = args[++i];
      result.language = validateLanguage(value);
    } else if (arg === '--reset-time') {
      const value = args[++i];
      if (value !== 'countdown' && value !== 'exact') throw new Error('Invalid option');
      result.resetTime = value;
    } else if (arg === '--width') {
      const value = Number(args[++i]);
      if (!Number.isInteger(value) || value < 1 || value > 500) throw new Error('Invalid option');
      result.width = value;
    } else throw new Error('Invalid option');
  }
  return result;
}

async function input() {
  let size = 0; const chunks = [];
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > MAX_INPUT) throw new Error('Oversized input');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, ''));
}

function preview(argon = false) {
  const result = {
    version: '1.5.9',
    model: { id: 'gemini-4-hydrogen-xhigh', display_name: 'Gemini 4 Hydrogen (XHigh)', effort: 'xhigh' },
    agent_state: 'working',
    terminal_width: 100,
    context_window: {
      used_percentage: 44.2,
      context_window_size: 1048576,
      current_usage: { input_tokens: 190, output_tokens: 346, cache_read_input_tokens: 17244, cache_creation_input_tokens: 0 },
    },
    quota: {
      'gemini-5h': { remaining_fraction: 0.72, reset_in_seconds: 8100 },
      'gemini-weekly': { remaining_fraction: 0.9378, reset_in_seconds: 560580 },
      'gemini-argon-wtu-weekly': { remaining_fraction: 0.97, reset_in_seconds: 432000 },
      '3p-5h': { remaining_fraction: 0.85, reset_in_seconds: 10800 },
      '3p-weekly': { remaining_fraction: 0.64, reset_in_seconds: 345600 },
    },
  };
  if (argon) {
    result.version = '1.4.5';
    result.model = { id: 'gemini-4-argon-high', display_name: 'Gemini 4 Argon (High)' };
    result.agent_state = 'idle';
    result.quota['gemini-argon-wtu-weekly'] = { remaining_fraction: 0.4, reset_in_seconds: 345600 };
    result.quota['3p-5h'] = { remaining_fraction: 0.82, reset_in_seconds: 3600 };
    delete result.quota['3p-weekly'];
  }
  return result;
}

try {
  const opts = options(process.argv.slice(2));
  if (opts.help) process.stdout.write(help);
  else {
    const metrics = normalize(opts.preview || opts['preview-argon'] ? preview(opts['preview-argon']) : await input());
    const saved = await new PreferencesStore().snapshot();
    const language = opts.language || saved.language || 'en';
    process.stdout.write((opts.json ? JSON.stringify(metrics) : render(metrics, {
      language, width: opts.width || metrics.width, details: opts.details,
      hideClaude: Boolean(opts['hide-claude']),
      showModel: Boolean(opts['show-model']),
      resetTime: opts.resetTime,
      // Common light-background palette hints; never probe or alter the terminal.
      lightBackground: /(?:^|;)(?:7|15)$/.test(process.env.COLORFGBG || ''),
      color: !opts['no-color'] && !Object.hasOwn(process.env, 'NO_COLOR') && process.env.TERM !== 'dumb',
    })) + '\n');
  }
} catch {
  // Never echo raw payload/exception text into the terminal or logs.
  process.stdout.write('Antigravity Dashboard: --\n');
  process.exitCode = 1;
}
