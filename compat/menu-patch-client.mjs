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
