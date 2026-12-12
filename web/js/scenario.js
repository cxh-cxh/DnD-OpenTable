/*
 * DnD Open Table — scenario packages.
 * MIT License. No dependencies.
 *
 * A scenario is a self-contained, character-free adventure package. It owns
 * the campaign premise, opening scene, DM-only notes, handouts and initial
 * world state. The scenario expert agent writes/adapts these packages; the DM
 * consumes them as content files.
 *
 * Storage:
 *   - scenarios live in IndexedDB (localStorage fallback) in browser mode, or
 *     in library/scenarios/<id>/ when served by server.mjs.
 *   - every scenario is self-contained: all files are stored inline.
 *
 * Security: scenario files may only live under dm/ or players/. They cannot
 * reference config/, API keys, or arbitrary URLs. The scenario agent only
 * receives prompts and the material the user explicitly provides.
 */
(function (global) {
  'use strict';

  const DnD = global.DnD || (global.DnD = {});

  const FORMAT = 'dnd-open-scenario';
  const VERSION = 1;
  const DB_NAME = 'dnd-open-scenarios';
  const DB_VERSION = 1;
  const STORE = 'scenarios';
  const LS_KEY = 'dnd-open.scenarios.v1';
  const FILE_KIND = 'scenarios';
  const FILE_ROOT = 'library/scenarios';
  const MAX_FILES = 48;
  const MAX_FILE_CHARS = 200000;
  const MAX_TOTAL_CHARS = 500000;
  const MAX_SOURCE_CHARS = 150000;
  const MAX_WORLD_SEED_PER_KIND = 30;
  const MAX_WORLD_SEED_TOTAL = 120;
  const MAX_WORLD_SEED_BODY = 8000;
  const DEFAULT_SCENARIO_CONTEXT_BUDGET_TOKENS = 96000;

  // sessionPlan schema limits (design 5.1).
  const SESSION_PLAN_MAX = 50;
  const SESSION_PLAN_FIELD_MAX = 50;
  const KEY_ENEMY_MAX_COUNT = 24;
  const KEY_ENEMY_MAX_ATTACKS = 12;
  const ENEMY_ROLES = ['minion', 'standard', 'elite', 'boss'];
  const CHECK_TYPES = ['check', 'save'];
  const FALLBACK_XP_KEYS = [
    'none', 'flavor', 'dialogue_minor', 'dialogue_key', 'investigation',
    'confrontation', 'combat_minor', 'combat_major', 'side_quest_event', 'main_quest_event'
  ];
  const FALLBACK_DC_KEYS = ['very_easy', 'easy', 'medium', 'hard', 'very_hard'];

  const engine = DnD.createLibraryEngine({
    kind: FILE_KIND,
    fileRoot: FILE_ROOT,
    label: '剧本库',
    normalize,
    store: {
      dbName: DB_NAME,
      dbVersion: DB_VERSION,
      storeName: STORE,
      lsKey: LS_KEY,
      lsFormat: 'dnd-open-scenario-library',
      lsField: 'scenarios',
      version: VERSION
    },
    getMode: () => DnD.ApiConfig?.info?.().mode,
    getFileLibrary: () => DnD.FileLibrary
  });
  const state = engine.state;

  /* ------------------------------------------------------------------ */
  /* Helpers                                                            */
  /* ------------------------------------------------------------------ */

  const str = DnD.str;
  const oneLine = DnD.oneLine;
  const uniqueStrings = DnD.uniqueStrings;
  const numOr = (value, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };

  // The server treats the filename stem as the canonical id (design 5.2):
  // `^[a-z0-9][a-z0-9._-]{0,120}$`, minus Windows-reserved device names.
  const SERVER_ID = /^[a-z0-9][a-z0-9._-]{0,120}$/;
  const MAX_ID = 121;
  const RESERVED_IDS = new Set([
    'init', 'con', 'prn', 'aux', 'nul',
    'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
    'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9'
  ]);

  function stableId(value) {
    const text = str(value, 200).trim();
    // Windows reserves the device name regardless of extension, so match the
    // server: compare only the stem before the first dot.
    return SERVER_ID.test(text) && !RESERVED_IDS.has(text.split('.')[0]) ? text : '';
  }

  function scenarioId(value) {
    const stable = stableId(value);
    if (stable) return stable;
    const slug = DnD.slugify(str(value, 120));
    if (!slug) return `scenario-${Date.now().toString(36)}`;
    return RESERVED_IDS.has(slug.toLowerCase()) ? `id-${slug}` : slug;
  }

  function safeUrl(value) {
    try {
      const url = new URL(str(value, 1000));
      return /^https?:$/.test(url.protocol) ? url.toString() : '';
    } catch {
      return '';
    }
  }

  function safePath(path) {
    let p;
    try {
      p = DnD.normalizeContentPath(path);
    } catch {
      return '';
    }
    if (!/^(dm|players)\//.test(p)) return '';
    if (!/\.(md|txt)$/i.test(p)) return '';
    const parts = p.split('/');
    if (parts.some((part) => ['__proto__', 'prototype', 'constructor'].includes(part.toLowerCase()))) return '';
    return p;
  }

  function normalizeFiles(raw) {
    const files = {};
    let total = 0;
    let count = 0;
    for (const [rawPath, rawBody] of Object.entries(raw || {})) {
      if (count >= MAX_FILES) break;
      const path = safePath(rawPath);
      if (!path || typeof rawBody !== 'string') continue;
      const body = rawBody.replace(/^\uFEFF/, '').replace(/\u0000/g, '');
      if (!body.trim()) continue;
      const clipped = body.slice(0, MAX_FILE_CHARS);
      if (total + clipped.length > MAX_TOTAL_CHARS) continue;
      files[path] = clipped;
      total += clipped.length;
      count++;
    }
    return files;
  }

  function normalizeStartItemRecipients(value) {
    return value === 'all' ? 'all' : 'human';
  }

  function normalizeStart(raw) {
    const s = raw || {};
    return {
      currentLocation: oneLine(s.currentLocation || s.location, 160) || 'The Crossroads',
      region: oneLine(s.region, 200),
      inWorldDate: oneLine(s.inWorldDate || s.date, 100) || '1st of Spring, 1147',
      timeOfDay: oneLine(s.timeOfDay || s.time, 60) || 'morning',
      weather: oneLine(s.weather, 100) || 'clear',
      sessionTitle: oneLine(s.sessionTitle || s.title, 160) || 'Session 1',
      opening: str(s.opening, 8000),
      items: DnD.normalizeInventory(Array.isArray(s.items) ? s.items : []),
      itemRecipients: normalizeStartItemRecipients(s.itemRecipients || s.itemsTo)
    };
  }

  function normalizeQuest(raw, index) {
    const q = raw || {};
    const title = oneLine(q.title, 160) || `Quest ${index + 1}`;
    return {
      id: DnD.slugify(oneLine(q.id || title, 120)) || `quest-${index + 1}`,
      title,
      status: ['active', 'completed', 'failed'].includes(q.status) ? q.status : 'active',
      category: ['main', 'side'].includes(q.category) ? q.category : '',
      giver: oneLine(q.giver, 120),
      objective: str(q.objective, 2000),
      reward: oneLine(q.reward, 500),
      notes: str(q.notes, 2000),
      xp: Math.max(0, DnD.intOr(q.xp, 0)),
      xpScope: DnD.XP_SCOPES.includes(q.xpScope) ? q.xpScope : 'party',
      sessions: uniqueStrings(q.sessions, 12, 80)
    };
  }

  function normalizeNpc(raw, index) {
    const n = raw || {};
    const name = oneLine(n.name, 160) || `NPC ${index + 1}`;
    return {
      id: DnD.slugify(oneLine(n.id || name, 120)) || `npc-${index + 1}`,
      name,
      attitude: oneLine(n.attitude, 80) || 'neutral',
      location: oneLine(n.location, 160),
      notes: str(n.notes, 3000)
    };
  }

  function normalizeClocks(raw) {
    const out = {};
    for (const [rawName, rawClock] of Object.entries(raw || {})) {
      const name = DnD.slugify(oneLine(rawName, 80));
      if (!name) continue;
      const clock = rawClock || {};
      const max = DnD.clamp(DnD.intOr(clock.max, 6), 1, 24);
      out[name] = {
        value: DnD.clamp(DnD.intOr(clock.value, 0), 0, max),
        max,
        label: oneLine(clock.label || rawName, 160)
      };
      if (Object.keys(out).length >= 20) break;
    }
    return out;
  }

  function normalizeSeed(raw) {
    const s = raw || {};
    return {
      quests: (Array.isArray(s.quests) ? s.quests : []).slice(0, 30).map(normalizeQuest),
      npcs: (Array.isArray(s.npcs) ? s.npcs : []).slice(0, 60).map(normalizeNpc),
      books: DnD.normalizeBooks(s.books).slice(0, 60),
      clocks: normalizeClocks(s.clocks),
      flags: DnD.isPlainObject(s.flags) ? DnD.deepClone(s.flags) : {},
      dmNotes: str(s.dmNotes, 12000)
    };
  }

  const WORLD_SEED_KINDS = [
    ['locations', 'location'],
    ['routes', 'route'],
    ['npcs', 'npc'],
    ['factions', 'faction'],
    ['books', 'book'],
    ['lore', 'lore'],
    ['handouts', 'handout'],
    ['items', 'item']
  ];

  function normalizeWorldSeedEntity(raw, index, kind) {
    const e = raw || {};
    const title = oneLine(e.title || e.name, 160) || `${kind} ${index + 1}`;
    const id = DnD.slugify(oneLine(e.id || title, 120)) || `${kind}-${index + 1}`;
    return {
      id,
      kind,
      title,
      summary: oneLine(e.summary || e.description, 500),
      aliases: uniqueStrings(e.aliases, 20, 80),
      body: str(e.body, MAX_WORLD_SEED_BODY),
      tags: uniqueStrings(e.tags, 12, 40),
      meta: DnD.isPlainObject(e.meta) ? DnD.deepClone(e.meta) : {},
      visibility: e.visibility === 'players' || e.visibility === 'dm'
        ? e.visibility
        : (kind === 'handout' ? 'players' : 'dm'),
      secret: !!e.secret
    };
  }

  function normalizeWorldSeed(raw) {
    const s = raw || {};
    const out = {};
    let total = 0;
    for (const [plural, kind] of WORLD_SEED_KINDS) {
      const list = Array.isArray(s[plural]) ? s[plural] : [];
      out[plural] = list
        .slice(0, MAX_WORLD_SEED_PER_KIND)
        .map((entry, index) => normalizeWorldSeedEntity(entry, index, kind))
        .filter((entry) => {
          if (total >= MAX_WORLD_SEED_TOTAL) return false;
          total++;
          return true;
        });
    }
    return out;
  }

  function normalizeOrigin(raw) {
    const o = raw || {};
    return {
      kind: ['builtin', 'sample', 'agent', 'research', 'file', 'import', 'duplicate'].includes(o.kind) ? o.kind : 'agent',
      model: oneLine(o.model, 160),
      providerId: oneLine(o.providerId, 120),
      fileName: oneLine(o.fileName, 200),
      sourceUrls: (Array.isArray(o.sourceUrls) ? o.sourceUrls : []).map(safeUrl).filter(Boolean).slice(0, 20),
      notes: str(o.notes, 1000),
      createdAt: oneLine(o.createdAt, 40)
    };
  }

  /* ------------------------------------------------------------------ */
  /* sessionPlan normalizers (design 5.1)                               */
  /* ------------------------------------------------------------------ */

  function normalizeAttack(raw) {
    if (!DnD.isPlainObject(raw)) return null;
    return {
      name: oneLine(raw.name, 80) || 'Weapon',
      bonus: DnD.intOr(raw.bonus, 0),
      damage: oneLine(raw.damage, 40)
    };
  }

  function slugOrEmpty(value, max) {
    const text = oneLine(value, max);
    return text ? DnD.slugify(text) : '';
  }

  function normalizeKeyEvent(raw, index) {
    if (!DnD.isPlainObject(raw)) return null;
    const e = raw;
    const label = oneLine(e.label, 160) || `Event ${index + 1}`;
    return {
      id: DnD.slugify(oneLine(e.id || label, 120)) || `event-${index + 1}`,
      label,
      description: str(e.description, 2000),
      trigger: str(e.trigger, 120),
      kind: oneLine(e.kind, 40) || 'other',
      xp: Math.max(0, DnD.intOr(e.xp, 0)),
      once: e.once !== false,
      questId: slugOrEmpty(e.questId, 120)
    };
  }

  function normalizeKeyCheck(raw, index) {
    if (!DnD.isPlainObject(raw)) return null;
    const c = raw;
    const label = oneLine(c.label, 160) || `Check ${index + 1}`;
    const type = CHECK_TYPES.includes(c.type) ? c.type : 'check';
    const ability = DnD.ABILITY_KEYS.includes(c.ability) ? c.ability : '';
    const skill = type === 'check' && DnD.SKILLS.includes(c.skill) ? c.skill : '';
    return {
      id: DnD.slugify(oneLine(c.id || label, 120)) || `check-${index + 1}`,
      label,
      type,
      ability,
      skill,
      dc: DnD.clamp(DnD.intOr(c.dc, 0), 0, 40),
      eventId: slugOrEmpty(c.eventId, 120),
      success: str(c.success, 1000),
      failure: str(c.failure, 1000),
      note: str(c.note, 1000)
    };
  }

  function normalizeKeyEnemy(raw, index) {
    if (!DnD.isPlainObject(raw)) return null;
    const e = raw;
    const label = oneLine(e.label, 160) || `Enemy ${index + 1}`;
    return {
      id: DnD.slugify(oneLine(e.id || label, 120)) || `enemy-${index + 1}`,
      label,
      eventId: slugOrEmpty(e.eventId, 120),
      trigger: str(e.trigger, 300),
      count: DnD.clamp(DnD.intOr(e.count, 1), 1, KEY_ENEMY_MAX_COUNT),
      role: ENEMY_ROLES.includes(e.role) ? e.role : 'standard',
      cr: Math.max(0, numOr(e.cr, 0)),
      xp: Math.max(0, DnD.intOr(e.xp, 0)),
      hp: Math.max(0, DnD.intOr(e.hp, 0)),
      ac: Math.max(0, DnD.intOr(e.ac, 0)),
      attacks: (Array.isArray(e.attacks) ? e.attacks : [])
        .slice(0, KEY_ENEMY_MAX_ATTACKS)
        .map(normalizeAttack)
        .filter(Boolean),
      notes: str(e.notes, 2000)
    };
  }

  function normalizeFallbackAttack(raw) {
    if (!DnD.isPlainObject(raw)) return null;
    const bonus = DnD.isPlainObject(raw.bonus) ? raw.bonus : {};
    const damage = Array.isArray(raw.damage) ? raw.damage : [];
    const first = oneLine(damage[0], 40) || '1d6';
    return {
      name: oneLine(raw.name, 80) || 'Weapon',
      bonus: {
        min: Math.max(0, DnD.intOr(bonus.min, 0)),
        max: Math.max(0, DnD.intOr(bonus.max, 0))
      },
      damage: [first, oneLine(damage[1], 40) || first]
    };
  }

  function normalizeFallbackEnemy(raw, role) {
    const e = DnD.isPlainObject(raw) ? raw : {};
    const intRange = (field, minFallback, maxFallback) => {
      const r = DnD.isPlainObject(e[field]) ? e[field] : {};
      const min = Math.max(0, DnD.intOr(r.min, minFallback));
      const max = Math.max(min, DnD.intOr(r.max, maxFallback));
      return { min, max };
    };
    const crRange = () => {
      const r = DnD.isPlainObject(e.cr) ? e.cr : {};
      const min = Math.max(0, numOr(r.min, 0));
      const max = Math.max(min, numOr(r.max, 1));
      return { min, max };
    };
    return {
      role,
      cr: crRange(),
      xp: intRange('xp', 0, 0),
      hp: intRange('hp', 4, 18),
      ac: intRange('ac', 10, 15),
      attacks: (Array.isArray(e.attacks) ? e.attacks : [])
        .slice(0, KEY_ENEMY_MAX_ATTACKS)
        .map(normalizeFallbackAttack)
        .filter(Boolean),
      notes: str(e.notes, 2000)
    };
  }

  function normalizeSessionFallback(raw) {
    const f = DnD.isPlainObject(raw) ? raw : {};
    const xp = DnD.isPlainObject(f.xp) ? f.xp : {};
    const dc = DnD.isPlainObject(f.dc) ? f.dc : {};
    const enemy = DnD.isPlainObject(f.enemy) ? f.enemy : {};
    return {
      xp: Object.fromEntries(FALLBACK_XP_KEYS.map((key) => [key, Math.max(0, DnD.intOr(xp[key], 0))])),
      dc: Object.fromEntries(FALLBACK_DC_KEYS.map((key) => [key, DnD.clamp(DnD.intOr(dc[key], 10), 1, 40)])),
      enemy: Object.fromEntries(ENEMY_ROLES.map((role) => [role, normalizeFallbackEnemy(enemy[role], role)]))
    };
  }

  function normalizeSession(raw, index) {
    if (!DnD.isPlainObject(raw)) return null;
    const s = raw;
    const title = oneLine(s.title, 160) || `Session ${index + 1}`;
    return {
      id: DnD.slugify(oneLine(s.id || title, 120)) || `session-${index + 1}`,
      number: DnD.intOr(s.number, index + 1),
      title,
      summary: str(s.summary, 2000),
      nextId: slugOrEmpty(s.nextId, 120),
      xpBudget: Math.max(0, DnD.intOr(s.xpBudget, 0)),
      keyEvents: (Array.isArray(s.keyEvents) ? s.keyEvents : [])
        .slice(0, SESSION_PLAN_FIELD_MAX)
        .map(normalizeKeyEvent)
        .filter(Boolean),
      keyChecks: (Array.isArray(s.keyChecks) ? s.keyChecks : [])
        .slice(0, SESSION_PLAN_FIELD_MAX)
        .map(normalizeKeyCheck)
        .filter(Boolean),
      keyEnemies: (Array.isArray(s.keyEnemies) ? s.keyEnemies : [])
        .slice(0, SESSION_PLAN_FIELD_MAX)
        .map(normalizeKeyEnemy)
        .filter(Boolean),
      fallback: normalizeSessionFallback(s.fallback),
      questIds: uniqueStrings(s.questIds, 20, 120)
    };
  }

  function normalizeSessionPlan(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, SESSION_PLAN_MAX).map(normalizeSession).filter(Boolean);
  }

  function normalize(raw) {
    const s = raw || {};
    const level = DnD.isPlainObject(s.level) ? s.level : {};
    const min = DnD.clamp(DnD.intOr(level.min, 1), 1, 20);
    const max = DnD.clamp(DnD.intOr(level.max, min), min, 20);
    const files = normalizeFiles(s.files);
    const id = scenarioId(s.id || s.title);
    const origin = normalizeOrigin(s.origin);
    const rulesetId = DnD.Ruleset.normalizeId(s.rulesetId);
    const worldviewId = DnD.Worldview.normalizeId(s.worldviewId);
    return {
      format: FORMAT,
      version: VERSION,
      id,
      rulesetId,
      worldviewId,
      title: oneLine(s.title, 160) || '未命名剧本',
      subtitle: oneLine(s.subtitle, 240),
      author: oneLine(s.author, 160),
      license: oneLine(s.license, 120),
      sourceUrl: safeUrl(s.sourceUrl),
      tags: uniqueStrings(s.tags, 16, 40),
      level: { min, max },
      players: oneLine(s.players, 60) || '3–5',
      sessions: oneLine(s.sessions, 60),
      language: oneLine(s.language, 40) || '中文',
      tone: str(s.tone, 1000),
      premise: str(s.premise, 4000),
      playerIdentity: str(s.playerIdentity, 2000),
      start: normalizeStart(s.start),
      seed: normalizeSeed(s.seed),
      worldSeed: normalizeWorldSeed(s.worldSeed),
      sessionPlan: normalizeSessionPlan(s.sessionPlan),
      files,
      origin,
      createdAt: oneLine(s.createdAt, 40) || DnD.nowIso(),
      updatedAt: oneLine(s.updatedAt, 40) || DnD.nowIso()
    };
  }

  function validate(raw) {
    const s = normalize(raw);
    const problems = [];
    const warnings = [];
    if (!s.title || s.title === '未命名剧本') problems.push('缺少剧本标题（title）。');
    if (!s.premise) problems.push('缺少一句话前提（premise）。');
    if (!s.playerIdentity) warnings.push('缺少玩家身份（playerIdentity）；AI 玩家 prompt 不会收到队伍身份。');
    if (!DnD.Ruleset.get(s.rulesetId)) problems.push(`未知规则包：${s.rulesetId}。`);
    const inlineAdventure = s.files['dm/adventure.md'];
    if (!inlineAdventure || inlineAdventure.length < 200) {
      problems.push('缺少 dm/adventure.md，或内容太短（至少 200 字）。');
    }
    if (s.level.max < s.level.min) problems.push('等级范围不合法。');
    if (!Object.keys(s.files).length) problems.push('剧本没有任何文件。');
    const total = Object.values(s.files).reduce((n, body) => n + body.length, 0);
    if (total > MAX_TOTAL_CHARS) problems.push(`剧本文件总长度超过 ${MAX_TOTAL_CHARS} 字符。`);
    const tierBand = DnD.equipmentTierBand({ scenario: s }, { level: s.level.min });
    for (const entity of s.worldSeed.items || []) {
      const item = DnD.isPlainObject(entity.meta?.item) ? entity.meta.item : null;
      if (!item) {
        warnings.push(`预设物品 ${entity.id} 缺少 meta.item；发放时无法复制结构数值。`);
        continue;
      }
      if (item.damage && !DnD.normalizeInventoryItem({ name: 'preset', damage: item.damage }).damage) {
        warnings.push(`预设物品 ${entity.id} 的 damage 不是合法骰式：${item.damage}。`);
      }
      const requirementProblem = DnD.validateEquipmentRequirementsInput(item.requirements, { rulesetId: s.rulesetId });
      if (requirementProblem) warnings.push(`预设物品 ${entity.id}：${requirementProblem}`);
      const effectsProblem = DnD.validateEquipmentEffectsInput(item.effects);
      if (effectsProblem) warnings.push(`预设物品 ${entity.id}：${effectsProblem}`);
      const tier = DnD.normalizeEquipmentTier(item.tier);
      if (tier > tierBand.max) {
        warnings.push(`预设物品 ${entity.id} 的 tier ${tier} 高于剧本等级 ${s.level.min} 的建议上限 ${tierBand.max}；可以作为关键奖励，但请确认节奏。`);
      }
    }
    problems.push(...validateSessionPlan(raw.sessionPlan));
    return { ok: problems.length === 0, problems, warnings, scenario: s };
  }

  function validateFallback(raw, prefix) {
    const problems = [];
    const xp = DnD.isPlainObject(raw.xp) ? raw.xp : {};
    for (const key of Object.keys(xp)) {
      if (!FALLBACK_XP_KEYS.includes(key)) problems.push(`${prefix}.fallback.xp 包含未知键：${key}。`);
    }
    for (const key of FALLBACK_XP_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(xp, key)) {
        problems.push(`${prefix}.fallback.xp.${key} 缺失。`);
      } else if (DnD.intOr(xp[key], 0) < 0) {
        problems.push(`${prefix}.fallback.xp.${key} 不能为负。`);
      }
    }
    const dc = DnD.isPlainObject(raw.dc) ? raw.dc : {};
    for (const key of Object.keys(dc)) {
      if (!FALLBACK_DC_KEYS.includes(key)) problems.push(`${prefix}.fallback.dc 包含未知键：${key}。`);
    }
    for (const key of FALLBACK_DC_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(dc, key)) {
        problems.push(`${prefix}.fallback.dc.${key} 缺失。`);
      } else if (DnD.intOr(dc[key], 0) < 0) {
        problems.push(`${prefix}.fallback.dc.${key} 不能为负。`);
      }
    }
    const enemy = DnD.isPlainObject(raw.enemy) ? raw.enemy : {};
    for (const key of Object.keys(enemy)) {
      if (!ENEMY_ROLES.includes(key)) problems.push(`${prefix}.fallback.enemy 包含未知角色：${key}。`);
    }
    for (const role of ENEMY_ROLES) {
      if (!DnD.isPlainObject(enemy[role])) {
        problems.push(`${prefix}.fallback.enemy.${role} 缺失。`);
        continue;
      }
      const tpl = enemy[role];
      const checkRange = (field, int) => {
        const r = DnD.isPlainObject(tpl[field]) ? tpl[field] : {};
        const min = (int ? DnD.intOr : numOr)(r.min, 0);
        const max = (int ? DnD.intOr : numOr)(r.max, 0);
        if (min < 0) problems.push(`${prefix}.fallback.enemy.${role}.${field}.min 不能为负。`);
        if (max < 0) problems.push(`${prefix}.fallback.enemy.${role}.${field}.max 不能为负。`);
      };
      checkRange('cr', false);
      checkRange('xp', true);
      checkRange('hp', true);
      checkRange('ac', true);
      if (Array.isArray(tpl.attacks) && tpl.attacks.length > KEY_ENEMY_MAX_ATTACKS) {
        problems.push(`${prefix}.fallback.enemy.${role}.attacks 最多 ${KEY_ENEMY_MAX_ATTACKS} 条。`);
      }
    }
    return problems;
  }

  function validateSessionPlan(rawPlan) {
    const problems = [];
    if (rawPlan == null) return problems;
    if (!Array.isArray(rawPlan)) {
      problems.push('sessionPlan 必须是数组。');
      return problems;
    }
    if (rawPlan.length > SESSION_PLAN_MAX) {
      problems.push(`sessionPlan 最多 ${SESSION_PLAN_MAX} 个 session。`);
    }
    const rawSessions = rawPlan.slice(0, SESSION_PLAN_MAX);
    const sessionById = new Map();
    const eventIds = new Set();

    for (let i = 0; i < rawSessions.length; i++) {
      const session = normalizeSession(rawSessions[i], i);
      if (!session) {
        problems.push(`sessionPlan[${i}] 不是合法对象。`);
        continue;
      }
      if (!session.id) {
        problems.push(`sessionPlan[${i}] 缺少 id。`);
      } else if (sessionById.has(session.id)) {
        problems.push(`session id 重复：${session.id}。`);
      } else {
        sessionById.set(session.id, i);
      }
    }

    for (let i = 0; i < rawSessions.length; i++) {
      const raw = rawSessions[i];
      if (!DnD.isPlainObject(raw)) continue;
      const session = normalizeSession(raw, i);
      if (!session) continue;
      const prefix = `sessionPlan[${i}]`;

      const number = DnD.intOr(raw.number, 0);
      if (number !== i + 1) {
        problems.push(`${prefix}.number 必须从 1 连续递增（当前为 ${number}，应为 ${i + 1}）。`);
      }
      if (DnD.intOr(raw.xpBudget, 0) < 0) {
        problems.push(`${prefix}.xpBudget 不能为负。`);
      }

      const keyEvents = Array.isArray(raw.keyEvents) ? raw.keyEvents : [];
      if (keyEvents.length > SESSION_PLAN_FIELD_MAX) {
        problems.push(`${prefix}.keyEvents 最多 ${SESSION_PLAN_FIELD_MAX} 条。`);
      }
      const sessionEventIds = new Set();
      for (let j = 0; j < keyEvents.length; j++) {
        const ev = keyEvents[j];
        if (!DnD.isPlainObject(ev)) continue;
        const norm = normalizeKeyEvent(ev, j);
        if (norm && norm.id) {
          if (eventIds.has(norm.id)) problems.push(`key event id 重复：${norm.id}。`);
          else eventIds.add(norm.id);
          sessionEventIds.add(norm.id);
        }
        if (!str(ev.description, 2000)) {
          problems.push(`${prefix}.keyEvents[${j}].description 不能为空。`);
        }
        if (DnD.intOr(ev.xp, 0) < 0) {
          problems.push(`${prefix}.keyEvents[${j}].xp 不能为负。`);
        }
      }

      const keyChecks = Array.isArray(raw.keyChecks) ? raw.keyChecks : [];
      if (keyChecks.length > SESSION_PLAN_FIELD_MAX) {
        problems.push(`${prefix}.keyChecks 最多 ${SESSION_PLAN_FIELD_MAX} 条。`);
      }
      for (let j = 0; j < keyChecks.length; j++) {
        const c = keyChecks[j];
        if (!DnD.isPlainObject(c)) continue;
        const type = c.type == null ? 'check' : c.type;
        if (!CHECK_TYPES.includes(type)) {
          problems.push(`${prefix}.keyChecks[${j}].type 必须是 check 或 save。`);
        }
        if (type === 'check' && !DnD.SKILLS.includes(c.skill)) {
          problems.push(`${prefix}.keyChecks[${j}].skill 不是已知技能。`);
        }
        if (!DnD.ABILITY_KEYS.includes(c.ability)) {
          problems.push(`${prefix}.keyChecks[${j}].ability 必须是六项属性之一。`);
        }
        const dc = DnD.intOr(c.dc, 0);
        if (dc < 1 || dc > 40) {
          problems.push(`${prefix}.keyChecks[${j}].dc 必须在 1–40 之间。`);
        }
        if (c.eventId) {
          const eventId = DnD.slugify(oneLine(c.eventId, 120));
          if (!sessionEventIds.has(eventId)) {
            problems.push(`${prefix}.keyChecks[${j}].eventId 指向不存在的关键事件。`);
          }
        }
      }

      const keyEnemies = Array.isArray(raw.keyEnemies) ? raw.keyEnemies : [];
      if (keyEnemies.length > SESSION_PLAN_FIELD_MAX) {
        problems.push(`${prefix}.keyEnemies 最多 ${SESSION_PLAN_FIELD_MAX} 条。`);
      }
      for (let j = 0; j < keyEnemies.length; j++) {
        const e = keyEnemies[j];
        if (!DnD.isPlainObject(e)) continue;
        const eventId = DnD.slugify(oneLine(e.eventId, 120));
        if (!eventId || !sessionEventIds.has(eventId)) {
          problems.push(`${prefix}.keyEnemies[${j}].eventId 必须指向本 session 的关键事件。`);
        }
        if (!str(e.trigger, 300)) {
          problems.push(`${prefix}.keyEnemies[${j}].trigger 不能为空。`);
        }
        const count = DnD.intOr(e.count, 1);
        if (count < 1 || count > KEY_ENEMY_MAX_COUNT) {
          problems.push(`${prefix}.keyEnemies[${j}].count 必须在 1–${KEY_ENEMY_MAX_COUNT} 之间。`);
        }
        if (!ENEMY_ROLES.includes(e.role)) {
          problems.push(`${prefix}.keyEnemies[${j}].role 必须是 minion/standard/elite/boss。`);
        }
        if (Array.isArray(e.attacks) && e.attacks.length > KEY_ENEMY_MAX_ATTACKS) {
          problems.push(`${prefix}.keyEnemies[${j}].attacks 最多 ${KEY_ENEMY_MAX_ATTACKS} 条。`);
        }
        if (numOr(e.cr, 0) < 0) problems.push(`${prefix}.keyEnemies[${j}].cr 不能为负。`);
        if (DnD.intOr(e.xp, 0) < 0) problems.push(`${prefix}.keyEnemies[${j}].xp 不能为负。`);
        if (DnD.intOr(e.hp, 0) < 0) problems.push(`${prefix}.keyEnemies[${j}].hp 不能为负。`);
        if (DnD.intOr(e.ac, 0) < 0) problems.push(`${prefix}.keyEnemies[${j}].ac 不能为负。`);
      }

      problems.push(...validateFallback(DnD.isPlainObject(raw.fallback) ? raw.fallback : {}, prefix));
    }

    for (let i = 0; i < rawSessions.length; i++) {
      const raw = rawSessions[i];
      if (!DnD.isPlainObject(raw)) continue;
      const rawNextId = oneLine(raw.nextId, 120);
      if (!rawNextId) continue;
      const nextId = DnD.slugify(rawNextId);
      const target = sessionById.get(nextId);
      if (target === undefined) {
        problems.push(`sessionPlan[${i}].nextId 指向不存在的 session：${nextId}。`);
      } else if (target === i) {
        problems.push(`sessionPlan[${i}].nextId 不能指向自身。`);
      } else if (target !== i + 1) {
        problems.push(`sessionPlan[${i}].nextId 必须指向下一个 session（线性模式）。`);
      }
    }

    return problems;
  }

  /* ------------------------------------------------------------------ */
  /* JSON parsing                                                       */
  /* ------------------------------------------------------------------ */

  function stripCodeFences(text) {
    return DnD.extractTag(text, 'scenario_json') || DnD.stripJsonFences(text);
  }

  function parseJson(text) {
    const data = DnD.parseJsonObject(stripCodeFences(text), '没有找到合法的剧本 JSON。');
    return normalize(data);
  }

  /* ------------------------------------------------------------------ */
  /* Storage                                                            */
  /* ------------------------------------------------------------------ */

  function metadata(raw) {
    const s = normalize(raw);
    const total = Object.values(s.files).reduce((n, body) => n + body.length, 0);
    return {
      format: s.format,
      version: s.version,
      id: s.id,
      title: s.title,
      subtitle: s.subtitle,
      author: s.author,
      license: s.license,
      sourceUrl: s.sourceUrl,
      tags: s.tags,
      level: s.level,
      players: s.players,
      sessions: s.sessions,
      language: s.language,
      tone: s.tone,
      premise: s.premise,
      playerIdentity: s.playerIdentity,
      start: s.start,
      origin: s.origin,
      fileCount: Object.keys(s.files).length,
      worldSeedCount: Object.values(s.worldSeed || {}).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0),
      sessionCount: s.sessionPlan.length,
      totalChars: total,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt
    };
  }

  async function init() {
    if (state.initialized) return info();
    await engine.init();
    return info();
  }

  async function reload() {
    if (!state.initialized) return init();
    await engine.reload();
    return info();
  }

  function info() {
    return {
      ...engine.info(),
      user: state.user.length,
      count: state.user.length
    };
  }

  function list() {
    return state.user.map(metadata);
  }

  async function get(id) {
    if (!state.initialized) await init();
    const user = state.user.find((s) => s.id === id);
    return user ? normalize(user) : null;
  }

  async function save(raw, options) {
    if (!state.initialized) await init();
    const opts = options || {};
    const scenario = normalize(raw);
    scenario.updatedAt = DnD.nowIso();
    if (!scenario.createdAt) scenario.createdAt = scenario.updatedAt;
    if (scenario.origin.kind === 'builtin') scenario.origin.kind = 'duplicate';
    const idx = state.user.findIndex((s) => s.id === scenario.id);
    const next = state.user.slice();
    if (idx >= 0) next[idx] = scenario;
    else next.push(scenario);
    if (state.fileMode) {
      engine.requireWritable();
      try {
        await state.fileBackend.put(scenario);
      } catch (e) {
        throw new Error(`保存到本地文件库失败：${e?.message || e}`);
      }
      state.user = engine.normalizeFileItems(next.map((s) => ({ id: s.id, item: s })));
      return scenario;
    }
    await engine.writeUser(next);
    state.user = next.map(normalize);
    return scenario;
  }

  async function remove(id) {
    if (!state.initialized) await init();
    const next = state.user.filter((s) => s.id !== id);
    if (state.fileMode) {
      engine.requireWritable();
      try {
        await state.fileBackend.remove(id);
      } catch (e) {
        throw new Error(`删除本地文件库条目失败：${e?.message || e}`);
      }
      state.user = engine.normalizeFileItems(next.map((s) => ({ id: s.id, item: s })));
      return true;
    }
    await engine.writeUser(next);
    state.user = next.map(normalize);
    return true;
  }

  async function duplicate(id) {
    const source = await get(id);
    if (!source) throw new Error('剧本不存在');
    const suffix = `-copy-${Date.now().toString(36)}`;
    const copy = normalize({
      ...source,
      id: `${source.id.slice(0, MAX_ID - suffix.length)}${suffix}`,
      title: `${source.title}（副本）`,
      origin: { ...source.origin, kind: 'duplicate' }
    });
    return save(copy);
  }

  function exportJson(scenario) {
    const s = normalize(scenario);
    return JSON.stringify({
      format: FORMAT,
      version: VERSION,
      exportedAt: DnD.nowIso(),
      scenario: s
    }, null, 2);
  }

  function importJson(text) {
    let data;
    try {
      data = JSON.parse(String(text || '').replace(/^\uFEFF/, ''));
    } catch (e) {
      throw new Error(`JSON 解析失败：${e.message}`);
    }
    const source = data?.scenario || data;
    if (!source || typeof source !== 'object') throw new Error('文件里没有剧本对象。');
    // Imports must be self-contained; an include-only package has no files.
    const raw = { ...source };
    const result = validate(raw);
    if (!result.ok) throw new Error(`剧本不完整：${result.problems.join(' ')}`);
    result.scenario.id = scenarioId(raw.id || raw.title);
    result.scenario.origin = { ...result.scenario.origin, kind: 'import' };
    return result.scenario;
  }

  function exportable(id) {
    return get(id);
  }

  /* ------------------------------------------------------------------ */
  /* Game integration                                                   */
  /* ------------------------------------------------------------------ */

  function createState(raw) {
    const s = normalize(raw);
    const stateOut = DnD.createCampaign({
      name: s.title,
      rulesetId: s.rulesetId,
      tone: s.tone || 'Heroic fantasy, real stakes, no fudged dice.',
      premise: s.premise,
      playerIdentity: s.playerIdentity,
      currentLocation: s.start.currentLocation,
      region: s.start.region,
      inWorldDate: s.start.inWorldDate,
      timeOfDay: s.start.timeOfDay,
      weather: s.start.weather,
      sessionTitle: s.start.sessionTitle
    });
    stateOut.quests = DnD.deepClone(s.seed.quests);
    stateOut.npcs = DnD.deepClone(s.seed.npcs);
    stateOut.books = DnD.deepClone(s.seed.books);
    stateOut.clocks = DnD.deepClone(s.seed.clocks);
    stateOut.flags = DnD.deepClone(s.seed.flags);
    stateOut.dmNotes = s.seed.dmNotes;
    if (s.sessionPlan.length) {
      stateOut.session.planId = s.sessionPlan[0].id;
      stateOut.session.title = s.sessionPlan[0].title;
    }
    return stateOut;
  }

  // Scenario-authored opening items. `start.itemRecipients` is `human` by
  // default; `all` gives every attached character a copy. Existing items with
  // the same name are left alone so a card can ship its own commission copy.
  function applyStartingItems(game, characters, options) {
    const opts = options || {};
    const scenario = game && DnD.isPlainObject(game.scenario) ? game.scenario : (opts.scenario || {});
    const start = DnD.isPlainObject(scenario.start) ? scenario.start : {};
    const items = Array.isArray(start.items) ? start.items : [];
    const list = Array.isArray(characters)
      ? characters.filter(Boolean)
      : Object.values(characters || {}).filter(Boolean);
    if (!items.length || !list.length) return [];
    const humanId = oneLine(opts.humanId, 120);
    const isHuman = (character) => game?.players?.[character.id]?.controller === 'human';
    const recipients = normalizeStartItemRecipients(start.itemRecipients);
    const targets = recipients === 'all'
      ? list
      : [list.find((character) => character.id === humanId) || list.find(isHuman) || list[0]];
    return targets.filter(Boolean).map((character) => {
      const current = Array.isArray(character.inventory) ? character.inventory : [];
      const existingNames = new Set(current.map((item) => String(item.name || '').toLowerCase()));
      const additions = items.filter((item) => !existingNames.has(String(item.name || '').toLowerCase()));
      if (additions.length) {
        character.inventory = DnD.normalizeInventory([...current, ...additions]);
        character.equipment = character.inventory.map((item) => item.name);
      }
      return character.id;
    });
  }

  function toGame(raw) {
    const s = normalize(raw);
    const stateOut = createState(s);
    const opening = s.start.opening
      ? `\n\n${s.start.opening}\n`
      : '';
    const firstPlan = s.sessionPlan[0];
    const sessionNumber = firstPlan ? firstPlan.number : 1;
    const sessionTitle = firstPlan ? firstPlan.title : s.start.sessionTitle;
    const game = DnD.createGame({
      state: stateOut,
      characters: [],
      players: {},
      worldviewId: s.worldviewId,
      sessions: [{
        number: sessionNumber,
        title: sessionTitle,
        file: '',
        content: `# Session ${sessionNumber} — ${sessionTitle}\n\n${opening}`
      }],
      meta: {
        source: 'scenario',
        scenarioId: s.id,
        scenarioTitle: s.title,
        scenarioOrigin: s.origin.kind
      },
      scenario: DnD.deepClone(s)
    });
    game.title = s.title;
    game.scenario = DnD.deepClone(s);
    const pack = DnD.Ruleset.forGame(game);
    game.meta.ruleset = { id: pack.id, name: pack.name, version: pack.version || 1 };
    if (firstPlan) {
      game.sessions[0].planId = firstPlan.id;
    }
    return game;
  }

  function contentForGame(content, game) {
    const scenario = game?.scenario;
    if (!scenario || !DnD.isPlainObject(scenario.files) || !Object.keys(scenario.files).length) return content;
    const files = {};
    for (const [path, body] of Object.entries(content?.files || {})) {
      if (path.startsWith('dm/')) continue;
      if (path.startsWith('players/memory/')) continue;
      if (path === 'players/scene.md') continue;
      files[path] = body;
    }
    for (const [path, body] of Object.entries(scenario.files)) {
      const safe = safePath(path);
      if (safe) files[safe] = String(body);
    }
    return { ...content, files, scenario: { id: scenario.id, title: scenario.title } };
  }

  function scenarioLabel(game) {
    return game?.scenario?.title || game?.meta?.scenarioTitle || '';
  }

  /* ------------------------------------------------------------------ */
  /* Agent prompts                                                      */
  /* ------------------------------------------------------------------ */

  function systemPrompt(worldviewId) {
    const world = DnD.Worldview.get(worldviewId) || DnD.Worldview.default();
    const worldview = String(world?.worldview || '').trim();
    const worldviewBlock = worldview
      ? ['', '## 全局世界观', '用户 brief 与剧本内部设定优先；以下只用于补足未覆盖内容的风格与宏观锚点。', worldview]
      : [];
    return [
      '# 角色：剧本专家 agent',
      '',
      '你是 DnD Open Table 的剧本专家。你的唯一任务是创作、改编或研究整理可以直接交给 DM 使用的 D&D 5e 剧本包。你不创建玩家角色，不运行游戏，不接触 API 配置或密钥。',
      '',
      '## 硬性规则',
      '1. 只输出一个合法 JSON 对象，放在 <scenario_json>...</scenario_json> 中。不要输出解释、Markdown 代码块或第二个 JSON。',
      '2. 剧本必须与角色解耦：不预设玩家角色、玩家数量固定阵容、玩家背景或玩家之间的关系。NPC 与反派可以写。',
      '3. 使用 D&D 5e SRD 兼容规则。需要怪物时优先用 SRD 怪物或给出原创、可运行的简化数值。',
      '4. 不得复制受版权保护的长段原文。改编公开资料时用自己的话重写，并在 sourceUrl / origin.sourceUrls 记录来源。',
      '5. 不包含真实个人信息、API Key、密码、本地文件路径或任何凭据。',
      '6. 正文默认用中文；D&D 专有名词、法术名、怪物名可保留英文并在首次出现时加中文。',
      '7. 剧本必须能“即插即用”：DM 读完 dm/ 文件即可开场，不依赖其他未提供的资料。',
      ...worldviewBlock,
      '',
      '## JSON 结构',
      '```json',
      JSON.stringify({
        format: 'dnd-open-scenario',
        version: 1,
        id: 'kebab-case-id',
        title: '剧本名',
        subtitle: '一句话副标题',
        author: '作者/改编者',
        license: 'CC-BY-4.0 / original / 其他',
        sourceUrl: '公开来源（没有就留空）',
        tags: ['mystery', 'dungeon'],
        level: { min: 1, max: 3 },
        players: '3–5',
        sessions: '2–4',
        language: '中文',
        tone: '基调',
        premise: '2–4 句前提，玩家一开始能知道什么',
        playerIdentity: '2–5 句：玩家队伍在开局世界中的身份、隶属/不隶属关系、权限，以及哪些城镇事务不能被强行安排；玩家可见。',
        start: {
          currentLocation: '开场地点',
          region: '区域',
          inWorldDate: '3rd of Frost, 1147',
          timeOfDay: 'dusk',
          weather: 'cold mist',
          sessionTitle: 'Session 1 标题',
          opening: '给 DM 的开场旁白/镜头，2–5 段',
          items: [{ id: 'start-letter', name: '委托函', quantity: 1, tags: ['信息', '委托函'], description: '玩家可见的委托内容。' }],
          itemRecipients: 'human'
        },
        seed: {
          quests: [{ id: 'quest-id', title: '任务', status: 'active', objective: '目标', reward: '奖励', xp: 0, xpScope: 'party', notes: '备注' }],
          npcs: [{ id: 'npc-id', name: 'NPC', attitude: 'neutral', location: '地点', notes: '动机与秘密' }],
          books: [{
            id: 'book-id',
            title: '书籍标题',
            language: 'Common',
            minutes: 120,
            description: '玩家可见简介',
            possible_effects: '可能的作用',
            check: null,
            save: null,
            on_complete: { spells: [], features: [], abilities: {}, xp: 0, tags: [], notes: '' },
            discoveries: [{ id: 'clue-id', label: '线索标题', kind: 'confirmed', prompt: '给 DM 的填写提示', text: '' }],
            repeatable: false,
            locations: ['图书馆或书房']
          }],
          clocks: { doom: { label: '末日时钟', value: 1, max: 6 } },
          flags: {},
          dmNotes: '仅供 DM 的初始备注'
        },
        worldSeed: {
          locations: [{ id: 'location-id', title: '地点', summary: '一行摘要', aliases: ['别名'], body: '## 地点\\n\\n1–2 段开局事实。', tags: ['tag'], meta: { region: 'region' } }],
          routes: [{ id: 'road-id', title: '路线', summary: '一行路线摘要', aliases: ['旧路'], body: '## 路线\\n\\n地形、路标和沿途地点。', tags: ['route'], meta: { from: '地点', to: '另一地点', minutes: 600, danger: 'unsafe', encounterChance: 20, supplies: '沿途水源和饲料', waypoints: [{ atTravelMinute: 360, name: '中途点', stop: true }] } }],
          npcs: [{ id: 'npc-id', title: 'NPC', summary: '一行摘要', aliases: ['别名'], body: '## NPC\\n\\n动机、关系、外观。', tags: ['tag'], meta: { npcId: 'npc-id', attitude: 'neutral', location: 'location-id' } }],
          factions: [],
          books: [],
          lore: [],
          handouts: [{ id: 'notice-id', title: '告示', summary: '玩家可见告示', body: '# 告示\\n\\n正文' }],
          items: [{ id: 'ember-sword', title: '余烬长剑', summary: 'DM 可见的预设装备', body: '## 来历与发现方式\\n\\n完成铁匠委托后交付。', tags: ['weapon'], meta: { item: { name: '余烬长剑', slot: 'weapon', tier: 2, weaponType: 'greatsword', damage: '2d6', damageType: 'slashing', weaponProperties: ['heavy', 'two-handed'], range: 'melee', requirements: { attributes: { str: 13 } }, effects: [{ kind: 'attack', value: '+1' }], description: '剑身余温不散。' }, spawn: { source: 'quest', trigger: '完成铁匠委托后交付', sessionId: 'session-1', once: true } } }]
        },
        sessionPlan: [{
          id: 'session-1',
          number: 1,
          title: 'Session 1 标题',
          summary: '本 session 一句话摘要',
          nextId: '',
          xpBudget: 300,
          keyEvents: [{
            id: 'gate',
            label: '南门检查',
            description: '黄昏时卫兵拦住队伍：起因是宵禁，后果是可能被盘问或放行，地点在南门。',
            kind: 'exploration',
            xp: 25,
            once: true,
            questId: ''
          }],
          keyChecks: [{
            id: 'read-guard',
            label: '观察卫兵',
            type: 'check',
            ability: 'wis',
            skill: 'insight',
            dc: 14,
            eventId: 'gate',
            success: '成功后的信息',
            failure: '失败后的后果',
            note: ''
          }],
          keyEnemies: [{
            id: 'gate-guards',
            label: '守门卫兵',
            eventId: 'gate',
            trigger: '如果队伍强行闯门，卫兵拔剑。',
            count: 2,
            role: 'standard',
            cr: 0.5,
            xp: 100,
            hp: 13,
            ac: 13,
            attacks: [{ name: 'Spear', bonus: 4, damage: '1d6+2' }],
            notes: ''
          }],
          fallback: {
            xp: {
              none: 0,
              flavor: 0,
              dialogue_minor: 5,
              dialogue_key: 20,
              investigation: 10,
              confrontation: 30,
              combat_minor: 25,
              combat_major: 75,
              side_quest_event: 15,
              main_quest_event: 30
            },
            dc: { very_easy: 5, easy: 10, medium: 15, hard: 20, very_hard: 25 },
            enemy: {
              minion: { cr: { min: 0, max: 0.25 }, xp: { min: 10, max: 25 }, hp: { min: 4, max: 9 }, ac: { min: 10, max: 12 }, attacks: [{ name: 'Weapon', bonus: { min: 2, max: 3 }, damage: ['1d4', '1d6'] }] },
              standard: { cr: { min: 0.5, max: 1 }, xp: { min: 50, max: 200 }, hp: { min: 9, max: 18 }, ac: { min: 11, max: 14 }, attacks: [{ name: 'Weapon', bonus: { min: 3, max: 5 }, damage: ['1d6+1', '1d8+2'] }] },
              elite: { cr: { min: 2, max: 4 }, xp: { min: 450, max: 1100 }, hp: { min: 30, max: 60 }, ac: { min: 14, max: 17 }, attacks: [{ name: 'Weapon', bonus: { min: 5, max: 7 }, damage: ['1d8+3', '2d6+3'] }] },
              boss: { cr: { min: 5, max: 8 }, xp: { min: 1800, max: 3900 }, hp: { min: 60, max: 120 }, ac: { min: 15, max: 18 }, attacks: [{ name: 'Weapon', bonus: { min: 7, max: 9 }, damage: ['2d8+4', '3d8+4'] }] }
            }
          },
          questIds: ['quest-id']
        }],
        files: {
          'dm/adventure.md': '# 剧本总览\n\n必须包含：前提、幕结构、关键 NPC、地点、线索、遭遇、结局分支、升级节点。',
          'dm/secrets.md': '# 秘密与真相\n\nNPC 真实动机、隐藏时间线、误导与揭示方式。',
          'dm/screen.md': '# DM 速查\n\n关键 DC、名字、随机表、战斗节奏提示。',
          'players/handouts/example.md': '# 玩家手札（可选）'
        }
      }, null, 2),
      '```',
      '',
      '## 文件要求',
      '- 必须有 dm/adventure.md（至少 1200 字），否则剧本无效。',
      '- 建议同时提供 dm/secrets.md（至少 600 字）和 dm/screen.md（至少 300 字）。',
      '- 所有文件只能是 .md 或 .txt，路径必须以 dm/ 或 players/ 开头。',
      '- 每个文件最多 200,000 字符，全部文件合计最多 500,000 字符。',
      '- 不要写 players/memory/；那是具体角色自己的记忆。',
      '',
      '## worldSeed（可选）',
      '- 只填开局关键实体：地点、路线、关键 NPC、派系、书籍、lore、handouts、预设装备；不要填 events/session。',
      '- `items` 是 DM 可见的预设战利品：结构化物品放 `meta.item`（含 tier、weaponType、damage、damageType、weaponProperties、range、requirements、effects、price），触发信息放 `meta.spawn`（source/trigger/questId/sessionId/eventId/location/once）。tier 只给 DM 看，不要写进物品 description 或玩家可见文本。',
      '- `routes` 可选；`meta.from` 必须与出发地点字符串一致，`meta.to` 与目的地一致；`waypoints` 用 `atTravelMinute`，`stop:true` 时到点暂停。',
      '- `waypoints` 用 `atTravelMinute`（路线参考分钟）标出路点；`stop:true` 时本轮进度截到该分钟并由 DM 决定后续。不要再写旧的旅行检查点字段。',
      '- 每个实体只写一行 summary + 1–2 段 body；不要复制整份 dm/ 文件。',
      '- 系统会生成 world/<kind>/<id>.md；handouts 默认玩家可见，其余（含 items）默认 DM-only。',
      '- 每个类型最多 30 个，总计最多 120 个；单条 body 最多 8,000 字符。',
      '',
      '## sessionPlan（可选：把冒险拆成可推进的 session 节点）',
      '- `number` 从 1 连续递增；`id`/`nextId` 用 kebab-case；`xpBudget` 是本 session 每名角色可得的 XP 参考上限。',
      '- `keyEvents` 是**可选节拍，不是必做清单**：玩家跳过不发 XP，也不阻止推进。每条 `description` 写清起因、后果、地点（谁在什么条件下做什么），不要只写“遭遇”。',
      '- `keyChecks` 与 `keyEnemies` 的 `eventId` 都必须指向本 session 的 keyEvents；`keyEnemies` 的 `trigger` 写清什么情况下实例化这些敌人（事件未发生不要实例化）。',
      '- 每个 session 的 `fallback` 都必须完整：`xp` 包含全部固定类别（none/flavor/dialogue_minor/dialogue_key/investigation/confrontation/combat_minor/combat_major/side_quest_event/main_quest_event），`dc` 包含全部档位（very_easy/easy/medium/hard/very_hard），`enemy` 包含全部角色（minion/standard/elite/boss），缺一项剧本就会被拒绝。',
      '- 任务用 seed.quests 或 dm 文件声明；任务 `xp`/`xpScope`（party/participants/ids）决定完成后的发放，但完成本身不自动发 XP，需 DM 用 `round resolve` 或 `character xp` 按 quest_id 领取。',
      '- 每个 session 覆盖的场景数要匹配顶层 `sessions` 的估计；不要一次塞进过多事件。',
      '',
      '## 质量标准',
      '- 开场必须给出可行动的处境、至少 3 个可互动对象/线索，以及明确的眼前压力。',
      '- 至少 3 名关键 NPC，各有欲望、秘密、可被玩家利用的弱点。',
      '- 至少 2 个遭遇或挑战，包含非战斗解决路径；失败要能推进而不是卡死。',
      '- 至少 3 条线索，能指向真相；关键线索要有冗余。',
      '- 给出 2–3 种结局或阵营转向，不强制单一解法。',
      '- 标出适合 1→2→3 级的里程碑或进度时钟。',
      '- **中心戏剧冲突必须明确**：至少一个关键 NPC/势力有主动目标、行动逻辑和时间线，且与玩家目标直接冲突；冲突不能只靠 NPC 反复提问、查验或登记来体现。',
      '- **避免同功能重复**：不要让多个 NPC/事件只提供同一种戏剧功能（连续查证件、连续打同类敌人、连续过同一种地形/问路）。同类功能再次出现时，必须升级代价/后果/对手目的，或合并成蒙太奇。',
      '- **障碍来源要多样**：自然环境、袭击、资源/时间压力、道德/关系选择都可以成为障碍；不要把所有障碍都写成信息重复的对话。',
      '- 避免“DM 可以随意编”的空泛内容；给具体名字、地点、DC、代价。'
    ].join('\n');
  }

  function preferencesBlock(input) {
    const o = input || {};
    return [
      `- 语言：${oneLine(o.language, 40) || '中文'}`,
      `- 目标等级：${DnD.clamp(DnD.intOr(o.levelMin, 1), 1, 20)}–${DnD.clamp(DnD.intOr(o.levelMax, 3), 1, 20)}`,
      `- 队伍规模：${oneLine(o.players, 40) || '3–5'} 人`,
      `- 预计 session：${oneLine(o.sessions, 40) || '2–4'}`,
      o.tone ? `- 基调：${oneLine(o.tone, 300)}` : '',
      o.notes ? `- 额外要求：${str(o.notes, 2000)}` : ''
    ].filter(Boolean).join('\n');
  }

  function generationPrompt(input) {
    const o = input || {};
    const mode = o.mode === 'file' ? 'file' : o.mode === 'research' ? 'research' : 'create';
    if (mode === 'create') {
      return [
        '# 任务：原创剧本',
        '',
        `标题方向：${oneLine(o.title, 160) || '由你决定'}`,
        `主题/前提：${str(o.premise, 4000) || '由你决定一个适合 D&D 5e 的原创冒险'}`,
        '',
        '偏好：',
        preferencesBlock(o),
        '',
        '要求：',
        '- 写成一个完整的、可直接开团的剧本包，而不是梗概。',
        '- 每个关键事件写 trigger（≤100 字）：只写何时/何地/谁/为什么可能发生；不要写进展、成功/失败或结果。',
        '- 不要使用现成商业模组的专有剧情、专有名词或长段原文。',
        '- 必须写 playerIdentity：2–5 句，说明玩家队伍的身份、隶属/不隶属关系、权限和不能被迫做什么；这段会进入 DM 与 AI 玩家 prompt。',
        '- 所有关键内容必须落到 files 里，不要只写在 premise。',
        '',
        '现在输出 <scenario_json>...</scenario_json>。'
      ].join('\n');
    }
    if (mode === 'file') {
      const material = str(o.sourceText, MAX_SOURCE_CHARS);
      return [
        '# 任务：把用户提供的材料改编成可运行剧本',
        '',
        `材料文件名：${oneLine(o.fileName, 200) || '未命名'}`,
        `改编方式：${o.adaptMode === 'rewrite' ? '大幅改写，保留核心冲突与主题' : '忠实改编，保留人物、地点与关键事件'}`,
        '',
        '偏好：',
        preferencesBlock(o),
        '',
        '要求：',
        '- 从材料中提取：前提、冲突、关键人物、地点、线索、真相、高潮、结局。',
        '- 补齐 D&D 5e 可运行结构：开场钩子、调查/探索路径、至少 2 个遭遇、失败推进、奖励与升级节点。',
        '- 如果材料是小说/设定集而非模组，把它改写成“可玩的场景与决策”，不要只做摘要。',
        '- 如果材料缺少规则数值，给出合理的 DC、HP、AC、伤害与检定建议。',
        '- 不要照抄长段原文；用自己的话重写。',
        '- 在 origin.notes 或 author 里注明“改编自用户提供材料”。',
        '',
        '用户材料开始：',
        '<source_material>',
        material,
        '</source_material>',
        '用户材料结束。',
        '',
        '现在输出 <scenario_json>...</scenario_json>。'
      ].join('\n');
    }
    return [
      '# 任务：联网研究并改编公开剧本',
      '',
      `研究主题：${str(o.query, 2000) || str(o.premise, 2000)}`,
      '',
      '偏好：',
      preferencesBlock(o),
      '',
      '研究规则：',
      '- 先调用 web_search 搜索 2–4 组关键词（中文和英文各试一次）。',
      '- 从结果中选择 2–5 个公开可访问、允许改编或属于公共领域的页面，用 fetch_page 阅读。',
      '- 优先：SRD/CC 授权冒险、公共领域神话与传说、免费试玩模组、开放授权设定。',
      '- 不要复制商业模组的原文、专有名词、地图或完整剧情链。把它们当作结构参考，重新创作。',
      '- 记录你实际访问过的 URL 到 origin.sourceUrls；不要编造来源。',
      '- 如果搜索不可用或资料不足，明确说明，并基于公开知识创作原创剧本。',
      '',
      '工具：',
      '- web_search({query})：返回标题、URL、摘要。',
      '- fetch_page({url})：读取公开 http(s) 页面的正文。',
      '',
      '完成研究后，输出 <scenario_json>...</scenario_json>。'
    ].join('\n');
  }

  function repairPrompt(problems) {
    return [
      '你刚才输出的剧本 JSON 没有通过校验：',
      ...(problems || []).map((p) => `- ${p}`),
      '',
      '请只输出修正后的完整 <scenario_json>...</scenario_json>。不要解释。'
    ].join('\n');
  }

  function revisionPrompt(current, feedback) {
    const s = normalize(current);
    return [
      '# 任务：按用户意见修改剧本',
      '',
      '用户不满意当前版本。只修改下面明确提出的部分；不要顺手重写未被提到的设定、NPC、线索、文件或格式。',
      '仍然遵守：不创建玩家角色、不预设玩家阵容、不输出解释、不使用 API Key。',
      '',
      '修改意见：',
      str(feedback, 4000),
      '',
      '当前剧本完整 JSON：',
      '<current_scenario>',
      JSON.stringify(s, null, 2),
      '</current_scenario>',
      '',
      '修改要求：',
      '- 输出修改后的完整剧本，不是 diff，也不是修改说明。',
      '- 保留原 id；保留 origin 的来源、许可和模型信息；不要编造来源。',
      '- 保留用户没有要求删除的文件；更新 dm/adventure.md 以及受影响的其他文件。',
      '- 如果用户要求“更短/更长/更黑暗/增加线索/增加 NPC”，要落实到具体文字，而不只是改摘要。',
      '- 仍必须通过剧本 schema 校验。',
      '',
      '现在只输出 <scenario_json>...</scenario_json>。'
    ].join('\n');
  }

  const RESEARCH_TOOLS = [
    {
      type: 'function',
      function: {
        name: 'web_search',
        description: '搜索公开网页，返回标题、URL 和摘要。用于寻找开放授权的冒险、SRD 资料、神话与公共领域素材。',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: '搜索关键词，中英文都可以' }
          },
          required: ['query']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'fetch_page',
        description: '读取一个公开 http(s) 网页的正文。不要访问内网、localhost、配置文件或需要登录的页面。',
        parameters: {
          type: 'object',
          properties: {
            url: { type: 'string', description: '公开页面的完整 URL' }
          },
          required: ['url']
        }
      }
    }
  ];

  /* ------------------------------------------------------------------ */
  /* PDF text extraction (best effort)                                  */
  /* ------------------------------------------------------------------ */

  function latin1(bytes) {
    let out = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return out;
  }

  function hexToUnicode(hex) {
    const clean = String(hex || '').replace(/[^0-9a-fA-F]/g, '');
    let out = '';
    for (let i = 0; i + 3 < clean.length; i += 4) {
      out += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
    }
    if (!out && clean.length <= 2) out = String.fromCharCode(parseInt(clean, 16));
    return out;
  }

  async function inflateBytes(bytes) {
    if (typeof global.DecompressionStream !== 'function') return null;
    try {
      const ds = new global.DecompressionStream('deflate');
      const stream = new global.Blob([bytes]).stream().pipeThrough(ds);
      const buf = await new global.Response(stream).arrayBuffer();
      return new Uint8Array(buf);
    } catch {
      return null;
    }
  }

  function collectPdfStreams(bytes) {
    const raw = latin1(bytes);
    const out = [];
    const re = /stream(\r\n|\r|\n)/g;
    let match;
    while ((match = re.exec(raw))) {
      const start = match.index + match[0].length;
      const end = raw.indexOf('endstream', start);
      if (end < 0) break;
      const dict = raw.slice(Math.max(0, match.index - 2000), match.index);
      out.push({
        dict,
        bytes: bytes.subarray(start, end),
        compressed: /\/FlateDecode|\/Fl\b/.test(dict)
      });
      if (out.length >= 2000) break;
    }
    return out;
  }

  function parseCMap(text, map) {
    const bfchar = /beginbfchar([\s\S]*?)endbfchar/g;
    let block;
    while ((block = bfchar.exec(text))) {
      const pair = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
      let m;
      while ((m = pair.exec(block[1]))) map[m[1].toUpperCase()] = hexToUnicode(m[2]);
    }
    const bfrange = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((block = bfrange.exec(text))) {
      const triple = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]+>|\[[^\]]*\])/g;
      let m;
      while ((m = triple.exec(block[1]))) {
        const start = parseInt(m[1], 16);
        const end = parseInt(m[2], 16);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > 65535) continue;
        const width = Math.max(2, m[1].length);
        if (m[3].startsWith('[')) {
          const dests = [...m[3].matchAll(/<([0-9a-fA-F]+)>/g)].map((x) => hexToUnicode(x[1]));
          for (let code = start; code <= end && dests.length; code++) {
            map[code.toString(16).toUpperCase().padStart(width, '0')] = dests[code - start] || '';
          }
        } else {
          const dest = hexToUnicode(m[3].slice(1, -1));
          const base = dest ? dest.charCodeAt(dest.length - 1) : 0;
          for (let code = start; code <= end; code++) {
            map[code.toString(16).toUpperCase().padStart(width, '0')] = String.fromCharCode(base + (code - start));
          }
        }
      }
    }
    return map;
  }

  function bytesFromHex(hex) {
    const clean = String(hex || '').replace(/[^0-9a-fA-F]/g, '');
    const pairs = clean.match(/../g) || [];
    return new Uint8Array(pairs.map((x) => parseInt(x, 16)));
  }

  function decodeHexString(hex, cmap) {
    const clean = String(hex || '').replace(/[^0-9a-fA-F]/g, '').toUpperCase();
    if (!clean) return '';
    if (cmap[clean] != null) return cmap[clean];
    const keyWidths = new Set(Object.keys(cmap).map((k) => k.length));
    const width = keyWidths.has(4) && clean.length % 4 === 0 ? 4 : 2;
    let out = '';
    let allMapped = true;
    let codeCount = 0;
    for (let i = 0; i + width - 1 < clean.length; i += width) {
      const code = clean.slice(i, i + width);
      if (cmap[code] != null) {
        out += cmap[code];
        codeCount++;
      } else {
        allMapped = false;
        break;
      }
    }
    if (allMapped && codeCount) return out;
    const bytes = bytesFromHex(clean);
    // Some PDFs write UTF-16BE without a ToUnicode CMap.
    if (bytes.length >= 4 && bytes[0] === 0 && bytes[2] === 0) {
      let wide = '';
      for (let i = 0; i + 1 < bytes.length; i += 2) {
        wide += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
      }
      if (wide) return wide;
    }
    return latin1(bytes);
  }

  function decodeLiteral(raw, cmap) {
    let out = '';
    let bytes = [];
    const hasCmap = Object.keys(cmap).length > 0;
    const flush = () => {
      if (!bytes.length) return;
      const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
      out += hasCmap ? decodeHexString(hex, cmap) : latin1(new Uint8Array(bytes));
      bytes = [];
    };
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch !== '\\') {
        bytes.push(raw.charCodeAt(i) & 0xff);
        continue;
      }
      const next = raw[++i];
      if (next === undefined) break;
      if (next === 'n') bytes.push(10);
      else if (next === 'r') bytes.push(13);
      else if (next === 't') bytes.push(9);
      else if (next === 'b') bytes.push(8);
      else if (next === 'f') bytes.push(12);
      else if (next === '(' || next === ')' || next === '\\') bytes.push(next.charCodeAt(0));
      else if (next === '\n') continue;
      else if (next === '\r') {
        if (raw[i + 1] === '\n') i++;
      } else if (/[0-7]/.test(next)) {
        let oct = next;
        for (let k = 0; k < 2 && /[0-7]/.test(raw[i + 1]); k++) oct += raw[++i];
        bytes.push(parseInt(oct, 8) & 0xff);
      } else {
        bytes.push(next.charCodeAt(0) & 0xff);
      }
    }
    flush();
    return out;
  }

  function extractTextOperators(content, cmap) {
    const out = [];
    const pending = [];
    let arrayDepth = 0;
    let arrayParts = [];
    let i = 0;
    const pushText = (text) => {
      if (text) out.push(text);
    };
    const newline = () => {
      if (out.length && !/\n$/.test(out[out.length - 1])) out.push('\n');
    };
    const emit = (op) => {
      if (op === 'Tj') {
        const last = pending[pending.length - 1];
        if (typeof last === 'string') pushText(last);
      } else if (op === 'TJ') {
        const arr = pending[pending.length - 1];
        if (Array.isArray(arr)) {
          for (const part of arr) {
            if (typeof part === 'string') pushText(part);
            else if (typeof part === 'number' && part < -120) pushText(' ');
          }
        }
      } else if (op === "'") {
        newline();
        const last = pending[pending.length - 1];
        if (typeof last === 'string') pushText(last);
      } else if (op === '"') {
        newline();
        const last = pending[pending.length - 1];
        if (typeof last === 'string') pushText(last);
      } else if (op === 'Td' || op === 'TD' || op === 'T*' || op === 'Tm' || op === 'ET') {
        newline();
      }
      pending.length = 0;
    };

    while (i < content.length) {
      const ch = content[i];
      if (ch === '(') {
        let depth = 1;
        let j = i + 1;
        let raw = '';
        while (j < content.length && depth > 0) {
          const c = content[j];
          if (c === '\\') {
            raw += c + (content[j + 1] || '');
            j += 2;
            continue;
          }
          if (c === '(') depth++;
          else if (c === ')') {
            depth--;
            if (depth === 0) break;
          }
          raw += c;
          j++;
        }
        const text = decodeLiteral(raw, cmap);
        if (arrayDepth) arrayParts.push(text);
        else pending.push(text);
        i = j + 1;
        continue;
      }
      if (ch === '<' && content[i + 1] !== '<') {
        const j = content.indexOf('>', i + 1);
        if (j < 0) break;
        const text = decodeHexString(content.slice(i + 1, j), cmap);
        if (arrayDepth) arrayParts.push(text);
        else pending.push(text);
        i = j + 1;
        continue;
      }
      if (ch === '[') {
        arrayDepth++;
        arrayParts = [];
        i++;
        continue;
      }
      if (ch === ']') {
        arrayDepth = Math.max(0, arrayDepth - 1);
        pending.push(arrayParts);
        arrayParts = [];
        i++;
        continue;
      }
      if (ch === '%') {
        while (i < content.length && content[i] !== '\n' && content[i] !== '\r') i++;
        continue;
      }
      if (ch === '/') {
        i++;
        while (i < content.length && !/[\s/<>\[\]()]/.test(content[i])) i++;
        continue;
      }
      if (/[A-Za-z*'"]/.test(ch)) {
        let j = i + 1;
        while (j < content.length && /[A-Za-z*'"]/.test(content[j])) j++;
        const word = content.slice(i, j);
        if (['Tj', 'TJ', "'", '"', 'Td', 'TD', 'T*', 'Tm', 'ET'].includes(word)) emit(word);
        i = j;
        continue;
      }
      if (/[-+0-9.]/.test(ch)) {
        let j = i + 1;
        while (j < content.length && /[-+0-9.]/.test(content[j])) j++;
        const num = Number(content.slice(i, j));
        if (arrayDepth && Number.isFinite(num)) arrayParts.push(num);
        i = j;
        continue;
      }
      i++;
    }
    let text = out.join('');
    text = text.replace(/\r/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
    text = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
    return text.trim();
  }

  async function extractPdfText(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    if (!bytes.length) return '';
    const streams = collectPdfStreams(bytes);
    const decoded = [];
    const cmap = {};
    for (const stream of streams) {
      const body = stream.compressed ? await inflateBytes(stream.bytes) : stream.bytes;
      if (!body || !body.length) continue;
      decoded.push(body);
      if (/beginbfchar|beginbfrange/.test(latin1(body))) parseCMap(latin1(body), cmap);
    }
    let text = '';
    for (const body of decoded) {
      const chunk = extractTextOperators(latin1(body), cmap);
      if (chunk) text += `${chunk}\n`;
    }
    return text.replace(/\n{3,}/g, '\n\n').trim();
  }

  async function readUpload(file) {
    if (!file) throw new Error('没有选择文件');
    const name = String(file.name || 'upload');
    const size = Number(file.size || 0);
    if (size > 8 * 1024 * 1024) throw new Error('文件超过 8 MB；请拆分或先转成 Markdown。');
    const isPdf = /\.pdf$/i.test(name) || file.type === 'application/pdf';
    if (isPdf) {
      const text = await extractPdfText(await file.arrayBuffer());
      if (text.trim().length < 20) {
        throw new Error('这个 PDF 没有提取到足够的文字（可能是扫描件、图片型 PDF 或特殊字体）。请先转成 .md / .txt，或粘贴正文。');
      }
      return { name, kind: 'pdf', text: text.slice(0, MAX_SOURCE_CHARS), truncated: text.length > MAX_SOURCE_CHARS };
    }
    if (!/\.(md|markdown|txt|text)$/i.test(name)) throw new Error('只支持 .md、.txt、.pdf。');
    const buffer = await file.arrayBuffer();
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      try {
        text = new TextDecoder('gb18030').decode(buffer);
      } catch {
        text = new TextDecoder('utf-8').decode(buffer);
      }
    }
    return { name, kind: /\.(md|markdown)$/i.test(name) ? 'md' : 'text', text: text.slice(0, MAX_SOURCE_CHARS), truncated: text.length > MAX_SOURCE_CHARS };
  }

  DnD.Scenario = {
    FORMAT,
    VERSION,
    RESEARCH_TOOLS,
    init,
    info,
    reload,
    list,
    get,
    save,
    remove,
    duplicate,
    metadata,
    normalize,
    validate,
    parseJson,
    importJson,
    exportJson,
    exportable,
    createState,
    applyStartingItems,
    toGame,
    contentForGame,
    scenarioLabel,
    systemPrompt,
    generationPrompt,
    repairPrompt,
    revisionPrompt,
    extractPdfText,
    readUpload,
    MAX_SOURCE_CHARS,
    MAX_WORLD_SEED_PER_KIND,
    MAX_WORLD_SEED_TOTAL,
    MAX_WORLD_SEED_BODY,
    DEFAULT_SCENARIO_CONTEXT_BUDGET_TOKENS,
    normalizeWorldSeed
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
