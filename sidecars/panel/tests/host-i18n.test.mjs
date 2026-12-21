import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PreferencesStore, validateHostUiLocalization, validateHostSwarmLocalization } from '../../../compat/preferences.mjs';
import { RuntimeUi, readHostI18nOverrides, makeRendererSource, makeSwarmI18nSource } from '../../../compat/runtime-ui.mjs';

const require = createRequire(import.meta.url);
const createHostI18n = require('../../../compat/host-i18n.cjs');
const createDashboardI18n = require('../../../compat/i18n.cjs');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const builtinDict = JSON.parse(await readFile(join(ROOT, 'compat', 'host-i18n-dict.json'), 'utf8'));

// Lightweight zero-dependency DOM + MutationObserver test harness for Node unit tests.
function createTestDom({ top = true } = {}) {
  const observers = new Set();
  const emitMutation = record => {
    for (const obs of observers) {
      if (!obs.target) continue;
      if (obs.options.subtree ? obs.target.contains(record.target) : obs.target === record.target) {
        if (record.type === 'attributes' && Array.isArray(obs.options.attributeFilter) && !obs.options.attributeFilter.includes(record.attributeName)) continue;
        obs.queue.push(record);
      }
    }
  };

  class TestNode {
    constructor(nodeType) {
      this.nodeType = nodeType;
      this.parentNode = null;
      this.parentElement = null;
      this.childNodes = [];
    }
    contains(other) {
      for (let cur = other; cur; cur = cur.parentNode) if (cur === this) return true;
      return false;
    }
  }

  class TestText extends TestNode {
    constructor(text = '') {
      super(3);
      this._value = String(text);
    }
    get nodeValue() { return this._value; }
    set nodeValue(val) {
      const next = String(val);
      const prev = this._value;
      this._value = next;
      emitMutation({ type: 'characterData', target: this, oldValue: prev });
    }
    get textContent() { return this._value; }
    set textContent(val) { this.nodeValue = val; }
  }

  function matchSimple(el, sel) {
    let rest = sel.trim();
    if (!rest) return false;
    const tagMatch = rest.match(/^[a-zA-Z][\w-]*/);
    if (tagMatch) {
      if (el.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    while (rest.length) {
      if (rest[0] === '#') {
        const m = rest.match(/^#([\w-]+)/);
        if (!m || el.getAttribute('id') !== m[1]) return false;
        rest = rest.slice(m[0].length);
      } else if (rest[0] === '.') {
        const m = rest.match(/^\.([\w-]+)/);
        if (!m || !el.classList.has(m[1])) return false;
        rest = rest.slice(m[0].length);
      } else if (rest[0] === '[') {
        const end = rest.indexOf(']');
        if (end < 0) return false;
        const inner = rest.slice(1, end);
        rest = rest.slice(end + 1);
        const eq = inner.match(/^([\w-]+)(?:\s*([*^$]?=)\s*(?:"([^"]*)"|'([^']*)'))?$/);
        if (!eq) return false;
        const [, attr, op, dq, sq] = eq;
        const val = dq ?? sq ?? '';
        const actual = el.getAttribute(attr);
        if (!op) { if (actual === null) return false; }
        else if (op === '=') { if (actual !== val) return false; }
        else if (op === '^=') { if (actual === null || !actual.startsWith(val)) return false; }
        else if (op === '*=') { if (actual === null || !actual.includes(val)) return false; }
      } else if (rest.startsWith(':not(')) {
        const end = rest.indexOf(')');
        if (end < 5) return false;
        const inner = rest.slice(5, end);
        if (!inner || inner.includes(' ')) return false;
        if (matchSimple(el, inner)) return false;
        rest = rest.slice(end + 1);
      } else return false;
    }
    return true;
  }

  function splitSelectorChain(selector) {
    const parts = [];
    let buf = '';
    let child = false;
    let depth = 0;
    const push = () => {
      const simple = buf.trim();
      if (!simple) return false;
      parts.push({ simple, child });
      buf = '';
      child = false;
      return true;
    };
    for (let i = 0; i < selector.length; i++) {
      const ch = selector[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (depth !== 0) { buf += ch; continue; }
      if (ch === '>') {
        if (!push()) return null;
        child = true;
        continue;
      }
      if (/\s/.test(ch)) {
        let j = i;
        while (j + 1 < selector.length && /\s/.test(selector[j + 1])) j++;
        const next = selector[j + 1];
        if (next === undefined || next === '>') { i = j; continue; }
        if (buf.trim()) {
          if (!push()) return null;
        } else if (parts.length === 0) { i = j; continue; }
        i = j;
        continue;
      }
      buf += ch;
    }
    if (!push()) return null;
    return parts.length ? parts : null;
  }

  function matchSingleSelector(el, selector) {
    const parts = splitSelectorChain(selector.trim());
    if (!parts) return false;
    const last = parts[parts.length - 1];
    if (!matchSimple(el, last.simple)) return false;
    let cur = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i--) {
      if (!cur) return false;
      if (parts[i + 1].child) {
        if (!matchSimple(cur, parts[i].simple)) return false;
        cur = cur.parentElement;
        continue;
      }
      while (cur && !matchSimple(cur, parts[i].simple)) cur = cur.parentElement;
      if (!cur) return false;
      cur = cur.parentElement;
    }
    return true;
  }

  class TestElement extends TestNode {
    constructor(tagName) {
      super(1);
      this.tagName = tagName.toUpperCase();
      this.attributes = new Map();
    }
    get classList() {
      const raw = this.attributes.get('class') || '';
      return new Set(raw.split(/\s+/).filter(Boolean));
    }
    get children() { return this.childNodes.filter(n => n.nodeType === 1); }
    get id() { return this.getAttribute('id') || ''; }
    set id(val) { this.setAttribute('id', val); }
    get className() { return this.getAttribute('class') || ''; }
    set className(val) { this.setAttribute('class', val); }
    get isContentEditable() {
      for (let cur = this; cur; cur = cur.parentElement) {
        if (cur.hasAttribute('contenteditable')) {
          const val = String(cur.getAttribute('contenteditable') || '').toLowerCase();
          if (val === 'false') return false;
          if (val === '' || val === 'true' || val === 'plaintext-only') return true;
        }
      }
      return false;
    }
    get textContent() {
      return this.childNodes.map(c => c.textContent).join('');
    }
    set textContent(val) {
      this.childNodes = [];
      if (val !== '') this.append(new TestText(val));
    }
    hasAttribute(name) { return this.attributes.has(name); }
    getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
    setAttribute(name, value) {
      const next = String(value);
      const prev = this.getAttribute(name);
      this.attributes.set(name, next);
      emitMutation({ type: 'attributes', target: this, attributeName: name, oldValue: prev });
    }
    append(...nodes) {
      const added = [];
      for (const n of nodes) {
        const node = typeof n === 'string' ? new TestText(n) : n;
        node.parentNode = this;
        node.parentElement = this;
        this.childNodes.push(node);
        added.push(node);
      }
      emitMutation({ type: 'childList', target: this, addedNodes: added });
    }
    matches(selectorList) {
      return selectorList.split(',').some(sel => matchSingleSelector(this, sel));
    }
    closest(selectorList) {
      for (let cur = this; cur && cur.nodeType === 1; cur = cur.parentElement) {
        if (cur.matches(selectorList)) return cur;
      }
      return null;
    }
  }

  class TestMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.target = null;
      this.options = {};
      this.queue = [];
    }
    observe(target, options = {}) {
      this.target = target;
      this.options = options;
      observers.add(this);
    }
    takeRecords() {
      const out = this.queue.slice();
      this.queue.length = 0;
      return out;
    }
    disconnect() {
      this.target = null;
      this.queue.length = 0;
      observers.delete(this);
    }
    flush() {
      if (!this.queue.length) return 0;
      const records = this.takeRecords();
      this.callback(records, this);
      return records.length;
    }
  }

  const NodeFilterConst = { SHOW_ELEMENT: 1, SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3 };
  const doc = {
    body: new TestElement('body'),
    documentElement: new TestElement('html'),
    createElement(tag) { return new TestElement(tag); },
    createTextNode(text) { return new TestText(text); },
    createTreeWalker(root, whatToShow, filter) {
      const nodes = [];
      const walk = el => {
        for (const child of el.children) {
          if ((whatToShow & NodeFilterConst.SHOW_ELEMENT) === 0) continue;
          const verdict = filter?.acceptNode ? filter.acceptNode(child) : NodeFilterConst.FILTER_ACCEPT;
          if (verdict === NodeFilterConst.FILTER_REJECT) continue;
          if (verdict === NodeFilterConst.FILTER_ACCEPT) nodes.push(child);
          walk(child);
        }
      };
      walk(root);
      let index = -1;
      return {
        nextNode() {
          index++;
          return index < nodes.length ? nodes[index] : null;
        },
      };
    },
  };
  doc.documentElement.append(doc.body);
  const win = { document: doc };
  win.top = top ? win : {};
  doc.defaultView = win;

  const flushObservers = () => {
    let total = 0;
    for (let pass = 0; pass < 5; pass++) {
      let passCount = 0;
      for (const obs of [...observers]) passCount += obs.flush();
      total += passCount;
      if (!passCount) break;
    }
    return total;
  };

  return { doc, win, MutationObserver: TestMutationObserver, NodeFilter: NodeFilterConst, observers, flushObservers };
}

test('default OFF performs zero DOM modifications and attaches no observer', () => {
  const dom = createTestDom();
  const btn = dom.doc.createElement('button');
  btn.setAttribute('aria-label', 'New Conversation');
  btn.setAttribute('title', 'Settings');
  btn.textContent = 'New Conversation';
  dom.doc.body.append(btn);

  let mutations = 0;
  const spy = new dom.MutationObserver(list => { mutations += list.length; });
  spy.observe(dom.doc.body, { childList: true, subtree: true, characterData: true, attributes: true });

  const ctrl = createHostI18n({
    dictionary: builtinDict,
    document: dom.doc,
    window: dom.win,
    MutationObserver: dom.MutationObserver,
    NodeFilter: dom.NodeFilter,
  });

  assert.equal(ctrl.enabled, false);
  assert.equal(btn.textContent, 'New Conversation');
  assert.equal(btn.getAttribute('aria-label'), 'New Conversation');
  assert.equal(btn.getAttribute('title'), 'Settings');
  assert.equal(dom.observers.size, 1, 'Only our test spy observer should exist when disabled');
  assert.equal(dom.flushObservers(), 0);
  assert.equal(mutations, 0);
  ctrl.dispose();
  spy.disconnect();
});

test('dictionary lookup handles exact labels, whitespace, dynamic step durations, and user override merge', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ag-host-i18n-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const overrideFile = join(dir, 'host-i18n-override.json');
  const symlinkFile = join(dir, 'symlink-override.json');
  const oversizedFile = join(dir, 'oversized-override.json');

  await writeFile(overrideFile, JSON.stringify({
    _comment: 'user custom terms',
    exact: {
      Settings: '全局设置',
      Files: null,
      'https://evil.example': 'blocked',
      'src/app.js': 'blocked',
      'bad\u0007control': 'blocked',
    },
    Automations: '自动任务',
    'Custom Valid Label': '自定义标签',
  }));
  await writeFile(oversizedFile, JSON.stringify({ Settings: 'x'.repeat(270000) }));
  try { await symlink(overrideFile, symlinkFile); } catch {}

  const { overrides, hash } = await readHostI18nOverrides([oversizedFile, symlinkFile, overrideFile, join(dir, 'missing.json')]);
  assert.notEqual(hash, 'empty');
  assert.equal(overrides.Settings, '全局设置');
  assert.equal(overrides.Files, null);
  assert.equal(overrides.Automations, '自动任务');
  assert.equal(overrides['Custom Valid Label'], '自定义标签');
  assert.equal(Object.hasOwn(overrides, 'https://evil.example'), false);
  assert.equal(Object.hasOwn(overrides, 'src/app.js'), false);
  assert.equal(Object.hasOwn(overrides, 'bad\u0007control'), false);

  const ctrl = createHostI18n({ dictionary: builtinDict, overrides });
  assert.equal(ctrl.translate('  New Conversation\n'), '  新建对话\n');
  assert.equal(ctrl.translate('Settings'), '全局设置');
  assert.equal(ctrl.translate('Automations'), '自动任务');
  assert.equal(ctrl.translate('Files'), null, 'null override suppresses built-in translation');
  assert.equal(ctrl.translate('Thought for <1s'), '思考了 <1s');
  assert.equal(ctrl.translate('Thought for 1m 20s'), '思考了 1m 20s');
  assert.equal(ctrl.translate('Worked for 8s'), '工作了 8s');
  assert.equal(ctrl.translate('Running for 12s'), '已运行 12s');
  assert.equal(ctrl.translate('Thought for a while about code'), null);
  assert.equal(ctrl.translate('Ask anything, @ to mention, / for actions'), '输入任何内容，@ 提及，/ 执行操作');
  assert.equal(ctrl.translate('Cancel', { attrName: 'aria-label' }), null, 'Host bug guard blocks aria-label Cancel');
  assert.equal(ctrl.translate('Cancel Task', { attrName: 'aria-label' }), '取消任务');
  assert.equal(ctrl.translate('/Users/mac/Settings'), null);
  assert.equal(ctrl.translate('C:\\Users\\mac\\Settings'), null);
  assert.equal(ctrl.translate('~/Settings'), null);
  assert.equal(ctrl.translate('package.json'), null);
});

test('strict exclusion guards protect code, monaco, terminals, chat prose, file pills, titles, widget DOM, forms, Cancel aria-label, and Teamwork frames', () => {
  const dom = createTestDom();
  const make = (tag, attrs = {}, text = '') => {
    const el = dom.doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text) el.textContent = text;
    return el;
  };

  // Safe UI chrome elements
  const safeNav = make('button', { 'aria-label': 'New Conversation', title: 'Settings' }, 'New Conversation');
  const safeCancelTask = make('button', { 'aria-label': 'Cancel Task' }, 'Cancel step');
  const cancelGuardBtn = make('button', { 'aria-label': 'Cancel', title: 'Close' }, 'Close');
  const sidebarRow = make('div', { 'data-testid': 'conversation-row-sidebar' });
  const convTitle = make('span', { class: 'truncate' }, 'Settings');
  const convStatus = make('span', { class: 'status-chip' }, 'In Progress');
  sidebarRow.append(convTitle, convStatus);

  // Excluded code / editor / terminal / markdown / file pill / model selector / widget / form / frame elements
  const codeBlock = make('pre', {}, ''); const codeInner = make('code', {}, 'Settings'); codeBlock.append(codeInner);
  const monaco = make('div', { class: 'monaco-editor' }); const monacoLine = make('div', { class: 'view-line' }, 'Files'); monaco.append(monacoLine);
  const xterm = make('div', { class: 'xterm' }, 'Terminal');
  const chatProse = make('div', { 'data-markdown-root': 'true' }); const chatP = make('p', {}, 'Overview'); chatProse.append(chatP);
  const userBubble = make('div', { 'data-testid': 'user-message-bubble' }, 'Allow');
  const filePill = make('span', { class: 'inline-pill', 'data-uri': 'file:///tmp/Settings' }, 'Settings');
  const fileTitle = make('span', { class: 'group/file-title' }, 'Review');
  const breadcrumb = make('span', { 'data-testid': 'breadcrumb-segment' }, 'Files');
  const modelBtn = make('button', { 'data-testid': 'model-selector-trigger', 'aria-label': 'Settings' }, 'Settings');
  const effortBtn = make('button', { 'data-effort': 'high' }, 'General');
  const pulseWidget = make('div', { 'data-pulse-widget': 'true', 'aria-label': 'Settings' }, 'Overview');
  const pulseBar = make('div', { id: 'ag-pulse-status-bar', 'aria-label': 'Refresh' }, 'Settings');
  const ptRoot = make('span', { 'data-agy-powertools-root': 'management', 'aria-label': 'Settings' });
  const ptLink = make('a', { href: '/powertools' }, 'Settings');
  ptRoot.append(ptLink);
  const ptPage = make('div', { 'data-agy-management-page': 'true' }, 'Overview');
  const noTranslate = make('div', { translate: 'no', title: 'Settings' }, 'New Conversation');
  const editorInput = make('div', { contenteditable: 'true', 'aria-label': 'Message input', placeholder: 'Ask anything, @ to mention, / for actions' }, 'Settings');
  const pastedInsideEditor = make('span', { title: 'Settings' }, 'Files');
  editorInput.append(pastedInsideEditor);
  const searchInput = make('input', { placeholder: 'Search Conversations', title: 'Search Conversations' }, 'Files');
  const textarea = make('textarea', { placeholder: 'Ask anything, @ to mention, / for actions' }, 'Settings');
  const teamworkFrame = make('iframe', { 'data-testid': 'teamwork-frame', title: 'Settings' }, 'Settings');
  const pathSpan = make('span', {}, '/Users/mac/Settings');

  dom.doc.body.append(
    safeNav, safeCancelTask, cancelGuardBtn, sidebarRow,
    codeBlock, monaco, xterm, chatProse, userBubble, filePill, fileTitle, breadcrumb,
    modelBtn, effortBtn, pulseWidget, pulseBar, ptRoot, ptPage, noTranslate, editorInput, searchInput, textarea,
    teamworkFrame, pathSpan
  );

  const ctrl = createHostI18n({
    dictionary: builtinDict,
    overrides: { Cancel: '取消' }, // Must STILL NOT mutate aria-label="Cancel"
    document: dom.doc,
    window: dom.win,
    MutationObserver: dom.MutationObserver,
    NodeFilter: dom.NodeFilter,
    enabled: true,
  });

  // Safe chrome translated
  assert.equal(safeNav.textContent, '新建对话');
  assert.equal(safeNav.getAttribute('aria-label'), '新建对话');
  assert.equal(safeNav.getAttribute('title'), '设置');
  assert.equal(safeCancelTask.getAttribute('aria-label'), '取消任务');
  assert.equal(safeCancelTask.textContent, '取消步骤');
  assert.equal(convStatus.textContent, '进行中', 'Non-.truncate status chip in row translates');
  assert.equal(editorInput.getAttribute('aria-label'), '消息输入', 'Editor aria-label allowed');
  assert.equal(searchInput.getAttribute('placeholder'), '搜索对话', 'Input placeholder allowed');
  assert.equal(textarea.getAttribute('placeholder'), '输入任何内容，@ 提及，/ 执行操作');

  // Host bug guard
  assert.equal(cancelGuardBtn.getAttribute('aria-label'), 'Cancel', 'aria-label === Cancel MUST remain untouched');
  assert.equal(cancelGuardBtn.getAttribute('title'), '关闭');

  // Strict exclusions untouched
  assert.equal(convTitle.textContent, 'Settings');
  assert.equal(codeInner.textContent, 'Settings');
  assert.equal(monacoLine.textContent, 'Files');
  assert.equal(xterm.textContent, 'Terminal');
  assert.equal(chatP.textContent, 'Overview');
  assert.equal(userBubble.textContent, 'Allow');
  assert.equal(filePill.textContent, 'Settings');
  assert.equal(fileTitle.textContent, 'Review');
  assert.equal(breadcrumb.textContent, 'Files');
  assert.equal(modelBtn.textContent, 'Settings');
  assert.equal(modelBtn.getAttribute('aria-label'), 'Settings');
  assert.equal(effortBtn.textContent, 'General');
  assert.equal(pulseWidget.textContent, 'Overview');
  assert.equal(pulseWidget.getAttribute('aria-label'), 'Settings');
  assert.equal(pulseBar.textContent, 'Settings');
  assert.equal(pulseBar.getAttribute('aria-label'), 'Refresh');
  assert.equal(ptLink.textContent, 'Settings', 'agy-powertools root subtree must remain untouched');
  assert.equal(ptRoot.getAttribute('aria-label'), 'Settings');
  assert.equal(ptPage.textContent, 'Overview', 'agy-powertools management page must remain untouched');
  assert.equal(noTranslate.textContent, 'New Conversation', 'translate="no" nodes must remain untouched');
  assert.equal(noTranslate.getAttribute('title'), 'Settings');
  assert.equal(editorInput.childNodes[0].nodeValue, 'Settings', 'Contenteditable text untouched');
  assert.equal(pastedInsideEditor.getAttribute('title'), 'Settings', 'Descendants inside contenteditable untouched');
  assert.equal(pastedInsideEditor.textContent, 'Files');
  assert.equal(searchInput.childNodes[0].nodeValue, 'Files');
  assert.equal(textarea.childNodes[0].nodeValue, 'Settings');
  assert.equal(teamworkFrame.getAttribute('title'), 'Settings');
  assert.equal(teamworkFrame.textContent, 'Settings');
  assert.equal(pathSpan.textContent, '/Users/mac/Settings');

  // Nested iframe without allowNested must remain inert
  const nestedDom = createTestDom({ top: false });
  const nestedBtn = nestedDom.doc.createElement('button');
  nestedBtn.textContent = 'Settings';
  nestedDom.doc.body.append(nestedBtn);
  const nestedCtrl = createHostI18n({
    dictionary: builtinDict,
    document: nestedDom.doc,
    window: nestedDom.win,
    MutationObserver: nestedDom.MutationObserver,
    NodeFilter: nestedDom.NodeFilter,
    allowNested: false,
  });
  assert.equal(nestedCtrl.setEnabled(true), false);
  assert.equal(nestedBtn.textContent, 'Settings');

  ctrl.dispose();
});

test('lossless WeakMap hot toggle restores 100% original English DOM, leaves zero residue attributes, and emits zero idle mutations', () => {
  const dom = createTestDom();
  const btn = dom.doc.createElement('button');
  btn.setAttribute('aria-label', 'Refresh');
  btn.setAttribute('title', 'Reload app');
  btn.textContent = '  General  ';
  const input = dom.doc.createElement('input');
  input.setAttribute('placeholder', 'Search Conversations');
  dom.doc.body.append(btn, input);

  const ctrl = createHostI18n({
    dictionary: builtinDict,
    document: dom.doc,
    window: dom.win,
    MutationObserver: dom.MutationObserver,
    NodeFilter: dom.NodeFilter,
  });

  // Toggle ON
  assert.equal(ctrl.setEnabled(true), true);
  assert.equal(btn.textContent, '  通用  ');
  assert.equal(btn.getAttribute('aria-label'), '刷新');
  assert.equal(btn.getAttribute('title'), '重新加载应用');
  assert.equal(input.getAttribute('placeholder'), '搜索对话');
  assert.equal([...btn.attributes.keys()].some(k => k.startsWith('data-ag-orig')), false, 'No residue data-ag-orig attributes');

  // Initial scan runs before observer attachment, leaving zero pending idle mutations.
  assert.equal(dom.flushObservers(), 0, 'Zero idle mutation loop after initial translation');

  // Dynamic incremental mutation adds new node while enabled
  const late = dom.doc.createElement('span');
  late.textContent = 'Thought for 4s';
  dom.doc.body.append(late);
  dom.flushObservers();
  assert.equal(late.textContent, '思考了 4s');
  assert.equal(dom.flushObservers(), 0);

  // If host changes a translated node to an untranslated dynamic string while ON, disabling must NOT clobber it
  const dynamicNode = dom.doc.createElement('span');
  dynamicNode.textContent = 'Automations';
  dom.doc.body.append(dynamicNode);
  dom.flushObservers();
  assert.equal(dynamicNode.textContent, '自动化');
  dynamicNode.childNodes[0].nodeValue = 'Custom User Label';
  dom.flushObservers();
  assert.equal(dynamicNode.textContent, 'Custom User Label');

  // Live override update while enabled
  ctrl.setOverrides({ General: '基本设置' });
  assert.equal(btn.textContent, '  基本设置  ');

  // Hot toggle OFF -> 100% lossless restore via WeakMap
  assert.equal(ctrl.setEnabled(false), false);
  assert.equal(btn.textContent, '  General  ');
  assert.equal(btn.getAttribute('aria-label'), 'Refresh');
  assert.equal(btn.getAttribute('title'), 'Reload app');
  assert.equal(input.getAttribute('placeholder'), 'Search Conversations');
  assert.equal(late.textContent, 'Thought for 4s');
  assert.equal(dynamicNode.textContent, 'Custom User Label');
  assert.deepEqual(ctrl.stats(), { enabled: false, translatedTextNodes: 0, translatedAttributes: 0 });

  // Adding new English nodes while OFF does nothing
  const afterOff = dom.doc.createElement('button');
  afterOff.textContent = 'Plugins';
  dom.doc.body.append(afterOff);
  assert.equal(dom.flushObservers(), 0);
  assert.equal(afterOff.textContent, 'Plugins');
});

test('Antigravity 2.34.0 Settings modal, Model selector & Thinking effort popover translate accurately and restore losslessly', () => {
  const dom = createTestDom();
  const make = (tag, attrs = {}, text = '') => {
    const el = dom.doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text) el.textContent = text;
    return el;
  };

  // Composer trigger must remain untouched so inline widget model detection never breaks
  const trigger = make('button', { 'data-testid': 'model-selector-trigger', 'aria-label': 'Select model, current: Gemini 4 Hydrogen Extra High' }, 'Gemini 4 Hydrogen Extra High');

  // Standalone UI button "New" vs prose "Low/Medium/High/Notice"
  const newBtn = make('button', {}, 'New');
  const proseNotice = make('span', {}, 'Notice');
  const proseMedium = make('span', {}, 'Medium');

  // Model selector panel + nested Thinking effort menu
  const modelPanel = make('div', { 'data-testid': 'model-selector-panel' });
  const modelHeader = make('div', { 'data-testid': 'model-selector-header' }, 'Model');
  const modelName = make('span', { 'data-testid': 'model-selector-effort-group', 'data-model-base': 'Gemini 4 Hydrogen' }, 'Gemini 4 Hydrogen');
  const modelEffort = make('span', { class: 'opacity-70' }, 'Extra High');
  const newBadge = make('div', { class: 'rounded-full bg-secondary' });
  const newBadgeText = make('span', {}, 'New');
  newBadge.append(newBadgeText);
  const orchRow = make('div', { 'data-testid': 'model-selector-orchestrator' });
  const orchLabel = make('span', {}, 'Orchestrator');
  const orchModel = make('span', { 'data-testid': 'model-selector-orchestrator-model' }, 'Gemini 4 Neon Extra High');
  orchRow.append(orchLabel, orchModel);
  const noticeItem = make('div', { 'data-testid': 'model-selector-item' });
  const noticeBadge = make('span', {}, 'Notice');
  const unavailItem = make('div', { 'data-testid': 'model-selector-item' });
  const unavailBadge = make('span', {}, 'Unavailable');
  const viewUsage = make('button', { 'data-testid': 'model-selector-item' }, 'View Usage');
  noticeItem.append(noticeBadge);
  unavailItem.append(unavailBadge);
  modelPanel.append(modelHeader, modelName, modelEffort, newBadge, orchRow, noticeItem, unavailItem, viewUsage);

  const effortSubmenu = make('div', { role: 'menu' });
  const effortTitle = make('div', {}, 'Thinking effort');
  const optLow = make('span', { 'data-testid': 'model-selector-effort-option', 'data-effort': 'low' }, 'Low');
  const optMed = make('span', { 'data-testid': 'model-selector-effort-option', 'data-effort': 'medium' }, 'Medium');
  const optHigh = make('span', { 'data-testid': 'model-selector-effort-option', 'data-effort': 'high' }, 'High');
  effortSubmenu.append(effortTitle, optLow, optMed, optHigh);

  // Settings modal sidebar + general body + shortcuts + account
  const settingsSidebar = make('div', { 'data-testid': 'settings-sidebar' });
  const navGeneral = make('button', { 'data-testid': 'settings-nav-item-General' }, 'General');
  const navApp = make('button', { 'data-testid': 'settings-nav-item-App' }, 'Application');
  const navShortcuts = make('button', { 'data-testid': 'settings-nav-item-Shortcuts' }, 'Shortcuts');
  const navModels = make('button', { 'data-testid': 'settings-nav-item-Models' }, 'Models');
  const navBrowser = make('button', { 'data-testid': 'settings-nav-item-Browser' }, 'Browser');
  const navNotInProj = make('h2', {}, 'Not in Project');
  const navFeedback = make('button', { 'data-testid': 'settings-nav-item-Provide Feedback' }, 'Give Feedback');
  const userProj = make('button', { 'data-testid': 'settings-nav-item-antigrative-dashboard' }, 'antigrative-dashboard');
  const collideProj = make('button', { 'data-testid': 'settings-nav-item-Review' }, 'Review');
  const accBtn = make('button', { 'data-testid': 'settings-nav-item-Account' }, 'Hari Shiva');
  settingsSidebar.append(navGeneral, navApp, navShortcuts, navModels, navBrowser, navNotInProj, navFeedback, userProj, collideProj, accBtn);

  const settingsBody = make('div', { class: 'settings-body' });
  const desc = make('p', {}, 'Configure agent execution, queued message delivery, and permissions.');
  const layoutH = make('h2', {}, 'Interface Layout');
  const kwTitle = make('div', {}, 'Knowledge Work');
  const seTitle = make('div', {}, 'Software Engineering');
  const thisComp = make('div', {}, 'This computer');
  const queued = make('div', {}, 'Queued messages');
  const sendImm = make('button', {}, 'Send Immediately');
  const learnWrap = make('p', {});
  const learnSpan = make('span', {}, 'Configure what the agent can do in local and remote conversations. ');
  const learnLink = make('a', {}, 'Learn more');
  learnWrap.append(learnSpan, learnLink, '.');
  const longDeleteDesc = make('p', {}, 'Permanently delete your remote conversations, projects, scheduled tasks, connected plugins and settings. Data in the desktop app and your Google account are not affected.');
  const breakdownPattern = make('button', {}, 'Show 58 breakdowns');
  const shortcutAria = make('button', { 'aria-label': 'Shortcut ⌘, for Open Settings' }, '');
  const splitMultiText = make('div', {});
  splitMultiText.append('Work locally ', 'on main');
  settingsBody.append(desc, layoutH, kwTitle, seTitle, thisComp, queued, sendImm, learnWrap, longDeleteDesc, breakdownPattern, shortcutAria, splitMultiText);

  dom.doc.body.append(trigger, newBtn, proseNotice, proseMedium, modelPanel, effortSubmenu, settingsSidebar, settingsBody);

  const ctrl = createHostI18n({
    dictionary: builtinDict,
    document: dom.doc,
    window: dom.win,
    MutationObserver: dom.MutationObserver,
    NodeFilter: dom.NodeFilter,
    enabled: true,
  });

  // Model selector trigger and model names untouched; menu chrome & efforts translated
  assert.equal(trigger.textContent, 'Gemini 4 Hydrogen Extra High');
  assert.equal(modelName.textContent, 'Gemini 4 Hydrogen');
  assert.equal(orchModel.textContent, 'Gemini 4 Neon Extra High');
  assert.equal(modelHeader.textContent, '模型');
  assert.equal(modelEffort.textContent, '超高');
  assert.equal(newBadgeText.textContent, '最新');
  assert.equal(orchLabel.textContent, '编排器');
  assert.equal(noticeBadge.textContent, '提示');
  assert.equal(unavailBadge.textContent, '不可用');
  assert.equal(viewUsage.textContent, '查看用量');
  assert.equal(effortTitle.textContent, '推理强度');
  assert.equal(optLow.textContent, '低');
  assert.equal(optMed.textContent, '中');
  assert.equal(optHigh.textContent, '高');

  // Unscoped prose ambiguous words untouched; standalone button "New" stays "新建"
  assert.equal(newBtn.textContent, '新建');
  assert.equal(proseNotice.textContent, 'Notice');
  assert.equal(proseMedium.textContent, 'Medium');

  // Settings sidebar + user project isolation + Settings body + patterns + split text
  assert.equal(navApp.textContent, '应用设置');
  assert.equal(navShortcuts.textContent, '快捷键');
  assert.equal(navModels.textContent, '模型配置');
  assert.equal(navBrowser.textContent, '浏览器');
  assert.equal(navNotInProj.textContent, '未归属项目');
  assert.equal(navFeedback.textContent, '提供反馈');
  assert.equal(userProj.textContent, 'antigrative-dashboard');
  assert.equal(collideProj.textContent, 'Review', 'User project matching a dictionary word stays untouched');
  assert.equal(accBtn.textContent, 'Hari Shiva', 'Account profile info stays untouched');
  assert.equal(desc.textContent, '配置智能体执行策略、排队消息发送规则及权限。');
  assert.equal(layoutH.textContent, '界面布局');
  assert.equal(kwTitle.textContent, '知识工作');
  assert.equal(seTitle.textContent, '软件工程');
  assert.equal(thisComp.textContent, '此电脑');
  assert.equal(queued.textContent, '排队消息');
  assert.equal(sendImm.textContent, '立即发送');
  assert.equal(learnLink.textContent, '了解更多');
  assert.equal(learnWrap.childNodes[2].nodeValue, '。');
  assert.notEqual(longDeleteDesc.textContent, 'Permanently delete your remote conversations, projects, scheduled tasks, connected plugins and settings. Data in the desktop app and your Google account are not affected.');
  assert.equal(breakdownPattern.textContent, '显示 58 个明细');
  assert.equal(shortcutAria.getAttribute('aria-label'), '快捷键 ⌘,：打开设置');
  assert.equal(splitMultiText.textContent, '在 main 上本地工作');

  // Lossless toggle OFF restores all nodes cleanly
  ctrl.setEnabled(false);
  assert.equal(modelHeader.textContent, 'Model');
  assert.equal(modelEffort.textContent, 'Extra High');
  assert.equal(newBadgeText.textContent, 'New');
  assert.equal(newBtn.textContent, 'New');
  assert.equal(optLow.textContent, 'Low');
  assert.equal(navApp.textContent, 'Application');
  assert.equal(learnWrap.childNodes[2].nodeValue, '.');
  assert.equal(splitMultiText.textContent, 'Work locally on main');
  assert.equal(shortcutAria.getAttribute('aria-label'), 'Shortcut ⌘, for Open Settings');
  assert.deepEqual(ctrl.stats(), { enabled: false, translatedTextNodes: 0, translatedAttributes: 0 });
  ctrl.dispose();
});

test('host i18n dictionary covers Antigravity 2.35–2.38 UI additions cleanly', () => {
  const ctrl = createHostI18n({ dictionary: builtinDict });
  for (const label of [
    'Hide snow',
    'Hide name and email',
    'Same conversation each run',
    'New conversation each run',
    'Cookie name',
    'Cookies by Site',
    'Site Access',
    'Gemini API Key',
    'Orchestrator model selection',
    'Show Plugins',
    'Show Project',
  ]) {
    const translated = ctrl.translate(label);
    assert.ok(translated && translated !== label, `Expected 2.38.0 label to translate: ${label}`);
  }
  ctrl.dispose();
});

test('Antigravity 2.38.0 Context Window panel localizes scoped labels, split text, and aria-labels losslessly', () => {
  const dom = createTestDom();
  const make = (tag, attrs = {}, text = '') => {
    const el = dom.doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text) el.textContent = text;
    return el;
  };

  // DOM shape captured from Antigravity 2.38.0: React splits the percent and token lines into text nodes.
  const panel = make('div', { 'data-testid': 'context-usage-panel' });
  const title = make('div', { class: 'font-medium text-muted-foreground' }, 'Context Window');
  const usedSpan = make('span', {});
  usedSpan.append('20', '% used');
  const tokensSpan = make('span', { class: 'text-muted-foreground' });
  tokensSpan.append('137.1K', ' of', ' ', '840K', ' tokens');
  const bar = make('div', { role: 'img', 'aria-label': '20% of the context window used' });
  const list = make('dl', {});
  const dtTools = make('dt', {}, 'Instructions and tools');
  const ddTools = make('dd', {}, '46.2K');
  const dtConversation = make('dt', {}, 'Conversation');
  const ddConversation = make('dd', {}, '53.8K');
  const dtFree = make('dt', {}, 'Free');
  const ddFree = make('dd', {}, '412K');
  list.append(dtTools, ddTools, dtConversation, ddConversation, dtFree, ddFree);
  panel.append(title, usedSpan, tokensSpan, bar, list);

  const indicator = make('button', { 'data-testid': 'context-usage-indicator', 'aria-label': 'Context window 20% full' });
  const indicatorCompacted = make('button', { 'data-testid': 'context-usage-indicator', 'aria-label': 'Context window about 20% full, compacted since the last response' });
  const billingFree = make('span', { class: 'rounded-full' }, 'Free');
  const settingsContextWindow = make('div', {}, 'Context Window');
  dom.doc.body.append(panel, indicator, indicatorCompacted, billingFree, settingsContextWindow);

  const ctrl = createHostI18n({
    dictionary: builtinDict,
    document: dom.doc,
    window: dom.win,
    MutationObserver: dom.MutationObserver,
    NodeFilter: dom.NodeFilter,
    enabled: true,
  });

  assert.equal(title.textContent, '上下文窗口');
  assert.equal(usedSpan.textContent, '20% 已用');
  assert.equal(usedSpan.childNodes.length, 2, 'percent span keeps both text nodes');
  assert.equal(usedSpan.childNodes[1].nodeValue, '% 已用');
  // Static fragments translate in place so React value updates never lose "of"/"tokens".
  assert.equal(tokensSpan.textContent, '137.1K / 840K 个 Token');
  assert.deepEqual(tokensSpan.childNodes.map(n => n.nodeValue), ['137.1K', ' /', ' ', '840K', ' 个 Token']);
  assert.equal(bar.getAttribute('aria-label'), '上下文窗口已用 20%');
  assert.equal(dtTools.textContent, '指令与工具');
  assert.equal(dtConversation.textContent, '会话');
  assert.equal(dtFree.textContent, '剩余');
  assert.equal(ddFree.textContent, '412K');
  assert.equal(indicator.getAttribute('aria-label'), '上下文窗口已用 20%');
  assert.equal(indicatorCompacted.getAttribute('aria-label'), '上下文窗口已用约 20%，上次回复后已压缩');
  assert.equal(billingFree.textContent, 'Free', 'Free outside the panel stays untouched');
  assert.equal(settingsContextWindow.textContent, '上下文窗口大小', 'global Context Window wording stays for settings');

  // React rewrites only the numeric text nodes in place; static fragments must stay localized.
  usedSpan.childNodes[0].nodeValue = '18';
  tokensSpan.childNodes[0].nodeValue = '150K';
  tokensSpan.childNodes[3].nodeValue = '1M';
  dom.flushObservers();
  assert.equal(usedSpan.textContent, '18% 已用');
  assert.equal(tokensSpan.textContent, '150K / 1M 个 Token');

  ctrl.setEnabled(false);
  assert.equal(title.textContent, 'Context Window');
  assert.equal(usedSpan.textContent, '18% used');
  assert.equal(usedSpan.childNodes[1].nodeValue, '% used');
  assert.equal(tokensSpan.textContent, '150K of 1M tokens');
  assert.equal(bar.getAttribute('aria-label'), '20% of the context window used');
  assert.equal(dtFree.textContent, 'Free');
  assert.equal(indicator.getAttribute('aria-label'), 'Context window 20% full');
  assert.equal(indicatorCompacted.getAttribute('aria-label'), 'Context window about 20% full, compacted since the last response');
  assert.equal(settingsContextWindow.textContent, 'Context Window');
  ctrl.dispose();
});

test('hostUiLocalization trilingual copy, validation, persistence, and runtime bridge work end-to-end', async t => {
  // 1. Trilingual copy check across en / zh-CN / zh-TW
  for (const locale of ['en', 'zh-CN', 'zh-TW']) {
    const lang = createDashboardI18n(locale);
    assert.ok(lang.t('hostUiLocalization').length > 0);
    assert.ok(lang.t('hostUiLocalizationHint').length > 0);
    assert.ok(lang.t('hostUiLocalizationOn').length > 0);
    assert.ok(lang.t('hostUiLocalizationOff').length > 0);
    assert.ok(lang.t('hostUiLocalizationSaveFailed').length > 0);
  }
  assert.equal(createDashboardI18n('en').t('hostUiLocalization'), 'Host UI Chinese');
  assert.equal(createDashboardI18n('zh-CN').t('hostUiLocalization'), '宿主界面汉化');
  assert.equal(createDashboardI18n('zh-TW').t('hostUiLocalization'), '宿主介面漢化');

  // 2. Preference persistence & validation
  const dir = await mkdtemp(join(tmpdir(), 'ag-pref-host-i18n-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'preferences.json');
  const store = new PreferencesStore({ file });
  const initial = await store.get();
  assert.equal(Object.hasOwn(initial, 'hostUiLocalization'), false);
  assert.equal(createDashboardI18n().normalizeHostUiLocalization(initial.hostUiLocalization), false);

  assert.equal(validateHostUiLocalization(true), true);
  assert.equal(validateHostUiLocalization(false), false);
  for (const bad of ['true', 'false', 1, 0, null, {}, []]) {
    assert.throws(() => validateHostUiLocalization(bad));
    await assert.rejects(store.set({ hostUiLocalization: bad }));
  }

  await store.set({ hostUiLocalization: true });
  assert.equal((await new PreferencesStore({ file }).get()).hostUiLocalization, true);
  await store.set({ language: 'zh-TW' });
  assert.equal((await store.get()).hostUiLocalization, true);
  await store.set({ hostUiLocalization: false });
  assert.equal((await new PreferencesStore({ file }).get()).hostUiLocalization, false);
  await writeFile(file, JSON.stringify({ schema: 1, language: 'en', hostUiLocalization: 'yes', revision: 7 }));
  assert.equal(Object.hasOwn(await store.get(), 'hostUiLocalization'), false);

  // 3. Controller sync / error retention
  const lang = createDashboardI18n('en');
  let fail = false, rev = 1;
  const ctrl = lang.connectHostUiLocalization({
    initial: false,
    write: async input => {
      if (fail) throw new Error('disk full');
      return { language: 'en', hostUiLocalization: input.hostUiLocalization, revision: ++rev };
    },
  });
  assert.equal(ctrl.enabled, false);
  await ctrl.choose(true);
  assert.equal(ctrl.enabled, true);
  assert.equal(ctrl.error, false);
  ctrl.sync({ language: 'en', hostUiLocalization: false, revision: 1 });
  assert.equal(ctrl.enabled, true, 'Stale revision cannot revert newer choice');
  fail = true;
  await ctrl.choose(false);
  assert.equal(ctrl.enabled, false);
  assert.equal(ctrl.error, true);
  ctrl.dispose();

  // 4. RuntimeUi preferences + host-i18n override RPC + cross-session push
  const overrideFile = join(dir, 'host-i18n-override.json');
  await writeFile(overrideFile, JSON.stringify({ Settings: '自定义设置' }));
  class FakeConn {
    constructor(opts) { this.opts = opts; this.calls = []; this.closed = false; }
    async open() { return this; }
    async command(method, params = {}) {
      this.calls.push({ method, params });
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'main' } } };
      if (method === 'Runtime.enable') this.opts.onEvent({ method: 'Runtime.executionContextCreated', params: { context: { id: 7, origin: 'https://127.0.0.1:5000', auxData: { isDefault: true, frameId: 'main' } } } });
      if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 's1' };
      if (method === 'Runtime.evaluate') return { result: { value: { mounted: true, installed: true, bridge: true } } };
      return {};
    }
    close() { this.closed = true; }
  }
  const conns = [];
  const ui = new RuntimeUi({
    snapshot: async () => ({ connection: 'live', groups: [], speed: null }),
    source: makeRendererSource('module.exports = function(){return {};};', 'module.exports = function(){};'),
    preferences: store,
    overrideFiles: [overrideFile],
    discover: async () => [{ type: 'page', url: 'https://127.0.0.1:5000/c/chat', webSocketDebuggerUrl: 'ws://127.0.0.1:9123/devtools/page/one' }],
    connect: (_, opts) => { const c = new FakeConn(opts); conns.push(c); return c; },
  });
  await ui.tick();
  const c = conns[0];
  await ui.event(c, { method: 'Runtime.bindingCalled', params: { name: ui.binding, executionContextId: 7, payload: JSON.stringify({ id: 1, type: 'preferences', input: { hostUiLocalization: true } }) } });
  assert.equal((await store.get()).hostUiLocalization, true);
  assert.ok(c.calls.some(x => x.params.expression?.includes('"hostUiLocalization":true')));
  await ui.event(c, { method: 'Runtime.bindingCalled', params: { name: ui.binding, executionContextId: 7, payload: JSON.stringify({ id: 2, type: 'host-i18n', input: {} }) } });
  assert.ok(c.calls.some(x => x.params.expression?.includes('自定义设置')));
  await ui.pushPreferences({ language: 'en', hostUiLocalization: false, revision: 99 });
  assert.ok(c.calls.some(x => x.params.expression?.includes('__agPulseOnPreferences')));
  await ui.stop();
});

test('swarm chrome scoped labels translate while board posts, roster, raw dumps and narrator output stay untouched', () => {
  const dom = createTestDom();
  const make = (tag, attrs = {}, text = '') => {
    const el = dom.doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text) el.textContent = text;
    return el;
  };

  // Board frame skeleton mirroring the language-server-embedded swarm board.
  const board = make('div', { 'data-testid': 'swarm-board' });
  const live = make('span', { 'data-testid': 'swarm-live', title: 'Updates automatically' });
  const liveLabel = make('span', {}, 'Live');
  live.append(liveLabel);
  const tabs = make('nav', { 'data-testid': 'swarm-tabs' });
  const tabBoard = make('button', { 'data-testid': 'swarm-tab-feed' }, 'Board');
  const tabMembers = make('button', { 'data-testid': 'swarm-tab-members' }, 'Members');
  const tabGraph = make('button', { 'data-testid': 'swarm-tab-graph' }, 'Graph');
  const tabRaw = make('button', { 'data-testid': 'swarm-tab-raw' }, 'Raw');
  tabs.append(tabBoard, tabMembers, tabGraph, tabRaw);
  const search = make('input', { 'data-testid': 'swarm-search', placeholder: 'Search', 'aria-label': 'Search posts' });
  const filters = make('div', { 'data-testid': 'swarm-filters' });
  const followLabel = make('span', {}, 'Follow');
  filters.append(followLabel);
  const hideInactive = make('span', {}, 'Hide inactive');
  const expandAll = make('span', {}, 'Expand @all');
  const exportBtn = make('button', { 'data-testid': 'swarm-graph-export-gif', title: 'Export graph replay as an animated GIF' });
  const exportLabel = make('span', {}, 'Export GIF');
  exportBtn.append(exportLabel);
  const jumpLatest = make('button', { 'data-testid': 'swarm-jump-latest' }, 'Latest');

  // Dynamic content zones that must never be rewritten.
  const title = make('h1', { 'data-testid': 'swarm-title' }, 'Live');
  const feed = make('div', { 'data-testid': 'swarm-feed' });
  const post = make('div', { 'data-testid': 'swarm-message' });
  const postBody = make('div', { class: 'msg-body' }, 'Board is ready, follow the Graph and Export GIF');
  post.append(postBody);
  feed.append(post);
  const members = make('div', { 'data-testid': 'swarm-members' });
  const memberRow = make('div', {}, 'Board');
  members.append(memberRow);
  const agents = make('div', { 'data-testid': 'swarm-agents' });
  const chip = make('button', { title: 'Click to hide from the board' }, 'worker-Live');
  agents.append(chip);
  const raw = make('pre', { 'data-testid': 'swarm-raw' }, '{"name":"Board","status":"Live"}');
  const overview = make('div', { 'data-testid': 'swarm-overview' });
  const narratorNote = make('div', {}, 'Follow');
  overview.append(narratorNote);
  const channelTabs = make('div', { 'data-testid': 'swarm-channel-tabs' });
  const chanTab = make('button', { 'data-testid': 'swarm-channel-tab' }, 'Follow');
  channelTabs.append(chanTab);

  // The graph replay caption re-renders the current post's author and full
  // markdown body outside every swarm-* testid container; it must stay immune
  // even to scoped words, multi-sentence merges and dynamic patterns.
  const caption = make('div', { class: 'msg replay-caption' });
  const captionAuthor = make('span', { class: 'msg-author' }, 'worker-7');
  const captionBody = make('div', { class: 'msg-body' }, 'Copied. Open in new tab');
  const captionPattern = make('div', { class: 'msg-body' }, 'Error from Swarm Worker (worker-3)');
  caption.append(captionAuthor, captionBody, captionPattern);

  board.append(live, tabs, search, filters, hideInactive, expandAll, exportBtn, jumpLatest, title, feed, members, agents, raw, overview, channelTabs, caption);
  dom.doc.body.append(board);

  const ctrl = createHostI18n({
    dictionary: builtinDict,
    document: dom.doc,
    window: dom.win,
    MutationObserver: dom.MutationObserver,
    NodeFilter: dom.NodeFilter,
    swarmContext: true,
    allowNested: true,
    enabled: true,
  });

  // Fixed chrome translated via scoped entries.
  assert.equal(liveLabel.textContent, '实时');
  assert.equal(live.getAttribute('title'), '自动更新');
  assert.equal(tabBoard.textContent, '讨论板');
  assert.equal(tabMembers.textContent, '成员');
  assert.equal(tabGraph.textContent, '图谱');
  assert.equal(tabRaw.textContent, '原始数据');
  assert.equal(search.getAttribute('placeholder'), '搜索');
  assert.equal(search.getAttribute('aria-label'), '搜索消息');
  assert.equal(followLabel.textContent, '跟随');
  assert.equal(hideInactive.textContent, '隐藏不活跃');
  assert.equal(expandAll.textContent, '展开 @all');
  assert.equal(exportLabel.textContent, '导出 GIF');
  assert.equal(exportBtn.getAttribute('title'), '将图谱回放导出为 GIF 动图');
  assert.equal(jumpLatest.textContent, '最新');

  // Dynamic content zones never rewritten, even for exact-scoped words.
  assert.equal(title.textContent, 'Live', 'Swarm title holds the user-chosen swarm name');
  assert.equal(postBody.textContent, 'Board is ready, follow the Graph and Export GIF', 'Agent-authored post text untouched');
  assert.equal(memberRow.textContent, 'Board', 'Member roster rows untouched');
  assert.equal(chip.textContent, 'worker-Live', 'Member filter chips untouched');
  assert.equal(chip.getAttribute('title'), 'Click to hide from the board');
  assert.equal(raw.textContent, '{"name":"Board","status":"Live"}', 'Raw JSON dump untouched');
  assert.equal(narratorNote.textContent, 'Follow', 'Narrator overview output untouched');
  assert.equal(chanTab.textContent, 'Follow', 'Dynamic channel tabs untouched');
  assert.equal(captionAuthor.textContent, 'worker-7', 'Replay caption author untouched');
  assert.equal(captionBody.textContent, 'Copied. Open in new tab', 'Replay caption post body untouched even for multi-sentence exact matches');
  assert.equal(captionPattern.textContent, 'Error from Swarm Worker (worker-3)', 'Replay caption untouched even for dynamic patterns');

  // Late-arriving posts added through the mutation observer stay untouched.
  const latePost = make('div', { 'data-testid': 'swarm-message' }, 'Live');
  feed.append(latePost);
  const lateCaption = make('div', { class: 'msg-body' }, 'Follow');
  caption.append(lateCaption);
  dom.flushObservers();
  assert.equal(latePost.textContent, 'Live', 'Observed dynamic additions stay untouched');
  assert.equal(lateCaption.textContent, 'Follow', 'Observed replay caption re-renders stay untouched');

  // Late chrome insertions still translate.
  const lateFilter = make('span', {}, 'Hide inactive');
  filters.append(lateFilter);
  dom.flushObservers();
  assert.equal(lateFilter.textContent, '隐藏不活跃', 'Observed chrome additions translate');

  // Hot toggle restores the chrome losslessly and never touched dynamic zones.
  ctrl.setEnabled(false);
  assert.equal(liveLabel.textContent, 'Live');
  assert.equal(tabBoard.textContent, 'Board');
  assert.equal(postBody.textContent, 'Board is ready, follow the Graph and Export GIF');
  assert.equal(raw.textContent, '{"name":"Board","status":"Live"}');
  ctrl.dispose();
});

test('swarm frame chrome also translates without swarmContext when inside swarm testid containers in the hub document', () => {
  const dom = createTestDom();
  const make = (tag, attrs = {}, text = '') => {
    const el = dom.doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text) el.textContent = text;
    return el;
  };
  const board = make('div', { 'data-testid': 'swarm-board' });
  const tabBoard = make('button', { 'data-testid': 'swarm-tab-feed' }, 'Board');
  board.append(tabBoard);
  dom.doc.body.append(board);
  const ctrl = createHostI18n({
    dictionary: builtinDict,
    document: dom.doc,
    window: dom.win,
    MutationObserver: dom.MutationObserver,
    NodeFilter: dom.NodeFilter,
    enabled: true,
  });
  assert.equal(tabBoard.textContent, '讨论板', 'testid ancestry scopes swarm entries without the frame flag');

  // The same short words outside any swarm container stay English.
  const stray = make('div', {}, 'Live');
  const strayFollow = make('button', {}, 'Follow');
  dom.doc.body.append(stray, strayFollow);
  dom.flushObservers();
  assert.equal(stray.textContent, 'Live');
  assert.equal(strayFollow.textContent, 'Follow');
  ctrl.dispose();
});

test('swarm translation-only targets attach without binding or widget and refresh the enable signal', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ag-swarm-i18n-'));
  const file = join(dir, 'preferences.json');
  const store = new PreferencesStore({ file });
  await store.set({ hostUiLocalization: true });

  class FakeSwarmConn {
    constructor(opts, swarm) { this.opts = opts; this.swarm = swarm; this.calls = []; this.closed = false; }
    async open() { return this; }
    async command(method, params = {}) {
      this.calls.push({ method, params });
      const frameId = this.swarm ? 'swarm-frame' : 'main';
      const origin = this.swarm ? 'plugin://swarm-hash' : 'https://127.0.0.1:5000';
      const contextId = this.swarm ? 11 : 7;
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: frameId } } };
      if (method === 'Runtime.enable') this.opts.onEvent({ method: 'Runtime.executionContextCreated', params: { context: { id: contextId, origin, auxData: { isDefault: true, frameId } } } });
      if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 'pre-' + this.calls.length };
      if (method === 'Runtime.evaluate') {
        if (typeof params.expression === 'string' && params.expression.includes('swarm-board') && params.expression.includes('swarm-empty-state')) {
          return { result: { value: this.swarm !== 'nonswarm' } };
        }
        return { result: { value: { mounted: true, installed: true, bridge: true } } };
      }
      return {};
    }
    close() { this.closed = true; }
  }
  const conns = [];
  const swarmSource = 'window.__agPulseSwarmMarker=1;';
  const ui = new RuntimeUi({
    snapshot: async () => ({ connection: 'live', groups: [], speed: null }),
    source: makeRendererSource('module.exports = function(){return {};};', 'module.exports = function(){};'),
    preferences: store,
    swarmI18nSource: swarmSource,
    discover: async () => [
      { type: 'page', url: 'https://127.0.0.1:5000/c/chat', webSocketDebuggerUrl: 'ws://127.0.0.1:9123/devtools/page/hub' },
      { type: 'iframe', url: 'plugin://swarm-hash/?conversationId=abc', webSocketDebuggerUrl: 'ws://127.0.0.1:9123/devtools/page/frame1', swarmFrame: true },
    ],
    connect: (url, opts) => { const c = new FakeSwarmConn(opts, url.includes('frame1')); conns.push(c); return c; },
  });
  await ui.tick();
  assert.equal(conns.length, 2, 'Both hub page and swarm iframe attach');
  const hub = conns[0], swarm = conns[1];

  // Hub keeps the plain widget lifecycle; the swarm frame is translation-only.
  assert.ok(hub.calls.some(x => x.method === 'Runtime.addBinding'), 'Hub installs the bridge binding');
  const hubPreloads = hub.calls.filter(x => x.method === 'Page.addScriptToEvaluateOnNewDocument');
  assert.equal(hubPreloads.length, 1, 'Hub registers only the widget preload');
  assert.ok(!swarm.calls.some(x => x.method === 'Runtime.addBinding'), 'Swarm frame never receives the data-channel binding');
  assert.ok(!swarm.calls.some(x => x.method === 'Page.addScriptToEvaluateOnNewDocument'), 'Swarm frame receives no persistent preload');
  const swarmEvals = swarm.calls.filter(x => x.method === 'Runtime.evaluate').map(x => x.params.expression || '');
  assert.ok(swarmEvals.some(x => x.includes('swarm-board') && x.includes('swarm-empty-state')), 'Swarm frame is probed for board markers before injection');
  assert.ok(swarmEvals.some(x => x.includes('__agPulseSwarmMarker')), 'Bootstrap evaluated into the swarm frame context');
  assert.ok(swarmEvals.some(x => x.includes('__agPulseSwarmI18nOn=true')), 'Enable flag seeded into the swarm frame');
  const probeIdx = swarmEvals.findIndex(x => x.includes('swarm-board') && x.includes('swarm-empty-state'));
  const bootstrapIdx = swarmEvals.findIndex(x => x.includes('__agPulseSwarmMarker'));
  assert.ok(probeIdx >= 0 && bootstrapIdx > probeIdx, 'Probe strictly precedes bootstrap injection');
  const swarmCtx = swarm.calls.filter(x => x.method === 'Runtime.evaluate' && x.params.contextId === 11);
  assert.ok(swarmCtx.length > 0, 'Swarm bootstrap is scoped to the plugin frame execution context');
  assert.ok(hub.calls.filter(x => x.method === 'Runtime.evaluate').every(x => !(x.params.expression || '').includes('__agPulseSwarmMarker')), 'Hub document never receives the swarm bootstrap');

  // Preference pushes broadcast the enable flag into the swarm frame context.
  conns.forEach(c => { c.calls = c.calls.filter(x => x.method !== 'Runtime.evaluate'); });
  await ui.pushPreferences({ language: 'en', hostUiLocalization: true, revision: 42 });
  assert.ok(swarm.calls.some(x => x.params.expression?.includes('__agPulseSwarmI18nOn=true') && x.params.contextId === 11), 'Swarm frame gets the refreshed enable flag');

  // Heartbeat refreshes the flag on the swarm connection without widget maintenance.
  conns.forEach(c => { c.calls = c.calls.filter(x => x.method !== 'Runtime.evaluate'); });
  const swarmSession = [...ui.sessions.values()].find(c => c.swarmFrame);
  assert.ok(swarmSession, 'Swarm frame stays attached as a translation-only session');
  swarmSession.swarmLastSeed = Date.now() - 20000;
  await ui.tick();
  assert.ok(swarm.calls.some(x => x.params.expression?.includes('__agPulseSwarmI18nOn=true')), 'Heartbeat refreshes the swarm enable flag');
  assert.ok(!swarm.calls.some(x => (x.params.expression || '').includes('__agPulseSwarmMarker')), 'Heartbeat never re-injects the bootstrap');

  await ui.stop();
  assert.ok(swarm.calls.some(x => x.params.expression?.includes('__agPulseSwarmI18nDispose')), 'Detach disposes the swarm translation controller');
});

test('non-swarm plugin iframes are probed and rejected without any injection', async () => {
  class FakeNonSwarmConn {
    constructor(opts) { this.opts = opts; this.calls = []; this.closed = false; }
    async open() { return this; }
    async command(method, params = {}) {
      this.calls.push({ method, params });
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'other-frame' } } };
      if (method === 'Runtime.enable') this.opts.onEvent({ method: 'Runtime.executionContextCreated', params: { context: { id: 21, origin: 'plugin://other-hash', auxData: { isDefault: true, frameId: 'other-frame' } } } });
      if (method === 'Runtime.evaluate') {
        if (typeof params.expression === 'string' && params.expression.includes('swarm-board')) return { result: { value: false } };
        return { result: { value: {} } };
      }
      return {};
    }
    close() { this.closed = true; }
  }
  const conns = [];
  const ui = new RuntimeUi({
    snapshot: async () => ({ connection: 'live', groups: [], speed: null }),
    source: makeRendererSource('module.exports = function(){return {};};', 'module.exports = function(){};'),
    swarmI18nSource: 'window.__agPulseSwarmMarker=1;',
    discover: async () => [
      { type: 'iframe', url: 'plugin://other-hash/', webSocketDebuggerUrl: 'ws://127.0.0.1:9123/devtools/page/frameX', swarmFrame: true },
    ],
    connect: (_, opts) => { const c = new FakeNonSwarmConn(opts); conns.push(c); return c; },
    interval: 50,
  }, );
  await ui.tick();
  const frame = conns[0];
  const evals = frame.calls.filter(x => x.method === 'Runtime.evaluate').map(x => x.params.expression || '');
  assert.ok(evals.some(x => x.includes('swarm-board')), 'Candidate plugin frames are probed');
  assert.ok(evals.every(x => !x.includes('__agPulseSwarmMarker')), 'Non-swarm frames never receive the bootstrap');
  assert.ok(evals.every(x => !x.includes('__agPulseSwarmI18nOn')), 'Non-swarm frames never receive enable flags');
  assert.ok(!frame.calls.some(x => x.method === 'Runtime.addBinding'), 'Non-swarm frames never receive a binding');
  await ui.stop();
});

test('swarm frames never attach when no translation source is configured', async () => {
  class FakeConn {
    constructor(opts) { this.opts = opts; this.calls = []; this.closed = false; }
    async open() { return this; }
    async command(method, params = {}) {
      this.calls.push({ method, params });
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'main' } } };
      if (method === 'Runtime.enable') this.opts.onEvent({ method: 'Runtime.executionContextCreated', params: { context: { id: 7, origin: 'https://127.0.0.1:5000', auxData: { isDefault: true, frameId: 'main' } } } });
      if (method === 'Runtime.evaluate') return { result: { value: { mounted: true, installed: true, bridge: true } } };
      return {};
    }
    close() { this.closed = true; }
  }
  const conns = [];
  const ui = new RuntimeUi({
    snapshot: async () => ({ connection: 'live', groups: [], speed: null }),
    source: makeRendererSource('module.exports = function(){return {};};', 'module.exports = function(){};'),
    discover: async () => [
      { type: 'page', url: 'https://127.0.0.1:5000/c/chat', webSocketDebuggerUrl: 'ws://127.0.0.1:9123/devtools/page/hub' },
      { type: 'iframe', url: 'plugin://unknown-plugin/', webSocketDebuggerUrl: 'ws://127.0.0.1:9123/devtools/page/frame1', swarmFrame: true },
    ],
    connect: (_, opts) => { const c = new FakeConn(opts); conns.push(c); return c; },
  });
  await ui.tick();
  assert.equal(conns.length, 1, 'Only the hub page attaches');
  assert.ok(!conns[0].calls.some(x => x.method === 'Page.addScriptToEvaluateOnNewDocument' && typeof x.params.source === 'string' && x.params.source.includes('__agPulseSwarmI18n')), 'No translation preload without a configured source');
  await ui.stop();
});

test('makeSwarmI18nSource is self-contained with no outer SWARM_I18N_FLAG closure dependency', async () => {
  const vm = await import('node:vm');
  const modSrc = await readFile(join(import.meta.dirname, '../../../compat/host-i18n.cjs'), 'utf8');
  const script = makeSwarmI18nSource(modSrc, builtinDict);
  assert.ok(!script.includes('window[SWARM_I18N_FLAG]'), 'Serialized bootstrap must not reference outer SWARM_I18N_FLAG');

  const dom = createTestDom();
  const nav = dom.doc.createElement('nav');
  nav.setAttribute('data-testid', 'swarm-tabs');
  const tabBoard = dom.doc.createElement('button');
  tabBoard.setAttribute('data-testid', 'swarm-tab-feed');
  tabBoard.textContent = 'Board';
  const liveSpan = dom.doc.createElement('span');
  liveSpan.setAttribute('data-testid', 'swarm-live');
  liveSpan.textContent = 'Live';
  nav.append(tabBoard, liveSpan);
  dom.doc.body.append(nav);

  const timers = [];
  const sandboxWindow = Object.assign(dom.win, {
    top: {},
    document: Object.assign(dom.doc, { title: 'Swarm' }),
    location: { protocol: 'plugin:' },
    MutationObserver: dom.MutationObserver,
    NodeFilter: dom.NodeFilter,
    __agPulseSwarmI18nOn: true,
  });
  const ctx = vm.createContext({
    window: sandboxWindow,
    document: sandboxWindow.document,
    location: sandboxWindow.location,
    MutationObserver: dom.MutationObserver,
    NodeFilter: dom.NodeFilter,
    setInterval: fn => { timers.push(fn); return timers.length; },
    clearInterval: () => {},
  });
  vm.runInContext(script, ctx);
  assert.equal(sandboxWindow.__agPulseSwarmI18nInstalled, true, 'Bootstrap installs cleanly without outer closure');
  assert.equal(tabBoard.textContent, '讨论板', 'Swarm tab translates via serialized bootstrap');
  assert.equal(liveSpan.textContent, '实时', 'Live badge translates via serialized bootstrap');

  // Hot upgrade: evaluating a newer version disposes the previous controller and applies new entries in-place.
  const upgradedDict = { ...builtinDict, scoped: { ...builtinDict.scoped, swarmChrome: { ...builtinDict.scoped.swarmChrome, Live: '在线中' } } };
  const upgradedScript = makeSwarmI18nSource(modSrc, upgradedDict);
  vm.runInContext(upgradedScript, ctx);
  assert.equal(liveSpan.textContent, '在线中', 'Updated swarm bootstrap hot-replaces previous installation');
  sandboxWindow.__agPulseSwarmI18nDispose?.();
});

test('non-swarm plugin iframe listed before swarm iframe does not block swarm attachment and is negatively cached', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ag-swarm-order-'));
  const store = new PreferencesStore({ file: join(dir, 'preferences.json') });
  await store.set({ hostUiLocalization: true });

  class OrderedConn {
    constructor(opts, kind) { this.opts = opts; this.kind = kind; this.calls = []; this.closed = false; }
    async open() { return this; }
    async command(method, params = {}) {
      this.calls.push({ method, params });
      const frameId = this.kind;
      const origin = this.kind === 'hub' ? 'https://127.0.0.1:5000' : `plugin://${this.kind}`;
      const contextId = this.kind === 'hub' ? 7 : this.kind === 'other' ? 21 : 31;
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: frameId } } };
      if (method === 'Runtime.enable') this.opts.onEvent({ method: 'Runtime.executionContextCreated', params: { context: { id: contextId, origin, auxData: { isDefault: true, frameId } } } });
      if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 'pre-' + this.calls.length };
      if (method === 'Runtime.evaluate') {
        if (typeof params.expression === 'string' && params.expression.includes('swarm-board')) {
          return { result: { value: this.kind === 'swarm' } };
        }
        return { result: { value: { mounted: true, installed: true, bridge: true } } };
      }
      return {};
    }
    close() { this.closed = true; }
  }

  const attempts = { hub: 0, other: 0, swarm: 0 };
  const swarmConns = [];
  const ui = new RuntimeUi({
    snapshot: async () => ({ connection: 'live', groups: [], speed: null }),
    source: makeRendererSource('module.exports = function(){return {};};', 'module.exports = function(){};'),
    preferences: store,
    swarmI18nSource: 'window.__agPulseSwarmMarker=1;',
    discover: async () => [
      { type: 'page', url: 'https://127.0.0.1:5000/c/chat', webSocketDebuggerUrl: 'ws://127.0.0.1:9123/devtools/page/hub' },
      { type: 'iframe', url: 'plugin://antigravity-pulse--panel-65318/', webSocketDebuggerUrl: 'ws://127.0.0.1:9123/devtools/page/other', swarmFrame: true },
      { type: 'iframe', url: 'plugin://swarm--swarm_board-65333/', webSocketDebuggerUrl: 'ws://127.0.0.1:9123/devtools/page/swarm', swarmFrame: true },
    ],
    connect: (url, opts) => {
      const kind = url.endsWith('/hub') ? 'hub' : url.endsWith('/other') ? 'other' : 'swarm';
      attempts[kind] += 1;
      const c = new OrderedConn(opts, kind);
      if (kind === 'swarm') swarmConns.push(c);
      return c;
    },
  });

  await ui.tick();
  assert.equal(attempts.hub, 1, 'Hub attaches');
  assert.equal(attempts.other, 1, 'Non-swarm plugin iframe is probed once');
  assert.equal(attempts.swarm, 1, 'Swarm iframe listed after non-swarm iframe still attaches');
  assert.ok(swarmConns[0].calls.some(x => x.method === 'Runtime.evaluate' && x.params.expression?.includes('__agPulseSwarmMarker')), 'Swarm iframe receives bootstrap');

  await ui.tick();
  assert.equal(attempts.other, 1, 'Non-swarm iframe is negatively cached and not re-probed on subsequent ticks');
  await ui.stop();
});


test('hostSwarmLocalization tri-state semantics, validation, persistence and connector inheritance', async t => {
  const { validateHostSwarmLocalization, isSwarmLocalizationEnabled } = await import('../../../compat/preferences.mjs');

  // 1. Trilingual copy check across en / zh-CN / zh-TW
  for (const locale of ['en', 'zh-CN', 'zh-TW']) {
    const lang = createDashboardI18n(locale);
    assert.ok(lang.t('hostSwarmLocalization').length > 0);
    assert.ok(lang.t('hostSwarmLocalizationHint').length > 0);
    assert.ok(lang.t('hostSwarmLocalizationOn').length > 0);
    assert.ok(lang.t('hostSwarmLocalizationOff').length > 0);
    assert.ok(lang.t('hostSwarmLocalizationSaveFailed').length > 0);
    assert.ok(lang.t('hostSwarmLocalizationEnableAction').length > 0);
    assert.ok(lang.t('hostSwarmLocalizationDisableAction').length > 0);
  }
  assert.equal(createDashboardI18n('en').t('hostSwarmLocalization'), 'Swarm board Chinese');
  assert.equal(createDashboardI18n('zh-CN').t('hostSwarmLocalization'), 'Swarm 面板汉化');
  assert.equal(createDashboardI18n('zh-TW').t('hostSwarmLocalization'), 'Swarm 面板漢化');

  // 2. Helper fallback matrix: explicit wins, undefined inherits hostUiLocalization
  assert.equal(isSwarmLocalizationEnabled({ hostUiLocalization: true }), true, 'Legacy on: swarm inherits on');
  assert.equal(isSwarmLocalizationEnabled({ hostUiLocalization: false }), false);
  assert.equal(isSwarmLocalizationEnabled({}), false, 'Never configured: off');
  assert.equal(isSwarmLocalizationEnabled({ hostUiLocalization: false, hostSwarmLocalization: true }), true, 'Decoupled: board only');
  assert.equal(isSwarmLocalizationEnabled({ hostUiLocalization: true, hostSwarmLocalization: false }), false, 'Decoupled: host only');
  assert.equal(isSwarmLocalizationEnabled({ hostUiLocalization: false, hostSwarmLocalization: false }), false);

  // 3. Preference persistence & validation
  const dir = await mkdtemp(join(tmpdir(), 'ag-pref-swarm-i18n-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'preferences.json');
  const store = new PreferencesStore({ file });
  const initial = await store.get();
  assert.equal(Object.hasOwn(initial, 'hostSwarmLocalization'), false);

  assert.equal(validateHostSwarmLocalization(true), true);
  assert.equal(validateHostSwarmLocalization(false), false);
  for (const bad of ['true', 'false', 1, 0, null, {}, []]) {
    assert.throws(() => validateHostSwarmLocalization(bad));
    await assert.rejects(store.set({ hostSwarmLocalization: bad }));
  }

  await store.set({ hostUiLocalization: true });
  assert.equal(isSwarmLocalizationEnabled(await store.get()), true, 'Legacy users inherit the board translation');
  await store.set({ hostSwarmLocalization: false });
  assert.equal(isSwarmLocalizationEnabled(await store.get()), false, 'Explicit off beats inherited on');
  assert.equal((await new PreferencesStore({ file }).get()).hostSwarmLocalization, false, 'Explicit off persists');
  await store.set({ hostSwarmLocalization: true });
  assert.equal((await new PreferencesStore({ file }).get()).hostSwarmLocalization, true);
  await store.set({ hostUiLocalization: false });
  assert.equal(isSwarmLocalizationEnabled(await store.get()), true, 'Explicit on survives host overlay being switched off');
  await writeFile(file, JSON.stringify({ schema: 1, language: 'en', hostSwarmLocalization: 'yes', revision: 7 }));
  assert.equal(Object.hasOwn(await store.get(), 'hostSwarmLocalization'), false, 'Corrupt values are dropped');

  // 4. Connector inheritance semantics
  const lang = createDashboardI18n('en');
  const writes = [];
  const ctrl = lang.connectHostSwarmLocalization({
    initial: null,
    write: async input => {
      writes.push(input);
      return { language: 'en', hostSwarmLocalization: input.hostSwarmLocalization, hostUiLocalization: false, revision: 20 + writes.length };
    },
  });
  assert.equal(ctrl.enabled, false);
  ctrl.sync({ language: 'en', hostUiLocalization: true, revision: 1 });
  assert.equal(ctrl.enabled, true, 'Unset swarms inherit hostUiLocalization on');
  ctrl.sync({ language: 'en', hostUiLocalization: false, revision: 2 });
  assert.equal(ctrl.enabled, false, 'Inheritance follows the host toggle back off');
  ctrl.sync({ language: 'en', hostUiLocalization: false, hostSwarmLocalization: true, revision: 3 });
  assert.equal(ctrl.enabled, true, 'Explicit on decouples from host off');
  ctrl.sync({ language: 'en', hostUiLocalization: true, hostSwarmLocalization: false, revision: 4 });
  assert.equal(ctrl.enabled, false, 'Explicit off decouples from host on');
  await ctrl.choose(true);
  assert.equal(ctrl.enabled, true);
  assert.equal(ctrl.error, false);
  assert.deepEqual(writes, [{ hostSwarmLocalization: true }], 'Connector writes only the swarm key');
  ctrl.sync({ language: 'en', hostUiLocalization: false, revision: 5 });
  assert.equal(ctrl.enabled, true, 'Stale snapshot without the key cannot undo an explicit choice');
  ctrl.dispose();

  // 5. Runtime bridge accepts the key and broadcasts the effective flag
  class FakeConn {
    constructor(opts) { this.opts = opts; this.calls = []; this.closed = false; }
    async open() { return this; }
    async command(method, params = {}) {
      this.calls.push({ method, params });
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'main' } } };
      if (method === 'Runtime.enable') this.opts.onEvent({ method: 'Runtime.executionContextCreated', params: { context: { id: 7, origin: 'https://127.0.0.1:5000', auxData: { isDefault: true, frameId: 'main' } } } });
      if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 's1' };
      if (method === 'Runtime.evaluate') return { result: { value: { mounted: true, installed: true, bridge: true } } };
      return {};
    }
    close() { this.closed = true; }
  }
  const store2 = new PreferencesStore({ file: join(dir, 'preferences2.json') });
  const conns = [];
  const ui = new RuntimeUi({
    snapshot: async () => ({ connection: 'live', groups: [], speed: null }),
    source: makeRendererSource('module.exports = function(){return {};};', 'module.exports = function(){};'),
    preferences: store2,
    discover: async () => [{ type: 'page', url: 'https://127.0.0.1:5000/c/chat', webSocketDebuggerUrl: 'ws://127.0.0.1:9123/devtools/page/one' }],
    connect: (_, opts) => { const c = new FakeConn(opts); conns.push(c); return c; },
  });
  await ui.tick();
  const c = conns[0];
  await ui.event(c, { method: 'Runtime.bindingCalled', params: { name: ui.binding, executionContextId: 7, payload: JSON.stringify({ id: 1, type: 'preferences', input: { hostSwarmLocalization: true, hostUiLocalization: false } }) } });
  assert.equal((await store2.get()).hostSwarmLocalization, true, 'Runtime binding accepts the new key');
  assert.ok(c.calls.some(x => x.params.expression?.includes('"hostSwarmLocalization":true')), 'Full prefs reach the renderer push');
  await ui.stop();
});

test('swarm overview fixed chrome translates while goal, thread, coordinator, member chips and narrator content stay untouched', () => {
  const dom = createTestDom();
  const make = (tag, attrs = {}, text = '') => {
    const el = dom.doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text) el.textContent = text;
    return el;
  };

  // Overview skeleton mirroring the Antigravity 2.42.0 plugin://swarm--swarm_board DOM.
  const board = make('div', { 'data-testid': 'swarm-board' });
  const overviewSec = make('section', { 'data-testid': 'swarm-overview' });
  const overviewPlain = make('div', { 'data-testid': 'swarm-overview-plain' });
  const pane = make('div', { class: 'pane embedded' });

  const o2 = make('div', { class: 'o2' });

  const goal = make('section', { class: 'o2-goal' });
  const goalLabelWrap = make('div', { class: 'o2-glbl' }, 'Goal');
  const goalTitle = make('b', {}, 'Refactor the checkout flow');
  const goalDesc = make('p', {}, 'Migrate payment steps onto the new All Done pipeline');
  goal.append(goalLabelWrap, goalTitle, goalDesc);

  const prog = make('section', { class: 'o2-prog' });
  const progBtn = make('button', { class: 'o2-progh' });
  const progText = make('span', { class: 'o2-progt' });
  const progCount = make('b', {}, '1 of 1');
  progText.append(progCount, ' tasks done');
  progBtn.append(progText);
  prog.append(progBtn);

  const threads = make('section', { class: 'o2-threads' });
  const threadsHead = make('h3', { class: 'o2-h' }, 'Threads');
  const threadWrap = make('div', {});
  const threadTitleWrap = make('span', { class: 'o2-tht' });
  const threadState = make('em', {}, 'Done');
  const threadTitle = make('b', {}, 'Investigate flaky cart tests');
  threadTitleWrap.append(threadState, threadTitle);
  const threadGoal = make('p', { class: 'o2-thg' }, 'Fix the races in the checkout suite');
  threadWrap.append(threadTitleWrap, threadGoal);
  threads.append(threadsHead, threadWrap);

  const team = make('section', { class: 'o2-team' });
  const teamHead = make('h3', { class: 'o2-h' }, 'The team');
  const lead = make('div', { class: 'o2-lead' });
  const leadBox = make('div', { class: 'o2-lb' });
  const leadName = make('b', {}, 'Coordinator');
  const leadSummary = make('p', {}, 'Delegated checkout audit to @solver after the All clear');
  leadBox.append(leadName, leadSummary);
  lead.append(leadBox);
  const memberAllBtn = make('button', { class: 'o2-m all' });
  memberAllBtn.append(make('span', {}, 'All'));
  const memberChip = make('button', { class: 'o2-m' });
  memberChip.append(make('span', {}, '@solver'));
  team.append(teamHead, lead, memberAllBtn, memberChip);

  o2.append(goal, prog, threads, team);
  pane.append(o2);
  overviewPlain.append(pane);

  // Narrator zones: agent-authored free rendering, never translatable.
  const narratorFrame = make('div', { 'data-testid': 'swarm-overview-frame' });
  narratorFrame.append(make('p', {}, 'Goal'));
  const narrator = make('div', { 'data-testid': 'swarm-overview-narrator-x' });
  narrator.append(make('p', {}, 'All threads are Done according to the Goal'));
  const stray = make('div', {});
  stray.append(make('p', {}, 'The team finished the Goal'));
  overviewSec.append(narratorFrame, overviewPlain);
  board.append(overviewSec, narrator, stray);
  dom.doc.body.append(board);

  const ctrl = createHostI18n({
    dictionary: builtinDict,
    document: dom.doc,
    window: dom.win,
    MutationObserver: dom.MutationObserver,
    NodeFilter: dom.NodeFilter,
    swarmContext: true,
    allowNested: true,
    enabled: true,
  });

  // Fixed chrome translated through scoped swarmChrome entries.
  assert.equal(goalLabelWrap.textContent, '目标');
  assert.equal(progText.textContent, '1 of 1 项任务已完成', 'Live counter digits stay immune while the fixed suffix translates');
  assert.equal(progCount.textContent, '1 of 1', 'Dynamic task counter never rewritten');
  assert.equal(threadsHead.textContent, '任务线');
  assert.equal(threadState.textContent, '已完成');
  assert.equal(teamHead.textContent, '团队成员');
  assert.equal(leadName.textContent, '协调者');
  assert.equal(memberAllBtn.textContent, '全部');

  // Dynamic content is 100% immune, even though it reuses chrome words.
  assert.equal(goalTitle.textContent, 'Refactor the checkout flow');
  assert.equal(goalDesc.textContent, 'Migrate payment steps onto the new All Done pipeline');
  assert.equal(threadTitle.textContent, 'Investigate flaky cart tests');
  assert.equal(threadGoal.textContent, 'Fix the races in the checkout suite');
  assert.equal(leadSummary.textContent, 'Delegated checkout audit to @solver after the All clear');
  assert.equal(memberChip.textContent, '@solver');
  assert.equal(narrator.textContent, 'All threads are Done according to the Goal');
  assert.equal(stray.textContent, 'The team finished the Goal', 'Free overview text outside .o2 stays untouched');

  // Late-arriving dynamic nodes stay immune; late chrome still translates.
  const lateThreadState = make('em', {}, 'Done');
  threadTitleWrap.append(lateThreadState);
  const lateGoalTitle = make('b', {}, 'Late Goal rewrite');
  goal.append(lateGoalTitle);
  dom.flushObservers();
  assert.equal(lateThreadState.textContent, '已完成', 'Observed chrome additions translate');
  assert.equal(lateGoalTitle.textContent, 'Late Goal rewrite', 'Observed dynamic additions stay untouched');

  // Hot toggle restores the chrome losslessly.
  ctrl.setEnabled(false);
  assert.equal(goalLabelWrap.textContent, 'Goal');
  assert.equal(progText.textContent, '1 of 1 tasks done');
  assert.equal(progCount.textContent, '1 of 1');
  assert.equal(threadState.textContent, 'Done');
  assert.equal(memberAllBtn.textContent, 'All');
  assert.equal(leadSummary.textContent, 'Delegated checkout audit to @solver after the All clear');
  ctrl.dispose();
});

test('swarm frame seeding and preference pushes use the decoupled hostSwarmLocalization fallback', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ag-swarm-decouple-'));
  const file = join(dir, 'preferences.json');
  const store = new PreferencesStore({ file });
  // The issue-360 core combination: host overlay off, board translation on.
  await store.set({ hostUiLocalization: false, hostSwarmLocalization: true });

  class FakeSwarmConn {
    constructor(opts, swarm) { this.opts = opts; this.swarm = swarm; this.calls = []; this.closed = false; }
    async open() { return this; }
    async command(method, params = {}) {
      this.calls.push({ method, params });
      const frameId = this.swarm ? 'swarm-frame' : 'main';
      const origin = this.swarm ? 'plugin://swarm-hash' : 'https://127.0.0.1:5000';
      const contextId = this.swarm ? 11 : 7;
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: frameId } } };
      if (method === 'Runtime.enable') this.opts.onEvent({ method: 'Runtime.executionContextCreated', params: { context: { id: contextId, origin, auxData: { isDefault: true, frameId } } } });
      if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 'pre-' + this.calls.length };
      if (method === 'Runtime.evaluate') {
        if (typeof params.expression === 'string' && params.expression.includes('swarm-board')) {
          return { result: { value: this.swarm } };
        }
        return { result: { value: { mounted: true, installed: true, bridge: true } } };
      }
      return {};
    }
    close() { this.closed = true; }
  }
  const conns = [];
  const ui = new RuntimeUi({
    snapshot: async () => ({ connection: 'live', groups: [], speed: null }),
    source: makeRendererSource('module.exports = function(){return {};};', 'module.exports = function(){};'),
    preferences: store,
    swarmI18nSource: 'window.__agPulseSwarmMarker=1;',
    discover: async () => [
      { type: 'page', url: 'https://127.0.0.1:5000/c/chat', webSocketDebuggerUrl: 'ws://127.0.0.1:9123/devtools/page/hub' },
      { type: 'iframe', url: 'plugin://swarm-hash/?conversationId=abc', webSocketDebuggerUrl: 'ws://127.0.0.1:9123/devtools/page/frame1', swarmFrame: true },
    ],
    connect: (url, opts) => { const c = new FakeSwarmConn(opts, url.includes('frame1')); conns.push(c); return c; },
  });
  await ui.tick();
  const swarm = conns[1];
  assert.ok(swarm.calls.some(x => x.method === 'Runtime.evaluate' && x.params.expression?.includes('__agPulseSwarmI18nOn=true')), 'Seed honors explicit swarm-on despite host overlay off');

  // Push carrying only the hostUi flag must re-evaluate through the fallback chain.
  conns.forEach(c => { c.calls = c.calls.filter(x => x.method !== 'Runtime.evaluate'); });
  await ui.pushPreferences({ language: 'en', hostUiLocalization: false, hostSwarmLocalization: true, revision: 50 });
  assert.ok(swarm.calls.some(x => x.params.expression?.includes('__agPulseSwarmI18nOn=true')), 'Full-prefs push keeps the explicit swarm flag on');
  conns.forEach(c => { c.calls = c.calls.filter(x => x.method !== 'Runtime.evaluate'); });
  await ui.pushPreferences({ language: 'en', hostUiLocalization: false, hostSwarmLocalization: false, revision: 51 });
  assert.ok(swarm.calls.some(x => x.params.expression?.includes('__agPulseSwarmI18nOn=false')), 'Explicit swarm-off turns the board flag off');
  conns.forEach(c => { c.calls = c.calls.filter(x => x.method !== 'Runtime.evaluate'); });
  await ui.pushPreferences({ language: 'en', hostUiLocalization: true, revision: 52 });
  assert.ok(swarm.calls.some(x => x.params.expression?.includes('__agPulseSwarmI18nOn=true')), 'Legacy fallback: hostUi on without a swarm key turns the board on');

  // Seeding falls back to hostUiLocalization when the key was never written.
  const legacy = new PreferencesStore({ file: join(dir, 'legacy.json') });
  await legacy.set({ hostUiLocalization: true });
  const legacyPrefs = await legacy.get();
  assert.equal(typeof legacyPrefs.hostSwarmLocalization, 'undefined', 'Legacy files carry no swarm key');
  const { isSwarmLocalizationEnabled } = await import('../../../compat/preferences.mjs');
  assert.equal(isSwarmLocalizationEnabled(legacyPrefs), true, 'Legacy users keep the board translation');

  await ui.stop();
});
