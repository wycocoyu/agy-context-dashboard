"""Dependency-free Antigravity Dashboard installer, switch, uninstaller and packager."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
from urllib.parse import urlparse
import zipfile
from functools import wraps

_INITIAL_SOURCE_LEXICAL = Path(__file__).expanduser().absolute().parent
_INITIAL_SOURCE_RESOLVED = Path(__file__).resolve().parent
SOURCE = _INITIAL_SOURCE_RESOLVED


def _load_local_module(name, path):
    prev = sys.dont_write_bytecode
    sys.dont_write_bytecode = True
    try:
        spec = importlib.util.spec_from_file_location(name, path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module
    finally:
        sys.dont_write_bytecode = prev


_paths_module = _load_local_module('pulse_paths', SOURCE / 'compat' / 'platform_paths.py')
_paths = _paths_module.platform_paths()
HOME = _paths['home']
LOCAL = _paths['local']
PLUGIN = HOME / '.gemini' / 'config' / 'plugins' / 'antigravity-pulse'
CONFIG = HOME / '.gemini' / 'config' / 'config.json'
SETTINGS = _paths['settings']
APP = _paths['app']
BACKUPS = _paths['backups']
RUNTIME_FILES = ('assets', 'compat', 'sidecars', 'skills', 'plugin.json')
DIST_FILES = ('plugin.json', 'assets', 'sidecars', 'compat', 'skills', 'cli', 'ide', 'manage.py', 'install.ps1',
              'uninstall.ps1', 'install.sh', 'uninstall.sh', 'README.md', 'LICENSE', 'CHANGELOG.md', 'COMPATIBILITY.md', 'docs', 'package.json',
              '.gitignore', '.gitattributes', '.github', 'tests', 'tools', 'GITHUB_RELEASE.md', 'README.en.md')
DIST_EXCLUDED = ('docs/assets',)
LEGACY_UPDATE_COMPATIBILITY_ENTRIES = {'skills/agy-handoff/SKILL.md': b''}
IGNORED = {'__pycache__', '.data', 'node_modules', '.git', 'dist', 'data', 'history-v1', 'usage-v1', 'sdk'}
INSTALL_PRESERVED = {'.data', 'node_modules', 'data', 'history-v1', 'usage-v1', 'sdk'}


def _is_preserved_runtime_entry(name):
    return name in INSTALL_PRESERVED or name.endswith('.log')


def _prune_removed_runtime_dir(target):
    keep = False
    for entry in list(target.iterdir()):
        if _is_preserved_runtime_entry(entry.name):
            keep = True
        elif entry.is_symlink() or not entry.is_dir():
            entry.unlink()
        elif _prune_removed_runtime_dir(entry):
            keep = True
    if not keep:
        target.rmdir()
    return keep


def _prune_stale_runtime_dir(source, target):
    if not target.is_dir() or target.is_symlink():
        return
    for entry in list(target.iterdir()):
        name = entry.name
        if _is_preserved_runtime_entry(name):
            continue
        src_entry = source / name
        if not src_entry.exists():
            if entry.is_symlink() or not entry.is_dir():
                entry.unlink()
            else:
                _prune_removed_runtime_dir(entry)
        elif entry.is_dir() and not entry.is_symlink() and src_entry.is_dir():
            _prune_stale_runtime_dir(src_entry, entry)


MIXED_SOURCE_MARKERS = ('manage.py', '.git', 'install.ps1', 'install.sh')
RESERVED_PLUGIN_ENTRIES = frozenset({
    '.antigravity-pulse-update-transaction',
    '.antigravity-pulse-update-backups',
    '.antigravity-pulse-update.lock',
})


def _python_cmd():
    return 'python' if sys.platform == 'win32' else 'python3'


def _load_update_lock():
    return _load_local_module('pulse_update_lock', SOURCE / 'compat' / 'update-lock.py')


def _containment_relation(candidate, root):
    cand_path = Path(candidate)
    root_path = Path(root)
    cand_norm = Path(os.path.normcase(str(cand_path)))
    root_norm = Path(os.path.normcase(str(root_path)))
    if cand_norm == root_norm:
        return 'equal'
    if cand_norm.is_relative_to(root_norm):
        return 'descendant'
    try:
        root_stat = root_path.stat()
    except OSError:
        return None
    try:
        if os.path.samestat(cand_path.stat(), root_stat):
            return 'equal'
    except OSError:
        pass
    for ancestor in cand_path.parents:
        try:
            if os.path.samestat(ancestor.stat(), root_stat):
                return 'descendant'
        except OSError:
            continue
    return None


def _path_within(candidate, root):
    return _containment_relation(candidate, root) is not None


def _source_candidates():
    source_abs = Path(SOURCE).expanduser().absolute()
    candidates = [source_abs]
    try:
        resolved = source_abs.resolve()
        if resolved not in candidates:
            candidates.append(resolved)
    except OSError:
        pass
    if source_abs == _INITIAL_SOURCE_RESOLVED and _INITIAL_SOURCE_LEXICAL not in candidates:
        candidates.insert(0, _INITIAL_SOURCE_LEXICAL)
    return candidates


def _plugins_roots():
    lexical = PLUGIN.parent.expanduser().absolute()
    roots = [lexical]
    if lexical.exists():
        try:
            resolved = lexical.resolve()
            if resolved not in roots:
                roots.append(resolved)
        except OSError:
            pass
    return roots


def _validate_source_outside_plugins():
    plugins_roots = _plugins_roots()
    py = _python_cmd()
    for candidate in _source_candidates():
        for root in plugins_roots:
            relation = _containment_relation(candidate, root)
            if relation == 'equal':
                raise RuntimeError(
                    f'Source or archive files were placed directly inside the shared Antigravity plugins root '
                    f'({PLUGIN.parent}). Do NOT move or delete {PLUGIN.parent} as a whole—keep other installed '
                    f'plugins in place, extract or clone a fresh copy into a standalone folder outside '
                    f'{PLUGIN.parent} (for example ~/src/agy-context-dashboard), remove only this project\'s '
                    f'misplaced files from {PLUGIN.parent}, and run `{py} manage.py install` from the standalone folder.'
                )
            if relation == 'descendant':
                raise RuntimeError(
                    f'Source or extracted directory ({candidate}) must not live inside the Antigravity plugins directory '
                    f'({PLUGIN.parent}). Quit Antigravity, move the entire folder outside {PLUGIN.parent} '
                    f'(for example ~/src/agy-context-dashboard), and run `{py} manage.py install` from there.'
                )


def _has_mixed_source_markers(directory):
    if not directory.exists():
        return False
    if any((directory / marker).exists() for marker in MIXED_SOURCE_MARKERS):
        return True
    runtime_set = set(RUNTIME_FILES)
    try:
        with os.scandir(directory) as entries:
            children = list(entries)
    except OSError:
        return True
    child_markers = (*MIXED_SOURCE_MARKERS, 'plugin.json')
    for child in children:
        if child.name in runtime_set:
            continue
        child_path = directory / child.name
        try:
            if not child.is_dir(follow_symlinks=False):
                continue
        except OSError:
            return True
        if any((child_path / marker).exists() for marker in child_markers):
            return True
        walk_error = False
        def _on_walk_error(_err):
            nonlocal walk_error
            walk_error = True
        visited = 0
        for _root_dir, dirs, files in os.walk(child_path, followlinks=False, onerror=_on_walk_error):
            if walk_error or any(m in files or m in dirs for m in child_markers):
                return True
            visited += 1
            if visited >= 64:
                return True
        if walk_error:
            return True
    return False


def _ensure_clean_canonical_target(action):
    if _has_mixed_source_markers(PLUGIN) or (PLUGIN.exists() and any(_path_within(c, PLUGIN) for c in _source_candidates())):
        py = _python_cmd()
        next_cmd = 'uninstall' if action == 'uninstall' else 'install'
        raise RuntimeError(
            f'Plugin directory ({PLUGIN}) contains repository or archive source files (such as manage.py or .git); '
            f'refusing to {action} over a source directory. Fully quit Antigravity, move {PLUGIN} intact to a '
            f'standalone folder outside {PLUGIN.parent}, and run `{py} manage.py {next_cmd}` from there.'
        )


def _is_canonical_plugin_entry(entry, plugins_dir, lock_mod, canonical_lstat):
    if entry.name == PLUGIN.name or (os.name == 'nt' and entry.name.lower() == PLUGIN.name.lower()):
        return True
    if canonical_lstat is None:
        return False
    entry_path = plugins_dir / entry.name
    if lock_mod.linked(entry_path) or lock_mod.linked(PLUGIN):
        return False
    try:
        return os.path.samestat(entry.stat(follow_symlinks=False), canonical_lstat)
    except OSError:
        return False


def _scan_plugin_conflicts(strict=False):
    plugins_dir = PLUGIN.parent
    if not plugins_dir.exists() and not plugins_dir.is_symlink():
        return [], []
    lock_mod = _load_update_lock()
    try:
        canonical_lstat = PLUGIN.lstat()
    except OSError:
        canonical_lstat = None
    conflicts, warnings = [], []
    try:
        with os.scandir(plugins_dir) as entries:
            items = list(entries)
    except OSError as error:
        if strict:
            raise RuntimeError(f'Cannot inspect plugins directory ({plugins_dir}): {error}') from error
        return [], [f'{plugins_dir}: {error}']
    for entry in items:
        if entry.name in RESERVED_PLUGIN_ENTRIES or _is_canonical_plugin_entry(entry, plugins_dir, lock_mod, canonical_lstat):
            continue
        entry_path = plugins_dir / entry.name
        try:
            if not entry.is_dir(follow_symlinks=True):
                continue
        except PermissionError as error:
            warnings.append(f'{entry_path}: {error}')
            continue
        except OSError:
            continue
        manifest = entry_path / 'plugin.json'
        try:
            info = manifest.lstat()
        except FileNotFoundError:
            continue
        except PermissionError as error:
            warnings.append(f'{manifest}: {error}')
            continue
        except OSError:
            continue
        if not (info.st_mode & 0o170000 == 0o100000) or info.st_size > 65536:
            continue
        try:
            payload = json.loads(manifest.read_text(encoding='utf-8-sig'))
        except PermissionError as error:
            warnings.append(f'{manifest}: {error}')
            continue
        except (OSError, ValueError):
            continue
        if isinstance(payload, dict) and payload.get('name') == 'antigravity-pulse':
            conflicts.append(str(entry_path))
    conflicts = sorted(conflicts)
    warnings = sorted(warnings)
    if strict and not conflicts and warnings:
        raise RuntimeError(
            'Cannot verify plugin directory state because one or more entries could not be read: '
            + '; '.join(warnings)
        )
    return conflicts, warnings


def _reject_conflicting_plugins(action):
    conflicts, _ = _scan_plugin_conflicts(strict=True)
    if conflicts:
        joined = ', '.join(conflicts)
        raise RuntimeError(
            f'Duplicate plugin directory declaring "antigravity-pulse" found under {PLUGIN.parent}: {joined}. '
            f'Refusing to {action} while a shadow copy can override {PLUGIN}. '
            f'Quit Antigravity, move any source/extracted folder outside {PLUGIN.parent} (or remove duplicate copies), then retry.'
        )


def lifecycle_operation(function):
    @wraps(function)
    def locked(*args, **kwargs):
        module = _load_update_lock()
        with module.lifecycle_lock(PLUGIN):
            transaction = PLUGIN.parent / '.antigravity-pulse-update-transaction'
            if (transaction / 'journal.json').exists():
                raise RuntimeError('An interrupted update requires recovery. Run the saved recover.py helper before installing or uninstalling.')
            return function(*args, **kwargs)
    return locked

def json_read(file, default=None):
    if not file.exists():
        return {} if default is None else default
    return json.loads(file.read_text(encoding='utf-8-sig'))

def atomic_json(file, value):
    file.parent.mkdir(parents=True, exist_ok=True)
    temporary = file.with_name(file.name + '.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    os.replace(temporary, file)

def _same_directory(first, second):
    if first == second:
        return True
    try:
        return os.path.samestat(Path(first).stat(), Path(second).stat())
    except OSError:
        return False


def own_plugin():
    lock_mod = _load_update_lock()
    if lock_mod.linked(PLUGIN) or (PLUGIN.exists() and not _same_directory(PLUGIN.resolve().parent, PLUGIN.parent.resolve())):
        raise RuntimeError('Plugin destination must be a regular directory inside the customization root.')
    if PLUGIN.exists() and json_read(PLUGIN / 'plugin.json').get('name') != 'antigravity-pulse':
        raise RuntimeError('Destination is not an Antigravity Dashboard installation; refusing to overwrite it.')

def adapter():
    module = _load_local_module('pulse_adapter', SOURCE / 'compat' / 'patch-loader.py')
    module.APP = APP
    module.BACKUPS = BACKUPS
    return module

def original_for_current(current):
    digest = hashlib.sha256(current).hexdigest()
    if not BACKUPS.exists():
        return None
    for directory in sorted(BACKUPS.iterdir(), reverse=True):
        note = json_read(directory / 'patch.json')
        if note.get('patchedSha256') == digest:
            original = (directory / 'app.asar').read_bytes()
            if hashlib.sha256(original).hexdigest() != note.get('originalSha256'):
                raise RuntimeError('Original application backup failed its integrity check.')
            return original
    return None

def _write_enabled_state(enabled):
    if not (PLUGIN / 'plugin.json').exists():
        raise RuntimeError('Install Antigravity Dashboard before changing its state.')
    config = json_read(CONFIG)
    entry = config.setdefault('plugins', {}).setdefault('antigravity-pulse', {})
    entry['enabled'] = bool(enabled)
    atomic_json(CONFIG, config)
    settings = json_read(SETTINGS)
    settings['enabled'] = bool(enabled)
    atomic_json(SETTINGS, settings)
    print('Antigravity Dashboard enabled.' if enabled else 'Antigravity Dashboard disabled; the toolbar hides on its next poll.')


def _apply_enabled(enabled):
    own_plugin()
    _write_enabled_state(enabled)


def set_enabled(enabled, _source_checked=False):
    if enabled and not _source_checked:
        _validate_source_outside_plugins()
    own_plugin()
    if enabled:
        _ensure_clean_canonical_target('enable')
        _reject_conflicting_plugins('enable')
    _write_enabled_state(enabled)


@lifecycle_operation
def _enable_locked():
    return set_enabled(True, _source_checked=True)


def enable():
    _validate_source_outside_plugins()
    return _enable_locked()


@lifecycle_operation
def disable():
    return set_enabled(False)

def remove_verified_legacy_adapter():
    if not APP.is_file():
        return
    current = APP.read_bytes()
    original = original_for_current(current)
    if original is not None:
        APP.write_bytes(original)
        if APP.read_bytes() != original:
            raise RuntimeError('Legacy adapter restoration verification failed.')
        print('Restored the exact verified legacy archive; future updates need no archive patches.')
    elif b'// AG_PULSE_INLINE_V1' in current:
        raise RuntimeError('The legacy adapter has unknown app changes; refusing to overwrite them. Inspect its backup first.')


def cli_lifecycle():
    return _load_local_module('pulse_cli_lifecycle', SOURCE / 'cli' / 'lifecycle.py')


def cli_languages():
    # Partial source copies carry no CLI module; CLI actions validate the choice later.
    return cli_lifecycle().LANGUAGES if (SOURCE / 'cli' / 'lifecycle.py').is_file() else None


def launch_config():
    return _load_local_module('pulse_launch_config', SOURCE / 'compat' / 'launch_config.py')


def desktop_launcher():
    return _load_local_module('pulse_desktop_launcher', SOURCE / 'compat' / 'desktop_launcher.py')


def sidecar_runtime():
    return _load_local_module('pulse_sidecar_runtime', SOURCE / 'compat' / 'sidecar_runtime.py')


def _current_profile():
    if os.environ.get('AG_PULSE_PROFILE'):
        return Path(os.environ['AG_PULSE_PROFILE']).expanduser()
    saved_profile = json_read(SETTINGS).get('profile')
    if isinstance(saved_profile, str) and saved_profile.strip():
        return Path(saved_profile.strip()).expanduser()
    if HOME == _paths['home'] and LOCAL == _paths['local']:
        return _paths['profile']
    return _paths_module.platform_paths(home=HOME, env={})['profile']


def _sidecar_data_dir():
    override = os.environ.get('ANTIGRAVITY_EXECUTABLE_DATA_DIR', '').strip()
    if HOME == _paths['home'] and override:
        return Path(override).expanduser()
    return HOME / '.gemini' / 'antigravity' / 'sidecar_data' / 'antigravity-pulse' / 'panel' / 'data'


def _is_sidecar_process(pid):
    try:
        if sys.platform == 'win32':
            result = subprocess.run(
                ['powershell', '-NoProfile', '-Command',
                 f"(Get-CimInstance Win32_Process -Filter 'ProcessId={int(pid)}').CommandLine"],
                capture_output=True, text=True, timeout=3, check=False,
            )
            cmdline = result.stdout or ''
            return result.returncode == 0 and 'main.mjs' in cmdline
        result = subprocess.run(
            ['ps', '-ww', '-p', str(int(pid)), '-o', 'command='],
            capture_output=True, text=True, timeout=2, check=False,
        )
        cmdline = result.stdout or ''
        lower = cmdline.lower()
        return (
            result.returncode == 0
            and 'main.mjs' in cmdline
            and ('sidecar_sdk' in cmdline or 'antigravity' in lower or 'node' in lower)
        )
    except (OSError, subprocess.SubprocessError, ValueError):
        return False


def restart_active_sidecar():
    marker = _sidecar_data_dir() / 'active-sidecar.json'
    try:
        record = json.loads(marker.read_text(encoding='utf-8-sig'))
        pid = int(record.get('pid') or 0)
    except Exception:
        return False
    if pid <= 0 or pid == os.getpid() or not _is_sidecar_process(pid):
        return False
    try:
        os.kill(pid, signal.SIGTERM)
        return True
    except OSError:
        return False


def _install_locked(panel_only=False, legacy_loader=False, with_cli=False, node=None, language=None, with_launcher=False, remote_bridge_port=None, hide_claude=False, show_model=False, reset_time=None):
    own_plugin()
    _ensure_clean_canonical_target('install')
    _reject_conflicting_plugins('install')
    config = json_read(CONFIG)
    if not isinstance(config, dict) or not isinstance(config.get('plugins', {}), dict):
        raise RuntimeError('Existing customization configuration has an incompatible shape.')
    if not panel_only or with_launcher:
        if not APP.is_file():
            raise RuntimeError('Antigravity desktop app not found. Use --app-path /path/to/resources/app.asar for a custom installation. See COMPATIBILITY.md.')
    if legacy_loader:
        if sys.platform != 'win32':
            raise RuntimeError('The historical app.asar loader is Windows-only. Use the default runtime adapter.')
        module = adapter()
        module.build(module.unpatched_original(APP.read_bytes()))
    elif not panel_only:
        remove_verified_legacy_adapter()
    PLUGIN.mkdir(parents=True, exist_ok=True)
    sr = sidecar_runtime()
    installed_sidecar = PLUGIN / 'sidecars' / 'panel' / 'sidecar.json'
    existing_sidecar = sr.read_sidecar_config(installed_sidecar)
    for name in RUNTIME_FILES:
        source, target = SOURCE / name, PLUGIN / name
        if not source.exists() or source.resolve() == target.resolve():
            continue
        if source.is_dir():
            shutil.copytree(source, target, dirs_exist_ok=True,
                            ignore=shutil.ignore_patterns('__pycache__', '*.pyc', '*.log', '.data', 'node_modules', 'data', 'history-v1', 'usage-v1', 'sdk'))
            _prune_stale_runtime_dir(source, target)
        else:
            shutil.copy2(source, target)
    source_sidecar = SOURCE / 'sidecars' / 'panel' / 'sidecar.json'
    sidecar_result = {'patched': False, 'warning': None}
    if installed_sidecar.is_file() and (not source_sidecar.exists() or source_sidecar.resolve() != installed_sidecar.resolve()):
        sidecar_result = sr.adapt_sidecar_file(
            installed_sidecar,
            existing_config=existing_sidecar,
            home=HOME,
            target=PLUGIN,
            app_path=APP if APP.is_file() else None,
            preferred_node=node,
        )
    if sidecar_result.get('patched'):
        encoding = getattr(sys.stdout, 'encoding', None) or 'utf-8'
        safe_cmd = str(sidecar_result['command']).encode(encoding, errors='backslashreplace').decode(encoding)
        print(f"Configured installed sidecar runtime ({sidecar_result['reason']}): {safe_cmd}")
    elif sidecar_result.get('warning'):
        print(f"Warning: {sidecar_result['warning']}", file=sys.stderr)
    if legacy_loader:
        subprocess.run([sys.executable, str(SOURCE / 'compat' / 'patch-loader.py'), '--apply'], check=True,
                       env={**os.environ, 'AG_PULSE_APP_ASAR': str(APP)})
    settings = json_read(SETTINGS)
    settings.update({'inline': not panel_only, 'mode': 'legacy' if legacy_loader else 'runtime'})
    if APP.is_file():
        settings['appResources'] = str(APP.parent)
    if os.environ.get('AG_PULSE_PROFILE'):
        settings['profile'] = str(_paths['profile'])
    if remote_bridge_port is not None:
        settings['remoteBridgePort'] = _validate_bridge_port(remote_bridge_port)
    lc = launch_config()
    launch_result = {'configured': False, 'supported': False, 'entrypoints': []}
    if not panel_only and not legacy_loader:
        launch_result, managed = lc.configure_desktop_launch(home=HOME, local=LOCAL, managed=settings.get('managedLaunch'))
    else:
        managed = lc.remove_desktop_launch(home=HOME, local=LOCAL, managed=settings.get('managedLaunch'))
    if managed:
        settings['managedLaunch'] = managed
    else:
        settings.pop('managedLaunch', None)
    atomic_json(SETTINGS, settings)
    _apply_enabled(True)
    if not legacy_loader and restart_active_sidecar():
        print('Restarted active plugin sidecar so updated UI/runtime code takes effect immediately.')
    host = lc.inspect_host_archive(APP)
    print('Installed:', PLUGIN)
    if not panel_only and not legacy_loader and launch_result['configured']:
        print('Configured Antigravity launch entry points with loopback debugging flags:', ', '.join(launch_result['entrypoints']))
        print('Fully quit and reopen Antigravity from your shortcut/launcher to start the plugin runtime. App updates no longer overwrite the inline adapter.')
    elif not panel_only and not legacy_loader and host['requiresDebugFlag']:
        print('Note: Antigravity', host['version'] or '2.33+', 'requires --remote-debugging-port=0 --remote-debugging-address=127.0.0.1 for the inline widget.')
        py = _python_cmd()
        print(f'Auto-relaunch recovery is enabled by default for inline installs, or run `{py} manage.py install-launcher` / `{py} manage.py launch`.')
    else:
        print('Fully quit and reopen Antigravity to start the plugin runtime. App updates no longer overwrite the inline adapter.')
    if with_cli:
        cli_lifecycle().install(SOURCE, HOME, node, language, hide_claude=hide_claude, show_model=show_model, reset_time=reset_time)
    else:
        try:
            cli_state = cli_lifecycle().inspect_status(HOME, SOURCE)
        except Exception:
            cli_state = None
        if cli_state and cli_state.get('stale'):
            current_ver = cli_state.get('version') or 'legacy/unknown'
            py = _python_cmd()
            print(
                f"Note: installed CLI status line ({current_ver}) differs from source ({cli_state['sourceVersion']}). "
                f"Run '{py} manage.py install-cli' (or pass --with-cli) to update it."
            )
    if with_launcher:
        launcher_result = desktop_launcher().install_launcher(HOME, LOCAL, APP)
        print('Desktop debug launcher installed:', launcher_result['path'])


def install(panel_only=False, legacy_loader=False, with_cli=False, node=None, language=None, with_launcher=False, remote_bridge_port=None, hide_claude=False, show_model=False, reset_time=None):
    _validate_source_outside_plugins()
    return lifecycle_operation(_install_locked)(
        panel_only=panel_only, legacy_loader=legacy_loader, with_cli=with_cli, node=node,
        language=language, with_launcher=with_launcher, remote_bridge_port=remote_bridge_port,
        hide_claude=hide_claude, show_model=show_model, reset_time=reset_time,
    )


def _normalize_remote_host(raw, allow_wildcard=False):
    if not isinstance(raw, str):
        raise ValueError('Remote SSH host must be a string.')
    text = raw.strip()
    if allow_wildcard and text == '*':
        return '*'
    text = re.sub(r'^ssh:\s*', '', text, flags=re.IGNORECASE).strip()
    if not text or len(text) > 160 or not re.fullmatch(r'[A-Za-z0-9._:@\[\]-]+', text):
        raise ValueError(f'Invalid remote SSH host identifier: {raw!r}')
    return text


def _validate_bridge_port(raw):
    try:
        port = int(str(raw).strip())
    except (TypeError, ValueError) as exc:
        raise ValueError(f'Invalid remote bridge port: {raw!r}') from exc
    if not (1024 <= port <= 65535):
        raise ValueError('Remote bridge port must be between 1024 and 65535.')
    return port


def _normalize_loopback_endpoint(raw):
    text = str(raw).strip()
    if not text or len(text) > 128:
        raise ValueError(f'Invalid loopback endpoint: {raw!r}')
    if text.isdigit():
        port = int(text)
        if not (1 <= port <= 65535):
            raise ValueError(f'Invalid loopback port: {raw!r}')
        return f'http://127.0.0.1:{port}'
    candidate = text if re.match(r'^https?://', text, re.IGNORECASE) else f'http://{text}'
    parsed = urlparse(candidate)
    if parsed.scheme != 'http' or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError(f'Remote endpoint must be a plain loopback http:// URL: {raw!r}')
    if parsed.path not in ('', '/'):
        raise ValueError(f'Remote endpoint must not include a path: {raw!r}')
    if (parsed.hostname or '').lower() not in ('127.0.0.1', 'localhost'):
        raise ValueError(f'Remote endpoint host must be 127.0.0.1 or localhost: {raw!r}')
    if not parsed.port or not (1 <= parsed.port <= 65535):
        raise ValueError(f'Remote endpoint must include a valid port: {raw!r}')
    return f'http://127.0.0.1:{parsed.port}'


def set_remote_bridge(port=None):
    settings = json_read(SETTINGS)
    if port is None:
        settings.pop('remoteBridgePort', None)
        atomic_json(SETTINGS, settings)
        print('Remote SSH loopback bridge disabled.')
        return None
    valid = _validate_bridge_port(port)
    settings['remoteBridgePort'] = valid
    atomic_json(SETTINGS, settings)
    print(f'Remote SSH loopback bridge configured on 127.0.0.1:{valid}. Restart the Antigravity sidecar to apply.')
    return valid


def set_remote_endpoint(host, endpoint):
    clean_host = _normalize_remote_host(host, allow_wildcard=True)
    clean_endpoint = _normalize_loopback_endpoint(endpoint)
    settings = json_read(SETTINGS)
    endpoints = settings.get('remoteEndpoints')
    if not isinstance(endpoints, dict):
        endpoints = {}
    endpoints[clean_host] = clean_endpoint
    settings['remoteEndpoints'] = endpoints
    atomic_json(SETTINGS, settings)
    print(f'Mapped remote SSH host {clean_host} -> {clean_endpoint}')
    return clean_host, clean_endpoint


def remove_remote_endpoint(host):
    clean_host = _normalize_remote_host(host, allow_wildcard=True)
    settings = json_read(SETTINGS)
    endpoints = settings.get('remoteEndpoints')
    if not isinstance(endpoints, dict):
        print(f'Remote SSH endpoint not configured: {clean_host}')
        return False
    removed = False
    for key in list(endpoints.keys()):
        norm = '*' if key.strip() == '*' else re.sub(r'^ssh:\s*', '', key.strip(), flags=re.IGNORECASE).strip()
        if norm.lower() == clean_host.lower():
            endpoints.pop(key, None)
            removed = True
    if endpoints:
        settings['remoteEndpoints'] = endpoints
    else:
        settings.pop('remoteEndpoints', None)
    atomic_json(SETTINGS, settings)
    print(f'Removed remote SSH endpoint: {clean_host}' if removed else f'Remote SSH endpoint not configured: {clean_host}')
    return removed


def install_launcher():
    if not APP.is_file():
        raise RuntimeError('Antigravity desktop app not found. Use --app-path /path/to/resources/app.asar for a custom installation. See COMPATIBILITY.md.')
    result = desktop_launcher().install_launcher(HOME, LOCAL, APP)
    print('Desktop debug launcher installed:', result['path'])
    return result


def uninstall_launcher():
    result = desktop_launcher().uninstall_launcher(HOME, LOCAL)
    if result['removed']:
        print('Desktop debug launcher removed:', result['path'])
    else:
        print('Desktop debug launcher is not installed.')
    return result


def menu_patch_module():
    module = _load_local_module('pulse_menu_patch', SOURCE / 'compat' / 'menu_patch.py')
    module.APP = APP
    module.BACKUPS = BACKUPS
    return module


def host_menu_patch(apply=False, restore=None):
    """Apply, verify, or restore the native context-menu localization patch."""
    if not APP.is_file():
        raise RuntimeError('Antigravity desktop app not found. Use --app-path /path/to/resources/app.asar for a custom installation. See COMPATIBILITY.md.')
    module = menu_patch_module()
    if restore is not None:
        module.restore_backup(Path(restore).expanduser().resolve(), app=APP)
        print('Original Antigravity archive restored. Fully quit and reopen Antigravity.')
        return
    menu_map = module.load_menu_map()
    if not apply:
        current = APP.read_bytes()
        original = module.unpatched_original(current, module.BACKUPS)
        module.build(original, menu_map)
        print(f'Validated: menu translation injection, offsets, and SHA256 integrity. Entries: {len(menu_map)}')
        state = 'already applied' if module.is_already_current(current) else 'not applied'
        print(f'Menu localization patch state: {state}. Dry run only; pass --apply to install.')
        return
    state, backup = module.apply_patch(app=APP, backups=module.BACKUPS, menu_map=menu_map)
    if state == 'current':
        print('Antigravity menu localization is already current.')
        return
    print('Menu localization installed. Fully quit and reopen Antigravity to activate.')
    print('Original archive backup:', backup)


def launch(workspace=None, exe=None, relaunch=False, extra_args=(), spawn=None):
    if workspace is None and exe is None and spawn is None:
        if not APP.is_file():
            raise RuntimeError('Antigravity desktop app not found. Use --app-path /path/to/resources/app.asar for a custom installation. See COMPATIBILITY.md.')
        result = desktop_launcher().launch_desktop(APP, relaunch=relaunch, extra_args=extra_args)
        print('Launched Antigravity with debug port enabled:', result['executable'])
        return result
    if relaunch:
        if not APP.is_file():
            raise RuntimeError('Antigravity desktop app not found. Use --app-path /path/to/resources/app.asar for a custom installation. See COMPATIBILITY.md.')
        tail = [*extra_args]
        if workspace is not None:
            tail.append(str(Path(workspace).expanduser().resolve()))
        result = desktop_launcher().launch_desktop(APP, relaunch=True, extra_args=tail)
        print('Launched Antigravity with debug port enabled:', result['executable'])
        return result
    lc = launch_config()
    if exe is not None:
        executable = Path(exe).expanduser().resolve()
        if not executable.is_file():
            raise RuntimeError(f'Antigravity desktop executable not found: {executable}')
    else:
        executable = lc.desktop_executable(APP)
        if executable is None or not executable.is_file():
            raise RuntimeError('Antigravity desktop app not found. Use --exe /path/to/Antigravity or --app-path /path/to/resources/app.asar.')
    env = dict(os.environ)
    env.pop('ELECTRON_RUN_AS_NODE', None)
    args = [str(executable), *lc.DEBUG_ARGS, *extra_args]
    if workspace is not None:
        args.append(str(Path(workspace).expanduser().resolve()))
    options = dict(env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if sys.platform == 'win32':
        options['creationflags'] = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
    else:
        options['start_new_session'] = True
    process = (spawn or subprocess.Popen)(args, **options)
    print('Launched Antigravity with loopback debugging flags:', executable)
    return process

@lifecycle_operation
def uninstall():
    own_plugin()
    _ensure_clean_canonical_target('uninstall')
    remaining_shadows, _ = _scan_plugin_conflicts(strict=False)
    # Restore before deleting the runtime. An unknown archive is never overwritten.
    if APP.exists():
        module = adapter()
        current = APP.read_bytes()
        original = original_for_current(current)
        if original is not None:
            APP.write_bytes(original)
            if APP.read_bytes() != original:
                raise RuntimeError('Restored application verification failed.')
            print('Original Antigravity archive restored.')
        elif b'// AG_PULSE_INLINE_V1' in current:
            header, base = module.archive(current)
            entry = header['files']['dist']['files']['preload.js']
            preload = current[base + int(entry['offset']):base + int(entry['offset']) + entry['size']]
            if module.MARKER.encode() in preload:
                raise RuntimeError('Application changed since patching. Inspect the backup before uninstalling.')
    settings = json_read(SETTINGS)
    lc = launch_config()
    try:
        managed = lc.remove_desktop_launch(home=HOME, local=LOCAL, managed=settings.get('managedLaunch'))
    except (OSError, subprocess.CalledProcessError) as error:
        print(f'Warning: could not revert launch entry points ({error})', file=sys.stderr)
        managed = {}
    if PLUGIN.exists():
        _apply_enabled(False)
        settings = json_read(SETTINGS)
        settings['enabled'] = False
        if managed:
            settings['managedLaunch'] = managed
        else:
            settings.pop('managedLaunch', None)
        atomic_json(SETTINGS, settings)
        resolved = PLUGIN.resolve()
        expected_parent = PLUGIN.parent.resolve()
        if _load_update_lock().linked(PLUGIN) or not _same_directory(resolved.parent, expected_parent) or resolved.name.lower() != 'antigravity-pulse':
            raise RuntimeError('Plugin target is outside the expected directory; refusing to delete it.')
        shutil.rmtree(resolved)
    else:
        settings['enabled'] = False
        if managed:
            settings['managedLaunch'] = managed
        else:
            settings.pop('managedLaunch', None)
        atomic_json(SETTINGS, settings)
    launcher_mod = desktop_launcher()
    if launcher_mod.inspect_launcher(HOME, LOCAL)['installed']:
        launcher_result = launcher_mod.uninstall_launcher(HOME, LOCAL)
        print('Desktop debug launcher removed:', launcher_result['path'])
    print('Antigravity Dashboard removed. Backups and diagnostic logs are retained for recovery.')
    if remaining_shadows:
        print(
            'Note: duplicate plugin directory entry still present under '
            f'{PLUGIN.parent} and not deleted automatically: ' + ', '.join(remaining_shadows)
            + '. Move or remove it manually before reopening Antigravity so the host does not reload a shadow copy.'
        )
    print('Fully quit and reopen Antigravity to unload the UI adapter.')

def status():
    installed = (PLUGIN / 'plugin.json').is_file()
    enabled = installed and json_read(CONFIG).get('plugins', {}).get('antigravity-pulse', {}).get('enabled', True)
    mixed_source = _has_mixed_source_markers(PLUGIN)
    conflicts, scan_warnings = _scan_plugin_conflicts(strict=False)
    health_file = _sidecar_data_dir() / 'integration-state.json'
    lc = launch_config()
    host = lc.inspect_host_archive(APP)
    try:
        cli_state = cli_lifecycle().inspect_status(HOME, SOURCE)
    except Exception as error:
        cli_state = {'error': str(error)}
    debug_port_available = (_current_profile() / 'DevToolsActivePort').is_file()
    try:
        launcher_state = desktop_launcher().inspect_launcher(HOME, LOCAL)
    except Exception as error:
        launcher_state = {'error': str(error)}
    saved_settings = json_read(SETTINGS)
    payload = {
        'installed': installed,
        'enabled': bool(enabled),
        'pluginDirectory': str(PLUGIN),
        'conflictingPluginDirectories': conflicts,
        'mixedSourceInPluginDirectory': mixed_source,
        'integrationMode': saved_settings.get('mode', 'legacy'),
        'hostVersion': host['version'],
        'hostRequiresDebugFlag': host['requiresDebugFlag'],
        'launchConfiguration': lc.inspect_desktop_launch(home=HOME, local=LOCAL),
        'inlineIntegration': json_read(health_file, None),
        'toolbarAdapterRecoverable': APP.exists() and original_for_current(APP.read_bytes()) is not None,
        'debugPortAvailable': debug_port_available,
        'launcher': launcher_state,
        'remoteEndpoints': saved_settings.get('remoteEndpoints') or {},
        'remoteBridgePort': saved_settings.get('remoteBridgePort'),
        'cli': cli_state,
    }
    if scan_warnings:
        payload['pluginScanWarnings'] = scan_warnings
    if conflicts or mixed_source:
        py = _python_cmd()
        hints = []
        if mixed_source:
            hints.append(
                f'{PLUGIN} contains source/archive files; quit Antigravity and move that folder intact outside {PLUGIN.parent}.'
            )
        if conflicts:
            hints.append(
                f'Move or remove duplicate plugin folder(s) under {PLUGIN.parent}: {", ".join(conflicts)}.'
            )
        hints.append(f'Then run `{py} manage.py install` from your external source folder and fully restart Antigravity.')
        payload['pluginConflictHint'] = ' '.join(hints)
    if not debug_port_available:
        py = _python_cmd()
        payload['debugPortHint'] = (
            'Antigravity 2.33+ requires --remote-debugging-port=0 --remote-debugging-address=127.0.0.1 '
            f"for the inline toolbar. Run '{py} manage.py install-launcher' or '{py} manage.py launch --relaunch'."
        )
    print(json.dumps(payload, indent=2))

def doctor(scope=None, checks=None, as_json=False, strict=False, timeout=60, output=None, quiet=False,
           no_logs=False, color=None):
    module = _load_local_module('pulse_doctor', SOURCE / 'compat' / 'doctor.py')
    return module.doctor_main(platform=sys.platform, home=str(HOME), env=dict(os.environ), source=str(SOURCE),
                              scope=scope, checks=checks, as_json=as_json, strict=strict, timeout=timeout,
                              output=output, quiet=quiet, no_logs=no_logs, color=color)


def package(output=None):
    version = json_read(SOURCE / 'plugin.json')['version']
    output = Path(output) if output else SOURCE / 'dist' / f'antigrative-dashboard-{version}.zip'
    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as bundle:
        written = set()
        for name in DIST_FILES:
            path = SOURCE / name
            if not path.exists():
                raise RuntimeError(f'Required release file missing: {name}')
            files = sorted(path.rglob('*')) if path.is_dir() else [path]
            for file in files:
                if not file.is_file() or any(p in IGNORED for p in file.relative_to(SOURCE).parts):
                    continue
                if file.suffix in {'.log', '.pyc'}:
                    continue
                relative = file.relative_to(SOURCE).as_posix()
                if any(relative == excluded or relative.startswith(excluded + '/') for excluded in DIST_EXCLUDED):
                    continue
                written.add(relative)
                bundle.write(file, 'antigrative-dashboard/' + relative)
        for name, content in LEGACY_UPDATE_COMPATIBILITY_ENTRIES.items():
            if name not in written:
                bundle.writestr('antigrative-dashboard/' + name, content)
    digest = hashlib.sha256(output.read_bytes()).hexdigest()
    output.with_suffix('.zip.sha256').write_text(f'{digest}  {output.name}\n', encoding='utf-8')
    print('Package:', output)
    print('SHA256:', digest)

def main():
    global APP
    parser = argparse.ArgumentParser(description='Antigravity Dashboard lifecycle manager')
    sub = parser.add_subparsers(dest='action', required=True)
    p = sub.add_parser('install'); group = p.add_mutually_exclusive_group()
    group.add_argument('--panel-only', action='store_true')
    group.add_argument('--legacy-loader', action='store_true', help='Opt in to the old, version-specific app.asar adapter')
    p.add_argument('--app-path', type=Path, help='Path to the desktop app resources/app.asar for a custom installation')
    p.add_argument('--with-cli', action='store_true', help='Also install or sync the official CLI statusLine adapter')
    p.add_argument('--with-launcher', action='store_true', help='Also install a desktop debug-port launcher shortcut')
    p.add_argument('--remote-bridge-port', type=int, help='Enable optional loopback-only Remote SSH metrics bridge on 127.0.0.1:<port>')
    p.add_argument('--node', help='Node.js 20+ executable when installing the CLI adapter with --with-cli')
    p.add_argument('--language', choices=cli_languages(), help='Override shared desktop language choice when used with --with-cli')
    p.add_argument('--hide-claude', action='store_true', help='Hide the known Claude (3p) quota row when used with --with-cli')
    p.add_argument('--show-model', action='store_true', help='Show the active model name on the top line when used with --with-cli')
    p.add_argument('--reset-time', choices=('countdown', 'exact'), help='Show quota resets as a countdown (default) or an exact time when used with --with-cli')
    for action in ('enable', 'disable', 'uninstall'): sub.add_parser(action)
    p = sub.add_parser('set-remote-bridge', help='Enable or disable the optional 127.0.0.1 Remote SSH metrics bridge port')
    bg = p.add_mutually_exclusive_group(required=True)
    bg.add_argument('--port', type=int, help='Loopback port (1024-65535) for the remote sidecar bridge')
    bg.add_argument('--off', action='store_true', help='Disable the remote sidecar bridge')
    p = sub.add_parser('set-remote-endpoint', help='Map a Remote SSH host label (or "*") to a local SSH-forwarded loopback endpoint')
    p.add_argument('host', help='Remote SSH host label shown in the sidebar (e.g. user@host, alias, or "*")')
    p.add_argument('endpoint', help='Local forwarded loopback endpoint (e.g. 17891 or http://127.0.0.1:17891)')
    p = sub.add_parser('remove-remote-endpoint', help='Remove a Remote SSH host endpoint mapping')
    p.add_argument('host', help='Remote SSH host label (or "*") to remove')
    p = sub.add_parser('status')
    p.add_argument('--app-path', type=Path, help='Path to the desktop app resources/app.asar for a custom installation')
    p = sub.add_parser('doctor', help='Read-only health diagnostics with stable JSON output and exit codes')
    p.add_argument('--json', action='store_true', dest='as_json', help='Print one schema v1 JSON document and nothing else')
    p.add_argument('--scope', help='Comma separated scopes (core,desktop,cli,update,ide,release,dev) or all')
    p.add_argument('--check', action='append', help='Run only these check ids; repeatable and accepts commas')
    p.add_argument('--strict', action='store_true', help='Make warn rows count as failure for the exit code')
    p.add_argument('--timeout', type=float, default=60, help='Overall seconds budget (default 60)')
    p.add_argument('--output', help='Also write the JSON document to this path (the only file doctor writes)')
    p.add_argument('--quiet', action='store_true', help='Print only fail/warn rows and the summary')
    p.add_argument('--no-color', action='store_true', help='Disable ANSI foreground colors')
    p.add_argument('--no-logs', action='store_true', help='Skip the host log readability check entirely')
    p = sub.add_parser('install-launcher', help='Install a desktop launcher shortcut that enables the loopback debug port')
    p.add_argument('--app-path', type=Path, help='Path to the desktop app resources/app.asar for a custom installation')
    sub.add_parser('uninstall-launcher', help='Remove the desktop debug-port launcher shortcut')
    p = sub.add_parser('host-menu-patch', help='Translate the native conversation context menu inside the host app.asar (opt-in)')
    g = p.add_mutually_exclusive_group()
    g.add_argument('--apply', action='store_true', help='Write the patched archive after backing up the pristine original')
    g.add_argument('--restore', type=Path, help='Restore from a backup directory created by --apply')
    p.add_argument('--app-path', type=Path, help='Path to the desktop app resources/app.asar for a custom installation')
    p = sub.add_parser('launch', help='Launch Antigravity desktop with the loopback debug port enabled')
    p.add_argument('--relaunch', '--restart', action='store_true', help='Quit any running Antigravity instance before launching')
    p.add_argument('--exe', type=Path, help='Path to the Antigravity Desktop executable')
    p.add_argument('--workspace', type=Path, help='Optional workspace path to open')
    p.add_argument('--app-path', type=Path, help='Path to the desktop app resources/app.asar for a custom installation')
    p = sub.add_parser('install-cli', help='Install the official CLI statusLine adapter independently of desktop')
    p.add_argument('--node', help='Node.js 20+ executable (defaults to PATH)')
    p.add_argument('--language', choices=cli_languages(), help='Override shared desktop language choice')
    p.add_argument('--hide-claude', action='store_true', help='Hide the known Claude (3p) quota row')
    p.add_argument('--show-model', action='store_true', help='Show the active model name on the top line (useful on narrow terminals)')
    p.add_argument('--reset-time', choices=('countdown', 'exact'), help='Show quota resets as a countdown (default) or an exact time')
    for action in ('uninstall-cli', 'status-cli'): sub.add_parser(action)
    p = sub.add_parser('package'); p.add_argument('--output')
    args = parser.parse_args()
    if getattr(args, 'app_path', None):
        APP = args.app_path.expanduser().resolve()
    try:
        if args.action in ('install-cli', 'uninstall-cli', 'status-cli'):
            cli = cli_lifecycle()
            if args.action == 'install-cli': cli.install(SOURCE, HOME, args.node, args.language, hide_claude=args.hide_claude, show_model=args.show_model, reset_time=args.reset_time)
            elif args.action == 'uninstall-cli': cli.uninstall(HOME)
            else: cli.status(HOME, SOURCE)
            return 0
        if args.action == 'install':
            install(args.panel_only, args.legacy_loader, with_cli=args.with_cli, node=args.node,
                    language=args.language, with_launcher=args.with_launcher,
                    remote_bridge_port=args.remote_bridge_port,
                    hide_claude=args.hide_claude, show_model=args.show_model, reset_time=args.reset_time)
        elif args.action == 'set-remote-bridge': set_remote_bridge(None if args.off else args.port)
        elif args.action == 'set-remote-endpoint': set_remote_endpoint(args.host, args.endpoint)
        elif args.action == 'remove-remote-endpoint': remove_remote_endpoint(args.host)
        elif args.action == 'install-launcher': install_launcher()
        elif args.action == 'uninstall-launcher': uninstall_launcher()
        elif args.action == 'host-menu-patch': host_menu_patch(apply=args.apply, restore=args.restore)
        elif args.action == 'launch': launch(workspace=args.workspace, exe=args.exe, relaunch=args.relaunch)
        elif args.action == 'enable': enable()
        elif args.action == 'disable': disable()
        elif args.action == 'uninstall': uninstall()
        elif args.action == 'status': status()
        elif args.action == 'doctor':
            return doctor(scope=args.scope, checks=args.check, as_json=args.as_json, strict=args.strict,
                          timeout=args.timeout, output=args.output, quiet=args.quiet, no_logs=args.no_logs,
                          color=False if args.no_color else None)
        elif args.action == 'package': package(args.output)
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        print(f'Antigravity Dashboard: {error}', file=sys.stderr)
        return 1
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
