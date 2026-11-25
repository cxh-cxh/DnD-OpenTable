// Slice: AI 记忆、计划、玩家回复解析. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/players.md
  function normalizeMemoryKind(value) {
    const raw = String(value == null ? '' : value).trim().toLowerCase();
    if (MEMORY_KINDS.includes(raw)) return raw;
    const aliases = {
      '观察': 'observation',
      '目击': 'observation',
      '关系': 'relationship',
      '承诺': 'promise',
      '答应': 'promise',
      '线索': 'clue',
      '目标': 'goal',
      '情绪': 'emotion',
      '摘要': 'summary',
      '意图': 'intent'
    };
    return aliases[raw] || 'observation';
  }

  function normalizeMemoryConfidence(value) {
    const raw = String(value == null ? '' : value).trim().toLowerCase();
    if (MEMORY_CONFIDENCE.includes(raw)) return raw;
    const aliases = {
      '确定': 'certain',
      '确认': 'certain',
      '可能': 'likely',
      '推测': 'likely',
      '传闻': 'rumor',
      '听说': 'rumor'
    };
    return aliases[raw] || 'certain';
  }

  function normalizeMemoryEntry(raw, fallbackCharacterId) {
    const m = isPlainObject(raw) ? raw : {};
    const text = normalizeItemDescription(m.text || m.memory || m.note, MAX_MEMORY_TEXT);
    if (!text) return null;
    return {
      id: oneLine(m.id, 80) || uid('mem'),
      characterId: oneLine(m.characterId || m.character_id || fallbackCharacterId, 80),
      kind: normalizeMemoryKind(m.kind),
      text,
      importance: clamp(intOr(m.importance, 3), 1, 5),
      confidence: normalizeMemoryConfidence(m.confidence),
      source: ['ai-player', 'dm', 'system', 'contact'].includes(m.source) ? m.source : 'dm',
      session: Math.max(0, intOr(m.session, 0)),
      createdAt: oneLine(m.createdAt || m.created_at, 40) || nowIso()
    };
  }

  function normalizeMemories(raw) {
    const list = Array.isArray(raw) ? raw : [];
    const out = [];
    const ids = new Set();
    for (const value of list) {
      const memory = normalizeMemoryEntry(value);
      if (!memory || !memory.characterId) continue;
      while (ids.has(memory.id)) memory.id = uid('mem');
      ids.add(memory.id);
      out.push(memory);
      if (out.length >= MAX_MEMORIES_PER_CHARACTER * 20) break;
    }
    return out;
  }

  function normalizePlan(raw, fallbackId) {
    const p = isPlainObject(raw) ? raw : {};
    const characterId = oneLine(p.characterId || p.character_id || p.id || fallbackId, 80);
    const goal = truncate(String(p.goal || ''), 600);
    const next = truncate(String(p.next || p.nextAction || ''), 600);
    const risks = truncate(String(p.risks || p.risk || p.fallback || ''), 600);
    if (!characterId || (!goal && !next)) return null;
    const status = ['active', 'done', 'blocked'].includes(p.status) ? p.status : 'active';
    return {
      characterId,
      threadId: oneLine(p.threadId || p.thread_id, 80),
      goal,
      next,
      risks,
      status,
      updatedAt: oneLine(p.updatedAt, 40) || nowIso()
    };
  }

  function normalizePlans(raw) {
    const out = {};
    const entries = Array.isArray(raw) ? raw.map((p) => [p?.characterId, p]) : Object.entries(isPlainObject(raw) ? raw : {});
    for (const [key, value] of entries) {
      const plan = normalizePlan(value, key);
      if (!plan) continue;
      out[plan.characterId] = plan;
      if (Object.keys(out).length >= MAX_PLANS) break;
    }
    return out;
  }

  function planFor(game, characterId) {
    const id = oneLine(characterId, 80);
    return id ? (game.plans?.[id] || null) : null;
  }

  function plansForThread(game, threadId) {
    const tid = oneLine(threadId, 80);
    return Object.values(game.plans || {})
      .filter((plan) => plan && (!tid || !plan.threadId || plan.threadId === tid))
      .sort((a, b) => String(a.characterId).localeCompare(String(b.characterId)));
  }

  function parsePlayerReply(text, options) {
    const raw = String(text == null ? '' : text).trim();
    const mode = options?.mode || '';
    const labels = {};
    const re = /(^|[^A-Za-z])(SAY|DO|INTENT|PLAN|MOVE|ACTION|BONUS|CHOICE|REASON|TARGET)\s*[:：]\s*/gi;
    const matches = [];
    let match;
    while ((match = re.exec(raw))) {
      matches.push({ label: match[2].toUpperCase(), start: match.index + match[1].length, valueStart: re.lastIndex });
    }
    for (let i = 0; i < matches.length; i++) {
      const current = matches[i];
      const next = matches[i + 1];
      let value = raw.slice(current.valueStart, next ? next.start : raw.length).trim();
      value = value.replace(/[\s*]+$/, '').trim();
      if (!value) continue;
      labels[current.label] = labels[current.label] ? `${labels[current.label]}\n${value}` : value;
    }
    const intentText = [labels.INTENT, labels.PLAN].filter(Boolean).join('\n');
    if (mode === 'decision' && (labels.CHOICE || labels.REASON)) {
      const parts = [];
      if (labels.CHOICE) parts.push(`**CHOICE**\n${labels.CHOICE}`);
      if (labels.REASON) parts.push(`**REASON**\n${labels.REASON}`);
      return { mode, choice: labels.CHOICE || '', reason: labels.REASON || '', target: labels.TARGET || '', display: parts.join('\n\n'), dm: raw };
    }
    const doParts = [];
    if (labels.DO) doParts.push(labels.DO);
    if (labels.MOVE) doParts.push(`MOVE: ${labels.MOVE}`);
    if (labels.ACTION) doParts.push(`ACTION: ${labels.ACTION}`);
    if (labels.BONUS && labels.BONUS.toLowerCase() !== 'none') doParts.push(`BONUS: ${labels.BONUS}`);
    const doText = doParts.join('\n');
    if (!labels.SAY && !doText && !intentText) {
      return { mode, say: '', do: '', intent: '', target: labels.TARGET || '', display: raw, dm: raw };
    }
    const parts = [];
    if (labels.SAY) parts.push(`**SAY**\n${labels.SAY}`);
    if (doText) parts.push(`**DO**\n${doText}`);
    return {
      mode,
      say: labels.SAY || '',
      do: doText,
      intent: intentText,
      target: labels.TARGET || '',
      display: parts.length ? parts.join('\n\n') : raw,
      dm: raw
    };
  }

  function parsePlayerMemory(text, options) {
    const raw = String(text == null ? '' : text);
    const block = extractTag(raw, 'memory_json');
    if (!block) return { text: raw.trim(), entries: [] };
    let data;
    try {
      data = JSON.parse(stripJsonFences(block));
    } catch {
      return { text: raw.replace(/<memory_json>[\s\S]*?<\/memory_json>/i, '').trim(), entries: [] };
    }
    const list = Array.isArray(data)
      ? data
      : (Array.isArray(data?.memories) ? data.memories : Array.isArray(data?.entries) ? data.entries : []);
    const session = Math.max(0, intOr(options?.session, 0));
    const characterId = oneLine(options?.characterId, 80);
    const entries = list.slice(0, 3)
      .map((entry) => normalizeMemoryEntry({ ...entry, source: 'ai-player', session, createdAt: nowIso() }, characterId))
      .filter(Boolean);
    const cleaned = raw.replace(/<memory_json>[\s\S]*?<\/memory_json>/i, '').trim();
    return { text: cleaned, entries };
  }

  function parsePlayerPlan(text, options) {
    const raw = String(text == null ? '' : text);
    const block = extractTag(raw, 'plan_json');
    if (!block) return { text: raw.trim(), plan: null };
    let data;
    try {
      data = JSON.parse(stripJsonFences(block));
    } catch {
      return { text: raw.replace(/<plan_json>[\s\S]*?<\/plan_json>/i, '').trim(), plan: null };
    }
    const plan = normalizePlan({
      ...(isPlainObject(data) ? data : {}),
      characterId: oneLine(options?.characterId, 80),
      threadId: oneLine(options?.threadId, 80),
      updatedAt: nowIso()
    });
    return {
      text: raw.replace(/<plan_json>[\s\S]*?<\/plan_json>/i, '').trim(),
      plan
    };
  }

  function memoryLine(memory) {
    return `- [${MEMORY_KIND_LABELS[memory.kind] || memory.kind}][重要度${memory.importance}][${MEMORY_CONFIDENCE_LABELS[memory.confidence] || memory.confidence}] ${memory.text}`;
  }
