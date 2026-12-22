"""Reversible native context-menu localization patch for the Antigravity host.

The conversation context menu is a native Electron menu built in the main
process (dist/ipcHandlers.js), so renderer-side DOM localization can never
reach it. This module rewrites the menu template construction inside
app.asar so labels pass through a translation map before rendering.

--check validates the patch in memory without modifying the app.
--apply writes the patched archive after backing up the pristine original.
--restore BACKUP restores only if the current file matches that backup's patch.
"""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import struct
import sys
import importlib.util

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location('pulse_platform', HERE / 'platform_paths.py')
_platform = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_platform)
_paths = _platform.platform_paths()
APP = _paths['app']
BACKUPS = _paths['backups']

MENU_MARKER_START = '// AG_PULSE_MENU_I18N_V1_START'
MENU_MARKER_END = '// AG_PULSE_MENU_I18N_V1_END'
FOREIGN_MARKERS = ('__agyTranslateContextLabel__', '__AGY_CONTEXT_MENU_MAP__')
TEMPLATE_ANCHOR = 'function buildContextMenuTemplate(items, onSelect) {'
LABEL_ANCHOR = "label: item.label ?? ''"
LABEL_PATCHED = "label: __agPulseTranslateMenuLabel__(item.label ?? '')"
TRANSLATOR_FN = '__agPulseTranslateMenuLabel__'
MAP_VAR = '__AG_PULSE_MENU_MAP__'

# Gap-fill translations for menu items missing from the shared host dictionary.
# Dictionary entries win over these; the base map only covers labels the
# context menu uses but the DOM dictionary never needed.
BASE_MENU_MAP = {
    'Duplicate': '创建副本',
    'File Path': '文件路径',
    'Relative Path': '相对路径',
    'Branch Name': '分支名称',
    'Commit Hash': '提交哈希',
    'Copy Relative Path': '复制相对路径',
    'Copy Markdown': '复制 Markdown',
    'Close Others': '关闭其他',
    'Close to the Right': '关闭右侧',
    'Close Saved': '关闭已保存',
    'Close All': '全部关闭',
    'Open in New Window': '在新窗口中打开',
    'Replace With New': '替换为新会话',
    'Replace with New': '替换为新会话',
    'Move to Group': '移动到分组',
    'Reveal in Finder': '在访达中显示',
    'Fork in Current Folder': '派生到当前文件夹',
    'Fork in Current Workspace': '派生到当前工作区',
    'Fork in New Git Worktree': '派生到新 Git 工作树',
    'Fork in New Workspace': '派生到新工作区',
    'Fork in Shared Workspace': '派生到共享工作区',
    'Copy Workspace Name': '复制工作区名称',
    'Copy Conversation Link': '复制会话链接',
    'Copy Project Link': '复制项目链接',
    'Pin Project': '置顶项目',
    'Unpin Project': '取消置顶项目',
    'Pin Workspace': '置顶工作区',
    'Unpin Workspace': '取消置顶工作区',
    'Open in Side Panel': '在侧边面板中打开',
    'Fork Conversation': '派生会话',
    'Fork conversation in this folder': '在此文件夹中派生会话',
    # Antigravity 2.42.0 additions observed in the native context menu.
    'Return to Inbox': '移回收件箱',
    'Pin Entire Project': '置顶整个项目',
    'Pin Entire Workspace': '置顶整个工作区',
    'Resolve': '标记为已处理',
    'Fork in New Sandbox': '派生到新沙箱',
    'Copy transcript': '复制对话记录',
    'Copy version details': '复制版本详情',
    'Open in tab': '在标签页中打开',
    'Move to Project': '移动到项目',
    'Move to Workspace': '移动到工作区',
}


def walk(entry, prefix=''):
    for key, value in entry.get('files', {}).items():
        path = f'{prefix}/{key}' if prefix else key
        if 'files' in value:
            yield from walk(value, path)
        elif 'offset' in value and not value.get('unpacked'):
            yield path, value


def archive(data):
    sizes = struct.unpack('<4I', data[:16])
    header = json.loads(data[16:16 + sizes[3]])
    return header, 8 + sizes[1]


def load_menu_map(dict_path=None):
    """Merge shared-dictionary short exact entries with base gap-fills.

    Dictionary entries win so the menu voice stays consistent with the DOM
    localization; the base map only fills labels the dictionary never needed.
    """
    merged = {}
    path = Path(dict_path) if dict_path else HERE / 'host-i18n-dict.json'
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding='utf-8'))
            exact = data.get('exact')
            if isinstance(exact, dict):
                for key, value in exact.items():
                    if key and len(key) <= 40 and isinstance(value, str) and value:
                        merged[key] = value
        except (OSError, ValueError):
            pass
    for key, value in BASE_MENU_MAP.items():
        merged.setdefault(key, value)
    return merged


def detect_state(ipc_source):
    """Classify ipcHandlers.js: 'patched' (ours), 'foreign', or 'unpatched'."""
    if MENU_MARKER_START in ipc_source or TRANSLATOR_FN in ipc_source:
        return 'patched'
    if any(marker in ipc_source for marker in FOREIGN_MARKERS):
        return 'foreign'
    return 'unpatched'


def strip_patch(ipc_source):
    """Remove a previous injection, returning pristine source."""
    while MENU_MARKER_START in ipc_source:
        start = ipc_source.index(MENU_MARKER_START)
        end_pos = ipc_source.find(MENU_MARKER_END, start)
        if end_pos < 0:
            raise RuntimeError('Menu patch marker is corrupt; refusing to rewrite.')
        end = end_pos + len(MENU_MARKER_END)
        if end < len(ipc_source) and ipc_source[end] == '\n':
            end += 1
        ipc_source = ipc_source[:start] + ipc_source[end:]
    return ipc_source.replace(LABEL_PATCHED, LABEL_ANCHOR)


def build_injection(menu_map):
    table = json.dumps(menu_map, ensure_ascii=False, separators=(',', ':'))
    return (
        f'{MENU_MARKER_START}\n'
        f'const {MAP_VAR} = {table};\n'
        f'function __agPulseMenuPrefsPath() {{\n'
        f'  const os = require("os"), path = require("path");\n'
        f'  const home = os.homedir();\n'
        f'  if (process.platform === "win32") return path.join(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "AntigravityPulse", "preferences.json");\n'
        f'  if (process.platform === "darwin") return path.join(home, "Library", "Application Support", "AntigravityPulse", "preferences.json");\n'
        f'  return path.join(process.env.XDG_DATA_HOME || path.join(home, ".local", "share"), "AntigravityPulse", "preferences.json");\n'
        f'}}\n'
        f'function __agPulseMenuI18nEnabled() {{\n'
        f'  try {{\n'
        f'    const prefs = JSON.parse(require("fs").readFileSync(__agPulseMenuPrefsPath(), "utf8"));\n'
        f'    return Boolean(prefs && prefs.hostUiLocalization === true);\n'
        f'  }} catch (_) {{ return false; }}\n'
        f'}}\n'
        f'function {TRANSLATOR_FN}(lbl) {{\n'
        f'  if (!lbl || typeof lbl !== "string") return lbl;\n'
        f'  if (!__agPulseMenuI18nEnabled()) return lbl;\n'
        f'  return {MAP_VAR}[lbl] || lbl;\n'
        f'}}\n'
        f'{MENU_MARKER_END}\n'
    )


def inject_preserving_prologue(source, injection):
    """Insert after a leading use-strict prologue so the directive stays intact."""
    for quote in ('"', "'"):
        for terminator in (';\n', ';', '\n', ''):
            prologue = quote + 'use strict' + quote + terminator
            if source.startswith(prologue):
                pos = len(prologue)
                return source[:pos] + injection + source[pos:]
    return injection + source


def patch_ipc_source(ipc_source, menu_map):
    """Inject the translation guard into ipcHandlers.js source text."""
    state = detect_state(ipc_source)
    if state == 'foreign':
        raise RuntimeError(
            'The host context menu is already translated by another patching tool; '
            'restore that tool first or keep its patch.'
        )
    pristine = strip_patch(ipc_source) if state == 'patched' else ipc_source
    if TEMPLATE_ANCHOR not in pristine:
        raise RuntimeError('This host build has no compatible context-menu template; menu patch unsupported.')
    count = pristine.count(LABEL_ANCHOR)
    if count == 0:
        raise RuntimeError('This host build constructs menu labels differently; menu patch unsupported.')
    injected = inject_preserving_prologue(pristine, build_injection(menu_map))
    return injected.replace(LABEL_ANCHOR, LABEL_PATCHED), count


def repack(header, base, data, bodies):
    """Rebuild the archive preserving file order, refreshing offsets and integrity."""
    files = list(walk(header))
    cursor = 0
    packed = []
    for name, entry in sorted(files, key=lambda item: int(item[1]['offset'])):
        body = bodies[name]
        entry['offset'] = str(cursor)
        entry['size'] = len(body)
        if 'integrity' in entry:
            block = entry['integrity'].get('blockSize', 4194304)
            entry['integrity'] = {
                'algorithm': 'SHA256',
                'hash': hashlib.sha256(body).hexdigest(),
                'blockSize': block,
                'blocks': [hashlib.sha256(body[i:i + block]).hexdigest() for i in range(0, len(body), block)],
            }
        packed.append(body)
        cursor += len(body)
    raw = json.dumps(header, separators=(',', ':'), ensure_ascii=False).encode()
    pad = (-len(raw)) % 4
    result = struct.pack('<4I', 4, 8 + len(raw) + pad, 4 + len(raw) + pad, len(raw)) + raw + b'\x00' * pad + b''.join(packed)
    verified, new_base = archive(result)
    for name, entry in walk(verified):
        value = result[new_base + int(entry['offset']):new_base + int(entry['offset']) + entry['size']]
        assert value == bodies[name]
        if 'integrity' in entry:
            assert hashlib.sha256(value).hexdigest() == entry['integrity']['hash']
    return result


def build(data, menu_map):
    """Return a patched copy of the archive bytes, fully verified."""
    header, base = archive(data)
    files = list(walk(header))
    bodies = {name: data[base + int(entry['offset']):base + int(entry['offset']) + entry['size']] for name, entry in files}
    if 'dist/ipcHandlers.js' not in bodies:
        raise RuntimeError('This host archive has no dist/ipcHandlers.js; menu patch unsupported.')
    ipc_source = bodies['dist/ipcHandlers.js'].decode('utf-8')
    patched_source, _count = patch_ipc_source(ipc_source, menu_map)
    if patched_source.encode('utf-8') == bodies['dist/ipcHandlers.js']:
        return data
    bodies['dist/ipcHandlers.js'] = patched_source.encode('utf-8')
    return repack(header, base, data, bodies)


def read_ipc_source(path):
    """Read only dist/ipcHandlers.js without loading the whole archive."""
    with open(path, 'rb') as fh:
        sizes = struct.unpack('<4I', fh.read(16))
        header = json.loads(fh.read(sizes[3]))
        base = 8 + sizes[1]
        entry = header.get('files', {}).get('dist', {}).get('files', {}).get('ipcHandlers.js')
        if not entry or 'offset' not in entry:
            return None
        fh.seek(base + int(entry['offset']))
        return fh.read(entry['size']).decode('utf-8', errors='replace')


def injection_block(ipc_source):
    """Extract the injected block including markers, or None when absent."""
    start = ipc_source.find(MENU_MARKER_START)
    end = ipc_source.find(MENU_MARKER_END)
    if start == -1 or end == -1 or end < start:
        return None
    return ipc_source[start:end + len(MENU_MARKER_END) + 1]


def status_report(app=None, backups=None):
    """Machine-readable patch state for CLI and sidecar surfaces.

    Cheap by design: reads only the ipcHandlers.js region instead of the
    whole archive, so settings surfaces can poll it freely.
    """
    app = Path(app) if app is not None else APP
    backups = Path(backups) if backups is not None else BACKUPS
    report = {
        'available': False,
        'state': 'none',
        'current': False,
        'supported': False,
        'backups': [],
        'app': str(app),
    }
    if not app.is_file():
        report['error'] = 'host-app-missing'
        return report
    report['available'] = True
    try:
        ipc = read_ipc_source(app)
    except (OSError, ValueError, struct.error) as error:
        report['error'] = 'unreadable-archive'
        report['detail'] = str(error)
        return report
    if ipc is None:
        report['error'] = 'ipc-handlers-missing'
        return report
    state = detect_state(ipc)
    report['state'] = state
    pristine = strip_patch(ipc) if state == 'patched' else ipc
    report['supported'] = TEMPLATE_ANCHOR in pristine and LABEL_ANCHOR in pristine
    if state == 'patched':
        block = injection_block(ipc)
        expected = build_injection(load_menu_map())
        report['current'] = block == expected and LABEL_ANCHOR not in ipc
    if backups.is_dir():
        for directory in sorted(backups.iterdir(), reverse=True):
            if len(report['backups']) >= 5:
                break
            if (directory / 'menu-patch.json').is_file() and (directory / 'app.asar').is_file():
                report['backups'].append(directory.name)
    return report


def is_already_current(data):
    header, base = archive(data)
    entry = header.get('files', {}).get('dist', {}).get('files', {}).get('ipcHandlers.js')
    if not entry or 'offset' not in entry:
        return False
    blob = data[base + int(entry['offset']):base + int(entry['offset']) + entry['size']].decode('utf-8', errors='replace')
    return detect_state(blob) == 'patched' and LABEL_ANCHOR not in blob


def unpatched_original(current, backups=None):
    backups = backups if backups is not None else BACKUPS
    if is_already_current(current):
        digest = hashlib.sha256(current).hexdigest()
        if backups.exists():
            for directory in sorted(backups.iterdir(), reverse=True):
                note_path = directory / 'menu-patch.json'
                if not note_path.is_file():
                    continue
                note = json.loads(note_path.read_text(encoding='utf-8'))
                if note.get('patchedSha256') != digest:
                    continue
                original = (directory / 'app.asar').read_bytes()
                if hashlib.sha256(original).hexdigest() != note['originalSha256']:
                    raise RuntimeError('Original archive backup integrity mismatch.')
                return original
        raise RuntimeError('The menu patch is applied but no matching backup exists; restore manually from a pristine installer.')
    return current


def atomic_write(path, payload):
    tmp = path.parent / (path.name + '.menu-patch-tmp')
    tmp.write_bytes(payload)
    os.replace(tmp, path)


def restore_backup(backup, app=None):
    """Restore a pristine archive from a backup directory after fingerprint checks."""
    app = app if app is not None else APP
    note = json.loads((Path(backup) / 'menu-patch.json').read_text(encoding='utf-8'))
    current = app.read_bytes()
    if hashlib.sha256(current).hexdigest() != note['patchedSha256']:
        raise RuntimeError('The app changed after patching; refusing to overwrite newer app files.')
    original = (Path(backup) / 'app.asar').read_bytes()
    if hashlib.sha256(original).hexdigest() != note['originalSha256']:
        raise RuntimeError('Original archive backup integrity mismatch.')
    atomic_write(app, original)


def latest_backup(backups=None):
    backups = Path(backups) if backups is not None else BACKUPS
    if not backups.is_dir():
        return None
    candidates = [
        directory for directory in sorted(backups.iterdir(), reverse=True)
        if (directory / 'menu-patch.json').is_file() and (directory / 'app.asar').is_file()
    ]
    return candidates[0] if candidates else None


def restore_latest_backup(backups=None, app=None):
    backup = latest_backup(backups)
    if backup is None:
        raise RuntimeError('No backup is available to restore from.')
    restore_backup(backup, app)
    return backup


def apply_patch(app=None, backups=None, menu_map=None):
    """Backup the pristine archive and write the patched one atomically.

    Returns (state, backup): state is 'applied' or 'current', backup is the
    new backup directory or None when the patch was already current.
    """
    app = app if app is not None else APP
    backups = backups if backups is not None else BACKUPS
    current = app.read_bytes()
    original = unpatched_original(current, backups)
    menu_map = menu_map if menu_map is not None else load_menu_map()
    patched = build(original, menu_map)
    if current == patched:
        return 'current', None
    stamp = datetime.datetime.now().strftime('%Y%m%d-%H%M%S-menu')
    backup = backups / stamp
    serial = 1
    while backup.exists():
        serial += 1
        backup = backups / f'{stamp}-{serial}'
    backup.mkdir(parents=True, exist_ok=False)
    (backup / 'app.asar').write_bytes(original)
    (backup / 'menu-patch.json').write_text(json.dumps({
        'originalSha256': hashlib.sha256(original).hexdigest(),
        'patchedSha256': hashlib.sha256(patched).hexdigest(),
    }, indent=2), encoding='utf-8')
    try:
        atomic_write(app, patched)
        assert app.read_bytes() == patched
    except PermissionError as error:
        raise RuntimeError(
            'The system blocked the write to the application bundle. On macOS, grant App Management '
            'permission to your terminal (System Settings \u2192 Privacy & Security \u2192 App Management), '
            'fully quit Antigravity, then re-run.'
        ) from error
    return 'applied', backup


def main():
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--check', action='store_true')
    group.add_argument('--status-json', action='store_true')
    group.add_argument('--apply', action='store_true')
    group.add_argument('--restore', type=Path)
    group.add_argument('--restore-latest', action='store_true')
    parser.add_argument('--json', action='store_true', help='emit machine-readable JSON output')
    args = parser.parse_args()
    try:
        if args.status_json:
            print(json.dumps(status_report(), ensure_ascii=False))
            return
        if args.restore or args.restore_latest:
            backup = restore_latest_backup() if args.restore_latest else args.restore
            if args.restore:
                restore_backup(backup)
            if args.json:
                print(json.dumps({'ok': True, 'action': 'restore', 'backup': str(backup)}, ensure_ascii=False))
            else:
                print('Restored original Antigravity archive.')
            return
        if args.check:
            current = APP.read_bytes()
            original = unpatched_original(current)
            menu_map = load_menu_map()
            build(original, menu_map)
            if args.json:
                print(json.dumps({'ok': True, 'action': 'check', 'entries': len(menu_map)}, ensure_ascii=False))
            else:
                print('Validated: menu translation injection, offsets, and SHA256 integrity. Entries:', len(menu_map))
                print('Dry run only. No application files modified.')
            return
        state, backup = apply_patch()
        if args.json:
            print(json.dumps({'ok': True, 'action': 'apply', 'state': state, 'backup': str(backup) if backup else None}, ensure_ascii=False))
            return
        if state == 'current':
            print('Antigravity menu localization is already current.')
            return
        print('Menu localization installed. Fully quit and reopen Antigravity to activate.')
        print('Original archive backup:', backup)
    except Exception as error:
        cause = getattr(error, '__cause__', None)
        cls = 'eperm' if isinstance(cause, PermissionError) or isinstance(error, PermissionError) else 'error'
        if args.json:
            print(json.dumps({'ok': False, 'error': cls, 'message': str(error)}, ensure_ascii=False))
        else:
            print(f'Error: {error}', file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    main()
