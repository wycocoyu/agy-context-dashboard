import test from 'node:test';
import assert from 'node:assert/strict';
import { createMenuPatchClient } from '../../../compat/menu-patch-client.mjs';

function fakeExecFile(behavior) {
  const calls = [];
  const impl = (file, args, options, callback) => {
    calls.push({ file, args });
    const result = behavior(file, args);
    callback(result.error || null, result.stdout || '', result.stderr || '');
  };
  return { impl, calls };
}

test('status parses the trailing JSON line', async () => {
  const { impl } = fakeExecFile(() => ({ stdout: '{"state":"patched","current":true}\n' }));
  const client = createMenuPatchClient({ execFileImpl: impl, scriptPath: '/x/menu_patch.py' });
  const result = await client.status();
  assert.equal(result.payload.state, 'patched');
  assert.equal(result.payload.current, true);
  assert.equal(result.failed, false);
});

test('cli invocation uses python3 with json flag and script path', async () => {
  const { impl, calls } = fakeExecFile(() => ({ stdout: '{"ok":true}\n' }));
  const client = createMenuPatchClient({ execFileImpl: impl, platform: 'linux', scriptPath: '/x/menu_patch.py' });
  await client.apply();
  assert.equal(calls[0].file, 'python3');
  assert.deepEqual(calls[0].args.slice(0, 2), ['/x/menu_patch.py', '--apply']);
  assert.equal(calls[0].args.at(-1), '--json');
});

test('windows platform falls back to python executable', async () => {
  const { impl, calls } = fakeExecFile(() => ({ stdout: '{"ok":true}\n' }));
  const client = createMenuPatchClient({ execFileImpl: impl, platform: 'win32', scriptPath: '/x/menu_patch.py' });
  await client.status();
  assert.equal(calls[0].file, 'python');
});

test('restore never accepts client-supplied paths', async () => {
  const { impl, calls } = fakeExecFile(() => ({ stdout: '{"ok":true}\n' }));
  const client = createMenuPatchClient({ execFileImpl: impl, scriptPath: '/x/menu_patch.py' });
  await client.restore();
  assert.deepEqual(calls[0].args, ['/x/menu_patch.py', '--restore-latest', '--json']);
});

test('malformed stdout yields null payload instead of throwing', async () => {
  const { impl } = fakeExecFile(() => ({ stdout: 'garbage output without json\n' }));
  const client = createMenuPatchClient({ execFileImpl: impl, scriptPath: '/x/menu_patch.py' });
  const result = await client.status();
  assert.equal(result.payload, null);
});

test('process failure is surfaced through failed flag with stderr', async () => {
  const { impl } = fakeExecFile(() => ({ error: new Error('exit 1'), stdout: '{"ok":false,"error":"eperm"}', stderr: 'permission denied' }));
  const client = createMenuPatchClient({ execFileImpl: impl, scriptPath: '/x/menu_patch.py' });
  const result = await client.apply();
  assert.equal(result.failed, true);
  assert.equal(result.payload.error, 'eperm');
  assert.equal(result.stderr, 'permission denied');
});

test('manual command quotes the script path', () => {
  const client = createMenuPatchClient({ execFileImpl: fakeExecFile(() => ({})).impl, platform: 'linux', scriptPath: '/Users/a b/menu_patch.py' });
  assert.equal(client.manualCommand('apply'), 'python3 "/Users/a b/menu_patch.py" --apply');
  const winClient = createMenuPatchClient({ execFileImpl: fakeExecFile(() => ({})).impl, platform: 'win32', scriptPath: 'C:\\a b\\menu_patch.py' });
  assert.equal(winClient.manualCommand('apply'), 'python "C:\\a b\\menu_patch.py" --apply');
});
