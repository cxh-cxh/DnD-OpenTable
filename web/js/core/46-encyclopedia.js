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
  const ENCYCLOPEDIA_ARCHIVIST_PROMPT = __PROMPT_ENCYCLOPEDIA_ARCHIVIST__;
  const ENCYCLOPEDIA_WRITER_PROMPT = __PROMPT_ENCYCLOPEDIA_WRITER__;
  const ENCYCLOPEDIA_ARCHIVIST_MAX_TERMS = 10;
  const ENCYCLOPEDIA_ARCHIVIST_MAX_CANDIDATES = 10;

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

  // Model replies may wrap the array in Markdown fences or surrounding prose.
  // Scan brackets while respecting JSON strings, then let JSON.parse reject junk.
  function firstEncyclopediaJsonArray(text) {
    const raw = String(text == null ? '' : text);
    const start = raw.indexOf('[');
    if (start < 0) return '';
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < raw.length; i += 1) {
      const ch = raw[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '[') depth += 1;
      else if (ch === ']') {
        depth -= 1;
        if (depth === 0) return raw.slice(start, i + 1);
      }
    }
    return '';
  }

  function parseEncyclopediaArchivistReply(text) {
    const json = firstEncyclopediaJsonArray(text);
    if (!json) return [];
    let parsed;
    try {
      parsed = JSON.parse(json);
    } catch {
      return [];
    }
    if (!Array.isArray(parsed)) return [];
    const out = [];
    const seen = new Set();
    for (const value of parsed) {
      if (typeof value !== 'string') continue;
      const term = oneLine(value, ENCYCLOPEDIA_MAX_TERM);
      const key = normalizeEncyclopediaTerm(term);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(term);
      if (out.length >= ENCYCLOPEDIA_ARCHIVIST_MAX_TERMS) break;
    }
    return out;
  }

  // Active and offstage characters are already in the world; they must never
  // become encyclopedia concepts, even when the archivist mistakes a name for
  // a place or faction.
  function encyclopediaCharacterTermKeys(game) {
    const keys = new Set();
    const addKey = (value) => {
      const key = normalizeEncyclopediaTerm(value);
      if (key) keys.add(key);
    };
    for (const [id, ch] of Object.entries(game?.characters || {})) {
      addKey(id);
      addKey(ch?.id);
      addKey(ch?.name);
    }
    for (const record of Object.values(game?.offstageCharacters || {})) {
      const ch = isPlainObject(record) ? record.character : record;
      addKey(ch?.id);
      addKey(ch?.name);
    }
    return keys;
  }

  function prepareEncyclopediaArchivistCandidates(terms, game) {
    const characterKeys = encyclopediaCharacterTermKeys(game);
    const seen = new Set();
    const candidates = [];
    for (const value of Array.isArray(terms) ? terms : []) {
      if (candidates.length >= ENCYCLOPEDIA_ARCHIVIST_MAX_TERMS) break;
      const term = oneLine(value, ENCYCLOPEDIA_MAX_TERM);
      const key = normalizeEncyclopediaTerm(term);
      if (!key || seen.has(key) || characterKeys.has(key)) continue;
      seen.add(key);
      const matches = encyclopediaSearch(game, { query: term, limit: 3 }).map((entry) => ({
        id: entry.id,
        term: entry.term,
        category: entry.category,
        aliases: Array.isArray(entry.aliases) ? [...entry.aliases] : [],
        summary: oneLine(entry.description, 120)
      }));
      const possibleDuplicate = key.length >= 2 && matches.some((match) => (
        [match.term, ...(match.aliases || [])].some((alias) => {
          const aliasKey = normalizeEncyclopediaTerm(alias);
          if (aliasKey.length < 2) return false;
          return key.includes(aliasKey) || aliasKey.includes(key);
        })
      ));
      candidates.push({ term, matches, possibleDuplicate });
    }
    return candidates.slice(0, ENCYCLOPEDIA_ARCHIVIST_MAX_CANDIDATES);
  }

  function buildEncyclopediaWriterContext(game, options) {
    const opts = options || {};
    const files = contentFiles(opts.content);
    const campaign = game?.state?.campaign || {};
    const scenario = isPlainObject(game?.scenario) ? game.scenario : {};
    const lines = [];
    const section = (title) => {
      if (lines.length) lines.push('');
      lines.push(`# ${title}`);
    };

    section('战役');
    if (campaign.name) lines.push(`名称：${oneLine(campaign.name, 120)}`);
    if (campaign.premise) lines.push(`前提：${oneLine(campaign.premise, 300)}`);

    section('剧本');
    if (scenario.title) lines.push(`标题：${oneLine(scenario.title, 120)}`);
    const scenarioSummary = scenario.premise || scenario.summary;
    if (scenarioSummary) lines.push(`摘要：${oneLine(scenarioSummary, 600)}`);
    const screen = files['dm/screen.md'];
    if (screen) lines.push('', '## DM Screen', truncate(String(screen), 1200));
    const adventure = files['dm/adventure.md'];
    if (adventure) lines.push('', '## 冒险', truncate(String(adventure), 800));

    section('世界状态');
    lines.push(worldLine(game.state));
    const card = worldCampaignCardText(game, { maxChars: 1200 });
    if (card) lines.push('', card);
    if (game?.worldBrief?.text) lines.push('', `世界简报：${oneLine(game.worldBrief.text, 600)}`);

    section('候选');
    for (const candidate of Array.isArray(opts.candidates) ? opts.candidates : []) {
      const term = oneLine(candidate?.term, ENCYCLOPEDIA_MAX_TERM);
      if (!term) continue;
      lines.push(`- ${term}`);
      for (const match of Array.isArray(candidate.matches) ? candidate.matches : []) {
        const aliases = (Array.isArray(match.aliases) ? match.aliases : []).filter(Boolean).join('、') || '无别名';
        lines.push(`  - ${oneLine(match.term, ENCYCLOPEDIA_MAX_TERM)} [${normalizeEncyclopediaCategory(match.category)}] ${aliases} — ${oneLine(match.summary, 160)}`);
      }
    }

    section('本回合叙事');
    const narration = truncate(String(opts.narration == null ? '' : opts.narration).trim(), 2000);
    if (narration) lines.push(narration);

    let out = lines.join('\n').trim();
    const maxChars = intOr(opts.maxChars, 0);
    if (maxChars > 0) out = truncate(out, maxChars);
    return out;
  }

  function parseEncyclopediaWriterReply(text) {
    const json = firstEncyclopediaJsonArray(text);
    if (!json) return [];
    let parsed;
    try {
      parsed = JSON.parse(json);
    } catch {
      return [];
    }
    if (!Array.isArray(parsed)) return [];
    const out = [];
    const seen = new Set();
    for (const value of parsed) {
      if (!isPlainObject(value)) continue;
      const term = oneLine(value.term, ENCYCLOPEDIA_MAX_TERM);
      const key = normalizeEncyclopediaTerm(term);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push({
        term,
        category: normalizeEncyclopediaCategory(value.category),
        description: truncate(String(value.description == null ? '' : value.description).replace(/\u0000/g, '').trim(), ENCYCLOPEDIA_MAX_DESCRIPTION)
      });
      if (out.length >= ENCYCLOPEDIA_ARCHIVIST_MAX_CANDIDATES) break;
    }
    return out;
  }

  function encyclopediaWriterToolAllowed(name, args) {
    const tool = oneLine(name, 80);
    const a = isPlainObject(args) ? args : {};
    if (tool === 'world_lookup') return true;
    if (tool === 'world_read') {
      if (String(a.mode || '') === 'full') return false;
      if (a.line_count == null || a.line_count === '') return true;
      return intOr(a.line_count, Infinity) <= 80;
    }
    if (tool === 'world_search') {
      if (a.limit == null || a.limit === '') return true;
      return intOr(a.limit, Infinity) <= 5;
    }
    if (tool === 'get_state') {
      const path = oneLine(a.path, 200);
      if (!path) return false;
      const head = path.split('.')[0];
      return head === 'world' || head === 'flags' || head === 'clocks';
    }
    if (tool === 'encyclopedia') {
      return ['search', 'add', 'update'].includes(String(a.action || ''));
    }
    return false;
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
