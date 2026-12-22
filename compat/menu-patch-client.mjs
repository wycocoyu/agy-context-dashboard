// Thin node client for the python menu-patch CLI.
//
// The authoritative patch logic lives in compat/menu_patch.py (stdlib python,
// already shipped with the plugin). This module only shells out to it with a
// machine-readable --json contract so the sidecar can expose status/apply/
// restore without reimplementing the asar surgery in node.
import { execFile as execFileDefault } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

export function createMenuPatchClient({
  execFileImpl = execFileDefault,
  platform = process.platform,
  scriptPath = join(HERE, 'menu_patch.py'),
} = {}) {
  const python = platform === 'win32' ? 'python' : 'python3';

  function run(args, { timeout = 90000 } = {}) {
    return new Promise(resolve => {
      execFileImpl(python, [scriptPath, ...args, '--json'], { timeout, windowsHide: true }, (error, stdout, stderr) => {
        let payload = null;
        const line = String(stdout || '').trim().split('\n').pop() || '';
        try {
          payload = JSON.parse(line);
        } catch {
          // malformed CLI output stays null; callers treat it as unavailable
        }
        resolve({ payload, failed: Boolean(error), stderr: String(stderr || '').slice(0, 600) });
      });
    });
  }

  return {
    python,
    scriptPath,
    manualCommand(action) {
      return `${python} "${scriptPath}" --${action}`;
    },
    async status() {
      const result = await run(['--status-json']);
      return result;
    },
    async apply() {
      return run(['--apply']);
    },
    async restore() {
      return run(['--restore-latest']);
    },
  };
}

// Boot-time self-healing decision for the native context-menu patch.
//
// Host upgrades rewrite app.asar and silently wipe the patch, and dictionary
// updates make an applied patch stale. This reconciler reinstalls the patch
// exactly once per sidecar boot when the user's intent (or legacy evidence of
// a prior install) says it should be there. It never touches a foreign or
// unsupported host, never blocks startup, and surfaces failures through the
// shared autoState object so the settings UI can show them.
export async function reconcileMenuPatch({ menuPatch, preferences, autoState } = {}) {
  try {
    const prefs = await preferences.snapshot();
    if (!prefs || prefs.error || prefs.hostUiLocalization !== true) return null;
    let status = null;
    if (prefs.hostMenuPatchDesired !== true) {
      if (prefs.hostMenuPatchDesired !== undefined) return null;
      status = await menuPatch.status();
      if (!(status.payload?.backups?.length > 0)) return null;
    }
    if (!status) status = await menuPatch.status();
    // boundary: payload is parsed python CLI output; malformed output yields null.
    const state = status.payload;
    if (!state || state.available !== true || state.supported !== true || state.state === 'foreign') return null;
    if (!(state.state === 'unpatched' || (state.state === 'patched' && state.current !== true))) return null;
    const outcome = await menuPatch.apply();
    const payload = outcome.payload;
    if (payload?.ok === true && payload.state === 'applied') {
      autoState.autoRepatched = true;
      autoState.needsRelaunch = true;
      delete autoState.autoRepatchError;
      delete autoState.manualCommand;
    } else if (payload?.ok !== true) {
      delete autoState.autoRepatched;
      delete autoState.needsRelaunch;
      autoState.autoRepatchError = payload?.error || (outcome.failed && !payload ? 'unavailable' : 'error');
      autoState.manualCommand = menuPatch.manualCommand('apply');
    }
    return outcome;
  } catch {
    // Patch reconciliation must never block metrics collection.
    return null;
  }
}

// Wraps the raw client so every status response carries the boot-time
// reconciliation outcome, and manual apply/restore actions clear the stale
// auto-heal markers because the fresh status now reflects the user's intent.
export function wrapMenuPatchAutoState(client, autoState) {
  return {
    ...client,
    async status() {
      const outcome = await client.status();
      if (outcome.payload && typeof outcome.payload === 'object') {
        outcome.payload = {
          ...outcome.payload,
          autoRepatched: autoState.autoRepatched === true,
          ...(autoState.needsRelaunch === true ? { needsRelaunch: true } : {}),
          ...(autoState.autoRepatchError ? { autoRepatchError: autoState.autoRepatchError, autoRepatchManualCommand: autoState.manualCommand || null } : {}),
        };
      }
      return outcome;
    },
    async apply() {
      const outcome = await client.apply();
      clearMenuPatchAutoState(autoState);
      return outcome;
    },
    async restore() {
      const outcome = await client.restore();
      clearMenuPatchAutoState(autoState);
      return outcome;
    },
  };
}

function clearMenuPatchAutoState(autoState) {
  delete autoState.autoRepatched;
  delete autoState.needsRelaunch;
  delete autoState.autoRepatchError;
  delete autoState.manualCommand;
}
