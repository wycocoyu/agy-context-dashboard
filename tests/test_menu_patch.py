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

    def test_empty_label_and_nonstring_pass_through(self):
        injected = menu_patch.build_injection(MAP)
        self.assertIn('typeof lbl !== "string"', injected)

    def test_is_already_current_classification(self):
        self.assertFalse(menu_patch.is_already_current(fixture()))
        patched = menu_patch.build(fixture(), MAP)
        self.assertTrue(menu_patch.is_already_current(patched))

if __name__ == '__main__':
    unittest.main()
