module.exports = function mountProjectSidebarWidget(testEnv) {
  const TECH_ID_RE = /^(?:GPT|UTF|SHA|ISO|HTTP|HTTPS|CVE|NODE|PR|V\d+)-\d+$/i;
  const SESSION_NAME_RE = /^(\d{4})\s*\|\s*([^|]+?)\s*\|\s*(.+)$/;
  const PREFIX_ISSUE_RE = /^(#[1-9]\d*|Issue\s*#?\s*[1-9]\d*|PR\s*#?\s*[1-9]\d*|[Qq]\d+|[A-Za-z][A-Za-z0-9]{1,9}-\d+)\b[\s|:：\-]*(.*)$/i;
  const EMBEDDED_ISSUE_RE = /(?:^|[\s|(\[【])(#[1-9]\d*|Issue\s*#?\s*[1-9]\d*|PR\s*#?\s*[1-9]\d*|[A-Z]{2,10}-\d+|[Qq]\d{2,})\b/i;
  const BRACKET_THEME_RE = /^(?:\[([^\[\]]{2,24})\]|【([^【】]{2,24})】)[\s|:：\-]*(.*)$/;

  function cleanRequirementLabel(rawText, fallback = '') {
    const cleaned = String(rawText || '')
      .replace(/\bPR\s*#\s*(\d+)/gi, 'PR $1')
      .replace(/\bIssue\s*#\s*(\d+)/gi, 'Issue $1')
      .replace(/\/\s*#\s*(\d+)/g, '/$1')
      .replace(/([A-Za-z0-9\u4e00-\u9fff])#(\d+)/g, '$1 $2')
      .replace(/(^|[\s(\[【\-])#(\d+)/g, '$1$2')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return cleaned || fallback;
  }

  function normalizeIssueToken(rawToken) {
    const trimmed = String(rawToken || '').trim();
    if (trimmed.startsWith('#')) {
      const num = trimmed.slice(1);
      return { key: `ISSUE:${num}`, shortId: num, fallbackLabel: `Issue ${num}`, scopeByProject: true, isLeadingHash: true };
    }
    let m = trimmed.match(/^Issue\s*#?\s*([1-9]\d*)$/i);
    if (m) {
      return { key: `ISSUE:${m[1]}`, shortId: `Issue ${m[1]}`, fallbackLabel: `Issue ${m[1]}`, scopeByProject: true, isLeadingHash: false };
    }
    m = trimmed.match(/^PR\s*#?\s*([1-9]\d*)$/i);
    if (m) {
      return { key: `PR:${m[1]}`, shortId: `PR ${m[1]}`, fallbackLabel: `PR ${m[1]}`, scopeByProject: true, isLeadingHash: false };
    }
    const upper = trimmed.toUpperCase();
    return { key: `ISSUE:${upper}`, shortId: upper, fallbackLabel: upper, scopeByProject: false, isLeadingHash: false };
  }

  function parseSessionTitle(title) {
    const clean = String(title || '').replace(/\s+/g, ' ').trim();
    const m = clean.match(SESSION_NAME_RE);
    if (m) {
      return {
        raw: clean,
        mmdd: m[1],
        category: m[2].trim(),
        subject: m[3].trim(),
        hasStandardFormat: true,
      };
    }
    return { raw: clean, mmdd: '', category: '', subject: clean, hasStandardFormat: false };
  }

  function extractRequirementDescriptor(title) {
    const parsed = parseSessionTitle(title);
    const candidates = [parsed.subject, parsed.raw];

    for (const text of candidates) {
      if (!text) continue;
      const prefixMatch = text.match(PREFIX_ISSUE_RE);
      if (prefixMatch) {
        const info = normalizeIssueToken(prefixMatch[1]);
        if (!TECH_ID_RE.test(info.shortId)) {
          const rawTail = prefixMatch[2].replace(/^(?:[\s/:：\-]*#\d+\b)+[\s/:：\-]*/g, '').trim();
          let label;
          if (info.isLeadingHash) {
            label = rawTail ? cleanRequirementLabel(rawTail, info.fallbackLabel) : info.fallbackLabel;
          } else {
            const combined = rawTail ? `${info.shortId} ${rawTail}` : info.shortId;
            label = cleanRequirementLabel(combined, info.fallbackLabel);
          }
          return {
            kind: 'issue',
            key: info.key,
            shortId: info.shortId,
            label,
            scopeByProject: info.scopeByProject,
          };
        }
      }
    }

    for (const text of candidates) {
      if (!text) continue;
      const embMatch = text.match(EMBEDDED_ISSUE_RE);
      if (embMatch) {
        const info = normalizeIssueToken(embMatch[1]);
        if (!TECH_ID_RE.test(info.shortId)) {
          return {
            kind: 'issue',
            key: info.key,
            shortId: info.shortId,
            label: cleanRequirementLabel(parsed.subject || text, info.fallbackLabel),
            scopeByProject: info.scopeByProject,
          };
        }
      }
    }

    if (parsed.hasStandardFormat && parsed.subject) {
      const bracketMatch = parsed.subject.match(BRACKET_THEME_RE);
      const rawTag = bracketMatch ? (bracketMatch[1] || bracketMatch[2] || '').trim() : '';
      const themeLabel = cleanRequirementLabel(rawTag || parsed.subject, rawTag || parsed.subject);
      return {
        kind: 'theme-candidate',
        key: `THEME:${themeLabel.toLowerCase()}`,
        shortId: '',
        label: themeLabel,
        scopeByProject: true,
      };
    }

    return { kind: 'inbox', key: 'INBOX', shortId: '', label: '', scopeByProject: false };
  }

  function resolveRequirementOverrideDescriptor(overrideEntry, projectKey = '__unassigned__') {
    if (!overrideEntry || typeof overrideEntry !== 'object' || Array.isArray(overrideEntry)) return null;
    const rawKey = typeof overrideEntry.key === 'string' ? overrideEntry.key.replace(/\s+/g, ' ').trim() : '';
    if (!rawKey) return null;
    if (rawKey.toUpperCase() === 'INBOX') {
      return { kind: 'inbox', key: 'INBOX', effectiveKey: 'INBOX', label: '', scopeByProject: false };
    }
    const rawLabel = typeof overrideEntry.label === 'string' ? overrideEntry.label.replace(/\s+/g, ' ').trim() : '';
    if (rawKey.includes('::')) {
      const kind = rawKey.includes('::THEME:') ? 'theme' : 'issue';
      const fallback = rawKey.split('::').slice(1).join('::');
      return { kind, key: rawKey, effectiveKey: rawKey, label: cleanRequirementLabel(rawLabel, fallback), scopeByProject: false };
    }
    let m = rawKey.match(/^ISSUE:(.+)$/i);
    if (m) {
      const inner = m[1].trim();
      if (/^[1-9]\d*$/.test(inner)) {
        const key = `ISSUE:${inner}`;
        return {
          kind: 'issue',
          key,
          effectiveKey: `${projectKey}::${key}`,
          label: cleanRequirementLabel(rawLabel, `Issue ${inner}`),
          scopeByProject: true,
        };
      }
      const upper = inner.toUpperCase();
      const key = `ISSUE:${upper}`;
      return {
        kind: 'issue',
        key,
        effectiveKey: key,
        label: cleanRequirementLabel(rawLabel, upper),
        scopeByProject: false,
      };
    }
    m = rawKey.match(/^PR:([1-9]\d*)$/i);
    if (m) {
      const key = `PR:${m[1]}`;
      return {
        kind: 'issue',
        key,
        effectiveKey: `${projectKey}::${key}`,
        label: cleanRequirementLabel(rawLabel, `PR ${m[1]}`),
        scopeByProject: true,
      };
    }
    if (/^(#[1-9]\d*|Issue\s*#?\s*[1-9]\d*|PR\s*#?\s*[1-9]\d*|[Qq]\d+|[A-Za-z][A-Za-z0-9]{1,9}-\d+)$/i.test(rawKey)) {
      const info = normalizeIssueToken(rawKey);
      if (!TECH_ID_RE.test(info.shortId)) {
        return {
          kind: 'issue',
          key: info.key,
          effectiveKey: info.scopeByProject ? `${projectKey}::${info.key}` : info.key,
          label: cleanRequirementLabel(rawLabel, info.fallbackLabel),
          scopeByProject: info.scopeByProject,
        };
      }
    }
    m = rawKey.match(/^TOPIC:(.+)$/i);
    if (m) {
      const topicName = m[1].trim();
      const key = `TOPIC:${topicName.toLowerCase()}`;
      return {
        kind: 'topic',
        key,
        effectiveKey: key,
        label: cleanRequirementLabel(rawLabel, topicName),
        scopeByProject: false,
      };
    }
    m = rawKey.match(/^THEME:(.+)$/i);
    if (m) {
      const themeName = m[1].trim();
      const key = `THEME:${themeName.toLowerCase()}`;
      return {
        kind: 'theme',
        key,
        effectiveKey: `${projectKey}::${key}`,
        label: cleanRequirementLabel(rawLabel, themeName),
        scopeByProject: true,
      };
    }
    const bracketMatch = rawKey.match(BRACKET_THEME_RE);
    if (bracketMatch) {
      const tag = (bracketMatch[1] || bracketMatch[2] || '').trim();
      if (tag) {
        const key = `THEME:${tag.toLowerCase()}`;
        return {
          kind: 'theme',
          key,
          effectiveKey: `${projectKey}::${key}`,
          label: cleanRequirementLabel(rawLabel, tag),
          scopeByProject: true,
        };
      }
    }
    if (/^convgroup:/i.test(rawKey)) {
      const slug = rawKey.slice('convgroup:'.length).trim();
      const key = `convgroup:${slug}`;
      return {
        kind: 'convgroup',
        key,
        effectiveKey: key,
        label: cleanRequirementLabel(rawLabel, slug || rawKey),
        scopeByProject: false,
      };
    }
    const key = rawKey.includes(':') ? rawKey : `OVERRIDE:${rawKey}`;
    return {
      kind: 'override',
      key,
      effectiveKey: key,
      label: cleanRequirementLabel(rawLabel, rawKey),
      scopeByProject: false,
    };
  }

  function resolveGroupIdDescriptor(groupId, groupLabel = '') {
    const raw = String(groupId || '').replace(/\s+/g, ' ').trim();
    if (!raw) return null;
    const hasPrefix = /^convgroup:/i.test(raw);
    const slug = hasPrefix ? raw.slice('convgroup:'.length).trim() : raw;
    if (!slug) return null;
    const key = `convgroup:${slug}`;
    return {
      kind: 'convgroup',
      key,
      effectiveKey: key,
      label: cleanRequirementLabel(groupLabel || slug, key),
      scopeByProject: false,
    };
  }

  function assignRequirements(convs) {
    return (convs || []).map(conv => ({
      ...conv,
      reqKey: 'INBOX',
      reqLabel: '',
      reqKind: 'inbox',
      reqCount: 1,
      reqSource: 'inbox',
    }));
  }

  function getStatusGroup(conv) {
    if (conv.statusGroup === 'blocked' || conv.statusGroup === 'in_progress' || conv.statusGroup === 'idle') {
      return conv.statusGroup;
    }
    return conv.status === 'running' ? 'in_progress' : 'idle';
  }

  function isActiveConv(conv) {
    const sg = getStatusGroup(conv);
    return sg === 'in_progress' || sg === 'blocked';
  }

  function getSortTimestampMs(conv, sortBy = 'last_updated') {
    if (sortBy === 'last_user_prompt') {
      return Number(conv?.userInputAtMs || conv?.updatedAtMs || 0);
    }
    return Number(conv?.updatedAtMs || 0);
  }

  function collectUnreadIds(convs) {
    const ids = [];
    for (const c of convs || []) {
      if (c && c.id && (c.isUnread || c.markedAsUnread)) ids.push(c.id);
    }
    return ids;
  }

  function formatRelativeTime(ms) {
    if (!ms) return '';
    const diff = Date.now() - ms;
    if (diff < 60000) return 'now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h`;
    if (diff < 86400000 * 7) return `${Math.floor(diff / 86400000)}d`;
    const d = new Date(ms);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }

  function compareInternalRows(a, b, sortBy = 'last_updated') {
    const rank = c => {
      const sg = getStatusGroup(c);
      if (sg === 'blocked') return 0;
      if (sg === 'in_progress') return 1;
      return c.isUnread ? 2 : 3;
    };
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return getSortTimestampMs(b, sortBy) - getSortTimestampMs(a, sortBy);
  }

  function buildReqClusters(convs, sortBy = 'last_updated') {
    const byReq = new Map();
    const standaloneRows = [];
    for (const c of convs) {
      if (c.reqKind && c.reqKind !== 'inbox' && c.reqKey && c.reqKey !== 'INBOX') {
        if (!byReq.has(c.reqKey)) byReq.set(c.reqKey, []);
        byReq.get(c.reqKey).push(c);
      } else {
        standaloneRows.push(c);
      }
    }

    const clusters = [];
    for (const [reqKey, groupItems] of byReq.entries()) {
      if (!groupItems.length) continue;
      const sorted = [...groupItems].sort((a, b) => compareInternalRows(a, b, sortBy));
      let blockedCount = 0;
      let runningCount = 0;
      let unreadCount = 0;
      const unreadIds = [];
      let latestMs = 0;
      let latestActiveMs = 0;
      let bestLabel = sorted[0]?.reqLabel || reqKey;

      for (const it of sorted) {
        const sg = getStatusGroup(it);
        const ms = getSortTimestampMs(it, sortBy);
        if (it.isUnread || it.markedAsUnread) unreadIds.push(it.id);
        if (sg === 'blocked') {
          blockedCount += 1;
          if (ms > latestActiveMs) latestActiveMs = ms;
        } else if (sg === 'in_progress') {
          runningCount += 1;
          if (ms > latestActiveMs) latestActiveMs = ms;
        } else if (it.isUnread) {
          unreadCount += 1;
        }
        if (ms > latestMs) latestMs = ms;
        if (it.reqLabel && it.reqLabel.length > bestLabel.length) bestLabel = it.reqLabel;
      }

      const highestStatus = blockedCount > 0
        ? 'blocked'
        : (runningCount > 0 ? 'in_progress' : 'idle');

      clusters.push({
        kind: 'group',
        reqKey,
        label: bestLabel,
        items: sorted,
        blockedCount,
        runningCount,
        unreadCount,
        unreadIds,
        isUnread: unreadCount > 0,
        highestStatus,
        latestMs,
        latestActiveMs: latestActiveMs || latestMs,
      });
    }

    return { clusters, standaloneRows };
  }

  function sortReqClusters(clusters) {
    const rank = g => {
      if (g.highestStatus === 'blocked') return 0;
      if (g.highestStatus === 'in_progress') return 1;
      return g.isUnread ? 2 : 3;
    };
    return [...clusters].sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      if (ra <= 1) return (b.latestActiveMs || 0) - (a.latestActiveMs || 0);
      return (b.latestMs || 0) - (a.latestMs || 0);
    });
  }

  function makeReqClusterHeader(cluster, gPathKey, depth, isCollapsed, toggleKey) {
    return {
      type: 'header',
      id: `header-agy-req:${gPathKey}`,
      label: cluster.label,
      count: cluster.items.length,
      isCollapsed,
      _agyKind: 'req-header',
      _agyDepth: depth,
      _agyToggleKey: toggleKey,
      _agyRunning: cluster.runningCount + cluster.blockedCount,
      _agyBlocked: cluster.blockedCount,
      _agyUnread: cluster.unreadCount,
      _agyUnreadIds: cluster.unreadIds || [],
      _agyTotal: cluster.items.length,
      _agyLatestMs: cluster.latestMs,
    };
  }

  function makePageShowMore(pageKey, remaining, depth, t, forceIndent = false) {
    const indented = forceIndent || depth > 0;
    const effectiveDepth = forceIndent ? Math.max(depth, 1) : depth;
    return {
      type: 'show-more',
      id: `show-more-agy-page:${pageKey}`,
      groupId: `agy-page:${pageKey}`,
      isIndented: indented,
      label: `${t.showMore} (${remaining})`,
      _agyIndentPx: indented ? effectiveDepth * 14 : 0,
    };
  }

  function resolveHeaderCollapse(items, toggleKey, defaultCollapsed, opts) {
    const baseCollapsed = defaultCollapsed ? !opts.collapsedSet.has(toggleKey) : opts.collapsedSet.has(toggleKey);
    if (!baseCollapsed || !opts?._revealOut || !Array.isArray(items) || !items.some(opts._revealMatchFn)) {
      return baseCollapsed;
    }
    opts._revealOut.toggleOps.push({ toggleKey, action: defaultCollapsed ? 'add' : 'delete' });
    if (defaultCollapsed) opts.collapsedSet.add(toggleKey);
    else opts.collapsedSet.delete(toggleKey);
    return false;
  }

  function sliceWithReveal(list, baseLimit, pageKey, matcherFn, opts) {
    const rawLimit = !opts.isHistory ? (opts.expandedLimits[pageKey] || baseLimit) : list.length;
    const head = list.slice(0, rawLimit);
    if (!opts?._revealOut || head.some(matcherFn)) {
      return head;
    }
    const idx = list.findIndex(matcherFn);
    if (idx < 0 || idx < rawLimit) return head;
    const raised = idx + 15;
    opts._revealOut.limitPatches[pageKey] = raised;
    opts.expandedLimits[pageKey] = raised;
    return list.slice(0, raised);
  }

  function makeStandaloneHeader(standaloneRows, prefixPath, depth, opts) {
    const inboxPathKey = prefixPath ? `${prefixPath}/req:INBOX` : 'req:INBOX';
    const inboxToggleKey = `exp:${inboxPathKey}`;
    const isCollapsed = resolveHeaderCollapse(standaloneRows, inboxToggleKey, true, opts);
    let runningCount = 0;
    let unreadCount = 0;
    const unreadIds = [];
    for (const c of standaloneRows) {
      if (c.isUnread || c.markedAsUnread) unreadIds.push(c.id);
      if (isActiveConv(c)) runningCount += 1;
      else if (c.isUnread) unreadCount += 1;
    }
    return {
      inboxPathKey,
      isCollapsed,
      header: {
        type: 'header',
        id: `header-agy:${inboxPathKey}`,
        label: opts.t.standalone,
        count: standaloneRows.length,
        isCollapsed,
        _agyKind: 'top-header',
        _agyIconName: 'folder',
        _agyDepth: depth,
        _agyToggleKey: inboxToggleKey,
        _agyRunning: runningCount,
        _agyUnread: unreadCount,
        _agyUnreadIds: unreadIds,
      },
    };
  }

  function emitClusterGroupItems(out, cluster, gPathKey, depth, bucketKey, opts) {
    const { expandedReadIdleGroups, activeChatId, t, isHistory } = opts;
    const isIdleBucket = bucketKey === 'idle';
    const defaultCollapsed = isIdleBucket;
    const toggleKey = defaultCollapsed ? `exp:${gPathKey}` : `col:${gPathKey}`;
    const isCollapsed = resolveHeaderCollapse(cluster.items, toggleKey, defaultCollapsed, opts);

    out.push({
      type: 'header',
      id: `header-agy-req:${gPathKey}`,
      label: cluster.label,
      count: cluster.items.length,
      isCollapsed,
      _agyKind: 'req-header',
      _agyDepth: depth,
      _agyToggleKey: toggleKey,
      _agyRunning: cluster.runningCount + cluster.blockedCount,
      _agyBlocked: cluster.blockedCount,
      _agyUnread: cluster.unreadCount,
      _agyUnreadIds: cluster.unreadIds || [],
      _agyTotal: cluster.items.length,
      _agyLatestMs: cluster.latestMs,
    });

    if (isCollapsed) return;

    const childGroupId = `agy-nested-d${Math.min(Math.max(depth, 1), 3)}:${gPathKey}`;
    if (!isIdleBucket && !isHistory) {
      const visibleNow = [];
      const foldedReadIdle = [];
      for (const it of cluster.items) {
        if (getStatusGroup(it) !== 'idle' || it.isUnread || (activeChatId && it.id === activeChatId)) {
          visibleNow.push(it);
        } else {
          foldedReadIdle.push(it);
        }
      }
      for (const it of visibleNow) {
        out.push({ type: 'row', id: it.id, cascadeId: it.id, isIndented: true, groupId: childGroupId });
      }
      if (foldedReadIdle.length > 0) {
        let foldExpanded = expandedReadIdleGroups.has(gPathKey);
        if (!foldExpanded && opts?._revealOut && foldedReadIdle.some(opts._revealMatchFn)) {
          opts._revealOut.readIdleKeys.push(gPathKey);
          expandedReadIdleGroups.add(gPathKey);
          foldExpanded = true;
        }
        if (foldExpanded) {
          for (const it of foldedReadIdle) {
            out.push({ type: 'row', id: it.id, cascadeId: it.id, isIndented: true, groupId: childGroupId });
          }
          out.push({
            type: 'show-more',
            id: `show-more-agy-fold:${gPathKey}`,
            groupId: `agy-fold:${gPathKey}`,
            isIndented: true,
            label: (t.collapseReadIdle || '▾ 收起 {n} 条已读空闲会话').replace('{n}', String(foldedReadIdle.length)),
            _agyIndentPx: depth * 14,
          });
        } else {
          out.push({
            type: 'show-more',
            id: `show-more-agy-fold:${gPathKey}`,
            groupId: `agy-fold:${gPathKey}`,
            isIndented: true,
            label: (t.expandReadIdle || '▸ 展开其余 {n} 条已读空闲会话').replace('{n}', String(foldedReadIdle.length)),
            _agyIndentPx: depth * 14,
          });
        }
      }
      return;
    }

    for (const it of cluster.items) {
      out.push({ type: 'row', id: it.id, cascadeId: it.id, isIndented: true, groupId: childGroupId });
    }
  }

  const EPS_MS = 1000;

  function classifyInboxConversation(conv, inboxPrefs, nowMs = Date.now()) {
    if (!conv || !inboxPrefs || inboxPrefs.enabled === false || conv.isArchived) {
      return { bucket: 'idle', reason: 'disabled', anchorMs: Number(conv?.updatedAtMs || 0) };
    }
    if (getStatusGroup(conv) !== 'idle') {
      return { bucket: 'active', reason: 'active', anchorMs: Number(conv.updatedAtMs || 0) };
    }

    const id = conv.id;
    const updatedAtMs = Number(conv.updatedAtMs || 0);
    const userInputAtMs = Number(conv.userInputAtMs || 0);
    const enabledAtMs = Number(inboxPrefs.enabledAtMs || 0);
    const retireHours = Math.max(1, Number(inboxPrefs.autoRetireHours || 24));
    const retireWindowMs = retireHours * 3600000;

    const rawSettled = inboxPrefs.settled?.[id];
    const settledValid = Boolean(
      rawSettled
      && Number(rawSettled.atMs) > 0
      && !(updatedAtMs > Number(rawSettled.updatedMs || 0) + EPS_MS)
    );

    const rawFollowAtMs = Number(inboxPrefs.followUp?.[id] || 0);
    const followNewTurn = rawFollowAtMs > 0
      && userInputAtMs > rawFollowAtMs + EPS_MS
      && updatedAtMs > userInputAtMs + EPS_MS;
    const followValid = rawFollowAtMs > 0 && !followNewTurn;

    let winner = null;
    let bestAt = -1;
    if (settledValid && Number(rawSettled.atMs) > bestAt) {
      bestAt = Number(rawSettled.atMs);
      winner = 'settled';
    }
    if (followValid && rawFollowAtMs > bestAt) {
      bestAt = rawFollowAtMs;
      winner = 'followUp';
    }
    if (winner === 'followUp') {
      return {
        bucket: 'inbox',
        isFollowUp: true,
        followUpAtMs: rawFollowAtMs,
        anchorMs: Math.max(rawFollowAtMs, updatedAtMs),
        reason: 'follow_up',
      };
    }

    if (winner === 'settled') {
      if (conv.markedAsUnread && rawSettled.settledMarkedUnread !== true) {
        return {
          bucket: 'inbox',
          isManualUnread: true,
          anchorMs: Math.max(updatedAtMs, nowMs),
          reason: 'marked_unread',
        };
      }
      return {
        bucket: 'idle',
        isSettled: true,
        settledAtMs: Number(rawSettled.atMs),
        anchorMs: updatedAtMs,
        reason: 'settled',
      };
    }

    if (conv.markedAsUnread) {
      return {
        bucket: 'inbox',
        isManualUnread: true,
        anchorMs: Math.max(updatedAtMs, enabledAtMs || 0),
        reason: 'marked_unread',
      };
    }

    if (enabledAtMs > 0 && updatedAtMs >= enabledAtMs - EPS_MS) {
      if (nowMs - updatedAtMs <= retireWindowMs) {
        return {
          bucket: 'inbox',
          anchorMs: updatedAtMs,
          reason: 'new_idle',
        };
      }
      return {
        bucket: 'idle',
        isAutoRetired: true,
        anchorMs: updatedAtMs,
        reason: 'auto_retired',
      };
    }

    return {
      bucket: 'idle',
      anchorMs: updatedAtMs,
      reason: 'historical',
    };
  }

  function applyAgySidebarFilters(convs, filters = {}, inboxPrefs = null, nowMs = Date.now()) {
    const f = filters && typeof filters === 'object' ? filters : {};
    const has = key => Array.isArray(f[key]) && f[key].length > 0;
    const cutoff = f.recent === 'today' ? nowMs - 24 * 3600000 : (f.recent === '7d' ? nowMs - 7 * 24 * 3600000 : 0);
    return (convs || []).filter(c => {
      if (!c) return false;
      if (has('projects') && !f.projects.includes(c.projectKey || c.projectId || c.project || '')) return false;
      if (has('statuses') && !f.statuses.includes(getStatusGroup(c))) return false;
      if (has('envs') && !f.envs.includes(c.envKind || 'local')) return false;
      if (cutoff && Number(c.updatedAtMs || 0) < cutoff) return false;
      if (f.hideNested && Number(c.nestingDepth || 0) > 0) return false;
      if (f.hideSettled && inboxPrefs && classifyInboxConversation(c, inboxPrefs, nowMs).reason === 'settled') return false;
      return true;
    });
  }

  function partitionInboxBuckets(convs, inboxPrefs, nowMs = Date.now()) {
    const inboxEntries = [];
    const remainingConvs = [];
    const metaById = new Map();

    for (const c of convs || []) {
      const cls = classifyInboxConversation(c, inboxPrefs, nowMs);
      metaById.set(c.id, cls);
      if (cls.bucket === 'inbox') {
        inboxEntries.push({ conv: c, cls });
      } else {
        remainingConvs.push(c);
      }
    }

    const inboxRank = entry => {
      if (entry.conv.isUnread || entry.cls.isWoke || entry.cls.isManualUnread) return 0;
      if (entry.cls.isFollowUp) return 1;
      return 2;
    };

    inboxEntries.sort((a, b) => {
      const ra = inboxRank(a);
      const rb = inboxRank(b);
      if (ra !== rb) return ra - rb;
      return (b.cls.anchorMs || b.conv.updatedAtMs || 0) - (a.cls.anchorMs || a.conv.updatedAtMs || 0);
    });

    return { inboxEntries, remainingConvs, metaById };
  }

  function buildInboxSectionItems(inboxEntries, opts) {
    const { t } = opts;
    const out = [];

    const inboxToggleKey = 'col:inbox';
    const isInboxCollapsed = resolveHeaderCollapse(inboxEntries.map(e => e.conv), inboxToggleKey, false, opts);
    const inboxUnreadIds = inboxEntries
      .filter(e => Boolean(e.conv.isUnread) || Boolean(e.cls.isWoke) || Boolean(e.cls.isManualUnread))
      .map(e => e.conv.id)
      .filter(Boolean);
    const inboxSettleableIds = inboxEntries
      .filter(e => !e.cls.isFollowUp)
      .map(e => e.conv.id)
      .filter(Boolean);
    const inboxUnreadCount = inboxUnreadIds.length;

    out.push({
      type: 'header',
      id: 'header-inbox',
      label: t.inboxTitle || 'Inbox',
      count: inboxEntries.length,
      isCollapsed: inboxEntries.length === 0 ? true : isInboxCollapsed,
      _agyKind: 'top-header',
      _agyIconName: 'inbox',
      _agyInboxKind: 'inbox',
      _agyDepth: 0,
      _agyToggleKey: inboxToggleKey,
      _agyUnread: inboxUnreadCount,
      _agyUnreadIds: inboxUnreadIds,
      _agySettleableIds: inboxSettleableIds,
    });

    if (!isInboxCollapsed && inboxEntries.length > 0) {
      const visible = sliceWithReveal(inboxEntries, 40, 'inbox:list', e => opts?._revealMatchFn?.(e.conv), opts);
      for (const e of visible) {
        out.push({
          type: 'row',
          id: e.conv.id,
          cascadeId: e.conv.id,
          isIndented: true,
          groupId: 'inbox',
        });
      }
      if (inboxEntries.length > visible.length) {
        out.push({
          type: 'show-more',
          id: 'show-more-agy-page:inbox:list',
          groupId: 'agy-page:inbox:list',
          isIndented: false,
          label: `${t.showMore || 'Show more'} (${inboxEntries.length - visible.length})`,
          _agyIndentPx: 0,
        });
      }
    }

    return out;
  }

  function buildStatusRequirementItems(convs, prefixPath, depth, opts) {
    const { t, isHistory } = opts;
    const sortBy = opts.sortBy || 'last_updated';
    const { clusters, standaloneRows } = buildReqClusters(convs, sortBy);

    const buckets = {
      blocked: { key: 'blocked', nativeId: 'status-blocked', label: t.statusBlocked, iconName: 'error', entries: [], rawCount: 0 },
      in_progress: { key: 'in_progress', nativeId: 'status-in-progress', label: t.statusInProgress, iconName: 'schedule', entries: [], rawCount: 0 },
      idle: { key: 'idle', nativeId: 'status-idle', label: t.statusIdle, iconName: 'check_circle', entries: [], rawCount: 0 },
    };

    for (const c of standaloneRows) {
      const sg = getStatusGroup(c);
      const b = buckets[sg] || buckets.idle;
      const ts = getSortTimestampMs(c, sortBy);
      b.rawCount += 1;
      b.entries.push({
        kind: 'single',
        conv: c,
        isUnread: Boolean(c.isUnread),
        latestMs: ts,
        latestActiveMs: ts,
      });
    }

    for (const g of clusters) {
      const b = buckets[g.highestStatus] || buckets.idle;
      b.rawCount += g.items.length;
      b.entries.push(g);
    }

    for (const bKey of ['blocked', 'in_progress']) {
      buckets[bKey].entries.sort((a, b) => (b.latestActiveMs || 0) - (a.latestActiveMs || 0));
    }
    buckets.idle.entries.sort((a, b) => {
      if (Boolean(a.isUnread) !== Boolean(b.isUnread)) return a.isUnread ? -1 : 1;
      return (b.latestMs || 0) - (a.latestMs || 0);
    });

    const out = [];
    const inboxInsert = depth === 0 && Array.isArray(opts._inboxItemsBeforeIdle) && opts._inboxItemsBeforeIdle.length > 0
      ? opts._inboxItemsBeforeIdle
      : null;
    let inboxSpliced = false;
    for (const bKey of ['blocked', 'in_progress', 'idle']) {
      if (bKey === 'idle' && inboxInsert && !inboxSpliced) {
        out.push(...inboxInsert);
        inboxSpliced = true;
      }
      const bucket = buckets[bKey];
      if (!bucket.entries.length) continue;

      const statusPathKey = prefixPath ? `${prefixPath}/status:${bKey}` : `status:${bKey}`;
      const statusToggleKey = `col:${statusPathKey}`;
      const bucketConvs = bucket.entries.flatMap(e => (e.kind === 'single' ? [e.conv] : e.items));
      const isStatusCollapsed = resolveHeaderCollapse(bucketConvs, statusToggleKey, false, opts);
      const unreadIds = collectUnreadIds(bucketConvs);

      out.push({
        type: 'header',
        id: depth === 0 ? `header-${bucket.nativeId}` : `header-agy:${statusPathKey}`,
        label: bucket.label,
        count: bucket.rawCount,
        isCollapsed: isStatusCollapsed,
        _agyKind: 'top-header',
        _agyIconName: bucket.iconName,
        _agyDepth: depth,
        _agyToggleKey: statusToggleKey,
        _agyStatusKey: bKey,
        _agyUnread: bKey === 'idle' ? unreadIds.length : 0,
        _agyUnreadIds: unreadIds,
      });

      if (isStatusCollapsed) continue;

      let visible = bKey === 'idle' && !isHistory
        ? sliceWithReveal(bucket.entries, 40, statusPathKey, e => (e.kind === 'single' ? opts?._revealMatchFn?.(e.conv) : e.items.some(opts?._revealMatchFn || (() => false))), opts)
        : bucket.entries;
      if (bucket.entries.length > visible.length && opts.activeChatId) {
        const hasActive = visible.some(e => e.kind === 'single' ? e.conv.id === opts.activeChatId : e.items.some(it => it.id === opts.activeChatId));
        if (!hasActive) {
          const activeEntry = bucket.entries.find(e => e.kind === 'single' ? e.conv.id === opts.activeChatId : e.items.some(it => it.id === opts.activeChatId));
          if (activeEntry) visible = [...visible, activeEntry];
        }
      }
      const singleGroupId = depth > 0 ? `agy-nested-d${Math.min(depth, 3)}:${statusPathKey}` : bucket.nativeId;

      for (const entry of visible) {
        if (entry.kind === 'single') {
          out.push({
            type: 'row',
            id: entry.conv.id,
            cascadeId: entry.conv.id,
            isIndented: true,
            groupId: singleGroupId,
          });
        } else {
          const gPathKey = `${statusPathKey}/req:${entry.reqKey}`;
          emitClusterGroupItems(out, entry, gPathKey, depth + 1, bKey, opts);
        }
      }

      if (bucket.entries.length > visible.length) {
        const remaining = bucket.entries.length - visible.length;
        out.push({
          type: 'show-more',
          id: `show-more-agy-page:${statusPathKey}`,
          groupId: `agy-page:${statusPathKey}`,
          isIndented: depth > 0,
          label: `${t.showMore} (${remaining})`,
          _agyIndentPx: depth > 0 ? depth * 14 : 0,
        });
      }
    }

    if (inboxInsert && !inboxSpliced) {
      out.push(...inboxInsert);
    }

    return out;
  }

  function buildRequirementOnlyItems(convs, prefixPath, depth, opts) {
    const { t } = opts;
    const sortBy = opts.sortBy || 'last_updated';
    const { clusters, standaloneRows } = buildReqClusters(convs, sortBy);
    const sortedClusters = sortReqClusters(clusters);

    const pageKey = prefixPath || 'root:requirement';
    const visible = sliceWithReveal(sortedClusters, 40, pageKey, c => c.items.some(opts?._revealMatchFn || (() => false)), opts);

    const out = [];
    for (const cluster of visible) {
      const gPathKey = prefixPath ? `${prefixPath}/req:${cluster.reqKey}` : `req:${cluster.reqKey}`;
      emitClusterGroupItems(out, cluster, gPathKey, depth, cluster.highestStatus, opts);
    }

    if (sortedClusters.length > visible.length) {
      out.push(makePageShowMore(pageKey, sortedClusters.length - visible.length, depth, t));
    }

    if (standaloneRows.length > 0) {
      const { inboxPathKey, isCollapsed: isInboxCollapsed, header } = makeStandaloneHeader(
        standaloneRows,
        prefixPath,
        depth,
        opts,
      );
      out.push(header);
      if (!isInboxCollapsed) {
        const sortedStandalone = [...standaloneRows].sort((a, b) => {
          if (isActiveConv(a) !== isActiveConv(b)) return isActiveConv(a) ? -1 : 1;
          if (Boolean(a.isUnread) !== Boolean(b.isUnread)) return a.isUnread ? -1 : 1;
          return getSortTimestampMs(b, sortBy) - getSortTimestampMs(a, sortBy);
        });
        const visStandalone = sliceWithReveal(sortedStandalone, 40, inboxPathKey, opts?._revealMatchFn, opts);
        const childGroupId = `agy-nested-d${Math.min(Math.max(depth, 1), 3)}:${inboxPathKey}`;
        for (const c of visStandalone) {
          out.push({
            type: 'row',
            id: c.id,
            cascadeId: c.id,
            isIndented: true,
            groupId: childGroupId,
          });
        }
        if (sortedStandalone.length > visStandalone.length) {
          out.push(makePageShowMore(inboxPathKey, sortedStandalone.length - visStandalone.length, depth, t, true));
        }
      }
    }

    return out;
  }

  function partitionByDimension(items, dim, t, sortBy = 'last_updated') {
    if (dim === 'status') {
      const buckets = {
        blocked: { key: 'status:blocked', nativeId: 'status-blocked', label: t.statusBlocked, iconName: 'error', items: [], isFallback: false },
        in_progress: { key: 'status:in_progress', nativeId: 'status-in-progress', label: t.statusInProgress, iconName: 'schedule', items: [], isFallback: false },
        idle: { key: 'status:idle', nativeId: 'status-idle', label: t.statusIdle, iconName: 'check_circle', items: [], isFallback: true },
      };
      for (const c of items) {
        const sg = getStatusGroup(c);
        (buckets[sg] || buckets.idle).items.push(c);
      }
      return [buckets.blocked, buckets.in_progress, buckets.idle].filter(b => b.items.length > 0);
    }

    if (dim === 'location') {
      const buckets = {
        local: { key: 'loc:local', nativeId: 'loc-local', label: t.envLocal, iconName: 'computer', items: [], isFallback: false },
        cloud: { key: 'loc:cloud', nativeId: 'loc-cloud', label: t.envCloud, iconName: 'cloud', items: [], isFallback: false },
      };
      for (const c of items) {
        (c.envKind === 'cloud' ? buckets.cloud : buckets.local).items.push(c);
      }
      return [buckets.local, buckets.cloud].filter(b => b.items.length > 0);
    }

    const map = new Map();
    for (const c of items) {
      let rawKey;
      let label;
      let iconName;
      let isFallback = false;

      if (dim === 'requirement') {
        rawKey = `req:${c.reqKey || 'INBOX'}`;
        isFallback = (c.reqKind || 'inbox') === 'inbox';
        label = isFallback ? t.standalone : (c.reqLabel || c.reqKey);
        iconName = isFallback ? 'folder' : 'sell';
      } else if (dim === 'project') {
        isFallback = Boolean(c.isUnassigned);
        rawKey = `proj:${isFallback ? '__unassigned__' : c.projectKey}`;
        label = isFallback ? t.standalone : (c.projectName || c.projectKey);
        iconName = 'folder';
      } else {
        const repo = c.repoName || '';
        isFallback = !repo;
        rawKey = `repo:${repo || '__standalone__'}`;
        label = isFallback ? t.standalone : repo;
        iconName = isFallback ? 'folder' : 'account_tree';
      }

      if (!map.has(rawKey)) {
        map.set(rawKey, {
          key: rawKey,
          label,
          iconName,
          isFallback,
          items: [],
          activeCount: 0,
          latestMs: 0,
        });
      }
      const g = map.get(rawKey);
      g.items.push(c);
      if (isActiveConv(c)) g.activeCount += 1;
      const ts = getSortTimestampMs(c, sortBy);
      if (ts > g.latestMs) g.latestMs = ts;
    }

    const named = [];
    let fallback = null;
    for (const g of map.values()) {
      if (!g.items.length) continue;
      if (g.isFallback) fallback = g;
      else named.push(g);
    }
    named.sort((a, b) => {
      if ((a.activeCount > 0) !== (b.activeCount > 0)) return b.activeCount - a.activeCount;
      return b.latestMs - a.latestMs;
    });
    if (fallback) named.push(fallback);
    return named;
  }

  function buildNestedTree(items, dims, depth, pathPrefix, t, sortBy = 'last_updated') {
    if (depth >= dims.length) return [];
    const buckets = partitionByDimension(items, dims[depth], t, sortBy);
    return buckets.map(b => {
      const pathKey = pathPrefix ? `${pathPrefix}/${b.key}` : b.key;
      const children = depth + 1 < dims.length
        ? buildNestedTree(b.items, dims, depth + 1, pathKey, t, sortBy)
        : null;
      return {
        ...b,
        pathKey,
        depth,
        children,
      };
    });
  }

  function emitGenericDims(convs, dims, prefixPath, depth, opts) {
    const { t } = opts;
    const sortBy = opts.sortBy || 'last_updated';
    if (dims.length === 0) {
      const sorted = [...convs].sort((a, b) => {
        if (isActiveConv(a) !== isActiveConv(b)) return isActiveConv(a) ? -1 : 1;
        if (Boolean(a.isUnread) !== Boolean(b.isUnread)) return a.isUnread ? -1 : 1;
        return getSortTimestampMs(b, sortBy) - getSortTimestampMs(a, sortBy);
      });
      const key = prefixPath || 'root:none';
      const visible = sliceWithReveal(sorted, 60, key, opts?._revealMatchFn, opts);
      const out = visible.map(c => ({
        type: 'row',
        id: c.id,
        cascadeId: c.id,
        isIndented: depth > 0,
        groupId: depth > 0 ? `agy-nested-d${Math.min(depth, 3)}:${key}` : 'all',
      }));
      if (sorted.length > visible.length) {
        out.push({
          type: 'show-more',
          id: `show-more-agy-page:${key}`,
          groupId: `agy-page:${key}`,
          isIndented: depth > 0,
          label: `${t.showMore} (${sorted.length - visible.length})`,
          _agyIndentPx: depth > 0 ? depth * 14 : 0,
        });
      }
      return out;
    }

    const statusIdx = dims.indexOf('status');
    const reqIdx = dims.indexOf('requirement');
    if (statusIdx >= 0 && reqIdx >= 0 && statusIdx < reqIdx) {
      const outerDims = dims.filter(d => d !== 'status' && d !== 'requirement');
      if (outerDims.length === 0) {
        return buildStatusRequirementItems(convs, prefixPath, depth, opts);
      }
      const [headDim, ...tailOuter] = outerDims;
      const buckets = partitionByDimension(convs, headDim, t, sortBy);
      const out = [];
      for (const b of buckets) {
        const pathKey = prefixPath ? `${prefixPath}/${b.key}` : b.key;
        const toggleKey = `col:${pathKey}`;
        const isCollapsed = resolveHeaderCollapse(b.items, toggleKey, false, opts);
        const unreadIds = collectUnreadIds(b.items);
        out.push({
          type: 'header',
          id: `header-agy:${pathKey}`,
          label: b.label,
          count: b.items.length,
          isCollapsed,
          _agyKind: 'top-header',
          _agyIconName: b.iconName,
          _agyDepth: depth,
          _agyToggleKey: toggleKey,
          _agyUnread: unreadIds.length,
          _agyUnreadIds: unreadIds,
        });
        if (!isCollapsed) {
          out.push(...emitGenericDims(b.items, [...tailOuter, 'status', 'requirement'], pathKey, depth + 1, opts));
        }
      }
      return out;
    }

    if (dims.length === 1 && dims[0] === 'requirement') {
      return buildRequirementOnlyItems(convs, prefixPath, depth, opts);
    }

    const [headDim, ...restDims] = dims;
    if (headDim === 'requirement') {
      const { clusters, standaloneRows } = buildReqClusters(convs, sortBy);
      const sortedClusters = sortReqClusters(clusters);
      const pageKey = prefixPath ? `${prefixPath}/req:groups` : 'root:requirement';
      const visible = sliceWithReveal(sortedClusters, 40, pageKey, c => c.items.some(opts?._revealMatchFn || (() => false)), opts);
      const out = [];
      for (const cluster of visible) {
        const gPathKey = prefixPath ? `${prefixPath}/req:${cluster.reqKey}` : `req:${cluster.reqKey}`;
        const defaultCollapsed = cluster.highestStatus === 'idle';
        const toggleKey = defaultCollapsed ? `exp:${gPathKey}` : `col:${gPathKey}`;
        const isCollapsed = resolveHeaderCollapse(cluster.items, toggleKey, defaultCollapsed, opts);
        out.push(makeReqClusterHeader(cluster, gPathKey, depth, isCollapsed, toggleKey));
        if (!isCollapsed) {
          out.push(...emitGenericDims(cluster.items, restDims, gPathKey, depth + 1, opts));
        }
      }
      if (sortedClusters.length > visible.length) {
        out.push(makePageShowMore(pageKey, sortedClusters.length - visible.length, depth, t));
      }
      if (standaloneRows.length > 0) {
        const { inboxPathKey, isCollapsed: isInboxCollapsed, header } = makeStandaloneHeader(
          standaloneRows,
          prefixPath,
          depth,
          opts,
        );
        out.push(header);
        if (!isInboxCollapsed) {
          out.push(...emitGenericDims(standaloneRows, restDims, inboxPathKey, depth + 1, opts));
        }
      }
      return out;
    }

    const buckets = partitionByDimension(convs, headDim, t, sortBy);
    const out = [];
    const inboxInsert = depth === 0 && headDim === 'status' && Array.isArray(opts._inboxItemsBeforeIdle) && opts._inboxItemsBeforeIdle.length > 0
      ? opts._inboxItemsBeforeIdle
      : null;
    let inboxSpliced = false;
    for (const b of buckets) {
      if (inboxInsert && !inboxSpliced && b.key === 'status:idle') {
        out.push(...inboxInsert);
        inboxSpliced = true;
      }
      const pathKey = prefixPath ? `${prefixPath}/${b.key}` : b.key;
      const toggleKey = `col:${pathKey}`;
      const isCollapsed = resolveHeaderCollapse(b.items, toggleKey, false, opts);
      const unreadIds = collectUnreadIds(b.items);
      out.push({
        type: 'header',
        id: depth === 0 && b.nativeId ? `header-${b.nativeId}` : `header-agy:${pathKey}`,
        label: b.label,
        count: b.items.length,
        isCollapsed,
        _agyKind: 'top-header',
        _agyIconName: b.iconName,
        _agyDepth: depth,
        _agyToggleKey: toggleKey,
        _agyUnread: headDim === 'status' ? (b.key === 'status:idle' ? unreadIds.length : 0) : unreadIds.length,
        _agyUnreadIds: unreadIds,
      });
      if (isCollapsed) continue;
      if (restDims.length > 0) {
        out.push(...emitGenericDims(b.items, restDims, pathKey, depth + 1, { ...opts, _inboxItemsBeforeIdle: null }));
      } else {
        const sorted = [...b.items].sort((a, b2) => {
          if (Boolean(a.isUnread) !== Boolean(b2.isUnread)) return a.isUnread ? -1 : 1;
          return getSortTimestampMs(b2, sortBy) - getSortTimestampMs(a, sortBy);
        });
        const baseLimit = !opts.isHistory && (b.isFallback || sorted.length > 40) ? 40 : sorted.length;
        const visible = sliceWithReveal(sorted, baseLimit, pathKey, opts?._revealMatchFn, opts);
        const childGroupId = depth > 0 ? `agy-nested-d${Math.min(depth, 3)}:${pathKey}` : (b.nativeId || `agy:${pathKey}`);
        for (const c of visible) {
          out.push({
            type: 'row',
            id: c.id,
            cascadeId: c.id,
            isIndented: true,
            groupId: childGroupId,
          });
        }
        if (sorted.length > visible.length) {
          out.push({
            type: 'show-more',
            id: `show-more-agy-page:${pathKey}`,
            groupId: `agy-page:${pathKey}`,
            isIndented: depth > 0,
            label: `${t.showMore} (${sorted.length - visible.length})`,
            _agyIndentPx: depth > 0 ? depth * 14 : 0,
          });
        }
      }
    }
    if (inboxInsert && !inboxSpliced) {
      out.push(...inboxInsert);
    }
    return out;
  }

  function buildCindyInboxItems(convs, opts = {}) {
    const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
    const inboxPrefs = opts.inbox || {};
    const tab = ['todo', 'active', 'done'].includes(opts.inboxTab) ? opts.inboxTab : 'todo';
    const entries = [];
    const metaById = new Map();
    for (const conv of convs || []) {
      const cls = classifyInboxConversation(conv, inboxPrefs, nowMs);
      metaById.set(conv.id, cls);
      const match = tab === 'todo' ? cls.bucket === 'inbox'
        : tab === 'active' ? cls.bucket === 'active'
        : cls.reason === 'settled';
      if (match) entries.push({ conv, cls });
    }
    entries.sort((a, b) => {
      return (b.cls.anchorMs || b.conv.updatedAtMs || 0) - (a.cls.anchorMs || a.conv.updatedAtMs || 0);
    });
    const rows = entries.slice(0, opts.isHistory ? entries.length : 120).map(e => ({
      type: 'row',
      id: e.conv.id,
      cascadeId: e.conv.id,
      isIndented: false,
      groupId: `agy-inbox-${tab}`,
    }));
    return { rows, metaById, counts: {
      todo: 0,
      active: 0,
      done: 0,
    } };
  }

  function buildVirtualItemsForDims(convs, dims, opts = {}) {
    const t = opts.t || {
      statusBlocked: 'Blocked',
      statusInProgress: 'In Progress',
      statusIdle: 'Idle',
      inboxTitle: 'Inbox',
      envLocal: 'This Computer',
      envCloud: 'Remote',
      standalone: 'Standalone',
      showMore: 'Show more',
      expandReadIdle: '▸ 展开其余 {n} 条已读空闲会话',
      collapseReadIdle: '▾ 收起 {n} 条已读空闲会话',
    };
    const scoped = assignRequirements(convs || [], {
      requirementOverrides: opts.requirementOverrides,
      explicitTopicsOnly: opts.explicitTopicsOnly === true,
    });
    if (opts.outScopedById instanceof Map) {
      for (const c of scoped) opts.outScopedById.set(c.id, c);
    }
    const collapsedSet = opts.collapsedSet instanceof Set ? opts.collapsedSet : new Set(opts.collapsedKeys || []);
    const expandedReadIdleGroups = opts.expandedReadIdleGroups instanceof Set ? opts.expandedReadIdleGroups : new Set(opts.expandedReadIdleKeys || []);
    const expandedLimits = opts.expandedLimits || {};
    const activeChatId = opts.activeChatId || null;
    const isHistory = Boolean(opts.isHistory);
    const sortBy = opts.sortBy || 'last_updated';
    const dimList = dims || [];

    const isPureTopicsView = dimList.length === 1 && dimList[0] === 'requirement';
    const inboxPrefs = opts.inbox && opts.inbox.enabled !== false && !isHistory && !isPureTopicsView ? opts.inbox : null;
    const sharedOpts = {
      collapsedSet,
      expandedReadIdleGroups,
      expandedLimits,
      activeChatId,
      isHistory,
      sortBy,
      t,
      _revealMatchFn: opts._revealMatchFn,
      _revealOut: opts._revealOut,
    };
    if (!inboxPrefs) {
      return emitGenericDims(scoped, dimList, '', 0, sharedOpts);
    }

    const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
    const { inboxEntries, remainingConvs, metaById } = partitionInboxBuckets(scoped, inboxPrefs, nowMs);
    if (opts.outMetaById instanceof Map) {
      for (const [k, v] of metaById.entries()) opts.outMetaById.set(k, v);
    }

    const inboxItems = buildInboxSectionItems(inboxEntries, sharedOpts);

    if (dimList[0] === 'status') {
      return emitGenericDims(remainingConvs, dimList, '', 0, {
        ...sharedOpts,
        _inboxItemsBeforeIdle: inboxItems,
      });
    }

    return [
      ...inboxItems,
      ...emitGenericDims(remainingConvs, dimList, '', 0, sharedOpts),
    ];
  }

  function resolveRevealPlan(convs, dims, targetId, opts = {}) {
    if (!targetId) return { found: false, reason: 'no-target' };
    const revealOut = { toggleOps: [], limitPatches: {}, readIdleKeys: [] };
    const items = buildVirtualItemsForDims(convs, dims, {
      ...opts,
      collapsedSet: new Set(opts.collapsedSet instanceof Set ? opts.collapsedSet : (opts.collapsedKeys || [])),
      expandedReadIdleGroups: new Set(opts.expandedReadIdleGroups instanceof Set ? opts.expandedReadIdleGroups : (opts.expandedReadIdleKeys || [])),
      expandedLimits: { ...(opts.expandedLimits || {}) },
      _revealMatchFn: c => c?.id === targetId,
      _revealOut: revealOut,
    });
    const virtualIndex = items.findIndex(it => it?.type === 'row' && (it.cascadeId === targetId || it.id === targetId));
    if (virtualIndex < 0) {
      return { found: false, reason: 'not-in-list', items };
    }
    const trail = [];
    let minDepth = Infinity;
    for (let i = virtualIndex - 1; i >= 0; i -= 1) {
      const it = items[i];
      if (it?.type === 'header') {
        const d = Number.isFinite(it._agyDepth) ? it._agyDepth : 0;
        if (d < minDepth) {
          trail.unshift(it.label);
          minDepth = d;
          if (d === 0) break;
        }
      }
    }
    return {
      found: true,
      virtualIndex,
      trail,
      toggleOps: revealOut.toggleOps,
      limitPatches: revealOut.limitPatches,
      readIdleKeys: revealOut.readIdleKeys,
      items,
    };
  }

  const VALID_DIMS = ['project', 'repo', 'location', 'status'];

  function getEffectiveDimsFromState(prefs, detectedNativeDim) {
    if (Array.isArray(prefs?.groupByDimensions)) {
      return prefs.groupByDimensions.filter(d => VALID_DIMS.includes(d));
    }
    if (detectedNativeDim && detectedNativeDim !== 'none' && VALID_DIMS.includes(detectedNativeDim)) {
      return [detectedNativeDim];
    }
    return [];
  }

  function shouldUseCustomGrouping({ prefs, detectedNativeDim }) {
    if (prefs?.sidebarEnabled === false) return false;
    const dims = getEffectiveDimsFromState(prefs, detectedNativeDim);
    if (dims.length === 0) return false;
    if (dims.length === 1 && dims[0] !== 'requirement') {
      if (dims[0] === 'status' && Array.isArray(prefs?.groupByDimensions) && prefs?.inboxEnabled !== false) {
        return true;
      }
      return Boolean(detectedNativeDim && dims[0] !== detectedNativeDim);
    }
    return true;
  }

  function estimateItemTopPx(items, targetIdx, rawProps = null) {
    const rowHeight = rawProps?.subtitleContext?.setting === 'on' ? 49 : 33;
    let top = 0;
    const end = Math.min(targetIdx, (items || []).length);
    for (let i = 0; i < end; i += 1) {
      const it = items[i];
      const type = it?.type;
      if (type === 'section-header') top += 24;
      else if (type === 'header') top += 37;
      else if (type === 'show-more' || type === 'empty-placeholder') top += 32;
      else if (type === 'sidebar-agent') top += 33;
      else if (type === 'spacer') top += Number(it?.height) || 16;
      else top += rowHeight;
    }
    return top;
  }

  function isPrefixSectionItem(it) {
    if (!it || typeof it !== 'object') return false;
    if (it.type === 'sidebar-agent' || it.type === 'empty-placeholder' || it.type === 'spacer') return true;
    const cid = String(it.collapseId || '');
    const id = String(it.id || '');
    const gid = String(it.groupId || '');
    if (it.type === 'section-header') {
      return cid === 'section-coordinator' || cid === 'pinned' || cid === 'section-pinned'
        || cid.startsWith('convgroup:') || id.startsWith('header-convgroup:');
    }
    if (it.type === 'header') {
      return Boolean(it.folderId) || gid === 'pinned' || gid.startsWith('convgroup:');
    }
    if (it.type === 'row') {
      return gid === 'section-coordinator' || gid === 'pinned' || gid.startsWith('convgroup:');
    }
    return false;
  }

  function splitPrefixAndMainItems(items, isHistory = false) {
    const list = Array.isArray(items) ? items : [];
    if (isHistory) {
      return { prefixItems: [], mainHdr: null, postMainItems: list };
    }
    const mainIdx = list.findIndex(
      it => it?.type === 'section-header' && (it.id === 'main-section-header' || it.collapseId === 'main-section-header'),
    );
    if (mainIdx >= 0) {
      return {
        prefixItems: list.slice(0, mainIdx + 1),
        mainHdr: list[mainIdx],
        postMainItems: list.slice(mainIdx + 1),
      };
    }
    let prefixEnd = 0;
    while (prefixEnd < list.length && isPrefixSectionItem(list[prefixEnd])) {
      prefixEnd += 1;
    }
    return {
      prefixItems: list.slice(0, prefixEnd),
      mainHdr: null,
      postMainItems: list.slice(prefixEnd),
    };
  }

  function normalizeActiveFilters(filterBy, customFilters) {
    const out = new Set();
    const pushVal = val => {
      if (typeof val !== 'string') return;
      const trimmed = val.trim();
      if (!trimmed || trimmed === 'all' || trimmed === 'none') return;
      out.add(trimmed);
    };
    if (typeof filterBy === 'string') {
      pushVal(filterBy);
    } else if (filterBy instanceof Set || Array.isArray(filterBy)) {
      for (const item of filterBy) pushVal(item);
    } else if (filterBy && typeof filterBy === 'object') {
      for (const [k, v] of Object.entries(filterBy)) {
        if (v === true) pushVal(k);
        else if (typeof v === 'string') pushVal(v);
        else if (Array.isArray(v) || v instanceof Set) {
          for (const item of v) pushVal(item);
        }
      }
    }
    if (Array.isArray(customFilters)) {
      for (const cf of customFilters) {
        if (cf && typeof cf === 'object' && (cf.enabled === true || cf.active === true || cf.checked === true) && cf.id) {
          pushVal(cf.id);
        }
      }
    }
    return [...out];
  }

  function findPropsWithSettings(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 4) return null;
    if (Array.isArray(node)) {
      for (const child of node) {
        const found = findPropsWithSettings(child, depth + 1);
        if (found) return found;
      }
      return null;
    }
    const props = node.props;
    if (props && typeof props === 'object') {
      if (
        typeof props.sortBy === 'string'
        || typeof props.groupBy === 'string'
        || props.filterBy !== undefined
      ) {
        return props;
      }
      if (props.children !== undefined) {
        const found = findPropsWithSettings(props.children, depth + 1);
        if (found) return found;
      }
    }
    return null;
  }

  function extractNativeSidebarSettings(rawProps, mainHdr) {
    const hdrProps = findPropsWithSettings(mainHdr?.headerActions);
    const groupBy = rawProps?.subtitleContext?.groupBy || hdrProps?.groupBy || null;
    const sortBy = typeof hdrProps?.sortBy === 'string' ? hdrProps.sortBy : 'last_updated';
    const activeFilters = normalizeActiveFilters(hdrProps?.filterBy, hdrProps?.customFilters);
    return {
      groupBy,
      sortBy,
      activeFilters,
      archivedOnly: Boolean(hdrProps?.archivedOnly),
    };
  }

  function matchesNativeFilter(conv, rawEntry, activeFilters, visibleRowIds, nowMs = Date.now()) {
    if (!Array.isArray(activeFilters) || activeFilters.length === 0) return true;
    if (visibleRowIds && visibleRowIds.has(conv.id)) return true;

    const envFilters = activeFilters.filter(f => f === 'env:local' || f === 'env:cloud');
    if (envFilters.length > 0) {
      const targetEnv = conv.envKind === 'cloud' ? 'env:cloud' : 'env:local';
      if (!envFilters.includes(targetEnv)) return false;
    }

    const meta = rawEntry?.summary?.trajectoryMetadata || {};
    const srcMeta = meta.sourceMetadata || {};
    const ann = rawEntry?.summary?.annotations || {};

    for (const f of activeFilters) {
      if (f === 'env:local' || f === 'env:cloud') continue;
      if (f === 'last_7_days') {
        const latestTs = Math.max(Number(conv.updatedAtMs || 0), Number(conv.userInputAtMs || 0));
        if (!(latestTs >= nowMs - 7 * 86400_000)) return false;
        continue;
      }
      if (f === 'scheduled') {
        const isSched = Boolean(meta.scheduled || meta.isScheduled || meta.automationId || ann.scheduled || conv.isScheduled);
        if (!isSched) return false;
        continue;
      }
      if (f === 'plugins') {
        const isPlug = Boolean(meta.pluginId || srcMeta.pluginId || ann.pluginId || conv.isPlugin);
        if (!isPlug) return false;
        continue;
      }
      return false;
    }
    return true;
  }

  function findAnnotationsContext(startFiber) {
    let f = startFiber;
    let hops = 0;
    while (f && hops < 45) {
      let dep = f.dependencies?.firstContext;
      while (dep) {
        if (typeof dep.memoizedValue?.updateConversationAnnotations === 'function') {
          return dep.memoizedValue;
        }
        dep = dep.next;
      }
      if (typeof f.memoizedProps?.value?.updateConversationAnnotations === 'function') {
        return f.memoizedProps.value;
      }
      if (typeof f.memoizedProps?.updateConversationAnnotations === 'function') {
        return f.memoizedProps;
      }
      f = f.return;
      hops += 1;
    }
    return null;
  }

  function markGroupConversationsAsRead(cascadeIds, { updateConversationAnnotations, localViewedMs, nowMs = Date.now() } = {}) {
    const uniqueIds = [...new Set((cascadeIds || []).filter(id => typeof id === 'string' && id))];
    if (!uniqueIds.length || typeof updateConversationAnnotations !== 'function') {
      return { ok: false, count: 0, undo: null };
    }
    const prevLocal = new Map();
    if (localViewedMs instanceof Map) {
      for (const id of uniqueIds) {
        prevLocal.set(id, localViewedMs.has(id) ? localViewedMs.get(id) : null);
        localViewedMs.set(id, nowMs);
      }
    }
    const ts = { seconds: Math.floor(nowMs / 1000), nanos: (nowMs % 1000) * 1e6 };
    updateConversationAnnotations(uniqueIds, { markedAsUnread: false, lastUserViewTime: ts }, true);
    const undo = () => {
      if (localViewedMs instanceof Map) {
        for (const [id, oldVal] of prevLocal.entries()) {
          if (oldVal === null) localViewedMs.delete(id);
          else localViewedMs.set(id, oldVal);
        }
      }
      updateConversationAnnotations(uniqueIds, { markedAsUnread: true }, true);
    };
    return { ok: true, count: uniqueIds.length, undo };
  }

  if (testEnv && testEnv.__unitTestOnly) {
    return {
      parseSessionTitle,
      extractRequirementDescriptor,
      resolveRequirementOverrideDescriptor,
      resolveGroupIdDescriptor,
      assignRequirements,
      partitionByDimension,
      buildNestedTree,
      classifyInboxConversation,
      partitionInboxBuckets,
      buildVirtualItemsForDims,
      resolveRevealPlan,
      getEffectiveDimsFromState,
      shouldUseCustomGrouping,
      estimateItemTopPx,
      splitPrefixAndMainItems,
      extractNativeSidebarSettings,
      matchesNativeFilter,
      findAnnotationsContext,
      markGroupConversationsAsRead,
    };
  }

  if (typeof window === 'undefined' || window !== window.top) return;
  if (window.__agyProjectSidebarInstalled) return;
  window.__agyProjectSidebarInstalled = true;

  const STYLE_ID = 'agy-project-sidebar-style';
  const MENU_OPT_ID = 'agy-group-by-option-requirement';
  const MANAGED_GROUP_CLASS = 'agy-req-submenu-managed';

  const CHECK_MASK_URI = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 -960 960 960'%3E%3Cpath fill='black' d='M382-339.38L727.54-684.92q8.92-8.92 20.88-9.12t21.27 9.12T779-663.54t-9.31 21.38l-362.38 363Q396.46-268.31 382-268.31t-25.31-10.85l-167-167q-8.92-8.92-8.81-21.19t9.42-21.58t21.38-9.31t21.38 9.31L382-339.38Z'/%3E%3C/svg%3E")`;

  const ICON_PATHS = {
    chevron: 'M517.85-480l-184-184L376-706.15L602.15-480L376-253.85L333.85-296l184-184Z',
    folder: 'M172.31-180Q142-180 121-201t-21-51.31V-707.69Q100-738 121-759t51.31-21H391.92l80,80H787.69Q818-700 839-679t21,51.31v375.38Q860-222 839-201t-51.31,21H172.31Zm0-60H787.69q5.39,0 8.85-3.46t3.46-8.85V-627.69q0-5.39-3.46-8.85T787.69-640H447.38l-80-80H172.31q-5.39,0-8.85,3.46T160-707.69v455.38q0,5.39 3.46,8.85t8.85,3.46Z',
    sell: 'M856-390 570-104q-12 12-27 18t-30 6q-15 0-30-6t-27-18L103-457q-11-11-17-25.5T80-513v-287q0-33 23.5-56.5T160-880h287q16 0 31 6.5t26 17.5l352 353q12 12 17.5 27t5.5 30q0 15-5.5 29.5T856-390ZM513-160l286-286-353-354H160v286l353 354ZM260-640q25 0 42.5-17.5T320-700q0-25-17.5-42.5T260-760q-25 0-42.5 17.5T200-700q0 25 17.5 42.5T260-640Z',
    error: 'M480-280q17 0 28.5-11.5T520-320q0-17-11.5-28.5T480-360q-17 0-28.5 11.5T440-320q0 17 11.5 28.5T480-280Zm-40-160h80v-240h-80v240Zm40 360q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Z',
    schedule: 'M480-80q-82 0-155-31.5t-127.5-86Q143-252 111.5-325T80-480q0-83 31.5-155.5t86-127Q252-817 325-848.5T480-880q83 0 155.5 31.5t127 86q54.5 54.5 86 127T880-480q0 82-31.5 155t-86 127.5q-54.5 54.5-127 86T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm88-152 56-56-104-104v-168h-80v200l128 128Z',
    check_circle: 'M424-296 706-578l-56-56-226 226-114-114-56 56 170 170Zm56 216q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Z',
    account_tree: 'M280-120q-33 0-56.5-23.5T200-200q0-23 12-41.5t32-28.5v-420q-20-10-32-28.5T200-760q0-33 23.5-56.5T280-840q33 0 56.5 23.5T360-760q0 23-12 41.5T316-690v210h244q17 0 28.5-11.5T600-520v-170q-20-10-32-28.5T556-760q0-33 23.5-56.5T636-840q33 0 56.5 23.5T716-760q0 23-12 41.5T672-690v170q0 50-35 85t-85 35H316v130q20 10 32 28.5T360-200q0 33-23.5 56.5T280-120Z',
    computer: 'M160-160q-33 0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h640q33 0 56.5 23.5T880-720v480q0 33-23.5 56.5T800-160H160Zm0-80h640v-480H160v480Z',
    cloud: 'M260-160q-91 0-155.5-63T40-377q0-78 47-139t123-78q25-92 100-149t170-57q117 0 198.5 81.5T760-520q69 8 114.5 59.5T920-340q0 75-52.5 127.5T740-160H260Zm0-80h480q42 0 71-29t29-71q0-42-29-71t-71-29h-60v-80q0-83-58.5-141.5T480-720q-83 0-141.5 58.5T280-520h-20q-58 0-99 41t-41 99q0 58 41 99t99 41Z',
    inbox: 'M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm0-80h560v-120H640q-30 38-71.5 59T480-240q-47 0-88.5-21T320-320H200v120Zm280-120q38 0 69-22t43-58h168v-360H200v360h168q12 36 43 58t69 22ZM200-200h560-560Z',
    check: 'M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z',
    done_all: 'M268-240 42-466l57-56 170 170 56 56-57 56Zm226 0L268-466l56-57 170 170 368-368 56 57-424 424Zm0-226-57-56 198-198 57 56-198 198Z',
    push_pin: 'm640-480 80 80v80H520v240l-40 40-40-40v-240H240v-80l80-80v-280h-40v-80h400v80h-40v280Zm-286 0h252l-46-46v-314H400v314l-46 46Zm126 0Z',
  };

  const MENU_INBOX_TOGGLE_ID = 'agy-menu-inbox-toggle';
  const MENU_INBOX_RETIRE_ID = 'agy-menu-inbox-retire';
  const INBOX_TOAST_ID = 'agy-inbox-toast';
  const REVEAL_BTN_ID = 'agy-reveal-sidebar-btn';
  const ENHANCEMENT_TOGGLE_BTN_ID = 'agy-enhancement-toggle-btn';
  const ENHANCEMENT_TOOLBAR_ID = 'agy-enhancement-toolbar';
  const FILTER_POPOVER_ID = 'agy-sidebar-filter-popover';
  const REVEAL_FLASH_CLASS = 'agy-reveal-flash';

  const getI18n = lang => {
    const raw = typeof window.__agyProjectSidebarI18nFactory === 'function'
      ? window.__agyProjectSidebarI18nFactory(lang)
      : {};
    return {
      labels: {
        project: 'Project',
        requirement: 'Requirement',
        repo: 'Repo',
        location: 'Environment',
        status: 'Status',
        none: 'None',
        ...(raw.labels || {}),
      },
      standalone: raw.standalone || 'Standalone',
      statusBlocked: raw.statusBlocked || 'Blocked',
      statusInProgress: raw.statusInProgress || 'In Progress',
      statusIdle: raw.statusIdle || 'Idle',
      inboxTitle: raw.inboxTitle || '收件箱',
      actionSettle: raw.actionSettle || '已完成',
      actionFollowUp: raw.actionFollowUp || '待续保留',
      actionUnfollowUp: raw.actionUnfollowUp || '取消待续',
      actionKeepInbox: raw.actionKeepInbox || '加入收件箱',
      undo: raw.undo || '撤销',
      toastSettled: raw.toastSettled || '已移至 Idle',
      toastFollowUp: raw.toastFollowUp || '已锁定在收件箱',
      menuInboxTriage: raw.menuInboxTriage || '收件箱工作流',
      menuAutoRetire: raw.menuAutoRetire || '自动退场时限',
      retire168h: raw.retire168h || '7 天',
      envLocal: raw.envLocal || 'This Computer',
      envCloud: raw.envCloud || 'Remote',
      showMore: raw.showMore || 'Show more',
      expandReadIdle: raw.expandReadIdle || '▸ 展开其余 {n} 条已读空闲会话',
      collapseReadIdle: raw.collapseReadIdle || '▾ 收起 {n} 条已读空闲会话',
      revealLabel: raw.revealLabel || '定位',
      enhancementEnabled: raw.enhancementEnabled || '增强',
      enhancementNative: raw.enhancementNative || '原生',
      switchToNative: raw.switchToNative || '关闭侧边栏增强，切换为原生视图',
      switchToEnhanced: raw.switchToEnhanced || '开启侧边栏增强分组与收件箱',
      revealTooltip: raw.revealTooltip || '在左侧边栏定位当前会话',
      revealLocated: raw.revealLocated || '已定位：',
      revealPinned: raw.revealPinned || '当前会话位于顶部 Pinned 置顶区',
      revealNotFound: raw.revealNotFound || '当前列表未找到该会话（可能已归档）',
      revealNoChat: raw.revealNoChat || '请先打开一个会话',
      markGroupRead: raw.markGroupRead || '本组全部标为已读',
      toastMarkedGroupRead: raw.toastMarkedGroupRead || '已将「{group}」{n} 条会话标为已读',
      markReadUnavailable: raw.markReadUnavailable || '原生已读接口暂不可用',
      settleAllInbox: raw.settleAllInbox || '一键全部完成（清空收件箱，保留📌待续）',
      toastSettledAll: raw.toastSettledAll || '已清空收件箱 {n} 条会话至 Idle',
    };
  };

  const CSS = `
[data-agy-req-groupby="true"] > span.ml-auto {
  font-size: 0 !important;
  max-width: 155px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
[data-agy-req-groupby="true"] > span.ml-auto::after {
  content: attr(data-agy-req-label);
  font-size: 13px;
}
[role="group"].${MANAGED_GROUP_CLASS} [role="menuitemradio"] > span[data-checked] {
  display: none !important;
}
[role="group"].${MANAGED_GROUP_CLASS} [role="menuitemradio"] {
  color: var(--secondary-foreground, inherit) !important;
}
[role="group"].${MANAGED_GROUP_CLASS} [role="menuitemradio"][data-agy-checked="true"] {
  color: var(--foreground, #000000) !important;
}
[role="group"].${MANAGED_GROUP_CLASS} [role="menuitemradio"][data-agy-order]::before {
  content: attr(data-agy-order);
  order: 2;
  margin-left: auto;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--secondary, rgba(10,10,12,0.08));
  color: var(--muted-foreground, #52525b);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
[role="group"].${MANAGED_GROUP_CLASS} [role="menuitemradio"][data-agy-checked="true"]::after {
  content: "";
  order: 3;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  background-color: currentColor;
  -webkit-mask: ${CHECK_MASK_URI} center / contain no-repeat;
  mask: ${CHECK_MASK_URI} center / contain no-repeat;
}
[role="group"].${MANAGED_GROUP_CLASS} [role="menuitemradio"][data-agy-checked="true"]:not([data-agy-order])::after {
  margin-left: auto;
}
#${MENU_OPT_ID}:hover,
#${MENU_OPT_ID}[data-highlighted] {
  background: var(--secondary, rgba(10,10,12,0.07));
  color: var(--foreground, #000000) !important;
}
[data-testid="conversation-list-sidebar"] [data-sidebar-section-id^="agy-nested-d1:"],
[data-testid="conversation-list-history"] [data-sidebar-section-id^="agy-nested-d1:"] {
  padding-left: 14px;
  box-sizing: border-box;
}
[data-testid="conversation-list-sidebar"] [data-sidebar-section-id^="agy-nested-d2:"],
[data-testid="conversation-list-history"] [data-sidebar-section-id^="agy-nested-d2:"] {
  padding-left: 28px;
  box-sizing: border-box;
}
[data-testid="conversation-list-sidebar"] [data-sidebar-section-id^="agy-nested-d3:"],
[data-testid="conversation-list-history"] [data-sidebar-section-id^="agy-nested-d3:"] {
  padding-left: 42px;
  box-sizing: border-box;
}
.agy-native-hdr-btn .agy-native-chev {
  display: none;
  transition: transform 120ms ease;
}
.agy-native-hdr-btn:hover .agy-native-glyph,
.agy-native-hdr-btn.is-collapsed .agy-native-glyph {
  display: none;
}
.agy-native-hdr-btn:hover .agy-native-chev,
.agy-native-hdr-btn.is-collapsed .agy-native-chev {
  display: inline-flex;
}
.agy-native-hdr-btn:not(.is-collapsed) .agy-native-chev {
  transform: rotate(90deg);
}
.agy-native-req-btn .agy-req-chev {
  display: inline-flex;
  transition: transform 120ms ease;
  opacity: 0.72;
}
.agy-native-req-btn:not(.is-collapsed) .agy-req-chev {
  transform: rotate(90deg);
}
@keyframes agyStateDotPulse {
  0%, 100% { opacity: 0.28; transform: scale(0.84); }
  50% { opacity: 1; transform: scale(1); }
}
.agy-native-spinner {
  display: grid;
  grid-template-columns: repeat(2, 3.5px);
  gap: 2px;
  width: 11px;
  height: 11px;
  place-content: center;
  flex-shrink: 0;
}
.agy-native-spinner > span {
  width: 3.5px;
  height: 3.5px;
  border-radius: 9999px;
  background: currentColor;
  animation: agyStateDotPulse 1.4s ease-in-out infinite;
}
.agy-native-spinner > span:nth-child(2) { animation-delay: 0.2s; }
.agy-native-spinner > span:nth-child(3) { animation-delay: 0.4s; }
.agy-native-spinner > span:nth-child(4) { animation-delay: 0.6s; }
.agy-native-unread {
  width: 8px;
  height: 8px;
  border-radius: 9999px;
  background: #3b82f6;
  flex-shrink: 0;
}
.agy-group-header-actions {
  position: absolute;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  gap: 2px;
  opacity: 0;
  pointer-events: none;
  z-index: 3;
  transition: opacity 120ms ease;
}
.agy-group-header:hover .agy-group-header-actions,
.agy-group-header:focus-within .agy-group-header-actions {
  opacity: 1;
  pointer-events: auto;
}
.agy-group-header:has(.agy-group-header-actions):hover .agy-header-right-meta,
.agy-group-header:has(.agy-group-header-actions):focus-within .agy-header-right-meta {
  opacity: 0;
  pointer-events: none;
}
.agy-group-mark-read-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--muted-foreground, #71717a);
  cursor: pointer;
  padding: 0;
  transition: background-color 120ms ease, color 120ms ease;
}
.agy-group-mark-read-btn:hover {
  background: var(--secondary, rgba(10,10,12,0.08));
  color: #2563eb;
}
.agy-group-settle-all-btn:hover {
  color: #16a34a;
}
.agy-inbox-controls {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.agy-inbox-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--muted-foreground, #71717a);
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition: background-color 120ms ease, color 120ms ease;
}
.agy-inbox-btn:hover {
  background: var(--secondary, rgba(10,10,12,0.08));
  color: var(--foreground, #18181b);
}
.agy-inbox-btn[data-agy-active="true"] {
  color: #2563eb;
}
.agy-inbox-btn[data-agy-action="settle"]:hover {
  color: #16a34a;
}
.agy-inbox-badge {
  position: absolute;
  right: 8px;
  bottom: 5px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10.5px;
  line-height: 1.1;
  color: var(--muted-foreground, #71717a);
  background: var(--row-bg, var(--sidebar, #ffffff));
  padding: 1px 5px;
  border-radius: 5px;
  pointer-events: none;
  font-variant-numeric: tabular-nums;
  z-index: 2;
}
.agy-inbox-badge[data-agy-kind="followup"] {
  color: #2563eb;
}
[data-testid="conversation-row-sidebar"]:hover .agy-inbox-badge,
[data-testid="conversation-row-sidebar"]:has(:focus-visible) .agy-inbox-badge {
  opacity: 0;
}
#${FILTER_POPOVER_ID} {
  z-index: 120000;
  width: 256px;
  border-radius: 12px;
  border: 1px solid var(--border, rgba(255,255,255,0.12));
  background: var(--popover, var(--sidebar, #18181b));
  color: var(--popover-foreground, var(--foreground, #fafafa));
  box-shadow: 0 18px 48px rgba(0,0,0,0.42), 0 4px 14px rgba(0,0,0,0.28);
  padding: 12px;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-app-region: no-drag;
}
#${FILTER_POPOVER_ID} button {
  color: inherit;
  -webkit-app-region: no-drag;
}
#${INBOX_TOAST_ID} {
  position: fixed;
  z-index: 99998;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 10px;
  border-radius: 10px;
  border: 1px solid var(--border, rgba(0,0,0,0.12));
  background: var(--card, #ffffff);
  color: var(--foreground, #18181b);
  box-shadow: 0 6px 20px rgba(0,0,0,0.16);
  font-size: 12px;
  pointer-events: auto;
}
.agy-inbox-undo-btn {
  border: none;
  border-radius: 6px;
  padding: 3px 8px;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  background: var(--secondary, rgba(10,10,12,0.08));
  color: #2563eb;
  flex-shrink: 0;
}
.agy-inbox-undo-btn:hover {
  filter: brightness(0.95);
}
#${MENU_INBOX_TOGGLE_ID}[data-checked="true"]::after {
  content: "";
  margin-left: auto;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  background-color: currentColor;
  -webkit-mask: ${CHECK_MASK_URI} center / contain no-repeat;
  mask: ${CHECK_MASK_URI} center / contain no-repeat;
}
#${MENU_INBOX_TOGGLE_ID}:hover,
#${MENU_INBOX_RETIRE_ID}:hover {
  background: var(--secondary, rgba(10,10,12,0.07));
  color: var(--foreground, #000000);
}
#${REVEAL_BTN_ID} {
  -webkit-app-region: no-drag !important;
  app-region: no-drag !important;
  position: relative;
  z-index: 20;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0 8px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--muted-foreground, #71717a);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 120ms ease, color 120ms ease;
}
#${REVEAL_BTN_ID}:hover,
#${REVEAL_BTN_ID}:focus-visible {
  background: var(--secondary, rgba(10,10,12,0.06));
  color: var(--foreground, #18181b);
}
@keyframes agyRevealPulse {
  0% {
    box-shadow: inset 0 0 0 2px rgba(59, 130, 246, 0.95);
    background-color: rgba(59, 130, 246, 0.20);
  }
  70% {
    box-shadow: inset 0 0 0 1.5px rgba(59, 130, 246, 0.55);
    background-color: rgba(59, 130, 246, 0.10);
  }
  100% {
    box-shadow: inset 0 0 0 1px rgba(59, 130, 246, 0);
    background-color: transparent;
  }
}
.${REVEAL_FLASH_CLASS} {
  border-radius: 8px;
  animation: agyRevealPulse 1.8s ease-out forwards;
}
`;

  function ensureStyle() {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      document.head.appendChild(style);
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function closeOpenOverlayMenus() {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    setTimeout(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }, 30);
  }

  function currentChatId() {
    const m = window.location.pathname.match(/^\/c\/([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  const NATIVE_TEXT_TO_DIM = {
    project: 'project',
    repo: 'repo',
    environment: 'location',
    location: 'location',
    status: 'status',
    none: 'none',
  };

  const state = {
    prefs: {
      language: 'zh-CN',
      groupByDimensions: null,
      collapsedGroupKeys: [],
      showArchived: false,
      sidebarEnabled: true,
      sidebarMode: 'list',
      inboxTab: 'todo',
      sidebarFilters: {},
      inboxEnabled: true,
      inboxEnabledAtMs: 0,
      inboxAutoRetireHours: 24,
      inboxSettled: {},
      inboxFollowUp: {},
    },
    detectedNativeDim: 'status',
    tree: { projects: [], conversations: [], stats: { totalProjects: 0, totalConversations: 0, runningCount: 0 } },
    expandedLimits: {},
    expandedReadIdleGroups: new Set(),
    localViewedMs: new Map(),
    inboxMetaById: new Map(),
    scopedById: new Map(),
    convById: new Map(),
    nativeAnnotationsCtx: null,
    toastTimer: null,
    flashTimer: null,
    revealSeq: 0,
    refreshTick: 0,
    prefsSeq: 0,
    triggerRefresh: null,
    lastRawProps: null,
    lastMainHdr: null,
    lastPrefixItems: [],
    lastLiveConvs: [],
    lastRenderedItems: [],
    lastNativeItems: [],
  };

  const RETIRE_CYCLE = [12, 24, 48, 168];

  function getInboxPrefsFromState(prefs = state.prefs) {
    return {
      enabled: prefs.inboxEnabled !== false,
      enabledAtMs: Number(prefs.inboxEnabledAtMs || 0),
      autoRetireHours: Number(prefs.inboxAutoRetireHours || 24),
      settled: prefs.inboxSettled || {},
      followUp: prefs.inboxFollowUp || {},
    };
  }

  function svgDomIcon(pathD, size = 14) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 -960 960 960');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', pathD);
    svg.appendChild(path);
    return svg;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatTimeHHMM(ms) {
    const d = new Date(ms);
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function clearUndoToast() {
    if (state.toastTimer) {
      clearTimeout(state.toastTimer);
      state.toastTimer = null;
    }
    document.getElementById(INBOX_TOAST_ID)?.remove();
  }

  function showSidebarToast(message, undoAction = null, durationMs = undoAction ? 5000 : 2800) {
    clearUndoToast();
    const listEl = document.querySelector('[data-testid="conversation-list-sidebar"]');
    const rect = listEl?.getBoundingClientRect?.();
    const t = getI18n(state.prefs.language);

    const toast = el('div', '');
    toast.id = INBOX_TOAST_ID;
    if (rect && rect.width > 120) {
      toast.style.left = `${Math.max(8, Math.round(rect.left + 8))}px`;
      toast.style.width = `${Math.max(180, Math.round(rect.width - 16))}px`;
      toast.style.bottom = `${Math.max(12, Math.round(window.innerHeight - rect.bottom + 10))}px`;
    } else {
      toast.style.left = '12px';
      toast.style.bottom = '14px';
      toast.style.minWidth = '220px';
    }

    toast.appendChild(el('span', 'truncate', message));
    if (undoAction) {
      const undoBtn = el('button', 'agy-inbox-undo-btn', t.undo);
      undoBtn.type = 'button';
      undoBtn.setAttribute('data-testid', 'agy-inbox-undo-button');
      undoBtn.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        clearUndoToast();
        if (typeof undoAction === 'function') {
          undoAction();
        } else {
          void updatePrefs(undoAction);
        }
      });
      toast.appendChild(undoBtn);
    }
    document.body.appendChild(toast);

    state.toastTimer = setTimeout(() => {
      clearUndoToast();
    }, durationMs);
  }

  function showUndoToast(message, undoAction) {
    showSidebarToast(message, undoAction, 5000);
  }

  function handleMarkGroupAsRead(unreadIds, groupLabel) {
    const t = getI18n(state.prefs.language);
    const ctx = state.nativeAnnotationsCtx || findAnnotationsContext(patchedFiber);
    if (ctx) state.nativeAnnotationsCtx = ctx;
    const updateFn = typeof testEnv?.updateConversationAnnotations === 'function'
      ? testEnv.updateConversationAnnotations
      : ctx?.updateConversationAnnotations?.bind(ctx);
    if (typeof updateFn !== 'function') {
      showSidebarToast(t.markReadUnavailable);
      return;
    }
    const res = markGroupConversationsAsRead(unreadIds, {
      updateConversationAnnotations: updateFn,
      localViewedMs: state.localViewedMs,
      nowMs: Date.now(),
    });
    if (!res.ok) return;
    requestReactRefresh();
    const msg = t.toastMarkedGroupRead
      .replace('{group}', String(groupLabel || ''))
      .replace('{n}', String(res.count));
    showUndoToast(msg, () => {
      res.undo?.();
      requestReactRefresh();
    });
  }

  async function applyInboxDelta(delta = {}) {
    state.prefsSeq += 1;
    const seq = state.prefsSeq;
    const nextSettled = { ...(state.prefs.inboxSettled || {}) };
    const nextFollow = { ...(state.prefs.inboxFollowUp || {}) };

    for (const id of delta.unsettle || []) delete nextSettled[id];
    for (const [id, entry] of Object.entries(delta.settle || {})) nextSettled[id] = entry;
    for (const id of delta.unfollowUp || []) delete nextFollow[id];
    for (const [id, ts] of Object.entries(delta.followUp || {})) nextFollow[id] = ts;

    state.prefs = {
      ...state.prefs,
      inboxSettled: nextSettled,
      inboxFollowUp: nextFollow,
    };
    syncOfficialMenus();
    requestReactRefresh();
    requestAnimationFrame(() => syncRowInboxControls());

    const host = window.__agyProjectSidebarHost;
    if (typeof host?.patchInbox !== 'function') {
      void updatePrefs({ inboxSettled: nextSettled, inboxFollowUp: nextFollow });
      return;
    }

    // Chunk deltas to stay well under Electron/Chromium's 8192-byte Runtime.addBinding payload cap
    const CHUNK = 25;
    const chunks = [];
    const pushObjChunks = (field, obj) => {
      const entries = Object.entries(obj || {});
      for (let i = 0; i < entries.length; i += CHUNK) {
        chunks.push({ [field]: Object.fromEntries(entries.slice(i, i + CHUNK)) });
      }
    };
    const pushArrChunks = (field, arr) => {
      const list = Array.isArray(arr) ? arr : [];
      for (let i = 0; i < list.length; i += CHUNK) {
        chunks.push({ [field]: list.slice(i, i + CHUNK) });
      }
    };
    pushArrChunks('unsettle', delta.unsettle);
    pushArrChunks('unfollowUp', delta.unfollowUp);
    pushObjChunks('settle', delta.settle);
    pushObjChunks('followUp', delta.followUp);

    try {
      let lastSaved = null;
      for (const ch of chunks) {
        const saved = await host.patchInbox(ch);
        if (saved && typeof saved === 'object' && !saved.offline) lastSaved = saved;
      }
      if (state.prefsSeq === seq && lastSaved) {
        state.prefs = { ...state.prefs, ...lastSaved };
        syncOfficialMenus();
        requestReactRefresh();
        requestAnimationFrame(() => syncRowInboxControls());
      }
    } catch { /* ignore optimistic fallback */ }
  }

  function settleConversation(id) {
    if (!id) return;
    const prevSettled = state.prefs.inboxSettled?.[id];
    const prevFollow = state.prefs.inboxFollowUp?.[id];
    const conv = state.convById.get(id);
    const nowMs = Date.now();
    const entry = {
      atMs: nowMs,
      updatedMs: Number(conv?.updatedAtMs || 0),
      ...(conv?.markedAsUnread ? { settledMarkedUnread: true } : {}),
    };
    const t = getI18n(state.prefs.language);
    showUndoToast(t.toastSettled, () => {
      void applyInboxDelta({
        ...(prevSettled ? { settle: { [id]: prevSettled } } : { unsettle: [id] }),
        ...(prevFollow ? { followUp: { [id]: prevFollow } } : {}),
      });
    });
    void applyInboxDelta({
      settle: { [id]: entry },
      unfollowUp: [id],
    });
  }

  function settleAllInboxConversations(ids = []) {
    const cleanIds = [...new Set((ids || []).filter(Boolean))];
    if (!cleanIds.length) return;
    const nowMs = Date.now();
    const settleMap = {};
    const restoreSettled = {};
    const unsettleOnUndo = [];
    for (const id of cleanIds) {
      const conv = state.convById.get(id);
      settleMap[id] = {
        atMs: nowMs,
        updatedMs: Number(conv?.updatedAtMs || 0),
        ...(conv?.markedAsUnread ? { settledMarkedUnread: true } : {}),
      };
      if (state.prefs.inboxSettled?.[id]) restoreSettled[id] = state.prefs.inboxSettled[id];
      else unsettleOnUndo.push(id);
    }
    const t = getI18n(state.prefs.language);
    showUndoToast(t.toastSettledAll.replace('{n}', String(cleanIds.length)), () => {
      void applyInboxDelta({
        settle: restoreSettled,
        unsettle: unsettleOnUndo,
      });
    });
    void applyInboxDelta({
      settle: settleMap,
    });
  }

  function toggleFollowUpConversation(id, forceValue = null) {
    if (!id) return;
    const meta = state.inboxMetaById.get(id);
    const nextEnable = typeof forceValue === 'boolean' ? forceValue : !Boolean(meta?.isFollowUp);
    const nowMs = Date.now();
    if (nextEnable) {
      const t = getI18n(state.prefs.language);
      showSidebarToast(t.toastFollowUp, null, 2400);
      void applyInboxDelta({
        followUp: { [id]: nowMs },
        unsettle: [id],
      });
    } else {
      void applyInboxDelta({ unfollowUp: [id] });
    }
  }

  function makeHoverBtn({ iconPath, title, action, active = false, onClick }) {
    const btn = el('button', 'agy-inbox-btn');
    btn.type = 'button';
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.setAttribute('data-agy-action', action);
    if (active) btn.setAttribute('data-agy-active', 'true');
    btn.appendChild(svgDomIcon(iconPath, 15));
    const stopOnly = ev => {
      ev.stopPropagation();
    };
    btn.addEventListener('pointerdown', stopOnly);
    btn.addEventListener('mousedown', stopOnly);
    btn.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      onClick(btn, ev);
    });
    return btn;
  }

  function syncRowInboxControls() {
    const enabled = shouldRenderCustomGrouping() && state.prefs.inboxEnabled !== false && !state.prefs.showArchived;
    if (!enabled) {
      for (const n of document.querySelectorAll('.agy-inbox-controls, .agy-inbox-badge')) n.remove();
      return;
    }
    const listEl = document.querySelector('[data-testid="conversation-list-sidebar"]');
    if (!listEl) return;
    const t = getI18n(state.prefs.language);
    const rows = listEl.querySelectorAll('[data-testid="conversation-row-sidebar"][data-cascade-id]');

    for (const row of rows) {
      const id = row.getAttribute('data-cascade-id');
      if (!id) continue;
      const meta = state.inboxMetaById.get(id);
      const actions = row.querySelector('.agy-row-actions');
      const existingCtrl = row.querySelector('.agy-inbox-controls');
      const existingBadge = row.querySelector('.agy-inbox-badge');

      if (!meta || meta.bucket === 'active') {
        existingCtrl?.remove();
        existingBadge?.remove();
        continue;
      }

      const desiredSig = `${meta.bucket}|${meta.isFollowUp ? 1 : 0}|${state.prefs.language}`;
      if (actions && (!existingCtrl || existingCtrl.getAttribute('data-agy-sig') !== desiredSig)) {
        existingCtrl?.remove();
        const wrap = el('span', 'agy-inbox-controls');
        wrap.setAttribute('data-agy-sig', desiredSig);
        if (meta.bucket === 'inbox') {
          wrap.appendChild(makeHoverBtn({
            iconPath: ICON_PATHS.push_pin,
            title: meta.isFollowUp ? t.actionUnfollowUp : t.actionFollowUp,
            action: 'followup',
            active: Boolean(meta.isFollowUp),
            onClick: () => toggleFollowUpConversation(id),
          }));
          wrap.appendChild(makeHoverBtn({
            iconPath: ICON_PATHS.check,
            title: t.actionSettle,
            action: 'settle',
            onClick: () => settleConversation(id),
          }));
        } else {
          wrap.appendChild(makeHoverBtn({
            iconPath: ICON_PATHS.push_pin,
            title: t.actionKeepInbox,
            action: 'keep',
            onClick: () => toggleFollowUpConversation(id, true),
          }));
        }
        actions.insertBefore(wrap, actions.firstChild);
      }

      if (meta.bucket === 'inbox' && meta.isFollowUp) {
        if (!existingBadge || existingBadge.getAttribute('data-agy-bsig') !== 'followup') {
          existingBadge?.remove();
          const badge = el('span', 'agy-inbox-badge', '📌');
          badge.setAttribute('data-agy-kind', 'followup');
          badge.setAttribute('data-agy-bsig', 'followup');
          badge.title = t.actionFollowUp;
          row.appendChild(badge);
        }
      } else {
        existingBadge?.remove();
      }
    }
  }

  function markActiveChatViewed() {
    const id = currentChatId();
    if (id) state.localViewedMs.set(id, Date.now());
    return id;
  }

  function requestReactRefresh() {
    if (typeof state.triggerRefresh !== 'function') return;
    state.refreshTick += 1;
    const token = `__agy_refresh_${state.refreshTick}`;
    state.triggerRefresh(token);
  }

  function getOptionDimFromRadio(item) {
    if (!item) return null;
    if (item.id === MENU_OPT_ID) return 'requirement';
    const ownTestId = item.getAttribute?.('data-testid') || '';
    const span = item.querySelector('[data-testid^="group-by-option-"], [data-testid^="customize-group-by-option-"]');
    const tid = span?.getAttribute('data-testid') || ownTestId;
    const m = tid.match(/^(?:customize-)?group-by-option-(.+)$/);
    return m ? m[1] : null;
  }

  function refreshDetectedNativeDim() {
    const radios = document.querySelectorAll('[role="menuitemradio"]');
    for (const r of radios) {
      if (r.id === MENU_OPT_ID) continue;
      const dim = getOptionDimFromRadio(r);
      if (dim && r.getAttribute('aria-checked') === 'true') {
        state.detectedNativeDim = dim;
        return;
      }
    }
    const trig = document.querySelector('[data-testid="group-by-submenu-trigger"], [data-testid="customize-group-by"]');
    const valText = (trig?.querySelector('span.ml-auto') || trig?.parentElement?.querySelector('span.ml-auto'))?.textContent?.trim()?.toLowerCase();
    if (valText && NATIVE_TEXT_TO_DIM[valText]) {
      state.detectedNativeDim = NATIVE_TEXT_TO_DIM[valText];
    }
  }

  function getEffectiveDims() {
    return getEffectiveDimsFromState(state.prefs, state.detectedNativeDim);
  }

  function shouldRenderCustomGrouping() {
    return shouldUseCustomGrouping({ prefs: state.prefs, detectedNativeDim: state.detectedNativeDim });
  }

  function formatSummaryLabel(dims, t) {
    if (!dims.length) return t.labels.none;
    return dims.map(d => t.labels[d] || d).join(' + ');
  }

  function formatRetireLabel(hours, t) {
    return hours === 168 ? (t.retire168h || '7d') : `${hours}h`;
  }

  function attachMenuHoverHighlight(itemEl, menuBox) {
    itemEl.addEventListener('pointerenter', () => {
      for (const sib of menuBox.querySelectorAll('[data-highlighted]')) {
        if (sib !== itemEl) sib.removeAttribute('data-highlighted');
      }
      itemEl.setAttribute('data-highlighted', '');
    });
    itemEl.addEventListener('pointerleave', () => {
      itemEl.removeAttribute('data-highlighted');
    });
  }

  function cleanupInjectedMenuState() {
    document.getElementById(MENU_INBOX_TOGGLE_ID)?.remove();
    document.getElementById(MENU_INBOX_RETIRE_ID)?.remove();
    document.getElementById(MENU_OPT_ID)?.remove();
    for (const wrap of document.querySelectorAll('[data-agy-req-groupby]')) {
      wrap.removeAttribute('data-agy-req-groupby');
      wrap.querySelector('span.ml-auto')?.removeAttribute('data-agy-req-label');
    }
    for (const radio of document.querySelectorAll('[data-agy-checked], [data-agy-order]')) {
      radio.removeAttribute('data-agy-checked');
      radio.removeAttribute('data-agy-order');
    }
    for (const box of document.querySelectorAll(`.${MANAGED_GROUP_CLASS}`)) {
      box.classList.remove(MANAGED_GROUP_CLASS);
    }
  }

  function syncInboxDisplayMenu(t) {
    if (state.prefs.sidebarEnabled === false) {
      document.getElementById(MENU_INBOX_TOGGLE_ID)?.remove();
      document.getElementById(MENU_INBOX_RETIRE_ID)?.remove();
      return;
    }
    const archivedItem = document.querySelector('[data-testid="view-option-archived"], [data-testid="customize-archived-only"]');
    const archivedRow = archivedItem?.closest('[role="menuitemcheckbox"], [role="menuitem"]');
    const menuBox = archivedRow?.parentElement;
    if (!menuBox) return;

    const inboxEnabled = state.prefs.inboxEnabled !== false;
    const retireHours = Number(state.prefs.inboxAutoRetireHours || 24);
    const baseItemCls = 'agy-overlay-item group w-full pr-2 pl-2 text-left text-compact cursor-pointer outline-none no-focus-ring transition-colors select-none flex items-center rounded-md py-1 gap-1.5 text-secondary-foreground justify-between';

    let toggleItem = menuBox.querySelector(`#${MENU_INBOX_TOGGLE_ID}`);
    if (!toggleItem) {
      toggleItem = el('div', baseItemCls);
      toggleItem.id = MENU_INBOX_TOGGLE_ID;
      toggleItem.setAttribute('role', 'menuitemcheckbox');
      toggleItem.setAttribute('tabindex', '-1');
      const lbl = el('span', 'truncate', t.menuInboxTriage);
      toggleItem.appendChild(lbl);
      attachMenuHoverHighlight(toggleItem, menuBox);
      if (archivedRow.nextSibling) menuBox.insertBefore(toggleItem, archivedRow.nextSibling);
      else menuBox.appendChild(toggleItem);
    }
    toggleItem.firstChild.textContent = t.menuInboxTriage;
    toggleItem.setAttribute('aria-checked', inboxEnabled ? 'true' : 'false');
    if (inboxEnabled) toggleItem.setAttribute('data-checked', 'true');
    else toggleItem.removeAttribute('data-checked');

    let retireItem = menuBox.querySelector(`#${MENU_INBOX_RETIRE_ID}`);
    if (!retireItem) {
      retireItem = el('div', baseItemCls);
      retireItem.id = MENU_INBOX_RETIRE_ID;
      retireItem.setAttribute('role', 'menuitem');
      retireItem.setAttribute('tabindex', '-1');
      const l = el('span', 'truncate', t.menuAutoRetire);
      const r = el('span', 'ml-auto pl-2 text-muted-foreground tabular-nums', '');
      retireItem.appendChild(l);
      retireItem.appendChild(r);
      attachMenuHoverHighlight(retireItem, menuBox);
      if (toggleItem.nextSibling) menuBox.insertBefore(retireItem, toggleItem.nextSibling);
      else menuBox.appendChild(retireItem);
    }
    retireItem.style.display = inboxEnabled ? '' : 'none';
    retireItem.firstChild.textContent = t.menuAutoRetire;
    retireItem.lastChild.textContent = formatRetireLabel(retireHours, t);
  }

  async function updatePrefs(patch) {
    state.prefsSeq += 1;
    const seq = state.prefsSeq;
    state.prefs = { ...state.prefs, ...patch };
    syncOfficialMenus();
    syncEnhancementToggleButton();
    syncCindyControls();
    syncRevealButton();
    requestReactRefresh();
    requestAnimationFrame(() => syncRowInboxControls());
    try {
      const saved = await window.__agyProjectSidebarHost?.setPreferences?.(patch);
      if (state.prefsSeq === seq && saved && typeof saved === 'object' && !saved.offline) {
        state.prefs = { ...state.prefs, ...saved };
        syncOfficialMenus();
        syncEnhancementToggleButton();
        syncCindyControls();
            syncRevealButton();
        requestReactRefresh();
        requestAnimationFrame(() => syncRowInboxControls());
      }
    } catch { /* ignore optimistic fallback */ }
  }

  function toggleCollapseGroup(toggleKey) {
    const set = new Set(state.prefs.collapsedGroupKeys || []);
    if (set.has(toggleKey)) set.delete(toggleKey);
    else set.add(toggleKey);
    void updatePrefs({ collapsedGroupKeys: [...set] });
  }

  function syncOfficialMenus() {
    refreshDetectedNativeDim();
    const t = getI18n(state.prefs.language);
    if (state.prefs.sidebarEnabled === false) {
      cleanupInjectedMenuState();
      return;
    }
    syncInboxDisplayMenu(t);
    const dims = getEffectiveDims();
    const customActive = shouldRenderCustomGrouping();

    const triggers = document.querySelectorAll('[data-testid="group-by-submenu-trigger"], [data-testid="customize-group-by"]');
    for (const trig of triggers) {
      const isCustomTrigger = trig.getAttribute('data-testid') === 'customize-group-by';
      const wrap = isCustomTrigger ? trig : trig.parentElement;
      const valSpan = wrap?.querySelector('span.ml-auto') || trig.parentElement?.querySelector('span.ml-auto');
      if (!wrap || !valSpan) continue;
      if (customActive) {
        wrap.setAttribute('data-agy-req-groupby', 'true');
        valSpan.setAttribute('data-agy-req-label', formatSummaryLabel(dims, t));
      } else {
        wrap.removeAttribute('data-agy-req-groupby');
        valSpan.removeAttribute('data-agy-req-label');
      }
    }

    const projOptLabel = document.querySelector('[data-testid="group-by-option-project"], [data-testid="customize-group-by-option-project"]');
    const projItem = projOptLabel?.closest('[role="menuitemradio"]');
    const groupBox = projItem?.parentElement;
    if (!groupBox) return;

    groupBox.classList.add(MANAGED_GROUP_CLASS);

    groupBox.querySelector(`#${MENU_OPT_ID}`)?.remove();

    const showOrder = dims.length >= 2;
    for (const radio of groupBox.querySelectorAll('[role="menuitemradio"]')) {
      const optDim = getOptionDimFromRadio(radio);
      if (!optDim) continue;
      const isChecked = optDim === 'none' ? dims.length === 0 : dims.includes(optDim);
      if (isChecked) {
        radio.setAttribute('data-agy-checked', 'true');
        if (radio.id === MENU_OPT_ID) radio.setAttribute('aria-checked', 'true');
        if (showOrder && optDim !== 'none') {
          radio.setAttribute('data-agy-order', String(dims.indexOf(optDim) + 1));
        } else {
          radio.removeAttribute('data-agy-order');
        }
      } else {
        radio.removeAttribute('data-agy-checked');
        radio.removeAttribute('data-agy-order');
        if (radio.id === MENU_OPT_ID) radio.setAttribute('aria-checked', 'false');
      }
    }
  }

  function protoTsMs(ts) {
    if (!ts) return 0;
    const sec = Number(ts.seconds || 0);
    if (!Number.isFinite(sec) || sec <= 0) return 0;
    const nanos = Number(ts.nanos || 0);
    return sec * 1000 + (Number.isFinite(nanos) ? Math.floor(nanos / 1e6) : 0);
  }

  function basenameUri(uri) {
    if (!uri || typeof uri !== 'string') return '';
    try {
      const clean = uri.replace(/\/+$/, '');
      const parts = clean.split('/');
      return decodeURIComponent(parts[parts.length - 1] || '');
    } catch {
      return '';
    }
  }

  function readLiveE3cState(uMcFiber) {
    let f = uMcFiber?.return;
    let e3c = null;
    let hops = 0;
    while (f && hops < 30) {
      if (typeof f.type === 'function' && f.type.toString().includes('section-pinned')) {
        e3c = f;
        break;
      }
      f = f.return;
      hops += 1;
    }

    const scanFiberState = fiber => {
      let summaries = null;
      const projectsById = new Map();
      let ms = fiber?.memoizedState;
      let guard = 0;
      while (ms && guard < 120) {
        const raw = ms.memoizedState;
        const val = Array.isArray(raw) && raw.length === 2 && Array.isArray(raw[1]) ? raw[0] : raw;
        if (Array.isArray(val) && val.length > 0 && val[0] && typeof val[0] === 'object') {
          if (typeof val[0].cascadeId === 'string' && val[0].summary && typeof val[0].summary === 'object') {
            if (!summaries || val.length >= summaries.length) summaries = val;
          } else if (val[0].project && typeof val[0].project.id === 'string') {
            for (const p of val) {
              if (p?.project?.id) projectsById.set(p.project.id, p.project);
            }
          }
        }
        ms = ms.next;
        guard += 1;
      }
      return { summaries, projectsById };
    };

    if (e3c) {
      const res = scanFiberState(e3c);
      if (res.summaries) return res;
    }

    let cur = uMcFiber?.return;
    let curHops = 0;
    let bestSummaries = null;
    const mergedProjects = new Map();
    while (cur && curHops < 30) {
      const { summaries, projectsById } = scanFiberState(cur);
      if (summaries && (!bestSummaries || summaries.length >= bestSummaries.length)) {
        bestSummaries = summaries;
      }
      for (const [k, v] of projectsById.entries()) {
        if (!mergedProjects.has(k)) mergedProjects.set(k, v);
      }
      cur = cur.return;
      curHops += 1;
    }
    return { summaries: bestSummaries, projectsById: mergedProjects };
  }

  function buildLiveConversations(uMcFiber, postMainItems, excludedIds, archivedOnly, nativeSettings = {}) {
    const activeChatId = markActiveChatViewed();
    const collectorMap = new Map();
    for (const c of state.tree.conversations || []) {
      collectorMap.set(c.id, c);
    }

    const activeFilters = nativeSettings?.activeFilters || [];
    const visibleRowIds = new Set();
    let postMainHasCollapseOrShowMore = false;
    for (const it of postMainItems || []) {
      if (it?.type === 'row' && (it.cascadeId || it.id)) {
        visibleRowIds.add(it.cascadeId || it.id);
      } else if (it?.type === 'show-more' || (it?.type === 'header' && it.isCollapsed)) {
        postMainHasCollapseOrShowMore = true;
      }
    }
    const useExactVisibleFilter = activeFilters.length > 0 && !postMainHasCollapseOrShowMore;
    const nowMs = Date.now();

    const { summaries, projectsById } = readLiveE3cState(uMcFiber);
    if (!summaries || !summaries.length) {
      const fallbackList = [];
      for (const c of collectorMap.values()) {
        if (excludedIds.has(c.id)) continue;
        if (archivedOnly ? !c.isArchived : c.isArchived) continue;
        if (useExactVisibleFilter && !visibleRowIds.has(c.id)) continue;
        if (!useExactVisibleFilter && activeFilters.length > 0 && !matchesNativeFilter(c, null, activeFilters, visibleRowIds, nowMs)) {
          continue;
        }
        fallbackList.push({
          ...c,
          statusGroup: getStatusGroup(c),
          isUnread: Boolean(c.isUnread) && c.id !== activeChatId,
        });
      }
      return fallbackList;
    }

    const merged = [];
    const seen = new Set();
    for (const entry of summaries) {
      const id = entry?.cascadeId;
      const sum = entry?.summary;
      if (!id || !sum || seen.has(id)) continue;
      seen.add(id);

      if (excludedIds.has(id) || sum.killed) continue;
      const meta = sum.trajectoryMetadata || {};
      if (meta.parentConversationId || meta.isBattleModeFork || meta.sourceMetadata?.hideFromConversationList) continue;
      if (Array.isArray(sum.annotations?.tags) && sum.annotations.tags.includes('coordinator')) continue;

      const base = collectorMap.get(id);
      const isArchived = Boolean(sum.annotations?.archived) || Boolean(base?.isArchived);
      if (archivedOnly ? !isArchived : isArchived) continue;

      const updatedAtMs = protoTsMs(sum.lastModifiedTime) || base?.updatedAtMs || 0;
      const userInputAtMs = protoTsMs(sum.lastUserInputTime) || base?.userInputAtMs || 0;
      if (collectorMap.size > 0 && !base) {
        if (meta.nestingDepth && meta.nestingDepth > 0) continue;
        if (sum.trajectoryType === 3 || sum.trajectoryType === 5) continue;
      }

      const statusGroup = (sum.waitingSteps?.length ?? 0) > 0
        ? 'blocked'
        : ((sum.notFullyIdle || sum.status === 2 || sum.status === 4) ? 'in_progress' : 'idle');

      const markedAsUnread = Boolean(sum.annotations?.markedAsUnread);
      let isUnread = false;
      if (id !== activeChatId) {
        if (markedAsUnread) {
          isUnread = true;
        } else if (updatedAtMs > 0) {
          const viewMs = Math.max(protoTsMs(sum.annotations?.lastUserViewTime), state.localViewedMs.get(id) || 0);
          isUnread = updatedAtMs > viewMs + 500;
        }
      }

      const rawProjectId = meta.projectId && meta.projectId !== 'outside-of-project' ? meta.projectId : '';
      const liveProj = rawProjectId ? projectsById.get(rawProjectId) : null;
      const projectKey = base?.projectKey || rawProjectId || '__unassigned__';
      const projectName = base?.projectName || liveProj?.name || null;
      const isUnassigned = base ? base.isUnassigned : !liveProj;
      const wsUri = meta.workspaceUris?.[0] || sum.workspaces?.[0]?.workspaceFolderAbsoluteUri || '';
      const repoName = base?.repoName || basenameUri(wsUri) || projectName || '';
      const envKind = base?.envKind || (/(?:vscode-remote|ssh|https?):\/\//i.test(wsUri) ? 'cloud' : 'local');
      const title = String(sum.annotations?.title || sum.summary || base?.title || 'Untitled').replace(/\s+/g, ' ').trim();
      const groupId = String(sum.annotations?.groupId || sum.groupId || base?.groupId || '').trim();

      const convObj = {
        id,
        title,
        status: statusGroup === 'idle' ? 'idle' : 'running',
        statusGroup,
        isUnread,
        markedAsUnread,
        isArchived,
        updatedAtMs,
        userInputAtMs,
        projectKey,
        projectName,
        isUnassigned,
        repoName,
        envKind,
        groupId,
        ...(base?.reqSource === 'group_id' ? { reqSource: base.reqSource, reqKey: base.reqKey, reqLabel: base.reqLabel, reqKind: base.reqKind } : {}),
      };

      if (useExactVisibleFilter && !visibleRowIds.has(id)) continue;
      if (!useExactVisibleFilter && activeFilters.length > 0 && !matchesNativeFilter(convObj, entry, activeFilters, visibleRowIds, nowMs)) {
        continue;
      }

      merged.push(convObj);
    }

    if (collectorMap.size > 0) {
      for (const base of collectorMap.values()) {
        if (!base?.id || seen.has(base.id) || excludedIds.has(base.id)) continue;
        if (archivedOnly ? !base.isArchived : base.isArchived) continue;
        if (useExactVisibleFilter && !visibleRowIds.has(base.id)) continue;
        if (!useExactVisibleFilter && activeFilters.length > 0 && !matchesNativeFilter(base, null, activeFilters, visibleRowIds, nowMs)) continue;
        seen.add(base.id);
        merged.push({
          ...base,
          statusGroup: getStatusGroup(base),
          isUnread: Boolean(base.isUnread) && base.id !== activeChatId,
          markedAsUnread: Boolean(base.markedAsUnread),
        });
      }
    }

    return merged;
  }

  let reactElemType = Symbol.for('react.element');

  function detectReactElementType(rawItems, customHeaderRenderer) {
    for (const it of rawItems || []) {
      if (it?.icon?.$$typeof) {
        reactElemType = it.icon.$$typeof;
        return;
      }
    }
    const hdr = (rawItems || []).find(it => it?.type === 'header');
    if (hdr && typeof customHeaderRenderer === 'function') {
      try {
        const elOut = customHeaderRenderer(hdr);
        if (elOut?.$$typeof) reactElemType = elOut.$$typeof;
      } catch { /* ignore */ }
    }
  }

  function h(type, props, ...children) {
    const flatChildren = children.length === 0 ? undefined : (children.length === 1 ? children[0] : children);
    return {
      $$typeof: reactElemType,
      type,
      key: props?.key ?? null,
      ref: null,
      props: flatChildren !== undefined ? { ...(props || {}), children: flatChildren } : { ...(props || {}) },
      _owner: null,
    };
  }

  function svgReactIcon(pathD, size = 16, className = '') {
    return h(
      'svg',
      {
        viewBox: '0 -960 960 960',
        width: size,
        height: size,
        fill: 'currentColor',
        className,
        style: { flexShrink: 0 },
        'aria-hidden': 'true',
      },
      h('path', { d: pathD }),
    );
  }

  function makeHeaderActions(item, bgCls) {
    const t = getI18n(state.prefs.language);
    const buttons = [];
    const unreadIds = Array.isArray(item?._agyUnreadIds) ? item._agyUnreadIds : [];
    if (unreadIds.length) {
      buttons.push(h(
        'button',
        {
          key: 'mark-read',
          type: 'button',
          'data-testid': 'agy-group-mark-read',
          'data-agy-group-id': item.id,
          title: t.markGroupRead,
          'aria-label': t.markGroupRead,
          onPointerDown: ev => ev.stopPropagation(),
          onMouseDown: ev => ev.stopPropagation(),
          onClick: ev => {
            ev.preventDefault();
            ev.stopPropagation();
            handleMarkGroupAsRead(unreadIds, item.label);
          },
          className: `agy-group-mark-read-btn ${bgCls}`,
        },
        svgReactIcon(ICON_PATHS.done_all, 14),
      ));
    }
    const settleableIds = item?._agyInboxKind === 'inbox' && Array.isArray(item?._agySettleableIds)
      ? item._agySettleableIds
      : [];
    if (settleableIds.length) {
      buttons.push(h(
        'button',
        {
          key: 'settle-all',
          type: 'button',
          'data-testid': 'agy-inbox-settle-all',
          'data-agy-group-id': item.id,
          title: t.settleAllInbox,
          'aria-label': t.settleAllInbox,
          onPointerDown: ev => ev.stopPropagation(),
          onMouseDown: ev => ev.stopPropagation(),
          onClick: ev => {
            ev.preventDefault();
            ev.stopPropagation();
            settleAllInboxConversations(settleableIds);
          },
          className: `agy-group-mark-read-btn agy-group-settle-all-btn ${bgCls}`,
        },
        svgReactIcon(ICON_PATHS.check, 14),
      ));
    }
    if (!buttons.length) return null;
    return h('span', { className: `agy-group-header-actions ${bgCls}` }, ...buttons);
  }

  function renderCustomHeaderElement(item, surface) {
    const isBg = surface === 'background';
    const bgCls = isBg ? 'bg-background' : 'bg-sidebar';
    const markReadBtn = makeHeaderActions(item, bgCls);

    if (item._agyKind === 'req-header') {
      const padLeft = 4 + Math.min(item._agyDepth ?? 1, 4) * 14;
      let rightEl = null;
      if (item._agyRunning > 0) {
        const countText = item._agyRunning < item._agyTotal
          ? `${item._agyRunning}/${item._agyTotal}`
          : String(item._agyTotal);
        rightEl = h(
          'span',
          { className: 'agy-header-right-meta ml-2 shrink-0 inline-flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums' },
          h(
            'span',
            { className: 'agy-native-spinner', title: 'Working' },
            h('span', null),
            h('span', null),
            h('span', null),
            h('span', null),
          ),
          h('span', null, countText),
        );
      } else if (item._agyUnread > 0) {
        rightEl = h(
          'span',
          { className: 'agy-header-right-meta ml-2 shrink-0 inline-flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums' },
          h('span', { className: 'agy-native-unread', title: 'Unread' }),
          h('span', null, String(item._agyTotal)),
        );
      } else {
        const ageText = formatRelativeTime(item._agyLatestMs);
        const label = ageText ? `${ageText} · ${item._agyTotal}` : String(item._agyTotal);
        rightEl = h(
          'span',
          { className: 'agy-header-right-meta ml-2 shrink-0 text-xs text-muted-foreground opacity-65 tabular-nums' },
          label,
        );
      }

      const nativeHeaderActions = (item.headerActions || item.trailingActions)
        ? h('span', { className: 'agy-native-header-actions ml-1 mr-1 shrink-0 inline-flex items-center', onClick: ev => ev.stopPropagation() }, item.headerActions, item.trailingActions)
        : null;
      return h(
        'div',
        { className: `relative w-full group/header agy-group-header${nativeHeaderActions ? ' flex items-center' : ''}` },
        h(
          'button',
          {
            type: 'button',
            'data-agy-req-header': item._agyToggleKey,
            'aria-expanded': !item.isCollapsed,
            style: { paddingLeft: `${padLeft}px` },
            onClick: ev => {
              ev.stopPropagation();
              toggleCollapseGroup(item._agyToggleKey);
            },
            className: `agy-native-req-btn ${item.isCollapsed ? 'is-collapsed ' : ''}flex items-center pr-2.5 py-1.5 rounded-lg select-none cursor-pointer ${nativeHeaderActions ? 'flex-1 min-w-0' : 'w-full'} border-none outline-none text-left text-muted-foreground hover:bg-muted hover:text-secondary-foreground ${bgCls}`,
          },
          h(
            'span',
            { className: 'inline-flex items-center gap-1.5 min-w-0 flex-1' },
            h('span', { className: 'agy-req-chev shrink-0' }, svgReactIcon(ICON_PATHS.chevron, 14)),
            h('span', { className: 'shrink-0 opacity-85 inline-flex' }, svgReactIcon(ICON_PATHS.sell, 14)),
            h('span', { className: 'truncate text-[12.5px] font-medium' }, item.label),
          ),
          rightEl,
        ),
        nativeHeaderActions,
        markReadBtn,
      );
    }

    const padLeft = 4 + Math.min(item._agyDepth || 0, 4) * 14;
    const iconPath = ICON_PATHS[item._agyIconName] || ICON_PATHS.folder;
    const topRightEl = (item._agyRunning || 0) > 0
      ? h(
          'span',
          { className: 'agy-header-right-meta ml-2 shrink-0 inline-flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums' },
          h(
            'span',
            { className: 'agy-native-spinner', title: 'Working' },
            h('span', null),
            h('span', null),
            h('span', null),
            h('span', null),
          ),
          h('span', null, `${item._agyRunning}/${item.count ?? ''}`),
        )
      : ((item._agyUnread || 0) > 0
          ? h(
              'span',
              { className: 'agy-header-right-meta ml-2 shrink-0 inline-flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums' },
              h('span', { className: 'agy-native-unread', title: 'Unread' }),
              h('span', null, String(item.count ?? '')),
            )
          : h('span', { className: 'agy-header-right-meta ml-2 shrink-0 text-xs opacity-60 tabular-nums' }, String(item.count ?? '')));
    const nativeHeaderActions = (item.headerActions || item.trailingActions)
      ? h('span', { className: 'agy-native-header-actions ml-1 mr-1 shrink-0 inline-flex items-center', onClick: ev => ev.stopPropagation() }, item.headerActions, item.trailingActions)
      : null;
    return h(
      'div',
      { className: `relative w-full group/header agy-group-header${nativeHeaderActions ? ' flex items-center' : ''}` },
      h(
        'button',
        {
          type: 'button',
          'data-agy-top-header': item._agyToggleKey,
          'data-project-card': true,
          'data-testid': 'project-header',
          'data-project-label': item.label,
          'aria-expanded': !item.isCollapsed,
          style: { paddingLeft: `${padLeft}px` },
          onClick: ev => {
            ev.stopPropagation();
            toggleCollapseGroup(item._agyToggleKey);
          },
          className: `agy-native-hdr-btn ${item.isCollapsed ? 'is-collapsed ' : ''}flex items-center pr-2.5 py-1.5 rounded-lg select-none cursor-pointer ${nativeHeaderActions ? 'flex-1 min-w-0' : 'w-full'} border-none outline-none text-left text-muted-foreground hover:bg-muted hover:text-secondary-foreground ${bgCls}`,
        },
        h(
          'span',
          { className: 'flex items-center gap-1 min-w-0 flex-1' },
          h(
            'span',
            { className: 'w-6 h-6 -my-1 shrink-0 inline-flex items-center justify-center' },
            h('span', { className: 'agy-native-glyph inline-flex' }, svgReactIcon(iconPath, 16)),
            h('span', { className: 'agy-native-chev inline-flex' }, svgReactIcon(ICON_PATHS.chevron, 16)),
          ),
          h('span', { className: 'truncate font-medium text-[13px]' }, item.label),
        ),
        topRightEl,
      ),
      nativeHeaderActions,
      markReadBtn,
    );
  }

  let patchedFiber = null;
  let origUMcFn = null;

  function uMcWrapper(rawProps) {
    if (typeof rawProps?.onFocusGroupId === 'function') {
      state.triggerRefresh = rawProps.onFocusGroupId;
    }
    state.lastRawProps = rawProps;
    if (rawProps?.subtitleContext?.groupBy && (VALID_DIMS.includes(rawProps.subtitleContext.groupBy) || rawProps.subtitleContext.groupBy === 'none')) {
      state.detectedNativeDim = rawProps.subtitleContext.groupBy;
    }
    if (!origUMcFn) return null;

    if (!shouldRenderCustomGrouping() || !Array.isArray(rawProps?.items)) {
      state.lastPrefixItems = [];
      state.lastNativeItems = Array.isArray(rawProps?.items) ? rawProps.items : [];
      state.lastRenderedItems = state.lastNativeItems;
      return origUMcFn(rawProps);
    }

    try {
      detectReactElementType(rawProps.items, rawProps.customHeaderRenderer);
      const isHistory = rawProps.surface === 'background' || rawProps.variant === 'history';
      const { prefixItems, mainHdr, postMainItems } = splitPrefixAndMainItems(rawProps.items, isHistory);
      state.lastPrefixItems = prefixItems;
      state.lastMainHdr = mainHdr;

      if (mainHdr?.isCollapsed) {
        state.lastRenderedItems = prefixItems;
        return origUMcFn({ ...rawProps, items: prefixItems });
      }

      const excludedIds = new Set();
      for (const it of prefixItems) {
        if (it?.type === 'row' && (it.cascadeId || it.id)) excludedIds.add(it.cascadeId || it.id);
      }

      const nativeRowById = new Map();
      for (const it of postMainItems) {
        if (it?.type === 'row' && (it.cascadeId || it.id)) {
          nativeRowById.set(it.cascadeId || it.id, it);
        }
      }

      const nativeSettings = extractNativeSidebarSettings(rawProps, mainHdr);
      const archivedOnly = nativeSettings.archivedOnly || /\(Archived\)/i.test(mainHdr?.title || '') || Boolean(state.prefs.showArchived);
      const liveConvs = buildLiveConversations(patchedFiber, postMainItems, excludedIds, archivedOnly, nativeSettings);
      state.lastLiveConvs = liveConvs;
      state.convById = new Map(liveConvs.map(c => [c.id, c]));

      const t = getI18n(state.prefs.language);
      const dims = getEffectiveDims();
      const collapsedSet = new Set(state.prefs.collapsedGroupKeys || []);
      const outMetaById = new Map();
      const outScopedById = new Map();
      const useInbox = !archivedOnly && !isHistory && state.prefs.inboxEnabled !== false;
      const inboxPrefsForRender = useInbox ? getInboxPrefsFromState(state.prefs) : undefined;
      const filteredConvs = applyAgySidebarFilters(liveConvs, state.prefs.sidebarFilters, inboxPrefsForRender, Date.now());
      const useCindyInbox = useInbox && state.prefs.sidebarMode === 'inbox';
      const cindyInboxResult = useCindyInbox ? buildCindyInboxItems(filteredConvs, {
        inbox: inboxPrefsForRender,
        inboxTab: state.prefs.inboxTab,
        nowMs: Date.now(),
        isHistory,
      }) : null;
      const virtualItems = useCindyInbox
        ? cindyInboxResult.rows
        : buildVirtualItemsForDims(filteredConvs, dims, {
          collapsedSet,
          expandedReadIdleGroups: state.expandedReadIdleGroups,
          expandedLimits: state.expandedLimits,
          activeChatId: currentChatId(),
          isHistory,
          sortBy: nativeSettings.sortBy,
          inbox: inboxPrefsForRender,
          nowMs: Date.now(),
          outMetaById,
          outScopedById,
          t,
        });
      const nativeActionsItem = (mainHdr?.headerActions && mainHdr)
        || postMainItems.find(it => it?.type === 'section-header' && it.headerActions);
      const nativeHeaderActions = nativeActionsItem?.headerActions;
      let nativeTrailingActions = null;
      if (nativeActionsItem && typeof rawProps.customHeaderRenderer === 'function') {
        try {
          const nativeHeaderElement = rawProps.customHeaderRenderer(nativeActionsItem);
          nativeTrailingActions = nativeHeaderElement?.props?.children?.props?.trailingActions || null;
        } catch { /* Fall back to headerActions only if the host renderer shape changes. */ }
      }
      const firstCustomHeader = virtualItems.find(it => it?._agyKind === 'top-header' || it?._agyKind === 'req-header');
      if ((nativeHeaderActions || nativeTrailingActions) && firstCustomHeader) {
        firstCustomHeader.headerActions = nativeHeaderActions;
        firstCustomHeader.trailingActions = nativeTrailingActions;
      }
      if (!isHistory) {
        state.inboxMetaById = useCindyInbox ? cindyInboxResult.metaById : outMetaById;
        state.scopedById = outScopedById;
      }

      const styledItems = virtualItems.map(it => {
        if (it.type === 'row' && it.cascadeId && nativeRowById.has(it.cascadeId)) {
          return {
            ...nativeRowById.get(it.cascadeId),
            ...it,
          };
        }
        if (it.type === 'show-more' && it._agyIndentPx) {
          return {
            ...it,
            label: h('span', { className: 'text-xs truncate', style: { paddingLeft: `${it._agyIndentPx}px` } }, it.label),
          };
        }
        return it;
      });

      const effectiveSurface = rawProps.surface || (isHistory ? 'background' : 'sidebar');
      const origHdrRenderer = rawProps.customHeaderRenderer;
      const wrappedHeaderRenderer = item => {
        if (item && item._agyKind) {
          return renderCustomHeaderElement(item, effectiveSurface);
        }
        return origHdrRenderer ? origHdrRenderer(item) : undefined;
      };

      const origTogglePagination = rawProps.onTogglePagination;
      const wrappedTogglePagination = groupId => {
        if (typeof groupId === 'string' && groupId.startsWith('agy-fold:')) {
          const pathKey = groupId.slice('agy-fold:'.length);
          if (state.expandedReadIdleGroups.has(pathKey)) state.expandedReadIdleGroups.delete(pathKey);
          else state.expandedReadIdleGroups.add(pathKey);
          requestReactRefresh();
          return;
        }
        if (typeof groupId === 'string' && groupId.startsWith('agy-page:')) {
          const pathKey = groupId.slice('agy-page:'.length);
          state.expandedLimits[pathKey] = (state.expandedLimits[pathKey] || 40) + 60;
          requestReactRefresh();
          return;
        }
        return origTogglePagination?.(groupId);
      };

      const finalItems = [...prefixItems, ...styledItems];
      state.lastRenderedItems = finalItems;

      return origUMcFn({
        ...rawProps,
        items: finalItems,
        customHeaderRenderer: wrappedHeaderRenderer,
        onTogglePagination: wrappedTogglePagination,
      });
    } catch (err) {
      console.error('[agy-project-sidebar] uMcWrapper fallback:', err);
      return origUMcFn(rawProps);
    }
  }

  function ensureNativeListPatched() {
    const listEl = document.querySelector('[data-testid="conversation-list-sidebar"]');
    if (!listEl) return false;
    const fk = Object.keys(listEl).find(k => k.startsWith('__reactFiber$'));
    if (!fk) return false;
    let f = listEl[fk];
    let uMc = null;
    while (f) {
      if (
        typeof f.type === 'function'
        && f.memoizedProps
        && Array.isArray(f.memoizedProps.items)
        && (f.memoizedProps.surface === 'sidebar' || f.memoizedProps.variant === 'sidebar')
      ) {
        uMc = f;
        break;
      }
      f = f.return;
    }
    if (!uMc) return false;

    const annCtx = findAnnotationsContext(uMc);
    if (annCtx) state.nativeAnnotationsCtx = annCtx;

    if (typeof uMc.memoizedProps?.onFocusGroupId === 'function') {
      state.triggerRefresh = uMc.memoizedProps.onFocusGroupId;
    }

    if (uMc.type !== uMcWrapper) {
      if (!origUMcFn || uMc.elementType !== origUMcFn) {
        origUMcFn = uMc.elementType || uMc.type;
      }
      patchedFiber = uMc;
      uMc.type = uMcWrapper;
      if (uMc.alternate) uMc.alternate.type = uMcWrapper;
      requestReactRefresh();
      return true;
    }
    patchedFiber = uMc;
    return false;
  }

  // Window capture-phase multi-select interceptor: keeps Base-UI Group By submenu open when toggling dimensions
  let bypassingMenuIntercept = false;
  const INTERCEPT_EVENTS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'];
  const onWindowMenuEvent = e => {
    if (bypassingMenuIntercept) return;
    const targetEl = e.target;
    if (e.type === 'pointerdown' && document.getElementById(FILTER_POPOVER_ID) && !targetEl?.closest?.(`#${FILTER_POPOVER_ID}, #agy-sidebar-filter-btn`)) {
      closeFilterPopover();
    }
    const inboxMenuEl = targetEl?.closest?.(`#${MENU_INBOX_TOGGLE_ID}, #${MENU_INBOX_RETIRE_ID}`);
    if (inboxMenuEl) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (e.type !== 'click') return;
      if (inboxMenuEl.id === MENU_INBOX_TOGGLE_ID) {
        const nextEnabled = state.prefs.inboxEnabled === false;
        const patch = { inboxEnabled: nextEnabled };
        if (nextEnabled && !state.prefs.inboxEnabledAtMs) {
          patch.inboxEnabledAtMs = Date.now();
        }
        void updatePrefs(patch);
      } else {
        const cur = Number(state.prefs.inboxAutoRetireHours || 24);
        const idx = RETIRE_CYCLE.indexOf(cur);
        const nextHours = RETIRE_CYCLE[(idx + 1) % RETIRE_CYCLE.length];
        void updatePrefs({ inboxAutoRetireHours: nextHours });
      }
      return;
    }

    if (state.prefs.sidebarEnabled === false) return;
    const radio = targetEl?.closest?.('[role="menuitemradio"]');
    if (!radio) return;
    const groupBox = radio.parentElement;
    if (!groupBox || !groupBox.querySelector('[data-testid="group-by-option-project"], [data-testid="customize-group-by-option-project"]')) return;
    const optDim = getOptionDimFromRadio(radio);
    if (!optDim) return;

    if (optDim === 'none') {
      if (e.type === 'click') {
        if (state.detectedNativeDim === 'none') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          void updatePrefs({ groupByDimensions: null });
          closeOpenOverlayMenus();
        } else {
          void updatePrefs({ groupByDimensions: null });
        }
      }
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    if (e.type !== 'click') return;

    const current = getEffectiveDims();
    const next = current.includes(optDim)
      ? current.filter(d => d !== optDim)
      : [...current, optDim];

    if (next.length === 1 && next[0] !== 'requirement') {
      if (next[0] === state.detectedNativeDim) {
        void updatePrefs({ groupByDimensions: null });
        return;
      }
      const nativeRadio = (groupBox.querySelector(`[data-testid="group-by-option-${next[0]}"]`) || groupBox.querySelector(`[data-testid="customize-group-by-option-${next[0]}"]`))?.closest?.('[role="menuitemradio"]');
      if (nativeRadio) {
        bypassingMenuIntercept = true;
        try {
          nativeRadio.click();
        } finally {
          bypassingMenuIntercept = false;
        }
        state.detectedNativeDim = next[0];
        void updatePrefs({ groupByDimensions: null });
        return;
      }
    }

    void updatePrefs({ groupByDimensions: next });
  };

  for (const ev of INTERCEPT_EVENTS) {
    window.addEventListener(ev, onWindowMenuEvent, true);
  }

  let polling = false;
  async function pollTree(force = false) {
    if (polling) return;
    polling = true;
    const seqAtStart = state.prefsSeq;
    try {
      const res = await window.__agyProjectSidebarHost?.getTree?.({ force });
      if (res && !res.offline) {
        state.tree = res;
        if (state.prefsSeq === seqAtStart && res.preferences) {
          state.prefs = { ...state.prefs, ...res.preferences };
        }
        ensureNativeListPatched();
        syncOfficialMenus();
        requestReactRefresh();
        requestAnimationFrame(() => syncRowInboxControls());
      }
    } finally {
      polling = false;
    }
  }

  let syncScheduled = false;
  function clearRevealFlash() {
    if (state.flashTimer) {
      clearTimeout(state.flashTimer);
      state.flashTimer = null;
    }
    for (const node of document.querySelectorAll(`.${REVEAL_FLASH_CLASS}`)) {
      node.classList.remove(REVEAL_FLASH_CLASS);
    }
  }

  function findSidebarScroller(listEl) {
    let cur = listEl;
    while (cur && cur !== document.body) {
      const style = window.getComputedStyle(cur);
      if (style.overflowY === 'auto' || style.overflowY === 'scroll' || cur.scrollHeight > cur.clientHeight + 20) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return listEl;
  }

  function waitNextFrame() {
    return new Promise(resolve => requestAnimationFrame(resolve));
  }

  async function ensureSidebarVisible() {
    const isListVisible = () => {
      const listEl = document.querySelector('[data-testid="conversation-list-sidebar"]');
      const rect = listEl?.getBoundingClientRect?.();
      return Boolean(listEl && rect && rect.width > 40);
    };
    if (isListVisible()) return true;
    const toggleBtn = document.querySelector('[aria-label="Toggle Sidebar"]');
    if (!toggleBtn) return false;
    toggleBtn.click();
    for (let i = 0; i < 36; i += 1) {
      await waitNextFrame();
      if (isListVisible()) return true;
    }
    return isListVisible();
  }

  async function scrollToListIndexAndFlash(targetIdx, itemsList, seq) {
    await waitNextFrame();
    await waitNextFrame();
    if (state.revealSeq !== seq) return false;
    const listEl = document.querySelector('[data-testid="conversation-list-sidebar"]');
    if (!listEl) return false;
    const scroller = findSidebarScroller(listEl);
    if (!scroller) return false;

    const estY = estimateItemTopPx(itemsList || [], targetIdx, state.lastRawProps);
    const maxTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    scroller.scrollTop = Math.min(maxTop, Math.max(0, estY - scroller.clientHeight * 0.42));

    let targetWrap = null;
    for (let attempt = 0; attempt < 18; attempt += 1) {
      await waitNextFrame();
      if (state.revealSeq !== seq) return false;
      targetWrap = listEl.querySelector(`[data-index="${targetIdx}"]`);
      if (targetWrap) break;
      const mounted = [...listEl.querySelectorAll('[data-index]')];
      if (!mounted.length) continue;
      const indices = mounted.map(n => Number(n.getAttribute('data-index'))).filter(Number.isFinite);
      const minIdx = Math.min(...indices);
      const maxIdx = Math.max(...indices);
      if (targetIdx < minIdx) {
        scroller.scrollTop = Math.max(0, scroller.scrollTop - Math.max(80, (minIdx - targetIdx) * 44));
      } else if (targetIdx > maxIdx) {
        scroller.scrollTop = Math.min(scroller.scrollHeight, scroller.scrollTop + Math.max(80, (targetIdx - maxIdx) * 44));
      }
    }

    if (!targetWrap) return false;
    targetWrap.scrollIntoView({ block: 'center', behavior: 'smooth' });
    clearRevealFlash();
    const flashEl = targetWrap.firstElementChild || targetWrap;
    flashEl.classList.add(REVEAL_FLASH_CLASS);
    state.flashTimer = setTimeout(() => {
      flashEl.classList.remove(REVEAL_FLASH_CLASS);
      state.flashTimer = null;
    }, 1850);
    return true;
  }

  function applyRevealOpsAndRender(plan) {
    for (const [k, v] of Object.entries(plan.limitPatches || {})) {
      state.expandedLimits[k] = Math.max(state.expandedLimits[k] || 0, v);
    }
    for (const key of plan.readIdleKeys || []) {
      state.expandedReadIdleGroups.add(key);
    }
    if (plan.toggleOps?.length) {
      const nextSet = new Set(state.prefs.collapsedGroupKeys || []);
      for (const op of plan.toggleOps) {
        if (op.action === 'add') nextSet.add(op.toggleKey);
        else nextSet.delete(op.toggleKey);
      }
      void updatePrefs({ collapsedGroupKeys: [...nextSet] });
      return;
    }
    requestReactRefresh();
  }

  async function revealActiveConversation() {
    const seq = ++state.revealSeq;
    const t = getI18n(state.prefs.language);
    const targetId = currentChatId();
    if (!targetId) {
      showSidebarToast(t.revealNoChat);
      return { ok: false, reason: 'no-chat' };
    }

    const sidebarReady = await ensureSidebarVisible();
    if (!sidebarReady || state.revealSeq !== seq) return { ok: false, reason: 'sidebar-unavailable' };

    if (!state.lastRenderedItems.length) {
      await pollTree(true);
      await waitNextFrame();
    }

    const pinnedIdx = state.lastPrefixItems.findIndex(it => it?.type === 'row' && (it.cascadeId === targetId || it.id === targetId));
    if (pinnedIdx >= 0) {
      const scrolled = await scrollToListIndexAndFlash(pinnedIdx, state.lastRenderedItems, seq);
      showSidebarToast(t.revealPinned);
      return { ok: scrolled, location: 'pinned', index: pinnedIdx };
    }

    if (shouldRenderCustomGrouping()) {
      if (state.lastMainHdr?.isCollapsed && state.lastRawProps?.onToggleSectionHeader) {
        state.lastRawProps.onToggleSectionHeader(state.lastMainHdr.collapseId || state.lastMainHdr.id);
        await waitNextFrame();
        await waitNextFrame();
      }
      const dims = getEffectiveDims();
      const buildOpts = () => ({
        collapsedSet: new Set(state.prefs.collapsedGroupKeys || []),
        expandedReadIdleGroups: state.expandedReadIdleGroups,
        expandedLimits: state.expandedLimits,
        activeChatId: targetId,
        isHistory: false,
        inbox: state.prefs.inboxEnabled !== false ? getInboxPrefsFromState(state.prefs) : undefined,
        nowMs: Date.now(),
        t,
      });

      let plan = resolveRevealPlan(state.lastLiveConvs, dims, targetId, buildOpts());
      if (!plan.found) {
        await pollTree(true);
        await waitNextFrame();
        plan = resolveRevealPlan(state.lastLiveConvs, dims, targetId, buildOpts());
      }
      if (!plan.found) {
        showSidebarToast(t.revealNotFound);
        return { ok: false, reason: 'not-found' };
      }

      applyRevealOpsAndRender(plan);
      const finalIdx = state.lastPrefixItems.length + plan.virtualIndex;
      const scrolled = await scrollToListIndexAndFlash(finalIdx, [...state.lastPrefixItems, ...plan.items], seq);
      const msg = plan.trail.length ? `${t.revealLocated}${plan.trail.join(' › ')}` : `${t.revealLocated}OK`;
      showSidebarToast(msg);
      return { ok: scrolled, location: 'custom', index: finalIdx, trail: plan.trail };
    }

    const nativeItems = state.lastNativeItems || [];
    const nativeMain = nativeItems.find(it => it?.type === 'section-header' && (it.id === 'main-section-header' || it.collapseId === 'main-section-header'));
    if (nativeMain?.isCollapsed && state.lastRawProps?.onToggleSectionHeader) {
      state.lastRawProps.onToggleSectionHeader(nativeMain.collapseId || nativeMain.id);
      await waitNextFrame();
      await waitNextFrame();
    }
    const nativeIdx = (state.lastNativeItems || []).findIndex(it => it?.type === 'row' && (it.cascadeId === targetId || it.id === targetId));
    if (nativeIdx >= 0) {
      const scrolled = await scrollToListIndexAndFlash(nativeIdx, state.lastNativeItems, seq);
      showSidebarToast(`${t.revealLocated}Conversations`);
      return { ok: scrolled, location: 'native', index: nativeIdx };
    }
    showSidebarToast(t.revealNotFound);
    return { ok: false, reason: 'not-found-native' };
  }

  const REVEAL_BTN_CLASS = 'agy-button inline-flex items-center justify-center font-medium transition-colors select-none outline-none cursor-pointer h-7 px-2 shrink-0 rounded-lg bg-transparent text-secondary-foreground hover:text-foreground hover:bg-secondary focus-visible:text-foreground focus-visible:bg-secondary text-xs';

  function ensureEnhancementToolbar() {
    const listEl = document.querySelector('[data-testid="conversation-list-sidebar"]');
    if (!listEl) return null;
    let scrollEl = listEl;
    while (scrollEl?.parentElement && !scrollEl.parentElement.classList.contains('bg-sidebar')) {
      scrollEl = scrollEl.parentElement;
    }
    const sidebarRoot = scrollEl?.parentElement;
    if (!sidebarRoot || !scrollEl) return null;
    let toolbar = document.getElementById(ENHANCEMENT_TOOLBAR_ID);
    if (!toolbar) {
      toolbar = el('div', 'flex shrink-0 flex-col gap-1 px-2 py-1');
      toolbar.id = ENHANCEMENT_TOOLBAR_ID;
      toolbar.setAttribute('data-testid', 'agy-sidebar-enhancement-toolbar');
      const topRow = el('div', 'flex h-7 items-center justify-start gap-1');
      topRow.id = 'agy-enhancement-toolbar-top';
      const tabsRow = el('div', 'grid h-7 grid-cols-3 gap-1 rounded-lg bg-muted/60 p-0.5');
      tabsRow.id = 'agy-inbox-tabs-row';
      toolbar.appendChild(topRow);
      toolbar.appendChild(tabsRow);
    }
    if (toolbar.parentElement !== sidebarRoot || toolbar.nextElementSibling !== scrollEl) {
      sidebarRoot.insertBefore(toolbar, scrollEl);
    }
    return toolbar.querySelector('#agy-enhancement-toolbar-top') || toolbar;
  }

  function closeFilterPopover() {
    document.getElementById(FILTER_POPOVER_ID)?.remove();
  }

  function sidebarUiText() {
    const zh = state.prefs.language !== 'en';
    return zh ? {
      list: '列表', inbox: '收件箱', filter: '筛选', reset: '重置筛选', project: '项目', status: '状态', env: '环境', recent: '最近活跃', hide: '隐藏', all: '全部', today: '24 小时', week: '7 天', local: '本机', cloud: '云端', blocked: 'Blocked', active: 'In Progress', idle: 'Idle', nested: '子会话', settled: '已处理', todo: '待处理', doing: '进行中', done: '已处理',
    } : {
      list: 'List', inbox: 'Inbox', filter: 'Filter', reset: 'Reset filters', project: 'Project', status: 'Status', env: 'Environment', recent: 'Recent', hide: 'Hide', all: 'All', today: '24h', week: '7d', local: 'Local', cloud: 'Cloud', blocked: 'Blocked', active: 'In Progress', idle: 'Idle', nested: 'Nested', settled: 'Settled', todo: 'To do', doing: 'Active', done: 'Done',
    };
  }

  function inboxBucketCounts() {
    const counts = { todo: 0, active: 0, done: 0 };
    const inboxPrefs = getInboxPrefsFromState(state.prefs);
    const convs = applyAgySidebarFilters(state.lastLiveConvs || [], state.prefs.sidebarFilters, inboxPrefs, Date.now());
    for (const c of convs) {
      const cls = classifyInboxConversation(c, inboxPrefs, Date.now());
      if (cls.bucket === 'inbox') counts.todo += 1;
      else if (cls.bucket === 'active') counts.active += 1;
      else if (cls.reason === 'settled') counts.done += 1;
    }
    return counts;
  }

  function smallControlButton(id, label, onClick) {
    const btn = el('button', REVEAL_BTN_CLASS, label);
    btn.id = id;
    btn.type = 'button';
    if (id === 'agy-sidebar-filter-btn') btn.setAttribute('data-testid', 'agy-sidebar-filter');
    btn.style.webkitAppRegion = 'no-drag';
    for (const evName of ['pointerdown', 'mousedown']) btn.addEventListener(evName, ev => ev.stopPropagation());
    btn.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      onClick(btn, ev);
    });
    return btn;
  }

  function syncInboxTabs() {
    const row = document.getElementById('agy-inbox-tabs-row');
    if (!row) return;
    const show = state.prefs.sidebarEnabled !== false && state.prefs.sidebarMode === 'inbox';
    row.style.display = show ? 'grid' : 'none';
    if (!show) return;
    const ui = sidebarUiText();
    const counts = inboxBucketCounts();
    const tabs = [
      ['todo', ui.todo], ['active', ui.doing], ['done', ui.done],
    ];
    const sig = JSON.stringify([state.prefs.inboxTab || 'todo', counts, state.prefs.language]);
    if (row.getAttribute('data-agy-tabs-sig') === sig) return;
    row.setAttribute('data-agy-tabs-sig', sig);
    row.textContent = '';
    for (const [key, label] of tabs) {
      const active = (state.prefs.inboxTab || 'todo') === key;
      const b = el('button', `flex min-w-0 items-center justify-center gap-1 rounded-md px-1 text-[11px] transition-colors ${active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`);
      b.type = 'button';
      b.setAttribute('data-testid', `agy-inbox-tab-${key}`);
      b.appendChild(el('span', 'truncate', label));
      b.appendChild(el('span', 'tabular-nums opacity-70', String(counts[key] || 0)));
      b.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        void updatePrefs({ inboxTab: key });
      });
      row.appendChild(b);
    }
  }

  function currentFilterState() {
    const f = state.prefs.sidebarFilters && typeof state.prefs.sidebarFilters === 'object' ? state.prefs.sidebarFilters : {};
    return {
      projects: Array.isArray(f.projects) ? f.projects : [],
      statuses: Array.isArray(f.statuses) ? f.statuses : [],
      envs: Array.isArray(f.envs) ? f.envs : [],
      recent: f.recent || 'all',
      hideNested: Boolean(f.hideNested),
      hideSettled: Boolean(f.hideSettled),
    };
  }

  function refreshOpenFilterPopover() {
    const btn = document.getElementById('agy-sidebar-filter-btn');
    if (btn && document.getElementById(FILTER_POPOVER_ID)) renderFilterPopover(btn);
  }

  function updateFilterPrefs(patch) {
    void updatePrefs({ sidebarFilters: { ...currentFilterState(), ...patch } }).then(() => refreshOpenFilterPopover());
  }

  function toggleFilterListValue(key, value) {
    const cur = currentFilterState();
    const arr = new Set(cur[key] || []);
    if (arr.has(value)) arr.delete(value);
    else arr.add(value);
    updateFilterPrefs({ [key]: [...arr] });
  }

  function renderFilterPopover(anchor) {
    closeFilterPopover();
    const ui = sidebarUiText();
    const cur = currentFilterState();
    const pop = el('div', 'fixed z-[120] w-64 rounded-xl border bg-popover p-3 text-popover-foreground shadow-xl');
    pop.id = FILTER_POPOVER_ID;
    pop.setAttribute('data-testid', 'agy-sidebar-filter-popover');
    const rect = anchor.getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(rect.right - 256, window.innerWidth - 272))}px`;
    pop.style.top = `${Math.round(rect.bottom + 6)}px`;
    pop.addEventListener('pointerdown', ev => ev.stopPropagation());
    pop.addEventListener('mousedown', ev => ev.stopPropagation());
    pop.addEventListener('click', ev => ev.stopPropagation());
    const section = label => {
      pop.appendChild(el('div', 'mt-2 first:mt-0 text-[11px] font-medium text-muted-foreground', label));
    };
    const checkRow = (label, checked, onClick) => {
      const row = el('button', 'flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs hover:bg-secondary');
      row.type = 'button';
      row.appendChild(el('span', 'w-3 text-center', checked ? '✓' : ''));
      row.appendChild(el('span', 'truncate', label));
      row.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        onClick();
      });
      pop.appendChild(row);
    };
    section(ui.project);
    const projects = new Map();
    for (const p of state.tree?.projects || []) {
      const key = p.key || p.id || p.projectId;
      if (key) projects.set(key, key === '__unassigned__' ? (state.prefs.language === 'en' ? 'Unassigned' : '未分配') : (p.name || p.title || key));
    }
    for (const c of state.lastLiveConvs || []) {
      const key = c.projectKey || c.projectId || c.project;
      if (key && !projects.has(key)) projects.set(key, key === '__unassigned__' ? (state.prefs.language === 'en' ? 'Unassigned' : '未分配') : (c.projectName || key));
    }
    if (!projects.size) checkRow(ui.all, cur.projects.length === 0, () => updateFilterPrefs({ projects: [] }));
    for (const [key, label] of [...projects.entries()].slice(0, 8)) {
      checkRow(String(label).slice(0, 40), cur.projects.includes(key), () => toggleFilterListValue('projects', key));
    }
    section(ui.status);
    for (const [key, label] of [['blocked', ui.blocked], ['in_progress', ui.active], ['idle', ui.idle]]) {
      checkRow(label, cur.statuses.includes(key), () => toggleFilterListValue('statuses', key));
    }
    section(ui.env);
    for (const [key, label] of [['local', ui.local], ['cloud', ui.cloud]]) {
      checkRow(label, cur.envs.includes(key), () => toggleFilterListValue('envs', key));
    }
    section(ui.recent);
    for (const [key, label] of [['all', ui.all], ['today', ui.today], ['7d', ui.week]]) {
      checkRow(label, cur.recent === key, () => updateFilterPrefs({ recent: key }));
    }
    section(ui.hide);
    checkRow(ui.nested, cur.hideNested, () => updateFilterPrefs({ hideNested: !cur.hideNested }));
    checkRow(ui.settled, cur.hideSettled, () => updateFilterPrefs({ hideSettled: !cur.hideSettled }));
    const reset = el('button', 'mt-3 w-full rounded-md bg-secondary px-2 py-1.5 text-xs hover:bg-secondary/80', ui.reset);
    reset.type = 'button';
    reset.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      void updatePrefs({ sidebarFilters: { projects: [], statuses: [], envs: [], recent: 'all', hideNested: false, hideSettled: false } });
      closeFilterPopover();
    });
    pop.appendChild(reset);
    document.body.appendChild(pop);
  }

  function syncCindyControls() {
    const host = ensureEnhancementToolbar();
    const wrapId = 'agy-cindy-mode-controls';
    for (const dup of [...document.querySelectorAll(`#${wrapId}`)].slice(1)) dup.remove();
    for (const dup of [...document.querySelectorAll('#agy-sidebar-filter-btn')].slice(1)) dup.remove();
    let wrap = document.getElementById(wrapId);
    if (!host) return;
    if (state.prefs.sidebarEnabled === false) {
      wrap?.remove();
      document.getElementById('agy-sidebar-filter-btn')?.remove();
      closeFilterPopover();
      syncInboxTabs();
      return;
    }
    const ui = sidebarUiText();
    if (!wrap) {
      wrap = el('span', 'inline-flex h-7 items-center gap-0.5 rounded-lg bg-muted/60 p-0.5');
      wrap.id = wrapId;
      for (const [key, label] of [['list', ui.list], ['inbox', ui.inbox]]) {
        const b = el('button', 'h-6 rounded-md px-2 text-xs', label);
        b.type = 'button';
        b.id = `agy-sidebar-mode-${key}`;
        b.setAttribute('data-testid', `agy-sidebar-mode-${key}`);
        b.setAttribute('data-mode-key', key);
        b.addEventListener('click', ev => {
          ev.preventDefault();
          ev.stopPropagation();
          closeFilterPopover();
          void updatePrefs({ sidebarMode: key, inboxEnabled: true });
        });
        wrap.appendChild(b);
      }
      const filter = smallControlButton('agy-sidebar-filter-btn', '', btn => {
        if (document.getElementById(FILTER_POPOVER_ID)) closeFilterPopover();
        else renderFilterPopover(btn);
      });
      const filterLabel = el('span', '', ui.filter);
      filterLabel.setAttribute('data-filter-label', 'true');
      filter.appendChild(filterLabel);
      wrap.appendChild(filter);
    }
    for (const b of wrap.querySelectorAll('[data-mode-key]')) {
      const active = (state.prefs.sidebarMode || 'list') === b.getAttribute('data-mode-key');
      b.className = `h-6 rounded-md px-2 text-xs ${active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`;
    }
    const filterBtn = wrap.querySelector('#agy-sidebar-filter-btn');
    if (filterBtn) {
      filterBtn.querySelector('[data-filter-label]').textContent = ui.filter;
      const f = currentFilterState();
      const activeCount = f.projects.length + f.statuses.length + f.envs.length + (f.recent !== 'all' ? 1 : 0) + (f.hideNested ? 1 : 0) + (f.hideSettled ? 1 : 0);
      if (filterBtn.getAttribute('data-count') !== String(activeCount)) {
        filterBtn.setAttribute('data-count', String(activeCount));
        filterBtn.querySelector('[data-filter-count]')?.remove();
        if (activeCount) {
          const badge = el('span', 'ml-1 rounded-full bg-primary px-1 text-[10px] text-primary-foreground', String(activeCount));
          badge.setAttribute('data-filter-count', 'true');
          filterBtn.appendChild(badge);
        }
      }
    }
    const enhanceBtn = document.getElementById(ENHANCEMENT_TOGGLE_BTN_ID);
    if (wrap.parentElement !== host) {
      if (enhanceBtn?.nextSibling) host.insertBefore(wrap, enhanceBtn.nextSibling);
      else host.appendChild(wrap);
    } else if (enhanceBtn && wrap.previousElementSibling !== enhanceBtn) {
      host.insertBefore(wrap, enhanceBtn.nextSibling);
    }
    syncInboxTabs();
  }

  function syncEnhancementToggleButton() {
    const host = ensureEnhancementToolbar();
    const existing = document.getElementById(ENHANCEMENT_TOGGLE_BTN_ID);
    if (!host) return;
    const t = getI18n(state.prefs.language);
    const enabled = state.prefs.sidebarEnabled !== false;
    const labelText = enabled ? t.enhancementEnabled : t.enhancementNative;
    const tooltip = enabled ? t.switchToNative : t.switchToEnhanced;
    if (existing) {
      if (existing.className !== REVEAL_BTN_CLASS) existing.className = REVEAL_BTN_CLASS;
      existing.setAttribute('aria-label', tooltip);
      existing.setAttribute('title', tooltip);
      existing.setAttribute('data-agy-enhancement-mode', enabled ? 'enhanced' : 'native');
      const labelNode = existing.querySelector('[data-agy-enhancement-label]');
      if (labelNode && labelNode.textContent !== labelText) labelNode.textContent = labelText;
      if (existing.parentElement !== host) host.insertBefore(existing, host.firstChild);
      return;
    }
    const btn = el('button', REVEAL_BTN_CLASS);
    btn.id = ENHANCEMENT_TOGGLE_BTN_ID;
    btn.type = 'button';
    btn.style.webkitAppRegion = 'no-drag';
    btn.setAttribute('data-testid', 'agy-enhancement-toggle-button');
    btn.setAttribute('data-agy-enhancement-mode', enabled ? 'enhanced' : 'native');
    btn.setAttribute('aria-label', tooltip);
    btn.setAttribute('title', tooltip);
    const labelSpan = el('span', '', labelText);
    labelSpan.setAttribute('data-agy-enhancement-label', 'true');
    btn.appendChild(labelSpan);
    for (const evName of ['pointerdown', 'mousedown']) {
      btn.addEventListener(evName, ev => ev.stopPropagation());
    }
    btn.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
        void updatePrefs({ sidebarEnabled: state.prefs.sidebarEnabled === false });
    });
    host.insertBefore(btn, host.firstChild);
  }

  function syncRevealButton() {
    const activeId = currentChatId();
    const existing = document.getElementById(REVEAL_BTN_ID);
    const host = ensureEnhancementToolbar();
    if (!host) return;
    if (!activeId || state.prefs.sidebarEnabled === false) {
      existing?.remove();
      return;
    }
    const t = getI18n(state.prefs.language);
    if (existing) {
      if (existing.className !== REVEAL_BTN_CLASS) existing.className = REVEAL_BTN_CLASS;
      existing.style.marginLeft = 'auto';
      existing.setAttribute('aria-label', t.revealTooltip);
      existing.setAttribute('title', t.revealTooltip);
      for (const svg of existing.querySelectorAll('svg')) svg.remove();
      let labelNode = existing.querySelector('[data-agy-reveal-label]');
      if (!labelNode) {
        labelNode = el('span', '', t.revealLabel);
        labelNode.setAttribute('data-agy-reveal-label', 'true');
        existing.appendChild(labelNode);
      } else if (labelNode.textContent !== t.revealLabel) {
        labelNode.textContent = t.revealLabel;
      }
      if (existing.parentElement !== host) host.appendChild(existing);
      return;
    }
    const btn = el('button', REVEAL_BTN_CLASS);
    btn.id = REVEAL_BTN_ID;
    btn.type = 'button';
    btn.style.webkitAppRegion = 'no-drag';
    btn.setAttribute('data-testid', 'agy-reveal-in-sidebar-button');
    btn.setAttribute('aria-label', t.revealTooltip);
    btn.setAttribute('title', t.revealTooltip);
    const labelSpan = el('span', '', t.revealLabel);
    labelSpan.setAttribute('data-agy-reveal-label', 'true');
    btn.appendChild(labelSpan);
    for (const evName of ['pointerdown', 'mousedown']) {
      btn.addEventListener(evName, ev => ev.stopPropagation());
    }
    btn.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      void revealActiveConversation();
    });
    host.appendChild(btn);
  }

  window.__agyProjectSidebarReveal = revealActiveConversation;

  const scheduleSync = () => {
    if (syncScheduled) return;
    syncScheduled = true;
    requestAnimationFrame(() => {
      syncScheduled = false;
      ensureNativeListPatched();
      syncOfficialMenus();
      syncRowInboxControls();
      syncEnhancementToggleButton();
      syncCindyControls();
        syncRevealButton();
    });
  };

  const onRouteChange = () => {
    markActiveChatViewed();
    requestReactRefresh();
    requestAnimationFrame(() => {
      syncRowInboxControls();
      syncEnhancementToggleButton();
      syncCindyControls();
        syncRevealButton();
    });
  };

  const mo = new MutationObserver(() => {
    scheduleSync();
  });
  const mutationRoot = document.body || document.documentElement;
  if (mutationRoot) mo.observe(mutationRoot, { childList: true, subtree: true });
  else document.addEventListener('DOMContentLoaded', () => mo.observe(document.body, { childList: true, subtree: true }), { once: true });

  window.addEventListener('popstate', onRouteChange);

  const pollTimer = setInterval(() => void pollTree(false), 4000);
  ensureStyle();
  markActiveChatViewed();
  ensureNativeListPatched();
  syncOfficialMenus();
  syncRowInboxControls();
  syncEnhancementToggleButton();
  syncCindyControls();
  syncRevealButton();
  void pollTree(true);

  window.__agyProjectSidebarDispose = () => {
    state.revealSeq += 1;
    clearInterval(pollTimer);
    clearUndoToast();
    clearRevealFlash();
    mo.disconnect();
    for (const ev of INTERCEPT_EVENTS) {
      window.removeEventListener(ev, onWindowMenuEvent, true);
    }
    window.removeEventListener('popstate', onRouteChange);
    delete window.__agyProjectSidebarReveal;
    document.getElementById(REVEAL_BTN_ID)?.remove();
    document.getElementById(ENHANCEMENT_TOGGLE_BTN_ID)?.remove();
    document.getElementById(ENHANCEMENT_TOOLBAR_ID)?.remove();
    document.getElementById(FILTER_POPOVER_ID)?.remove();
    document.getElementById(MENU_OPT_ID)?.remove();
    document.getElementById(MENU_INBOX_TOGGLE_ID)?.remove();
    document.getElementById(MENU_INBOX_RETIRE_ID)?.remove();
    for (const n of document.querySelectorAll('.agy-inbox-controls, .agy-inbox-badge')) n.remove();
    for (const n of document.querySelectorAll('[data-agy-req-groupby]')) n.removeAttribute('data-agy-req-groupby');
    for (const n of document.querySelectorAll('[data-agy-checked]')) n.removeAttribute('data-agy-checked');
    for (const n of document.querySelectorAll('[data-agy-order]')) n.removeAttribute('data-agy-order');
    for (const n of document.querySelectorAll(`.${MANAGED_GROUP_CLASS}`)) n.classList.remove(MANAGED_GROUP_CLASS);
    document.getElementById(STYLE_ID)?.remove();
    if (patchedFiber && origUMcFn) {
      patchedFiber.type = origUMcFn;
      if (patchedFiber.alternate) patchedFiber.alternate.type = origUMcFn;
      patchedFiber = null;
    }
    state.inboxMetaById.clear();
    state.convById.clear();
    state.nativeAnnotationsCtx = null;
    requestReactRefresh();
    delete window.__agyProjectSidebarInstalled;
  };
};
