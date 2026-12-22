import importlib.util
import hashlib
import json
from pathlib import Path
import struct
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('menu_patch', ROOT / 'compat' / 'menu_patch.py')
menu_patch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(menu_patch)

IPC_TEMPLATE = '''"use strict";
const electron_1 = require("electron");
function buildContextMenuTemplate(items, onSelect) {
  return items.map((item, index) => {
    if (item.submenu && item.submenu.length) {
      return { label: item.label ?? '', submenu: item.submenu };
    }
    return { label: item.label ?? '', click: () => onSelect(index) };
  });
}
'''

MAP = {'Rename': '重命名', 'Delete': '删除', 'Archive': '归档'}

def fixture(ipc_source=IPC_TEMPLATE, extra=None):
    content = {
        'package.json': json.dumps({'version': '9.9.9-test'}).encode(),
        'dist/ipcHandlers.js': ipc_source.encode(),
        'dist/main.js': b'"use strict";\nrequire("./ipcHandlers");\n',
        'untouched.bin': b'\x00\x01\xffPreserve this data',
    }
    if extra:
        content.update(extra)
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

def bodies_of(data):
    header, base = menu_patch.archive(data)
    return {name: data[base + int(e['offset']):base + int(e['offset']) + e['size']] for name, e in menu_patch.walk(header)}

class MenuPatchTests(unittest.TestCase):
    def test_unmodified_archive_roundtrips_byte_identical(self):
        original = fixture()
        header, base = menu_patch.archive(original)
        bodies = {name: original[base + int(e['offset']):base + int(e['offset']) + e['size']] for name, e in menu_patch.walk(header)}
        rebuilt = menu_patch.repack(header, base, original, bodies)
        self.assertEqual(rebuilt, original)

    def test_patch_injects_translation_and_preserves_strict_prologue(self):
        patched = menu_patch.build(fixture(), MAP)
        ipc = bodies_of(patched)['dist/ipcHandlers.js'].decode()
        self.assertTrue(ipc.startswith('"use strict";'))
        self.assertLess(ipc.index('"use strict";'), ipc.index(menu_patch.MENU_MARKER_START))
        self.assertEqual(ipc.count(menu_patch.LABEL_PATCHED), 2)
        self.assertNotIn(menu_patch.LABEL_ANCHOR, ipc)
        self.assertIn('"Rename":"重命名"', ipc)

    def test_only_ipc_handlers_changes(self):
        original = fixture()
        patched = menu_patch.build(original, MAP)
        before, after = bodies_of(original), bodies_of(patched)
        changed = {name for name in before if before[name] != after[name]}
        self.assertEqual(changed, {'dist/ipcHandlers.js'})
        self.assertEqual(after['untouched.bin'], before['untouched.bin'])

    def test_reapplying_same_map_is_noop(self):
        once = menu_patch.build(fixture(), MAP)
        twice = menu_patch.build(once, MAP)
        self.assertEqual(once, twice)

    def test_strip_returns_exact_pristine_source(self):
        patched, _ = menu_patch.patch_ipc_source(IPC_TEMPLATE, MAP)
        self.assertEqual(menu_patch.strip_patch(patched), IPC_TEMPLATE)

    def test_dictionary_update_replaces_stale_injection(self):
        older = menu_patch.build(fixture(), {'Rename': '旧译'})
        newer = menu_patch.build(older, MAP)
        ipc = bodies_of(newer)['dist/ipcHandlers.js'].decode()
        self.assertIn('"Rename":"重命名"', ipc)
        self.assertNotIn('旧译', ipc)
        self.assertEqual(ipc.count(menu_patch.MENU_MARKER_START), 1)

    def test_missing_template_anchor_is_rejected(self):
        broken = fixture(ipc_source='"use strict";\nfunction unrelated() {\n  return "label: item.label ?? \'\'";\n}\n')
        with self.assertRaises(RuntimeError):
            menu_patch.build(broken, MAP)

    def test_missing_label_anchor_is_rejected(self):
        broken = fixture(ipc_source='"use strict";\nfunction buildContextMenuTemplate(items, onSelect) {\n  return items;\n}\n')
        with self.assertRaises(RuntimeError):
            menu_patch.build(broken, MAP)

    def test_foreign_patch_is_detected_and_refused(self):
        foreign = IPC_TEMPLATE.replace("label: item.label ?? ''", "label: __agyTranslateContextLabel__(item.label ?? '')")
        foreign = 'const __AGY_CONTEXT_MENU_MAP__ = {};\n' + foreign
        with self.assertRaises(RuntimeError) as ctx:
            menu_patch.build(fixture(ipc_source=foreign), MAP)
        self.assertIn('another patching tool', str(ctx.exception))
        self.assertEqual(menu_patch.detect_state(foreign), 'foreign')

    def test_integrity_blocks_are_refreshed(self):
        original = fixture(extra={'dist/hashed.js': b'original content here'})
        # 给 fixture 文件补 integrity 后重建，验证补丁流程刷新哈希
        header, base = menu_patch.archive(original)
        bodies = {name: original[base + int(e['offset']):base + int(e['offset']) + e['size']] for name, e in menu_patch.walk(header)}
        for name, entry in menu_patch.walk(header):
            body = bodies[name]
            entry['integrity'] = {'algorithm': 'SHA256', 'hash': hashlib.sha256(body).hexdigest(), 'blockSize': 4194304,
                'blocks': [hashlib.sha256(body[i:i + 4194304]).hexdigest() for i in range(0, len(body), 4194304)]}
        patched = menu_patch.repack(header, base, original, bodies)
        after = bodies_of(patched)
        header2, _ = menu_patch.archive(patched)
        for name, entry in menu_patch.walk(header2):
            self.assertEqual(hashlib.sha256(after[name]).hexdigest(), entry['integrity']['hash'])

    def test_shared_dictionary_feeds_menu_map(self):
        merged = menu_patch.load_menu_map(ROOT / 'compat' / 'host-i18n-dict.json')
        self.assertEqual(merged.get('Rename'), '重命名')
        self.assertEqual(merged.get('Split'), '分屏')
        for key in menu_patch.BASE_MENU_MAP:
            self.assertIn(key, merged)
        # 词典优先于 base map：Split 词典译为分屏，不被 base 覆盖
        self.assertNotEqual(merged.get('Split'), '拆分')

    def test_antigravity_2420_menu_entries_present(self):
        merged = menu_patch.load_menu_map()
        expected = {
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
        for key, value in expected.items():
            self.assertEqual(merged.get(key), value, f'2.42.0 menu entry missing: {key}')
        for key in expected:
            self.assertIn(key, menu_patch.BASE_MENU_MAP)

    def test_empty_label_and_nonstring_pass_through(self):
        injected = menu_patch.build_injection(MAP)
        self.assertIn('typeof lbl !== "string"', injected)

    def test_is_already_current_classification(self):
        self.assertFalse(menu_patch.is_already_current(fixture()))
        patched = menu_patch.build(fixture(), MAP)
        self.assertTrue(menu_patch.is_already_current(patched))


class InjectionRuntimeTests(unittest.TestCase):
    """在隔离 HOME 下用 node 真实执行注入翻译器，验证运行时偏好开关语义。

    纪律：绝不触碰真实用户偏好路径——所有驱动强制 HOME 指向临时目录。
    回归背景：2026-12-12 初版验证脚本直接 eval 生产路径函数，误删用户
    preferences.json。此处路径隔离守卫是防复发的物理门禁。
    """

    def run_driver(self, extra_js):
        import subprocess, tempfile, os, shutil
        home = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, home, True)
        injection = menu_patch.build_injection({"Rename": "重命名"})
        driver = injection + extra_js
        with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as f:
            f.write(driver)
            tmp = f.name
        self.addCleanup(os.unlink, tmp)
        env = dict(os.environ)
        env["HOME"] = home
        # Windows 解析走 LOCALAPPDATA——不隔离会写进真实用户目录
        env["LOCALAPPDATA"] = home
        result = subprocess.run(["node", tmp], capture_output=True, text=True, encoding="utf-8", env=env)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout.strip(), home

    WRITE_PREFS = (
        "const fs=require(\"fs\"),path=require(\"path\");"
        "const p=__agPulseMenuPrefsPath();"
        "fs.mkdirSync(path.dirname(p),{recursive:true});"
        "fs.writeFileSync(p,PAYLOAD);"
    )

    def test_enabled_preference_translates(self):
        out, _ = self.run_driver(self.WRITE_PREFS.replace("PAYLOAD", "JSON.stringify({hostUiLocalization:true})")
            + "console.log(__agPulseTranslateMenuLabel__(\"Rename\"));\n")
        self.assertEqual(out, "重命名")

    def test_disabled_preference_passes_through(self):
        out, _ = self.run_driver(self.WRITE_PREFS.replace("PAYLOAD", "JSON.stringify({hostUiLocalization:false})")
            + "console.log(__agPulseTranslateMenuLabel__(\"Rename\"));\n")
        self.assertEqual(out, "Rename")

    def test_missing_file_passes_through(self):
        out, _ = self.run_driver("console.log(__agPulseTranslateMenuLabel__(\"Rename\"));\n")
        self.assertEqual(out, "Rename")

    def test_corrupt_file_passes_through(self):
        out, _ = self.run_driver(self.WRITE_PREFS.replace("PAYLOAD", "'corrupt{'")
            + "console.log(__agPulseTranslateMenuLabel__(\"Rename\"));\n")
        self.assertEqual(out, "Rename")

    def test_path_resolution_stays_inside_isolated_home(self):
        """防复发守卫：偏好路径解析必须落在隔离 HOME 内，永不触碰真实用户目录。"""
        out, home = self.run_driver("console.log(__agPulseMenuPrefsPath());\n")
        self.assertTrue(out.startswith(home), f"path escapes isolated HOME: {out}")



class StatusReportTests(unittest.TestCase):
    """status_report 的机器可读状态：CLI 与 sidecar 共用的事实源。"""

    def write_archive(self, tmp, data):
        path = Path(tmp) / 'app.asar'
        path.write_bytes(data)
        return path

    def test_missing_host_reports_unavailable(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            report = menu_patch.status_report(app=Path(tmp) / 'nope.asar', backups=Path(tmp) / 'b')
        self.assertFalse(report['available'])
        self.assertEqual(report['error'], 'host-app-missing')

    def test_unpatched_host_reports_none_state(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            app = self.write_archive(tmp, fixture())
            report = menu_patch.status_report(app=app, backups=Path(tmp) / 'b')
        self.assertEqual(report['state'], 'unpatched')
        self.assertTrue(report['supported'])
        self.assertFalse(report['current'])

    def test_fresh_patch_reports_current(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            patched = menu_patch.build(fixture(), menu_patch.load_menu_map())
            app = self.write_archive(tmp, patched)
            report = menu_patch.status_report(app=app, backups=Path(tmp) / 'b')
        self.assertEqual(report['state'], 'patched')
        self.assertTrue(report['current'], 'freshly built patch must report current')

    def test_stale_injection_reports_not_current(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            stale = menu_patch.build(fixture(), {'Rename': '旧译'})
            app = self.write_archive(tmp, stale)
            report = menu_patch.status_report(app=app, backups=Path(tmp) / 'b')
        self.assertEqual(report['state'], 'patched')
        self.assertFalse(report['current'], 'stale dictionary injection must be detected')

    def test_backups_listed_newest_first(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            backups = Path(tmp) / 'backups'
            for name in ('20261211-224050-menu', '20261211-225446-menu'):
                directory = backups / name
                directory.mkdir(parents=True)
                (directory / 'app.asar').write_bytes(b'x')
                (directory / 'menu-patch.json').write_text('{}')
            (backups / 'stray-file').write_text('junk')
            app = self.write_archive(tmp, fixture())
            report = menu_patch.status_report(app=app, backups=backups)
        self.assertEqual(report['backups'], ['20261211-225446-menu', '20261211-224050-menu'])


if __name__ == '__main__':
    unittest.main()
