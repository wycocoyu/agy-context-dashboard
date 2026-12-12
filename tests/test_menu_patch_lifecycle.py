import hashlib
import importlib.util
import io
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch
from contextlib import redirect_stdout

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('pulse_manager', ROOT / 'manage.py')
manager = importlib.util.module_from_spec(spec)
spec.loader.exec_module(manager)

IPC_TEMPLATE = '''"use strict";
function buildContextMenuTemplate(items, onSelect) {
  return items.map((item, index) => {
    return { label: item.label ?? '', click: () => onSelect(index) };
  });
}
'''

def fixture_asar():
    content = {
        'package.json': json.dumps({'version': '9.9.9-test'}).encode(),
        'dist/ipcHandlers.js': IPC_TEMPLATE.encode(),
        'dist/main.js': b'"use strict";\nrequire("./ipcHandlers");\n',
    }
    header = {'files': {}}
    cursor = 0
    bodies = []
    for name, body in content.items():
        entry = header
        parts = name.split('/')
        for part in parts[:-1]:
            entry = entry['files'].setdefault(part, {'files': {}})
        entry['files'][parts[-1]] = {'size': len(body), 'offset': str(cursor)}
        cursor += len(body)
        bodies.append(body)
    raw = json.dumps(header, separators=(',', ':')).encode()
    pad = (-len(raw)) % 4
    return struct.pack('<4I', 4, 8 + len(raw) + pad, 4 + len(raw) + pad, len(raw)) + raw + b'\x00' * pad + b''.join(bodies)

class MenuPatchLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.home = Path(self.temp.name)
        self.local = self.home / 'AppData' / 'Local'
        self.plugin = self.home / '.gemini' / 'config' / 'plugins' / 'antigravity-pulse'
        self.config = self.home / '.gemini' / 'config' / 'config.json'
        self.settings = self.local / 'AntigravityPulse' / 'settings.json'
        self.app = self.local / 'Programs' / 'antigravity' / 'resources' / 'app.asar'
        self.backups = self.local / 'AntigravityPulseBackups'
        self.context = patch.multiple(manager, HOME=self.home, LOCAL=self.local, PLUGIN=self.plugin,
                                      CONFIG=self.config, SETTINGS=self.settings, APP=self.app, BACKUPS=self.backups)
        self.context.start()
        self.addCleanup(self.context.stop)
        self.app.parent.mkdir(parents=True, exist_ok=True)
        self.app.write_bytes(fixture_asar())
        self.original_bytes = self.app.read_bytes()

    def run_apply(self, **kwargs):
        out = io.StringIO()
        with redirect_stdout(out):
            manager.host_menu_patch(**kwargs)
        return out.getvalue()

    def test_apply_creates_backup_and_patches_archive(self):
        output = self.run_apply(apply=True)
        self.assertIn('Menu localization installed', output)
        patched = self.app.read_bytes()
        self.assertNotEqual(patched, self.original_bytes)
        self.assertIn(b'__agPulseTranslateMenuLabel__', patched)
        backups = list(self.backups.iterdir())
        self.assertEqual(len(backups), 1)
        note = json.loads((backups[0] / 'menu-patch.json').read_text())
        self.assertEqual(note['originalSha256'], hashlib.sha256(self.original_bytes).hexdigest())
        self.assertEqual(note['patchedSha256'], hashlib.sha256(patched).hexdigest())
        self.assertEqual((backups[0] / 'app.asar').read_bytes(), self.original_bytes)

    def test_dry_run_does_not_modify(self):
        output = self.run_apply()
        self.assertIn('Dry run only', output)
        self.assertEqual(self.app.read_bytes(), self.original_bytes)
        self.assertFalse(self.backups.exists())

    def test_repeated_apply_is_noop_without_new_backup(self):
        self.run_apply(apply=True)
        output = self.run_apply(apply=True)
        self.assertIn('already current', output)
        self.assertEqual(len(list(self.backups.iterdir())), 1)

    def test_restore_returns_pristine_archive(self):
        self.run_apply(apply=True)
        backup = next(self.backups.iterdir())
        output = self.run_apply(restore=backup)
        self.assertIn('restored', output.lower())
        self.assertEqual(self.app.read_bytes(), self.original_bytes)

    def test_restore_refuses_when_app_changed(self):
        self.run_apply(apply=True)
        backup = next(self.backups.iterdir())
        self.app.write_bytes(self.app.read_bytes() + b'tamper')
        with self.assertRaisesRegex(RuntimeError, 'changed after patching'):
            self.run_apply(restore=backup)

    def test_update_simulation_host_upgrade_then_reapply(self):
        """Host updates replace the archive wholesale; re-apply must work cleanly."""
        self.run_apply(apply=True)
        # 宿主升级：asar 被全新原始版本覆盖（备份仍在）
        self.app.write_bytes(fixture_asar())
        output = self.run_apply(apply=True)
        self.assertIn('Menu localization installed', output)
        self.assertIn(b'__agPulseTranslateMenuLabel__', self.app.read_bytes())

if __name__ == '__main__':
    unittest.main()
