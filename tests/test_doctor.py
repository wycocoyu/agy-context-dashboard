"""Contract and behaviour tests for the read-only health diagnostics (`manage.py doctor`).

Every case builds a throwaway HOME and injects `platform/home/env/run/probe/exists/http`
into `compat/doctor.py`, the same style as `tests/test_sidecar_runtime.py:53-79`. Nothing
here touches the real user profile, and the read-only cases assert that explicitly.
"""
import contextlib
try:
    import fcntl
except ImportError:  # Windows has no fcntl; lock tests fall back to msvcrt byte locks.
    fcntl = None
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unittest

if os.name == 'nt':
    import msvcrt
else:
    msvcrt = None

ROOT = Path(__file__).resolve().parents[1]


def hold_probe_lock(path):
    """Hold the lock byte range doctor probes, using the same primitive the
    production branch uses on this platform. Returns a release callable."""
    fd = os.open(str(path), os.O_RDWR)
    if msvcrt is not None:
        os.lseek(fd, 0, os.SEEK_SET)
        msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)

        def release():
            os.lseek(fd, 0, os.SEEK_SET)
            msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
            os.close(fd)
    else:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)

        def release():
            fcntl.flock(fd, fcntl.LOCK_UN)
            os.close(fd)
    return release


def _source_version():
    """Default installed CLI version must track package.json, otherwise cli.stale warns after every release."""
    try:
        return json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
    except (OSError, ValueError, KeyError):
        return '0.0.0'

FIELDS = ('id', 'group', 'scope', 'title', 'status', 'severity', 'evidence', 'message', 'remediation')
GROUPS = {'runtime', 'install', 'sidecar', 'fs', 'update', 'cli', 'ide', 'platform', 'release', 'dev'}
SCOPES = {'core', 'desktop', 'cli', 'update', 'ide', 'release', 'dev'}
STATUSES = {'pass', 'warn', 'fail', 'skip'}
SEVERITIES = {'high', 'medium', 'low'}
PLUGIN_NAME = 'antigravity-pulse'
PORT = 58863
ALIVE_PID = os.getpid()
_reaped = subprocess.Popen([sys.executable, '-c', 'pass'])
DEAD_PID = _reaped.pid
_reaped.wait()
SIDECAR_IDENTITY = 'node /plugins/antigravity-pulse/sidecars/panel/main.mjs'
HEALTH_SENTINEL = 'SENTINEL-conversation-body-must-never-appear'
TOKEN_SENTINEL = 'SENTINELtokenvalue'
EMAIL_SENTINEL = 'someone.real@corp.example.com'

_spec = importlib.util.spec_from_file_location('doctor_under_test', ROOT / 'compat' / 'doctor.py')
doctor = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(doctor)


def _load(relative, name):
    module = importlib.util.module_from_spec(importlib.util.spec_from_file_location(name, ROOT / relative))
    module.__spec__.loader.exec_module(module)
    return module


def _platform_paths(platform, home, env=None):
    module = _load('compat/platform_paths.py', 'pp_for_fixture')
    return {key: Path(value) for key, value in
            module.platform_paths(platform=platform, home=str(home), env=env or {}).items()}


def _write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding='utf-8')
    return path


def build_home(root, *, platform='win32', installed=True, enabled=True, config_raw=None,
               sidecar_command='node', health_state='mounted', health_age=2.0, record_pid=ALIVE_PID,
               preferences_extra=None, mixed_source=False, shadow_dir=False, transaction_age=None,
               cli_installed=False, cli_version=None, home_name='home', record=True,
               app_asar=None, write_app=True):
    """Create a fixture profile and return (home, env, path-map)."""
    home = Path(root) / home_name
    env0 = {}
    if app_asar:
        env0['AG_PULSE_APP_ASAR'] = str(home / app_asar)
    paths = _platform_paths(platform, home, env0)
    plugin = home / '.gemini' / 'config' / 'plugins' / PLUGIN_NAME
    data = home / '.gemini' / 'antigravity' / 'sidecar_data' / PLUGIN_NAME / 'panel' / 'data'
    map_ = {'home': home, 'settings': paths['settings'], 'profile': paths['profile'], 'app': paths['app'],
            'backups': paths['backups'], 'local': paths['local'], 'plugin': plugin, 'data': data,
            'config': home / '.gemini' / 'config' / 'config.json',
            'sidecar': plugin / 'sidecars' / 'panel' / 'sidecar.json',
            'owner': data / 'active-sidecar.json',
            'health': data / 'integration-state.json',
            'preferences': paths['settings'].parent / 'preferences.json',
            'lock': plugin.parent / '.antigravity-pulse-update.lock',
            'transaction': plugin / '.antigravity-pulse-update-transaction',
            'debugPort': paths['profile'] / 'DevToolsActivePort'}
    _write(map_['settings'], json.dumps({'firstRunDone': True, 'theme': 'auto'}))
    if config_raw is None:
        config_raw = json.dumps({'plugins': {PLUGIN_NAME: {'enabled': enabled}}})
    _write(map_['config'], config_raw)
    _write(map_['preferences'], json.dumps({'language': 'zh-CN', 'schema': 1, 'revision': 3,
                                           **(preferences_extra or {})}))
    if installed:
        _write(plugin / 'plugin.json', json.dumps({'name': PLUGIN_NAME, 'version': '1.0.19'}))
        _write(plugin / 'compat' / 'runtime-ui.mjs', '// runtime\n')
        _write(plugin / 'sidecars' / 'panel' / 'main.mjs', '// panel\n')
        _write(map_['sidecar'], json.dumps({'command': sidecar_command,
                                            'args': ['--max-old-space-size=192', 'main.mjs'],
                                            'restart_policy': 'always'}))
    if write_app:
        _write(map_['app'], 'fake asar body')
    _write(map_['backups'] / 'app.asar.patch.json', json.dumps({'kind': 'patch.json'}))
    checked_at = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() - health_age))
    _write(map_['health'], json.dumps({'state': health_state, 'mode': 'runtime', 'windows': 1,
                                       'message': HEALTH_SENTINEL, 'checkedAt': checked_at}))
    if record:
        _write(map_['owner'], json.dumps({'pid': record_pid, 'startedAt': (time.time() - 60.0) * 1000,
                                          'token': TOKEN_SENTINEL, 'command': SIDECAR_IDENTITY}))
    if mixed_source:
        _write(plugin / 'manage.py', '# repository source\n')
    if shadow_dir:
        _write(home / '.gemini' / 'config' / 'plugins' / 'pulse-copy' / 'plugin.json',
               json.dumps({'name': PLUGIN_NAME, 'version': '1.0.9'}))
    if transaction_age is not None:
        map_['transaction'].mkdir(parents=True, exist_ok=True)
        stamp = time.time() - transaction_age
        os.utime(map_['transaction'], (stamp, stamp))
    if cli_installed:
        lifecycle = _load('cli/lifecycle.py', 'fixture_cli_lifecycle')
        buffer = io.StringIO()
        with contextlib.redirect_stdout(buffer):
            lifecycle.install(str(ROOT), str(home))
        base, settings, cli_root, backup = lifecycle.paths(home)
        _write(Path(cli_root) / 'installation.json', json.dumps({'version': cli_version or _source_version()}))
        map_['cliBase'] = Path(base)
        map_['cliRoot'] = Path(cli_root)
        map_['cliSettings'] = Path(settings)
        map_['cliBackup'] = Path(backup)
    env = {'USERPROFILE': str(home), 'APPDATA': str(home / 'AppData' / 'Roaming'),
           'LOCALAPPDATA': str(paths['local']), 'HOME': str(home), 'PATH': '/usr/bin:/bin', **env0}
    return home, env, map_


def fake_context(map_, *, listeners=None, probe_ok=True, http=None, node_version='v24.0.0',
                 python_version=(3, 12, 0)):
    """Deterministic run/probe/http/which stubs for the fixture profile."""

    def runner(argv, timeout):
        text = ' '.join(str(item) for item in argv)
        if 'lsof' in text or 'netstat' in text:
            if argv[0].endswith('lsof'):
                out = ''
                for pid, ports in (listeners or {}).items():
                    out += 'p%s\n' % pid
                    for port in ports:
                        out += 'n127.0.0.1:%s\n' % port
                return 0, out
            rows = ['Proto Local Address Foreign Address State PID']
            for pid, ports in (listeners or {}).items():
                for port in ports:
                    rows.append('TCP 0.0.0.0:%s 0.0.0.0:0 LISTENING %s' % (port, pid))
            return 0, '\n'.join(rows)
        if '-o command' in text or 'Get-CimInstance' in text:
            return 0, SIDECAR_IDENTITY
        if 'pgrep' in text:
            return 0, '\n'.join(str(pid) for pid in (listeners or {}))
        if 'node' in text and '--version' in text:
            return 0, node_version + '\n'
        if 'python' in text and '--version' in text:
            return 0, 'Python %s\n' % '.'.join(str(part) for part in python_version)
        if 'statusline' in text:
            return 0, '{"text":"ctx 12%"}'
        return 0, ''

    def probe(command, extra_env=None):
        return bool(probe_ok)

    def http_stub(url, timeout):
        if http is not None:
            return http(url, timeout)
        body = {'state': 'mounted', 'mode': 'runtime', 'windows': 1,
                'checkedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() - 2.0))}
        return 200, json.dumps(body), None

    def which(name):
        base = str(name).rsplit('/', 1)[-1]
        if base in ('node', 'python', 'python3', 'netstat', 'netstat.exe', 'lsof', 'pgrep', 'powershell.exe'):
            return '/usr/bin/' + base
        return None

    return {'run': runner, 'probe': probe, 'http': http_stub, 'which': which}


class Fixture(unittest.TestCase):
    """Base class that builds one healthy installed profile per test."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='ag-doctor-')
        self.addCleanup(self.temp.cleanup)
        # macOS exposes tempdir through a symlink; lifecycle.regular() would read that
        # as a junction inside the fixture.
        self.root = Path(os.path.realpath(self.temp.name))
        self.build()

    def build(self, **kwargs):
        self.home, self.env, self.map_ = build_home(self.root, **kwargs)
        self.listeners = {ALIVE_PID: [PORT]}

    def kwargs(self, **overrides):
        merged = {'platform': 'win32', 'home': str(self.home), 'env': self.env, 'source': str(ROOT)}
        merged.update(fake_context(self.map_, listeners=self.listeners))
        merged.update(overrides)
        return merged

    def doc(self, **overrides):
        return doctor.run_checks(**self.kwargs(**overrides))

    def main(self, **overrides):
        out, err = io.StringIO(), io.StringIO()
        code = doctor.doctor_main(stream=out, error_stream=err, **self.kwargs(**overrides))
        return code, out.getvalue(), err.getvalue()


def by_id(doc):
    return {item['id']: item for item in doc['checks']}


def scenario(root, name, *, platform='win32', listeners=None, home_kwargs=None, fake_kwargs=None,
             run_kwargs=None, after=None):
    """Build a second fixture profile under the same temp dir and run every check against it."""
    home, env, map_ = build_home(Path(root) / name, platform=platform, **(home_kwargs or {}))
    if after is not None:
        after(map_)
    kwargs = {'platform': platform, 'home': str(home), 'env': env, 'source': str(ROOT)}
    kwargs.update(fake_context(map_,
                               listeners=listeners if listeners is not None else {ALIVE_PID: [PORT]},
                               **(fake_kwargs or {})))
    kwargs.update(run_kwargs or {})
    return by_id(doctor.run_checks(**kwargs)), map_


class DoctorContractTests(Fixture):
    def test_registry_matches_the_requirements_matrix(self):
        self.assertEqual(len(doctor.CHECKS), 36)
        self.assertEqual(len(doctor.CHECK_IDS), 36)
        self.assertEqual({item.severity for item in doctor.CHECKS}, SEVERITIES)
        counts = {level: sum(1 for item in doctor.CHECKS if item.severity == level)
                  for level in ('high', 'medium', 'low')}
        self.assertEqual(counts, {'high': 13, 'medium': 14, 'low': 9})
        for cid, short in (('runtime.os', 'A1'), ('sidecar.http', 'C3'), ('fs.dev-data', 'D5'),
                           ('release.artifacts', 'E4'), ('ide.process-lineage', 'G4'), ('platform.logs', 'H4')):
            self.assertEqual(doctor.SHORT_IDS[cid], short)

    def test_default_scope_emits_thirty_two_checks(self):
        doc = self.doc()
        self.assertEqual(len(doc['checks']), 32)
        for scope in ('ide', 'release', 'dev'):
            self.assertFalse([item for item in doc['checks'] if item['scope'] == scope], scope)

    def test_all_scope_adds_the_four_extra_checks(self):
        base = self.doc()
        full = self.doc(scope='all')
        self.assertEqual(len(base['checks']), 32)
        self.assertEqual(len(full['checks']), 36)
        self.assertEqual({item['id'] for item in full['checks']} - {item['id'] for item in base['checks']},
                         {'fs.dev-data', 'release.artifacts', 'ide.extension-state', 'ide.process-lineage'})

    def test_document_shape_is_stable(self):
        doc = self.doc()
        self.assertEqual(sorted(doc), ['appVersion', 'checks', 'generatedAt', 'platform', 'schema', 'strict',
                                       'summary'])
        self.assertEqual(doc['schema'], 1)
        self.assertEqual(doc['platform'], 'win32')
        self.assertEqual(doc['appVersion'], json.loads((ROOT / 'plugin.json').read_text())['version'])
        self.assertRegex(doc['generatedAt'], r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$')
        self.assertIs(doc['strict'], False)
        self.assertEqual(sorted(doc['summary']), ['counts', 'exitCode', 'overall'])
        self.assertEqual(sorted(doc['summary']['counts']), ['fail', 'pass', 'skip', 'warn'])
        self.assertEqual(sum(doc['summary']['counts'].values()), len(doc['checks']))
        self.assertIn(doc['summary']['overall'], {'pass', 'warn', 'fail'})

    def test_every_row_carries_the_nine_documented_fields(self):
        for doc in (self.doc(), self.doc(scope='all')):
            for item in doc['checks']:
                self.assertEqual(tuple(item), FIELDS, item['id'])
                self.assertIn(item['group'], GROUPS)
                self.assertIn(item['scope'], SCOPES)
                self.assertIn(item['status'], STATUSES)
                self.assertIn(item['severity'], SEVERITIES)
                self.assertTrue(item['title'] and item['message'])
                self.assertIsInstance(item['evidence'], dict)
                self.assertIsInstance(item['remediation'], list)
                for entry in item['remediation']:
                    self.assertEqual(sorted(entry), ['command', 'text'])
                for key, value in item['evidence'].items():
                    self.assertIsInstance(value, (str, int, float, bool), '%s.%s' % (item['id'], key))

    def test_ids_are_unique_and_skips_explain_themselves(self):
        doc = self.doc(scope='all')
        ids = [item['id'] for item in doc['checks']]
        self.assertEqual(len(ids), len(set(ids)))
        skipped = [item for item in doc['checks'] if item['status'] == 'skip']
        self.assertTrue(skipped)
        for item in skipped:
            self.assertIn('reason', item['evidence'], item['id'])

    def test_healthy_fixture_reports_no_failure(self):
        doc = self.doc()
        self.assertEqual([item['id'] for item in doc['checks'] if item['status'] == 'fail'], [])
        self.assertEqual(doc['summary']['exitCode'], 0)
        for cid in ('sidecar.owner', 'sidecar.port', 'sidecar.http', 'plugin.integrity', 'fs.preferences'):
            self.assertEqual(by_id(doc)[cid]['status'], 'pass', by_id(doc)[cid]['message'])

    def test_check_selection_overrides_scope(self):
        doc = self.doc(checks=['fs.settings'])
        self.assertEqual([item['id'] for item in doc['checks']], ['fs.settings'])
        with self.assertRaises(doctor.DoctorArgumentError):
            self.doc(checks=['nope.nope'])

    def test_remediation_commands_are_copyable_and_existing(self):
        """AC-06: a remediation command is a bare runnable command, and it exists in manage.py."""
        rows, _map = scenario(self.root, 'remediation', platform='win32',
                              home_kwargs={'installed': False, 'enabled': False, 'config_raw': '{',
                                           'record': False, 'cli_installed': False},
                              run_kwargs={'scope': 'all'})
        commands = [entry['command'] for row in rows.values() for entry in row['remediation']
                    if entry['command']]
        self.assertGreaterEqual(len(commands), 4, sorted(set(commands)))
        allowed = {'install', 'enable', 'disable', 'uninstall', 'install-cli', 'install --with-cli',
                   'install-launcher', 'uninstall-launcher', 'launch', 'launch --relaunch',
                   'set-remote-bridge', 'set-remote-endpoint', 'status', 'status-cli', 'package', 'doctor'}
        for command in sorted(set(commands)):
            words = command.split()
            self.assertNotIn('\n', command, command)
            if words[0] == 'node':
                self.assertEqual(words[:2], ['node', 'sidecars/panel/main.mjs'], command)
                continue
            self.assertEqual(words[:2], ['python', 'manage.py'], command)
            head = words[2]
            tail = next((word for word in words[3:]
                         if word in ('--with-cli', '--relaunch')), None)
            key = f'{head} {tail}' if tail else head
            self.assertIn(key, allowed, command)
        extracted = [(row['id'], entry) for row in rows.values() for entry in row['remediation']
                     if entry['command'] and entry['command'] in entry['text']]
        self.assertTrue(extracted, 'no command was recovered from the advice text')


class DoctorExitCodeTests(Fixture):
    def test_warn_does_not_change_exit_code_but_strict_does(self):
        _write(self.map_['lock'], '')
        self.addCleanup(hold_probe_lock(self.map_['lock']))
        locked = self.doc()
        self.assertEqual(by_id(locked)['update.lock']['status'], 'warn')
        self.assertEqual(by_id(locked)['update.lock']['evidence'].get('held'), True)
        self.assertEqual(locked['summary']['exitCode'], 0)
        strict = self.doc(strict=True)
        self.assertTrue(strict['strict'])
        self.assertEqual(strict['summary']['exitCode'], 1)
        self.assertEqual(strict['summary']['overall'], 'warn')
        self.assertTrue(self.map_['lock'].exists())

    def test_fail_forces_exit_one_in_both_modes(self):
        home, env, map_ = build_home(self.root / 'broken', record_pid=DEAD_PID)
        kwargs = {'platform': 'win32', 'home': str(home), 'env': env, 'source': str(ROOT)}
        kwargs.update(fake_context(map_, listeners={ALIVE_PID: [PORT]}))
        doc = doctor.run_checks(**kwargs)
        self.assertEqual(doc['summary']['overall'], 'fail')
        self.assertEqual(doc['summary']['exitCode'], 1)
        out, err = io.StringIO(), io.StringIO()
        self.assertEqual(doctor.doctor_main(stream=out, error_stream=err, **kwargs), 1)
        self.assertIn('[FAIL]', out.getvalue())

    def test_unsupported_platform_returns_two(self):
        out, err = io.StringIO(), io.StringIO()
        code = doctor.doctor_main(stream=out, error_stream=err,
                                  **self.kwargs(platform='sunos'))
        self.assertEqual(code, 2)
        self.assertTrue(err.getvalue().startswith('Antigravity Dashboard: '), err.getvalue())
        self.assertEqual(out.getvalue(), '')

    def test_bad_arguments_return_two(self):
        for bad in ({'scope': 'bogus'}, {'timeout': 0}, {'timeout': -1}, {'checks': ['nope.nope']}):
            out, err = io.StringIO(), io.StringIO()
            code = doctor.doctor_main(stream=out, error_stream=err, **self.kwargs(**bad))
            self.assertEqual(code, 2, bad)
            self.assertTrue(err.getvalue().startswith('Antigravity Dashboard: '), (bad, err.getvalue()))
            self.assertEqual(out.getvalue(), '')

    def test_internal_probe_error_is_reported_not_fatal(self):
        def boom(argv, timeout):
            raise RuntimeError('simulated probe crash')
        doc = self.doc(run=boom)
        crashed = [item for item in doc['checks'] if item['evidence'].get('reason') == 'internal-error']
        self.assertTrue(crashed)
        for item in crashed:
            self.assertEqual(item['status'], 'warn')

    def test_timeout_budget_marks_the_checks_that_never_ran(self):
        doc = self.doc(timeout=0.0005)
        late = [item for item in doc['checks'] if item['evidence'].get('reason') == 'timeout']
        self.assertTrue(late)
        for item in late:
            self.assertEqual(item['status'], 'warn')
        self.assertEqual(doc['summary']['exitCode'], 0)
        self.assertEqual(self.doc(timeout=0.0005, strict=True)['summary']['exitCode'], 1)


class DoctorReadOnlyTests(Fixture):
    def snapshot(self):
        seen = {}
        for base in (self.home, ROOT / '.data'):
            if not base.exists():
                continue
            for dirpath, dirnames, filenames in os.walk(base):
                dirnames[:] = [d for d in dirnames if d not in ('node_modules', '.git', '__pycache__')]
                for name in filenames:
                    path = Path(dirpath) / name
                    try:
                        info = path.lstat()
                        digest = hashlib.sha256(path.read_bytes()).hexdigest()
                    except OSError:
                        continue
                    seen[str(path)] = (digest, info.st_mtime_ns, info.st_mode)
            seen[str(base) + '/'] = ('dir', 0, 0)
        return seen

    def residue(self):
        hits = []
        for base in (self.home, ROOT / '.data'):
            if base.exists():
                hits.extend(str(item) for item in base.rglob('.doctor-probe-*'))
        return hits

    def test_a_full_run_changes_no_user_file(self):
        _write(self.map_['lock'], 'locked')
        _write(self.map_['transaction'] / 'keep.json', '{}')
        before = self.snapshot()
        self.doc(scope='all')
        self.doc(scope='all', strict=True)
        after = self.snapshot()
        changed = sorted(key for key in set(before) & set(after) if before[key] != after[key])
        created = sorted(set(after) - set(before))
        removed = sorted(set(before) - set(after))
        self.assertEqual(changed, [])
        self.assertEqual(created, [])
        self.assertEqual(removed, [])
        self.assertEqual(self.residue(), [])
        self.assertTrue(self.map_['lock'].exists())
        self.assertTrue(self.map_['lock'].read_text() == 'locked')

    def test_lock_and_backups_survive_a_conflicting_lock(self):
        _write(self.map_['lock'], '')
        release = hold_probe_lock(self.map_['lock'])
        try:
            doc = self.doc(scope='all')
        finally:
            release()
        self.assertEqual(by_id(doc)['update.lock']['status'], 'warn')
        self.assertTrue(self.map_['lock'].exists())
        self.assertTrue(self.map_['backups'].exists())

    def test_no_process_is_ever_spawned_outside_the_probe_allow_list(self):
        seen = []

        def recorder(argv, timeout):
            seen.append([str(item) for item in argv])
            return fake_context(self.map_, listeners=self.listeners)['run'](argv, timeout)

        self.doc(scope='all', run=recorder)
        for argv in seen:
            head = argv[0].rsplit('/', 1)[-1]
            self.assertIn(head, ('lsof', 'netstat.exe', 'netstat', 'ps', 'pgrep', 'node', 'python', 'python3',
                                 'powershell.exe', 'powershell', 'whoami', 'uname'), argv)
        for argv in seen:
            joined = ' '.join(argv)
            for verb in (' kill', ' killall', ' launchctl', ' systemctl', ' pkill', ' taskkill', ' restart'):
                self.assertNotIn(verb, joined)


class DoctorPrivacyTests(Fixture):
    def setUp(self):
        super().setUp()
        _write(self.map_['settings'], json.dumps({'profile': 'default', 'account': EMAIL_SENTINEL,
                                                  'authToken': TOKEN_SENTINEL, 'refresh_token': TOKEN_SENTINEL}))
        _write(self.map_['config'], json.dumps({'plugins': {PLUGIN_NAME: {'enabled': True,
                                                                          'owner': EMAIL_SENTINEL}},
                                                'userEmail': EMAIL_SENTINEL}))

    def test_neither_renderer_leaks_mail_credentials_or_session_text(self):
        doc = self.doc(scope='all')
        payload = json.dumps(doc, ensure_ascii=False)
        code, report, error = self.main(scope='all')
        del code, error
        for text in (payload, report):
            self.assertNotIn(EMAIL_SENTINEL, text)
            self.assertNotIn(TOKEN_SENTINEL, text)
            self.assertNotIn(HEALTH_SENTINEL, text)
            self.assertNotIn('someone.real', text)
            self.assertNotIn('@corp.example.com', text)
        for item in doc['checks']:
            for key, value in item['evidence'].items():
                self.assertNotIn('token', key.lower(), '%s.%s' % (item['id'], key))
                if isinstance(value, str):
                    self.assertNotIn('@', value, '%s.%s' % (item['id'], key))


class DoctorInstallScenarioTests(Fixture):
    def test_missing_installation_degrades_to_skip(self):
        home, env, map_ = build_home(self.root / 'bare', installed=False, record=False)
        kwargs = {'platform': 'win32', 'home': str(home), 'env': env, 'source': str(ROOT)}
        kwargs.update(fake_context(map_, listeners={}))
        doc = doctor.run_checks(**kwargs)
        rows = by_id(doc)
        self.assertEqual(rows['plugin.installed']['status'], 'skip')
        self.assertEqual(rows['plugin.installed']['evidence']['reason'], 'desktop-not-installed')
        self.assertEqual(rows['sidecar.owner']['status'], 'skip')
        self.assertEqual(rows['plugin.enabled']['status'], 'skip')
        self.assertEqual(doc['summary']['exitCode'], 0)

    def test_disabled_plugin_is_a_warning_not_a_failure(self):
        home, env, map_ = build_home(self.root / 'disabled', enabled=False)
        kwargs = {'platform': 'win32', 'home': str(home), 'env': env, 'source': str(ROOT)}
        kwargs.update(fake_context(map_, listeners={ALIVE_PID: [PORT]}))
        rows = by_id(doctor.run_checks(**kwargs))
        self.assertEqual(rows['plugin.enabled']['status'], 'warn')
        self.assertTrue(rows['plugin.enabled']['remediation'])

    def test_unreadable_host_config_fails(self):
        home, env, map_ = build_home(self.root / 'corrupt', config_raw='{"plugins": ')
        kwargs = {'platform': 'win32', 'home': str(home), 'env': env, 'source': str(ROOT)}
        kwargs.update(fake_context(map_, listeners={ALIVE_PID: [PORT]}))
        rows = by_id(doctor.run_checks(**kwargs))
        self.assertEqual(rows['plugin.enabled']['status'], 'fail')

    def test_repository_sources_inside_the_plugin_directory_fail(self):
        home, env, map_ = build_home(self.root / 'mixed', mixed_source=True)
        kwargs = {'platform': 'win32', 'home': str(home), 'env': env, 'source': str(ROOT)}
        kwargs.update(fake_context(map_, listeners={ALIVE_PID: [PORT]}))
        rows = by_id(doctor.run_checks(**kwargs))
        self.assertEqual(rows['plugin.integrity']['status'], 'fail')
        self.assertIn('manage.py', str(rows['plugin.integrity']['evidence'].get('mixedSourceMarkers')))

    def test_second_folder_declaring_the_plugin_fails(self):
        home, env, map_ = build_home(self.root / 'shadow', shadow_dir=True)
        kwargs = {'platform': 'win32', 'home': str(home), 'env': env, 'source': str(ROOT)}
        kwargs.update(fake_context(map_, listeners={ALIVE_PID: [PORT]}))
        rows = by_id(doctor.run_checks(**kwargs))
        self.assertEqual(rows['plugin.integrity']['status'], 'fail')
        self.assertIn('pulse-copy', rows['plugin.integrity']['evidence']['shadowDirectories'])

    def test_unrelated_third_party_plugin_is_not_a_conflict(self):
        neighbour = Path(self.map_['plugin']).parent / 'gdocs'
        _write(neighbour / 'plugin.json', json.dumps({'name': 'gdocs', 'version': '1.2.3'}))
        linked = Path(self.map_['plugin']).parent / 'someone-elses-plugin'
        target = self.root / 'external-plugin'
        _write(target / 'plugin.json', json.dumps({'name': 'external-plugin', 'version': '0.4.7'}))
        try:
            linked.symlink_to(target, target_is_directory=True)
        except OSError:
            self.skipTest('this environment does not allow directory symlinks')
        rows = by_id(self.doc())
        self.assertEqual(rows['plugin.integrity']['status'], 'pass')
        self.assertNotIn('someone-elses-plugin', rows['plugin.integrity']['evidence'].get('shadowDirectories', ''))


class DoctorSidecarScenarioTests(Fixture):
    def test_dead_record_pid_fails_the_owner_check(self):
        rows, _map = scenario(self.root, 'dead', home_kwargs={'record_pid': DEAD_PID}, listeners={})
        self.assertEqual(rows['sidecar.owner']['status'], 'fail')
        self.assertIn(str(DEAD_PID), rows['sidecar.owner']['message'])

    def test_live_pid_running_something_else_fails_the_owner_check(self):
        delegate = fake_context({}, listeners={ALIVE_PID: [PORT]})['run']

        def runner(argv, timeout):
            text = ' '.join(str(item) for item in argv)
            if '-o command' in text or 'Get-CimInstance' in text:
                return 0, '/bin/sleep 300'
            return delegate(argv, timeout)
        rows, _map = scenario(self.root, 'reused', listeners={ALIVE_PID: [PORT]},
                              run_kwargs={'run': runner})
        self.assertEqual(rows['sidecar.owner']['status'], 'fail')
        self.assertIn('command line', rows['sidecar.owner']['message'])

    def test_unreadable_record_fails(self):
        rows, _map = scenario(self.root, 'junk', listeners={ALIVE_PID: [PORT]},
                              after=lambda map_: _write(map_['owner'], 'not-json{'))
        self.assertEqual(rows['sidecar.owner']['status'], 'fail')
        self.assertEqual(rows['sidecar.owner']['evidence']['reason'], 'malformed-record')

    def test_panel_port_held_by_another_process_fails(self):
        rows, _map = scenario(self.root, 'stolen', listeners={DEAD_PID: [17891]})
        self.assertEqual(rows['sidecar.owner']['status'], 'pass')
        self.assertEqual(rows['sidecar.port']['status'], 'fail')
        self.assertIn('different process', rows['sidecar.port']['message'])

    def test_two_listeners_on_one_port_refuse_to_guess(self):
        rows, _map = scenario(self.root, 'twins', listeners={111: [17891], 222: [17891]})
        self.assertEqual(rows['sidecar.port']['status'], 'warn')
        self.assertIn('refusing to guess', rows['sidecar.port']['message'])

    def test_host_assigned_listener_counts_as_a_owned_port(self):
        rows = by_id(self.doc())
        self.assertEqual(rows['sidecar.port']['status'], 'pass')
        self.assertIn(str(PORT), rows['sidecar.port']['evidence']['pidPorts'])

    def test_record_without_any_listener_warns(self):
        rows, _map = scenario(self.root, 'silent', listeners={})
        self.assertEqual(rows['sidecar.port']['status'], 'warn')

    def test_residual_ownership_markers_warn_without_deleting_them(self):
        _write(self.map_['data'] / 'active-sidecar.json.lock', json.dumps({'pid': DEAD_PID}))
        _write(self.map_['data'] / 'active-sidecar.json.7.tmp', '{}')
        rows = by_id(self.doc(scope='all'))
        self.assertEqual(rows['sidecar.lock-residue']['status'], 'warn')
        self.assertTrue((self.map_['data'] / 'active-sidecar.json.lock').exists())
        self.assertTrue((self.map_['data'] / 'active-sidecar.json.7.tmp').exists())

    def test_stale_panel_health_fails(self):
        body = json.dumps({'state': 'mounted', 'checkedAt': time.strftime(
            '%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() - 600))})

        def http(url, timeout):
            return 200, body, None
        rows, _map = scenario(self.root, 'stale-http', listeners={ALIVE_PID: [PORT]},
                              fake_kwargs={'http': http})
        self.assertEqual(rows['sidecar.http']['status'], 'fail')
        self.assertIn('s old', rows['sidecar.http']['message'])

    def test_unreachable_panel_port_fails_while_the_record_pid_is_alive(self):
        def http(url, timeout):
            return None, None, 'ECONNREFUSED'
        rows, _map = scenario(self.root, 'refused', listeners={ALIVE_PID: [PORT]},
                              fake_kwargs={'http': http})
        self.assertEqual(rows['sidecar.http']['status'], 'fail')

    def test_http_timeout_is_a_warning_with_a_reason(self):
        def http(url, timeout):
            return None, None, 'timeout'
        rows, _map = scenario(self.root, 'slow', listeners={ALIVE_PID: [PORT]},
                              fake_kwargs={'http': http})
        self.assertEqual(rows['sidecar.http']['status'], 'warn')
        self.assertEqual(rows['sidecar.http']['evidence']['reason'], 'timeout')

    def test_every_http_probe_stays_on_loopback(self):
        seen = []

        def http(url, timeout):
            seen.append(url)
            return 200, json.dumps({'state': 'mounted', 'windows': 1,
                                    'checkedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ',
                                                               time.gmtime(time.time() - 1))}), None
        scenario(self.root, 'loopback', listeners={ALIVE_PID: [PORT]}, fake_kwargs={'http': http})
        self.assertTrue(seen)
        for url in seen:
            self.assertTrue(url.startswith('http://127.0.0.1:'), url)


class DoctorFileSystemScenarioTests(Fixture):
    @unittest.skipIf(os.name == 'nt', 'POSIX mode bits do not make directories unwritable on Windows')
    def test_unwritable_data_directory_fails(self):
        target = self.map_['data']
        os.chmod(target, 0o500)
        self.addCleanup(os.chmod, target, 0o700)
        rows = by_id(self.doc())
        self.assertEqual(rows['fs.data-dir']['status'], 'fail')
        self.assertEqual(rows['fs.data-dir']['evidence'].get('errno'), 'EACCES')
        self.assertEqual([str(item) for item in self.root.rglob('.doctor-probe-*')], [])

    def test_stale_ide_health_record_warns(self):
        rows, _map = scenario(self.root, 'old-health', home_kwargs={'health_age': 600})
        self.assertEqual(rows['fs.integration-state']['status'], 'warn')
        self.assertIn('stale', rows['fs.integration-state']['message'])

    def test_unknown_state_stays_a_warning_because_only_corrupt_json_fails(self):
        rows, _map = scenario(self.root, 'crashed', home_kwargs={'health_state': 'crashed',
                                                                'health_age': 600})
        self.assertEqual(rows['fs.integration-state']['status'], 'warn')
        self.assertEqual(rows['fs.integration-state']['evidence']['state'], 'crashed')
        rows, _map = scenario(self.root, 'crash-broken',
                              after=lambda map_: _write(map_['health'], '{broken'))
        self.assertEqual(rows['fs.integration-state']['status'], 'fail')

    def test_future_health_timestamp_is_reported_as_skew(self):
        rows, _map = scenario(self.root, 'skew', home_kwargs={'health_age': -3600})
        self.assertEqual(rows['fs.integration-state']['status'], 'warn')
        self.assertIn('future', rows['fs.integration-state']['message'])

    def test_preferences_with_real_store_keys_and_valid_language_pass(self):
        rows, _map = scenario(self.root, 'prefs-ok', home_kwargs={'preferences_extra': {
            'barOrder': ['speed', 'cache'], 'barHidden': ['quota'], 'themeMode': 'dark',
            'usageScope': 'week', 'stripMode': 'compact'}})
        self.assertEqual(rows['fs.preferences']['status'], 'pass', rows['fs.preferences']['evidence'])

    def test_preferences_with_unknown_language_warns(self):
        rows, _map = scenario(self.root, 'prefs-lang', home_kwargs={'preferences_extra': {'language': 'fr'}})
        self.assertEqual(rows['fs.preferences']['status'], 'warn')

    def test_preferences_with_foreign_key_warns(self):
        rows, _map = scenario(self.root, 'prefs-key',
                              home_kwargs={'preferences_extra': {'totallyUnknownKey': 1}})
        self.assertEqual(rows['fs.preferences']['status'], 'warn')
        self.assertIn('totallyUnknownKey', rows['fs.preferences']['evidence']['unknownKeys'])

    def test_corrupt_preferences_fail(self):
        rows, _map = scenario(self.root, 'prefs-broken',
                              after=lambda map_: _write(map_['preferences'], '{oops'))
        self.assertEqual(rows['fs.preferences']['status'], 'fail')


class DoctorUpdateAndCliScenarioTests(Fixture):
    def test_transaction_residue_is_pass_warn_fail_by_age(self):
        rows = by_id(self.doc())
        self.assertEqual(rows['update.transaction']['status'], 'pass')
        rows, _map = scenario(self.root, 'recent', home_kwargs={'transaction_age': 120})
        self.assertEqual(rows['update.transaction']['status'], 'warn')
        rows, _map = scenario(self.root, 'ancient',
                              home_kwargs={'transaction_age': 48 * 3600, 'mixed_source': True})
        self.assertEqual(rows['update.transaction']['status'], 'fail')
        advice = ' '.join(entry['text'] for entry in rows['update.transaction']['remediation'])
        self.assertIn('SHA256', advice)
        self.assertTrue(Path(self.root, 'ancient', 'home', '.gemini', 'config', 'plugins',
                             PLUGIN_NAME, '.antigravity-pulse-update-transaction').exists())

    def test_version_drift_warns(self):
        rows, _map = scenario(self.root, 'drift', after=lambda map_: _write(
            map_['plugin'] / 'plugin.json', json.dumps({'name': PLUGIN_NAME, 'version': '1.0.10'})))
        self.assertEqual(rows['update.version']['status'], 'warn')
        self.assertIn('1.0.10', rows['update.version']['message'])

    def test_cli_scope_skips_until_installed(self):
        rows = by_id(self.doc())
        for cid in ('cli.runtime', 'cli.configured', 'cli.stale'):
            self.assertEqual(rows[cid]['status'], 'skip', cid)
            self.assertEqual(rows[cid]['evidence']['reason'], 'cli-not-installed', cid)
        self.assertEqual(rows['cli.links']['status'], 'skip')

    def test_installed_cli_passes_and_stale_version_warns(self):
        rows, _map = scenario(self.root, 'cli', listeners={ALIVE_PID: [PORT]},
                              home_kwargs={'cli_installed': True})
        for cid in ('cli.runtime', 'cli.configured', 'cli.links', 'cli.render', 'cli.lock', 'cli.stale'):
            self.assertEqual(rows[cid]['status'], 'pass', (cid, rows[cid]['message']))
        rows, _map = scenario(self.root, 'cli-old', listeners={ALIVE_PID: [PORT]},
                              home_kwargs={'cli_installed': True, 'cli_version': '1.0.2'})
        self.assertEqual(rows['cli.stale']['status'], 'warn')

    def test_recovery_record_without_files_fails(self):
        def strip(map_):
            (map_['cliRoot'] / 'cli' / 'statusline.mjs').unlink()
        rows, _map = scenario(self.root, 'cli-broken', home_kwargs={'cli_installed': True}, after=strip)
        self.assertEqual(rows['cli.runtime']['status'], 'fail')

    def test_linked_cli_directory_fails(self):
        def link(map_):
            real = self.root / 'cli-real'
            _write(real / 'cli' / 'statusline.mjs', '// adapter\n')
            _write(real / 'installation.json', json.dumps({'version': '1.0.19'}))
            shutil.rmtree(map_['cliRoot'])
            map_['cliRoot'].symlink_to(real, target_is_directory=True)
        rows, _map = scenario(self.root, 'cli-link', home_kwargs={'cli_installed': True}, after=link)
        self.assertEqual(rows['cli.links']['status'], 'fail')
        self.assertIn('root', rows['cli.links']['evidence']['linkedPaths'])


class DoctorPlatformScenarioTests(Fixture):
    def linux_probe(self, name, *, hide_proc=True, extra_env=None, listeners=None):
        real = os.path.exists

        def exists(path):
            text = str(path)
            if hide_proc and text.startswith('/proc'):
                return False
            if text.startswith('/opt/Antigravity') or text.startswith('/Applications/Antigravity'):
                return False
            return real(path)
        env = {**self.env, **(extra_env or {})}
        rows, _map = scenario(self.root, name, platform='linux', listeners=listeners or {},
                              home_kwargs={'app_asar': 'no-host/resources/app.asar', 'write_app': False},
                              run_kwargs={'exists': exists, 'env': env, 'scope': 'all'})
        return rows

    def test_linux_without_proc_degrades_dependencies_to_skip(self):
        rows = self.linux_probe('noproc')
        self.assertEqual(rows['platform.port-tools']['status'], 'warn')
        self.assertEqual(rows['sidecar.port']['status'], 'skip')
        self.assertIn('port-tools', rows['sidecar.port']['evidence']['reason'])
        self.assertEqual(rows['ide.process-lineage']['status'], 'skip')
        self.assertNotEqual(rows['sidecar.port']['status'], 'fail')

    def test_headless_linux_skips_renderer_checks(self):
        rows = self.linux_probe('headless',
                                extra_env={'SSH_CONNECTION': '10.0.0.2 50000 10.0.0.1 22'},
                                listeners={ALIVE_PID: [PORT]})
        self.assertEqual(rows['platform.headless']['status'], 'warn')
        for cid in ('desktop.debug-port', 'sidecar.http', 'ide.extension-state'):
            self.assertEqual(rows[cid]['status'], 'skip', cid)
            self.assertEqual(rows[cid]['evidence']['reason'], 'headless-host', cid)

    def test_windows_non_ascii_home_with_bare_node_fails(self):
        rows, _map = scenario(self.root, 'zh',
                              home_kwargs={'home_name': '\u5f20\u4e09'},
                              fake_kwargs={'probe_ok': False},
                              run_kwargs={'env': {**self.env, 'PATH': ''}})
        self.assertEqual(rows['platform.win-ascii']['status'], 'fail')
        self.assertEqual(rows['platform.win-ascii']['evidence']['trigger'], 'non-ascii-path')

    def test_windows_ascii_home_without_trigger_passes(self):
        rows = by_id(self.doc())
        self.assertEqual(rows['platform.win-ascii']['status'], 'pass')

    def test_non_windows_skips_the_ascii_check(self):
        rows = by_id(self.doc(platform='darwin'))
        self.assertEqual(rows['platform.win-ascii']['status'], 'skip')
        self.assertEqual(rows['platform.win-ascii']['evidence']['reason'], 'platform-not-win32')

    def test_debug_port_file_present_passes(self):
        rows, _map = scenario(self.root, 'debugport', listeners={ALIVE_PID: [PORT]},
                              after=lambda map_: _write(map_['debugPort'], '59012\n/browser-id\n'))
        self.assertEqual(rows['desktop.debug-port']['status'], 'pass')

    def test_no_logs_flag_skips_the_log_check(self):
        rows = by_id(self.doc(no_logs=True))
        self.assertEqual(rows['platform.logs']['status'], 'skip')
        self.assertEqual(rows['platform.logs']['evidence']['reason'], 'logs-disabled-by-flag')


class DoctorRenderingTests(Fixture):
    def test_plain_output_lists_every_check_in_order(self):
        doc = self.doc(scope='all')
        code, text, error = self.main(color=False, scope='all')
        self.assertNotIn('\x1b[', text)
        self.assertEqual(error, '')
        self.assertIn('Antigravity Dashboard Doctor', text)
        badges = re.compile(r'^\[\s*\w+\s*\]\s+([A-H]\d)\s+([a-z-]+\.[a-z-]+)')
        rows = [badges.match(line) for line in text.splitlines() if badges.match(line)]
        self.assertEqual(len(rows), len(doc['checks']))
        self.assertEqual([match.group(1) for match in rows],
                         [doctor.SHORT_IDS[item['id']] for item in doc['checks']])
        self.assertEqual(rows[0].group(2), 'runtime.os')
        self.assertEqual(rows[-1].group(2), 'platform.logs')
        self.assertTrue(any(line.startswith('Summary:') for line in text.splitlines()))

    def test_colour_modes_toggle_the_badges(self):
        _unused, plain, _err = self.main(color=False)
        _unused, colour, _err = self.main(color=True)
        self.assertIn('\x1b[', colour)
        self.assertNotIn('\x1b[', plain)
        env = {**self.env, 'NO_COLOR': '1'}
        _unused, inherited, _err = self.main(env=env)
        self.assertNotIn('\x1b[', inherited)

    def test_quiet_only_shows_problems_and_the_summary(self):
        home, env, map_ = build_home(self.root / 'quiet', enabled=False, transaction_age=120)
        kwargs = {'platform': 'win32', 'home': str(home), 'env': env, 'source': str(ROOT)}
        kwargs.update(fake_context(map_, listeners={ALIVE_PID: [PORT]}))
        doc = doctor.run_checks(**kwargs)
        lines = doctor.render_report(doc, color=False, quiet=True, encoding='utf-8')
        body = [line for line in lines if line.startswith('[')]
        self.assertTrue(body)
        for line in body:
            self.assertTrue(line.startswith('[WARN]') or line.startswith('[FAIL]'), line)
        self.assertTrue(any(line.startswith('Summary:') for line in lines))

    def test_failures_print_a_remediation_arrow(self):
        home, env, map_ = build_home(self.root / 'arrow', record_pid=DEAD_PID)
        kwargs = {'platform': 'win32', 'home': str(home), 'env': env, 'source': str(ROOT)}
        kwargs.update(fake_context(map_, listeners={}))
        _unused, text, _err = doctor_main_capture(doctor, kwargs)
        self.assertIn('[FAIL]', text)
        self.assertIn('→', text)

    def test_narrow_console_encoding_falls_back_to_ascii(self):
        home, env, map_ = build_home(self.root / 'ascii', record_pid=DEAD_PID)
        kwargs = {'platform': 'win32', 'home': str(home), 'env': env, 'source': str(ROOT)}
        kwargs.update(fake_context(map_, listeners={}))
        doc = doctor.run_checks(**kwargs)
        lines = doctor.render_report(doc, color=False, quiet=False, encoding='cp1252')
        text = '\n'.join(lines)
        text.encode('cp1252')
        self.assertNotIn('·', text)
        self.assertNotIn('→', text)
        self.assertIn('Antigravity Dashboard Doctor', text)


def doctor_main_capture(module, kwargs, **overrides):
    out, err = io.StringIO(), io.StringIO()
    code = module.doctor_main(stream=out, error_stream=err, **kwargs, **overrides)
    return code, out.getvalue(), err.getvalue()


class DoctorCliWiringTests(unittest.TestCase):
    def test_manage_py_doctor_runs_and_emits_schema_one(self):
        result = subprocess.run([sys.executable, str(ROOT / 'manage.py'), 'doctor', '--scope', 'core',
                                 '--json', '--no-color'], capture_output=True, text=True, cwd=str(ROOT),
                                timeout=120)
        self.assertIn(result.returncode, (0, 1), result.stderr)
        doc = json.loads(result.stdout)
        self.assertEqual(doc['schema'], 1)
        self.assertEqual(len(doc['checks']), 12)

    def test_manage_py_rejects_an_unknown_scope_with_two(self):
        result = subprocess.run([sys.executable, str(ROOT / 'manage.py'), 'doctor', '--scope', 'nope'],
                                capture_output=True, text=True, cwd=str(ROOT), timeout=60)
        self.assertEqual(result.returncode, 2)
        self.assertTrue(result.stderr.startswith('Antigravity Dashboard: '), result.stderr)

    def test_package_json_exposes_the_doctor_script(self):
        scripts = json.loads((ROOT / 'package.json').read_text())['scripts']
        self.assertEqual(scripts['doctor'], 'python manage.py doctor')

    def test_output_flag_writes_the_same_document(self):
        staging = Path(tempfile.mkdtemp(prefix='ag-doctor-out-'))
        self.addCleanup(lambda: shutil.rmtree(staging, ignore_errors=True))
        target = staging / 'report.json'
        home, env, map_ = build_home(staging / 'home')
        kwargs = {'platform': 'win32', 'home': str(home), 'env': env, 'source': str(ROOT)}
        kwargs.update(fake_context(map_, listeners={ALIVE_PID: [PORT]}))
        code, text, error = doctor_main_capture(doctor, kwargs, output=str(target))
        self.assertEqual(code, 0, error)
        self.assertIn('Antigravity Dashboard Doctor', text)
        written = json.loads(target.read_text())
        direct = doctor.run_checks(**kwargs)
        self.assertEqual([item['id'] for item in written['checks']],
                         [item['id'] for item in direct['checks']])
        self.assertEqual(written['schema'], direct['schema'])


