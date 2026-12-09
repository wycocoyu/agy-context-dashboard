import { compact, percentage, countdown, resetClock, quotaGroupForModel } from './metrics.mjs';

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const clusters = text => [...segmenter.segment(text)].map(item => item.segment);
function cellWidth(cluster) {
  if (/^\p{Mark}+$/u.test(cluster)) return 0;
  if (/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(cluster)) return 2;
  const code = cluster.codePointAt(0);
  return code >= 0x1100 && (code <= 0x115f || code === 0x2329 || code === 0x232a ||
    (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) || (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe10 && code <= 0xfe19) ||
    (code >= 0xfe30 && code <= 0xfe6f) || (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) || (code >= 0x20000 && code <= 0x3fffd)) ? 2 : 1;
}
export const displayWidth = text => clusters(text).reduce((sum, item) => sum + cellWidth(item), 0);
export function truncate(text, width) {
  if (displayWidth(text) <= width) return text;
  let result = '', used = 0;
  for (const item of clusters(text)) {
    const size = cellWidth(item);
    if (used + size > width - 1) break;
    result += item; used += size;
  }
  return result + (width > 0 ? '…' : '');
}

export const labels = {
  en: { context: 'Context', shortContext: 'Ctx', cache: 'Cache', read: 'read', capacity: 'Capacity', created: 'Cache write', input: 'Input', output: 'Output',
    left: 'left', reset: 'reset', quota: 'Quota', week: 'week', disabled: 'Unavailable', unknown: 'Unknown', idle: 'Ready', thinking: 'Thinking',
    working: 'Working', tool_use: 'Tool', initializing: 'Starting', subagents: 'Subagents' },
  'zh-CN': { context: '上下文', shortContext: '上下文', cache: '缓存', read: '读取', capacity: '容量', created: '缓存写入', input: '输入', output: '输出',
    left: '剩余', reset: '重置', quota: '额度', week: '周', disabled: '不可用', unknown: '未知', idle: '就绪', thinking: '思考中',
    working: '生成中', tool_use: '工具', initializing: '启动中', subagents: '子代理' },
  'zh-TW': { context: '上下文', shortContext: '上下文', cache: '快取', read: '讀取', capacity: '容量', created: '快取寫入', input: '輸入', output: '輸出',
    left: '剩餘', reset: '重設', quota: '配額', week: '週', disabled: '無法使用', unknown: '未知', idle: '就緒', thinking: '思考中',
    working: '生成中', tool_use: '工具', initializing: '啟動中', subagents: '子代理' },
  fr: { context: 'Contexte', shortContext: 'Ctx', cache: 'Cache', read: 'lus', capacity: 'Capacité', created: 'Écriture en cache', input: 'Entrée', output: 'Sortie',
    left: 'restant', reset: 'réinitialisation', quota: 'Quota', week: 'semaine', disabled: 'Indisponible', unknown: 'Inconnu', idle: 'Prêt', thinking: 'Réflexion',
    working: 'En cours', tool_use: 'Outil', initializing: 'Démarrage', subagents: 'Sous-agents' },
  ja: { context: 'コンテキスト', shortContext: '文脈', cache: 'キャッシュ', read: '読込', capacity: '容量', created: 'キャッシュ書込', input: '入力', output: '出力',
    left: '残り', reset: 'リセット', quota: '割り当て', week: '週', disabled: '利用不可', unknown: '不明', idle: '準備完了', thinking: '思考中',
    working: '生成中', tool_use: 'ツール', initializing: '起動中', subagents: 'サブエージェント' },
  ko: { context: '컨텍스트', shortContext: '문맥', cache: '캐시', read: '읽기', capacity: '용량', created: '캐시 쓰기', input: '입력', output: '출력',
    left: '남음', reset: '초기화', quota: '할당량', week: '주간', disabled: '사용 불가', unknown: '알 수 없음', idle: '준비됨', thinking: '생각 중',
    working: '생성 중', tool_use: '도구', initializing: '시작 중', subagents: '하위 에이전트' },
  de: { context: 'Kontext', shortContext: 'Ktx', cache: 'Cache', read: 'gelesen', capacity: 'Kapazität', created: 'Cache-Schreiben', input: 'Eingabe', output: 'Ausgabe',
    left: 'übrig', reset: 'Zurücksetzung', quota: 'Kontingent', week: 'Woche', disabled: 'Nicht verfügbar', unknown: 'Unbekannt', idle: 'Bereit', thinking: 'Denkt nach',
    working: 'In Arbeit', tool_use: 'Werkzeug', initializing: 'Startet', subagents: 'Unteragenten' },
  es: { context: 'Contexto', shortContext: 'Ctx', cache: 'Caché', read: 'leídos', capacity: 'Capacidad', created: 'Escritura en caché', input: 'Entrada', output: 'Salida',
    left: 'restante', reset: 'reinicio', quota: 'Cuota', week: 'semana', disabled: 'No disponible', unknown: 'Desconocido', idle: 'Listo', thinking: 'Pensando',
    working: 'En curso', tool_use: 'Herramienta', initializing: 'Iniciando', subagents: 'Subagentes' },
  ru: { context: 'Контекст', shortContext: 'Конт.', cache: 'Кэш', read: 'прочитано', capacity: 'Ёмкость', created: 'Запись в кэш', input: 'Ввод', output: 'Вывод',
    left: 'осталось', reset: 'сброс', quota: 'Квота', week: 'неделя', disabled: 'Недоступно', unknown: 'Неизвестно', idle: 'Готов', thinking: 'Размышляет',
    working: 'В работе', tool_use: 'Инструмент', initializing: 'Запуск', subagents: 'Субагенты' },
  vi: { context: 'Ngữ cảnh', shortContext: 'Ngữ cảnh', cache: 'Bộ nhớ đệm', read: 'đã đọc', capacity: 'Dung lượng', created: 'Ghi bộ nhớ đệm', input: 'Đầu vào', output: 'Đầu ra',
    left: 'còn lại', reset: 'đặt lại', quota: 'Hạn mức', week: 'tuần', disabled: 'Không khả dụng', unknown: 'Không rõ', idle: 'Sẵn sàng', thinking: 'Đang suy nghĩ',
    working: 'Đang xử lý', tool_use: 'Công cụ', initializing: 'Đang khởi động', subagents: 'Tác nhân phụ' },
  'pt-BR': { context: 'Contexto', shortContext: 'Ctx', cache: 'Cache', read: 'lidos', capacity: 'Capacidade', created: 'Gravação em cache', input: 'Entrada', output: 'Saída',
    left: 'restante', reset: 'redefinição', quota: 'Cota', week: 'semana', disabled: 'Indisponível', unknown: 'Desconhecido', idle: 'Pronto', thinking: 'Pensando',
    working: 'Em andamento', tool_use: 'Ferramenta', initializing: 'Iniciando', subagents: 'Subagentes' },
  tr: { context: 'Bağlam', shortContext: 'Bğl', cache: 'Önbellek', read: 'okunan', capacity: 'Kapasite', created: 'Önbelleğe yazma', input: 'Girdi', output: 'Çıktı',
    left: 'kalan', reset: 'sıfırlama', quota: 'Kota', week: 'hafta', disabled: 'Kullanılamıyor', unknown: 'Bilinmiyor', idle: 'Hazır', thinking: 'Düşünüyor',
    working: 'Çalışıyor', tool_use: 'Araç', initializing: 'Başlatılıyor', subagents: 'Alt ajanlar' },
};

export function render(metrics, { language = 'en', width = metrics.width, color = true, details = false, lightBackground = false, now = Date.now(), hideClaude = false, showModel = false, resetTime = 'countdown' } = {}) {
  const l = Object.hasOwn(labels, language) ? labels[language] : labels.en;
  width = Math.max(1, Math.min(500, width));
  const part = (text, code = 39, bold = false, dim = false) => ({ text, code, bold, dim });
  const subtle = text => part(text, 39, false, true);
  const plain = parts => parts.map(item => item.text).join('');
  const fit = parts => {
    if (displayWidth(plain(parts)) <= width) return parts;
    const result = []; let left = width - 1;
    for (const item of parts) {
      let text = '';
      for (const cluster of clusters(item.text)) {
        const size = cellWidth(cluster);
        if (size > left) break;
        text += cluster; left -= size;
      }
      if (text) result.push({ ...item, text });
      if (text !== item.text) break;
    }
    return [...result, subtle('…')];
  };
  const paint = parts => fit(parts).map(item => color
    ? `\x1b[${item.bold ? '1;' : item.dim ? '2;' : ''}${item.code}m${item.text}\x1b[0m` : item.text).join('');
  const bar = (value, code, size) => {
    if (value === null) return [];
    const filled = Math.min(size, Math.max(0, Math.round(value / 100 * size)));
    return [part('█'.repeat(filled), code), subtle('░'.repeat(size - filled))];
  };
  const used = metrics.context.usedPercentage;
  const level = used !== null && used >= 90 ? 31 : used !== null && used >= 60 ? 33 : 36;
  const rate = metrics.cacheRate?.percentage ?? null;
  const mainRow = (bars, reads, short = false) => {
    const row = [part(`${short ? l.shortContext : l.context} `), part(percentage(used), used === null ? 39 : level, true)];
    if (used !== null && used >= 90) row.push(part(' !', 31, true));
    if (bars && used !== null) row.push(subtle('  '), ...bar(used, level, 8));
    row.push(subtle(short ? ' │ ' : '   │   '), part(`${l.cache} `), part(percentage(rate), rate === null ? 39 : 35, true));
    if (reads && metrics.cacheRate?.reason !== 'awaiting-stable-usage') row.push(subtle(` · ${compact(metrics.cacheReadTokens)} ${l.read}`));
    return row;
  };
  let main = mainRow(width >= 60, true);
  if (displayWidth(plain(main)) > width) main = mainRow(false, true);
  if (displayWidth(plain(main)) > width) main = mainRow(false, false);
  if (displayWidth(plain(main)) > width) main = mainRow(false, false, true);
  const stateLabel = l[metrics.state] || l.unknown;
  const stateCode = metrics.state === 'idle' ? 32 : 33;
  const state = [subtle('   ·   '), part(stateLabel, stateCode)];
  const stateOnMain = displayWidth(plain([...main, ...state])) <= width;
  if (stateOnMain) main.push(...state);

  // Group only exact contract IDs; unknown future buckets keep their identity.
  const known = {
    'gemini-5h': ['gemini', 'Gemini', '5h', 36],
    'gemini-weekly': ['gemini', 'Gemini', l.week, 36],
    'gemini-argon-wtu-weekly': ['gemini-argon', 'Argon', l.week, 34],
    '3p-5h': ['3p', 'Claude', '5h', '38;2;218;119;86'],
    '3p-weekly': ['3p', 'Claude', l.week, '38;2;218;119;86'],
  };
  const groups = new Map();
  for (const quota of metrics.quotas) {
    const mapping = known[quota.bucketId];
    const [id, name, window, code] = mapping || [quota.id, quota.id, null, 36];
    const key = (mapping ? 'family:' : 'bucket:') + id;
    if (!groups.has(key)) groups.set(key, { id, name, code, known: !!mapping, windows: [] });
    groups.get(key).windows.push({ ...quota, window });
  }
  const targetGroup = quotaGroupForModel(metrics.modelId || metrics.model);
  const active = targetGroup && groups.has('family:' + targetGroup)
    ? targetGroup
    : targetGroup === 'gemini-argon' && groups.has('family:gemini')
      ? 'gemini'
      : null;
  const order = { gemini: 0, 'gemini-argon': 1, '3p': 2 };
  const sorted = [...groups.values()]
    .filter(group => !(hideClaude && group.known && group.id === '3p'))
    .sort((a, b) =>
      (b.known && b.id === active ? 1 : 0) - (a.known && a.id === active ? 1 : 0) ||
      (b.known ? 1 : 0) - (a.known ? 1 : 0) ||
      (order[a.id] ?? 99) - (order[b.id] ?? 99) ||
      a.name.localeCompare(b.name));
  const quotaRow = (group, bars, resets) => {
    const label = group.known ? group.name.padEnd(11) : `${group.name} `;
    const row = [part(label, group.code, true), subtle(`${l.left}  `)];
    const windows = [...group.windows].sort((a, b) => (a.window === '5h' ? -1 : 1) - (b.window === '5h' ? -1 : 1));
    for (const [index, quota] of windows.entries()) {
      if (index) row.push(subtle('   │   '));
      if (quota.window) row.push(part(`${quota.window} `));
      const alert = quota.remaining !== null && quota.remaining < 30;
      const code = quota.remaining === null ? 39 : quota.remaining >= 70 ? 32 : quota.remaining >= 30 ? 33 : 31;
      row.push(part(quota.disabled ? l.disabled : percentage(quota.remaining), code, true));
      if (alert) row.push(part(' !', code, true));
      if (bars && quota.remaining !== null) row.push(subtle(' '), ...bar(quota.remaining, code, 5));
      const reset = quota.disabled ? null : resetTime === 'exact' ? resetClock(quota, now) ?? countdown(quota, now) : countdown(quota, now);
      if (resets && reset !== null) row.push(subtle(`  ↻ ${reset}`));
    }
    return row;
  };
  const lines = [];
  if (showModel && !details && metrics.model) {
    const modelLine = [part(metrics.model, 36, true)];
    if (!stateOnMain) {
      const stateSuffix = [subtle(' · '), part(stateLabel, stateCode)];
      const suffixWidth = displayWidth(plain(stateSuffix));
      if (displayWidth(metrics.model) + suffixWidth <= width) {
        modelLine.push(...stateSuffix);
      } else if (width - suffixWidth >= 2) {
        const truncated = truncate(metrics.model, width - suffixWidth);
        if (truncated !== '…') {
          modelLine[0] = part(truncated, 36, true);
          modelLine.push(...stateSuffix);
        }
      }
    }
    lines.push(paint(modelLine));
  }
  lines.push(paint(main));
  if (!sorted.length) lines.push(paint([subtle(`${l.quota} --`)]));
  const knownCount = sorted.filter(group => group.known).length;
  const visible = sorted.slice(0, Math.min(3, Math.max(2, knownCount)));
  for (const group of visible) {
    let row = quotaRow(group, width >= 100, width >= 80);
    if (displayWidth(plain(row)) > width) row = quotaRow(group, false, width >= 80);
    if (displayWidth(plain(row)) > width) row = quotaRow(group, false, false);
    if (sorted.length > visible.length && group === visible[visible.length - 1]) {
      row.push(subtle(`  … +${sorted.length - visible.length}`));
    }
    lines.push(paint(row));
  }
  if (details) {
    const parts = [
      metrics.model || 'Antigravity',
      `${l.capacity} ${compact(metrics.context.capacity)}`,
      `${l.input} ${compact(metrics.inputTokens)}`,
      `${l.output} ${compact(metrics.outputTokens)}`,
      `${l.created} ${compact(metrics.cacheCreationTokens)}`,
    ];
    if (metrics.subagents?.length) {
      const summary = metrics.subagents
        .map(item => [item.name || item.role || 'subagent', item.model ? `(${item.model})` : null, item.status].filter(Boolean).join(' '))
        .join(', ');
      parts.push(`${l.subagents} ${metrics.subagents.length}: ${summary}`);
    }
    lines.push(paint([subtle(parts.join(' · '))]));
  }
  return lines.join('\n');
}
