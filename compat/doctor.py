"""Read-only health diagnostics for Antigravity Dashboard (`manage.py doctor`).

Every probe here is observational: no lifecycle lock is taken or removed, no
process is signalled, no user file is written. The only permitted writes are the
D1/D5 same-directory write probes (create, atomic rename, delete) and the
explicit `--output` target.

The module deliberately accepts `platform/home/env/run/probe/exists` injection
the same way `compat/sidecar_runtime.py:275-293` does, so `tests/test_doctor.py`
can build a fixture HOME without patching global `os`.
"""
import errno
from datetime import datetime, timezone
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request

SCHEMA = 1
SUPPORTED_PLATFORMS = ('win32', 'darwin', 'linux')
MIN_PYTHON = (3, 10)
MIN_NODE_CLI = 20
MIN_NODE_SIDECAR = '22.13'
DEFAULT_SCOPES = ('core', 'desktop', 'cli', 'update')
ALL_SCOPES = ('core', 'desktop', 'cli', 'update', 'ide', 'release', 'dev')

# C3 uses the relaxed panel-side window (compat/runtime-ui.mjs:263 throttles at
# 10 s); D2/G3 keep the IDE-side 15 s freshness rule (ide/extension.cjs:28).
HTTP_FRESH_SECONDS = 30
STATE_FRESH_SECONDS = 15
TRANSACTION_OLD_SECONDS = 24 * 3600
RESIDUE_RECLAIM_SECONDS = 10
BODY_LIMIT = 65536

PLUGIN_NAME = 'antigravity-pulse'
CLI_NAME = 'antigrative-dashboard-cli'
IDE_EXTENSION_DIR = 'you-should-know-me.antigrative-dashboard-ide'
SIDECAR_REL_PATH = Path('sidecars') / 'panel' / 'sidecar.json'
MIXED_SOURCE_MARKERS = ('manage.py', '.git', 'install.ps1', 'install.sh')
RUNTIME_FILES = ('assets', 'compat', 'sidecars', 'plugin.json')
RESERVED_PLUGIN_ENTRIES = frozenset({
    '.antigravity-pulse-update-transaction',
    '.antigravity-pulse-update-backups',
    '.antigravity-pulse-update.lock',
})
SUPPORTED_LANGUAGES = ('en', 'zh-CN', 'zh-TW')
VALID_STATES = ('mounted', 'waiting-for-composer')
SOFT_STATES = ('waiting', 'reconnecting', 'disabled')

EMAIL_RE = re.compile(r'[\w.+-]+@[\w-]+\.[\w.]+')
VERSION_RE = re.compile(r'^\d+\.\d+\.\d+$')
NODE_VERSION_RE = re.compile(r'v?(\d+)\.(\d+)')
SENSITIVE_KEY_RE = re.compile(r'(token|secret|password|passwd|cookie|authoriz|apikey|api_key|credential|email)', re.I)
CONTROL_CHARS = ('\x00', '\r', '\n')


class UnsupportedPlatform(RuntimeError):
    """A1: nothing downstream has a defined path layout, so doctor exits 2."""


class DoctorArgumentError(ValueError):
    """Bad --scope/--check/--timeout input: doctor itself cannot run."""


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def _load_module(name, path):
    previous = sys.dont_write_bytecode
    sys.dont_write_bytecode = True
    try:
        spec = importlib.util.spec_from_file_location(name, path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module
    finally:
        sys.dont_write_bytecode = previous


_COMPAT_DIR = Path(__file__).resolve().parent
_REPO_ROOT = _COMPAT_DIR.parent
_LOADED = {}


def _sibling(name, relative):
    if name not in _LOADED:
        _LOADED[name] = _load_module(name, _REPO_ROOT / relative)
    return _LOADED[name]


def _is_link(path):
    try:
        return _sibling('doctor_update_lock', 'compat/update-lock.py').linked(Path(path))
    except Exception:
        return Path(path).is_symlink()


def _py(platform):
    return 'python' if platform == 'win32' else 'python3'


def _iso(seconds):
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(seconds))


def _text(value, limit=200):
    text = str(value)
    if any(ch in text for ch in CONTROL_CHARS):
        text = ' '.join(text.split())
    if len(text) > limit:
        text = text[:limit] + '...'
    return EMAIL_RE.sub('***@***', text)


def _pid_alive_windows(pid):
    """os.kill(pid, 0) on Windows is CTRL_C_EVENT: it broadcasts ctrl+c to a console
    process group rather than probing liveness, so liveness here goes through a
    read-only OpenProcess query instead."""
    import ctypes
    from ctypes import wintypes
    kernel32 = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    kernel32.GetExitCodeProcess.argtypes = (wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD))
    query_limited_information = 0x1000
    handle = kernel32.OpenProcess(query_limited_information, False, int(pid))
    if not handle:
        return ctypes.get_last_error() == 5  # ERROR_ACCESS_DENIED: exists but protected
    try:
        code = wintypes.DWORD(0)
        if not kernel32.GetExitCodeProcess(handle, ctypes.byref(code)):
            return True
        return code.value == 259  # STILL_ACTIVE
    finally:
        kernel32.CloseHandle(handle)


def _evidence(**pairs):
    """Flatten evidence to string/number/boolean/null and drop secret-shaped keys."""
    result = {}
    for key, value in pairs.items():
        if SENSITIVE_KEY_RE.search(key):
            continue
        if value is None or isinstance(value, bool):
            result[key] = value
        elif isinstance(value, int):
            result[key] = value
        elif isinstance(value, float):
            result[key] = round(value, 1)
        elif isinstance(value, (list, tuple, set, frozenset)):
            items = [_text(item, 120) for item in sorted(value, key=str)]
            result[key] = ', '.join(items[:8]) if items else None
        elif isinstance(value, dict):
            result[key] = _text('; '.join(f'{k}={_text(v, 60)}' for k, v in sorted(value.items())), 180)
        else:
            result[key] = _text(value)
    return {key: value for key, value in result.items() if value is not None or key == 'pid'}


COMMAND_IN_TEXT_RE = re.compile(r'`((?:python3?|node)\s+(?:manage\.py|sidecars/panel/main\.mjs)[^`]*)`')


def _remediation(*pairs):
    """Build remediation items; a backticked lifecycle command in the text becomes the copyable command."""
    items = []
    for entry in pairs:
        if isinstance(entry, str):
            text, command = entry, None
        else:
            text, command = entry[0], (entry[1] if len(entry) > 1 else None)
        if not command:
            match = COMMAND_IN_TEXT_RE.search(str(text))
            command = match.group(1) if match else None
        items.append({'text': text, 'command': command})
    return items


def _install_hint(ctx):
    """The advice column of B1/A4/C1 stays useful before an install: name the command."""
    return _remediation((f'Install the desktop plugin with `{_py(ctx.platform)} manage.py install`',))


def _install_cli_hint(ctx):
    return _remediation((f'Install the CLI adapter with `{_py(ctx.platform)} manage.py install-cli`',))


def _read_json_object(path):
    """Return (state, data); state is one of ok/absent/corrupt/unsupported."""
    path = Path(path)
    if not path.exists():
        return 'absent', {}
    if _is_link(path):
        return 'unsupported', {}
    if not path.is_file():
        return 'unsupported', {}
    try:
        raw = path.read_text(encoding='utf-8-sig')
    except FileNotFoundError:
        return 'absent', {}
    except (OSError, UnicodeError) as error:
        return 'corrupt', {'error': errno_name(error)}
    try:
        data = json.loads(raw)
    except ValueError:
        return 'corrupt', {'error': 'invalid-json'}
    if not isinstance(data, dict):
        return 'corrupt', {'error': 'not-an-object'}
    return 'ok', data


def _os_error_text(error):
    name = getattr(error, 'strerror', None) or getattr(error, 'reason', None) or str(error)
    return _text(name, 160)


def errno_name(error):
    code = getattr(error, 'errno', None)
    if isinstance(code, int):
        return errno.errorcode.get(code, f'errno-{code}')
    return _text(type(error).__name__, 40)


def _age_seconds(path, now):
    try:
        return max(0.0, now - Path(path).stat().st_mtime)
    except OSError:
        return None


def _checked_at_age(ctx, raw):
    """Seconds since an ISO-8601 instant. The panel writes UTC with a trailing Z.

    None means unparsable. A negative result means the writer clock runs ahead of this
    clock, which the callers report as skew instead of treating it as freshness.
    """
    text = str(raw or '').strip()
    if not text:
        return None
    if text[-1] in ('Z', 'z'):
        text = text[:-1] + '+00:00'
    try:
        moment = datetime.fromisoformat(text)
    except ValueError:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return ctx.now - moment.timestamp()


def _write_probe(directory):
    """Same-directory create/rename/delete probe. Returns (ok, evidence)."""
    directory = Path(directory)
    token = f'.doctor-probe-{os.getpid()}-{os.urandom(4).hex()}'
    temporary = directory / (token + '.tmp')
    final = directory / (token + '.ok')
    evidence = {'probeDirectory': _text(directory), 'probeFile': _text(final)}
    try:
        temporary.write_text('probe', encoding='utf-8')
        os.replace(temporary, final)
    except OSError as error:
        try:
            if temporary.exists():
                temporary.unlink()
        except OSError:
            pass
        evidence['errno'] = errno_name(error)
        evidence['error'] = _os_error_text(error)
        return False, evidence
    finally:
        for leftover in (final, temporary):
            try:
                if leftover.exists():
                    leftover.unlink()
            except OSError:
                pass
    return True, evidence


def _node_version(text):
    match = NODE_VERSION_RE.search(str(text or ''))
    if not match:
        return None
    return int(match.group(1)), int(match.group(2))


def _loopback_url(port, path):
    if not isinstance(port, int) or port < 1 or port > 65535:
        return None
    return f'http://127.0.0.1:{port}{path}'


def _port_from_env(env, name, default=None):
    raw = str(env.get(name) or '').strip()
    if not raw.isdigit():
        return default
    value = int(raw)
    return value if 1 <= value <= 65535 else default


# ---------------------------------------------------------------------------
# context
# ---------------------------------------------------------------------------

class Ctx:
    def __init__(self, *, platform=None, home=None, env=None, run=None, probe=None, exists=None,
                 http=None, which=None, source=None, python_version=None, uid=None, now=None,
                 timeout=60, no_logs=False):
        self.platform = platform or sys.platform
        self.env = dict(os.environ if env is None else env)
        self.home = Path(home).expanduser() if home is not None else Path.home()
        self.source = Path(source).expanduser() if source is not None else _REPO_ROOT
        self.now = time.time() if now is None else float(now)
        self._wall_start = time.time()
        self.deadline = self._wall_start + float(timeout)
        self.uid = os.getuid() if (uid is None and hasattr(os, 'getuid')) else uid
        self.python_version = tuple(python_version or sys.version_info[:3])
        self.no_logs = bool(no_logs)
        self._run = run
        self._probe = probe
        self._exists = exists
        self._http = http
        self._which = which
        self._memo = {}
        self._base = None

    # injection seams -------------------------------------------------------
    def exists(self, path):
        if self._exists is not None:
            return bool(self._exists(str(path)))
        try:
            return Path(path).exists()
        except OSError:
            return False

    def is_file(self, path):
        if self._exists is not None:
            return bool(self._exists(str(path)))
        try:
            return Path(path).is_file()
        except OSError:
            return False

    def which(self, name):
        if self._which is not None:
            return self._which(name)
        return shutil.which(name, path=self.env.get('PATH') or None)

    def run(self, argv, timeout):
        if self._run is not None:
            return self._run(list(argv), timeout)
        kwargs = {}
        if self.platform == 'win32':
            kwargs['creationflags'] = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
            kwargs['windowsHide'] = True
        result = subprocess.run(
            list(argv), capture_output=True, text=True,
            timeout=max(0.2, timeout), check=False, env=self.env, **kwargs,
        )
        return int(result.returncode or 0), result.stdout or ''

    def probe(self, command, extra_env=None):
        if self._probe is not None:
            return bool(self._probe(command, extra_env))
        runtime = _sibling('doctor_sidecar_runtime', 'compat/sidecar_runtime.py')
        return bool(runtime.default_probe_runtime(
            command, extra_env, platform=self.platform,
            timeout=min(5, max(0.2, self.remaining())),
        ))

    def http(self, url, timeout):
        if self._http is not None:
            return self._http(url, timeout)
        return _default_http(url, timeout)

    def memo(self, key, builder):
        if key not in self._memo:
            self._memo[key] = builder()
        return self._memo[key]

    def remaining(self):
        return max(0.0, self.deadline - time.time())
    def budget(self, seconds):
        return max(0.2, min(float(seconds), self.remaining()))

    # paths -----------------------------------------------------------------
    def paths(self):
        return self.memo('paths', lambda: {
            key: Path(value) for key, value in _platform_paths(self.platform, self.home, self.env).items()
        })

    @property
    def app_path(self):
        return self.paths()['app']

    @property
    def settings_file(self):
        return self.paths()['settings']

    @property
    def backups_dir(self):
        return self.paths()['backups']

    def config_dir(self):
        """`compat/platform_paths.py` returns profile/app/local but not config."""
        def build():
            env, home = self.env, self.home
            if self.platform == 'win32':
                raw = env.get('APPDATA') or str(home / 'AppData' / 'Roaming')
            elif self.platform == 'darwin':
                raw = str(home / 'Library' / 'Application Support')
            else:
                raw = env.get('XDG_CONFIG_HOME') or str(home / '.config')
            return Path(raw)
        return self.memo('configDir', build)

    def plugin_dir(self):
        return self.memo('pluginDir', lambda: self.home / '.gemini' / 'config' / 'plugins' / PLUGIN_NAME)

    def plugins_dir(self):
        return self.memo('pluginsDir', lambda: self.plugin_dir().parent)

    def host_config_file(self):
        return self.memo('hostConfig', lambda: self.home / '.gemini' / 'config' / 'config.json')

    def preferences_file(self):
        return self.memo('preferences', lambda: self.settings_file.parent / 'preferences.json')

    def data_dir(self):
        def build():
            override = str(self.env.get('ANTIGRAVITY_EXECUTABLE_DATA_DIR') or '').strip()
            if override and not any(ch in override for ch in CONTROL_CHARS):
                return Path(override).expanduser()
            return self.home / '.gemini' / 'antigravity' / 'sidecar_data' / PLUGIN_NAME / 'panel' / 'data'
        return self.memo('dataDir', build)

    def profile_dir(self):
        """manage.py:410-418 order: AG_PULSE_PROFILE > settings.profile > platform default."""
        def build():
            raw = str(self.env.get('AG_PULSE_PROFILE') or '').strip()
            if not raw:
                state = _read_json_object(self.settings_file)[1]
                saved = state.get('profile') if isinstance(state, dict) else None
                raw = str(saved).strip() if isinstance(saved, str) else ''
            if raw and not any(ch in raw for ch in CONTROL_CHARS):
                return Path(raw).expanduser()
            return self.paths()['profile']
        return self.memo('profileDir', build)

    def ide_profile_dir(self):
        return self.memo('ideProfile', lambda: self.config_dir() / 'Antigravity IDE')

    def cli_paths(self):
        def build():
            lifecycle = _sibling('doctor_cli_lifecycle', 'cli/lifecycle.py')
            base, settings, root, backup = lifecycle.paths(self.home)
            return {'base': Path(base), 'settings': Path(settings), 'root': Path(root), 'backup': Path(backup)}
        return self.memo('cliPaths', build)

    # shared facts ----------------------------------------------------------
    def host_settings(self):
        return self.memo('settings', lambda: _read_json_object(self.settings_file))

    def host_config(self):
        return self.memo('hostConfigJson', lambda: _read_json_object(self.host_config_file()))

    def plugin_meta(self):
        return self.memo('pluginMeta', lambda: _read_json_object(self.plugin_dir() / 'plugin.json'))

    def sidecar_config(self):
        def build():
            path = self.plugin_dir() / SIDECAR_REL_PATH
            if not self.is_file(path):
                return {'state': 'absent', 'path': path, 'data': {}}
            state, data = _read_json_object(path)
            return {'state': state if state != 'absent' else 'absent', 'path': path, 'data': data}
        return self.memo('sidecarConfig', build)

    def installed(self):
        def build():
            state, data = self.plugin_meta()
            return state == 'ok' and data.get('name') == PLUGIN_NAME
        return self.memo('installed', build)

    def source_version(self):
        def build():
            try:
                return _sibling('doctor_cli_lifecycle', 'cli/lifecycle.py').source_version(self.source)
            except Exception:
                return None
        return self.memo('sourceVersion', build)

    def node_binary(self):
        def build():
            found = self.which('node')
            if not found:
                return {'path': None, 'version': None, 'major': None, 'minor': None}
            version, error = None, None
            try:
                code, stdout = self.run([found, '--version'], self.budget(5))
                version = _node_version(stdout) if code == 0 else None
                if version is None:
                    error = f'exited {code}'
            except (OSError, subprocess.SubprocessError, ValueError) as exc:
                error = _os_error_text(exc)
            return {
                'path': str(found),
                'version': '.'.join(str(part) for part in version) if version else None,
                'major': version[0] if version else None,
                'minor': version[1] if version else None,
                'error': error,
            }
        return self.memo('nodeBinary', build)

    def owner_record(self):
        def build():
            path = self.data_dir() / 'active-sidecar.json'
            state, data = _read_json_object(path)
            pid = data.get('pid')
            started = data.get('startedAt')
            valid = (
                state == 'ok' and isinstance(pid, int) and pid > 0
                and isinstance(started, (int, float)) and started > 0
                and isinstance(data.get('token'), str) and bool(data.get('token'))
            )
            return {'path': path, 'state': state, 'valid': valid, 'pid': pid if isinstance(pid, int) else None,
                    'startedAt': float(started) if isinstance(started, (int, float)) else None}
        return self.memo('owner', build)

    def pid_alive(self, pid):
        if not isinstance(pid, int) or pid < 1:
            return False

        def build(value):
            if os.name == 'nt':
                return _pid_alive_windows(value)
            try:
                os.kill(value, 0)
                return True
            except OSError as error:
                # PermissionError means the process exists but is not ours.
                return error.errno == errno.EPERM
        return self.memo(('alive', pid), lambda: build(pid))

    def process_cmdline(self, pid):
        """Same judgement as manage.py:428-450, with injectable spawn."""
        def build():
            if not isinstance(pid, int) or pid < 1:
                return None
            try:
                if self.platform == 'win32':
                    script = f"(Get-CimInstance Win32_Process -Filter 'ProcessId={int(pid)}').CommandLine"
                    code, stdout = self.run(['powershell', '-NoProfile', '-Command', script], self.budget(3))
                else:
                    code, stdout = self.run(['/bin/ps', '-ww', '-p', str(int(pid)), '-o', 'command='], self.budget(3))
            except (OSError, subprocess.SubprocessError, ValueError):
                return None
            return stdout if code == 0 else None
        return self.memo(('cmdline', pid), build)

    def is_sidecar_process(self, pid):
        cmdline = self.process_cmdline(pid)
        if not cmdline:
            return False
        lower = cmdline.lower()
        if 'main.mjs' not in cmdline:
            return False
        if self.platform == 'win32':
            return True
        return 'sidecar_sdk' in cmdline or 'antigravity' in lower or 'node' in lower

    def probe_pids(self):
        """Pids whose sockets doctor must resolve (panel plus IDE lineage rows)."""
        def build():
            pids = set()
            owner = self.owner_record
            if isinstance(owner.get('pid'), int):
                pids.add(owner['pid'])
            for row in self.process_rows() or ():
                pid = row.get('pid')
                if not isinstance(pid, int) or pid < 1:
                    continue
                args = str(row.get('args') or '')
                if 'main.mjs' in args or 'sidecars/panel' in args or 'sidecars\\panel' in args:
                    pids.add(pid)
                    continue
                if _row_is_ide_root(row) or _row_is_ide_server(row) or _row_is_agy_server(row):
                    pids.add(pid)
            return pids
        return self.memo('probePids', build)

    def process_rows(self):
        """Bounded process table, mirroring ide/discovery.mjs:155-212 commands."""
        def build():
            try:
                if self.platform == 'win32':
                    script = ('Get-CimInstance Win32_Process | '
                              'Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress')
                    code, stdout = self.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', script],
                                            self.budget(8))
                    if code != 0 or not stdout.strip():
                        return None
                    parsed = json.loads(stdout.strip().lstrip('\ufeff'))
                    rows = parsed if isinstance(parsed, list) else [parsed]
                    return [{'pid': row.get('ProcessId'), 'ppid': row.get('ParentProcessId'),
                             'name': row.get('Name'), 'args': row.get('CommandLine')}
                            for row in rows if isinstance(row, dict)]
                code, stdout = self.run(['/bin/ps', '-ww', '-axo', 'pid=,ppid=,uid=,args='], self.budget(8))
                if code != 0:
                    return None
                rows = []
                for line in stdout.splitlines():
                    match = re.match(r'^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+)$', line)
                    if not match:
                        continue
                    pid, ppid, uid, args = (int(match.group(1)), int(match.group(2)),
                                            int(match.group(3)), match.group(4))
                    if isinstance(self.uid, int) and uid != self.uid:
                        continue
                    rows.append({'pid': pid, 'ppid': ppid, 'name': Path(args.split()[0]).name if args.split() else '',
                                 'args': args})
                return rows
            except (OSError, subprocess.SubprocessError, ValueError, TypeError):
                return None
        return self.memo('processRows', build)

    def port_tools(self):
        """H1 backing fact: which mechanism this platform can use, if any."""
        def build():
            tool = None
            missing = None
            if self.platform == 'darwin':
                tool = '/usr/sbin/lsof'
                if not self.exists(tool):
                    tool, missing = None, 'lsof'
            elif self.platform == 'win32':
                tool = 'netstat.exe'
                if not (self.which('netstat.exe') or self.which('netstat') or self.exists('netstat.exe')):
                    tool, missing = None, 'netstat'
            else:
                tool = '/proc'
                if not self.exists('/proc/self'):
                    tool, missing = None, '/proc'
            return {'tool': tool, 'missing': missing}
        return self.memo('portTools', build)

    def port_table(self):
        """(ok, by_port, by_pid, reason). by_port maps port -> sorted pids listening."""
        def build():
            tools = self.port_tools()
            if not tools['tool']:
                return (False, {}, {}, f"platform.port-tools unavailable ({tools['missing']})")
            by_port, by_pid = {}, {}

            def add(pid, port):
                if not isinstance(pid, int) or pid < 1 or not isinstance(port, int):
                    return
                by_port.setdefault(port, set()).add(pid)
                by_pid.setdefault(pid, set()).add(port)

            try:
                if self.platform == 'darwin':
                    code, stdout = self.run([tools['tool'], '-nP', '-iTCP', '-sTCP:LISTEN', '-Fpn'], self.budget(10))
                    if code not in (0, 1):
                        return (False, {}, {}, f'lsof exited {code}')
                    pid = None
                    for line in stdout.splitlines():
                        if re.match(r'^p\d+$', line):
                            pid = int(line[1:])
                        elif pid is not None and line.startswith('n'):
                            match = re.search(r':(\d+)$', line.strip())
                            if match:
                                add(pid, int(match.group(1)))
                elif self.platform == 'win32':
                    code, stdout = self.run([tools['tool'], '-ano', '-p', 'tcp'], self.budget(10))
                    if code != 0:
                        return (False, {}, {}, f'netstat exited {code}')
                    for line in stdout.splitlines():
                        match = re.match(r'^\s*TCP\s+(\S+)\s+(\S+)\s+(?:LISTENING|LISTEN|侦听|监听)\s+(\d+)\s*$',
                                         line, re.I)
                        if not match:
                            continue
                        local, remote = match.group(1), match.group(2)
                        port_match = re.search(r':(\d+)$', local)
                        # A non-wildcard remote endpoint is a fake-IP driver row, not a listener.
                        if not port_match or not re.match(r'^(\[?(::1?\)?|0\.0\.0\.0|\*)[:.]?)(\*|0)?$', remote or ''):
                            continue
                        add(int(match.group(3)), int(port_match.group(1)))
                else:
                    inodes = {}
                    for pid in sorted(self.probe_pids()):
                        wanted = set()
                        fd_dir = Path('/proc') / str(pid) / 'fd'
                        try:
                            for entry in os.scandir(fd_dir):
                                try:
                                    match = re.match(r'^socket:\[(\d+)\]$', os.readlink(entry.path))
                                except OSError:
                                    continue
                                if match:
                                    wanted.add(match.group(1))
                        except OSError:
                            pass
                        inodes[pid] = wanted
                    listen = {}
                    for name in ('tcp', 'tcp6'):
                        state, rows = 'absent', None
                        try:
                            rows = (Path('/proc') / 'net' / name).read_text(encoding='utf-8', errors='replace')
                        except OSError:
                            rows = None
                        if rows is None:
                            continue
                        for line in rows.splitlines():
                            fields = line.strip().split()
                            if len(fields) < 10 or fields[3] != '0A':
                                continue
                            hex_port = fields[1].rsplit(':', 1)[-1]
                            if not re.fullmatch(r'[0-9A-Fa-f]{4}', hex_port):
                                continue
                            listen.setdefault(fields[9], set()).add(int(hex_port, 16))
                    for pid, wanted in inodes.items():
                        for inode in wanted:
                            for port in listen.get(inode, ()):
                                add(pid, port)
            except (OSError, subprocess.SubprocessError, ValueError) as error:
                return (False, {}, {}, _os_error_text(error))
            return (True, {port: sorted(pids) for port, pids in by_port.items()},
                    {pid: sorted(ports) for pid, ports in by_pid.items()}, None)
        return self.memo('portTable', build)

    def candidate_ports(self):
        def build():
            ports = {}
            web = _port_from_env(self.env, 'ANTIGRAVITY_SIDECAR_WEB_PORT')
            if web:
                ports['hostManaged'] = web
            ports['standalone'] = _port_from_env(self.env, 'AG_PULSE_PORT', 17891)
            return ports
        return self.memo('candidatePorts', build)

    def record_listen_ports(self):
        """Loopback listeners owned by the recorded sidecar pid (host assigns its own port)."""
        def build():
            record = self.owner_record()
            if not record['valid'] or not self.pid_alive(record['pid']):
                return []
            ok, _by_port, by_pid, _reason = self.port_table()
            if not ok:
                return []
            return sorted(port for port in by_pid.get(record['pid'], ()) if isinstance(port, int))
        return self.memo('recordListenPorts', build)

    def http_probe(self, port, path):
        """GET a loopback JSON endpoint once. Returns (status, payload, error)."""
        def build():
            url = _loopback_url(port, path)
            if not url:
                return (None, None, 'invalid-port')
            status, body, error = self.http(url, self.budget(10))
            if error == 'timeout':
                return (None, None, 'timeout')
            if error:
                return (status, None, error)
            if not isinstance(body, str):
                return (status, None, 'no-body')
            try:
                return (status, json.loads(body[:BODY_LIMIT]), None)
            except ValueError:
                return (status, None, 'not-json')
        return self.memo(('http', port, path), lambda: build())

    def integration_state_file(self):
        return self.data_dir() / 'integration-state.json'

    def host_archive(self):
        def build():
            try:
                return _sibling('doctor_launch_config', 'compat/launch_config.py').inspect_host_archive(self.app_path)
            except Exception:
                return {'version': None, 'requiresDebugFlag': False}
        return self.memo('hostArchive', build)

    def launch_state(self):
        def build():
            try:
                paths = self.paths()
                return _sibling('doctor_launch_config',
                                'compat/launch_config.py').inspect_desktop_launch(
                    platform=self.platform, home=self.home, local=paths['local'], env=self.env)
            except Exception:
                return {'error': True}
        return self.memo('launchState', build)

    def cli_state(self):
        def build():
            try:
                lifecycle = _sibling('doctor_cli_lifecycle', 'cli/lifecycle.py')
                return {'data': lifecycle.inspect_status(self.home, self.source), 'error': None}
            except Exception as error:
                return {'data': {}, 'error': _os_error_text(error)}
        return self.memo('cliState', build)

    def headless(self):
        """compat/platform.mjs:28-47 semantics (remoteHub is a collector concept)."""
        def build():
            env = self.env
            if self.platform != 'linux' or self.exists(self.app_path):
                return False
            def flag(*names):
                return any(str(env.get(name) or '').strip() for name in names)
            has_display = flag('DISPLAY', 'WAYLAND_DISPLAY')
            if flag('SSH_CONNECTION', 'SSH_CLIENT', 'SSH_TTY'):
                return True
            if flag('WSL_DISTRO_NAME', 'WSL_INTEROP') and not has_display:
                return True
            return not has_display
        return self.memo('headless', build)

    def debug_port(self):
        """First line of <profile>/DevToolsActivePort, when present."""
        def build():
            path = self.ide_profile_dir() / 'DevToolsActivePort'
            if not self.is_file(path):
                return None
            try:
                raw = path.read_text(encoding='utf-8', errors='replace').strip().splitlines()
            except OSError:
                return None
            if not raw or not raw[0].strip().isdigit():
                return None
            port = int(raw[0].strip())
            return port if 1 <= port <= 65535 else None
        return self.memo('ideDebugPort', build)


def _default_http(url, timeout):
    """Loopback-only GET with proxies disabled; body is capped and never logged."""
    if not url.startswith('http://127.0.0.1:'):
        return (None, None, 'non-loopback-refused')
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(url, timeout=max(0.2, float(timeout))) as response:
            return (int(response.status), response.read(BODY_LIMIT).decode('utf-8', errors='replace'), None)
    except urllib.error.HTTPError as error:
        try:
            body = error.read(BODY_LIMIT).decode('utf-8', errors='replace')
        except Exception:
            body = None
        return (int(error.code), body, None)
    except subprocess.TimeoutExpired:
        return (None, None, 'timeout')
    except OSError as error:
        if isinstance(error, TimeoutError) or getattr(error, 'errno', None) == errno.ETIMEDOUT:
            return (None, None, 'timeout')
        return (None, None, errno_name(error) or 'unreachable')


def _platform_paths(platform, home, env):
    return _sibling('doctor_platform_paths', 'compat/platform_paths.py').platform_paths(
        platform=platform, home=str(home), env=env)


# ---------------------------------------------------------------------------
# checks
# ---------------------------------------------------------------------------

def _check_os(ctx):
    return 'pass', f'{ctx.platform} is a supported platform', {'platform': ctx.platform}, []


def _check_python(ctx):
    version = ctx.python_version
    text = '.'.join(str(part) for part in version[:3])
    name = 'python' if ctx.platform == 'win32' else 'python3'
    found = ctx.which(name)
    evidence = _evidence(version=text, minimum='3.10', interpreter=name, onPath=found)
    if version < MIN_PYTHON:
        return 'fail', f'Python {text} is below the 3.10 floor used by the updater probe', evidence, \
            _remediation(('Install or activate Python 3.10+ and re-run doctor',))
    if not found:
        return 'warn', f'Python {text} is fine but `{name}` is not on PATH; in-app updates cannot spawn a probe', \
            evidence, _remediation(('Put python3 (or python on Windows) on PATH',))
    return 'pass', f'Python {text} with a spawnable `{name}` on PATH', evidence, []


def _sidecar_command(ctx):
    config = ctx.sidecar_config()['data']
    raw = config.get('command')
    return raw.strip() if isinstance(raw, str) and raw.strip() else None


def _check_node_cli(ctx):
    info = ctx.node_binary()
    configured = _sidecar_command(ctx)
    evidence = _evidence(path=info['path'], version=info['version'], minimum=MIN_NODE_CLI,
                         configuredSidecarCommand=configured, probeError=info.get('error'))
    if info['major'] is None and not info['path']:
        usable = bool(configured) and ctx.exists(configured) and ctx.probe(configured, None)
        if usable:
            return 'warn', 'no node on PATH; the installed sidecar uses an absolute runtime instead', evidence, \
                _remediation((f'Install Node 20+ or run `{_py(ctx.platform)} manage.py install-cli --node /abs/path/node`',))
        return 'fail', 'node is missing from PATH and no usable absolute runtime is configured', evidence, \
            _remediation((f'Install Node.js 20+ or run `{_py(ctx.platform)} manage.py install-cli --node /abs/path/node`',))
    if info['major'] is None:
        return 'fail', f'{info["path"]} did not report a Node version', evidence, \
            _remediation(('Point PATH at a real Node.js 20+ binary',))
    if info['major'] < MIN_NODE_CLI:
        return 'fail', f'Node {info["version"]} is below the 20+ CLI requirement', evidence, \
            _remediation(('Install Node.js 20+',))
    return 'pass', f'Node {info["version"]} satisfies the CLI and tools requirement', evidence, []


def _check_node_sidecar(ctx):
    if not ctx.exists(ctx.plugin_dir()):
        return 'skip', 'desktop plugin is not installed', _evidence(reason='desktop-not-installed'), \
            _install_hint(ctx)
    entry = ctx.sidecar_config()
    evidence = _evidence(configPath=entry['path'], state=entry['state'])
    if entry['state'] != 'ok':
        return 'fail', 'installed sidecars/panel/sidecar.json is missing or unreadable', evidence, \
            _remediation((f'Reinstall the desktop plugin with `{_py(ctx.platform)} manage.py install`',))
    command = _sidecar_command(ctx)
    config_env = entry['data'].get('env')
    extra_env = {'ELECTRON_RUN_AS_NODE': '1'} if isinstance(config_env, dict) \
        and str(config_env.get('ELECTRON_RUN_AS_NODE', '')) == '1' else None
    evidence = _evidence(**{**evidence, 'command': command, 'required': MIN_NODE_SIDECAR})
    if not command:
        return 'fail', 'sidecar.json has no runtime command', evidence, \
            _remediation((f'Reinstall with `{_py(ctx.platform)} manage.py install`',))
    if ctx.probe(command, extra_env):
        return 'pass', f'installed sidecar runtime passes the {MIN_NODE_SIDECAR}+node:sqlite probe (command={command})', \
            evidence, []
    return 'fail', f'sidecar runtime "{command}" failed the {MIN_NODE_SIDECAR}+node:sqlite probe', evidence, \
        _remediation((f'Install Node.js {MIN_NODE_SIDECAR}+ to an ASCII path (e.g. C:\\Program Files\\nodejs\\) '
                      f'and re-run `{_py(ctx.platform)} manage.py install`',))


def _check_plugin_installed(ctx):
    plugin = ctx.plugin_dir()
    evidence = _evidence(pluginDirectory=plugin)
    if not ctx.exists(plugin):
        return 'skip', 'desktop plugin directory is absent', \
            _evidence(reason='desktop-not-installed', **{k: v for k, v in evidence.items()}), _install_hint(ctx)
    state, data = ctx.plugin_meta()
    version = data.get('version') if isinstance(data, dict) else None
    evidence = _evidence(**{**evidence, 'pluginJson': state, 'name': data.get('name'),
                            'version': version if isinstance(version, str) and VERSION_RE.match(version) else None})
    if state == 'corrupt':
        return 'fail', 'plugin.json exists but is not valid JSON', evidence, \
            _remediation((f'Reinstall with `{_py(ctx.platform)} manage.py install`',))
    if data.get('name') != PLUGIN_NAME:
        return 'fail', f'plugin.json declares name "{data.get("name")}", expected "{PLUGIN_NAME}"', evidence, \
            _remediation((f'Reinstall with `{_py(ctx.platform)} manage.py install`',))
    if not isinstance(version, str) or not VERSION_RE.match(version):
        return 'fail', 'plugin.json has no release version, so the in-app updater refuses it', evidence, \
            _remediation((f'Reinstall with `{_py(ctx.platform)} manage.py install`',))
    return 'pass', f'plugin {version} is installed', evidence, []


def _check_plugin_enabled(ctx):
    if not ctx.installed():
        return 'skip', 'desktop plugin is not installed', _evidence(reason='desktop-not-installed'), \
            _install_hint(ctx)
    state, config = ctx.host_config()
    evidence = _evidence(hostConfig=state, configFile=ctx.host_config_file())
    if state in ('corrupt', 'unsupported'):
        return 'fail', 'host config.json cannot be parsed, so the host may not load the plugin at all', evidence, \
            _remediation(('Back up and remove config.json so Antigravity rebuilds it, then reopen the host',))
    entry = ((config.get('plugins') or {}).get(PLUGIN_NAME) or {}) if isinstance(config, dict) else {}
    enabled = entry.get('enabled', True)
    evidence = _evidence(**{**evidence, 'enabled': bool(enabled) if isinstance(enabled, bool) else _text(enabled)})
    if not isinstance(enabled, bool):
        return 'fail', 'config.json has a non-boolean enabled flag for the plugin', evidence, \
            _remediation(('Back up and remove config.json so Antigravity rebuilds it',))
    if enabled:
        return 'pass', 'plugin is enabled in the host configuration', evidence, []
    return 'warn', 'plugin is installed but explicitly disabled', evidence, \
        _remediation((f'Enable it with `{_py(ctx.platform)} manage.py enable`',))


def _shadow_plugin_dirs(ctx):
    """Mirror manage.py:210-259: a shadow declares our plugin id from a different directory.

    Unrelated links and third-party folders that merely live next to the plugin are not
    conflicts, so they must not raise a red here.
    """
    plugins_dir = ctx.plugins_dir()
    plugin = ctx.plugin_dir()
    if not ctx.exists(plugins_dir):
        return []
    try:
        canonical = plugin.lstat() if ctx.exists(plugin) else None
    except OSError:
        canonical = None
    found = []
    try:
        entries = sorted(Path(plugins_dir).iterdir())
    except OSError:
        return []
    for entry in entries:
        name = entry.name
        if name in RESERVED_PLUGIN_ENTRIES:
            continue
        if name == plugin.name or (ctx.platform == 'win32' and name.lower() == plugin.name.lower()):
            continue
        if not ctx.exists(entry):
            continue
        try:
            if not entry.is_dir():
                continue
        except OSError:
            continue
        try:
            manifest = (entry / 'plugin.json').lstat()
        except OSError:
            continue
        if not (manifest.st_mode & 0o170000 == 0o100000) or manifest.st_size > 65536:
            continue
        state, payload = _read_json_object(entry / 'plugin.json')
        if state == 'ok' and payload.get('name') == PLUGIN_NAME:
            found.append(name)
            continue
        if canonical is None:
            continue
        try:
            if os.path.samestat(entry.stat(follow_symlinks=False), canonical):
                found.append(name)
        except OSError:
            pass
    return sorted(found)


def _mixed_source_markers(ctx, directory):
    """Marker names proving repository sources sit inside an installed directory."""
    directory = Path(directory)
    found = [marker for marker in MIXED_SOURCE_MARKERS if ctx.exists(directory / marker)]
    if found:
        return sorted(found)
    runtime_set = set(RUNTIME_FILES)
    try:
        children = sorted(directory.iterdir())
    except OSError:
        return ['unreadable']
    for child in children:
        if child.name in runtime_set:
            continue
        try:
            if not child.is_dir():
                continue
        except OSError:
            return ['unreadable']
        for marker in MIXED_SOURCE_MARKERS:
            if ctx.exists(child / marker) and marker not in found:
                found.append(marker)
    return sorted(found)


def _check_plugin_integrity(ctx):
    plugin = ctx.plugin_dir()
    if not ctx.exists(plugin):
        return 'skip', 'desktop plugin directory is absent', _evidence(reason='desktop-not-installed'), \
            _install_hint(ctx)
    markers = _mixed_source_markers(ctx, plugin)
    shadows = _shadow_plugin_dirs(ctx)
    evidence = _evidence(pluginDirectory=plugin, mixedSourceMarkers=markers, shadowDirectories=shadows)
    if not markers and not shadows:
        return 'pass', 'plugin directory holds only runtime files', evidence, []
    hints = []
    if markers:
        hints.append(f'{plugin} contains source/archive files ({", ".join(markers)}); quit Antigravity and move '
                     f'that folder intact outside {ctx.plugins_dir()}.')
    if shadows:
        hints.append(f'Move or remove duplicate plugin folder(s) under {ctx.plugins_dir()}: {", ".join(shadows)}.')
    hints.append(f'Then run `{_py(ctx.platform)} manage.py install` from your external source folder.')
    return 'fail', 'plugin directory mixes repository sources with the installed runtime' \
        if markers else 'a shadow plugin copy can override the installed one', \
        evidence, _remediation((' '.join(hints),))


def _check_host_archive(ctx):
    app = ctx.app_path
    found = ctx.is_file(app)
    evidence = _evidence(appAsar=app, appAsarFound=found, backupsDirectory=ctx.backups_dir)
    if not found:
        return 'warn', 'desktop app.asar was not located; a panel-only install still works', evidence, \
            _remediation(('Pass --app-path /path/to/resources/app.asar when installing a custom host location',))
    host = ctx.host_archive()
    backups = 0
    if ctx.exists(ctx.backups_dir):
        try:
            backups = sum(1 for item in Path(ctx.backups_dir).iterdir()
                          if ctx.exists(Path(item) / 'patch.json'))
        except OSError:
            backups = 0
    evidence = _evidence(**{**evidence, 'hostVersion': host.get('version'),
                            'hostRequiresDebugFlag': bool(host.get('requiresDebugFlag')),
                            'verifiedBackups': backups})
    if host.get('version') is None:
        return 'warn', 'app.asar header could not be parsed, so the host version is unknown', evidence, \
            _remediation(('Reopen Antigravity once, then re-run doctor; a locked installer can hide the header',))
    return 'pass', f'host archive {host["version"]} is readable and needs no archive patch', evidence, []


def _check_sidecar_owner(ctx):
    record = ctx.owner_record()
    evidence = _evidence(marker=record['path'], state=record['state'], pid=record['pid'],
                         startedAt=int(record['startedAt']) if record['startedAt'] else None)
    if record['state'] == 'absent':
        if not ctx.installed():
            return 'skip', 'no ownership record and no desktop install', _evidence(reason='desktop-not-installed'), \
            _install_hint(ctx)
        return 'warn', 'no active-sidecar.json yet: the panel has not claimed ownership in this data directory', \
            _evidence(reason='no-ownership-record', **evidence), \
            _remediation(('Fully quit and reopen Antigravity',),
                         (f'Or start a standalone panel for preview: node sidecars/panel/main.mjs',))
    if record['state'] in ('corrupt', 'unsupported'):
        return 'fail', 'active-sidecar.json exists but is unreadable or has an invalid shape', \
            _evidence(reason='malformed-record', **evidence), \
            _remediation(('Fully quit and reopen Antigravity so the panel rewrites the record',))
    alive = ctx.pid_alive(record['pid'])
    matches = ctx.is_sidecar_process(record['pid']) if alive else False
    evidence = _evidence(**{**evidence, 'processAlive': alive, 'processMatches': matches})
    if not alive:
        return 'fail', f'recorded sidecar pid {record["pid"]} is no longer running', evidence, \
            _remediation(('Fully quit and reopen Antigravity to re-claim ownership',))
    if not matches:
        return 'fail', f'pid {record["pid"]} is alive but its command line is not the panel process', evidence, \
            _remediation(('Fully quit and reopen Antigravity; do not kill the pid yourself',))
    return 'pass', f'ownership record points at pid {record["pid"]} running the panel', evidence, []


def _check_sidecar_port(ctx):
    tools = ctx.port_tools()
    if not tools['tool']:
        return 'skip', 'port ownership cannot be resolved without platform tooling', \
            _evidence(reason=f"platform.port-tools-unavailable ({tools['missing']}, see platform.port-tools)"), []
    ok, by_port, by_pid, reason = ctx.port_table()
    if not ok:
        return 'skip', 'port ownership probe did not complete', \
            _evidence(reason=f'platform.port-tools-failed: {reason}'), []
    record = ctx.owner_record()
    ports = ctx.candidate_ports()
    wanted = sorted({port for port in ports.values() if isinstance(port, int)})
    listening = {port: by_port[port] for port in wanted if by_port.get(port)}
    evidence = _evidence(tool=tools['tool'], checkedPorts=wanted, recordPid=record['pid'])
    multi = [port for port, pids in listening.items() if len(pids) > 1]
    if multi:
        port = multi[0]
        return 'warn', f'{len(listening[port])} processes listen on port {port}; refusing to guess the owner', \
            _evidence(**{**evidence, 'port': port, 'pids': listening[port]}), \
            _remediation(('Close the extra panel instances yourself; doctor never terminates processes',))
    if not record['valid'] or not ctx.pid_alive(record['pid']):
        return 'skip', 'no live ownership record to compare listeners against', \
            _evidence(reason='no-live-sidecar-record', **evidence), []
    pid = record['pid']
    held = sorted(by_pid.get(pid, ()))
    overlap = [port for port, pids in listening.items() if pid in pids]
    foreign = sorted(port for port, pids in listening.items() if pids and pid not in pids)
    evidence = _evidence(**{**evidence, 'pidPorts': held, 'listeningChecked': sorted(listening)})
    if overlap:
        return 'pass', f'pid {pid} holds its own HTTP listener on port {overlap[0]}', evidence, []
    if held:
        return 'pass', f'pid {pid} owns loopback listener(s) {held}; the host assigned its own panel port', \
            _evidence(**{**evidence, 'foreignListeners': foreign}), []
    evidence = _evidence(**{**evidence, 'foreignListeners': foreign})
    if foreign:
        holders = [owner for port in foreign for owner in listening[port]]
        return 'fail', 'the panel HTTP port is held by a different process and the record pid listens nowhere', \
            _evidence(**{**evidence, 'holderPids': sorted(set(holders)), 'ports': foreign}), \
            _remediation(('Fully quit and reopen Antigravity with no task running',
                          f'{_py(ctx.platform)} manage.py enable'))
    return 'warn', f'pid {pid} holds no loopback listener and none of the expected ports {wanted}; ' \
        f'the panel may not be listening', _evidence(**{**evidence, 'expectedPorts': wanted}), \
        _remediation(('Fully quit and reopen Antigravity',))


def _integration_payload(ctx):
    """Probe the configured ports, then the ports the record pid actually listens on."""
    ports = ctx.candidate_ports()
    attempts = []
    seen = set()

    def push(kind, port):
        if isinstance(port, int) and port not in seen:
            seen.add(port)
            attempts.append((kind, port))

    push('hostManaged', ports.get('hostManaged'))
    push('standalone', ports.get('standalone'))
    for port in ctx.record_listen_ports():
        push('recordPidListener', port)
    conclusive = (None, 'not-json', 'timeout', 'no-body')
    last = None
    for kind, port in attempts:
        status, payload, error = ctx.http_probe(port, '/api/integration')
        last = (kind, port, status, payload, error)
        if status is not None or error in conclusive:
            return last
    return last or ('standalone', ports.get('standalone'), None, None, 'no-configured-port')


def _check_sidecar_http(ctx):
    if ctx.headless():
        return 'skip', 'a headless session has no local renderer for the panel to attach to', \
            _evidence(reason='headless-host'), []
    ports = ctx.candidate_ports()
    evidence = _evidence(hostManagedPort=ports.get('hostManaged'), freshnessSeconds=HTTP_FRESH_SECONDS)
    kind, port, status, payload, error = _integration_payload(ctx)
    evidence = _evidence(**{**evidence, 'mode': kind, 'port': port,
                            'url': _loopback_url(port, '/api/integration'),
                            'httpStatus': status, 'probeError': error})
    if error == 'timeout':
        return 'warn', 'the panel HTTP probe exceeded its budget', _evidence(reason='timeout', **evidence), []
    record = ctx.owner_record()
    running = record['valid'] and ctx.pid_alive(record['pid'])
    if error and status is None:
        if not running and not ctx.installed():
            return 'warn', 'no panel HTTP listener and nothing is installed', evidence, \
                _remediation((f'Install the desktop plugin with `{_py(ctx.platform)} manage.py install`',),
                             ('Or preview standalone: node sidecars/panel/main.mjs',))
        if not running:
            return 'warn', 'no panel HTTP listener and the host is not running', evidence, \
                _remediation(('Fully quit and reopen Antigravity',),
                             ('Or preview standalone: node sidecars/panel/main.mjs',))
        return 'fail', f'panel port {port} is not answering although pid {record["pid"]} is alive', evidence, \
            _remediation(('Fully quit and reopen Antigravity',))
    if status != 200:
        return 'fail', f'/api/integration answered HTTP {status}', evidence, \
            _remediation(('Fully quit and reopen Antigravity',))
    if not isinstance(payload, dict):
        return 'fail', '/api/integration answered but the body is not JSON', evidence, \
            _remediation(('Fully quit and reopen Antigravity',))
    checked_at = payload.get('checkedAt')
    age = _checked_at_age(ctx, checked_at) if isinstance(checked_at, str) else None
    state = payload.get('state')
    reason = payload.get('reason')
    evidence = _evidence(**{**evidence, 'state': state, 'healthReason': reason,
                            'checkedAtAgeSeconds': age if age is not None else 'unknown'})
    if age is None:
        return 'fail', '/api/integration has no parsable checkedAt timestamp', evidence, \
            _remediation(('Fully quit and reopen Antigravity',))
    if age < -HTTP_FRESH_SECONDS:
        return 'warn', f'the panel health record is dated {int(-age)} s in the future, so freshness is unverifiable', \
            evidence, _remediation(('Sync the system clock; doctor compares checkedAt as a UTC instant',))
    if age > HTTP_FRESH_SECONDS:
        return 'fail', f'panel health is {int(age)} s old (budget {HTTP_FRESH_SECONDS} s)', evidence, \
            _remediation(('Fully quit and reopen Antigravity',),
                         ('Or preview standalone: node sidecars/panel/main.mjs',))
    return 'pass', f'panel HTTP endpoint is live and fresh ({int(age)} s, state={state})', evidence, []


def _check_lock_residue(ctx):
    data = ctx.data_dir()
    lock = data / 'active-sidecar.json.lock'
    residues = []
    evidence = {'dataDirectory': _text(data)}
    if ctx.exists(lock):
        age = _age_seconds(lock, ctx.now)
        holder = None
        state, payload = _read_json_object(lock)
        if state == 'ok' and isinstance(payload.get('pid'), int):
            holder = payload['pid']
        alive = ctx.pid_alive(holder) if holder else False
        reclaimable = not alive or (age is not None and age > RESIDUE_RECLAIM_SECONDS)
        residues.append(f'{lock.name} age={int(age) if age is not None else "unknown"}s')
        evidence = _evidence(**{**evidence, 'lockFile': lock, 'lockAgeSeconds': age,
                                'lockHolderPid': holder, 'lockHolderAlive': alive,
                                'reclaimedOnNextClaim': reclaimable})
    try:
        temps = [item for item in Path(data).glob('active-sidecar.json.*.tmp') if ctx.exists(item)]
    except OSError:
        temps = []
    if temps:
        evidence = _evidence(**{**evidence, 'tempMarkers': [Path(item).name for item in temps[:8]]})
        residues.append(f'{len(temps)} unpublished temp marker(s)')
    if not residues:
        return 'pass', 'no ownership lock or temp marker left behind', _evidence(**evidence), []
    return 'warn', 'residual ownership markers exist and the next claim reclaims them (doctor never deletes them)', \
        _evidence(**{**evidence, 'residues': residues}), \
        _remediation(('No action needed; restart Antigravity only if this keeps appearing',))


def _check_remote_bridge(ctx):
    state, settings = ctx.host_settings()
    port = settings.get('remoteBridgePort') if isinstance(settings, dict) else None
    endpoints = settings.get('remoteEndpoints') if isinstance(settings, dict) else None
    if isinstance(port, str) and port.isdigit():
        port = int(port)
    if not isinstance(port, int) or port < 1 or port > 65535:
        return 'skip', 'no Remote SSH metrics bridge is configured', \
            _evidence(reason='not-configured', settingsState=state,
                      bridgePort=None if port is None else _text(port, 20),
                      endpointCount=len(endpoints) if isinstance(endpoints, dict) else 0), []
    evidence = _evidence(settingsFile=ctx.settings_file, bridgePort=port,
                         endpointCount=len(endpoints) if isinstance(endpoints, dict) else 0,
                         endpointKeys=endpoints if isinstance(endpoints, dict) else None)
    status, payload, error = ctx.http_probe(port, '/api/health')
    evidence = _evidence(**{**evidence, 'url': _loopback_url(port, '/api/health'), 'httpStatus': status,
                            'probeError': error})
    if error == 'timeout':
        return 'warn', 'the bridge probe exceeded its budget', _evidence(reason='timeout', **evidence), []
    if status == 200 and isinstance(payload, dict) and payload.get('ok'):
        return 'pass', f'remote bridge answers /api/health on 127.0.0.1:{port}', evidence, []
    if status is None:
        return 'fail', f'bridge port {port} is configured but nothing answers it', evidence, \
            _remediation((f'Re-enable it with `{_py(ctx.platform)} manage.py set-remote-bridge --port {port}`',),
                         (f'Or disable it with `{_py(ctx.platform)} manage.py set-remote-bridge --off`',))
    return 'fail', f'port {port} answered HTTP {status} but not the bridge health payload', evidence, \
        _remediation((f'Re-point it with `{_py(ctx.platform)} manage.py set-remote-bridge --port {port}`',))


def _check_data_dir(ctx):
    data = ctx.data_dir()
    if not ctx.exists(data):
        parent = Path(data).parent
        ok, probe = _write_probe(parent) if ctx.exists(parent) else (False, {'probeDirectory': parent})
        evidence = _evidence(dataDirectory=data, dataDirectoryExists=False,
                             parentWritable=ok, **{key: value for key, value in probe.items()
                                                   if key.startswith(('errno', 'error'))})
        if ok:
            return 'pass', 'sidecar data directory does not exist yet and its parent accepts writes', evidence, []
        return 'fail', 'sidecar data directory is missing and its parent is not writable', evidence, \
            _remediation((f'Fix ownership on {_text(parent)}; the panel creates {_text(data)} on first claim',))
    if not Path(data).is_dir():
        return 'fail', 'sidecar data path exists but is not a directory', \
            _evidence(dataDirectory=data, isDirectory=False), \
            _remediation(('Move the blocking file away; the panel recreates the data directory',))
    ok, probe = _write_probe(data)
    evidence = _evidence(dataDirectory=data, dataDirectoryExists=True, writable=ok,
                         **{key: value for key, value in probe.items() if key != 'probeDirectory'})
    if not ok:
        return 'fail', f'sidecar data directory rejects writes ({probe.get("errno")})', evidence, \
            _remediation((f'Repair ownership or free space on {_text(data)}',
                          'Verify ANTIGRAVITY_EXECUTABLE_DATA_DIR only points here when HOME is not remapped'))
    return 'pass', f'panel data directory accepts atomic writes ({_text(data)})', evidence, []


def _parse_checked_at(ctx, raw):
    return _checked_at_age(ctx, raw)


def _check_integration_state_file(ctx):
    path = ctx.integration_state_file()
    state, payload = _read_json_object(path)
    evidence = _evidence(healthFile=path, parseState=state)
    if state == 'absent':
        record = ctx.owner_record()
        if record['valid'] and ctx.pid_alive(record['pid']):
            return 'warn', 'a sidecar is running but has not written integration-state.json yet', \
                _evidence(**{**evidence, 'pid': record['pid']}), \
                _remediation(('Give the host a few seconds, then fully quit and reopen Antigravity',))
        return 'skip', 'no health file and no running host', _evidence(reason='host-not-running'), []
    if state in ('corrupt', 'unsupported'):
        return 'fail', 'integration-state.json exists but cannot be parsed', evidence, \
            _remediation((f'Fully quit Antigravity and re-run `{_py(ctx.platform)} manage.py install`',))
    age = _parse_checked_at(ctx, payload.get('checkedAt'))
    name = payload.get('state')
    reason = payload.get('reason')
    evidence = _evidence(**{**evidence, 'state': name, 'healthReason': reason,
                            'checkedAtAgeSeconds': age if age is not None else 'unknown',
                            'freshnessBudgetSeconds': STATE_FRESH_SECONDS})
    if age is not None and age < -STATE_FRESH_SECONDS:
        return 'warn', f'renderer bridge health is dated {int(-age)} s in the future, so freshness is unverifiable', \
            evidence, _remediation(('Sync the system clock; doctor compares checkedAt as a UTC instant',))
    if name in VALID_STATES and age is not None and age < STATE_FRESH_SECONDS:
        return 'pass', f'renderer bridge health is fresh and {name}', evidence, []
    remediation = []
    if reason == 'debug-port-disabled':
        remediation = _remediation((f'Repair the debug port with `{_py(ctx.platform)} manage.py install-launcher`',),
                                   (f'Or relaunch now: `{_py(ctx.platform)} manage.py launch --relaunch`',))
    elif name in ('reconnecting', 'waiting'):
        remediation = _remediation(('Wait for the renderer to reconnect, or fully quit and reopen Antigravity',))
    else:
        remediation = _remediation(('Fully quit and reopen Antigravity',))
    if name in SOFT_STATES:
        return 'warn', f'renderer bridge reports {name}', evidence, remediation
    if age is None:
        return 'fail', 'integration-state.json has no parsable checkedAt', evidence, remediation
    if age >= STATE_FRESH_SECONDS:
        return 'warn', f'renderer bridge health is stale ({int(age)} s old, state={name})', evidence, remediation
    return 'warn', f'renderer bridge state "{name}" is not a mounted state', evidence, remediation


def _check_settings_file(ctx):
    state, payload = ctx.host_settings()
    path = ctx.settings_file
    evidence = _evidence(settingsFile=path, parseState=state)
    if state == 'absent':
        return 'pass', 'no settings.json yet, so platform defaults apply', _evidence(reason='not-written'), []
    if state in ('corrupt', 'unsupported'):
        return 'fail', 'settings.json cannot be parsed, so install state and paths read as empty', evidence, \
            _remediation(('Back it up and remove it, then re-run '
                          f'`{_py(ctx.platform)} manage.py install`',))
    issues = []
    profile = payload.get('profile')
    if isinstance(profile, str) and profile.strip() and not ctx.exists(Path(profile).expanduser()):
        issues.append(f'profile={profile}')
    resources = payload.get('appResources')
    if isinstance(resources, str) and resources.strip() and not ctx.exists(Path(resources).expanduser()):
        issues.append(f'appResources={resources}')
    bridge = payload.get('remoteBridgePort')
    if bridge is not None and not (isinstance(bridge, int) and 1 <= bridge <= 65535):
        issues.append(f'remoteBridgePort={bridge}')
    evidence = _evidence(**{**evidence, 'mode': payload.get('mode'),
                            'managedLaunchKeys': sorted(payload.get('managedLaunch') or {})
                            if isinstance(payload.get('managedLaunch'), dict) else None,
                            'danglingFields': issues})
    if issues:
        return 'warn', 'settings.json points at paths that do not exist', evidence, \
            _remediation(('Point AG_PULSE_PROFILE back at the real host profile, or clear the stale field',))
    return 'pass', 'settings.json is valid and its referenced paths exist', evidence, []


def _preference_keys(ctx):
    """Accepted preference keys, read from the store's own validator (compat/preferences.mjs).

    Returns None when the shipped store cannot be parsed, so D4 never invents foreign keys.
    """
    def build():
        try:
            text = (ctx.source / 'compat' / 'preferences.mjs').read_text(encoding='utf-8')
        except (OSError, UnicodeError):
            return None
        keys = {'schema', 'revision'}
        for match in re.finditer(r"\[([^\[\]]*?'language'[^\[\]]*?)\]\s*\.includes\(key\)", text):
            keys.update(item.strip().strip('\'"') for item in match.group(1).split(',') if item.strip())
        return keys if len(keys) > 3 else None
    return ctx.memo('preferenceKeys', build)


def _check_preferences_file(ctx):
    path = ctx.preferences_file()
    state, payload = _read_json_object(path)
    evidence = _evidence(preferencesFile=path, parseState=state)
    if state == 'absent':
        return 'pass', 'no preferences.json yet, so the shared language choice falls back to en', \
            _evidence(reason='not-written'), []
    if state in ('corrupt', 'unsupported'):
        return 'fail', 'preferences.json is corrupt; language, theme and bar layout would be lost silently', \
            evidence, _remediation(('Back it up and remove it; the plugin rebuilds it atomically',
                                   f'Then re-run `{_py(ctx.platform)} manage.py install`'))
    language = payload.get('language')
    known = _preference_keys(ctx)
    unknown = sorted(key for key in payload if key not in known) if known else []
    evidence = _evidence(**{**evidence, 'language': language,
                            'languageKnown': language in SUPPORTED_LANGUAGES if language is not None else None,
                            'unknownKeys': unknown,
                            'keySetKnown': bool(known)})
    if language is not None and language not in SUPPORTED_LANGUAGES:
        return 'warn', f'preferences.json language "{_text(language, 20)}" is outside en/zh-CN/zh-TW', evidence, \
            _remediation(('Reset the language from the panel, or back up and remove preferences.json',))
    if unknown:
        return 'warn', 'preferences.json carries keys from another version', evidence, \
            _remediation(('Upgrade the plugin so the newer schema is understood',))
    return 'pass', 'preferences.json parses and its language choice is valid', evidence, []


def _check_dev_data(ctx):
    target = Path(ctx.source) / '.data'
    if not ctx.exists(Path(ctx.source) / '.git'):
        return 'skip', 'this checkout is not a git work tree (installed release bundle)', \
            _evidence(reason='not-a-git-worktree'), []
    if not ctx.exists(target):
        return 'warn', 'repository .data/ is absent; the first tools run creates it', \
            _evidence(devDataDirectory=target, exists=False), \
            _remediation(('No action; keep hand-made fixtures out of .data because it is never packaged',))
    ok, probe = _write_probe(target)
    evidence = _evidence(devDataDirectory=target, exists=True, writable=ok,
                         **{key: value for key, value in probe.items() if key in ('errno', 'error')})
    if not ok:
        return 'fail', f'repository .data/ is not writable ({probe.get("errno")})', evidence, \
            _remediation(('Fix the directory ownership; .data stays git-ignored and is excluded from packages',))
    return 'pass', 'repository .data/ accepts atomic writes', evidence, []


def _check_update_transaction(ctx):
    plugin = ctx.plugin_dir()
    transaction = plugin / '.antigravity-pulse-update-transaction'
    backups = plugin / '.antigravity-pulse-update-backups'
    evidence = {}
    present = []
    for label, path in (('transaction', transaction), ('backups', backups)):
        if ctx.exists(path):
            present.append(label)
            evidence[f'{label}AgeSeconds'] = _age_seconds(path, ctx.now)
    journal = transaction / 'journal.json'
    evidence = _evidence(pluginDirectory=plugin, entries=present or None,
                         journalPresent=ctx.exists(journal) if ctx.exists(transaction) else None,
                         **evidence)
    if not present:
        return 'pass', 'no update transaction or staging directory left behind', evidence, []
    ages = [value for key, value in evidence.items() if key.endswith('AgeSeconds') and isinstance(value, (int, float))]
    stale = bool(ages) and min(ages) > TRANSACTION_OLD_SECONDS
    state, _meta = ctx.plugin_meta()
    mixed = ctx.exists(plugin) and bool(_mixed_source_markers(ctx, plugin))
    evidence = _evidence(**{**evidence, 'olderThanOneDay': stale, 'pluginJsonUsable': state == 'ok',
                            'mixedSource': mixed})
    if stale and (mixed or state != 'ok'):
        return 'fail', 'an interrupted update is older than a day and the plugin target is inconsistent', evidence, \
            _remediation((f'Converge it with `{_py(ctx.platform)} manage.py install`',),
                         ('Never delete the backups by hand; only a full SHA256 match may be restored',))
    return 'warn', 'update transaction remnants are recent (an update ran or is running)', evidence, \
        _remediation(('Let the running update finish, otherwise re-run '
                      f'`{_py(ctx.platform)} manage.py install`',
                     ))


def _check_update_lock(ctx):
    path = ctx.plugins_dir() / '.antigravity-pulse-update.lock'
    evidence = _evidence(lockFile=path)
    if _is_link(path):
        return 'fail', 'the lifecycle lock is a symlink or junction', evidence, \
            _remediation(('Replace the link with a real file; doctor never removes lifecycle locks',))
    if not ctx.exists(path):
        return 'pass', 'no lifecycle lock file is present', _evidence(**{**evidence, 'held': False}), []
    try:
        handle = os.open(str(path), os.O_RDWR | getattr(os, 'O_NOFOLLOW', 0))
    except OSError as error:
        return 'warn', f'lifecycle lock exists but cannot be opened ({errno_name(error)})', \
            _evidence(**{**evidence, 'openError': errno_name(error)}), \
            _remediation(('Wait for the other lifecycle operation, then re-run doctor',))
    try:
        if os.name == 'nt':
            import msvcrt
            msvcrt.locking(handle, msvcrt.LK_NBLCK, 1)
            msvcrt.locking(handle, msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            fcntl.flock(handle, fcntl.LOCK_UN)
    except OSError:
        return 'warn', 'another lifecycle operation holds the lock; doctor reports it and never waits', \
            _evidence(**{**evidence, 'held': True}), \
            _remediation(('Wait for the running install/uninstall to finish, then re-run doctor',))
    finally:
        os.close(handle)
    return 'pass', 'lifecycle lock is free (acquired and released without deleting it)', \
        _evidence(**{**evidence, 'held': False}), []


def _check_update_version(ctx):
    state, meta = ctx.plugin_meta()
    if state != 'ok':
        return 'skip', 'desktop plugin is not installed', _evidence(reason='desktop-not-installed'), \
            _install_hint(ctx)
    installed = meta.get('version')
    expected = ctx.source_version()
    evidence = _evidence(installedVersion=installed, sourceVersion=expected,
                         sourceDirectory=ctx.source)
    if not isinstance(installed, str) or not installed.strip():
        return 'warn', 'the installed copy records no version, so the updater cannot compare it', evidence, \
            _remediation((f'Reinstall with `{_py(ctx.platform)} manage.py install`',))
    if not expected:
        return 'warn', 'this source tree exposes no version, so drift cannot be judged', evidence, \
            _remediation(('Run doctor from an unpacked source or release directory',))
    if installed.strip() != expected:
        return 'warn', f'installed {installed.strip()} differs from source {expected}', evidence, \
            _remediation((f'Sync desktop with `{_py(ctx.platform)} manage.py install`',),
                         (f'Sync the CLI adapter with `{_py(ctx.platform)} manage.py install --with-cli`',))
    return 'pass', f'installed and source are both {expected}', evidence, []


def _check_release_artifacts(ctx):
    version = ctx.source_version()
    bundle = _REPO_ROOT / 'dist' / f'antigrative-dashboard-{version}.zip'
    sidecar = Path(str(bundle) + '.sha256')
    evidence = _evidence(bundle=bundle, checksum=sidecar, version=version)
    if not ctx.exists(bundle) and not ctx.exists(sidecar):
        return 'warn', 'no release artifacts in dist/ (this is not a packaging machine)', \
            _evidence(**{**evidence, 'bundlePresent': False}), \
            _remediation((f'Build one with `{_py(ctx.platform)} manage.py package`',))
    import hashlib
    try:
        digest = hashlib.sha256(Path(bundle).read_bytes()).hexdigest()
    except OSError as error:
        return 'fail', f'release ZIP cannot be read ({errno_name(error)})', \
            _evidence(**{**evidence, 'readError': errno_name(error)}), \
            _remediation((f'Rebuild with `{_py(ctx.platform)} manage.py package`',))
    recorded = None
    if ctx.exists(sidecar):
        try:
            recorded = sidecar.read_text(encoding='utf-8').strip().split()[0]
        except (OSError, IndexError):
            recorded = None
    evidence = _evidence(**{**evidence, 'recomputedShaMatches': digest == recorded,
                            'checksumPresent': recorded is not None})
    if recorded is None:
        return 'fail', 'release ZIP exists but its .sha256 sidecar is unreadable', evidence, \
            _remediation((f'Rebuild both with `{_py(ctx.platform)} manage.py package`',))
    if digest != recorded:
        return 'fail', 'the release ZIP digest does not match its .sha256 sidecar', evidence, \
            _remediation((f'Rebuild with `{_py(ctx.platform)} manage.py package`',),
                         ('Publish only through npm run release:prep',))
    return 'pass', f'release ZIP matches its recorded SHA256 ({version})', evidence, []


def _check_cli_runtime(ctx):
    paths = ctx.cli_paths()
    status = ctx.cli_state()
    script = Path(paths['root']) / 'cli' / 'statusline.mjs'
    evidence = _evidence(statusLineScript=script, recoveryRecord=paths['backup'],
                         settingsFile=paths['settings'], cliError=status['error'])
    if status['error']:
        return 'fail', f'the CLI adapter state cannot be inspected ({status["error"]})', evidence, \
            _remediation((f'Reinstall with `{_py(ctx.platform)} manage.py install-cli`',))
    record_state, record = _read_json_object(paths['backup'])
    installed = status['data'].get('installed')
    evidence = _evidence(**{**evidence, 'installed': bool(installed), 'recordState': record_state,
                            'recordName': record.get('name') if record_state == 'ok' else None})
    if not ctx.exists(script) and not ctx.exists(paths['backup']):
        return 'skip', 'the CLI statusLine adapter is not installed', _evidence(reason='cli-not-installed'), \
            _install_cli_hint(ctx)
    if installed:
        return 'pass', f'CLI adapter files are installed ({_text(script)})', evidence, []
    if record_state == 'ok' and record.get('name') == CLI_NAME:
        return 'fail', 'the recovery record claims an installation but cli/statusline.mjs is missing', evidence, \
            _remediation((f'Reinstall with `{_py(ctx.platform)} manage.py install-cli`',))
    return 'skip', 'no CLI adapter runtime and no recovery record', _evidence(reason='cli-not-installed'), \
        _install_cli_hint(ctx)


def _check_cli_configured(ctx):
    paths = ctx.cli_paths()
    status = ctx.cli_state()
    if status['error']:
        return 'skip', 'the CLI adapter state cannot be inspected', \
            _evidence(reason=status['error']), []
    record_state, record = _read_json_object(paths['backup'])
    settings_state, settings = _read_json_object(paths['settings'])
    current = settings.get('statusLine') if settings_state == 'ok' else None
    evidence = _evidence(settingsState=settings_state, recordState=record_state,
                         statusLineType=current.get('type') if isinstance(current, dict) else None,
                         installed=status['data'].get('installed'),
                         configured=status['data'].get('configured'),
                         enabled=status['data'].get('enabled'))
    if record_state == 'corrupt' or (record_state == 'ok' and record.get('name') not in (CLI_NAME, None)) \
            or (record_state == 'ok' and record.get('schema') not in (1, None)):
        return 'fail', 'the CLI recovery record name or schema does not match this adapter', evidence, \
            _remediation((f'Reinstall with `{_py(ctx.platform)} manage.py install-cli`',),
                         ('Compare the record by hand first; doctor never rewrites it',))
    if settings_state == 'corrupt':
        return 'fail', 'the CLI settings.json cannot be parsed', evidence, \
            _remediation(('Inspect the file yourself; doctor never rewrites CLI settings',))
    if not status['data'].get('installed'):
        return 'skip', 'the CLI adapter is not installed', _evidence(reason='cli-not-installed'), \
            _install_cli_hint(ctx)
    if not status['data'].get('configured'):
        return 'warn', 'the adapter is installed but statusLine now points somewhere else (that is supported)', \
            evidence, _remediation((f'Re-adopt it with `{_py(ctx.platform)} manage.py install-cli`',))
    if status['data'].get('enabled') is False:
        return 'warn', 'the adapter is configured but disabled in the CLI statusLine block', evidence, \
            _remediation(('Re-enable the statusLine entry from the agy settings',))
    return 'pass', 'statusLine still belongs to this adapter and is enabled', evidence, []


def _check_cli_links(ctx):
    paths = ctx.cli_paths()
    lifecycle = _sibling('doctor_cli_lifecycle', 'cli/lifecycle.py')
    labels = ('base', 'settings', 'root', 'backup')
    present = [label for label in labels if ctx.exists(Path(paths[label]))]
    linked = []
    for label in present:
        try:
            lifecycle.regular(Path(paths[label]))
        except (RuntimeError, OSError):
            linked.append(label)
    evidence = _evidence(checkedPaths=[str(Path(paths[label])) for label in labels],
                         presentPaths=present, linkedPaths=linked)
    if not present:
        return 'skip', 'no CLI lifecycle path exists yet', _evidence(reason='cli-not-installed'), []
    if linked:
        return 'fail', f'CLI installation paths contain a link or junction: {", ".join(linked)}', evidence, \
            _remediation(('Replace the link with a real directory, then re-run '
                          f'`{_py(ctx.platform)} manage.py install-cli`',))
    return 'pass', f'CLI lifecycle paths are real directories and files ({len(present)} present)', evidence, []


def _check_cli_stale(ctx):
    status = ctx.cli_state()
    if status['error']:
        return 'skip', 'the CLI adapter state cannot be inspected', _evidence(reason=status['error']), []
    data = status['data']
    if not data.get('installed'):
        return 'skip', 'the CLI adapter is not installed', _evidence(reason='cli-not-installed'), \
            _install_cli_hint(ctx)
    evidence = _evidence(installedVersion=data.get('version'), sourceVersion=data.get('sourceVersion'),
                         stale=bool(data.get('stale')))
    if data.get('stale'):
        return 'warn', f'CLI copy {data.get("version")} is behind source {data.get("sourceVersion")}', evidence, \
            _remediation((f'Sync it with `{_py(ctx.platform)} manage.py install-cli`',),
                         (f'Or with the desktop install: `{_py(ctx.platform)} manage.py install --with-cli`',))
    if not data.get('version'):
        return 'warn', 'the installed CLI copy records no version', evidence, \
            _remediation((f'Reinstall with `{_py(ctx.platform)} manage.py install-cli`',))
    return 'pass', f'CLI copy matches source version {data.get("version")}', evidence, []


def _cli_script_for_render(ctx):
    paths = ctx.cli_paths()
    installed = Path(paths['root']) / 'cli' / 'statusline.mjs'
    if ctx.is_file(installed):
        return installed, False
    source = Path(ctx.source) / 'cli' / 'statusline.mjs'
    if ctx.is_file(source):
        return source, True
    return None, False


def _check_cli_render(ctx):
    node = ctx.node_binary()
    usable = node['path'] and node['major'] is not None and node['major'] >= MIN_NODE_CLI
    script, from_source = _cli_script_for_render(ctx)
    if not usable:
        return 'skip', 'no usable Node 20+ binary for the render smoke test', \
            _evidence(reason='runtime.node-cli-unavailable', nodePath=node['path'], nodeVersion=node['version']), []
    if script is None:
        return 'skip', 'no statusline.mjs to render', _evidence(reason='cli-not-installed'), \
            _install_cli_hint(ctx)
    argv = [node['path'], str(script), '--preview', '--json', '--no-color']
    evidence = _evidence(script=script, renderedFromSource=from_source, node=node['path'])
    try:
        code, stdout = ctx.run(argv, ctx.budget(10))
    except (OSError, subprocess.SubprocessError, ValueError) as error:
        kind = 'timeout' if isinstance(error, subprocess.TimeoutExpired) else _os_error_text(error)
        if kind == 'timeout':
            return 'warn', 'the render smoke test exceeded its 10 s budget', \
                _evidence(reason='timeout', **evidence), []
        return 'fail', f'the render smoke test could not spawn ({kind})', evidence, \
            _remediation((f'Reinstall with `{_py(ctx.platform)} manage.py install-cli`',))
    evidence = _evidence(**{**evidence, 'exitCode': code})
    if code != 0:
        return 'fail', f'statusline --preview --json exited {code}', evidence, \
            _remediation((f'Reinstall with `{_py(ctx.platform)} manage.py install-cli`',),
                         ('On Windows, transport problems come from PowerShell argument escaping',))
    try:
        payload = json.loads(stdout.strip() or 'null')
    except ValueError:
        return 'fail', 'statusline --preview --json printed something other than JSON', evidence, \
            _remediation((f'Reinstall with `{_py(ctx.platform)} manage.py install-cli`',))
    if payload is None:
        return 'fail', 'statusline --preview --json printed an empty body', evidence, \
            _remediation((f'Reinstall with `{_py(ctx.platform)} manage.py install-cli`',))
    return 'pass', 'statusline renders a JSON payload in preview mode', evidence, []


def _check_cli_lock(ctx):
    paths = ctx.cli_paths()
    lock = Path(paths['base']) / '.antigrative-dashboard.lock'
    if not ctx.exists(lock):
        return 'pass', 'no CLI lifecycle lock is present', _evidence(lockFile=lock, present=False), []
    evidence = _evidence(lockFile=lock, present=True, lockAgeSeconds=_age_seconds(lock, ctx.now))
    return 'warn', 'a CLI lifecycle lock exists and it stores no pid, so its holder cannot be proven', evidence, \
        _remediation(('Confirm no install/uninstall is running, then remove the lock file yourself',))


def _check_debug_port(ctx):
    if ctx.headless():
        return 'skip', 'a headless session cannot open the desktop renderer', \
            _evidence(reason='headless-host'), []
    profile = ctx.profile_dir()
    path = profile / 'DevToolsActivePort'
    found = ctx.is_file(path)
    host = ctx.host_archive()
    evidence = _evidence(profile=profile, devToolsActivePort=found,
                         hostVersion=host.get('version'), hostRequiresDebugFlag=host.get('requiresDebugFlag'))
    if found:
        return 'pass', 'the desktop profile publishes a loopback DevToolsActivePort file', evidence, []
    if host.get('requiresDebugFlag'):
        py = _py(ctx.platform)
        return 'fail', f"Antigravity {host.get('version')}+ requires --remote-debugging-port=0 " \
            '--remote-debugging-address=127.0.0.1 for the inline toolbar', evidence, \
            _remediation(('Install a launcher shortcut with debug flags', f'{py} manage.py install-launcher'),
                         ('Or relaunch desktop now', f'{py} manage.py launch --relaunch'))
    return 'warn', 'no DevToolsActivePort file, but this host build does not require the debug flag', evidence, \
        _remediation(('Fully quit and reopen Antigravity, then re-run doctor',))


def _check_launch_config(ctx):
    state = ctx.launch_state()
    entrypoints = state.get('entrypoints') if isinstance(state.get('entrypoints'), list) else []
    evidence = _evidence(managedLaunchKeys=sorted((ctx.host_settings()[1].get('managedLaunch') or {}).keys())
                         if isinstance(ctx.host_settings()[1].get('managedLaunch'), dict) else None,
                         entrypointCount=len(entrypoints),
                         configured=bool(state.get('configured')),
                         supported=bool(state.get('supported')))
    if state.get('error'):
        return 'fail', 'the launch entry points could not be read', \
            _evidence(reason='launch-inspection-failed'), \
            _remediation((f'Recreate them with `{_py(ctx.platform)} manage.py install-launcher`',))
    host = ctx.host_archive()
    if not state.get('supported'):
        return 'pass', 'this platform has no user-owned launch entry point to inspect', evidence, []
    if state.get('configured'):
        return 'pass', f'user launch entry points already pass the loopback debug flags ({len(entrypoints)})', \
            evidence, []
    if ctx.exists(ctx.plugin_dir()) and not host.get('requiresDebugFlag'):
        return 'pass', 'launch entry points are unmanaged, but this host build enables the debug port itself', \
            evidence, []
    return 'warn', 'the host needs debug flags and no launch entry point carries them yet', evidence, \
        _remediation((f'Create one with `{_py(ctx.platform)} manage.py install-launcher`',),
                     ('Compare the inverse with uninstall-launcher',))


def _ide_global_storage(ctx):
    return Path(ctx.ide_profile_dir()) / 'User' / 'globalStorage' / IDE_EXTENSION_DIR


def _check_ide_extension_state(ctx):
    if ctx.headless():
        return 'skip', 'a headless session has no IDE window to mount the adapter in', \
            _evidence(reason='headless-host'), []
    path = _ide_global_storage(ctx) / 'integration-state.json'
    settings_file = Path(ctx.ide_profile_dir()) / 'User' / 'settings.json'
    enabled = None
    state, ide_settings = _read_json_object(settings_file)
    if state == 'ok':
        block = ide_settings.get('antigrativeDashboard.ide') or ide_settings.get('antigrativeDashboard') or {}
        if isinstance(block, dict) and 'enabled' in block:
            enabled = bool(block.get('enabled'))
    evidence = _evidence(healthFile=path, ideEnabled=enabled,
                         freshnessBudgetSeconds=STATE_FRESH_SECONDS)
    parse, payload = _read_json_object(path)
    if parse == 'absent':
        return 'warn', 'the IDE adapter has never written a health record (IDE closed or debug port off)', \
            _evidence(reason='no-ide-health-record', **evidence), \
            _remediation(('Fully quit the IDE and reopen it with --remote-debugging-port=0 '
                          '--remote-debugging-address=127.0.0.1',))
    if parse in ('corrupt', 'unsupported'):
        return 'fail', 'the IDE health record exists but cannot be parsed', evidence, \
            _remediation(('Close the IDE and remove the record; the adapter rewrites it',))
    age = _parse_checked_at(ctx, payload.get('checkedAt'))
    name = payload.get('state')
    evidence = _evidence(**{**evidence, 'state': name, 'healthReason': payload.get('reason'),
                            'checkedAtAgeSeconds': age if age is not None else 'unknown'})
    if name == 'mounted' and age is not None and age < STATE_FRESH_SECONDS:
        return 'pass', 'the IDE composer adapter is mounted and its record is fresh', evidence, []
    if age is not None and age < -STATE_FRESH_SECONDS:
        return 'warn', f'the IDE health record is dated {int(-age)} s in the future, so freshness is unverifiable', \
            evidence, _remediation(('Sync the system clock; doctor compares checkedAt as a UTC instant',))
    if enabled is False:
        return 'warn', f'the IDE adapter is disabled by antigrativeDashboard.ide.enabled (record state={name})', \
            evidence, _remediation(('Turn antigrativeDashboard.ide.enabled back on to attach the composer',))
    if age is not None and age >= STATE_FRESH_SECONDS:
        if name not in VALID_STATES:
            return 'fail', f'the IDE adapter reports a failed state ({name}) and its record is {int(age)} s old', \
            evidence, _remediation(('Fully quit the IDE and reopen it with the loopback debug flags',))
        return 'warn', f'the IDE health record is stale ({int(age)} s old, state={name})', evidence, \
            _remediation(('Fully quit the IDE and reopen it with the loopback debug flags',))
    return 'warn', f'the IDE adapter reports state "{name}" instead of mounted', evidence, \
        _remediation(('Give the composer a moment, then reopen the IDE if it never mounts',))


_IDE_SERVER_NAME = re.compile(r'^language_server_(?:windows|linux|macos)_(?:x64|arm|arm64)(?:\.exe)?$', re.I)
_AGY_NAME = re.compile(r'^agy(?:\.exe)?$', re.I)
_IDE_ROOT_NAME = re.compile(r'^(?:Antigravity IDE(?:\.exe)?|antigravity-ide)$', re.I)
_HELPER_FLAG = re.compile(r'(?:^|[\s"\'])--(?:type|utility-sub-type)(?:[=\s"]|$)', re.I)


def _has_flag(command, name, value=None):
    text = str(command or '')
    escaped = re.escape(name)
    if value is None:
        return bool(re.search(rf'(?:^|\s)["\']?--{escaped}["\']?(?=\s|$)', text, re.I))
    return bool(re.search(rf'(?:^|\s)["\']?--{escaped}=(?:["\']?){re.escape(value)}["\']?(?=\s|$)'
                          rf'|(?:^|\s)["\']?--{escaped}\s+["\']?{re.escape(value)}["\']?(?=\s|$)', text, re.I))


def _executable_base(command):
    text = str(command or '').strip()
    if not text:
        return ''
    quoted = text[0] in ('"', "'")
    if quoted:
        close = text.find(text[0], 1)
        head = text[1:close] if close > 0 else text[1:]
    else:
        head = text.split()[0]
    return Path(head.replace('\\', '/')).name


def _row_is_ide_server(row):
    return bool(_IDE_SERVER_NAME.match(str(row.get('name') or ''))) and _has_flag(row.get('args'), 'subclient_type', 'ide') \
        and not _has_flag(row.get('args'), 'enable_lsp')


def _row_is_agy_server(row):
    name = str(row.get('name') or '')
    return bool(_AGY_NAME.match(name)) and bool(_AGY_NAME.match(_executable_base(row.get('args')))) \
        and _has_flag(row.get('args'), 'hub') and not _has_flag(row.get('args'), 'enable_lsp')


def _row_is_ide_root(row):
    name = str(row.get('args') or '')
    matches = bool(_IDE_ROOT_NAME.match(str(row.get('name') or ''))) or (
        re.match(r'^electron$', str(row.get('name') or ''), re.I)
        and 'Antigravity IDE.app/Contents/MacOS/' in name
    )
    return bool(matches) and not _HELPER_FLAG.search(name)


def _row_hub_port(row):
    args = str(row.get('args') or '').split()
    found, value = 0, None
    index = 0
    while index < len(args):
        token = args[index].strip('"\'')
        if token == '--':
            break
        if token.startswith('--hub-port'):
            if '=' in token:
                raw = token.split('=', 1)[1]
            else:
                index += 1
                raw = args[index] if index < len(args) else ''
            found += 1
            value = raw.strip('"\'')
        index += 1
    if found != 1 or not value.isdigit():
        return None
    port = int(value)
    return port if 1 <= port <= 65535 else None


def _descendants(pid, root_pid, by_pid, hops=4):
    seen, current = set(), pid
    for _ in range(hops):
        row = by_pid.get(current)
        parent = row.get('ppid') if isinstance(row, dict) else None
        if not isinstance(parent, int) or parent < 1 or parent in seen:
            return False
        if parent == root_pid:
            return True
        seen.add(parent)
        current = parent
    return False


def _check_ide_lineage(ctx):
    tools = ctx.port_tools()
    if not tools['tool']:
        return 'skip', 'IDE process lineage needs the platform port tool', \
            _evidence(reason=f"platform.port-tools-unavailable ({tools['missing']}, see platform.port-tools)"), []
    port = ctx.debug_port()
    evidence = _evidence(ideProfile=ctx.ide_profile_dir(), rendererPort=port)
    if port is None:
        return 'skip', 'no Antigravity IDE DevToolsActivePort file, so the IDE is not running here', \
            _evidence(reason='no-ide-debug-port', **evidence), []
    ok, by_port, _by_pid, reason = ctx.port_table()
    if not ok:
        return 'skip', 'the port table could not be built', _evidence(reason=f'platform.port-tools-failed: {reason}'), []
    rows = ctx.process_rows()
    if rows is None:
        return 'skip', 'the process table could not be read', _evidence(reason='process-scan-failed'), []
    by_pid = {row['pid']: row for row in rows if isinstance(row.get('pid'), int)}
    holders = [pid for pid in by_port.get(port, ()) if pid in by_pid]
    roots = [by_pid[pid] for pid in holders if _row_is_ide_root(by_pid[pid])]
    evidence = _evidence(**{**evidence, 'holderPids': holders, 'rootPids': [row['pid'] for row in roots]})
    if not roots:
        return 'warn', 'Waiting for the IDE main language server: nothing on the renderer port is an IDE root', \
            evidence, _remediation(('Fully quit and reopen the IDE with the loopback debug flags',))
    if len(roots) > 1:
        return 'fail', 'Multiple Antigravity IDE instances own the renderer port', evidence, \
            _remediation(('Close the extra IDE instances; doctor never terminates processes',))
    if len(holders) != len(roots):
        return 'fail', 'IDE renderer port does not belong to Antigravity IDE', evidence, \
            _remediation(('Close the process holding the port, then reopen the IDE',))
    root = roots[0]
    candidates = [row for row in rows
                  if isinstance(row.get('pid'), int) and row['pid'] != root['pid']
                  and (_row_is_ide_server(row) or _row_is_agy_server(row))
                  and _descendants(row['pid'], root['pid'], by_pid)]
    evidence = _evidence(**{**evidence, 'rootPid': root['pid'], 'serverCandidates': [row['pid'] for row in candidates]})
    if not candidates:
        return 'warn', 'Waiting for the IDE main language server: no server process under the IDE root yet', \
            evidence, _remediation(('Give the IDE a moment, then re-run doctor',))
    if len(candidates) > 1 and all(_row_is_agy_server(row) for row in candidates):
        live = [row for row in candidates if _row_hub_port(row) in by_port and
                root['pid'] in by_port[_row_hub_port(row)]]
        pool = live or candidates
        chosen = sorted(pool, key=lambda row: row['pid'])[0]
        return 'pass', f'selected agy hub pid {chosen["pid"]} under IDE root {root["pid"]} ' \
            f'({len(pool)} window candidates, deterministic lowest pid)', \
            _evidence(**{**evidence, 'serverPid': chosen['pid'], 'hubPort': _row_hub_port(chosen)}), []
    if len(candidates) > 1:
        return 'warn', 'more than one IDE language server descends from the same root; ownership is ambiguous', \
            evidence, _remediation(('Close extra IDE windows and re-run doctor',))
    return 'pass', f'IDE server pid {candidates[0]["pid"]} pairs with renderer root {root["pid"]}', \
        _evidence(**{**evidence, 'serverPid': candidates[0]['pid']}), []


def _check_port_tools(ctx):
    tools = ctx.port_tools()
    evidence = _evidence(tool=tools['tool'], missing=tools['missing'], platform=ctx.platform)
    if not tools['tool']:
        return 'warn', f'no port ownership mechanism is available ({tools["missing"]}); dependent checks degrade ' \
            'to skip instead of failing', evidence, \
            _remediation(('Install the platform listener tool the missing entry names, or run doctor from a host '
                          'where /proc is readable',))
    ok, by_port, _by_pid, reason = ctx.port_table()
    evidence = _evidence(**{**evidence, 'listeners': len(by_port), 'probeError': reason})
    if not ok:
        return 'warn', f'{tools["tool"]} ran but returned no usable table ({reason})', evidence, \
            _remediation(('Re-run doctor from a normal shell; a sandboxed terminal can hide socket tables',))
    return 'pass', f'{tools["tool"]} resolves listening TCP owners', evidence, []


def _check_windows_ascii(ctx):
    if ctx.platform != 'win32':
        return 'skip', 'this check applies to win32 only', _evidence(reason='platform-not-win32'), []
    entry = ctx.sidecar_config()
    command = _sidecar_command(ctx)
    evidence = _evidence(home=ctx.home, pluginDirectory=ctx.plugin_dir(), sidecarCommand=command,
                         configState=entry['state'])
    try:
        runtime = _sibling('doctor_sidecar_runtime', 'compat/sidecar_runtime.py')
        config_env = entry['data'].get('env')
        extra_env = {'ELECTRON_RUN_AS_NODE': '1'} if isinstance(config_env, dict) \
            and str(config_env.get('ELECTRON_RUN_AS_NODE', '')) == '1' else None
        decision = runtime.resolve_sidecar_runtime(
            existing_config=entry['data'] if entry['state'] == 'ok' else None,
            platform=ctx.platform, home=str(ctx.home), target=str(ctx.plugin_dir()), env=ctx.env,
            app_path=str(ctx.app_path), probe=ctx.probe, exists=ctx.exists,
        )
    except Exception as error:
        return 'warn', 'the Windows runtime adaptation could not be evaluated', \
            _evidence(reason='adaptation-evaluation-failed', detail=_os_error_text(error)), []
    evidence = _evidence(**{**evidence, 'trigger': decision.get('trigger'), 'reason': decision.get('reason'),
                            'patched': bool(decision.get('patched')),
                            'chosenCommand': decision.get('command')})
    if not decision.get('trigger'):
        return 'pass', 'no non-ASCII path or broken agy-node.cmd trigger applies here', evidence, []
    usable = bool(command) and command.lower() != 'node' and ctx.exists(command) and ctx.probe(command, extra_env)
    if usable:
        return 'pass', f'the installed sidecar already points at a working absolute runtime ({_text(command, 120)})', \
            evidence, []
    return 'fail', f"Windows trigger {decision.get('trigger')} is present but the installed sidecar still " \
        f'runs "{_text(command or "node", 80)}"', evidence, \
        _remediation((decision.get('warning') or
                      'Install Node.js 22.13+ to an ASCII path (e.g. C:\\Program Files\\nodejs\\) '
                      f'and re-run `{_py(ctx.platform)} manage.py install`',))


def _check_headless(ctx):
    env = ctx.env
    def flag(*names):
        return any(str(env.get(name) or '').strip() for name in names)
    evidence = _evidence(headless=ctx.headless(), platform=ctx.platform, ssh=flag('SSH_CONNECTION', 'SSH_CLIENT',
                                                                                 'SSH_TTY'),
                         wsl=flag('WSL_DISTRO_NAME', 'WSL_INTEROP'), display=flag('DISPLAY', 'WAYLAND_DISPLAY'))
    if not ctx.headless():
        return 'pass', 'a local graphical session is assumed for this host', evidence, []
    return 'warn', 'remote or WSL session without a display: desktop renderer checks are skipped by design', \
        evidence, _remediation(('Use the Remote SSH metrics bridge to observe a headless host',))


def _log_candidates(ctx):
    override = str(ctx.env.get('AG_PULSE_LOG') or '').strip()
    if override and not any(ch in override for ch in CONTROL_CHARS):
        return [Path(override).expanduser()]
    profile = ctx.profile_dir()
    candidates = []
    if ctx.platform == 'darwin':
        candidates.append(ctx.home / 'Library' / 'Logs' / 'Antigravity' / 'language_server.log')
    candidates.append(profile / 'logs' / 'language_server.log')
    if ctx.platform == 'win32':
        candidates.append(ctx.home / '.gemini' / 'antigravity' / 'logs' / 'language_server.log')
    if ctx.platform in ('darwin', 'linux'):
        hub = ctx.home / '.antigravity-hub-server' / 'data'
        if ctx.exists(hub):
            try:
                entries = [item for item in hub.iterdir() if re.match(r'^ls-[^/\\]+\.log$', item.name, re.I)
                           and ctx.is_file(item)]
            except OSError:
                entries = []
            candidates.extend(sorted(entries, key=lambda item: _age_seconds(item, ctx.now) or 0)[:16])
    unique = []
    for item in candidates:
        if item not in unique:
            unique.append(item)
    return unique


def _check_logs(ctx):
    if ctx.no_logs:
        return 'skip', 'log inspection was disabled on the command line', \
            _evidence(reason='logs-disabled-by-flag'), []
    candidates = _log_candidates(ctx)
    readable = []
    for path in candidates:
        if not ctx.is_file(path):
            continue
        try:
            with open(path, 'rb'):
                pass
        except OSError:
            continue
        readable.append(path)
    newest = min(readable, key=lambda path: _age_seconds(path, ctx.now) if _age_seconds(path, ctx.now)
                 is not None else 1e12) if readable else None
    evidence = _evidence(candidateCount=len(candidates), readableCount=len(readable),
                         searchedPaths=[str(path) for path in candidates[:4]],
                         newestLog=newest, newestLogAgeSeconds=_age_seconds(newest, ctx.now) if newest else None)
    if readable:
        return 'pass', f'{len(readable)} host log candidate(s) are readable; doctor never prints their contents', \
            evidence, []
    return 'warn', 'no readable host log was found, so the last diagnostic step has no source', evidence, \
        _remediation(('Point AG_PULSE_LOG at the real language_server.log; never paste raw host logs publicly',))


# ---------------------------------------------------------------------------
# registry
# ---------------------------------------------------------------------------

class Spec(tuple):
    __slots__ = ()

    def __new__(cls, cid, group, scope, title, severity, budget, check):
        return tuple.__new__(cls, (cid, group, scope, title, severity, budget, check))

    @property
    def cid(self):
        return self[0]

    @property
    def group(self):
        return self[1]

    @property
    def scope(self):
        return self[2]

    @property
    def title(self):
        return self[3]

    @property
    def severity(self):
        return self[4]

    @property
    def budget(self):
        return self[5]

    @property
    def check(self):
        return self[6]


CHECKS = (
    Spec('runtime.os', 'runtime', 'core', 'Operating system is one of win32/darwin/linux', 'high', 1, _check_os),
    Spec('runtime.python', 'runtime', 'core', 'Python 3.10+ runs doctor and can be spawned again', 'high', 1,
         _check_python),
    Spec('runtime.node-cli', 'runtime', 'core', 'Node 20+ is available for the CLI adapter and tools', 'high', 5,
         _check_node_cli),
    Spec('runtime.node-sidecar', 'runtime', 'core', 'Installed sidecar runtime is 22.13+ with node:sqlite', 'high', 6,
         _check_node_sidecar),
    Spec('plugin.installed', 'install', 'desktop', 'Plugin directory carries a valid plugin.json', 'high', 2,
         _check_plugin_installed),
    Spec('plugin.enabled', 'install', 'desktop', 'Host configuration keeps the plugin enabled', 'medium', 2,
         _check_plugin_enabled),
    Spec('plugin.integrity', 'install', 'desktop', 'No mixed sources or shadow plugin directories', 'high', 3,
         _check_plugin_integrity),
    Spec('plugin.host-archive', 'install', 'desktop', 'Desktop app.asar is located and its state is understood',
         'medium', 5, _check_host_archive),
    Spec('sidecar.owner', 'sidecar', 'desktop', 'Active sidecar ownership record points to a live panel process',
         'high', 5, _check_sidecar_owner),
    Spec('sidecar.port', 'sidecar', 'desktop', 'The panel HTTP port belongs to the recorded pid', 'medium', 10,
         _check_sidecar_port),
    Spec('sidecar.http', 'sidecar', 'desktop', 'Panel HTTP endpoint answers with fresh health JSON', 'high', 10,
         _check_sidecar_http),
    Spec('sidecar.lock-residue', 'sidecar', 'desktop', 'No stale ownership lock or temp marker is left behind',
         'low', 3, _check_lock_residue),
    Spec('port.remote-bridge', 'sidecar', 'desktop', 'Optional Remote SSH metrics bridge is reachable', 'medium', 10,
         _check_remote_bridge),
    Spec('fs.data-dir', 'fs', 'core', 'Sidecar data directory accepts atomic writes', 'high', 3, _check_data_dir),
    Spec('fs.integration-state', 'fs', 'core', 'Renderer bridge health file is fresh and mounted', 'medium', 3,
         _check_integration_state_file),
    Spec('fs.settings', 'fs', 'core', 'Plugin settings.json parses and points at existing paths', 'medium', 3,
         _check_settings_file),
    Spec('fs.preferences', 'fs', 'core', 'Shared language and layout preferences persist', 'medium', 3,
         _check_preferences_file),
    Spec('fs.dev-data', 'fs', 'dev', 'Repository .data/ work directory is writable', 'low', 3, _check_dev_data),
    Spec('update.transaction', 'update', 'update', 'No interrupted update transaction remains', 'medium', 3,
         _check_update_transaction),
    Spec('update.lock', 'update', 'update', 'Lifecycle lock is free or only briefly held elsewhere', 'medium', 3,
         _check_update_lock),
    Spec('update.version', 'update', 'update', 'Installed version matches this source tree', 'low', 2,
         _check_update_version),
    Spec('release.artifacts', 'update', 'release', 'Release ZIP matches its recorded SHA256', 'low', 10,
         _check_release_artifacts),
    Spec('cli.runtime', 'cli', 'cli', 'CLI statusLine adapter files are installed', 'high', 3, _check_cli_runtime),
    Spec('cli.configured', 'cli', 'cli', 'statusLine still belongs to this adapter and is enabled', 'medium', 3,
         _check_cli_configured),
    Spec('cli.links', 'cli', 'cli', 'CLI lifecycle paths contain no symlink or junction', 'medium', 3,
         _check_cli_links),
    Spec('cli.stale', 'cli', 'cli', 'Installed CLI copy is not behind the source version', 'low', 2, _check_cli_stale),
    Spec('cli.render', 'cli', 'cli', 'statusline.mjs renders a JSON preview', 'high', 10, _check_cli_render),
    Spec('cli.lock', 'cli', 'cli', 'No orphaned CLI lifecycle lock is present', 'low', 2, _check_cli_lock),
    Spec('desktop.debug-port', 'ide', 'desktop', 'Desktop loopback debug port file exists', 'high', 3,
         _check_debug_port),
    Spec('launch.config', 'ide', 'desktop', 'Desktop launch entry point carries the debug flags', 'medium', 8,
         _check_launch_config),
    Spec('ide.extension-state', 'ide', 'ide', 'IDE adapter integration-state is fresh and mounted', 'medium', 3,
         _check_ide_extension_state),
    Spec('ide.process-lineage', 'ide', 'ide', 'IDE process lineage pairs with the renderer port', 'medium', 10,
         _check_ide_lineage),
    Spec('platform.port-tools', 'platform', 'core', 'Port and process inspection tooling is usable', 'low', 10,
         _check_port_tools),
    Spec('platform.win-ascii', 'platform', 'core', 'Windows non-ASCII path and agy-node.cmd adaptation resolved',
         'high', 6, _check_windows_ascii),
    Spec('platform.headless', 'platform', 'core', 'WSL or SSH headless session is recognised', 'low', 1,
         _check_headless),
    Spec('platform.logs', 'platform', 'core', 'Host log candidates resolve and are readable', 'low', 4, _check_logs),
)

CHECK_IDS = tuple(spec.cid for spec in CHECKS)


def _select_scopes(scope):
    if scope in (None, '', (), []):
        return set(DEFAULT_SCOPES)
    if isinstance(scope, str):
        raw = scope
    else:
        raw = ','.join(str(item) for item in scope)
    parts = [item.strip().lower() for item in raw.split(',') if item.strip()]
    if not parts:
        raise DoctorArgumentError('doctor: --scope needs at least one scope name')
    if 'all' in parts:
        return set(ALL_SCOPES)
    selected = set()
    for part in parts:
        if part not in ALL_SCOPES:
            raise DoctorArgumentError(f'doctor: unknown scope "{part}" (use {",".join(ALL_SCOPES)} or all)')
        selected.add(part)
    return selected


def _select_ids(checks):
    if not checks:
        return set(CHECK_IDS)
    if isinstance(checks, str):
        checks = checks.split(',')
    wanted = []
    for item in checks:
        for part in str(item).split(','):
            part = part.strip()
            if part:
                wanted.append(part)
    if not wanted:
        raise DoctorArgumentError('doctor: --check needs at least one check id')
    unknown = [item for item in wanted if item not in CHECK_IDS]
    if unknown:
        raise DoctorArgumentError(f'doctor: unknown check id(s): {", ".join(unknown)}')
    return set(wanted)


def _record(spec, status, message, evidence, remediation):
    status = status if status in ('pass', 'warn', 'fail', 'skip') else 'warn'
    evidence = evidence if isinstance(evidence, dict) else {}
    if status == 'skip' and not evidence.get('reason'):
        evidence = _evidence(reason='not-evaluated', **evidence)
    remediation = [] if status == 'pass' else list(remediation or [])
    return {
        'id': spec.cid,
        'group': spec.group,
        'scope': spec.scope,
        'title': spec.title,
        'status': status,
        'severity': spec.severity,
        'evidence': evidence,
        'message': _text(message, 300),
        'remediation': [{'text': _text(_remediation_field(item, 'text')),
                         'command': _text(_remediation_field(item, 'command'), 300)
                         if _remediation_field(item, 'command') else None}
                        for item in remediation],
    }


def _remediation_field(item, key):
    """Accept both the dict shape `_remediation` builds and a bare (text, command) pair."""
    if isinstance(item, dict):
        return item.get(key)
    if isinstance(item, (list, tuple)):
        index = 0 if key == 'text' else 1
        return item[index] if len(item) > index else None
    return item if key == 'text' else None


def _execute(ctx, spec):
    if ctx.remaining() <= 0:
        return _record(spec, 'warn', 'the overall doctor time budget was exhausted before this check ran',
                       {'reason': 'timeout'}, [])
    try:
        status, message, evidence, remediation = spec.check(ctx)
    except Exception as error:
        return _record(spec, 'warn', 'this probe did not complete, so doctor reports it rather than guessing',
                       {'reason': 'internal-error', 'exception': type(error).__name__,
                        'detail': _os_error_text(error)},
                       [('Re-run doctor; if this check keeps failing, report its id to the maintainer',)])
    return _record(spec, status, message, evidence, remediation)


def run_checks(**kwargs):
    scope = kwargs.pop('scope', None)
    check_ids = kwargs.pop('checks', None)
    strict = bool(kwargs.pop('strict', False))
    as_of = kwargs.pop('now', None)
    timeout = kwargs.pop('timeout', 60)
    no_logs = bool(kwargs.pop('no_logs', False))
    try:
        timeout = float(timeout)
    except (TypeError, ValueError):
        raise DoctorArgumentError(f'doctor: --timeout must be a number of seconds, got "{timeout}"') from None
    if not timeout > 0:
        raise DoctorArgumentError(f'doctor: --timeout must be a positive number of seconds, got "{timeout}"')
    scopes = _select_scopes(scope)
    wanted = _select_ids(check_ids)
    platform = kwargs.get('platform') or sys.platform
    if platform not in SUPPORTED_PLATFORMS:
        raise UnsupportedPlatform(f'Unsupported platform: {platform}. Supported platforms: Windows, Linux, macOS')
    ctx = Ctx(now=as_of, timeout=timeout, no_logs=no_logs, **kwargs)
    checks = [_execute(ctx, spec) for spec in CHECKS
              if spec.cid in wanted and spec.scope in scopes]
    counts = {name: sum(1 for item in checks if item['status'] == name) for name in ('pass', 'warn', 'fail', 'skip')}
    if counts['fail']:
        overall = 'fail'
    elif counts['warn']:
        overall = 'warn'
    else:
        overall = 'pass'
    exit_code = 1 if counts['fail'] or (strict and counts['warn']) else 0
    app_version = None
    try:
        app_version = ctx.source_version()
    except Exception:
        app_version = None
    return {
        'schema': SCHEMA,
        'generatedAt': _iso(ctx.now),
        'platform': ctx.platform,
        'appVersion': app_version,
        'strict': strict,
        'summary': {'overall': overall, 'counts': counts, 'exitCode': exit_code},
        'checks': checks,
    }


# ---------------------------------------------------------------------------
# human output
# ---------------------------------------------------------------------------

BADGES = {'pass': '[ OK ]', 'warn': '[WARN]', 'fail': '[FAIL]', 'skip': '[SKIP]'}
COLORS = {'pass': '32', 'warn': '33', 'fail': '31', 'skip': '90'}


def _color_enabled(stream, override=None):
    if override is not None:
        return bool(override)
    if str(os.environ.get('NO_COLOR') or '').strip():
        return False
    if str(os.environ.get('TERM') or '').strip().lower() == 'dumb':
        return False
    return bool(getattr(stream, 'isatty', None) and stream.isatty())


def _encodable(text, encoding):
    try:
        return text.encode(encoding, errors='strict').decode(encoding)
    except (LookupError, UnicodeEncodeError):
        return text.encode(encoding or 'ascii', errors='backslashreplace').decode(encoding or 'ascii',
                                                                                   errors='replace')


GROUP_LETTER = {'runtime': 'A', 'install': 'B', 'sidecar': 'C', 'fs': 'D', 'update': 'E', 'cli': 'F',
                'ide': 'G', 'platform': 'H'}
SHORT_IDS = {}
for _spec in CHECKS:
    _letter = GROUP_LETTER.get(_spec.group, '?')
    _number = 1 + sum(1 for other in CHECKS if other.group == _spec.group and CHECKS.index(other) < CHECKS.index(_spec))
    SHORT_IDS[_spec.cid] = f'{_letter}{_number}'


def render_report(doc, *, color=False, quiet=False, encoding='utf-8'):
    """Build the terminal lines. Glyphs degrade when the console cannot hold them."""
    try:
        'x·y→'.encode(encoding)
        dot, arrow = '·', '→'
    except (LookupError, UnicodeEncodeError):
        dot, arrow = '-', '->'
    lines = [f"Antigravity Dashboard Doctor {dot} v{doc.get('appVersion') or 'unknown'} "
             f"{dot} {doc.get('platform')} {dot} {doc.get('generatedAt')}"]
    counts = doc['summary']['counts']
    for item in doc['checks']:
        if quiet and item['status'] in ('pass', 'skip'):
            continue
        badge = BADGES.get(item['status'], '[???]')
        if color:
            badge = f"\033[{COLORS.get(item['status'], '0')}m{badge}\033[0m"
        lines.append(_encodable(f'{badge} {SHORT_IDS.get(item["id"], "?"):<4}{item["id"]:<26}{item["message"]}',
                                encoding))
        if item['status'] in ('fail', 'warn'):
            for entry in item['remediation']:
                text = entry.get('command') or entry.get('text') or ''
                note = f'   # {entry["text"]}' if entry.get('command') and entry.get('text') else ''
                lines.append(_encodable(f'     {arrow} {text}{note}', encoding))
    tail = (f'Summary: {counts["pass"]} pass {dot} {counts["warn"]} warn {dot} {counts["fail"]} fail {dot} '
            f'{counts["skip"]} skip {arrow} exit {doc["summary"]["exitCode"]}')
    lines.append(_encodable(tail, encoding))
    return lines


def write_report(doc, *, stream=None, color=False, quiet=False):
    stream = stream or sys.stdout
    encoding = getattr(stream, 'encoding', None) or 'utf-8'
    for line in render_report(doc, color=color, quiet=quiet, encoding=encoding):
        stream.write(line + '\n')
    stream.flush()


def doctor_main(*, as_json=False, output=None, quiet=False, color=None, stream=None, error_stream=None, **kwargs):
    """Run the checks and emit output. Returns the process exit code (0/1/2)."""
    stream = stream or sys.stdout
    error_stream = error_stream or sys.stderr
    encoding = getattr(error_stream, 'encoding', None) or 'utf-8'
    try:
        doc = run_checks(**kwargs)
        payload = json.dumps(doc, indent=2, ensure_ascii=True, sort_keys=False)
        if as_json:
            stream.write(payload + '\n')
            stream.flush()
        else:
            write_report(doc, stream=stream, color=_color_enabled(stream, color), quiet=quiet)
        if output:
            target = Path(output).expanduser()
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(payload + '\n', encoding='utf-8')
    except (UnsupportedPlatform, DoctorArgumentError) as error:
        error_stream.write(_encodable(f'Antigravity Dashboard: {error}', encoding) + '\n')
        return 2
    except OSError as error:
        error_stream.write(_encodable(
            f'Antigravity Dashboard: doctor could not write its output ({_os_error_text(error)})', encoding) + '\n')
        return 2
    except Exception as error:
        error_stream.write(_encodable(
            f'Antigravity Dashboard: doctor stopped with an internal error ({type(error).__name__}: '
            f'{_os_error_text(error)})', encoding) + '\n')
        return 2
    return int(doc['summary']['exitCode'])