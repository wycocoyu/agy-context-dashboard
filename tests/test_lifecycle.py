import hashlib
import importlib.util
import io
import json
import os
import re
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('pulse_manager', ROOT / 'manage.py')
manager = importlib.util.module_from_spec(spec)
spec.loader.exec_module(manager)

class LifecycleTests(unittest.TestCase):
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

    def test_panel_install_disable_enable_remove_preserves_other_settings(self):
        manager.atomic_json(self.config, {'other': {'keep': 1}, 'plugins': {'other-plugin': {'enabled': True}}})
        manager.install(panel_only=True)
        self.assertTrue((self.plugin / 'sidecars' / 'panel' / 'main.mjs').exists())
        manager.set_enabled(False)
        self.assertFalse(manager.json_read(self.settings)['enabled'])
        manager.set_enabled(True)
        self.assertTrue(manager.json_read(self.settings)['enabled'])
        manager.uninstall()
        self.assertFalse(self.plugin.exists())
        self.assertFalse(manager.json_read(self.settings)['enabled'])
        config = manager.json_read(self.config)
        self.assertEqual(config['other'], {'keep': 1})
        self.assertTrue(config['plugins']['other-plugin']['enabled'])

    def test_app_lifecycle_respects_active_update_and_recovery_journal(self):
        lock_spec=importlib.util.spec_from_file_location('test_update_lock', ROOT/'compat/update-lock.py')
        locks=importlib.util.module_from_spec(lock_spec);lock_spec.loader.exec_module(locks)
        with locks.lifecycle_lock(self.plugin):
            with self.assertRaises(FileExistsError):manager.install(panel_only=True)
            self.assertFalse((self.plugin / 'sidecars' / 'panel' / 'main.mjs').exists())
            with self.assertRaises(FileExistsError):manager.uninstall()
        journal=self.plugin.parent/'.antigravity-pulse-update-transaction/journal.json'
        journal.parent.mkdir();journal.write_text('{}')
        with self.assertRaisesRegex(RuntimeError,'recovery'):manager.install(panel_only=True)
        self.assertFalse((self.plugin / 'sidecars' / 'panel' / 'main.mjs').exists())
        with self.assertRaisesRegex(RuntimeError,'recovery'):manager.uninstall()

    def test_other_plugin_is_not_overwritten_or_removed(self):
        self.plugin.mkdir(parents=True)
        manager.atomic_json(self.plugin / 'plugin.json', {'name': 'different'})
        with self.assertRaises(RuntimeError): manager.install(panel_only=True)
        with self.assertRaises(RuntimeError): manager.uninstall()
        self.assertEqual(manager.json_read(self.plugin / 'plugin.json')['name'], 'different')

    def test_uninstall_restores_only_the_exact_verified_archive(self):
        self.plugin.mkdir(parents=True)
        manager.atomic_json(self.plugin / 'plugin.json', {'name': 'antigravity-pulse'})
        self.app.parent.mkdir(parents=True)
        self.app.write_bytes(b'patched-fixture')
        backup = self.backups / 'test-backup'
        backup.mkdir(parents=True)
        (backup / 'app.asar').write_bytes(b'original-fixture')
        manager.atomic_json(backup / 'patch.json', {'patchedSha256': hashlib.sha256(b'patched-fixture').hexdigest(),
                                                  'originalSha256': hashlib.sha256(b'original-fixture').hexdigest()})
        manager.uninstall()
        self.assertEqual(self.app.read_bytes(), b'original-fixture')
        self.assertTrue(backup.exists())

    def test_unknown_app_changes_block_uninstall_before_deleting_plugin(self):
        self.plugin.mkdir(parents=True)
        manager.atomic_json(self.plugin / 'plugin.json', {'name': 'antigravity-pulse'})
        self.app.parent.mkdir(parents=True)
        changed = b'changed-by-another-application // AG_PULSE_INLINE_V1'
        self.app.write_bytes(changed)
        with self.assertRaises(Exception): manager.uninstall()
        self.assertTrue(self.plugin.exists())
        self.assertEqual(self.app.read_bytes(), changed)

    def test_default_install_and_upgrade_do_not_modify_the_application(self):
        self.app.parent.mkdir(parents=True)
        for archive in [b'future-host-build-without-legacy-patch', b'newer-host-build-after-auto-update']:
            self.app.write_bytes(archive)
            manager.install()
            self.assertEqual(self.app.read_bytes(), archive)
            self.assertEqual(manager.json_read(self.settings)['mode'], 'runtime')
            self.assertTrue(manager.json_read(self.settings)['inline'])
        self.assertTrue((self.plugin / 'compat' / 'runtime-ui.mjs').is_file())

    def test_switches_preserve_runtime_settings(self):
        manager.install(panel_only=True)
        manager.atomic_json(self.settings, {'enabled': True, 'inline': False, 'mode': 'runtime', 'custom': 123})
        manager.set_enabled(False)
        manager.set_enabled(True)
        self.assertEqual(manager.json_read(self.settings), {'enabled': True, 'inline': False, 'mode': 'runtime', 'custom': 123})

    def test_default_migration_refuses_unknown_legacy_edits_before_copying(self):
        self.app.parent.mkdir(parents=True)
        self.app.write_bytes(b'unknown-modifications // AG_PULSE_INLINE_V1')
        with self.assertRaises(RuntimeError): manager.install()
        self.assertFalse(self.plugin.exists())
        self.assertEqual(self.app.read_bytes(), b'unknown-modifications // AG_PULSE_INLINE_V1')

    def test_release_uses_allowlist_and_excludes_private_runtime_files(self):
        output = self.home / 'release.zip'
        manager.package(output)
        with zipfile.ZipFile(output) as bundle:
            names = bundle.namelist()
            self.assertIn('antigrative-dashboard/manage.py', names)
            self.assertIn('antigrative-dashboard/LICENSE', names)
            self.assertFalse(any(name.endswith(('.log', '.asar', '.pyc')) for name in names))
            self.assertFalse(any('/.git/' in name or '/__pycache__/' in name for name in names))
            self.assertFalse(any('/docs/assets/' in name for name in names))
            self.assertIn('antigrative-dashboard/docs/UPDATES.md', names)
        self.assertTrue(output.with_suffix('.zip.sha256').exists())

    def test_release_package_remains_acceptable_to_legacy_updaters(self):
        output = self.home / 'legacy-compatible-release.zip'
        manager.package(output)
        legacy_required = ('plugin.json', 'compat/inline-widget.cjs', 'compat/runtime-ui.mjs',
                           'compat/i18n.cjs', 'compat/theme.cjs', 'compat/launch-config.mjs',
                           'compat/launch_config.py', 'sidecars/panel/main.mjs',
                           'sidecars/panel/metrics.mjs', 'sidecars/panel/history.mjs', 'assets/logo.svg',
                           'skills/agy-handoff/SKILL.md', 'skills/agy-dashboard-help/SKILL.md')
        source_shim = manager.SOURCE / 'skills/agy-handoff/SKILL.md'
        expected_shim = source_shim.read_bytes() if source_shim.is_file() else b''
        with zipfile.ZipFile(output) as bundle:
            names = set(bundle.namelist())
            for name in legacy_required:
                self.assertIn('antigrative-dashboard/' + name, names)
            self.assertEqual(bundle.read('antigrative-dashboard/skills/agy-handoff/SKILL.md'), expected_shim)

    def test_history_and_sdk_records_are_excluded_even_if_inside_source(self):
        source = self.home / 'fixture-source'
        manager.atomic_json(source / 'plugin.json', {'version': 'test'})
        panel = source / 'sidecars' / 'panel'
        panel.mkdir(parents=True)
        (panel / 'main.mjs').write_text('// public runtime')
        manager.atomic_json(panel / 'data' / 'history-v1' / 'account' / 'conversation.json', {'private': 'statistics'})
        manager.atomic_json(panel / 'sdk' / 'private.json', {'private': 'host SDK'})
        output = self.home / 'private-exclusion.zip'
        with patch.multiple(manager, SOURCE=source, DIST_FILES=('plugin.json', 'sidecars')):
            manager.package(output)
        with zipfile.ZipFile(output) as bundle:
            self.assertEqual(set(bundle.namelist()), {'antigrative-dashboard/plugin.json', 'antigrative-dashboard/sidecars/panel/main.mjs',
                                                     'antigrative-dashboard/skills/agy-handoff/SKILL.md'})

    def test_desktop_install_keeps_cli_decoupled_and_syncs_when_with_cli_is_requested(self):
        cli_mod = manager.cli_lifecycle()
        expected = cli_mod.source_version(ROOT)
        home = self.home.resolve()
        with patch.object(manager, 'HOME', home):
            cli_mod.install(ROOT, home)
            _, _, cli_root, _ = cli_mod.paths(home)
            cli_mod.write(cli_root / 'installation.json', {'name': cli_mod.NAME, 'schema': 1, 'version': '0.8.12'})
            statusline = cli_root / 'cli' / 'statusline.mjs'
            statusline.write_text('// stale-sentinel\n', encoding='utf-8')

            manager.atomic_json(self.config, {'plugins': {}})
            output = io.StringIO()
            with patch('sys.stdout', output):
                manager.install(panel_only=True)
            self.assertIn('0.8.12', output.getvalue())
            self.assertIn('install-cli', output.getvalue())
            self.assertIn('--with-cli', output.getvalue())
            self.assertEqual(statusline.read_text(encoding='utf-8'), '// stale-sentinel\n')

            status_out = io.StringIO()
            with patch('sys.stdout', status_out):
                manager.status()
            parsed_status = json.loads(status_out.getvalue())
            self.assertTrue(parsed_status['cli']['installed'])
            self.assertTrue(parsed_status['cli']['stale'])

            manager.install(panel_only=True, with_cli=True)
            self.assertNotEqual(statusline.read_text(encoding='utf-8'), '// stale-sentinel\n')
            self.assertEqual(cli_mod.read(cli_root / 'installation.json')['version'], expected)
            self.assertFalse(cli_mod.inspect_status(home, ROOT)['stale'])

    def test_status_reports_debug_port_and_launcher_diagnostics(self):
        manager.install(panel_only=True)
        out = io.StringIO()
        with patch('sys.stdout', out):
            manager.status()
        parsed = json.loads(out.getvalue())
        self.assertFalse(parsed['debugPortAvailable'])
        self.assertFalse(parsed['launcher']['installed'])
        self.assertIn('debugPortHint', parsed)
        self.assertIn('--remote-debugging-port=0 --remote-debugging-address=127.0.0.1', parsed['debugPortHint'])
        profile = manager._current_profile()
        profile.mkdir(parents=True, exist_ok=True)
        (profile / 'DevToolsActivePort').write_text('9222\n/devtools/browser/1\n', encoding='utf-8')
        out_ready = io.StringIO()
        with patch('sys.stdout', out_ready):
            manager.status()
        parsed_ready = json.loads(out_ready.getvalue())
        self.assertTrue(parsed_ready['debugPortAvailable'])
        self.assertNotIn('debugPortHint', parsed_ready)

    def test_install_restarts_verified_active_sidecar_from_sidecar_data(self):
        manager.atomic_json(self.config, {'plugins': {}})
        marker = self.home / '.gemini' / 'antigravity' / 'sidecar_data' / 'antigravity-pulse' / 'panel' / 'data' / 'active-sidecar.json'
        manager.atomic_json(marker, {'pid': 424242, 'startedAt': 1, 'token': 'tok'})
        out = io.StringIO()
        with patch.object(manager, '_is_sidecar_process', return_value=True), \
             patch.object(manager.os, 'kill') as kill_mock, \
             patch('sys.stdout', out):
            manager.install(panel_only=True)
        kill_mock.assert_called_once_with(424242, manager.signal.SIGTERM)
        self.assertIn('Restarted active plugin sidecar', out.getvalue())

        with patch.object(manager, '_is_sidecar_process', return_value=False), \
             patch.object(manager.os, 'kill') as kill_mock, \
             patch('sys.stdout', io.StringIO()):
            manager.install(panel_only=True)
        kill_mock.assert_not_called()

    def test_install_and_enable_reject_source_inside_plugins_root_with_zero_writes(self):
        import shutil
        import subprocess
        import sys
        for rel, expected_pattern in (
            (Path('.'), 'Do NOT move or delete'),
            (Path('agy-context-dashboard'), 'must not live inside the Antigravity plugins directory'),
            (Path('antigrative-dashboard'), 'must not live inside the Antigravity plugins directory'),
            (Path('nested/checkout'), 'must not live inside the Antigravity plugins directory'),
            (Path('antigravity-pulse'), 'must not live inside the Antigravity plugins directory'),
        ):
            with tempfile.TemporaryDirectory() as case_tmp:
                case_home = Path(case_tmp)
                case_plugins = case_home / '.gemini' / 'config' / 'plugins'
                case_plugin = case_plugins / 'antigravity-pulse'
                case_config = case_home / '.gemini' / 'config' / 'config.json'
                case_settings = case_home / 'AppData' / 'Local' / 'AntigravityPulse' / 'settings.json'
                src_dir = case_plugins if rel == Path('.') else (case_plugins / rel)
                src_dir.mkdir(parents=True, exist_ok=True)
                with self.subTest(rel=str(rel)), patch.multiple(
                    manager,
                    HOME=case_home,
                    LOCAL=case_home / 'AppData' / 'Local',
                    PLUGIN=case_plugin,
                    CONFIG=case_config,
                    SETTINGS=case_settings,
                    SOURCE=src_dir,
                ):
                    with self.assertRaisesRegex(RuntimeError, expected_pattern):
                        manager.install(panel_only=True)
                    self.assertFalse((case_plugins / '.antigravity-pulse-update.lock').exists())
                    self.assertFalse(case_config.exists())
                    self.assertFalse(case_settings.exists())
                    with self.assertRaisesRegex(RuntimeError, expected_pattern):
                        manager.enable()
                    self.assertFalse((case_plugins / '.antigravity-pulse-update.lock').exists())

        # Sibling folder name starting with "plugins" outside the discovery root remains valid.
        outside_prefix = self.home / '.gemini' / 'config' / 'plugins-backup' / 'agy-context-dashboard'
        outside_prefix.mkdir(parents=True)
        for item in ('assets', 'compat', 'sidecars', 'plugin.json', 'manage.py'):
            src_item = ROOT / item
            dst_item = outside_prefix / item
            if src_item.is_dir():
                shutil.copytree(src_item, dst_item, ignore=shutil.ignore_patterns('__pycache__', '*.pyc'))
            else:
                shutil.copy2(src_item, dst_item)
        with patch.object(manager, 'SOURCE', outside_prefix):
            manager.install(panel_only=True)
        self.assertTrue((self.plugin / 'plugin.json').is_file())

        # Real subprocess WITHOUT -B on a fresh writable copy inside plugins/ must write zero .pyc or lock files.
        with tempfile.TemporaryDirectory() as sub_tmp:
            sub_home = Path(sub_tmp)
            sub_plugins = sub_home / '.gemini' / 'config' / 'plugins'
            fresh_shadow = sub_plugins / 'antigrative-dashboard'
            shutil.copytree(outside_prefix, fresh_shadow)
            before_files = sorted(str(p.relative_to(sub_home)) for p in sub_home.rglob('*'))
            env = {k: v for k, v in os.environ.items() if k != 'PYTHONDONTWRITEBYTECODE'}
            env.update({'HOME': str(sub_home), 'USERPROFILE': str(sub_home)})
            for action in ('install', 'enable'):
                args = [sys.executable, str(fresh_shadow / 'manage.py'), action] + (['--panel-only'] if action == 'install' else [])
                proc = subprocess.run(args, env=env, capture_output=True, text=True, timeout=15)
                self.assertEqual(proc.returncode, 1)
                self.assertIn('must not live inside the Antigravity plugins directory', proc.stderr)
            after_files = sorted(str(p.relative_to(sub_home)) for p in sub_home.rglob('*'))
            self.assertEqual(after_files, before_files)

            # Case-insensitive filesystem check (macOS APFS / Windows NTFS): PLUGINS/a/b rejected & Antigravity-Pulse not self-conflicting.
            upper_plugins = sub_home / '.gemini' / 'config' / 'PLUGINS'
            if upper_plugins.exists() and os.path.samestat(upper_plugins.stat(), sub_plugins.stat()):
                shutil.rmtree(fresh_shadow)
                case_src = upper_plugins / 'a' / 'b'
                case_src.mkdir(parents=True)
                with patch.multiple(
                    manager,
                    HOME=sub_home,
                    LOCAL=sub_home / 'AppData' / 'Local',
                    PLUGIN=sub_plugins / 'antigravity-pulse',
                    CONFIG=sub_home / '.gemini' / 'config' / 'config.json',
                    SETTINGS=sub_home / 'AppData' / 'Local' / 'AntigravityPulse' / 'settings.json',
                    SOURCE=case_src,
                ):
                    with self.assertRaisesRegex(RuntimeError, 'must not live inside the Antigravity plugins directory'):
                        manager.install(panel_only=True)
                shutil.rmtree(upper_plugins / 'a')
                cased_canonical = sub_plugins / 'Antigravity-Pulse'
                shutil.copytree(self.plugin, cased_canonical)
                with patch.multiple(
                    manager,
                    HOME=sub_home,
                    LOCAL=sub_home / 'AppData' / 'Local',
                    PLUGIN=sub_plugins / 'antigravity-pulse',
                    CONFIG=sub_home / '.gemini' / 'config' / 'config.json',
                    SETTINGS=sub_home / 'AppData' / 'Local' / 'AntigravityPulse' / 'settings.json',
                ):
                    st_buf = io.StringIO()
                    with patch('sys.stdout', st_buf):
                        manager.status()
                    self.assertEqual(json.loads(st_buf.getvalue())['conflictingPluginDirectories'], [])
                    manager.enable()

        # Lexical symlink inside plugins pointing to external checkout is also rejected before lock creation.
        if os.name != 'nt':
            with tempfile.TemporaryDirectory() as sym_tmp:
                sym_home = Path(sym_tmp)
                sym_plugins = sym_home / '.gemini' / 'config' / 'plugins'
                sym_plugins.mkdir(parents=True)
                sym_entry = sym_plugins / 'agy-context-dashboard'
                sym_entry.symlink_to(outside_prefix, target_is_directory=True)
                env = {**os.environ, 'HOME': str(sym_home), 'USERPROFILE': str(sym_home)}
                proc = subprocess.run(
                    [sys.executable, str(sym_entry / 'manage.py'), 'install', '--panel-only'],
                    env=env, capture_output=True, text=True, timeout=15,
                )
                self.assertEqual(proc.returncode, 1)
                self.assertIn('must not live inside the Antigravity plugins directory', proc.stderr)
                self.assertFalse((sym_plugins / '.antigravity-pulse-update.lock').exists())
                self.assertFalse((sym_plugins / 'antigravity-pulse').exists())

    def test_duplicate_plugin_entries_block_install_and_enable_and_surface_in_status_and_uninstall(self):
        plugins_dir = self.plugin.parent
        shadow_before = plugins_dir / 'agy-context-dashboard'
        shadow_after = plugins_dir / 'z-shadow-copy'
        unrelated = plugins_dir / 'another-plugin'
        malformed = plugins_dir / 'broken-manifest'
        for folder in (shadow_before, shadow_after, unrelated, malformed):
            folder.mkdir(parents=True)
        (shadow_before / 'plugin.json').write_bytes(b'\xef\xbb\xbf{"name": "antigravity-pulse", "version": "1.0.13"}')
        (shadow_before / 'user-note.txt').write_text('preserve user checkout', encoding='utf-8')
        manager.atomic_json(shadow_after / 'plugin.json', {'name': 'antigravity-pulse', 'version': '1.0.12'})
        manager.atomic_json(unrelated / 'plugin.json', {'name': 'unrelated-plugin', 'version': '0.1.0'})
        (malformed / 'plugin.json').write_text('{not-json', encoding='utf-8')
        if os.name != 'nt':
            (plugins_dir / 'dangling-link').symlink_to(self.home / 'nonexistent-target')

        status_buf = io.StringIO()
        with patch('sys.stdout', status_buf):
            manager.status()
        status_json = json.loads(status_buf.getvalue())
        self.assertFalse(status_json['installed'])
        self.assertEqual(status_json['conflictingPluginDirectories'], sorted([str(shadow_before), str(shadow_after)]))
        self.assertIn('pluginConflictHint', status_json)

        with self.assertRaisesRegex(RuntimeError, 'Duplicate plugin directory'):
            manager.install(panel_only=True)
        self.assertFalse(self.plugin.exists())
        self.assertFalse(self.config.exists())
        self.assertEqual((shadow_before / 'user-note.txt').read_text(encoding='utf-8'), 'preserve user checkout')

        # If a canonical install already existed before a shadow appeared, disable still works while enable is blocked.
        import shutil
        shutil.rmtree(shadow_before)
        shutil.rmtree(shadow_after)
        manager.install(panel_only=True)
        shadow_before.mkdir(parents=True)
        manager.atomic_json(shadow_before / 'plugin.json', {'name': 'antigravity-pulse', 'version': '1.0.13'})
        (shadow_before / 'user-note.txt').write_text('preserve user checkout', encoding='utf-8')

        with self.assertRaisesRegex(RuntimeError, 'Duplicate plugin directory'):
            manager.enable()
        manager.disable()
        self.assertFalse(manager.json_read(self.settings)['enabled'])

        uninstall_buf = io.StringIO()
        with patch('sys.stdout', uninstall_buf):
            manager.uninstall()
        self.assertFalse(self.plugin.exists())
        self.assertTrue(shadow_before.exists())
        self.assertEqual((shadow_before / 'user-note.txt').read_text(encoding='utf-8'), 'preserve user checkout')
        self.assertIn(str(shadow_before), uninstall_buf.getvalue())

    def test_mixed_source_in_canonical_plugin_directory_refuses_install_enable_and_external_uninstall(self):
        import shutil
        self.plugin.mkdir(parents=True)
        manager.atomic_json(self.plugin / 'plugin.json', {'name': 'antigravity-pulse', 'version': '1.0.13'})
        (self.plugin / 'manage.py').write_text('# user checkout in canonical path\n', encoding='utf-8')
        (self.plugin / 'local-edit.txt').write_text('unsaved work', encoding='utf-8')

        status_buf = io.StringIO()
        with patch('sys.stdout', status_buf):
            manager.status()
        status_json = json.loads(status_buf.getvalue())
        self.assertTrue(status_json['mixedSourceInPluginDirectory'])
        self.assertEqual(status_json['conflictingPluginDirectories'], [])
        self.assertIn('pluginConflictHint', status_json)

        with self.assertRaisesRegex(RuntimeError, r'manage\.py install'):
            manager.enable()
        for fn in (lambda: manager.install(panel_only=True), manager.uninstall):
            with self.assertRaisesRegex(RuntimeError, 'contains repository or archive source files'):
                fn()
        self.assertEqual((self.plugin / 'local-edit.txt').read_text(encoding='utf-8'), 'unsaved work')
        self.assertTrue((self.plugin / 'manage.py').is_file())

        # Nested checkout inside canonical runtime (direct & >64-dir archive) must also block external uninstall fail-closed.
        shutil.rmtree(self.plugin)
        manager.install(panel_only=True)
        nested = self.plugin / 'agy-context-dashboard'
        nested.mkdir(parents=True)
        (nested / 'manage.py').write_text('# nested checkout\n', encoding='utf-8')
        (nested / 'nested-edit.txt').write_text('keep nested edit', encoding='utf-8')
        for fn in (lambda: manager.install(panel_only=True), manager.enable, manager.uninstall):
            with self.assertRaisesRegex(RuntimeError, 'contains repository or archive source files'):
                fn()
        self.assertEqual((nested / 'nested-edit.txt').read_text(encoding='utf-8'), 'keep nested edit')

        shutil.rmtree(nested)
        large_archive = self.plugin / 'unowned-archive'
        for idx in range(80):
            (large_archive / f'item-{idx:03d}').mkdir(parents=True)
        late_checkout = large_archive / 'item-079' / 'checkout'
        late_checkout.mkdir(parents=True)
        (late_checkout / 'manage.py').write_text('# deep checkout\n', encoding='utf-8')
        (late_checkout / 'local-edit.txt').write_text('preserve deep edit', encoding='utf-8')
        for fn in (lambda: manager.install(panel_only=True), manager.enable, manager.uninstall):
            with self.assertRaisesRegex(RuntimeError, 'contains repository or archive source files'):
                fn()
        self.assertEqual((late_checkout / 'local-edit.txt').read_text(encoding='utf-8'), 'preserve deep edit')

    def test_install_ships_help_skill_enabled_with_references(self):
        manager.install(panel_only=True)
        skill_dir = self.plugin / 'skills' / 'agy-dashboard-help'
        skill = (skill_dir / 'SKILL.md').read_text(encoding='utf-8')
        self.assertTrue(skill.startswith('---\nname: agy-dashboard-help\n'))
        self.assertTrue((self.plugin / 'compat' / 'dashboard-cli.mjs').is_file())
        for name in re.findall(r'`(references/[\w-]+\.md)`', skill):
            self.assertTrue((skill_dir / name).is_file(), name)

    def test_install_prunes_stale_runtime_files_while_preserving_private_data(self):
        manager.install(panel_only=True)
        stale_skill_dir = self.plugin / 'skills' / 'agy-sidebar-grouping'
        stale_handoff_dir = self.plugin / 'skills' / 'agy-handoff'
        stale_skill_dir.mkdir(parents=True)
        stale_handoff_dir.mkdir(parents=True)
        (stale_skill_dir / 'SKILL.md').write_text('stale skill', encoding='utf-8')
        (stale_handoff_dir / 'SKILL.md.disabled').write_text('stale disabled skill', encoding='utf-8')
        stale_panel_file = self.plugin / 'sidecars' / 'panel' / 'handoff.mjs'
        stale_compat_file = self.plugin / 'compat' / 'sidebar-widget.cjs'
        stale_panel_file.write_text('// stale', encoding='utf-8')
        stale_compat_file.write_text('// stale', encoding='utf-8')
        private_history = self.plugin / 'sidecars' / 'panel' / 'data' / 'history-v1' / 'acct' / 'conv.json'
        private_usage = self.plugin / 'sidecars' / 'panel' / 'usage-v1' / 'cache.json'
        runtime_log = self.plugin / 'sidecars' / 'panel' / 'runtime.log'
        manager.atomic_json(private_history, {'kept': True})
        manager.atomic_json(private_usage, {'kept': True})
        runtime_log.write_text('log line\n', encoding='utf-8')

        manager.install(panel_only=True)

        self.assertFalse(stale_skill_dir.exists())
        self.assertFalse(stale_handoff_dir.exists())
        self.assertFalse(stale_panel_file.exists())
        self.assertFalse(stale_compat_file.exists())
        self.assertTrue((self.plugin / 'skills' / 'agy-dashboard-help' / 'SKILL.md').is_file())
        self.assertEqual(manager.json_read(private_history), {'kept': True})
        self.assertEqual(manager.json_read(private_usage), {'kept': True})
        self.assertEqual(runtime_log.read_text(encoding='utf-8'), 'log line\n')

if __name__ == '__main__': unittest.main()
