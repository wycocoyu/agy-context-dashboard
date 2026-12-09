import importlib.util
import io
import json
import base64
import os
import re
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('pulse_cli', ROOT / 'cli' / 'lifecycle.py')
cli = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cli)


class CliLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='pulse CLI 空格 & ')
        self.addCleanup(self.temp.cleanup)
        self.home = Path(self.temp.name).resolve()
        self.base, self.settings, self.runtime, self.backup = cli.paths(self.home)

    def test_cli_only_install_upgrade_and_restore_preserves_desktop_and_unrelated_config(self):
        desktop = self.home / '.gemini' / 'config' / 'config.json'
        cli.write(desktop, {'desktop': 'untouched'})
        prior = {'type': 'command', 'command': 'my-custom-status', 'enabled': False, 'padding': 1}
        cli.write(self.settings, {'statusLine': prior, 'other': {'keep': 1}})
        cli.install(ROOT, self.home, language='zh-CN')
        cli.install(ROOT, self.home, language='en')
        selected = cli.read(self.settings)['statusLine']['command']
        if os.name == 'nt':
            selected = base64.b64decode(selected.split()[-1]).decode('utf-16-le')
        self.assertIn('--language en', selected)
        self.assertEqual(cli.read(self.backup)['previous'], prior)
        self.assertFalse((self.home / '.gemini' / 'config' / 'plugins').exists())
        self.assertEqual(cli.read(desktop), {'desktop': 'untouched'})
        self.assertTrue((self.runtime / 'cli' / 'statusline.mjs').is_file())
        cli.uninstall(self.home)
        self.assertEqual(cli.read(self.settings), {'statusLine': prior, 'other': {'keep': 1}})
        self.assertFalse(self.runtime.exists())

    def test_shell_command_runs_installed_adapter_with_spaces_cjk_and_ampersand(self):
        cli.install(ROOT, self.home, language='zh-CN')
        command = cli.read(self.settings)['statusLine']['command']
        # This checks shell quoting and rendered output, not cold-start speed.
        # Windows CI launches CMD, PowerShell and Node; a busy runner can exceed
        # 10 seconds even when the identical command succeeds on the next run.
        startup_timeout = 30 if os.name == 'nt' and os.environ.get('CI') else 10
        result = subprocess.run(command, shell=True, input=json.dumps({'context_window': {'used_percentage': 12.5}}),
                                capture_output=True, encoding='utf-8', timeout=startup_timeout)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('上下文 12.5%', re.sub(r'\x1b\[[\d;]+m', '', result.stdout))

    def test_unicode_install_path_does_not_fail_on_redirected_legacy_console(self):
        buffer = io.BytesIO()
        terminal = io.TextIOWrapper(buffer, encoding='cp1252')
        try:
            with patch('sys.stdout', terminal):
                cli.install(ROOT, self.home, language='zh-CN')
            terminal.flush()
            output = buffer.getvalue().decode('cp1252')
            self.assertIn('CLI status line installed:', output)
            self.assertIn('\\u7a7a', output)
            self.assertTrue((self.runtime / 'cli' / 'statusline.mjs').is_file())
            self.assertTrue(cli.owns(cli.read(self.settings)['statusLine'], cli.read(self.backup)))
        finally:
            terminal.close()

    def test_all_languages_match_shared_registry_and_reach_installed_adapter(self):
        registry = subprocess.run(
            [shutil.which('node'), '-e', "process.stdout.write(JSON.stringify(require('./compat/i18n.cjs')().languages.map(x=>x.code)))"],
            cwd=ROOT, capture_output=True, encoding='utf-8', check=True, timeout=10,
        )
        self.assertCountEqual(cli.LANGUAGES, json.loads(registry.stdout))
        cli.install(ROOT, self.home, language='fr')
        self.assertTrue((self.runtime / 'compat' / 'i18n.cjs').is_file())
        for language in cli.LANGUAGES:
            with self.subTest(language=language):
                command = cli.command(shutil.which('node'), self.runtime / 'cli' / 'statusline.mjs', language)
                result = subprocess.run(command, shell=True, input='{}', capture_output=True, encoding='utf-8', timeout=30)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn('--', result.stdout)
                if language not in ('en', 'zh-CN', 'zh-TW'):
                    self.assertNotIn('上下文', result.stdout)
                windows = cli.command('node', 'statusline.mjs', language, platform='win32')
                decoded = base64.b64decode(windows.split()[-1]).decode('utf-16-le')
                self.assertIn('--language ' + language, decoded)
        cli.uninstall(self.home)

    def test_manage_language_options_share_lifecycle_choices_without_installing(self):
        spec = importlib.util.spec_from_file_location('pulse_manage_languages', ROOT / 'manage.py')
        manager = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(manager)
        for language in cli.LANGUAGES:
            for action in ('install', 'install-cli'):
                with self.subTest(language=language, action=action), \
                     patch.object(manager, 'cli_lifecycle', return_value=cli), \
                     patch.object(manager, 'install') as desktop_install, \
                     patch.object(cli, 'install') as cli_install, \
                     patch('sys.argv', ['manage.py', action, '--language', language] + (['--with-cli'] if action == 'install' else [])):
                    self.assertEqual(manager.main(), 0)
                    if action == 'install':
                        self.assertEqual(desktop_install.call_args.kwargs['language'], language)
                    else:
                        self.assertEqual(cli_install.call_args.args[3], language)
        for language in ('zh', 'fr-FR', 'pt', 'TR', '__proto__', '', '../fr'):
            with self.subTest(invalid=language):
                with self.assertRaises(RuntimeError):
                    cli.command('node', 'statusline.mjs', language)
                with patch.object(manager, 'cli_lifecycle', return_value=cli), \
                     patch.object(cli, 'install') as install, \
                     patch('sys.stderr', io.StringIO()), \
                     patch('sys.argv', ['manage.py', 'install-cli', '--language', language]), \
                     self.assertRaises(SystemExit) as caught:
                    manager.main()
                self.assertEqual(caught.exception.code, 2)
                install.assert_not_called()

    def test_traditional_language_runs_through_installed_shell_command(self):
        cli.install(ROOT, self.home, language='zh-TW')
        command = cli.read(self.settings)['statusLine']['command']
        result = subprocess.run(command, shell=True, input='{}', capture_output=True, encoding='utf-8', timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('快取', result.stdout)
        cli.uninstall(self.home)

    def test_new_config_uninstall_returns_to_builtin_and_preserves_later_settings(self):
        cli.install(ROOT, self.home)
        config = cli.read(self.settings)
        config['later'] = True
        config['statusLine']['padding'] = 2
        cli.write(self.settings, config)
        cli.uninstall(self.home)
        self.assertEqual(cli.read(self.settings), {'later': True})
        cli.uninstall(self.home)

    def test_user_replacement_survives_uninstall_and_reinstall_updates_restore_target(self):
        cli.install(ROOT, self.home)
        replacement = {'type': 'command', 'command': 'replacement'}
        cli.write(self.settings, {'statusLine': replacement})
        cli.uninstall(self.home)
        self.assertEqual(cli.read(self.settings)['statusLine'], replacement)
        cli.install(ROOT, self.home)
        cli.uninstall(self.home)
        self.assertEqual(cli.read(self.settings)['statusLine'], replacement)

    def test_unknown_destination_invalid_config_and_missing_node_are_not_overwritten(self):
        self.runtime.mkdir(parents=True)
        unknown = self.runtime / 'keep.txt'; unknown.write_text('keep')
        with self.assertRaises(RuntimeError): cli.install(ROOT, self.home)
        self.assertEqual(unknown.read_text(), 'keep')
        shutil.rmtree(self.runtime)
        self.settings.write_text('[]')
        with self.assertRaises(RuntimeError): cli.install(ROOT, self.home)
        self.assertEqual(self.settings.read_text(), '[]')
        with self.assertRaises(RuntimeError): cli.install(ROOT, self.home, node='nonexistent-node-fixture')

    def test_failed_upgrade_keeps_original_recovery_and_recognizes_old_command(self):
        cli.write(self.settings, {'statusLine': {'command': 'original'}})
        cli.install(ROOT, self.home, language='en')
        old = cli.read(self.settings)['statusLine']
        with patch.object(cli.shutil, 'copy2', side_effect=OSError('fixture copy failure')):
            with self.assertRaises(OSError): cli.install(ROOT, self.home, language='zh-CN')
        self.assertEqual(cli.read(self.settings)['statusLine'], old)
        cli.install(ROOT, self.home, language='zh-CN')
        cli.uninstall(self.home)
        self.assertEqual(cli.read(self.settings)['statusLine'], {'command': 'original'})

    def test_concurrent_settings_edits_are_not_overwritten(self):
        original_copy = cli.shutil.copy2
        def copy_and_edit(source, target):
            result = original_copy(source, target)
            cli.write(self.settings, {'userChanged': True})
            return result
        with patch.object(cli.shutil, 'copy2', side_effect=copy_and_edit):
            with self.assertRaises(RuntimeError): cli.install(ROOT, self.home)
        self.assertEqual(cli.read(self.settings), {'userChanged': True})

    def test_symlink_runtime_and_nested_links_are_rejected_before_mutation(self):
        target = self.home / 'outside'; target.mkdir()
        self.base.mkdir(parents=True)
        try:
            self.runtime.symlink_to(target, target_is_directory=True)
        except OSError:
            self.skipTest('Symlink creation requires OS permission')
        with self.assertRaises(RuntimeError): cli.install(ROOT, self.home)
        self.runtime.unlink()
        cli.install(ROOT, self.home)
        (self.runtime / 'escape').symlink_to(target, target_is_directory=True)
        before = self.settings.read_bytes()
        with self.assertRaises(RuntimeError): cli.uninstall(self.home)
        self.assertEqual(self.settings.read_bytes(), before)
        self.assertTrue(target.exists())

    def test_platform_shell_quoting_and_windows_quote_free_transport(self):
        for platform in ('linux', 'darwin'):
            self.assertEqual(cli.command('/node path/node', '/home/user/test.mjs', 'en', platform),
                             "'/node path/node' /home/user/test.mjs --language en")
        selected = cli.command('C:\\Program Files\\node.exe', "C:\\空格 & %var%!\\O'Brien\\test.mjs", platform='win32')
        self.assertNotIn('"', selected)
        decoded = base64.b64decode(selected.split()[-1]).decode('utf-16-le')
        self.assertIn("& 'C:\\Program Files\\node.exe'", decoded)
        self.assertIn("'C:\\空格 & %var%!\\O''Brien\\test.mjs'", decoded)
        with self.assertRaises(RuntimeError): cli.command('C:\\node\n.exe', 'C:\\test.mjs', platform='win32')

    @unittest.skipUnless(os.name == 'nt', 'Windows CMD runner only')
    def test_windows_cmd_argument_transport_matches_real_cli(self):
        cli.install(ROOT, self.home, language='zh-CN')
        selected = cli.read(self.settings)['statusLine']['command']
        result = subprocess.run(['cmd.exe', '/d', '/s', '/c', selected],
                                input='{}', capture_output=True, encoding='utf-8', timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('上下文', re.sub(r'\x1b\[[\d;]+m', '', result.stdout))

    def test_active_lifecycle_lock_blocks_overlapping_install(self):
        self.base.mkdir(parents=True)
        (self.base / '.antigrative-dashboard.lock').write_text('fixture')
        with self.assertRaises(RuntimeError): cli.install(ROOT, self.home)
        self.assertFalse(self.settings.exists())

    def test_install_records_package_version_and_status_reports_staleness(self):
        expected = cli.source_version(ROOT)
        self.assertTrue(expected)
        before = cli.inspect_status(self.home, ROOT)
        self.assertFalse(before['installed'])
        self.assertFalse(before['stale'])
        self.assertIsNone(before['version'])

        cli.install(ROOT, self.home)
        meta = cli.read(self.runtime / 'installation.json')
        self.assertEqual(meta['version'], expected)

        fresh = cli.inspect_status(self.home, ROOT)
        self.assertTrue(fresh['installed'])
        self.assertEqual(fresh['version'], expected)
        self.assertEqual(fresh['sourceVersion'], expected)
        self.assertFalse(fresh['stale'])

        cli.write(self.runtime / 'installation.json', {'name': cli.NAME, 'schema': 1, 'version': '0.8.12'})
        self.assertTrue(cli.inspect_status(self.home, ROOT)['stale'])

        cli.write(self.runtime / 'installation.json', {'name': cli.NAME, 'schema': 1})
        self.assertTrue(cli.inspect_status(self.home, ROOT)['stale'])

        output = io.StringIO()
        with patch('sys.stdout', output):
            cli.status(self.home, ROOT)
        reported = json.loads(output.getvalue())
        self.assertTrue(reported['stale'])
        self.assertIsNone(reported['version'])
        self.assertEqual(reported['sourceVersion'], expected)

    def test_command_forwards_reset_time_only_when_exact(self):
        self.assertEqual(
            cli.command('/node', '/home/user/test.mjs', None, 'darwin', reset_time='exact'),
            "/node /home/user/test.mjs --reset-time exact",
        )
        self.assertNotIn('--reset-time', cli.command('/node', '/home/user/test.mjs', None, 'darwin', reset_time='countdown'))
        self.assertNotIn('--reset-time', cli.command('/node', '/home/user/test.mjs', None, 'darwin'))
        with self.assertRaises(RuntimeError):
            cli.command('/node', '/home/user/test.mjs', None, 'darwin', reset_time='soon')

    def test_install_and_command_forward_hide_claude_and_show_model_flags(self):
        self.assertEqual(
            cli.command('/node path/node', '/home/user/test.mjs', 'zh-CN', 'darwin', hide_claude=True, show_model=True),
            "'/node path/node' /home/user/test.mjs --language zh-CN --hide-claude --show-model",
        )
        win_cmd = cli.command('C:\\node.exe', 'C:\\test.mjs', 'en', 'win32', hide_claude=True, show_model=True)
        self.assertNotIn('"', win_cmd)
        decoded = base64.b64decode(win_cmd.split()[-1]).decode('utf-16-le')
        self.assertIn('--language en --hide-claude --show-model', decoded)

        cli.install(ROOT, self.home, language='zh-CN', hide_claude=True, show_model=True)
        self.assertTrue(cli.owns(cli.read(self.settings)['statusLine'], cli.read(self.backup)))
        command = cli.read(self.settings)['statusLine']['command']
        startup_timeout = 30 if os.name == 'nt' and os.environ.get('CI') else 10
        payload = {
            'model': {'id': 'gemini-4-hydrogen-xhigh'},
            'agent_state': 'working',
            'terminal_width': 42,
            'quota': {'gemini-5h': {'remaining_fraction': 0.8}, '3p-5h': {'remaining_fraction': 0.5}},
        }
        result = subprocess.run(command, shell=True, input=json.dumps(payload), capture_output=True, encoding='utf-8', timeout=startup_timeout)
        self.assertEqual(result.returncode, 0, result.stderr)
        plain = re.sub(r'\x1b\[[\d;]+m', '', result.stdout).strip().splitlines()
        self.assertEqual(plain[0], 'Gemini 4 Hydrogen (XHigh) · 生成中')
        self.assertNotIn('Claude', '\n'.join(plain))
        self.assertIn('Gemini', '\n'.join(plain))
        cli.uninstall(self.home)
        self.assertFalse(self.runtime.exists())


if __name__ == '__main__':
    unittest.main()
