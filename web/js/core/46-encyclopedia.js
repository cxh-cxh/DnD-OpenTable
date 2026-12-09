// Slice: 战役百科词条、类别与检索. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const ENCYCLOPEDIA_CATEGORIES = ['地点', '组织', '宗教', '习俗', '历史', '人物', '事件', '物品', '其他'];
  const ENCYCLOPEDIA_MAX_ENTRIES = 500;
  const ENCYCLOPEDIA_MAX_TERM = 60;
  const ENCYCLOPEDIA_MAX_DESCRIPTION = 1200;
  const ENCYCLOPEDIA_MAX_ALIASES = 6;
  const ENCYCLOPEDIA_MAX_ALIAS = 60;
  const ENCYCLOPEDIA_CATEGORY_ALIASES = {
    '城市': '地点',
    '地区': '地点',
    '区域': '地点',
    place: '地点',
    location: '地点',
    '帮派': '组织',
    '公会': '组织',
    '团体': '组织',
    faction: '组织',
    organization: '组织',
    '教会': '宗教',
    '信仰': '宗教',
    religion: '宗教',
    '传统': '习俗',
    '文化': '习俗',
    custom: '习俗',
    history: '历史',
    npc: '人物',
    person: '人物',
    '封印': '事件',
    '现象': '事件',
    seal: '事件',
    event: '事件',
    '器物': '物品',
    artifact: '物品',
    item: '物品'
  };
  const ENCYCLOPEDIA_TERM_PUNCTUATION = /[《》「」『』“”"'‘’·・,，。.!！?？:：;；、()（）\[\]【】]/g;

  function normalizeEncyclopediaCategory(value) {
    const raw = oneLine(value, 40);
    if (ENCYCLOPEDIA_CATEGORIES.includes(raw)) return raw;
    if (!raw) return '其他';
    return ENCYCLOPEDIA_CATEGORY_ALIASES[raw.toLowerCase()] || '其他';
  }

  function normalizeEncyclopediaTerm(value) {
    return String(value == null ? '' : value)
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .replace(ENCYCLOPEDIA_TERM_PUNCTUATION, '')
      .replace(/\s+/g, '');
  }

  function normalizeEncyclopediaAliases(raw, term) {
    const termKey = normalizeEncyclopediaTerm(term);
    const seen = new Set(termKey ? [termKey] : []);
    const out = [];
    for (const alias of uniqueStrings(raw, ENCYCLOPEDIA_MAX_ALIASES * 4, ENCYCLOPEDIA_MAX_ALIAS)) {
      const key = normalizeEncyclopediaTerm(alias);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(alias);
      if (out.length >= ENCYCLOPEDIA_MAX_ALIASES) break;
    }
    return out;
  }

  function normalizeEncyclopediaEntry(raw) {
    if (!isPlainObject(raw)) return null;
    const term = oneLine(raw.term, ENCYCLOPEDIA_MAX_TERM);
    if (!term) return null;
    const description = String(raw.description == null ? '' : raw.description)
      .replace(/\u0000/g, '')
      .trim();
    if (!description) return null;
    const createdAt = oneLine(raw.createdAt, 40) || nowIso();
    const requestedId = oneLine(raw.id, 80);
    return {
      id: slugify(requestedId || term),
      term,
      category: normalizeEncyclopediaCategory(raw.category),
      description: truncate(description, ENCYCLOPEDIA_MAX_DESCRIPTION),
      aliases: normalizeEncyclopediaAliases(raw.aliases, term),
      createdAt,
      updatedAt: oneLine(raw.updatedAt, 40) || createdAt,
      threadId: oneLine(raw.threadId, 80)
    };
  }

  // A colliding explicit id always gets a numeric suffix. The collision is
  // possible for legacy/imported data and must not silently drop an entry.
  function nextEncyclopediaId(id, usedIds) {
    if (!usedIds.has(id)) return id;
    let n = 2;
    while (usedIds.has(`${id}-${n}`)) n += 1;
    return `${id}-${n}`;
  }

  function normalizeEncyclopedia(raw) {
    const out = [];
    const seenKeys = new Set();
    const usedIds = new Set();
    for (const value of Array.isArray(raw) ? raw : []) {
      if (out.length >= ENCYCLOPEDIA_MAX_ENTRIES) break;
      const entry = normalizeEncyclopediaEntry(value);
      if (!entry) continue;
      const keys = [entry.term, ...entry.aliases]
        .map(normalizeEncyclopediaTerm)
        .filter(Boolean);
      if (keys.some((key) => seenKeys.has(key))) continue;
      entry.id = nextEncyclopediaId(entry.id, usedIds);
      for (const key of keys) seenKeys.add(key);
      usedIds.add(entry.id);
      out.push(entry);
    }
    return out;
  }

  function compareEncyclopediaEntries(a, b) {
    const aUpdated = String(a?.updatedAt || '');
    const bUpdated = String(b?.updatedAt || '');
    if (aUpdated !== bUpdated) return aUpdated < bUpdated ? 1 : -1;
    const aTerm = String(a?.term || '');
    const bTerm = String(b?.term || '');
    if (aTerm === bTerm) return 0;
    return aTerm < bTerm ? -1 : 1;
  }

  function encyclopediaEntries(game) {
    const entries = Array.isArray(game?.state?.encyclopedia) ? game.state.encyclopedia : [];
    return entries
      .filter(isPlainObject)
      .map((entry) => ({ ...entry, aliases: Array.isArray(entry.aliases) ? [...entry.aliases] : [] }))
      .sort(compareEncyclopediaEntries);
  }

  function encyclopediaEntryById(game, id) {
    const key = oneLine(id, 80);
    if (!key) return null;
    return (Array.isArray(game?.state?.encyclopedia) ? game.state.encyclopedia : [])
      .find((entry) => isPlainObject(entry) && entry.id === key) || null;
  }

  function encyclopediaFind(game, term) {
    const key = normalizeEncyclopediaTerm(term);
    if (!key) return null;
    return (Array.isArray(game?.state?.encyclopedia) ? game.state.encyclopedia : [])
      .find((entry) => {
        if (!isPlainObject(entry)) return false;
        if (normalizeEncyclopediaTerm(entry.term) === key) return true;
        return (Array.isArray(entry.aliases) ? entry.aliases : [])
          .some((alias) => normalizeEncyclopediaTerm(alias) === key);
      }) || null;
  }

  function encyclopediaSearch(game, options) {
    const opts = options || {};
    const query = oneLine(opts.query, 200).toLowerCase();
    const queryKey = normalizeEncyclopediaTerm(opts.query);
    const category = oneLine(opts.category, 40);
    const limit = clamp(intOr(opts.limit, 200), 1, ENCYCLOPEDIA_MAX_ENTRIES);
    const matches = encyclopediaEntries(game).filter((entry) => {
      if (category && entry.category !== category) return false;
      if (!query) return true;
      const haystack = [entry.term, entry.category, entry.description, ...(entry.aliases || [])]
        .join('\n')
        .toLowerCase();
      if (haystack.includes(query)) return true;
      if (!queryKey) return false;
      return [entry.term, ...(entry.aliases || [])]
        .map(normalizeEncyclopediaTerm)
        .some((key) => key.includes(queryKey));
    });
    return matches.slice(0, limit);
  }

  function encyclopediaThreadId(game, ctx) {
    return oneLine(ctx?.threadId, 80)
      || activeThread(game)?.id
      || game.state.activeThreadId
      || 'main';
  }

  function encyclopediaAdd(game, args, ctx) {
    const term = oneLine(args.term, ENCYCLOPEDIA_MAX_TERM);
    if (!term) throw new Error('encyclopedia add requires term');
    const description = String(args.description == null ? '' : args.description).replace(/\u0000/g, '').trim();
    if (!description) throw new Error('encyclopedia add requires description');

    const existing = encyclopediaFind(game, term);
    if (existing) {
      return toolResult(
        true,
        `百科条目已存在：${existing.term} [${existing.category}] (${existing.id})\n${oneLine(existing.description, 400)}\n如需修改，用 action:"update"。`,
        { duplicate: true, entry: existing }
      );
    }

    for (const alias of uniqueStrings(args.aliases, ENCYCLOPEDIA_MAX_ALIASES * 4, ENCYCLOPEDIA_MAX_ALIAS)) {
      const hit = encyclopediaFind(game, alias);
      if (hit) throw new Error(`encyclopedia alias "${alias}" already belongs to ${hit.term}`);
    }

    if (!Array.isArray(game.state.encyclopedia)) game.state.encyclopedia = [];
    if (game.state.encyclopedia.length >= ENCYCLOPEDIA_MAX_ENTRIES) {
      throw new Error('encyclopedia is full (500 entries); update or reuse existing entries');
    }

    const threadId = encyclopediaThreadId(game, ctx);
    const entry = normalizeEncyclopediaEntry({
      term,
      category: args.category,
      description,
      aliases: args.aliases,
      threadId
    });
    const usedIds = new Set(game.state.encyclopedia.map((item) => item.id));
    entry.id = nextEncyclopediaId(entry.id, usedIds);
    game.state.encyclopedia.push(entry);
    touchGame(game);

    pushChat(game, {
      role: 'encyclopedia',
      author: 'dm',
      threadId,
      text: '百科全书已添加条目：' + entry.term,
      witnesses: null,
      meta: { entryId: entry.id, term: entry.term, category: entry.category, event: 'added', includeInHistory: false }
    });

    return toolResult(true, `encyclopedia added: ${entry.term} [${entry.category}] (${entry.id})`, { entry });
  }

  function encyclopediaUpdate(game, args) {
    const term = oneLine(args.term, ENCYCLOPEDIA_MAX_TERM);
    const entry = encyclopediaFind(game, term);
    if (!entry) throw new Error(`encyclopedia entry not found: ${term}`);
    const hasDescription = args.description !== undefined && args.description !== null;
    const hasCategory = args.category !== undefined && args.category !== null;
    const hasAliases = args.aliases !== undefined && args.aliases !== null;
    if (!hasDescription && !hasCategory && !hasAliases) {
      throw new Error('encyclopedia update requires description, category or aliases');
    }

    if (hasAliases) {
      for (const alias of uniqueStrings(args.aliases, ENCYCLOPEDIA_MAX_ALIASES * 4, ENCYCLOPEDIA_MAX_ALIAS)) {
        const hit = encyclopediaFind(game, alias);
        if (hit && hit.id !== entry.id) {
          throw new Error(`encyclopedia alias "${alias}" already belongs to ${hit.term}`);
        }
      }
    }

    if (hasDescription) {
      const description = String(args.description == null ? '' : args.description).replace(/\u0000/g, '').trim();
      if (!description) throw new Error('encyclopedia update description cannot be empty');
      entry.description = truncate(description, ENCYCLOPEDIA_MAX_DESCRIPTION);
    }
    if (hasCategory) entry.category = normalizeEncyclopediaCategory(args.category);
    if (hasAliases) entry.aliases = normalizeEncyclopediaAliases(args.aliases, entry.term);
    entry.updatedAt = nowIso();
    touchGame(game);
    return toolResult(true, `encyclopedia updated: ${entry.term} [${entry.category}] (${entry.id})`, { entry });
  }

  function encyclopediaSearchTool(game, args) {
    const term = oneLine(args.term, ENCYCLOPEDIA_MAX_TERM);
    const category = oneLine(args.category, 40);
    const limit = term ? 20 : 50;
    const matches = encyclopediaSearch(game, { query: term, category, limit });
    if (!matches.length) {
      return toolResult(true, term ? `no encyclopedia entries for "${term}"` : 'no encyclopedia entries');
    }
    const lines = term
      ? matches.map((entry) => `- ${entry.term} [${entry.category}] (${entry.id}) — ${oneLine(entry.description, 160)}`)
      : matches.map((entry) => `- ${entry.term} [${entry.category}] (${entry.id})`);
    return toolResult(true, lines.join('\n'));
  }

  function toolEncyclopedia(game, args, ctx) {
    const action = String(args.action || '');
    if (action === 'add') return encyclopediaAdd(game, args, ctx);
    if (action === 'search') return encyclopediaSearchTool(game, args);
    if (action === 'update') return encyclopediaUpdate(game, args);
    throw new Error(`unknown encyclopedia action: ${action}`);
  }
