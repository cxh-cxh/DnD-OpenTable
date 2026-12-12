/*
 * DnD Open Table — scenario authoring workflow.
 * MIT License. No dependencies.
 *
 * A staged scenario builder: the outline, world, details, stats and review
 * stages are authored with a model-driven agent, validated by hard rules, and
 * assembled into a normal `dnd-open-scenario` package at the end.
 *
 * This module owns the draft model and its persistence. Stage normalizers,
 * validators, prompts, tools and the run loop are added by later slices but
 * live in this same module so `DnD.ScenarioWorkflow` stays one contract.
 *
 * Drafts are local authoring state, never game state. They live in IndexedDB
 * with a localStorage fallback and are not served by the static server.
 */
(function (global) {
  'use strict';

  const DnD = global.DnD || (global.DnD = {});

  const VERSION = 1;
  const STAGES = ['outline', 'world', 'details', 'stats', 'review'];
  const STAGE_LABELS = {
    outline: '大纲',
    world: '世界',
    details: '细节',
    stats: '数值',
    review: '汇总与修订'
  };
  const DEFAULT_CONTEXT_WINDOW = 200000;
  const MAX_CONTEXT_WINDOW = 2000000;
  const MIN_CONTEXT_WINDOW = 32000;

  // Per-stage output budgets (design 7.5): stage 1/4 8k, stage 2 12k,
  // stage 3/5 16k, never below 4k so a small profile cannot starve a stage.
  const STAGE_MAX_TOKENS = {
    outline: 8000,
    world: 12000,
    details: 16000,
    stats: 8000,
    review: 16000
  };
  const MIN_STAGE_MAX_TOKENS = 4096;

  // Tool result caps scale with the model window (design 7.8). Stage 5 may
  // read more per call; the cumulative cap stays clamped to 800k.
  const TOOL_SINGLE_MIN = 40000;
  const TOOL_SINGLE_MAX = 160000;
  const TOOL_SINGLE_MAX_REVIEW = 240000;
  const TOOL_CUMULATIVE_MIN = 240000;
  const TOOL_CUMULATIVE_MAX = 800000;

  const MODES = ['create', 'file', 'research', 'revise'];
  const DRAFT_STATUSES = ['active', 'saved', 'discarded'];
  // `approved` marks a reviewed stage; `stale` marks a stage invalidated by an
  // upstream edit (later UI slices set both).
  const STAGE_STATUSES = ['pending', 'draft', 'ready', 'approved', 'stale', 'error'];

  const MAX_CHAT_PER_STAGE = 40;
  const MAX_VERSIONS_PER_STAGE = 10;
  const MAX_AUDIT = 200;
  const MAX_CHAT_TEXT = 20000;
  const MAX_SOURCES = 30;
  const MAX_BRIEF_TEXT = 8000;
  const MAX_SOURCE_TEXT = 150000;
  const MAX_TITLE = 200;
  // Mirrors `DnD.Scenario`'s MAX_ID (121, web/js/scenario.js): the server id
  // pattern accepts up to 121 characters, so a base scenario id must never be
  // clipped to 120 — overwrite would then save a different package than the
  // dialog promised and continue would no longer find the draft's base.
  const MAX_SCENARIO_ID = 121;

  // Stage schema limits. The outline is skeleton-sized; the world is bounded by
  // the same worldSeed caps as the final scenario package.
  const MAX_OUTLINE_SESSIONS = 50;
  const MAX_OUTLINE_ENTITIES = 60; // locations / npcs
  const MAX_OUTLINE_QUESTS = 30;
  const MAX_OUTLINE_EVENTS = 100;
  const MAX_OUTLINE_FACTIONS = 30;
  const MAX_OUTLINE_ARCS = 20;
  const MAX_WORLD_SEED_PER_KIND = 30;
  const MAX_WORLD_SEED_TOTAL = 120;
  const MAX_WORLD_BODY = 8000;
  const MAX_SEED_QUESTS = 30;
  const MAX_SEED_NPCS = 60;
  const MAX_SEED_BOOKS = 60;
  const MAX_WORLD_EVENTS = 100;
  const MAX_CLOCKS = 20;
  const MAX_WORLD_TEXT = 2000;
  // Stage 2 incremental writes are batched: one tool call touches at most 12
  // entities so a model cannot dump a whole stage in a single result.
  const MAX_STAGE2_ITEMS = 12;
  // Stage 3 writes are incremental too: one detail call touches at most 12
  // records and one file call writes at most 30k characters.
  const MAX_STAGE3_ITEMS = 12;
  const MAX_STAGE3_FILE_CHARS = 30000;
  const MAX_DETAIL_DM_NOTES = 12000;
  const MAX_DETAIL_OPENING = 8000;
  const FILE_WRITE_MODES = ['replace', 'append', 'delete'];
  const DETAIL_TARGETS = ['worldEntity', 'event', 'check', 'enemy', 'book', 'dmNotes', 'start'];

  // Summary view caps: a summary is rendered in the UI and copied, so bodies
  // and files are clipped instead of dumping the whole draft.
  const MAX_SUMMARY_TEXT = 4000;
  const MAX_SUMMARY_FILE = 6000;
  // Player summaries only surface entity kinds the design lists as safe; DM
  // summaries additionally show every other worldSeed kind.
  const SUMMARY_ENTITY_KINDS = ['locations', 'npcs', 'factions', 'lore', 'handouts'];
  const SUMMARY_KIND_LABELS = {
    locations: '地点',
    routes: '路线',
    npcs: '人物',
    factions: '派系',
    books: '书籍',
    lore: '设定',
    handouts: '手札',
    items: '预设物品'
  };

  // Stage 3 (details) file caps mirror the final scenario package.
  const MAX_DETAIL_FILES = 48;
  const MAX_DETAIL_FILE_CHARS = 200000;
  const MAX_DETAIL_TOTAL_CHARS = 500000;
  const WORLD_DETAIL_KINDS = ['location', 'route', 'npc', 'faction', 'book', 'lore', 'handout', 'item'];

  // Read tool caps: summaries list ids/titles, bodies come from `entity` or
  // bounded line slices, and search returns short snippets rather than files.
  // The 39k content cap leaves room for the JSON envelope so a maximum-size
  // read serializes below the 40k single-result floor instead of tripping the
  // run loop's serialized-size guard.
  const READ_DEFAULT_LINES = 200;
  const READ_MAX_LINES = 400;
  const MAX_STAGE_READ_CHARS = 39000;
  // A file/source slice is bounded by characters as well as lines: one long
  // line must not exceed the single-result budget, and the envelope headroom
  // applies here too.
  const MAX_LINE_READ_CHARS = 39000;
  const MAX_ENTITY_READ_CHARS = 12000;
  const SEARCH_DEFAULT_LIMIT = 20;
  const SEARCH_MAX_LIMIT = 50;
  const MAX_PROBLEM_PREVIEW = 20;
  const READ_TARGETS = ['summary', 'stage', 'entity', 'file', 'source', 'problems'];
  const READ_ENTITY_KINDS = [
    'location', 'route', 'npc', 'faction', 'book', 'lore', 'handout', 'item',
    'session', 'event', 'check', 'enemy', 'quest'
  ];

  // Stage 4 (stats) enumerations mirror scenario.js and the travel schema.
  const CHECK_TYPES = ['check', 'save'];
  const ENEMY_ROLES = ['minion', 'standard', 'elite', 'boss'];
  const FALLBACK_XP_KEYS = [
    'none', 'flavor', 'dialogue_minor', 'dialogue_key', 'investigation',
    'confrontation', 'combat_minor', 'combat_major', 'side_quest_event', 'main_quest_event'
  ];
  const FALLBACK_DC_KEYS = ['very_easy', 'easy', 'medium', 'hard', 'very_hard'];
  const ROUTE_DANGERS = ['safe', 'unsafe'];
  const LOCATION_THREATS = ['safe', 'easy', 'medium', 'hard', 'deadly'];
  const MAX_KEY_ENEMY_COUNT = 24;
  const MAX_KEY_ENEMY_ATTACKS = 12;
  // Stage 4 writes are incremental like stages 2–3: at most 20 mechanic
  // records per call. Targets map to the stats collections they merge into.
  const MAX_STAGE4_ITEMS = 20;
  const STATS_TARGETS = [
    'session', 'event', 'check', 'enemy', 'fallback',
    'quest', 'route', 'location', 'book', 'item'
  ];
  const MAX_STATS_ROUTE_MINUTES = 100000;
  // Stage 5 can delete any one record, but never by cascade: an incoming
  // reference refuses the delete and lists what must be cleaned first.
  const DELETE_TARGETS = [
    'session', 'event', 'worldEntity', 'quest', 'book', 'check', 'enemy', 'file'
  ];
  // System reference ranges for key enemies (design 8.3): a fixed warning
  // baseline derived from the fallback examples for levels 1–4, never the
  // model's own fallback (so a bad fallback cannot justify bad enemies).
  const ENEMY_ROLE_REFERENCE = {
    minion: { cr: [0, 0.25], xp: [10, 25], hp: [4, 9], ac: [10, 12] },
    standard: { cr: [0.5, 1], xp: [50, 200], hp: [9, 18], ac: [11, 14] },
    elite: { cr: [2, 4], xp: [450, 1100], hp: [30, 60], ac: [14, 17] },
    boss: { cr: [5, 8], xp: [1800, 3900], hp: [60, 120], ac: [15, 18] }
  };
  const ENEMY_REFERENCE_MAX_LEVEL = 4;

  // Windows-reserved device names, matched case-insensitively on the stem
  // before the first dot (see scenario.js RESERVED_IDS).
  const RESERVED_PATH_IDS = new Set([
    'con', 'prn', 'aux', 'nul',
    'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
    'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9'
  ]);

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
  const STAGE2_WORLD_KINDS = WORLD_SEED_KINDS.map(([plural]) => plural);
  const STAGE2_SEED_ARRAYS = ['quests', 'npcs', 'books'];
  // Stage 3 targets map a singular detail kind/target to the array it appends to.
  const DETAIL_ARRAYS = {
    worldEntity: 'worldDetails',
    event: 'eventDetails',
    check: 'checkDetails',
    enemy: 'enemyDetails',
    book: 'bookDetails'
  };
  const WORLD_DETAIL_PLURALS = Object.fromEntries(WORLD_SEED_KINDS.map(([plural, kind]) => [kind, plural]));
  const STAGE2_REMOVE_KINDS = {
    quest: 'quests',
    quests: 'quests',
    npc: 'npcs',
    npcs: 'npcs',
    book: 'books',
    books: 'books'
  };
  // Effective-id fallbacks mirror the stage-2 normalizers so an id-less upsert
  // resolves to the same record across repeated calls instead of appending a
  // duplicate that only gains an id after normalization.
  const STAGE2_WORLD_KEY_FIELDS = ['title', 'name', 'label'];
  const STAGE2_SEED_KEY_FIELDS = {
    quests: ['title'],
    npcs: ['name', 'title'],
    books: ['title']
  };
  const STAGE2_EVENT_KEY_FIELDS = ['label'];
  const QUEST_CATEGORIES = ['main', 'side'];

  const DRAFT_STORE = {
    dbName: 'dnd-open-scenario-drafts',
    dbVersion: 1,
    storeName: 'drafts',
    lsKey: 'dnd-open.scenario-drafts.v1',
    lsFormat: 'dnd-open-scenario-drafts',
    lsField: 'drafts',
    version: 1,
    label: '剧本草稿'
  };

  /* ------------------------------------------------------------------ */
  /* Helpers                                                            */
  /* ------------------------------------------------------------------ */

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function text(value, max) {
    const s = String(value == null ? '' : value).trim();
    return s.length > max ? s.slice(0, max) : s;
  }

  function oneLine(value, max) {
    return text(value, max).replace(/\s+/g, ' ');
  }

  function asList(value) {
    return Array.isArray(value) ? value : [];
  }

  // A reference-like id: empty stays empty (never "untitled"), so `nextId`,
  // `sessionId`, `questId` and `locationId` keep their meaning when absent.
  function slugOr(value) {
    const s = oneLine(value, 120);
    return s ? DnD.slugify(s) : '';
  }

  // An entity id: falls back to a title/number when the explicit id is missing.
  function entityId(value, fallback) {
    const explicit = oneLine(value, 120);
    if (explicit) return DnD.slugify(explicit);
    return DnD.slugify(oneLine(fallback, 120) || 'untitled');
  }

  function timestamp(value, fallback) {
    const s = typeof value === 'string' ? value.trim() : '';
    return s || fallback || '';
  }

  function newDraftId() {
    return DnD.uid('draft').replace(/^draft_/, 'draft-');
  }

  /* ------------------------------------------------------------------ */
  /* Context budget                                                     */
  /* ------------------------------------------------------------------ */

  // Provider /models responses expose context length under a few names. Only
  // positive finite integers count; missing metadata stays 0 (unknown).
  function contextWindowFromMeta(meta) {
    if (isPlainObject(meta)) {
      for (const key of ['contextWindow', 'contextLength', 'context_length', 'maxContextLength', 'max_context_length']) {
        const value = DnD.intOr(meta[key], 0);
        if (value > 0) return value;
      }
      return 0;
    }
    const value = DnD.intOr(meta, 0);
    return value > 0 ? value : 0;
  }

  // `provider.modelMeta` is keyed by model id; `provider.models` may hold
  // strings or entries with an id/name plus context metadata.
  function providerContextWindow(provider, model) {
    if (!model) return 0;
    const meta = isPlainObject(provider && provider.modelMeta) ? provider.modelMeta : null;
    if (meta) {
      const direct = contextWindowFromMeta(meta[model]);
      if (direct) return direct;
    }
    for (const entry of asList(provider && provider.models)) {
      if (!isPlainObject(entry)) continue;
      const id = oneLine(entry.id || entry.name || entry.model, 200);
      if (id !== model) continue;
      const value = contextWindowFromMeta(entry);
      if (value) return value;
    }
    return 0;
  }

  // Precedence (design 7.8): explicit binding (or settings binding) ->
  // provider model metadata -> built-in default. 0/empty means auto; every
  // resolved window is clamped to 32k–2M.
  function resolveContextWindow(options) {
    const opts = isPlainObject(options) ? options : {};
    const assignment = isPlainObject(opts.assignment) ? opts.assignment : {};
    const settings = isPlainObject(opts.settings) ? opts.settings : {};
    const settingsBinding = isPlainObject(settings.assignments) && isPlainObject(settings.assignments.scenario)
      ? settings.assignments.scenario
      : {};
    const explicit = DnD.intOr(assignment.contextWindow, DnD.intOr(settingsBinding.contextWindow, 0));
    if (explicit > 0) return DnD.clamp(explicit, MIN_CONTEXT_WINDOW, MAX_CONTEXT_WINDOW);
    const provider = isPlainObject(opts.provider) ? opts.provider : {};
    const fromProvider = providerContextWindow(provider, oneLine(opts.model, 200));
    if (fromProvider > 0) return DnD.clamp(fromProvider, MIN_CONTEXT_WINDOW, MAX_CONTEXT_WINDOW);
    return DEFAULT_CONTEXT_WINDOW;
  }

  // Request maxTokens for a stage: stage budget capped by the profile value,
  // with a hard floor so an undersized profile still leaves room to answer.
  function stageMaxTokens(stage, profileMaxTokens) {
    const budget = STAGE_MAX_TOKENS[stage] || STAGE_MAX_TOKENS.outline;
    const profile = DnD.intOr(profileMaxTokens, 0);
    if (!(profile > 0)) return budget;
    return Math.max(MIN_STAGE_MAX_TOKENS, Math.min(budget, profile));
  }

  // Tool result caps derived from the resolved window. `single` bounds one
  // tool result; `cumulative` bounds a whole stage run.
  function toolResultLimits(stage, window) {
    const size = DnD.clamp(DnD.intOr(window, DEFAULT_CONTEXT_WINDOW), MIN_CONTEXT_WINDOW, MAX_CONTEXT_WINDOW);
    const singleMax = stage === 'review' ? TOOL_SINGLE_MAX_REVIEW : TOOL_SINGLE_MAX;
    return {
      single: DnD.clamp(Math.floor(size / 8), TOOL_SINGLE_MIN, singleMax),
      cumulative: DnD.clamp(Math.round(size * 1.5), TOOL_CUMULATIVE_MIN, TOOL_CUMULATIVE_MAX)
    };
  }

  function normalizeBrief(raw) {
    const input = isPlainObject(raw) ? raw : {};
    return {
      title: oneLine(input.title, MAX_TITLE),
      premise: text(input.premise, MAX_BRIEF_TEXT),
      tone: oneLine(input.tone, 200),
      playerIdentity: text(input.playerIdentity, MAX_BRIEF_TEXT),
      players: oneLine(input.players, 60) || '3–5',
      levelMin: DnD.clamp(DnD.intOr(input.levelMin, 1), 1, 20),
      levelMax: DnD.clamp(DnD.intOr(input.levelMax, 3), 1, 20),
      sessions: oneLine(input.sessions, 60) || '2–4',
      structure: input.structure === 'open' ? 'open' : 'linear',
      language: oneLine(input.language, 40) || '中文',
      notes: text(input.notes, MAX_BRIEF_TEXT),
      fileName: oneLine(input.fileName, 300),
      sourceText: text(input.sourceText, MAX_SOURCE_TEXT),
      sourceKind: oneLine(input.sourceKind, 40)
    };
  }

  function normalizeOrigin(raw) {
    const input = isPlainObject(raw) ? raw : {};
    return {
      kind: oneLine(input.kind, 40) || 'create',
      model: oneLine(input.model, 200),
      providerId: oneLine(input.providerId, 100),
      notes: text(input.notes, 2000)
    };
  }

  function normalizeSources(raw) {
    return asList(raw).slice(-MAX_SOURCES).map((entry) => {
      const source = isPlainObject(entry) ? entry : {};
      return {
        url: text(source.url, 2000),
        title: oneLine(source.title, 300),
        fetchedAt: timestamp(source.fetchedAt, '')
      };
    });
  }

  function normalizeChatMessage(raw) {
    if (!isPlainObject(raw)) return null;
    const role = ['user', 'assistant', 'system', 'tool'].includes(raw.role) ? raw.role : 'user';
    const message = { role, text: text(raw.text, MAX_CHAT_TEXT) };
    if (typeof raw.at === 'string' && raw.at.trim()) message.at = raw.at.trim();
    return message;
  }

  function normalizeChat(raw) {
    const input = isPlainObject(raw) ? raw : {};
    const out = {};
    for (const stage of STAGES) {
      out[stage] = asList(input[stage])
        .slice(-MAX_CHAT_PER_STAGE)
        .map(normalizeChatMessage)
        .filter(Boolean);
    }
    return out;
  }

  function normalizeVersions(raw) {
    const input = isPlainObject(raw) ? raw : {};
    const out = {};
    for (const stage of STAGES) {
      out[stage] = asList(input[stage])
        .slice(-MAX_VERSIONS_PER_STAGE)
        .filter((entry) => entry !== undefined)
        .map((entry) => DnD.deepClone(entry));
    }
    return out;
  }

  function normalizeAuditEntry(raw) {
    const entry = isPlainObject(raw) ? raw : {};
    return {
      at: timestamp(entry.at, ''),
      stage: STAGES.includes(entry.stage) ? entry.stage : '',
      tool: oneLine(entry.tool, 80),
      summary: text(entry.summary, 300),
      ok: entry.ok !== false
    };
  }

  function normalizeAudit(raw) {
    return asList(raw).slice(-MAX_AUDIT).map(normalizeAuditEntry);
  }

  function normalizeStage(raw, stage) {
    const input = isPlainObject(raw) ? raw : {};
    const out = {
      status: STAGE_STATUSES.includes(input.status) ? input.status : 'pending'
    };
    // The review stage has no authored data of its own; it reads the previous
    // four stages and the summary/version log.
    if (stage !== 'review') out.data = isPlainObject(input.data) ? DnD.deepClone(input.data) : null;
    out.updatedAt = timestamp(input.updatedAt, '');
    out.validation = isPlainObject(input.validation) ? DnD.deepClone(input.validation) : null;
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Draft model                                                        */
  /* ------------------------------------------------------------------ */

  function normalizeDraft(raw) {
    const input = isPlainObject(raw) ? raw : {};
    const now = DnD.nowIso();
    const createdAt = timestamp(input.createdAt, now);
    const draft = {
      version: VERSION,
      id: oneLine(input.id, 120) || newDraftId(),
      mode: MODES.includes(input.mode) ? input.mode : 'create',
      worldviewId: DnD.Worldview.normalizeId(input.worldviewId),
      brief: normalizeBrief(input.brief),
      status: DRAFT_STATUSES.includes(input.status) ? input.status : 'active',
      currentStage: STAGES.includes(input.currentStage) ? input.currentStage : STAGES[0],
      // A draft continued from a saved package remembers its source so the
      // final save can ask overwrite vs copy. Draft-only: assembly never reads it.
      baseScenarioId: oneLine(input.baseScenarioId, MAX_SCENARIO_ID),
      stages: {},
      summaryMode: input.summaryMode === 'dm' ? 'dm' : 'player',
      origin: normalizeOrigin(input.origin),
      sources: normalizeSources(input.sources),
      chat: normalizeChat(input.chat),
      versions: normalizeVersions(input.versions),
      audit: normalizeAudit(input.audit),
      createdAt,
      updatedAt: timestamp(input.updatedAt, createdAt)
    };
    const rawStages = isPlainObject(input.stages) ? input.stages : {};
    for (const stage of STAGES) draft.stages[stage] = normalizeStage(rawStages[stage], stage);
    return draft;
  }

  function createDraft(brief, options) {
    const input = isPlainObject(brief) ? brief : {};
    const opts = isPlainObject(options) ? options : {};
    const now = DnD.nowIso();
    const draft = {
      version: VERSION,
      id: newDraftId(),
      mode: MODES.includes(input.mode) ? input.mode : (MODES.includes(opts.mode) ? opts.mode : 'create'),
      worldviewId: DnD.Worldview.normalizeId(opts.worldviewId || input.worldviewId),
      brief: normalizeBrief({ ...input, structure: input.structure || opts.structure }),
      status: 'active',
      currentStage: STAGES[0],
      baseScenarioId: '',
      stages: {},
      summaryMode: 'player',
      origin: normalizeOrigin(opts.origin || {
        kind: 'create',
        model: opts.model,
        providerId: opts.providerId,
        notes: opts.notes
      }),
      sources: normalizeSources(opts.sources),
      chat: {},
      versions: {},
      audit: [],
      createdAt: now,
      updatedAt: now
    };
    for (const stage of STAGES) {
      draft.stages[stage] = normalizeStage(null, stage);
      draft.stages[stage].updatedAt = now;
      draft.chat[stage] = [];
      draft.versions[stage] = [];
    }
    return draft;
  }

  /* ------------------------------------------------------------------ */
  /* Stage normalizers                                                  */
  /* ------------------------------------------------------------------ */

  function normalizeOutlineMeta(raw) {
    const m = isPlainObject(raw) ? raw : {};
    const level = isPlainObject(m.level) ? m.level : {};
    const min = DnD.clamp(DnD.intOr(level.min, 1), 1, 20);
    const max = DnD.clamp(DnD.intOr(level.max, 3), min, 20);
    return {
      title: oneLine(m.title, MAX_TITLE),
      subtitle: oneLine(m.subtitle, MAX_TITLE),
      author: oneLine(m.author, 120),
      license: oneLine(m.license, 80),
      sourceUrl: oneLine(m.sourceUrl, 2000),
      tags: DnD.uniqueStrings(m.tags, 12, 40),
      level: { min, max },
      players: oneLine(m.players, 60),
      sessions: oneLine(m.sessions, 60),
      language: oneLine(m.language, 40),
      tone: oneLine(m.tone, 200),
      premise: text(m.premise, MAX_BRIEF_TEXT),
      playerIdentity: text(m.playerIdentity, MAX_BRIEF_TEXT)
    };
  }

  function normalizeOutlineSessions(raw) {
    return asList(raw).slice(0, MAX_OUTLINE_SESSIONS).map((entry, index) => {
      const s = isPlainObject(entry) ? entry : {};
      const number = DnD.intOr(s.number, index + 1);
      const title = oneLine(s.title, 160) || `Session ${number}`;
      return {
        id: entityId(s.id, `s${number}`),
        number,
        title,
        summary: text(s.summary, MAX_WORLD_TEXT),
        nextId: slugOr(s.nextId),
        questIds: DnD.uniqueStrings(s.questIds, 20, 120)
      };
    });
  }

  function normalizeOutlineLocations(raw) {
    return asList(raw).slice(0, MAX_OUTLINE_ENTITIES).map((entry, index) => {
      const l = isPlainObject(entry) ? entry : {};
      const title = oneLine(l.title, 160) || `Location ${index + 1}`;
      return {
        id: entityId(l.id, title),
        title,
        summary: text(l.summary, MAX_WORLD_TEXT),
        region: oneLine(l.region, 160),
        type: oneLine(l.type, 80)
      };
    });
  }

  function normalizeOutlineNpcs(raw) {
    return asList(raw).slice(0, MAX_OUTLINE_ENTITIES).map((entry, index) => {
      const n = isPlainObject(entry) ? entry : {};
      const name = oneLine(n.name, 160) || `NPC ${index + 1}`;
      return {
        id: entityId(n.id, name),
        name,
        role: oneLine(n.role, 200),
        motivation: text(n.motivation, MAX_WORLD_TEXT),
        secretHint: text(n.secretHint, MAX_WORLD_TEXT),
        locationId: slugOr(n.locationId)
      };
    });
  }

  function normalizeOutlineEvents(raw) {
    return asList(raw).slice(0, MAX_OUTLINE_EVENTS).map((entry, index) => {
      const e = isPlainObject(entry) ? entry : {};
      const label = oneLine(e.label, 160) || `Event ${index + 1}`;
      return {
        id: entityId(e.id, label),
        sessionId: slugOr(e.sessionId),
        label,
        kind: oneLine(e.kind, 40),
        once: e.once !== false,
        questId: slugOr(e.questId),
        description: text(e.description, MAX_WORLD_TEXT),
        trigger: text(e.trigger, 120)
      };
    });
  }

  function normalizeOutlineQuests(raw) {
    return asList(raw).slice(0, MAX_OUTLINE_QUESTS).map((entry, index) => {
      const q = isPlainObject(entry) ? entry : {};
      const title = oneLine(q.title, 160) || `Quest ${index + 1}`;
      return {
        id: entityId(q.id, title),
        title,
        category: QUEST_CATEGORIES.includes(q.category) ? q.category : 'main',
        objective: text(q.objective, MAX_WORLD_TEXT),
        reward: oneLine(q.reward, 500),
        notes: text(q.notes, MAX_WORLD_TEXT),
        sessionIds: DnD.uniqueStrings(q.sessionIds, 20, 120),
        // Draft-only marker: a quest promoted from stage 2 is removable there;
        // authored stage-1 quests stay protected. Final assembly uses seed.quests.
        derived: q.derived === true
      };
    });
  }

  function normalizeArcs(raw) {
    return asList(raw).slice(0, MAX_OUTLINE_ARCS).map((entry, index) => {
      const a = isPlainObject(entry) ? entry : {};
      const title = oneLine(a.title, 160) || `Arc ${index + 1}`;
      return {
        id: entityId(a.id, title),
        title,
        summary: text(a.summary, MAX_WORLD_TEXT),
        sessionIds: DnD.uniqueStrings(a.sessionIds, 50, 120)
      };
    });
  }

  function normalizeFactions(raw) {
    return asList(raw).slice(0, MAX_OUTLINE_FACTIONS).map((entry, index) => {
      const f = isPlainObject(entry) ? entry : {};
      const title = oneLine(f.title, 160) || `Faction ${index + 1}`;
      return {
        id: entityId(f.id, title),
        title,
        summary: text(f.summary, MAX_WORLD_TEXT),
        goal: oneLine(f.goal, 500),
        stance: oneLine(f.stance, 200)
      };
    });
  }

  function normalizeOutline(raw) {
    const input = isPlainObject(raw) ? raw : {};
    return {
      meta: normalizeOutlineMeta(input.meta),
      arcs: normalizeArcs(input.arcs),
      sessions: normalizeOutlineSessions(input.sessions),
      npcs: normalizeOutlineNpcs(input.npcs),
      locations: normalizeOutlineLocations(input.locations),
      events: normalizeOutlineEvents(input.events),
      quests: normalizeOutlineQuests(input.quests),
      factions: normalizeFactions(input.factions)
    };
  }

  function normalizeWorldEntity(raw, index, kind) {
    const e = isPlainObject(raw) ? raw : {};
    const title = oneLine(e.title || e.name, 160) || `${kind} ${index + 1}`;
    return {
      id: entityId(e.id, title),
      title,
      summary: oneLine(e.summary || e.description, 500),
      aliases: DnD.uniqueStrings(e.aliases, 20, 80),
      tags: DnD.uniqueStrings(e.tags, 12, 40),
      meta: isPlainObject(e.meta) ? DnD.deepClone(e.meta) : {},
      body: text(e.body, MAX_WORLD_BODY),
      visibility: e.visibility === 'players' || e.visibility === 'dm'
        ? e.visibility
        : (kind === 'handout' ? 'players' : 'dm'),
      secret: e.secret === true
    };
  }

  function normalizeWorldSeed(raw) {
    const input = isPlainObject(raw) ? raw : {};
    const out = {};
    let total = 0;
    for (const [plural, kind] of WORLD_SEED_KINDS) {
      out[plural] = asList(input[plural])
        .slice(0, MAX_WORLD_SEED_PER_KIND)
        .map((entry, index) => normalizeWorldEntity(entry, index, kind))
        .filter((entry) => {
          if (total >= MAX_WORLD_SEED_TOTAL) return false;
          total++;
          return true;
        });
    }
    return out;
  }

  function normalizeSeedQuest(raw, index) {
    const q = isPlainObject(raw) ? raw : {};
    const title = oneLine(q.title, 160) || `Quest ${index + 1}`;
    return {
      id: entityId(q.id, title),
      title,
      status: ['active', 'completed', 'failed'].includes(q.status) ? q.status : 'active',
      objective: text(q.objective, MAX_WORLD_TEXT),
      reward: oneLine(q.reward, 500),
      notes: text(q.notes, MAX_WORLD_TEXT),
      category: QUEST_CATEGORIES.includes(q.category) ? q.category : 'main',
      giver: slugOr(q.giver),
      sessions: DnD.uniqueStrings(q.sessions, 20, 80)
    };
  }

  function normalizeSeedNpc(raw, index) {
    const n = isPlainObject(raw) ? raw : {};
    const name = oneLine(n.name || n.title, 160) || `NPC ${index + 1}`;
    return {
      id: entityId(n.id, name),
      name,
      attitude: oneLine(n.attitude, 80) || 'neutral',
      location: oneLine(n.location, 160),
      notes: text(n.notes, 3000)
    };
  }

  function normalizeSeedBook(raw, index) {
    const b = isPlainObject(raw) ? raw : {};
    const title = oneLine(b.title, 160) || `Book ${index + 1}`;
    return {
      id: entityId(b.id, title),
      title,
      language: oneLine(b.language, 40),
      locations: DnD.uniqueStrings(b.locations, 20, 80),
      repeatable: b.repeatable !== false
    };
  }

  function normalizeClocks(raw) {
    const out = {};
    for (const [rawName, rawClock] of Object.entries(isPlainObject(raw) ? raw : {})) {
      const name = DnD.slugify(oneLine(rawName, 80));
      if (!name) continue;
      const clock = isPlainObject(rawClock) ? rawClock : {};
      const max = DnD.clamp(DnD.intOr(clock.max, 6), 1, 24);
      out[name] = {
        value: DnD.clamp(DnD.intOr(clock.value, 0), 0, max),
        max,
        label: oneLine(clock.label || rawName, 160)
      };
      if (Object.keys(out).length >= MAX_CLOCKS) break;
    }
    return out;
  }

  function normalizeSeed(raw) {
    const s = isPlainObject(raw) ? raw : {};
    return {
      quests: asList(s.quests).slice(0, MAX_SEED_QUESTS).map(normalizeSeedQuest),
      npcs: asList(s.npcs).slice(0, MAX_SEED_NPCS).map(normalizeSeedNpc),
      books: asList(s.books).slice(0, MAX_SEED_BOOKS).map(normalizeSeedBook),
      clocks: normalizeClocks(s.clocks),
      flags: isPlainObject(s.flags) ? DnD.deepClone(s.flags) : {},
      dmNotes: text(s.dmNotes, 12000)
    };
  }

  function normalizeWorldEvents(raw) {
    return asList(raw).slice(0, MAX_WORLD_EVENTS).map((entry, index) => {
      const e = isPlainObject(entry) ? entry : {};
      const label = oneLine(e.label, 160) || `Event ${index + 1}`;
      return {
        id: entityId(e.id, label),
        sessionId: slugOr(e.sessionId),
        label,
        kind: oneLine(e.kind, 40),
        once: e.once !== false,
        questId: slugOr(e.questId),
        description: text(e.description, MAX_WORLD_TEXT),
        trigger: text(e.trigger, 120)
      };
    });
  }

  function normalizeStart(raw) {
    const s = isPlainObject(raw) ? raw : {};
    return {
      currentLocation: oneLine(s.currentLocation || s.location, 160),
      region: oneLine(s.region, 200),
      inWorldDate: oneLine(s.inWorldDate || s.date, 100),
      timeOfDay: oneLine(s.timeOfDay || s.time, 60),
      weather: oneLine(s.weather, 100),
      sessionTitle: oneLine(s.sessionTitle || s.title, 160),
      opening: text(s.opening, 8000),
      items: DnD.normalizeInventory(Array.isArray(s.items) ? s.items : []),
      itemRecipients: (s.itemRecipients || s.itemsTo) === 'all' ? 'all' : 'human'
    };
  }

  function normalizeWorld(raw) {
    const input = isPlainObject(raw) ? raw : {};
    return {
      worldSeed: normalizeWorldSeed(input.worldSeed),
      seed: normalizeSeed(input.seed),
      events: normalizeWorldEvents(input.events),
      start: normalizeStart(input.start)
    };
  }

  /* ------------------------------------------------------------------ */
  /* Stage 3 details                                                    */
  /* ------------------------------------------------------------------ */

  // Scenario file paths live only under dm/ or players/, as .md/.txt, with no
  // `..`, no absolute path, no backslashes, no control characters, no Windows
  // device names, and never under players/memory/. Mirrors scenario.js safePath
  // (including stripping a leading `./`) plus the file tool's additional
  // restrictions.
  function safeScenarioPath(path) {
    if (typeof path !== 'string') return '';
    if (path.includes('\\')) return '';
    let p = path;
    if (p.startsWith('./')) p = p.slice(2);
    if (!/^(dm|players)\//.test(p)) return '';
    if (!/\.(md|txt)$/i.test(p)) return '';
    if (p.includes('..')) return '';
    if (p.startsWith('/')) return '';
    if (/[\u0000-\u001f\u007f]/.test(p)) return '';
    if (p.startsWith('players/memory/')) return '';
    const parts = p.split('/');
    for (const part of parts) {
      const lower = part.toLowerCase();
      if (RESERVED_PATH_IDS.has(lower.split('.')[0])) return '';
      if (lower === '__proto__' || lower === 'prototype' || lower === 'constructor') return '';
    }
    return p;
  }

  function normalizeDetailFiles(raw) {
    const files = {};
    let total = 0;
    let count = 0;
    for (const [rawPath, rawBody] of Object.entries(isPlainObject(raw) ? raw : {})) {
      if (count >= MAX_DETAIL_FILES) break;
      const path = safeScenarioPath(rawPath);
      if (!path || typeof rawBody !== 'string') continue;
      const body = rawBody.replace(/^\uFEFF/, '').replace(/\u0000/g, '');
      if (!body.trim()) continue;
      const clipped = body.slice(0, MAX_DETAIL_FILE_CHARS);
      if (total + clipped.length > MAX_DETAIL_TOTAL_CHARS) continue;
      files[path] = clipped;
      total += clipped.length;
      count++;
    }
    return files;
  }

  function normalizeWorldDetail(raw) {
    const d = isPlainObject(raw) ? raw : {};
    const kind = oneLine(d.kind, 40);
    if (!WORLD_DETAIL_KINDS.includes(kind)) return null;
    const id = slugOr(d.id);
    if (!id) return null;
    return { kind, id, body: text(d.body, MAX_WORLD_BODY) };
  }

  function normalizeEventDetail(raw) {
    const d = isPlainObject(raw) ? raw : {};
    return {
      sessionId: slugOr(d.sessionId),
      eventId: slugOr(d.eventId),
      description: text(d.description, MAX_WORLD_TEXT),
      clues: DnD.uniqueStrings(d.clues, 20, 400),
      alternatives: text(d.alternatives, MAX_WORLD_TEXT),
      failureForward: text(d.failureForward, MAX_WORLD_TEXT)
    };
  }

  function normalizeCheckDetail(raw) {
    const c = isPlainObject(raw) ? raw : {};
    return {
      sessionId: slugOr(c.sessionId),
      eventId: slugOr(c.eventId),
      checkId: slugOr(c.checkId),
      label: oneLine(c.label, 160),
      success: text(c.success, 1000),
      failure: text(c.failure, 1000),
      note: text(c.note, 1000)
    };
  }

  function normalizeEnemyDetail(raw) {
    const e = isPlainObject(raw) ? raw : {};
    return {
      sessionId: slugOr(e.sessionId),
      eventId: slugOr(e.eventId),
      enemyId: slugOr(e.enemyId),
      label: oneLine(e.label, 160),
      trigger: text(e.trigger, 300),
      notes: text(e.notes, 2000)
    };
  }

  function normalizeBookDetail(raw) {
    const b = isPlainObject(raw) ? raw : {};
    const id = slugOr(b.id);
    if (!id) return null;
    const onComplete = isPlainObject(b.onComplete || b.on_complete) ? b.onComplete || b.on_complete : {};
    return {
      id,
      description: text(b.description, 4000),
      possible_effects: text(b.possible_effects || b.possibleEffects, 4000),
      discoveries: asList(b.discoveries).map((entry) => (isPlainObject(entry) ? DnD.deepClone(entry) : null)).filter(Boolean),
      onComplete: DnD.deepClone(onComplete)
    };
  }

  function normalizeDetails(raw) {
    const input = isPlainObject(raw) ? raw : {};
    const start = isPlainObject(input.start) ? input.start : {};
    return {
      files: normalizeDetailFiles(input.files),
      worldDetails: asList(input.worldDetails).map(normalizeWorldDetail).filter(Boolean),
      eventDetails: asList(input.eventDetails).map(normalizeEventDetail),
      checkDetails: asList(input.checkDetails).map(normalizeCheckDetail),
      enemyDetails: asList(input.enemyDetails).map(normalizeEnemyDetail),
      bookDetails: asList(input.bookDetails).map(normalizeBookDetail).filter(Boolean),
      dmNotes: text(input.dmNotes, 12000),
      start: { opening: text(start.opening, 8000) }
    };
  }

  /* ------------------------------------------------------------------ */
  /* Stage 4 stats                                                      */
  /* ------------------------------------------------------------------ */

  // Stage 4 fills mechanics only: every record is keyed by an id that already
  // exists in stages 1–3, and no narrative field is touched here.
  function normalizeStatsAttack(raw) {
    if (!isPlainObject(raw)) return null;
    return {
      name: oneLine(raw.name, 80) || 'Weapon',
      bonus: DnD.intOr(raw.bonus, 0),
      damage: oneLine(raw.damage, 40)
    };
  }

  function normalizeStatsKeyEvent(raw) {
    const e = isPlainObject(raw) ? raw : {};
    return { id: slugOr(e.id), xp: Math.max(0, DnD.intOr(e.xp, 0)) };
  }

  function normalizeStatsKeyCheck(raw) {
    const c = isPlainObject(raw) ? raw : {};
    const type = CHECK_TYPES.includes(c.type) ? c.type : 'check';
    return {
      id: slugOr(c.id),
      type,
      ability: DnD.ABILITY_KEYS.includes(c.ability) ? c.ability : '',
      skill: type === 'check' && DnD.SKILLS.includes(c.skill) ? c.skill : '',
      dc: DnD.clamp(DnD.intOr(c.dc, 0), 0, 40)
    };
  }

  function normalizeStatsKeyEnemy(raw) {
    const e = isPlainObject(raw) ? raw : {};
    return {
      id: slugOr(e.id),
      count: DnD.clamp(DnD.intOr(e.count, 1), 1, MAX_KEY_ENEMY_COUNT),
      role: ENEMY_ROLES.includes(e.role) ? e.role : 'standard',
      cr: Math.max(0, DnD.numberOr(e.cr, 0)),
      xp: Math.max(0, DnD.intOr(e.xp, 0)),
      hp: Math.max(0, DnD.intOr(e.hp, 0)),
      ac: Math.max(0, DnD.intOr(e.ac, 0)),
      attacks: asList(e.attacks)
        .slice(0, MAX_KEY_ENEMY_ATTACKS)
        .map(normalizeStatsAttack)
        .filter(Boolean)
    };
  }

  function normalizeStatsFallbackAttack(raw) {
    const a = isPlainObject(raw) ? raw : {};
    const bonus = isPlainObject(a.bonus) ? a.bonus : {};
    const damage = asList(a.damage);
    const first = oneLine(damage[0], 40) || oneLine(a.damage, 40) || '1d6';
    const min = Math.max(0, DnD.intOr(bonus.min, 0));
    return {
      name: oneLine(a.name, 80) || 'Weapon',
      bonus: { min, max: Math.max(min, DnD.intOr(bonus.max, min)) },
      damage: [first, oneLine(damage[1], 40) || first]
    };
  }

  function normalizeStatsRange(raw, fallbackMax, numeric) {
    const r = isPlainObject(raw) ? raw : {};
    const read = numeric ? DnD.numberOr : DnD.intOr;
    const min = Math.max(0, read(r.min, 0));
    return { min, max: Math.max(min, read(r.max, fallbackMax)) };
  }

  function normalizeStatsFallbackEnemy(raw, role) {
    const e = isPlainObject(raw) ? raw : {};
    return {
      role,
      cr: normalizeStatsRange(e.cr, 1, true),
      xp: normalizeStatsRange(e.xp, 0),
      hp: normalizeStatsRange(e.hp, 0),
      ac: normalizeStatsRange(e.ac, 0),
      attacks: asList(e.attacks)
        .slice(0, MAX_KEY_ENEMY_ATTACKS)
        .map(normalizeStatsFallbackAttack)
        .filter(Boolean)
    };
  }

  function normalizeStatsFallback(raw) {
    const f = isPlainObject(raw) ? raw : {};
    const xp = isPlainObject(f.xp) ? f.xp : {};
    const dc = isPlainObject(f.dc) ? f.dc : {};
    const enemy = isPlainObject(f.enemy) ? f.enemy : {};
    return {
      xp: Object.fromEntries(FALLBACK_XP_KEYS.map((key) => [key, Math.max(0, DnD.intOr(xp[key], 0))])),
      dc: Object.fromEntries(FALLBACK_DC_KEYS.map((key) => [key, DnD.clamp(DnD.intOr(dc[key], 10), 1, 40)])),
      enemy: Object.fromEntries(ENEMY_ROLES.map((role) => [role, normalizeStatsFallbackEnemy(enemy[role], role)]))
    };
  }

  function normalizeStatsSession(raw) {
    const s = isPlainObject(raw) ? raw : {};
    return {
      id: slugOr(s.id),
      xpBudget: Math.max(0, DnD.intOr(s.xpBudget, 0)),
      keyEvents: asList(s.keyEvents).map(normalizeStatsKeyEvent),
      keyChecks: asList(s.keyChecks).map(normalizeStatsKeyCheck),
      keyEnemies: asList(s.keyEnemies).map(normalizeStatsKeyEnemy),
      // A missing authored fallback must stay missing so the raw stage-4
      // validator can reject it; assembly fills defaults later, not here.
      fallback: isPlainObject(s.fallback) ? normalizeStatsFallback(s.fallback) : null
    };
  }

  function normalizeStatsQuest(raw) {
    const q = isPlainObject(raw) ? raw : {};
    return {
      id: slugOr(q.id),
      xp: Math.max(0, DnD.intOr(q.xp, 0)),
      xpScope: DnD.XP_SCOPES.includes(q.xpScope) ? q.xpScope : 'party'
    };
  }

  // Book mechanics reuse the core book normalizer so check/save/onComplete keep
  // the same shape as the final scenario package. Stage 4 owns only xp and
  // abilities inside onComplete; spells, features, tags and notes are authored
  // by stage 3, so they are not read here.
  function normalizeStatsBook(raw) {
    const b = isPlainObject(raw) ? raw : {};
    const id = slugOr(b.id);
    if (!id) return null;
    const hasOnComplete = isPlainObject(b.onComplete) || isPlainObject(b.on_complete);
    const normalized = DnD.normalizeBooks([{
      id,
      title: id,
      minutes: b.minutes,
      check: b.check,
      save: b.save,
      on_complete: isPlainObject(b.onComplete) ? b.onComplete : b.on_complete
    }])[0];
    if (!normalized) return null;
    return {
      id,
      minutes: normalized.minutes,
      check: normalized.check,
      save: normalized.save,
      // Absent stats must not wipe an onComplete set by stage 3 book details.
      onComplete: hasOnComplete ? {
        xp: normalized.onComplete.xp,
        abilities: DnD.deepClone(normalized.onComplete.abilities)
      } : null
    };
  }

  function normalizeStatsRoute(raw) {
    const r = isPlainObject(raw) ? raw : {};
    return {
      id: slugOr(r.id),
      minutes: Math.max(0, DnD.intOr(r.minutes, 0)),
      danger: ROUTE_DANGERS.includes(r.danger) ? r.danger : 'unsafe',
      encounterChance: DnD.clamp(DnD.intOr(r.encounterChance, 0), 0, 100),
      waypoints: asList(r.waypoints).map((entry) => {
        const w = isPlainObject(entry) ? entry : {};
        return {
          atTravelMinute: Math.max(0, DnD.intOr(w.atTravelMinute, 0)),
          name: oneLine(w.name, 160),
          stop: w.stop === true
        };
      })
    };
  }

  function normalizeStatsLocation(raw) {
    const l = isPlainObject(raw) ? raw : {};
    return {
      id: slugOr(l.id),
      threat: LOCATION_THREATS.includes(l.threat) ? l.threat : '',
      level: DnD.clamp(DnD.intOr(l.level, 0), 0, 20)
    };
  }

  function normalizeStatsItem(raw) {
    const i = isPlainObject(raw) ? raw : {};
    const out = { id: slugOr(i.id) };
    if (i.tier !== undefined) out.tier = DnD.clamp(DnD.intOr(i.tier, 0), 0, 5);
    if (i.damage !== undefined) out.damage = DnD.normalizeInventoryItem({ name: 'preset', damage: i.damage }).damage;
    if (i.damageType !== undefined) out.damageType = oneLine(i.damageType, 40);
    if (i.weaponProperties !== undefined) out.weaponProperties = DnD.normalizeWeaponProperties(i.weaponProperties);
    if (i.requirements !== undefined) out.requirements = DnD.normalizeEquipmentRequirements(i.requirements);
    if (i.effects !== undefined) out.effects = DnD.normalizeEquipmentEffects(i.effects);
    if (i.price !== undefined) out.price = DnD.clamp(DnD.intOr(i.price, 0), 0, 1000000000);
    return out;
  }

  function normalizeStats(raw) {
    const input = isPlainObject(raw) ? raw : {};
    return {
      sessionPlan: asList(input.sessionPlan).map(normalizeStatsSession),
      quests: asList(input.quests).map(normalizeStatsQuest),
      books: asList(input.books).map(normalizeStatsBook).filter(Boolean),
      routes: asList(input.routes).map(normalizeStatsRoute),
      locations: asList(input.locations).map(normalizeStatsLocation),
      items: asList(input.items).map(normalizeStatsItem).filter((entry) => entry.id)
    };
  }

  /* ------------------------------------------------------------------ */
  /* Stage 2 seeding                                                    */
  /* ------------------------------------------------------------------ */

  function seedStage2(draft) {
    const outline = isPlainObject(draft && draft.stages && draft.stages.outline && draft.stages.outline.data)
      ? draft.stages.outline.data
      : {};
    const existing = draft && draft.stages && draft.stages.world && draft.stages.world.data
      ? draft.stages.world.data
      : null;
    const base = normalizeWorld(existing || {});

    const ids = (list) => new Set(asList(list).map((entry) => (isPlainObject(entry) ? entry.id : '')));

    for (const loc of asList(outline.locations)) {
      if (!ids(base.worldSeed.locations).has(loc.id)) {
        base.worldSeed.locations.push({
          id: loc.id,
          title: loc.title,
          summary: loc.summary,
          meta: { region: loc.region },
          body: '',
          visibility: 'dm',
          secret: false
        });
      }
    }
    for (const npc of asList(outline.npcs)) {
      if (!ids(base.worldSeed.npcs).has(npc.id)) {
        base.worldSeed.npcs.push({
          id: npc.id,
          title: npc.name,
          summary: '',
          meta: { npcId: npc.id },
          body: '',
          visibility: 'dm',
          secret: false
        });
      }
    }
    for (const faction of asList(outline.factions)) {
      if (!ids(base.worldSeed.factions).has(faction.id)) {
        base.worldSeed.factions.push({
          id: faction.id,
          title: faction.title,
          summary: faction.summary,
          meta: {},
          body: '',
          visibility: 'dm',
          secret: false
        });
      }
    }
    for (const quest of asList(outline.quests)) {
      if (!ids(base.seed.quests).has(quest.id)) {
        base.seed.quests.push({
          id: quest.id,
          title: quest.title,
          status: 'active',
          category: quest.category,
          objective: quest.objective,
          reward: quest.reward,
          notes: quest.notes,
          sessions: quest.sessionIds
        });
      }
    }

    draft.stages.world.data = normalizeWorld(base);
    if (draft.stages.world.status === 'pending') draft.stages.world.status = 'draft';
    draft.stages.world.updatedAt = DnD.nowIso();
    return draft;
  }

  /* ------------------------------------------------------------------ */
  /* Saved scenario → draft                                             */
  /* ------------------------------------------------------------------ */

  // A stage loaded from a saved package counts as already authored when it
  // carries content; an empty stage stays pending so the model can fill it.
  function importedStageHasContent(stage, data) {
    if (!isPlainObject(data)) return false;
    if (stage === 'outline') return asList(data.sessions).length > 0;
    if (stage === 'world') {
      const worldSeed = isPlainObject(data.worldSeed) ? data.worldSeed : {};
      const seed = isPlainObject(data.seed) ? data.seed : {};
      const start = isPlainObject(data.start) ? data.start : {};
      return WORLD_SEED_KINDS.some(([plural]) => asList(worldSeed[plural]).length > 0)
        || asList(seed.quests).length > 0
        || asList(seed.npcs).length > 0
        || asList(seed.books).length > 0
        || Object.keys(isPlainObject(seed.clocks) ? seed.clocks : {}).length > 0
        || Object.values(start).some((value) => text(value, 400));
    }
    if (stage === 'details') {
      return Object.keys(isPlainObject(data.files) ? data.files : {}).length > 0
        || asList(data.worldDetails).length > 0
        || asList(data.eventDetails).length > 0
        || asList(data.checkDetails).length > 0
        || asList(data.enemyDetails).length > 0
        || asList(data.bookDetails).length > 0
        || !!text(data.dmNotes, MAX_DETAIL_DM_NOTES)
        || !!text(data.start && data.start.opening, MAX_DETAIL_OPENING);
    }
    if (stage === 'stats') {
      return ['sessionPlan', 'quests', 'books', 'routes', 'locations']
        .some((key) => asList(data[key]).length > 0);
    }
    return false;
  }

  // Saved package ids are already slugs in practice, but imported packages can
  // carry display-style ids; resolve both to the normalized session id.
  function scenarioSessionResolver(plan) {
    const known = new Map();
    for (const session of asList(plan)) {
      const id = oneLine(session.id, 120);
      if (!id) continue;
      known.set(id, session.id);
      const slug = DnD.slugify(id);
      if (slug) known.set(slug, session.id);
    }
    return (value) => {
      const raw = oneLine(value, 120);
      if (!raw) return '';
      return known.get(raw) || known.get(DnD.slugify(raw)) || DnD.slugify(raw);
    };
  }

  // Facility entities (town shops, walls, sub-locations) stay in worldSeed but
  // do not become outline "major locations"; otherwise every shop would need a
  // threat/body and the outline would stop being an outline.
  function isFacilityEntity(entity) {
    return isPlainObject(entity) && isPlainObject(entity.meta) && entity.meta.facility === true;
  }

  // Composed event descriptions carry optional detail sections. Parsing them
  // back keeps clues/alternatives/failure-forward visible in the workflow and
  // avoids false "no clues / no non-combat path" warnings after a save.
  function parseEventDetailDescription(raw) {
    const out = { description: '', clues: [], alternatives: '', failureForward: '' };
    const base = [];
    for (const block of String(raw == null ? '' : raw).split(/\n{2,}/)) {
      const line = block.trim();
      if (line.startsWith('线索：')) {
        out.clues = line.slice(3).split('；').map((entry) => entry.trim()).filter(Boolean);
      } else if (line.startsWith('替代路径：')) {
        out.alternatives = line.slice(5).trim();
      } else if (line.startsWith('失败推进：')) {
        out.failureForward = line.slice(5).trim();
      } else if (line) {
        base.push(line);
      }
    }
    out.description = base.join('\n\n').trim();
    return out;
  }

  // Map a saved `dnd-open-scenario` package into a five-stage draft. The saved
  // package is only read: `copy` is deep-cloned before normalization, so the
  // caller's object is never mutated. `seed.quests.sessions` is the quest →
  // session truth; `sessionPlan[].questIds` is only a fallback for packages
  // without seed quests.
  function draftFromScenario(raw, options) {
    const opts = isPlainObject(options) ? options : {};
    const copy = DnD.deepClone(isPlainObject(raw) ? raw : {});
    const scenario = DnD.Scenario && typeof DnD.Scenario.normalize === 'function'
      ? DnD.Scenario.normalize(copy)
      : copy;
    const sourceMeta = isPlainObject(scenario.meta) ? scenario.meta : scenario;
    const level = isPlainObject(sourceMeta.level) ? sourceMeta.level : {};
    const start = isPlainObject(scenario.start) ? scenario.start : {};
    const seed = isPlainObject(scenario.seed) ? scenario.seed : {};
    const worldSeed = isPlainObject(scenario.worldSeed) ? scenario.worldSeed : {};
    const locationById = new Map(asList(worldSeed.locations).map((location) => [location.id, location]));
    // Facility locations stay out of the outline, but their NPCs must not be
    // dropped. Point those NPCs at the facility's parent hub; this also makes
    // a facility NPC that lacks meta.facility resolve correctly.
    const outlineLocationId = (value) => {
      const id = oneLine(value, 120);
      if (!id) return '';
      const location = locationById.get(id);
      if (!location || !isFacilityEntity(location)) return id;
      return oneLine(location.meta && location.meta.parent, 120) || id;
    };
    const origin = isPlainObject(scenario.origin) ? scenario.origin : {};
    const plan = asList(scenario.sessionPlan);
    const seedQuests = asList(seed.quests);
    // `DnD.Scenario.normalize` drops unknown worldSeed kinds, so arcs must be
    // read from the defensive copy to survive a package that carries them.
    const arcs = isPlainObject(copy.worldSeed) ? asList(copy.worldSeed.arcs) : asList(worldSeed.arcs);
    const resolveSessionId = scenarioSessionResolver(plan);

    const questSessions = new Map();
    for (const quest of seedQuests) {
      const id = oneLine(quest.id, 120);
      if (!id) continue;
      questSessions.set(id, DnD.uniqueStrings(asList(quest.sessions).map(resolveSessionId), 20, 120));
    }
    // Fallback only: infer a quest's sessions from sessionPlan when the seed
    // quest has no explicit sessions.
    const planQuestSessions = new Map();
    for (const session of plan) {
      for (const rawQuestId of asList(session.questIds)) {
        const questId = oneLine(rawQuestId, 120);
        if (!questId) continue;
        if (!planQuestSessions.has(questId)) planQuestSessions.set(questId, []);
        if (!planQuestSessions.get(questId).includes(session.id)) planQuestSessions.get(questId).push(session.id);
      }
    }
    const questSessionIds = (quest) => {
      const id = oneLine(quest.id, 120);
      const explicit = questSessions.get(id) || [];
      return explicit.length ? explicit : (planQuestSessions.get(id) || []);
    };

    // Session → quest ids derives from seed.quests.sessions; a package without
    // seed quests keeps the sessionPlan list instead of dropping the link.
    const sessionQuests = new Map();
    for (const quest of seedQuests) {
      const id = oneLine(quest.id, 120);
      if (!id) continue;
      for (const sessionId of questSessionIds(quest)) {
        if (!sessionQuests.has(sessionId)) sessionQuests.set(sessionId, []);
        if (!sessionQuests.get(sessionId).includes(id)) sessionQuests.get(sessionId).push(id);
      }
    }
    // Seed truth wins, but a stale sessionPlan.questIds must stay visible in
    // review instead of silently disappearing. This is a warning, not a
    // problem: the mapper already corrected the links.
    const questLinkWarnings = [];
    if (seedQuests.length) {
      for (const session of plan) {
        const expected = (sessionQuests.get(session.id) || []).slice().sort();
        const actual = asList(session.questIds)
          .map((id) => oneLine(id, 120))
          .filter(Boolean)
          .sort();
        if (expected.join('\u0000') !== actual.join('\u0000')) {
          questLinkWarnings.push(
            `session '${session.id}' 的 sessionPlan.questIds 与 seed.quests.sessions 不一致；已按 seed.quests 校正。`
          );
        }
      }
    }

    const outlineEvents = [];
    const eventDetails = [];
    const checkDetails = [];
    const enemyDetails = [];
    for (const session of plan) {
      const sessionId = session.id;
      for (const event of asList(session.keyEvents)) {
        outlineEvents.push({
          sessionId,
          id: event.id,
          label: event.label,
          kind: event.kind,
          once: event.once !== false,
          questId: event.questId,
          trigger: event.trigger,
          description: event.description
        });
        const parsed = parseEventDetailDescription(event.description);
        eventDetails.push({
          sessionId,
          eventId: event.id,
          description: parsed.description,
          clues: parsed.clues,
          alternatives: parsed.alternatives,
          failureForward: parsed.failureForward
        });
      }
      for (const check of asList(session.keyChecks)) {
        checkDetails.push({
          sessionId,
          eventId: check.eventId,
          checkId: check.id,
          label: check.label,
          success: check.success,
          failure: check.failure,
          note: check.note
        });
      }
      for (const enemy of asList(session.keyEnemies)) {
        enemyDetails.push({
          sessionId,
          eventId: enemy.eventId,
          enemyId: enemy.id,
          label: enemy.label,
          trigger: enemy.trigger,
          notes: enemy.notes
        });
      }
    }

    // Stage 3 owns narrative/effects; Stage 4 owns xp/abilities. Keep the
    // fields stage 4 does not own so a round-trip does not lose them.
    const bookDetails = asList(seed.books).map((book) => {
      const onComplete = isPlainObject(book.onComplete) ? book.onComplete : {};
      const effects = {};
      for (const key of ['spells', 'cantrips', 'features', 'tags', 'notes', 'conditions', 'exhaustion', 'hp']) {
        if (onComplete[key] !== undefined) effects[key] = DnD.deepClone(onComplete[key]);
      }
      return {
        id: book.id,
        description: book.description,
        possible_effects: book.possibleEffects || book.possible_effects,
        discoveries: DnD.deepClone(asList(book.discoveries)),
        onComplete: effects
      };
    });

    const worldDetails = [];
    for (const [plural, kind] of WORLD_SEED_KINDS) {
      for (const entity of asList(worldSeed[plural])) {
        if (!isPlainObject(entity) || !entity.id) continue;
        // Only a real body is a Stage 3 detail. Emitting empty rows would mark
        // the details stage approved with nothing authored and hide the gap.
        if (!text(entity.body, MAX_WORLD_BODY)) continue;
        worldDetails.push({ kind, id: entity.id, body: entity.body });
      }
    }

    const outline = normalizeOutline({
      meta: {
        title: sourceMeta.title,
        subtitle: sourceMeta.subtitle,
        author: sourceMeta.author,
        license: sourceMeta.license,
        sourceUrl: sourceMeta.sourceUrl,
        tags: sourceMeta.tags,
        level: { min: level.min, max: level.max },
        players: sourceMeta.players,
        sessions: sourceMeta.sessions,
        language: sourceMeta.language,
        tone: sourceMeta.tone,
        premise: sourceMeta.premise,
        playerIdentity: sourceMeta.playerIdentity
      },
      sessions: plan.map((session) => ({
        id: session.id,
        number: session.number,
        title: session.title,
        summary: session.summary,
        nextId: session.nextId,
        questIds: seedQuests.length
          ? (sessionQuests.get(session.id) || [])
          : asList(session.questIds)
      })),
      events: outlineEvents,
      quests: seedQuests.map((quest) => ({
        id: quest.id,
        title: quest.title,
        category: quest.category,
        objective: quest.objective,
        reward: quest.reward,
        notes: quest.notes,
        sessionIds: questSessionIds(quest)
      })),
      npcs: asList(worldSeed.npcs).map((npc) => {
        const meta = isPlainObject(npc.meta) ? npc.meta : {};
        return {
          id: npc.id,
          name: npc.title,
          role: npc.summary,
          motivation: npc.body,
          locationId: outlineLocationId(meta.locationId || meta.location)
        };
      }),
      locations: asList(worldSeed.locations).filter((location) => !isFacilityEntity(location)).map((location) => {
        const meta = isPlainObject(location.meta) ? location.meta : {};
        return {
          id: location.id,
          title: location.title,
          summary: location.summary,
          region: meta.region,
          type: meta.type
        };
      }),
      factions: asList(worldSeed.factions).map((faction) => {
        const meta = isPlainObject(faction.meta) ? faction.meta : {};
        return {
          id: faction.id,
          title: faction.title,
          summary: faction.summary,
          goal: meta.goal,
          stance: meta.stance
        };
      }),
      arcs
    });

    // Saved key events live in the outline. Stage 2 `events` stays empty so
    // Stage 5 assembly cannot see (and duplicate) the same ids twice.
    const world = normalizeWorld({
      worldSeed,
      seed,
      events: [],
      start
    });

    const details = normalizeDetails({
      files: isPlainObject(scenario.files) ? DnD.deepClone(scenario.files) : {},
      worldDetails,
      eventDetails,
      checkDetails,
      enemyDetails,
      bookDetails,
      dmNotes: seed.dmNotes,
      start: { opening: start.opening }
    });

    const stats = normalizeStats({
      sessionPlan: plan.map((session) => ({
        id: session.id,
        xpBudget: session.xpBudget,
        keyEvents: asList(session.keyEvents).map((event) => ({ id: event.id, xp: event.xp })),
        keyChecks: asList(session.keyChecks).map((check) => ({
          id: check.id,
          type: check.type,
          ability: check.ability,
          skill: check.skill,
          dc: check.dc
        })),
        keyEnemies: asList(session.keyEnemies).map((enemy) => ({
          id: enemy.id,
          count: enemy.count,
          role: enemy.role,
          cr: enemy.cr,
          xp: enemy.xp,
          hp: enemy.hp,
          ac: enemy.ac,
          attacks: DnD.deepClone(asList(enemy.attacks))
        })),
        fallback: isPlainObject(session.fallback) ? DnD.deepClone(session.fallback) : null
      })),
      quests: seedQuests.map((quest) => ({
        id: quest.id,
        xp: quest.xp,
        xpScope: quest.xpScope
      })),
      books: asList(seed.books).map((book) => ({
        id: book.id,
        minutes: book.minutes,
        check: DnD.deepClone(book.check),
        save: DnD.deepClone(book.save),
        onComplete: isPlainObject(book.onComplete) ? {
          xp: book.onComplete.xp,
          abilities: DnD.deepClone(book.onComplete.abilities)
        } : null
      })),
      routes: asList(worldSeed.routes).map((route) => {
        const meta = isPlainObject(route.meta) ? route.meta : {};
        return {
          id: route.id,
          minutes: meta.minutes,
          danger: meta.danger,
          encounterChance: meta.encounterChance,
          waypoints: DnD.deepClone(asList(meta.waypoints))
        };
      }),
      locations: asList(worldSeed.locations).map((location) => {
        const meta = isPlainObject(location.meta) ? location.meta : {};
        return { id: location.id, threat: meta.threat, level: meta.level };
      })
    });

    const tags = asList(scenario.tags).map((tag) => oneLine(tag, 40).toLowerCase());
    const inferredStructure = opts.structure === 'open' || opts.structure === 'linear'
      ? opts.structure
      : (tags.includes('open-world') || tags.includes('sandbox') || tags.includes('open table') ? 'open' : 'linear');
    const draft = createDraft({
      mode: 'revise',
      title: sourceMeta.title,
      premise: sourceMeta.premise,
      tone: sourceMeta.tone,
      playerIdentity: sourceMeta.playerIdentity,
      players: sourceMeta.players,
      levelMin: level.min,
      levelMax: level.max,
      sessions: sourceMeta.sessions,
      language: sourceMeta.language,
      structure: inferredStructure,
      notes: ''
    }, {
      origin,
      sources: asList(origin.sourceUrls).map((url) => ({ url })),
      worldviewId: scenario.worldviewId
    });
    draft.baseScenarioId = oneLine(scenario.id, MAX_SCENARIO_ID);

    const now = DnD.nowIso();
    const imported = { outline, world, details, stats };
    for (const stage of ['outline', 'world', 'details', 'stats']) {
      const entry = draft.stages[stage];
      entry.data = imported[stage];
      entry.status = importedStageHasContent(stage, imported[stage]) ? 'approved' : 'pending';
      entry.updatedAt = now;
    }

    draft.currentStage = 'review';
    const validation = validateDraft(draft);
    for (const warning of questLinkWarnings) {
      if (!validation.warnings.includes(warning)) validation.warnings.push(warning);
    }
    const review = draft.stages.review;
    review.status = validation.ok ? 'ready' : 'draft';
    review.validation = DnD.deepClone(validation);
    review.updatedAt = now;
    const title = oneLine(sourceMeta.title, MAX_TITLE) || '未命名剧本';
    draft.chat.review = [{
      role: 'assistant',
      text: `已从剧本《${title}》载入五个阶段。核对后可以覆盖原剧本或保存为副本；右侧对话仍可继续修改任意阶段。`,
      at: now
    }];
    draft.audit.push({
      at: now,
      stage: 'review',
      tool: 'draft_from_scenario',
      summary: `从剧本《${title}》载入草稿`,
      ok: true
    });
    return normalizeDraft(draft);
  }

  /* ------------------------------------------------------------------ */
  /* Stage validation                                                   */
  /* ------------------------------------------------------------------ */

  function validateOutline(raw, options) {
    const data = isPlainObject(raw) ? raw : {};
    const opts = isPlainObject(options) ? options : {};
    const openWorld = opts.structure === 'open';
    const problems = [];
    const warnings = [];
    const meta = isPlainObject(data.meta) ? data.meta : {};
    const sessions = asList(data.sessions);
    const locations = asList(data.locations);
    const npcs = asList(data.npcs);
    const events = asList(data.events);
    const quests = asList(data.quests);
    const factions = asList(data.factions);
    const arcs = asList(data.arcs);

    if (!text(meta.title)) problems.push('meta.title 不能为空。');
    if (!text(meta.premise)) problems.push('meta.premise 不能为空。');
    const level = isPlainObject(meta.level) ? meta.level : {};
    const min = DnD.intOr(level.min, 0);
    const max = DnD.intOr(level.max, 0);
    if (!(min >= 1 && min <= 20 && max >= min && max <= 20)) {
      problems.push(`meta.level 无效 (min=${min}, max=${max})。`);
    }

    if (!sessions.length) problems.push('至少需要 1 个 session。');

    const sessionIds = new Set();
    const locationIds = new Set();
    const questIds = new Set();
    const seen = { sessions: new Set(), locations: new Set(), npcs: new Set(), events: new Set(), quests: new Set(), factions: new Set(), arcs: new Set() };

    for (const s of sessions) {
      if (!s.id) problems.push('session 缺少 id。');
      else {
        if (seen.sessions.has(s.id)) problems.push(`session.id 重复: ${s.id}。`);
        seen.sessions.add(s.id);
        sessionIds.add(s.id);
      }
    }
    for (const l of locations) {
      if (!l.id) problems.push('location 缺少 id。');
      else {
        if (seen.locations.has(l.id)) problems.push(`location.id 重复: ${l.id}。`);
        seen.locations.add(l.id);
        locationIds.add(l.id);
      }
    }
    for (const n of npcs) {
      if (!n.id) problems.push('npc 缺少 id。');
      else if (seen.npcs.has(n.id)) problems.push(`npc.id 重复: ${n.id}。`);
      seen.npcs.add(n.id);
    }
    for (const e of events) {
      if (!e.id) problems.push('event 缺少 id。');
      else if (seen.events.has(e.id)) problems.push(`event.id 重复: ${e.id}。`);
      seen.events.add(e.id);
    }
    for (const q of quests) {
      if (!q.id) problems.push('quest 缺少 id。');
      else {
        if (seen.quests.has(q.id)) problems.push(`quest.id 重复: ${q.id}。`);
        seen.quests.add(q.id);
        questIds.add(q.id);
      }
    }
    for (const f of factions) {
      if (!f.id) problems.push('faction 缺少 id。');
      else if (seen.factions.has(f.id)) problems.push(`faction.id 重复: ${f.id}。`);
      seen.factions.add(f.id);
    }
    for (const a of arcs) {
      if (!a.id) problems.push('arc 缺少 id。');
      else if (seen.arcs.has(a.id)) problems.push(`arc.id 重复: ${a.id}。`);
      seen.arcs.add(a.id);
    }

    sessions.forEach((s, i) => {
      if (s.number !== i + 1) {
        problems.push(`session 编号不连续: '${s.title || s.id}' 应为 ${i + 1}，实际 ${s.number}。`);
      }
      const expectedNext = sessions[i + 1] ? sessions[i + 1].id : '';
      if ((s.nextId || '') !== expectedNext) {
        problems.push(`session.nextId 不是线性指向下一个 session: '${s.id}'。`);
      }
    });

    for (const e of events) {
      if (!e.sessionId || !sessionIds.has(e.sessionId)) {
        problems.push(`event.sessionId 引用不存在的 session: '${e.sessionId || '(空)'}' (event ${e.id})。`);
      }
      if (e.questId && !questIds.has(e.questId)) {
        problems.push(`event.questId 引用不存在的 quest: '${e.questId}' (event ${e.id})。`);
      }
      // `trigger` is a retrieval index, not the event itself: a missing or long
      // one weakens search without breaking the package, so it is a warning.
      const trigger = text(e.trigger);
      if (!trigger || trigger.length > 100) {
        warnings.push(`event '${e.label || e.id}' 的 trigger 缺失或超过 100 字；只写何时/何地/谁/为什么，完整事件写在 description。`);
      }
    }
    for (const q of quests) {
      for (const sid of q.sessionIds) {
        if (!sessionIds.has(sid)) problems.push(`quest.sessionIds 引用不存在的 session: '${sid}' (quest ${q.id})。`);
      }
    }
    for (const s of sessions) {
      for (const qid of s.questIds) {
        if (!questIds.has(qid)) problems.push(`session.questIds 引用不存在的 quest: '${qid}' (session ${s.id})。`);
      }
    }
    for (const n of npcs) {
      if (n.locationId && !locationIds.has(n.locationId)) {
        problems.push(`npc.locationId 引用不存在的地点: '${n.locationId}' (npc ${n.id})。`);
      }
    }

    if (npcs.length < 3) warnings.push('主要 NPC 少于 3 个。');
    if (locations.length < 3) warnings.push('主要地点少于 3 个。');
    if (sessions.some((s) => events.filter((e) => e.sessionId === s.id).length < 2)) {
      warnings.push('存在每 session 关键事件少于 2 个的情况。');
    }
    if (quests.length && !quests.some((q) => q.category === 'main')) warnings.push('没有主线任务。');
    if (!factions.length) warnings.push('没有派系。');

    if (openWorld) {
      if (locations.length < 6) warnings.push('开放世界建议至少 6 个地点。');
      if (factions.length < 2) warnings.push('开放世界建议至少 2 个派系。');
      if (quests.length && !quests.some((q) => q.category === 'side')) warnings.push('开放世界没有支线任务；建议至少 1 条。');
      if (events.length < 8) warnings.push('开放世界建议至少 8 个关键事件。');
    }

    const coverage = {
      sessions: sessions.length,
      npcs: npcs.length,
      locations: locations.length,
      events: events.length,
      quests: quests.length,
      factions: factions.length
    };

    return { ok: problems.length === 0, problems, warnings, coverage };
  }

  function validateWorld(draft, options) {
    const opts = isPlainObject(options) ? options : {};
    const includeCoverage = opts.coverage !== false;
    const problems = [];
    const warnings = [];
    const outline = isPlainObject(draft && draft.stages && draft.stages.outline && draft.stages.outline.data)
      ? draft.stages.outline.data
      : {};
    const data = isPlainObject(draft && draft.stages && draft.stages.world && draft.stages.world.data)
      ? draft.stages.world.data
      : null;
    const worldSeed = data && isPlainObject(data.worldSeed) ? data.worldSeed : {};
    const seed = data && isPlainObject(data.seed) ? data.seed : {};
    const events = data ? asList(data.events) : [];
    const start = data && isPlainObject(data.start) ? data.start : {};
    const openWorld = draft && draft.brief && draft.brief.structure === 'open';

    const sessionIds = new Set(asList(outline.sessions).map((s) => (isPlainObject(s) ? s.id : '')));

    // worldSeed kinds, id uniqueness, per-kind caps and entity safety fields.
    let worldTotal = 0;
    for (const [plural] of WORLD_SEED_KINDS) {
      const list = asList(worldSeed[plural]);
      worldTotal += list.length;
      if (list.length > MAX_WORLD_SEED_PER_KIND) {
        problems.push(`worldSeed.${plural} 超过数量上限 ${MAX_WORLD_SEED_PER_KIND}。`);
      }
      const seen = new Set();
      for (const e of list) {
        if (!e.id) problems.push(`worldSeed.${plural} 缺少 id。`);
        else if (seen.has(e.id)) problems.push(`worldSeed.${plural}.id 重复: ${e.id}。`);
        if (e.id) seen.add(e.id);
        if (e.visibility !== 'dm' && e.visibility !== 'players') {
          problems.push(`worldSeed.${plural}[${e.id || '?'}].visibility 必须是 dm 或 players。`);
        }
        if (typeof e.secret !== 'boolean') {
          problems.push(`worldSeed.${plural}[${e.id || '?'}].secret 必须是布尔值。`);
        }
      }
    }
    if (worldTotal > MAX_WORLD_SEED_TOTAL) {
      problems.push(`worldSeed 实体总数超过 ${MAX_WORLD_SEED_TOTAL}。`);
    }

    // Route endpoints must be non-empty and resolve to a location title or id.
    const locationIds = new Set();
    const locationTitles = new Set();
    for (const l of asList(worldSeed.locations)) {
      if (l.id) locationIds.add(l.id);
      if (l.title) locationTitles.add(String(l.title).toLowerCase());
    }
    for (const r of asList(worldSeed.routes)) {
      const meta = isPlainObject(r.meta) ? r.meta : {};
      for (const end of ['from', 'to']) {
        const value = oneLine(meta[end], 160);
        if (!value) {
          problems.push(`route.meta.${end} 不能为空 (route ${r.id})。`);
          continue;
        }
        if (!locationIds.has(DnD.slugify(value)) && !locationTitles.has(value.toLowerCase())) {
          problems.push(`route.meta.${end} 无法解析为地点: '${value}' (route ${r.id})。`);
        }
      }
    }

    // seed.quests session refs.
    const questIds = new Set(asList(seed.quests).map((q) => (isPlainObject(q) ? q.id : '')));
    for (const q of asList(seed.quests)) {
      for (const sid of asList(q.sessions)) {
        if (!sessionIds.has(sid)) problems.push(`seed.quests.sessions 引用不存在的 session: '${sid}' (quest ${q.id})。`);
      }
    }

    // world.events session refs and id collision with outline events.
    const outlineEventIds = new Set(asList(outline.events).map((e) => (isPlainObject(e) ? e.id : '')));
    for (const e of events) {
      if (!e.sessionId || !sessionIds.has(e.sessionId)) {
        problems.push(`world.events.sessionId 引用不存在的 session: '${e.sessionId || '(空)'}' (event ${e.id})。`);
      }
      if (outlineEventIds.has(e.id)) problems.push(`world.events.id 与大纲事件冲突: '${e.id}'。`);
      if (e.questId && !questIds.has(e.questId)) {
        problems.push(`world.events.questId 引用不存在的 quest: '${e.questId}'。`);
      }
      const trigger = text(e.trigger);
      if (!trigger || trigger.length > 100) {
        warnings.push(`world.events '${e.label || e.id}' 的 trigger 缺失或超过 100 字；只写何时/何地/谁/为什么，完整事件写在 description。`);
      }
    }

    // clocks range.
    for (const [name, clock] of Object.entries(seed && isPlainObject(seed.clocks) ? seed.clocks : {})) {
      if (!isPlainObject(clock)) continue;
      if (!(clock.max >= 1 && clock.max <= 24)) problems.push(`seed.clocks[${name}].max 必须在 1–24。`);
      if (clock.value < 0 || clock.value > clock.max) problems.push(`seed.clocks[${name}].value 超出 0–max。`);
    }

    // start location (free location is a warning, not a hard failure).
    if (start.currentLocation) {
      const sid = DnD.slugify(start.currentLocation);
      if (!locationIds.has(sid) && !locationTitles.has(String(start.currentLocation).toLowerCase())) {
        warnings.push(`start.currentLocation 未匹配任何 worldSeed 地点 (自由地点): '${start.currentLocation}'。`);
      }
    } else {
      warnings.push('start.currentLocation 为空 (自由地点)。');
    }

    // Coverage: every outline location/npc/faction/quest must exist in stage 2.
    // Stage 5 review writes pass coverage=false: they still keep every
    // reference and shape valid, but scenario_finish is the completeness gate.
    const npcIds = new Set(asList(worldSeed.npcs).map((e) => e.id));
    const factionIds = new Set(asList(worldSeed.factions).map((e) => e.id));
    if (includeCoverage) {
      for (const l of asList(outline.locations)) {
        if (!locationIds.has(l.id)) problems.push(`大纲 location '${l.title || l.id}' 缺少 worldSeed 对应实体 (id ${l.id})。`);
      }
      for (const n of asList(outline.npcs)) {
        if (!npcIds.has(n.id)) problems.push(`大纲 npc '${n.name || n.id}' 缺少 worldSeed 对应实体 (id ${n.id})。`);
      }
      for (const f of asList(outline.factions)) {
        if (!factionIds.has(f.id)) problems.push(`大纲 faction '${f.title || f.id}' 缺少 worldSeed 对应实体 (id ${f.id})。`);
      }
      for (const q of asList(outline.quests)) {
        if (!questIds.has(q.id)) problems.push(`大纲 quest '${q.title || q.id}' 缺少 seed.quests 对应记录 (id ${q.id})。`);
      }
    }

    // Warnings: outline-only fields folded into summary/body/meta.
    const npcById = new Map(asList(worldSeed.npcs).map((e) => [e.id, e]));
    for (const n of asList(outline.npcs)) {
      const ent = npcById.get(n.id);
      if (!ent) continue;
      const folded = [n.role, n.motivation, n.secretHint].filter((v) => text(v));
      if (!folded.length) continue;
      const carried = [ent.summary, ent.body, Object.values(ent.meta || {}).join(' ')].join(' ');
      if (!folded.some((v) => carried.includes(v))) {
        warnings.push(`npc '${n.name}' 的 outline role/motivation/secretHint 未折进 summary/body/meta。`);
      }
    }
    const locationById = new Map(asList(worldSeed.locations).map((e) => [e.id, e]));
    for (const l of asList(outline.locations)) {
      const ent = locationById.get(l.id);
      if (!ent || !text(l.type)) continue;
      const carried = [ent.summary, ent.body, Object.values(ent.meta || {}).join(' ')].join(' ');
      if (!carried.includes(l.type)) warnings.push(`location '${l.title}' 的 outline type 未折进 summary/body/meta。`);
    }
    const factionById = new Map(asList(worldSeed.factions).map((e) => [e.id, e]));
    for (const f of asList(outline.factions)) {
      const ent = factionById.get(f.id);
      if (!ent) continue;
      const folded = [f.goal, f.stance].filter((v) => text(v));
      if (!folded.length) continue;
      const carried = [ent.summary, ent.body, Object.values(ent.meta || {}).join(' ')].join(' ');
      if (!folded.some((v) => carried.includes(v))) {
        warnings.push(`faction '${f.title}' 的 outline goal/stance 未折进 summary/body/meta。`);
      }
    }

    // Warnings: routes without waypoints, locations without aliases, NPCs
    // without a location, no handouts.
    if (asList(worldSeed.routes).some((r) => !asList(r.meta && r.meta.waypoints).length)) {
      warnings.push('存在没有 waypoint 的路线。');
    }
    if (asList(worldSeed.locations).some((l) => !asList(l.aliases).length)) {
      warnings.push('存在没有 aliases 的地点。');
    }
    if (asList(worldSeed.npcs).some((n) => !oneLine((n.meta && (n.meta.location || n.meta.locationId)) || '', 160))) {
      warnings.push('存在没有 location 的 NPC。');
    }
    if (!asList(worldSeed.handouts).length) warnings.push('没有 handouts。');

    if (openWorld) {
      if (!asList(worldSeed.routes).length) warnings.push('开放世界建议至少 1 条路线。');
      if (!Object.keys(isPlainObject(seed.clocks) ? seed.clocks : {}).length) {
        warnings.push('开放世界建议至少 1 个压力时钟。');
      }
      if (!asList(worldSeed.items).length) warnings.push('开放世界建议至少 1 个预设物品。');
      const hubIds = new Set(
        asList(worldSeed.locations)
          .filter((l) => oneLine(l && l.meta && l.meta.role, 40) === 'hub')
          .map((l) => l.id)
          .filter(Boolean)
      );
      if (hubIds.size) {
        const hasShortcut = asList(worldSeed.routes).some((r) => {
          const meta = isPlainObject(r && r.meta) ? r.meta : {};
          const from = DnD.slugify(oneLine(meta.from, 160));
          const to = DnD.slugify(oneLine(meta.to, 160));
          return !!from && !!to && !hubIds.has(from) && !hubIds.has(to);
        });
        if (!hasShortcut) warnings.push('开放世界有 hub，但缺少两非 hub 地点之间的捷径/环路。');
      }
    }

    const outlineLocations = asList(outline.locations);
    const outlineNpcs = asList(outline.npcs);
    const outlineFactions = asList(outline.factions);
    const outlineQuests = asList(outline.quests);
    const missingOf = (list, present) => list.filter((e) => !present.has(e.id)).map((e) => e.id);
    const coverage = {
      locations: {
        expected: outlineLocations.length,
        found: outlineLocations.filter((l) => locationIds.has(l.id)).length,
        missing: missingOf(outlineLocations, locationIds)
      },
      npcs: {
        expected: outlineNpcs.length,
        found: outlineNpcs.filter((n) => npcIds.has(n.id)).length,
        missing: missingOf(outlineNpcs, npcIds)
      },
      factions: {
        expected: outlineFactions.length,
        found: outlineFactions.filter((f) => factionIds.has(f.id)).length,
        missing: missingOf(outlineFactions, factionIds)
      },
      quests: {
        expected: outlineQuests.length,
        found: outlineQuests.filter((q) => questIds.has(q.id)).length,
        missing: missingOf(outlineQuests, questIds)
      },
      events: { outline: asList(outline.events).length, world: events.length }
    };

    return { ok: problems.length === 0, problems, warnings, coverage };
  }

  function validateDetails(draft) {
    const problems = [];
    const warnings = [];
    const outline = isPlainObject(draft && draft.stages && draft.stages.outline && draft.stages.outline.data)
      ? draft.stages.outline.data
      : {};
    const world = isPlainObject(draft && draft.stages && draft.stages.world && draft.stages.world.data)
      ? draft.stages.world.data
      : {};
    const data = isPlainObject(draft && draft.stages && draft.stages.details && draft.stages.details.data)
      ? draft.stages.details.data
      : null;

    const files = data && isPlainObject(data.files) ? data.files : {};
    const worldDetails = data ? asList(data.worldDetails) : [];
    const eventDetails = data ? asList(data.eventDetails) : [];
    const checkDetails = data ? asList(data.checkDetails) : [];
    const enemyDetails = data ? asList(data.enemyDetails) : [];
    const bookDetails = data ? asList(data.bookDetails) : [];

    const seed = world && isPlainObject(world.seed) ? world.seed : {};
    const worldSeed = world && isPlainObject(world.worldSeed) ? world.worldSeed : {};

    // Hard: the adventure file exists and is long enough to run a session.
    const adventure = files['dm/adventure.md'] || '';
    if (adventure.length < 1200) {
      problems.push(`dm/adventure.md 必须存在且至少 1200 字（当前 ${adventure.length}）。`);
    }

    // Hard: every file path stays inside dm/ or players/ and within the
    // per-file/total size caps. Validation runs against the raw draft data, so
    // it still catches paths/sizes that bypassed normalizeDetails.
    const filePaths = Object.keys(files);
    if (filePaths.length > MAX_DETAIL_FILES) {
      problems.push(`文件数量超过上限 ${MAX_DETAIL_FILES}（当前 ${filePaths.length}）。`);
    }
    let totalFileChars = 0;
    for (const path of filePaths) {
      const safe = safeScenarioPath(path);
      if (!safe) {
        problems.push(`非法文件路径: '${path}'。`);
        continue;
      }
      const body = files[path];
      if (typeof body !== 'string') {
        problems.push(`文件 '${path}' 的内容必须是字符串。`);
        continue;
      }
      totalFileChars += body.length;
      if (body.length > MAX_DETAIL_FILE_CHARS) {
        problems.push(`文件 '${path}' 超过单文件上限 ${MAX_DETAIL_FILE_CHARS} 字（当前 ${body.length}）。`);
      }
    }
    if (totalFileChars > MAX_DETAIL_TOTAL_CHARS) {
      problems.push(`文件总字数超过上限 ${MAX_DETAIL_TOTAL_CHARS}（当前 ${totalFileChars}）。`);
    }

    // Hard: no structured player characters / fixed roster. Presence of the
    // key is enough to fail, even when it is an empty array. The outline's
    // session-level list feeds `sessionPlan[].characters`, so it must be
    // rejected too.
    const characterSources = [];
    const hasCharacters = (obj) => isPlainObject(obj) && Object.prototype.hasOwnProperty.call(obj, 'characters');
    if (hasCharacters(outline)) characterSources.push('characters');
    asList(outline.sessions).forEach((s, i) => {
      if (hasCharacters(s)) characterSources.push(`sessions[${i}].characters`);
    });
    if (hasCharacters(seed)) characterSources.push('seed.characters');
    if (hasCharacters(worldSeed)) characterSources.push('worldSeed.characters');
    if (hasCharacters(data)) characterSources.push('details.characters');
    if (characterSources.length) {
      problems.push(`${characterSources.join('、')} 不允许预设结构化玩家角色。`);
    }

    // Hard: every outline + world event has a detail record with a description,
    // and every session has at least one key event.
    const outlineEvents = asList(outline.events);
    const worldEvents = asList(world.events);
    const allEvents = [...outlineEvents, ...worldEvents];
    const sessionIds = new Set(asList(outline.sessions).map((s) => (isPlainObject(s) ? s.id : '')));
    const eventDetailByKey = new Map(eventDetails.map((d) => [`${d.sessionId}:${d.eventId}`, d]));
    for (const e of allEvents) {
      if (!e.id) continue;
      if (!eventDetailByKey.has(`${e.sessionId}:${e.id}`)) {
        problems.push(`eventDetails 缺少事件 ${e.id}（session ${e.sessionId}）的细节。`);
      }
      const detail = eventDetailByKey.get(`${e.sessionId}:${e.id}`);
      if (!text(detail ? detail.description : e.description)) {
        problems.push(`事件 ${e.id} 缺少 description。`);
      }
    }
    for (const sid of sessionIds) {
      if (!allEvents.some((e) => e.sessionId === sid)) {
        problems.push(`session ${sid} 没有关键事件。`);
      }
    }

    // Hard: each main location/NPC has a fleshed-out body.
    const worldDetailByKey = new Map(worldDetails.map((d) => [`${d.kind}:${d.id}`, d]));
    for (const l of asList(outline.locations)) {
      const detail = worldDetailByKey.get(`location:${l.id}`);
      if (!detail || !text(detail.body)) problems.push(`worldDetails 缺少主要地点 '${l.title || l.id}' 的正文。`);
    }
    for (const n of asList(outline.npcs)) {
      const detail = worldDetailByKey.get(`npc:${n.id}`);
      if (!detail || !text(detail.body)) problems.push(`worldDetails 缺少主要 NPC '${n.name || n.id}' 的正文。`);
    }

    // Hard: every readable book has a description.
    for (const b of asList(seed.books)) {
      const detail = bookDetails.find((bd) => bd.id === b.id);
      if (!detail || !text(detail.description)) problems.push(`bookDetails 缺少书籍 '${b.title || b.id}' 的描述。`);
    }

    // Orphan book details are surfaced instead of silently dropped: either the
    // id is wrong or the book is missing from stage 2.
    const seedBookIds = new Set(asList(seed.books).map((b) => (isPlainObject(b) ? b.id : '')));
    for (const bd of bookDetails) {
      if (!seedBookIds.has(bd.id)) warnings.push(`bookDetails '${bd.id}' 没有对应的 seed.books 记录（孤立细化）。`);
    }

    // Warnings: recommended files and content coverage.
    const secrets = files['dm/secrets.md'] || '';
    const screen = files['dm/screen.md'] || '';
    if (secrets.length < 600) warnings.push('建议 dm/secrets.md 至少 600 字。');
    if (screen.length < 300) warnings.push('建议 dm/screen.md 至少 300 字。');
    const clueCount = eventDetails.reduce((n, d) => n + asList(d.clues).length, 0);
    if (clueCount < 3) warnings.push('建议至少 3 条线索。');
    const eventDetailsBySession = new Map();
    for (const d of eventDetails) {
      if (!eventDetailsBySession.has(d.sessionId)) eventDetailsBySession.set(d.sessionId, []);
      eventDetailsBySession.get(d.sessionId).push(d);
    }
    for (const s of asList(outline.sessions)) {
      const sid = isPlainObject(s) ? s.id : '';
      const detailsForSession = eventDetailsBySession.get(sid) || [];
      if (!detailsForSession.some((d) => text(d.alternatives))) {
        warnings.push(`session ${sid || '?'} 建议至少 1 个非战斗解决路径。`);
      }
    }
    if (eventDetails.filter((d) => text(d.failureForward)).length < 2) {
      warnings.push('建议至少 2 个失败推进/阵营转向。');
    }

    const coverage = {
      files: Object.keys(files).length,
      adventureLength: adventure.length,
      events: {
        expected: allEvents.length,
        detailed: allEvents.filter((e) => eventDetailByKey.has(`${e.sessionId}:${e.id}`)).length
      },
      worldDetails: {
        locations: asList(outline.locations).filter((l) => {
          const d = worldDetailByKey.get(`location:${l.id}`);
          return d && text(d.body);
        }).length,
        npcs: asList(outline.npcs).filter((n) => {
          const d = worldDetailByKey.get(`npc:${n.id}`);
          return d && text(d.body);
        }).length
      },
      checks: checkDetails.length,
      enemies: enemyDetails.length
    };

    return { ok: problems.length === 0, problems, warnings, coverage };
  }

  /* ------------------------------------------------------------------ */
  /* Stage 4 and final validation                                       */
  /* ------------------------------------------------------------------ */

  function stageData(draft, stage) {
    const data = isPlainObject(draft && draft.stages && draft.stages[stage] && draft.stages[stage].data)
      ? draft.stages[stage].data
      : null;
    return data;
  }

  function idSet(list) {
    const ids = new Set();
    for (const entry of asList(list)) {
      if (!isPlainObject(entry)) continue;
      const id = slugOr(entry.id);
      if (id) ids.add(id);
    }
    return ids;
  }

  // Total XP from level.min to level.max (exclusive of the next tier when max
  // is 20), divided by the authored session count. This is a reference, not a
  // cap: the workflow only warns when the budget is far below it.
  function referenceXpPerSession(meta, sessionCount) {
    if (!(sessionCount > 0)) return 0;
    const level = isPlainObject(meta && meta.level) ? meta.level : {};
    const min = DnD.clamp(DnD.intOr(level.min, 1), 1, 20);
    const max = DnD.clamp(DnD.intOr(level.max, min), min, 20);
    const top = max >= 20 ? 20 : max + 1;
    const total = Math.max(0, DnD.xpForLevel(top) - DnD.xpForLevel(min));
    return total / sessionCount;
  }

  // Stage 4 must validate the RAW draft: normalizeStats fills missing fallback
  // keys and clamps out-of-range mechanics, so validating only the assembled
  // scenario would hide exactly the omissions stage 4 exists to catch.
  function validateStats(draft) {
    const problems = [];
    const warnings = [];
    const openWorld = draft && draft.brief && draft.brief.structure === 'open';
    const outline = stageData(draft, 'outline') || {};
    const world = stageData(draft, 'world') || {};
    const details = stageData(draft, 'details') || {};
    const raw = stageData(draft, 'stats') || {};

    const sessions = asList(outline.sessions).filter(isPlainObject);
    const sessionIds = new Set(sessions.map((s) => slugOr(s.id)).filter(Boolean));
    const worldSeed = isPlainObject(world.worldSeed) ? world.worldSeed : {};
    const seed = isPlainObject(world.seed) ? world.seed : {};
    const rawPlan = asList(raw.sessionPlan);

    // Event ids per session (stage 1 outline + stage 2 additions).
    const eventIdsBySession = new Map();
    for (const event of [...asList(outline.events), ...asList(world.events)]) {
      if (!isPlainObject(event) || !event.sessionId) continue;
      const eventId = slugOr(event.id);
      if (!eventId) continue;
      if (!eventIdsBySession.has(event.sessionId)) eventIdsBySession.set(event.sessionId, new Set());
      eventIdsBySession.get(event.sessionId).add(eventId);
    }
    // Check/enemy ids per session from the stage-3 detail records.
    const checkIdsBySession = new Map();
    for (const check of asList(details.checkDetails)) {
      if (!isPlainObject(check) || !check.sessionId) continue;
      const checkId = slugOr(check.checkId);
      if (!checkId) continue;
      if (!checkIdsBySession.has(check.sessionId)) checkIdsBySession.set(check.sessionId, new Set());
      checkIdsBySession.get(check.sessionId).add(checkId);
    }
    const enemyIdsBySession = new Map();
    for (const enemy of asList(details.enemyDetails)) {
      if (!isPlainObject(enemy) || !enemy.sessionId) continue;
      const enemyId = slugOr(enemy.enemyId);
      if (!enemyId) continue;
      if (!enemyIdsBySession.has(enemy.sessionId)) enemyIdsBySession.set(enemy.sessionId, new Set());
      enemyIdsBySession.get(enemy.sessionId).add(enemyId);
    }

    const referenceXp = referenceXpPerSession(outline.meta, sessions.length);
    const level = isPlainObject(outline.meta) && isPlainObject(outline.meta.level) ? outline.meta.level : {};
    const maxLevel = DnD.clamp(DnD.intOr(level.max, 1), 1, 20);

    const seenSessions = new Set();
    rawPlan.forEach((session, index) => {
      const prefix = `sessionPlan[${index}]`;
      if (!isPlainObject(session)) {
        problems.push(`${prefix} 不是合法对象。`);
        return;
      }
      const sid = slugOr(session.id);
      if (!sid) problems.push(`${prefix} 缺少 id。`);
      else if (!sessionIds.has(sid)) problems.push(`${prefix}.id 引用不存在的 session: '${sid}'。`);
      else if (seenSessions.has(sid)) problems.push(`${prefix}.id 重复: ${sid}。`);
      if (sid) seenSessions.add(sid);

      // Fallback completeness: every fixed XP key, DC tier and enemy role.
      const fallback = isPlainObject(session.fallback) ? session.fallback : null;
      if (!fallback) {
        problems.push(`${prefix}.fallback 缺失。`);
      } else {
        const xp = isPlainObject(fallback.xp) ? fallback.xp : {};
        for (const key of FALLBACK_XP_KEYS) {
          if (!Object.prototype.hasOwnProperty.call(xp, key)) {
            problems.push(`${prefix}.fallback.xp.${key} 缺失。`);
          } else if (DnD.intOr(xp[key], -1) < 0) {
            problems.push(`${prefix}.fallback.xp.${key} 不能为负。`);
          }
        }
        const dc = isPlainObject(fallback.dc) ? fallback.dc : {};
        for (const key of FALLBACK_DC_KEYS) {
          if (!Object.prototype.hasOwnProperty.call(dc, key)) {
            problems.push(`${prefix}.fallback.dc.${key} 缺失。`);
            continue;
          }
          const value = DnD.intOr(dc[key], 0);
          if (value < 1 || value > 40) problems.push(`${prefix}.fallback.dc.${key} 必须在 1–40 之间。`);
        }
        const enemy = isPlainObject(fallback.enemy) ? fallback.enemy : {};
        for (const role of ENEMY_ROLES) {
          const template = enemy[role];
          if (!isPlainObject(template)) {
            problems.push(`${prefix}.fallback.enemy.${role} 缺失。`);
            continue;
          }
          for (const field of ['cr', 'xp', 'hp', 'ac']) {
            const range = isPlainObject(template[field]) ? template[field] : {};
            const numeric = field === 'cr' ? DnD.numberOr : DnD.intOr;
            const min = numeric(range.min, 0);
            const max = numeric(range.max, 0);
            if (min < 0 || max < 0) problems.push(`${prefix}.fallback.enemy.${role}.${field} 不能为负。`);
            else if (max < min) warnings.push(`${prefix}.fallback.enemy.${role}.${field} 的 max 小于 min。`);
          }
          if (asList(template.attacks).length > MAX_KEY_ENEMY_ATTACKS) {
            problems.push(`${prefix}.fallback.enemy.${role}.attacks 最多 ${MAX_KEY_ENEMY_ATTACKS} 条。`);
          }
        }
      }

      // Key events reference events already created by stages 1–2.
      const eventIds = eventIdsBySession.get(sid) || new Set();
      asList(session.keyEvents).forEach((event, j) => {
        if (!isPlainObject(event)) return;
        const eventId = slugOr(event.id);
        if (!eventId) problems.push(`${prefix}.keyEvents[${j}] 缺少 id。`);
        else if (!eventIds.has(eventId)) {
          problems.push(`${prefix}.keyEvents[${j}].id 引用不存在的关键事件: '${eventId}'。`);
        }
        if (DnD.intOr(event.xp, -1) < 0) problems.push(`${prefix}.keyEvents[${j}].xp 不能为负。`);
      });

      // Key checks reference stage-3 check details in this session.
      const checkIds = checkIdsBySession.get(sid) || new Set();
      for (const [j, check] of asList(session.keyChecks).entries()) {
        if (!isPlainObject(check)) continue;
        const checkId = slugOr(check.id);
        if (!checkId) problems.push(`${prefix}.keyChecks[${j}] 缺少 id。`);
        else if (!checkIds.has(checkId)) {
          problems.push(`${prefix}.keyChecks[${j}].id 引用不存在的检定: '${checkId}'。`);
        }
        const type = check.type == null ? 'check' : check.type;
        if (!CHECK_TYPES.includes(type)) problems.push(`${prefix}.keyChecks[${j}].type 必须是 check 或 save。`);
        if (type === 'check' && !DnD.SKILLS.includes(check.skill)) {
          problems.push(`${prefix}.keyChecks[${j}].skill 不是已知技能。`);
        }
        if (!DnD.ABILITY_KEYS.includes(check.ability)) {
          problems.push(`${prefix}.keyChecks[${j}].ability 必须是六项属性之一。`);
        }
        const dc = DnD.intOr(check.dc, 0);
        if (dc < 1 || dc > 40) problems.push(`${prefix}.keyChecks[${j}].dc 必须在 1–40 之间。`);
        else if (dc < 5 || dc > 25) warnings.push(`${prefix}.keyChecks[${j}].dc=${dc} 偏离常规 5–25 区间。`);
      }

      // Key enemies reference stage-3 enemy details in this session.
      const enemyIds = enemyIdsBySession.get(sid) || new Set();
      for (const [j, enemy] of asList(session.keyEnemies).entries()) {
        if (!isPlainObject(enemy)) continue;
        const enemyId = slugOr(enemy.id);
        if (!enemyId) problems.push(`${prefix}.keyEnemies[${j}] 缺少 id。`);
        else if (!enemyIds.has(enemyId)) {
          problems.push(`${prefix}.keyEnemies[${j}].id 引用不存在的敌人: '${enemyId}'。`);
        }
        const role = enemy.role;
        if (!ENEMY_ROLES.includes(role)) {
          problems.push(`${prefix}.keyEnemies[${j}].role 必须是 minion/standard/elite/boss。`);
        }
        const count = DnD.intOr(enemy.count, 1);
        if (count < 1 || count > MAX_KEY_ENEMY_COUNT) {
          problems.push(`${prefix}.keyEnemies[${j}].count 必须在 1–${MAX_KEY_ENEMY_COUNT} 之间。`);
        }
        if (asList(enemy.attacks).length > MAX_KEY_ENEMY_ATTACKS) {
          problems.push(`${prefix}.keyEnemies[${j}].attacks 最多 ${MAX_KEY_ENEMY_ATTACKS} 条。`);
        }
        const cr = DnD.numberOr(enemy.cr, 0);
        if (cr < 0 || DnD.intOr(enemy.xp, 0) < 0 || DnD.intOr(enemy.hp, 0) < 0 || DnD.intOr(enemy.ac, 0) < 0) {
          problems.push(`${prefix}.keyEnemies[${j}] 的 cr/xp/hp/ac 不能为负。`);
        }
        const reference = ENEMY_ROLE_REFERENCE[role];
        if (reference && maxLevel <= ENEMY_REFERENCE_MAX_LEVEL) {
          const outside = [];
          for (const field of ['cr', 'xp', 'hp', 'ac']) {
            const value = field === 'cr' ? cr : DnD.intOr(enemy[field], 0);
            if (value < reference[field][0] || value > reference[field][1]) outside.push(field);
          }
          if (outside.length) {
            warnings.push(`${prefix}.keyEnemies[${j}] 的 ${outside.join('/')} 超出 ${role} 的系统参考范围（1–4 级）。`);
          }
        }
      }

      // XP budget: 50%–120% of the key-event sum is the comfortable band, and
      // a budget far below the level-derived reference is a warning only.
      const rawBudget = DnD.intOr(session.xpBudget, 0);
      if (rawBudget < 0) problems.push(`${prefix}.xpBudget 不能为负。`);
      const budget = Math.max(0, rawBudget);
      const eventXp = asList(session.keyEvents)
        .reduce((sum, event) => sum + Math.max(0, DnD.intOr(event && event.xp, 0)), 0);
      if (budget > 0) {
        if (eventXp < budget * 0.5) {
          warnings.push(`${prefix} 关键事件 XP 总和 ${eventXp} 低于预算 ${budget} 的 50%。`);
        } else if (eventXp > budget * 1.2) {
          warnings.push(`${prefix} 关键事件 XP 总和 ${eventXp} 超过预算 ${budget} 的 120%。`);
        }
        if (referenceXp > 0 && budget < referenceXp * 0.5) {
          warnings.push(`${prefix}.xpBudget ${budget} 明显低于等级参考值 ${Math.round(referenceXp)}。`);
        }
      }
    });

    // Completeness is per session, not per row: a partial or empty sessionPlan
    // must not pass just because normalization fills the missing sessions with
    // defaults. Every outline session needs its own raw stats row.
    for (const session of sessions) {
      const sid = slugOr(session.id);
      if (sid && !seenSessions.has(sid)) {
        problems.push(`sessionPlan 缺少 session '${sid}' 的数值行。`);
      }
    }

    // Quest/route/location/book mechanics reference existing entities and stay
    // inside the numeric ranges the final package accepts.
    const questIds = idSet(seed.quests);
    for (const [i, quest] of asList(raw.quests).entries()) {
      if (!isPlainObject(quest)) continue;
      const questId = slugOr(quest.id);
      if (!questId) problems.push(`quests[${i}] 缺少 id。`);
      else if (!questIds.has(questId)) problems.push(`quests[${i}].id 引用不存在的任务: '${questId}'。`);
      if (DnD.intOr(quest.xp, 0) < 0) problems.push(`quests[${i}].xp 不能为负。`);
      if (quest.xpScope != null && !DnD.XP_SCOPES.includes(quest.xpScope)) {
        problems.push(`quests[${i}].xpScope 必须是 ${DnD.XP_SCOPES.join('/')}。`);
      }
    }

    const seedBookIds = idSet(seed.books);
    for (const [i, book] of asList(raw.books).entries()) {
      if (!isPlainObject(book)) continue;
      const bookId = slugOr(book.id);
      if (!bookId) problems.push(`books[${i}] 缺少 id。`);
      else if (!seedBookIds.has(bookId)) problems.push(`books[${i}].id 引用不存在的书: '${bookId}'。`);
      if (DnD.intOr(book.minutes, 0) < 0) problems.push(`books[${i}].minutes 不能为负。`);
      const onComplete = isPlainObject(book.onComplete) ? book.onComplete : {};
      if (DnD.intOr(onComplete.xp, 0) < 0) problems.push(`books[${i}].onComplete.xp 不能为负。`);
      for (const key of ['check', 'save']) {
        const roll = book[key];
        if (!isPlainObject(roll)) continue;
        const dc = DnD.intOr(roll.dc, 0);
        if (dc < 1 || dc > 40) problems.push(`books[${i}].${key}.dc 必须在 1–40 之间。`);
      }
    }

    const routeIds = idSet(worldSeed.routes);
    for (const [i, route] of asList(raw.routes).entries()) {
      if (!isPlainObject(route)) continue;
      const routeId = slugOr(route.id);
      if (!routeId) problems.push(`routes[${i}] 缺少 id。`);
      else if (!routeIds.has(routeId)) problems.push(`routes[${i}].id 引用不存在的路线: '${routeId}'。`);
      const minutes = DnD.intOr(route.minutes, 0);
      if (minutes <= 0) problems.push(`routes[${i}].minutes 必须大于 0。`);
      if (!ROUTE_DANGERS.includes(route.danger)) problems.push(`routes[${i}].danger 必须是 safe 或 unsafe。`);
      const chance = DnD.intOr(route.encounterChance, 0);
      if (chance < 0 || chance > 100) problems.push(`routes[${i}].encounterChance 必须在 0–100。`);
      for (const [j, waypoint] of asList(route.waypoints).entries()) {
        if (!isPlainObject(waypoint)) continue;
        if (DnD.intOr(waypoint.atTravelMinute, 0) < 0) {
          problems.push(`routes[${i}].waypoints[${j}].atTravelMinute 不能为负。`);
        }
      }
      if (!asList(route.waypoints).length) warnings.push(`routes[${i}] 没有 waypoint。`);
    }
    // Every world route must get a stage-4 row. Without it, assembleScenario
    // keeps the stage-2 narrative meta (no minutes/danger/...), and revision-
    // mode draftFromScenario later reconstructs a zero-minute row that fails.
    const statsRouteIds = new Set(
      asList(raw.routes).map((route) => slugOr(route && route.id)).filter(Boolean)
    );
    const missingRouteIds = new Set();
    for (const route of asList(worldSeed.routes)) {
      if (!isPlainObject(route)) continue;
      const routeId = slugOr(route.id);
      if (!routeId || statsRouteIds.has(routeId) || missingRouteIds.has(routeId)) continue;
      missingRouteIds.add(routeId);
      const label = oneLine(route.title, 160) || routeId;
      problems.push(`routes 缺少路线 '${label}' (${routeId}) 的阶段 4 数值。`);
    }

    const locationIds = idSet(worldSeed.locations);
    const threatByLocation = new Map();
    for (const [i, location] of asList(raw.locations).entries()) {
      if (!isPlainObject(location)) continue;
      const locationId = slugOr(location.id);
      if (!locationId) problems.push(`locations[${i}] 缺少 id。`);
      else if (!locationIds.has(locationId)) {
        problems.push(`locations[${i}].id 引用不存在的地点: '${locationId}'。`);
      }
      if (location.threat != null && !LOCATION_THREATS.includes(location.threat)) {
        problems.push(`locations[${i}].threat 必须是 ${LOCATION_THREATS.join('/')}。`);
      }
      if (DnD.intOr(location.level, 0) < 0 || DnD.intOr(location.level, 0) > 20) {
        problems.push(`locations[${i}].level 必须在 0–20。`);
      }
      if (locationId) threatByLocation.set(locationId, location.threat);
    }
    for (const location of asList(outline.locations)) {
      if (!isPlainObject(location)) continue;
      const locationId = slugOr(location.id);
      const label = location.title || locationId || '?';
      const threat = threatByLocation.get(locationId);
      if (!LOCATION_THREATS.includes(threat)) {
        problems.push(`主要地点 '${label}' (${locationId}) 缺少有效的 threat（${LOCATION_THREATS.join('/')}）。`);
        continue;
      }
      if (threat === 'deadly' && maxLevel <= 2) {
        warnings.push(`主要地点 '${label}' 的 threat=deadly 明显高于 ${maxLevel} 级队伍。`);
      } else if (threat === 'safe' && maxLevel >= 10) {
        warnings.push(`主要地点 '${label}' 的 threat=safe 明显低于 ${maxLevel} 级队伍。`);
      }
    }

    if (openWorld) {
      const bossMax = DnD.numberOr(rawPlan[0]?.fallback?.enemy?.boss?.cr?.max, 0);
      if (maxLevel >= 5 && bossMax < 5) {
        warnings.push('高等级开放世界缺少高 CR Boss 参考（boss.cr.max < 5）。');
      }
      if (!rawPlan.some((session) => asList(session && session.keyEnemies).length)) {
        warnings.push('开放世界建议至少 1 个关键敌人/波次。');
      }
    }

    // Merge the full package validation. It catches cross-stage errors the
    // raw checks above do not own (adventure length, key checks, etc.).
    let assembled = null;
    try {
      assembled = assembleScenario(draft);
    } catch (e) {
      problems.push(`无法合并剧本：${e && e.message ? e.message : e}`);
    }
    if (assembled) problems.push(...asList(DnD.Scenario.validate(assembled).problems));

    const coverage = {
      sessionPlan: rawPlan.length,
      keyEvents: rawPlan.reduce((n, s) => n + asList(isPlainObject(s) && s.keyEvents).length, 0),
      keyChecks: rawPlan.reduce((n, s) => n + asList(isPlainObject(s) && s.keyChecks).length, 0),
      keyEnemies: rawPlan.reduce((n, s) => n + asList(isPlainObject(s) && s.keyEnemies).length, 0),
      quests: asList(raw.quests).length,
      books: asList(raw.books).length,
      routes: asList(raw.routes).length,
      locations: asList(raw.locations).length
    };

    return { ok: problems.length === 0, problems, warnings, coverage };
  }

  // Final validation: all four authored stages plus the assembled package and
  // the quest↔session cross-check. `seed.quests.sessions` is the source of
  // truth; a stale outline `questIds` is a hard problem, never silently fixed.
  function validateDraft(draft) {
    const problems = [];
    const warnings = [];
    const coverage = {};
    for (const stage of ['outline', 'world', 'details', 'stats']) {
      const result = validateStage(draft, stage);
      problems.push(...result.problems);
      warnings.push(...result.warnings);
      coverage[stage] = result.coverage;
    }
    coverage.sessionPlan = coverage.stats && typeof coverage.stats.sessionPlan === 'number'
      ? coverage.stats.sessionPlan
      : 0;

    const outline = stageData(draft, 'outline') || {};
    const world = stageData(draft, 'world') || {};
    const details = stageData(draft, 'details') || {};
    const seed = isPlainObject(world.seed) ? world.seed : {};
    const meta = isPlainObject(outline.meta) ? outline.meta : {};
    const sessionIds = idSet(outline.sessions);

    // Format check for the two World notes that the DM prompt auto-injects.
    // world/notes/dm.md comes from dmNotes; campaign-card.md comes from
    // meta.title + meta.premise. Both must exist before final save.
    if (!text(details.dmNotes) && !text(seed.dmNotes)) {
      problems.push('dmNotes 必须存在（用于生成 world/notes/dm.md）。');
    }
    if (!text(meta.title) || !text(meta.premise)) {
      problems.push('meta.title 和 meta.premise 必须存在（用于生成 world/notes/campaign-card.md）。');
    }

    const derivedBySession = new Map();
    for (const quest of asList(seed.quests)) {
      if (!isPlainObject(quest)) continue;
      const questId = slugOr(quest.id);
      if (!questId) continue;
      for (const rawSid of asList(quest.sessions)) {
        const sid = slugOr(rawSid);
        if (!sessionIds.has(sid)) {
          problems.push(`seed.quests.sessions 引用不存在的 session: '${rawSid}' (quest ${questId})。`);
          continue;
        }
        if (!derivedBySession.has(sid)) derivedBySession.set(sid, []);
        if (!derivedBySession.get(sid).includes(questId)) derivedBySession.get(sid).push(questId);
      }
    }
    for (const session of asList(outline.sessions)) {
      if (!isPlainObject(session)) continue;
      const sid = slugOr(session.id);
      const expected = (derivedBySession.get(sid) || []).slice().sort();
      const actual = asList(session.questIds).map(slugOr).filter(Boolean).sort();
      if (expected.join('\u0000') !== actual.join('\u0000')) {
        problems.push(
          `session '${sid}' 的 questIds [${actual.join(', ')}] 与 seed.quests.sessions 推导的 [${expected.join(', ')}] 不一致。`
        );
      }
    }

    let assembled = null;
    try {
      assembled = assembleScenario(draft);
    } catch (e) {
      problems.push(`无法合并剧本：${e && e.message ? e.message : e}`);
    }
    if (assembled) problems.push(...asList(DnD.Scenario.validate(assembled).problems));

    return {
      ok: problems.length === 0,
      problems: [...new Set(problems)],
      warnings: [...new Set(warnings)],
      coverage
    };
  }

  function validateStage(draft, stage) {
    if (stage === 'outline') {
      return validateOutline(
        draft && draft.stages && draft.stages.outline && draft.stages.outline.data,
        { structure: draft && draft.brief && draft.brief.structure }
      );
    }
    if (stage === 'world') return validateWorld(draft);
    if (stage === 'details') return validateDetails(draft);
    if (stage === 'stats') return validateStats(draft);
    return { ok: true, problems: [], warnings: [], coverage: {} };
  }

  /* ------------------------------------------------------------------ */
  /* Assembly                                                           */
  /* ------------------------------------------------------------------ */

  function composeEventDescription(event, detail) {
    const parts = [];
    const description = detail && text(detail.description) ? detail.description : (event ? text(event.description) : '');
    if (description) parts.push(description);
    if (detail) {
      const clues = asList(detail.clues);
      if (clues.length) parts.push('线索：' + clues.join('；'));
      if (text(detail.alternatives)) parts.push('替代路径：' + detail.alternatives);
      if (text(detail.failureForward)) parts.push('失败推进：' + detail.failureForward);
    }
    return parts.join('\n\n');
  }

  function assembleOrigin(draft) {
    const mode = draft && draft.mode ? draft.mode : 'create';
    const origin = draft && isPlainObject(draft.origin) ? draft.origin : {};
    // A revision keeps the kind it started from; without a known base kind it
    // is a duplicate of the original scenario rather than an agent creation.
    let kind = 'agent';
    if (mode === 'file') kind = 'file';
    else if (mode === 'research') kind = 'research';
    else if (mode === 'revise') {
      kind = ['agent', 'file', 'research'].includes(origin.kind) ? origin.kind : 'duplicate';
    }
    const sources = draft ? asList(draft.sources) : [];
    return {
      kind,
      model: oneLine(origin.model, 160),
      providerId: oneLine(origin.providerId, 120),
      sourceUrls: sources.map((s) => (isPlainObject(s) ? text(s.url, 2000) : '')).filter(Boolean),
      notes: ['分阶段工作流', text(origin.notes, 1000)].filter(Boolean).join('；')
    };
  }

  // Stage 4 never adds records: it only fills mechanics into the session plan
  // rows already derived from stages 1–3.
  function mergeSessionStats(plan, stat) {
    if (!stat) return plan;
    plan.xpBudget = stat.xpBudget;
    const eventById = new Map(stat.keyEvents.map((e) => [e.id, e]));
    for (const event of plan.keyEvents) {
      const s = eventById.get(event.id);
      if (s) event.xp = s.xp;
    }
    const checkById = new Map(stat.keyChecks.map((c) => [c.id, c]));
    for (const check of plan.keyChecks) {
      const s = checkById.get(check.id);
      if (!s) continue;
      check.type = s.type;
      check.ability = s.ability;
      check.skill = s.skill;
      check.dc = s.dc;
    }
    const enemyById = new Map(stat.keyEnemies.map((e) => [e.id, e]));
    for (const enemy of plan.keyEnemies) {
      const s = enemyById.get(enemy.id);
      if (!s) continue;
      enemy.count = s.count;
      enemy.role = s.role;
      enemy.cr = s.cr;
      enemy.xp = s.xp;
      enemy.hp = s.hp;
      enemy.ac = s.ac;
      enemy.attacks = DnD.deepClone(s.attacks);
    }
    if (stat.fallback) plan.fallback = DnD.deepClone(stat.fallback);
    return plan;
  }

  function assembleScenario(draft) {
    const outline = isPlainObject(draft && draft.stages && draft.stages.outline && draft.stages.outline.data)
      ? draft.stages.outline.data
      : {};
    const world = isPlainObject(draft && draft.stages && draft.stages.world && draft.stages.world.data)
      ? draft.stages.world.data
      : {};
    const details = isPlainObject(draft && draft.stages && draft.stages.details && draft.stages.details.data)
      ? draft.stages.details.data
      : {};
    const stats = normalizeStats(
      isPlainObject(draft && draft.stages && draft.stages.stats && draft.stages.stats.data)
        ? draft.stages.stats.data
        : {}
    );
    const statsSessionById = new Map(stats.sessionPlan.map((s) => [s.id, s]));
    const statsQuestById = new Map(stats.quests.map((q) => [q.id, q]));
    const statsRouteById = new Map(stats.routes.map((r) => [r.id, r]));
    const statsLocationById = new Map(stats.locations.map((l) => [l.id, l]));
    const statsItemById = new Map(stats.items.map((i) => [i.id, i]));

    // meta ← outline.meta (title/subtitle/level/… spread onto the top level).
    const meta = isPlainObject(outline.meta) ? outline.meta : {};

    // start ← world.start + details.start.opening (details wins when non-empty).
    const start = DnD.deepClone(isPlainObject(world.start) ? world.start : {});
    const detailStart = isPlainObject(details.start) ? details.start : {};
    if (text(detailStart.opening)) start.opening = detailStart.opening;

    // seed ← world.seed + details.bookDetails + details.dmNotes.
    const seed = DnD.deepClone(isPlainObject(world.seed) ? world.seed : {});
    if (text(details.dmNotes)) seed.dmNotes = details.dmNotes;
    for (const bd of asList(details.bookDetails)) {
      const book = asList(seed.books).find((b) => isPlainObject(b) && b.id === bd.id);
      if (!book) continue;
      book.description = bd.description;
      book.possible_effects = bd.possible_effects;
      book.discoveries = bd.discoveries;
      book.onComplete = bd.onComplete;
    }

    // stats.quests → seed.quests (xp/xpScope) and stats.books → seed.books
    // (mechanics), both by id. Stats wins over stage 3 for the fields it owns.
    for (const q of asList(seed.quests)) {
      const stat = isPlainObject(q) ? statsQuestById.get(q.id) : null;
      if (!stat) continue;
      q.xp = stat.xp;
      q.xpScope = stat.xpScope;
    }
    for (const stat of stats.books) {
      const book = asList(seed.books).find((b) => isPlainObject(b) && b.id === stat.id);
      if (!book) continue;
      book.minutes = stat.minutes;
      book.check = DnD.deepClone(stat.check);
      book.save = DnD.deepClone(stat.save);
      // Stage 3 owns spells/features/tags/notes in onComplete; stage 4 overlays
      // only the xp and abilities it owns.
      if (stat.onComplete) {
        const onComplete = isPlainObject(book.onComplete) ? DnD.deepClone(book.onComplete) : {};
        onComplete.xp = stat.onComplete.xp;
        onComplete.abilities = DnD.deepClone(stat.onComplete.abilities);
        book.onComplete = onComplete;
      }
    }

    // worldSeed ← world.worldSeed + details.worldDetails (bodies by kind+id),
    // preserving each entity's visibility/secret.
    const worldSeed = DnD.deepClone(isPlainObject(world.worldSeed) ? world.worldSeed : {});
    const pluralByKind = {};
    for (const [plural, kind] of WORLD_SEED_KINDS) pluralByKind[kind] = plural;
    for (const wd of asList(details.worldDetails)) {
      const plural = pluralByKind[wd.kind];
      if (!plural) continue;
      const entity = asList(worldSeed[plural]).find((e) => isPlainObject(e) && e.id === wd.id);
      if (entity && text(wd.body)) entity.body = wd.body;
    }

    // stats.routes/locations → each entity's meta, preserving from/to,
    // supplies, titles and visibility set earlier.
    for (const entity of asList(worldSeed.routes)) {
      if (!isPlainObject(entity)) continue;
      const stat = statsRouteById.get(entity.id);
      if (!stat) continue;
      if (!isPlainObject(entity.meta)) entity.meta = {};
      entity.meta.minutes = stat.minutes;
      entity.meta.danger = stat.danger;
      entity.meta.encounterChance = stat.encounterChance;
      entity.meta.waypoints = DnD.deepClone(stat.waypoints);
    }
    for (const entity of asList(worldSeed.locations)) {
      if (!isPlainObject(entity)) continue;
      const stat = statsLocationById.get(entity.id);
      if (!stat) continue;
      if (!isPlainObject(entity.meta)) entity.meta = {};
      if (stat.threat) entity.meta.threat = stat.threat;
      if (stat.level) entity.meta.level = stat.level;
    }
    for (const entity of asList(worldSeed.items)) {
      if (!isPlainObject(entity)) continue;
      const stat = statsItemById.get(entity.id);
      if (!stat) continue;
      if (!isPlainObject(entity.meta)) entity.meta = {};
      if (!isPlainObject(entity.meta.item)) entity.meta.item = {};
      for (const key of ['tier', 'damage', 'damageType', 'weaponProperties', 'requirements', 'effects', 'price']) {
        if (stat[key] !== undefined) entity.meta.item[key] = DnD.deepClone(stat[key]);
      }
    }

    // sessionPlan ← outline.sessions + (outline.events + world.events) + details
    // check/enemy details. questIds derive from seed.quests.sessions.
    const eventsBySession = new Map();
    for (const e of [...asList(outline.events), ...asList(world.events)]) {
      if (!isPlainObject(e) || !e.sessionId) continue;
      if (!eventsBySession.has(e.sessionId)) eventsBySession.set(e.sessionId, []);
      eventsBySession.get(e.sessionId).push(e);
    }
    const eventDetailByKey = new Map(asList(details.eventDetails).map((d) => [`${d.sessionId}:${d.eventId}`, d]));
    const questIdsBySession = new Map();
    for (const q of asList(seed.quests)) {
      if (!isPlainObject(q) || !q.id) continue;
      for (const sid of asList(q.sessions)) {
        if (!questIdsBySession.has(sid)) questIdsBySession.set(sid, []);
        if (!questIdsBySession.get(sid).includes(q.id)) questIdsBySession.get(sid).push(q.id);
      }
    }

    const sessionPlan = asList(outline.sessions).map((s) => {
      const sid = isPlainObject(s) ? s.id : '';
      const keyEvents = (eventsBySession.get(sid) || []).map((e) => {
        const detail = eventDetailByKey.get(`${sid}:${e.id}`);
        return {
          id: e.id,
          label: e.label,
          kind: e.kind,
          once: e.once,
          questId: e.questId,
          trigger: e.trigger,
          description: composeEventDescription(e, detail)
        };
      });
      const keyChecks = asList(details.checkDetails)
        .filter((c) => c.sessionId === sid)
        .map((c) => ({
          id: c.checkId,
          label: c.label,
          eventId: c.eventId,
          success: c.success,
          failure: c.failure,
          note: c.note
        }));
      const keyEnemies = asList(details.enemyDetails)
        .filter((en) => en.sessionId === sid)
        .map((en) => ({
          id: en.enemyId,
          label: en.label,
          eventId: en.eventId,
          trigger: en.trigger,
          notes: en.notes
        }));
      return mergeSessionStats({
        id: s.id,
        number: s.number,
        title: s.title,
        summary: s.summary,
        nextId: s.nextId,
        keyEvents,
        keyChecks,
        keyEnemies,
        questIds: questIdsBySession.get(sid) || []
      }, statsSessionById.get(sid));
    });

    const assembled = {
      ...meta,
      worldviewId: draft.worldviewId,
      start,
      seed,
      worldSeed,
      sessionPlan,
      files: isPlainObject(details.files) ? details.files : {},
      origin: assembleOrigin(draft)
    };

    return DnD.Scenario.normalize(assembled);
  }

  /* ------------------------------------------------------------------ */
  /* Summary derivation                                                 */
  /* ------------------------------------------------------------------ */

  // The strict player gate: an entity must be explicitly marked for players
  // and not secret. Anything else (including a raw draft missing visibility)
  // is treated as DM-only.
  function isPlayerVisible(entity) {
    return isPlainObject(entity) && entity.visibility === 'players' && entity.secret !== true;
  }

  function summaryKindLabel(kind) {
    return SUMMARY_KIND_LABELS[kind] || kind;
  }

  function summaryEntityLine(entity, kind, hidden) {
    const title = oneLine(entity && entity.title, 160);
    if (!title) return '';
    const summary = oneLine(entity.summary, 500);
    return `- ${summaryKindLabel(kind)} **${title}**${hidden ? '（DM）' : ''}${summary ? '：' + summary : ''}`;
  }

  function appendSummaryBody(section, body, max) {
    const raw = String(body == null ? '' : body).replace(/\r\n/g, '\n').trim();
    if (!raw) return;
    const clipped = raw.length > max ? `${raw.slice(0, max)}\n…（已截断）` : raw;
    section.lines.push('');
    for (const line of clipped.split('\n')) section.lines.push(line);
    section.lines.push('');
  }

  function appendSummaryFile(section, path, body) {
    section.lines.push('', `### ${path}`, '');
    appendSummaryBody(section, body, MAX_SUMMARY_FILE);
  }

  function summaryField(section, label, value, playerFields, max) {
    const line = oneLine(value, max || MAX_SUMMARY_TEXT);
    if (!line) return;
    section.lines.push(`- ${label}：${line}`);
    if (playerFields) playerFields.push({ label, value: line });
  }

  function addSummarySection(sections, section) {
    if (!section.lines.some((line) => String(line).trim())) return;
    sections.push(section);
  }

  function summaryMarkdown(title, sections, mode) {
    const lines = [`# ${title || '未命名剧本'}`];
    if (mode === 'dm') lines.push('', '> 含剧透：这是 DM 视角摘要，包含秘密、隐藏实体与数值。');
    for (const section of sections) {
      lines.push('', `## ${section.title}`, '');
      for (const line of section.lines) lines.push(line);
    }
    return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
  }

  // Deterministic summary derived from the draft. It never calls a model and
  // only reads clones, so callers can rely on the draft staying untouched.
  function buildSummary(draft, mode) {
    const view = mode === 'dm' ? 'dm' : 'player';
    const d = isPlainObject(draft) ? draft : {};
    const outline = stageData(d, 'outline') || {};
    const world = stageData(d, 'world') || {};
    const details = stageData(d, 'details') || {};
    const meta = isPlainObject(outline.meta) ? outline.meta : {};
    const start = isPlainObject(world.start) ? world.start : {};
    const seed = isPlainObject(world.seed) ? world.seed : {};
    const worldSeed = isPlainObject(world.worldSeed) ? world.worldSeed : {};
    const files = isPlainObject(details.files) ? details.files : {};
    const detailStart = isPlainObject(details.start) ? details.start : {};
    const worldDetailByKey = new Map();
    for (const detail of asList(details.worldDetails)) {
      if (!isPlainObject(detail) || !detail.kind || !detail.id) continue;
      worldDetailByKey.set(`${detail.kind}:${detail.id}`, detail);
    }
    const detailKindByPlural = {};
    for (const [plural, kind] of WORLD_SEED_KINDS) detailKindByPlural[plural] = kind;
    // Stage 3 owns the authoritative body; fall back to the Stage 2 body only
    // when the detail body is empty, matching assembleScenario.
    const entityBody = (plural, entity) => {
      const kind = detailKindByPlural[plural];
      const id = isPlainObject(entity) ? entity.id : '';
      const detail = kind && id ? worldDetailByKey.get(`${kind}:${id}`) : null;
      const detailBody = detail ? text(detail.body) : '';
      return detailBody || (isPlainObject(entity) ? text(entity.body) : '');
    };
    const sections = [];
    const playerFields = [];

    // -- Player-safe content -------------------------------------------
    const overview = { id: 'overview', title: '概览', lines: [] };
    summaryField(overview, '标题', meta.title, playerFields, MAX_TITLE);
    summaryField(overview, '副标题', meta.subtitle, playerFields, MAX_TITLE);
    summaryField(overview, '前提', meta.premise, playerFields, MAX_BRIEF_TEXT);
    summaryField(overview, '玩家身份', meta.playerIdentity, playerFields, MAX_BRIEF_TEXT);
    summaryField(overview, '基调', meta.tone, playerFields, 200);
    const level = isPlainObject(meta.level) ? meta.level : {};
    if (DnD.intOr(level.min, 0) > 0 && DnD.intOr(level.max, 0) > 0) {
      summaryField(overview, '等级', `${DnD.intOr(level.min, 1)}–${DnD.intOr(level.max, 1)}`, playerFields, 20);
    }
    summaryField(overview, '人数', meta.players, playerFields, 60);
    summaryField(overview, 'session 数', meta.sessions, playerFields, 60);
    summaryField(overview, '语言', meta.language, playerFields, 40);
    const tags = asList(meta.tags).map((tag) => oneLine(tag, 40)).filter(Boolean);
    if (tags.length) summaryField(overview, '标签', tags.join('、'), playerFields, 500);
    const startSection = { id: 'start', title: '开场', lines: [] };
    summaryField(startSection, '地点', start.currentLocation, playerFields, 160);
    summaryField(startSection, '区域', start.region, playerFields, 200);
    summaryField(startSection, '日期', start.inWorldDate, playerFields, 100);
    summaryField(startSection, '时段', start.timeOfDay, playerFields, 60);
    summaryField(startSection, '天气', start.weather, playerFields, 100);
    summaryField(startSection, '开场 session', start.sessionTitle, playerFields, 160);
    const opening = text(detailStart.opening, 8000) || text(start.opening, 8000);
    if (opening) {
      startSection.lines.push('');
      for (const line of opening.replace(/\r\n/g, '\n').split('\n')) startSection.lines.push(line);
      startSection.lines.push('');
      playerFields.push({ label: '开场', value: opening });
    }

    const worldSection = { id: 'world', title: '玩家可见世界', lines: [] };
    for (const plural of SUMMARY_ENTITY_KINDS) {
      for (const entity of asList(worldSeed[plural])) {
        if (!isPlayerVisible(entity)) continue;
        const line = summaryEntityLine(entity, plural, false);
        if (!line) continue;
        worldSection.lines.push(line);
        const title = oneLine(entity.title, 160);
        const summary = oneLine(entity.summary, 500);
        playerFields.push({ label: `${summaryKindLabel(plural)} '${title}'`, value: `${title} ${summary}` });
        // The player view is title/summary only; the DM view adds the body.
        if (view === 'dm') appendSummaryBody(worldSection, entityBody(plural, entity), MAX_SUMMARY_TEXT);
      }
    }

    const questSection = { id: 'quests', title: '任务', lines: [] };
    for (const quest of asList(seed.quests)) {
      if (!isPlainObject(quest)) continue;
      const title = oneLine(quest.title, 160);
      if (!title) continue;
      const objective = oneLine(quest.objective, MAX_WORLD_TEXT);
      const reward = oneLine(quest.reward, 500);
      const parts = [];
      if (objective) parts.push(objective);
      if (reward) parts.push(`奖励：${reward}`);
      const category = quest.category === 'side' ? '支线' : '主线';
      questSection.lines.push(`- [${category}] **${title}**${parts.length ? '：' + parts.join('；') : ''}`);
      playerFields.push({ label: `任务 '${title}'`, value: `${title} ${objective} ${reward}` });
      if (view === 'dm') {
        const dmParts = [];
        if (quest.giver) dmParts.push(`发放者：${oneLine(quest.giver, 120)}`);
        if (text(quest.notes)) dmParts.push(`备注：${oneLine(quest.notes, MAX_WORLD_TEXT)}`);
        if (dmParts.length) questSection.lines.push(`  - ${title}：${dmParts.join('；')}`);
      }
    }

    const sessionSection = { id: 'sessions', title: 'Sessions', lines: [] };
    for (const [index, session] of asList(outline.sessions).entries()) {
      if (!isPlainObject(session)) continue;
      const number = DnD.intOr(session.number, index + 1);
      const title = oneLine(session.title, 160) || `Session ${number}`;
      const summary = oneLine(session.summary, MAX_WORLD_TEXT);
      sessionSection.lines.push(`- ${number}. **${title}**${summary ? '：' + summary : ''}`);
      playerFields.push({ label: `Session '${title}'`, value: `${title} ${summary}` });
    }

    const handoutSection = { id: 'handouts', title: '玩家手札', lines: [] };
    const handoutPaths = Object.keys(files).filter((path) => path.startsWith('players/')).sort();
    for (const path of handoutPaths) {
      appendSummaryFile(handoutSection, path, files[path]);
      const body = String(files[path] == null ? '' : files[path]).slice(0, MAX_SUMMARY_FILE);
      playerFields.push({ label: `手札 '${path}'`, value: body });
    }

    // -- DM-only content -----------------------------------------------
    const hiddenSection = { id: 'hidden', title: '隐藏实体（DM）', lines: [] };
    const extraSection = { id: 'worldVisible', title: '玩家可见路线与书籍（DM）', lines: [] };
    const fileSection = { id: 'files', title: 'DM 文件', lines: [] };
    const notesSection = { id: 'dmNotes', title: 'DM 备注', lines: [] };
    const eventSection = { id: 'events', title: '事件细节（DM）', lines: [] };
    const checkSection = { id: 'checks', title: '检定（DM）', lines: [] };
    const enemySection = { id: 'enemies', title: '敌人（DM）', lines: [] };
    const statsSection = { id: 'stats', title: '数值（DM）', lines: [] };

    if (view === 'dm') {
      // Player-visible routes and books are not in the player view, so the DM
      // view lists them here to stay a superset of player-safe content.
      for (const plural of ['routes', 'books']) {
        for (const entity of asList(worldSeed[plural])) {
          if (!isPlayerVisible(entity)) continue;
          const line = summaryEntityLine(entity, plural, false);
          if (!line) continue;
          extraSection.lines.push(line);
          appendSummaryBody(extraSection, entityBody(plural, entity), MAX_SUMMARY_TEXT);
        }
      }

      for (const [plural] of WORLD_SEED_KINDS) {
        for (const entity of asList(worldSeed[plural])) {
          if (!isPlainObject(entity) || isPlayerVisible(entity)) continue;
          const line = summaryEntityLine(entity, plural, true);
          if (!line) continue;
          hiddenSection.lines.push(line);
          appendSummaryBody(hiddenSection, entityBody(plural, entity), MAX_SUMMARY_TEXT);
        }
      }

      const dmPaths = Object.keys(files).filter((path) => path.startsWith('dm/')).sort();
      for (const path of dmPaths) appendSummaryFile(fileSection, path, files[path]);

      const dmNotes = text(details.dmNotes || seed.dmNotes, 12000);
      if (dmNotes) appendSummaryBody(notesSection, dmNotes, 12000);
      for (const [key, value] of Object.entries(isPlainObject(seed.flags) ? seed.flags : {})) {
        const flag = isPlainObject(value) || Array.isArray(value) ? JSON.stringify(value) : String(value);
        notesSection.lines.push(`- flag ${key}：${oneLine(flag, 300)}`);
      }
      for (const [name, clock] of Object.entries(isPlainObject(seed.clocks) ? seed.clocks : {})) {
        if (!isPlainObject(clock)) continue;
        const label = oneLine(clock.label, 160);
        notesSection.lines.push(
          `- 时钟 ${name}：${DnD.intOr(clock.value, 0)}/${DnD.intOr(clock.max, 0)}${label ? ' ' + label : ''}`
        );
      }

      for (const detail of asList(details.eventDetails)) {
        if (!isPlainObject(detail)) continue;
        const head = [detail.sessionId, detail.eventId].filter(Boolean).join(':') || '(未绑定)';
        eventSection.lines.push(`- **${head}**`);
        if (text(detail.description)) eventSection.lines.push(`  - 描述：${oneLine(detail.description, MAX_WORLD_TEXT)}`);
        const clues = asList(detail.clues).map((clue) => oneLine(clue, 400)).filter(Boolean);
        if (clues.length) eventSection.lines.push(`  - 线索：${clues.join('；')}`);
        if (text(detail.alternatives)) eventSection.lines.push(`  - 替代路径：${oneLine(detail.alternatives, MAX_WORLD_TEXT)}`);
        if (text(detail.failureForward)) eventSection.lines.push(`  - 失败推进：${oneLine(detail.failureForward, MAX_WORLD_TEXT)}`);
      }

      let scenario = null;
      try {
        scenario = assembleScenario({
          mode: d.mode,
          origin: d.origin,
          sources: d.sources,
          stages: DnD.deepClone(d.stages || {})
        });
      } catch (e) {
        scenario = null;
      }
      const checkStatByKey = new Map();
      const enemyStatByKey = new Map();
      if (scenario) {
        for (const session of asList(scenario.sessionPlan)) {
          for (const check of asList(session.keyChecks)) checkStatByKey.set(`${session.id}:${check.id}`, check);
          for (const enemy of asList(session.keyEnemies)) enemyStatByKey.set(`${session.id}:${enemy.id}`, enemy);
        }
      }

      for (const detail of asList(details.checkDetails)) {
        if (!isPlainObject(detail)) continue;
        const label = oneLine(detail.label, 160) || detail.checkId || '(未命名检定)';
        const stat = checkStatByKey.get(`${detail.sessionId}:${detail.checkId}`) || null;
        const parts = [];
        if (stat) {
          parts.push(stat.type === 'save' ? '豁免' : '检定');
          if (stat.ability) parts.push(String(stat.ability).toUpperCase());
          if (stat.skill) parts.push(stat.skill);
          const dc = DnD.intOr(stat.dc, 0);
          if (dc > 0) parts.push(`DC ${dc}`);
        }
        checkSection.lines.push(`- ${detail.sessionId || '?'} · **${label}**${parts.length ? '：' + parts.join(' ') : ''}`);
        if (text(detail.success)) checkSection.lines.push(`  - 成功：${oneLine(detail.success, 1000)}`);
        if (text(detail.failure)) checkSection.lines.push(`  - 失败：${oneLine(detail.failure, 1000)}`);
        if (text(detail.note)) checkSection.lines.push(`  - 备注：${oneLine(detail.note, 1000)}`);
      }

      for (const detail of asList(details.enemyDetails)) {
        if (!isPlainObject(detail)) continue;
        const label = oneLine(detail.label, 160) || detail.enemyId || '(未命名敌人)';
        const stat = enemyStatByKey.get(`${detail.sessionId}:${detail.enemyId}`) || null;
        const parts = [];
        if (stat) {
          if (stat.role) parts.push(stat.role);
          if (DnD.intOr(stat.count, 1) > 1) parts.push(`×${DnD.intOr(stat.count, 1)}`);
          if (stat.cr != null) parts.push(`CR ${DnD.numberOr(stat.cr, 0)}`);
          if (DnD.intOr(stat.hp, 0) > 0) parts.push(`HP ${DnD.intOr(stat.hp, 0)}`);
          if (DnD.intOr(stat.ac, 0) > 0) parts.push(`AC ${DnD.intOr(stat.ac, 0)}`);
          if (DnD.intOr(stat.xp, 0) > 0) parts.push(`${DnD.intOr(stat.xp, 0)} XP`);
        }
        enemySection.lines.push(`- ${detail.sessionId || '?'} · **${label}**${parts.length ? '：' + parts.join('，') : ''}`);
        if (text(detail.trigger)) enemySection.lines.push(`  - 触发：${oneLine(detail.trigger, 300)}`);
        if (text(detail.notes)) enemySection.lines.push(`  - 备注：${oneLine(detail.notes, 2000)}`);
        if (stat) {
          for (const attack of asList(stat.attacks)) {
            if (!isPlainObject(attack)) continue;
            const damage = oneLine(attack.damage, 40) || '1d6';
            enemySection.lines.push(`  - 攻击：${oneLine(attack.name, 80)} +${DnD.intOr(attack.bonus, 0)}，${damage}`);
          }
        }
      }

      if (scenario) {
        for (const session of asList(scenario.sessionPlan)) {
          statsSection.lines.push(`- Session ${session.id}：XP 预算 ${Math.max(0, DnD.intOr(session.xpBudget, 0))}`);
          for (const event of asList(session.keyEvents)) {
            statsSection.lines.push(`  - 关键事件 ${event.id}：${Math.max(0, DnD.intOr(event.xp, 0))} XP`);
          }
          const fallback = isPlainObject(session.fallback) ? session.fallback : null;
          if (fallback) {
            const xp = isPlainObject(fallback.xp) ? fallback.xp : {};
            const dc = isPlainObject(fallback.dc) ? fallback.dc : {};
            const enemy = isPlainObject(fallback.enemy) ? fallback.enemy : {};
            statsSection.lines.push(
              `  - fallback XP：${FALLBACK_XP_KEYS.map((key) => `${key} ${Math.max(0, DnD.intOr(xp[key], 0))}`).join(' / ')}`
            );
            statsSection.lines.push(
              `  - fallback DC：${FALLBACK_DC_KEYS.map((key) => `${key} ${DnD.clamp(DnD.intOr(dc[key], 10), 1, 40)}`).join(' / ')}`
            );
            for (const role of ENEMY_ROLES) {
              const template = isPlainObject(enemy[role]) ? enemy[role] : null;
              if (!template) continue;
              const range = (field, numeric) => {
                const r = isPlainObject(template[field]) ? template[field] : {};
                const read = numeric ? DnD.numberOr : DnD.intOr;
                return `${read(r.min, 0)}–${read(r.max, 0)}`;
              };
              statsSection.lines.push(
                `  - fallback ${role}：CR ${range('cr', true)}，XP ${range('xp', false)}，HP ${range('hp', false)}，AC ${range('ac', false)}`
              );
            }
          }
        }

        for (const quest of asList(scenario.seed && scenario.seed.quests)) {
          if (!isPlainObject(quest)) continue;
          const scope = oneLine(quest.xpScope, 40) || 'party';
          statsSection.lines.push(`- 任务 ${quest.id}：${Math.max(0, DnD.intOr(quest.xp, 0))} XP（${scope}）`);
        }
        for (const book of asList(scenario.seed && scenario.seed.books)) {
          if (!isPlainObject(book)) continue;
          const parts = [`${Math.max(0, DnD.intOr(book.minutes, 0))} 分钟`];
          if (isPlainObject(book.check)) {
            const dc = DnD.intOr(book.check.dc, 0);
            if (dc > 0) parts.push(`检定 DC ${dc}`);
          }
          if (isPlainObject(book.save)) {
            const dc = DnD.intOr(book.save.dc, 0);
            if (dc > 0) parts.push(`豁免 DC ${dc}`);
          }
          if (isPlainObject(book.onComplete)) {
            const xp = DnD.intOr(book.onComplete.xp, 0);
            if (xp > 0) parts.push(`完成 ${xp} XP`);
          }
          statsSection.lines.push(`- 书籍 ${book.id}：${parts.join('，')}`);
        }
        for (const route of asList(scenario.worldSeed && scenario.worldSeed.routes)) {
          if (!isPlainObject(route)) continue;
          const routeMeta = isPlainObject(route.meta) ? route.meta : {};
          statsSection.lines.push(
            `- 路线 ${route.id}：${Math.max(0, DnD.intOr(routeMeta.minutes, 0))} 分钟，` +
            `${oneLine(routeMeta.danger, 40) || 'unsafe'}，遭遇 ${DnD.clamp(DnD.intOr(routeMeta.encounterChance, 0), 0, 100)}%`
          );
        }
        for (const location of asList(scenario.worldSeed && scenario.worldSeed.locations)) {
          if (!isPlainObject(location)) continue;
          const locationMeta = isPlainObject(location.meta) ? location.meta : {};
          const parts = [];
          if (locationMeta.threat) parts.push(`threat ${oneLine(locationMeta.threat, 40)}`);
          if (DnD.intOr(locationMeta.level, 0) > 0) parts.push(`等级 ${DnD.intOr(locationMeta.level, 0)}`);
          if (parts.length) statsSection.lines.push(`- 地点 ${location.id}：${parts.join('，')}`);
        }
      }
    }

    for (const section of [overview, startSection, worldSection, questSection, sessionSection, handoutSection]) {
      addSummarySection(sections, section);
    }
    if (view === 'dm') {
      for (const section of [extraSection, hiddenSection, fileSection, notesSection, eventSection, checkSection, enemySection, statsSection]) {
        addSummarySection(sections, section);
      }
    }

    // -- Secret-marker audit over player-visible fields -----------------
    const secretProblems = [];
    const markerPattern = /【DM】|<secret>/i;
    const visibleTitles = new Set();
    for (const plural of SUMMARY_ENTITY_KINDS) {
      for (const entity of asList(worldSeed[plural])) {
        if (!isPlayerVisible(entity)) continue;
        const title = oneLine(entity.title, 160).toLowerCase();
        if (title) visibleTitles.add(title);
      }
    }
    const hiddenTitles = [];
    for (const [plural] of WORLD_SEED_KINDS) {
      for (const entity of asList(worldSeed[plural])) {
        if (!isPlainObject(entity) || isPlayerVisible(entity)) continue;
        const title = oneLine(entity.title, 160);
        const lower = title.toLowerCase();
        if (lower.length < 2 || visibleTitles.has(lower)) continue;
        if (!hiddenTitles.some((entry) => entry.lower === lower)) hiddenTitles.push({ title, lower });
      }
    }
    const seenProblems = new Set();
    for (const field of playerFields) {
      const value = String(field.value == null ? '' : field.value);
      const lowerValue = value.toLowerCase();
      if (markerPattern.test(value)) {
        const problem = `玩家可见字段「${field.label}」包含秘密标记【DM】或 <secret>。`;
        if (!seenProblems.has(problem)) {
          seenProblems.add(problem);
          secretProblems.push(problem);
        }
      }
      for (const entry of hiddenTitles) {
        if (!lowerValue.includes(entry.lower)) continue;
        const problem = `玩家可见字段「${field.label}」引用了仅 DM 可见的实体「${entry.title}」。`;
        if (!seenProblems.has(problem)) {
          seenProblems.add(problem);
          secretProblems.push(problem);
        }
        break;
      }
    }

    const title = oneLine(meta.title, MAX_TITLE);
    return {
      mode: view,
      sections,
      markdown: summaryMarkdown(title, sections, view),
      secretProblems
    };
  }

  /* ------------------------------------------------------------------ */
  /* Agent tools                                                        */
  /* ------------------------------------------------------------------ */

  // Each stage exposes only its own read/search pair plus its writers and the
  // finish gate. Stage 5 is the full-authority revision pass: it reuses every
  // writer from stages 1–4, adds `scenario_delete`, and gates on scenario_finish.
  const STAGE_TOOL_NAMES = {
    outline: ['scenario_read', 'scenario_search', 'scenario_write_outline', 'scenario_finish'],
    world: [
      'scenario_read', 'scenario_search',
      'scenario_upsert_world', 'scenario_update_seed', 'scenario_upsert_events',
      'scenario_finish'
    ],
    details: ['scenario_read', 'scenario_search', 'scenario_write_file', 'scenario_update_detail', 'scenario_finish'],
    stats: ['scenario_read', 'scenario_search', 'scenario_set_stats', 'scenario_finish'],
    review: [
      'scenario_read', 'scenario_search',
      'scenario_write_outline', 'scenario_upsert_world', 'scenario_update_seed',
      'scenario_upsert_events', 'scenario_write_file', 'scenario_update_detail',
      'scenario_set_stats', 'scenario_delete', 'scenario_finish'
    ]
  };

  function toolSchema(name, description, properties, required) {
    const parameters = { type: 'object', properties: properties || {} };
    if (asList(required).length) parameters.required = required;
    return { type: 'function', function: { name, description, parameters } };
  }

  function toolReadSchema() {
    return toolSchema(
      'scenario_read',
      '读取当前草稿。先读 summary 了解阶段状态、实体 id/标题与校验问题；stage 只返回有界结构；entity/file/source 按 id 或路径读取细节。不要一次读全稿。',
      {
        target: { type: 'string', enum: READ_TARGETS, description: '读取目标，默认 summary' },
        stage: { type: 'string', enum: ['outline', 'world', 'details', 'stats'], description: 'stage 目标使用的阶段，默认当前阶段' },
        kind: { type: 'string', enum: READ_ENTITY_KINDS, description: 'entity 目标的类型' },
        id: { type: 'string', description: 'entity 目标的 id' },
        sessionId: { type: 'string', description: 'check/enemy 跨 session 同名时用于定位' },
        path: { type: 'string', description: 'file 目标的相对路径，例如 dm/adventure.md' },
        offset: { type: 'integer', minimum: 0, description: 'file/source 起始行，默认 0' },
        limit: { type: 'integer', minimum: 1, maximum: READ_MAX_LINES, description: `file/source 行数，默认 ${READ_DEFAULT_LINES}` }
      }
    );
  }

  function toolSearchSchema() {
    return toolSchema(
      'scenario_search',
      '在当前草稿的 id、标题、摘要、正文、文件名和文件内容中搜索，用于一致性检查。返回有界匹配片段，不返回整份文件。',
      {
        query: { type: 'string', description: '搜索词' },
        scope: { type: 'string', enum: ['all', 'outline', 'world', 'details', 'files'], description: '搜索范围，默认 all' },
        limit: { type: 'integer', minimum: 1, maximum: SEARCH_MAX_LIMIT, description: `最多返回条数，默认 ${SEARCH_DEFAULT_LIMIT}` }
      },
      ['query']
    );
  }

  function toolWriteOutlineSchema() {
    return toolSchema(
      'scenario_write_outline',
      '全量替换阶段 1 大纲。写入在克隆上执行，校验通过才提交；失败时草稿不变并返回问题。',
      {
        meta: { type: 'object', description: '标题/副标题/前提/玩家身份/等级/人数/session 数/语言/基调/标签' },
        arcs: { type: 'array', items: { type: 'object' }, description: '故事弧' },
        sessions: { type: 'array', items: { type: 'object' }, description: 'session；需要连续 number 和线性 nextId' },
        npcs: { type: 'array', items: { type: 'object' }, description: '主要 NPC' },
        locations: { type: 'array', items: { type: 'object' }, description: '主要地点' },
        events: { type: 'array', items: { type: 'object' }, description: '关键事件；必须绑定存在的 session' },
        quests: { type: 'array', items: { type: 'object' }, description: '任务；sessionIds 必须存在' },
        factions: { type: 'array', items: { type: 'object' }, description: '派系' }
      }
    );
  }

  function toolUpsertWorldSchema() {
    return toolSchema(
      'scenario_upsert_world',
      '阶段 2/5：按 id 增量写入 worldSeed 世界实体，只合并传入字段；阶段 2 的 removeIds 只能删除本阶段新增、未被大纲引用的实体。第五阶段同样按 id 合并，引用与结构校验仍生效，完整性由 scenario_finish 把关。校验通过才提交，失败时草稿不变。',
      {
        kind: { type: 'string', enum: STAGE2_WORLD_KINDS, description: 'worldSeed 集合名（复数）' },
        items: {
          type: 'array',
          maxItems: MAX_STAGE2_ITEMS,
          items: { type: 'object' },
          description: `实体数组，最多 ${MAX_STAGE2_ITEMS} 个；按 id upsert`
        },
        removeIds: {
          type: 'array',
          maxItems: MAX_STAGE2_ITEMS,
          items: { type: 'string' },
          description: '要删除的阶段 2 实体 id'
        }
      },
      ['kind']
    );
  }

  function toolUpdateSeedSchema() {
    return toolSchema(
      'scenario_update_seed',
      '阶段 2/5：增量更新 seed：任务/可交互 NPC/书籍按 id upsert，clocks/flags/start 合并字段，dmNotes 整体替换。阶段 2 不能删除大纲任务或 NPC；第五阶段仍做引用与结构校验，完整性由 scenario_finish 把关。校验通过才提交。',
      {
        quests: { type: 'array', maxItems: MAX_STAGE2_ITEMS, items: { type: 'object' }, description: '任务；按 id upsert，sessions 引用存在的 session' },
        npcs: { type: 'array', maxItems: MAX_STAGE2_ITEMS, items: { type: 'object' }, description: '可交互 NPC；按 id upsert' },
        books: { type: 'array', maxItems: MAX_STAGE2_ITEMS, items: { type: 'object' }, description: '书籍；按 id upsert' },
        clocks: { type: 'object', description: '时钟表，按名称合并' },
        flags: { type: 'object', description: '初始 flag 表，按 key 合并' },
        dmNotes: { type: 'string', description: '完整 DM 备注' },
        start: { type: 'object', description: '开场字段，按字段合并' },
        removeIds: {
          type: 'array',
          maxItems: MAX_STAGE2_ITEMS,
          items: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['quest', 'npc', 'book'] },
              id: { type: 'string' }
            },
            required: ['kind', 'id']
          },
          description: '删除阶段 2 新增的 quest/npc/book'
        }
      }
    );
  }

  function toolUpsertEventsSchema() {
    return toolSchema(
      'scenario_upsert_events',
      '阶段 2/5：按 id upsert 事件。阶段 2 只新增 world.events，不能改大纲事件；第五阶段可按 id 修改大纲事件，并可删除未被事件细节、检定、敌人或数值引用的大纲事件，引用未清理时返回清单。description 必填；校验通过才提交。',
      {
        events: {
          type: 'array',
          maxItems: MAX_STAGE2_ITEMS,
          items: { type: 'object' },
          description: `事件数组，最多 ${MAX_STAGE2_ITEMS} 个；阶段 2 的 id 不能与大纲事件重复，第五阶段可用现有大纲事件 id 更新它`
        },
        removeIds: {
          type: 'array',
          maxItems: MAX_STAGE2_ITEMS,
          items: { type: 'string' },
          description: '要删除的事件 id；阶段 2 只能删除新增的 world 事件，第五阶段可删除已清理引用的大纲事件'
        }
      }
    );
  }

  function toolFinishSchema() {
    return toolSchema(
      'scenario_finish',
      '结束当前阶段。阶段 1–4 校验当前阶段，通过则标记 ready 并返回下一阶段；第五阶段运行完整校验与玩家摘要安全检查，通过后标记 ready 但不返回下一阶段。失败时返回问题且草稿不变。',
      {
        summary: { type: 'string', description: '可选：一句话说明本阶段完成内容' }
      }
    );
  }

  function toolWriteFileSchema() {
    return toolSchema(
      'scenario_write_file',
      '写入阶段 3 的 dm/ 或 players/ 文件；单次 content 最多 30000 字。append 自动补换行；delete 只删除已存在的文件，dm/adventure.md 不可删除。写入在克隆上执行，检查通过才提交；失败时草稿不变。',
      {
        path: { type: 'string', description: '相对路径，必须位于 dm/ 或 players/ 下并以 .md/.txt 结尾' },
        content: { type: 'string', description: '文件内容；delete 时忽略' },
        mode: { type: 'string', enum: FILE_WRITE_MODES, description: '写入模式，默认 replace' }
      },
      ['path']
    );
  }

  function toolUpdateDetailSchema() {
    return toolSchema(
      'scenario_update_detail',
      '增量写入阶段 3 细节：只合并传入字段，按目标 id upsert。校验目标存在、局部引用与 id 唯一；通过才提交，失败时草稿不变。',
      {
        target: { type: 'string', enum: DETAIL_TARGETS, description: '细节类型' },
        items: {
          type: 'array',
          maxItems: MAX_STAGE3_ITEMS,
          items: { type: 'object' },
          description: `细节记录，最多 ${MAX_STAGE3_ITEMS} 条`
        }
      },
      ['target', 'items']
    );
  }

  function toolSetStatsSchema() {
    return toolSchema(
      'scenario_set_stats',
      '增量写入阶段 4 数值：按 target 合并到 sessionPlan/quests/books/routes/locations。只填机制，不改叙事；每次最多 20 条。目标与 id 必须已存在于前三个阶段，本地校验通过才提交，失败时草稿不变。',
      {
        target: { type: 'string', enum: STATS_TARGETS, description: '数值类型' },
        items: {
          type: 'array',
          maxItems: MAX_STAGE4_ITEMS,
          items: { type: 'object' },
          description: `数值记录，最多 ${MAX_STAGE4_ITEMS} 条；按 id 合并`
        }
      },
      ['target', 'items']
    );
  }

  function toolDeleteSchema() {
    return toolSchema(
      'scenario_delete',
      '删除草稿中的一条记录。只删除未被引用的记录；有引用时返回引用列表且不修改草稿，必须先清理引用再重试，不会级联删除。',
      {
        target: { type: 'string', enum: DELETE_TARGETS, description: '记录类型' },
        id: { type: 'string', description: 'session/event/worldEntity/quest/book/check/enemy 的 id' },
        sessionId: { type: 'string', description: 'check/enemy 跨 session 重名时用于定位' },
        kind: { type: 'string', enum: WORLD_DETAIL_KINDS, description: 'worldEntity 的类型' },
        path: { type: 'string', description: 'file 目标的相对路径，例如 dm/adventure.md' }
      },
      ['target']
    );
  }

  const SCENARIO_TOOL_SCHEMAS = {
    scenario_read: toolReadSchema,
    scenario_search: toolSearchSchema,
    scenario_write_outline: toolWriteOutlineSchema,
    scenario_upsert_world: toolUpsertWorldSchema,
    scenario_update_seed: toolUpdateSeedSchema,
    scenario_upsert_events: toolUpsertEventsSchema,
    scenario_write_file: toolWriteFileSchema,
    scenario_update_detail: toolUpdateDetailSchema,
    scenario_set_stats: toolSetStatsSchema,
    scenario_delete: toolDeleteSchema,
    scenario_finish: toolFinishSchema
  };

  function toolsFor(stage) {
    const current = STAGES.includes(stage) ? stage : STAGES[0];
    return asList(STAGE_TOOL_NAMES[current]).map((name) => DnD.deepClone(SCENARIO_TOOL_SCHEMAS[name]()));
  }

  function toolSuccess(draft, result, warnings) {
    return { ok: true, draft, result, problems: [], warnings: asList(warnings) };
  }

  // Actionable failures: `error` stays for compatibility, `message` mirrors it
  // for the model, and `hint` says what to do next.
  const TOOL_FAILURE_HINTS = {
    tool_not_allowed: '只能调用当前阶段允许的工具；先用 scenario_read target=summary 确认阶段与状态。',
    read_failed: '检查 target/kind/id/path 参数；先用 scenario_read target=summary 取得有效 id 与路径。',
    search_failed: 'scenario_search 需要非空 query；可先用 summary 确认要查的名称。',
    tool_not_implemented: '该工具尚未开放；请使用当前阶段允许的工具。'
  };

  function toolFailure(draft, error, code, extra) {
    const result = { ok: false, error, message: error };
    if (code) result.code = code;
    if (isPlainObject(extra)) Object.assign(result, extra);
    if (!result.message) result.message = error;
    if (!result.hint) result.hint = TOOL_FAILURE_HINTS[code] || '检查参数后重试。';
    return { ok: false, draft, result, problems: [error], warnings: asList(extra && extra.warnings) };
  }

  function stageStatusView(draft) {
    const out = {};
    for (const stage of STAGES) {
      const entry = isPlainObject(draft && draft.stages && draft.stages[stage]) ? draft.stages[stage] : {};
      out[stage] = {
        status: STAGE_STATUSES.includes(entry.status) ? entry.status : 'pending',
        hasData: stage === 'review' ? false : entry.data != null
      };
    }
    return out;
  }

  function validationPreview(validation) {
    const problems = asList(validation && validation.problems);
    const warnings = asList(validation && validation.warnings);
    return {
      ok: !(validation && validation.ok === false),
      problemCount: problems.length,
      warningCount: warnings.length,
      problems: problems.slice(0, MAX_PROBLEM_PREVIEW),
      warnings: warnings.slice(0, MAX_PROBLEM_PREVIEW)
    };
  }

  function compactOutlineView(outline) {
    const data = isPlainObject(outline) ? outline : {};
    const meta = isPlainObject(data.meta) ? data.meta : {};
    const level = isPlainObject(meta.level) ? meta.level : {};
    return {
      meta: {
        title: oneLine(meta.title, MAX_TITLE),
        subtitle: oneLine(meta.subtitle, MAX_TITLE),
        premise: text(meta.premise, 600),
        tone: oneLine(meta.tone, 200),
        level: { min: DnD.intOr(level.min, 1), max: DnD.intOr(level.max, 3) },
        players: oneLine(meta.players, 60),
        sessions: oneLine(meta.sessions, 60),
        language: oneLine(meta.language, 40)
      },
      sessions: asList(data.sessions).map((s) => ({
        id: s.id,
        number: s.number,
        title: s.title,
        summary: oneLine(s.summary, 160),
        nextId: s.nextId,
        questIds: asList(s.questIds).slice()
      })),
      npcs: asList(data.npcs).map((n) => ({ id: n.id, name: n.name, role: n.role, locationId: n.locationId })),
      locations: asList(data.locations).map((l) => ({ id: l.id, title: l.title, region: l.region, type: l.type })),
      events: asList(data.events).map((e) => ({ id: e.id, sessionId: e.sessionId, label: e.label, kind: e.kind, questId: e.questId })),
      quests: asList(data.quests).map((q) => ({ id: q.id, title: q.title, category: q.category, sessionIds: asList(q.sessionIds).slice() })),
      factions: asList(data.factions).map((f) => ({ id: f.id, title: f.title })),
      arcs: asList(data.arcs).map((a) => ({ id: a.id, title: a.title, sessionIds: asList(a.sessionIds).slice() }))
    };
  }

  function compactWorldView(world) {
    const data = isPlainObject(world) ? world : {};
    const worldSeed = isPlainObject(data.worldSeed) ? data.worldSeed : {};
    const seed = isPlainObject(data.seed) ? data.seed : {};
    const start = isPlainObject(data.start) ? data.start : {};
    const seedLists = {};
    for (const [plural] of WORLD_SEED_KINDS) {
      seedLists[plural] = asList(worldSeed[plural]).map((e) => ({
        id: e.id,
        title: e.title,
        visibility: e.visibility,
        secret: e.secret
      }));
    }
    return {
      worldSeed: seedLists,
      seed: {
        quests: asList(seed.quests).map((q) => ({ id: q.id, title: q.title, category: q.category, sessions: asList(q.sessions).slice() })),
        npcs: asList(seed.npcs).map((n) => ({ id: n.id, name: n.name, attitude: n.attitude, location: n.location })),
        books: asList(seed.books).map((b) => ({ id: b.id, title: b.title, language: b.language })),
        clocks: Object.keys(isPlainObject(seed.clocks) ? seed.clocks : {}),
        flags: Object.keys(isPlainObject(seed.flags) ? seed.flags : {}),
        dmNotesChars: text(seed.dmNotes).length
      },
      events: asList(data.events).map((e) => ({ id: e.id, sessionId: e.sessionId, label: e.label, kind: e.kind })),
      start: {
        currentLocation: start.currentLocation,
        region: start.region,
        inWorldDate: start.inWorldDate,
        timeOfDay: start.timeOfDay,
        sessionTitle: start.sessionTitle,
        openingChars: text(start.opening).length
      }
    };
  }

  function compactDetailsView(details) {
    const data = isPlainObject(details) ? details : {};
    const files = isPlainObject(data.files) ? data.files : {};
    const start = isPlainObject(data.start) ? data.start : {};
    return {
      files: Object.keys(files).sort().map((path) => ({ path, chars: String(files[path] == null ? '' : files[path]).length })),
      worldDetails: asList(data.worldDetails).map((d) => ({ kind: d.kind, id: d.id, chars: text(d.body).length })),
      eventDetails: asList(data.eventDetails).map((d) => ({ sessionId: d.sessionId, eventId: d.eventId, clues: asList(d.clues).length })),
      checkDetails: asList(data.checkDetails).map((d) => ({ sessionId: d.sessionId, eventId: d.eventId, checkId: d.checkId })),
      enemyDetails: asList(data.enemyDetails).map((d) => ({ sessionId: d.sessionId, eventId: d.eventId, enemyId: d.enemyId })),
      bookDetails: asList(data.bookDetails).map((d) => ({ id: d.id })),
      dmNotesChars: text(data.dmNotes).length,
      startOpeningChars: text(start.opening).length
    };
  }

  function compactStatsView(stats) {
    const data = isPlainObject(stats) ? stats : {};
    return {
      sessionPlan: asList(data.sessionPlan).map((s) => ({
        id: s.id,
        xpBudget: s.xpBudget,
        keyEvents: asList(s.keyEvents).length,
        keyChecks: asList(s.keyChecks).length,
        keyEnemies: asList(s.keyEnemies).length
      })),
      quests: asList(data.quests).map((q) => ({ id: q.id, xp: q.xp, xpScope: q.xpScope })),
      books: asList(data.books).map((b) => ({ id: b.id, minutes: b.minutes })),
      routes: asList(data.routes).map((r) => ({ id: r.id, minutes: r.minutes, danger: r.danger })),
      locations: asList(data.locations).map((l) => ({ id: l.id, threat: l.threat, level: l.level }))
    };
  }

  function readSummary(draft, stage) {
    const outline = stageData(draft, 'outline') || {};
    const world = stageData(draft, 'world') || {};
    const details = stageData(draft, 'details') || {};
    const stats = stageData(draft, 'stats') || {};
    const worldSeed = isPlainObject(world.worldSeed) ? world.worldSeed : {};
    const validation = validateStage(draft, stage);
    let worldEntities = 0;
    for (const [plural] of WORLD_SEED_KINDS) worldEntities += asList(worldSeed[plural]).length;
    return {
      stage,
      stages: stageStatusView(draft),
      outline: compactOutlineView(outline),
      world: compactWorldView(world),
      details: compactDetailsView(details),
      stats: compactStatsView(stats),
      counts: {
        sessions: asList(outline.sessions).length,
        locations: asList(outline.locations).length,
        npcs: asList(outline.npcs).length,
        events: asList(outline.events).length + asList(world.events).length,
        quests: asList(outline.quests).length,
        factions: asList(outline.factions).length,
        worldEntities,
        files: Object.keys(isPlainObject(details.files) ? details.files : {}).length,
        checks: asList(details.checkDetails).length,
        enemies: asList(details.enemyDetails).length
      },
      validation: validationPreview(validation)
    };
  }

  function normalizeStageForRead(stage, raw) {
    if (stage === 'outline') return normalizeOutline(raw || {});
    if (stage === 'world') return normalizeWorld(raw || {});
    if (stage === 'details') return normalizeDetails(raw || {});
    if (stage === 'stats') return normalizeStats(raw || {});
    return null;
  }

  function compactTopLevel(data) {
    if (!isPlainObject(data)) return { data: data == null ? null : oneLine(data, 500) };
    const out = {};
    for (const [key, value] of Object.entries(data)) {
      if (Array.isArray(value)) {
        out[key] = {
          count: value.length,
          ids: value
            .map((entry) => (isPlainObject(entry) ? oneLine(entry.id || entry.checkId || entry.enemyId || entry.eventId, 120) : ''))
            .filter(Boolean)
            .slice(0, 20)
        };
      } else if (isPlainObject(value)) {
        out[key] = { keys: Object.keys(value).slice(0, 20) };
      } else {
        out[key] = oneLine(value, 200);
      }
    }
    return out;
  }

  function readStage(draft, stage) {
    const target = STAGES.includes(stage) ? stage : (STAGES.includes(draft.currentStage) ? draft.currentStage : STAGES[0]);
    const raw = stageData(draft, target);
    if (target === 'review') {
      return { stage: target, status: draft.stages.review.status, data: null, validation: validationPreview(validateStage(draft, target)) };
    }
    if (raw == null) {
      return { stage: target, status: draft.stages[target].status, data: null, chars: 0, validation: validationPreview(validateStage(draft, target)) };
    }
    const data = normalizeStageForRead(target, raw);
    const chars = JSON.stringify(data).length;
    const base = {
      stage: target,
      status: draft.stages[target].status,
      chars,
      validation: validationPreview(validateStage(draft, target))
    };
    if (chars <= MAX_STAGE_READ_CHARS) return Object.assign(base, { data });
    return Object.assign(base, {
      data: null,
      truncated: true,
      overview: compactTopLevel(data),
      note: '阶段数据超过单次读取上限，请用 entity/file 目标按 id 或路径读取。'
    });
  }

  function slugMatch(left, right) {
    const a = oneLine(left, 160);
    const b = oneLine(right, 160);
    if (!a || !b) return false;
    return a === b || DnD.slugify(a) === DnD.slugify(b);
  }

  function clipDeep(value, max, depth) {
    if (depth > 6) return '';
    if (typeof value === 'string') return value.length > max ? `${value.slice(0, max)}…（已截断）` : value;
    if (Array.isArray(value)) return value.slice(0, 40).map((entry) => clipDeep(entry, max, depth + 1));
    if (isPlainObject(value)) {
      const out = {};
      for (const [key, entry] of Object.entries(value).slice(0, 60)) out[key] = clipDeep(entry, max, depth + 1);
      return out;
    }
    return value;
  }

  function readEntity(draft, args) {
    const kind = oneLine(args.kind, 40);
    const id = oneLine(args.id, 120);
    if (!READ_ENTITY_KINDS.includes(kind)) return { ok: false, error: `未知实体类型: ${kind || '(空)'}。` };
    if (!id) return { ok: false, error: 'entity 目标需要 id。' };
    const sessionId = oneLine(args.sessionId, 120);
    const outline = stageData(draft, 'outline') || {};
    const world = stageData(draft, 'world') || {};
    const details = stageData(draft, 'details') || {};
    const worldSeed = isPlainObject(world.worldSeed) ? world.worldSeed : {};
    const seed = isPlainObject(world.seed) ? world.seed : {};
    const pluralByKind = {
      location: 'locations', route: 'routes', npc: 'npcs', faction: 'factions',
      book: 'books', lore: 'lore', handout: 'handouts'
    };
    const found = { kind, id };
    let any = false;
    const take = (entry, slot) => {
      if (!isPlainObject(found[slot])) found[slot] = entry;
      any = true;
    };

    if (kind === 'session') {
      const hit = asList(outline.sessions).find((s) => isPlainObject(s) && slugMatch(s.id, id));
      if (hit) take(hit, 'outline');
    } else if (kind === 'event') {
      const matches = (list) => asList(list)
        .filter((e) => isPlainObject(e) && slugMatch(e.id, id) && (!sessionId || e.sessionId === sessionId));
      const outlineEvents = matches(outline.events);
      const worldEvents = matches(world.events);
      if (outlineEvents.length) take(outlineEvents[0], 'outline');
      if (worldEvents.length) take(worldEvents[0], 'world');
      const all = [...outlineEvents, ...worldEvents];
      if (all.length > 1) found.matches = all;
    } else if (kind === 'quest') {
      const outlineQuest = asList(outline.quests).find((q) => isPlainObject(q) && slugMatch(q.id, id));
      if (outlineQuest) take(outlineQuest, 'outline');
      const seedQuest = asList(seed.quests).find((q) => isPlainObject(q) && slugMatch(q.id, id));
      if (seedQuest) take(seedQuest, 'seed');
    } else if (kind === 'check' || kind === 'enemy') {
      const key = kind === 'check' ? 'checkId' : 'enemyId';
      const list = kind === 'check' ? details.checkDetails : details.enemyDetails;
      const matches = asList(list)
        .filter((entry) => isPlainObject(entry) && slugMatch(entry[key], id) && (!sessionId || entry.sessionId === sessionId));
      if (matches.length) {
        take(matches[0], 'detail');
        if (matches.length > 1) found.matches = matches;
      }
    } else {
      const plural = pluralByKind[kind];
      if (plural && kind !== 'route' && kind !== 'book' && kind !== 'lore' && kind !== 'handout') {
        const outlineEntity = asList(outline[plural]).find((e) => isPlainObject(e) && slugMatch(e.id, id));
        if (outlineEntity) take(outlineEntity, 'outline');
      }
      if (plural) {
        const worldEntity = asList(worldSeed[plural]).find((e) => isPlainObject(e) && slugMatch(e.id, id));
        if (worldEntity) take(worldEntity, 'world');
        const detail = asList(details.worldDetails).find((d) => isPlainObject(d) && d.kind === kind && slugMatch(d.id, id));
        if (detail) take(detail, 'worldDetail');
      }
      // Stage 2 also owns playable seed records for NPCs and books.
      if (kind === 'npc') {
        const seedNpc = asList(seed.npcs).find((n) => isPlainObject(n) && slugMatch(n.id, id));
        if (seedNpc) take(seedNpc, 'seed');
      }
      if (kind === 'book') {
        const seedBook = asList(seed.books).find((b) => isPlainObject(b) && slugMatch(b.id, id));
        if (seedBook) take(seedBook, 'seed');
        const bookDetail = asList(details.bookDetails).find((d) => isPlainObject(d) && slugMatch(d.id, id));
        if (bookDetail) take(bookDetail, 'bookDetail');
      }
    }
    if (!any) return { ok: false, error: `未找到 ${kind} '${id}'。` };
    return { ok: true, value: clipDeep(found, MAX_ENTITY_READ_CHARS, 0) };
  }

  function sliceLines(body, rawOffset, rawLimit, extra) {
    const lines = String(body == null ? '' : body).replace(/\r\n/g, '\n').split('\n');
    const offset = DnD.clamp(DnD.intOr(rawOffset, 0), 0, Math.max(0, lines.length));
    const limit = DnD.clamp(DnD.intOr(rawLimit, READ_DEFAULT_LINES), 1, READ_MAX_LINES);
    const end = Math.min(lines.length, offset + limit);
    const selected = lines.slice(offset, end);
    const joined = selected.join('\n');
    let content = joined;
    let truncated = end < lines.length;
    let nextOffset = truncated ? end : null;
    if (joined.length > MAX_LINE_READ_CHARS) {
      // Fit whole lines into the character budget so `nextOffset` is a real
      // resume point. A single line longer than the budget is clipped; its
      // remainder cannot be addressed by line offset.
      let count = 0;
      let used = 0;
      for (const line of selected) {
        const cost = count === 0 ? line.length : line.length + 1;
        if (used + cost > MAX_LINE_READ_CHARS) break;
        used += cost;
        count++;
      }
      content = count > 0 ? selected.slice(0, count).join('\n') : selected[0].slice(0, MAX_LINE_READ_CHARS);
      const resume = offset + Math.max(1, count);
      nextOffset = resume < lines.length ? resume : null;
      truncated = true;
    }
    return {
      ...(isPlainObject(extra) ? extra : {}),
      offset,
      limit,
      totalLines: lines.length,
      content,
      truncated,
      nextOffset
    };
  }

  function readFile(draft, args) {
    const details = stageData(draft, 'details') || {};
    const files = isPlainObject(details.files) ? details.files : {};
    const path = typeof args.path === 'string' ? args.path : '';
    const safe = safeScenarioPath(path);
    if (!safe) return { ok: false, error: `非法或缺失的文件路径: '${path}'。` };
    if (!Object.prototype.hasOwnProperty.call(files, safe)) {
      return { ok: false, error: `草稿中没有文件 '${safe}'。` };
    }
    return { ok: true, value: sliceLines(files[safe], args.offset, args.limit, { path: safe }) };
  }

  function readSource(draft, args) {
    if (draft.mode !== 'file') return { ok: false, error: 'source 目标仅适用于 file 模式草稿。' };
    const brief = isPlainObject(draft.brief) ? draft.brief : {};
    if (!text(brief.sourceText)) return { ok: false, error: '草稿没有源材料。' };
    return {
      ok: true,
      value: sliceLines(brief.sourceText, args.offset, args.limit, {
        fileName: brief.fileName,
        sourceKind: brief.sourceKind
      })
    };
  }

  function readProblems(draft, stage) {
    const validation = validateStage(draft, stage);
    return {
      stage,
      ok: validation.ok !== false,
      problems: asList(validation.problems).slice(),
      warnings: asList(validation.warnings).slice(),
      coverage: DnD.deepClone(validation.coverage || {})
    };
  }

  function readTarget(draft, stage, args) {
    const target = oneLine(args.target, 40) || 'summary';
    if (!READ_TARGETS.includes(target)) return { ok: false, error: `未知读取目标: ${target}。` };
    if (target === 'summary') return { ok: true, value: readSummary(draft, stage) };
    if (target === 'stage') {
      const targetStage = STAGES.includes(args.stage) ? args.stage : stage;
      return { ok: true, value: readStage(draft, targetStage) };
    }
    if (target === 'entity') return readEntity(draft, args);
    if (target === 'file') return readFile(draft, args);
    if (target === 'source') return readSource(draft, args);
    return { ok: true, value: readProblems(draft, stage) };
  }

  function searchStrings(value) {
    const out = [];
    const walk = (node, depth) => {
      if (out.length >= 40 || depth > 5) return;
      if (typeof node === 'string') {
        const s = node.trim();
        if (s) out.push(s);
        return;
      }
      if (Array.isArray(node)) {
        for (const entry of node.slice(0, 50)) walk(entry, depth + 1);
        return;
      }
      if (isPlainObject(node)) {
        for (const [key, entry] of Object.entries(node).slice(0, 60)) {
          if (key === 'at' || key === 'createdAt' || key === 'updatedAt') continue;
          walk(entry, depth + 1);
        }
      }
    };
    walk(value, 0);
    return out;
  }

  function searchSnippet(value, needle) {
    const raw = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    const at = raw.toLowerCase().indexOf(needle);
    if (at < 0) return '';
    const start = Math.max(0, at - 60);
    const end = Math.min(raw.length, at + needle.length + 100);
    return `${start > 0 ? '…' : ''}${raw.slice(start, end)}${end < raw.length ? '…' : ''}`;
  }

  function searchEntryId(entry) {
    if (!isPlainObject(entry)) return '';
    return oneLine(entry.id || entry.checkId || entry.enemyId || entry.eventId || '', 120);
  }

  function searchEntryTitle(entry) {
    if (!isPlainObject(entry)) return '';
    return oneLine(entry.title || entry.name || entry.label || entry.eventId || entry.checkId || entry.enemyId || '', 160);
  }

  function searchCollections(draft) {
    const outline = stageData(draft, 'outline') || {};
    const world = stageData(draft, 'world') || {};
    const details = stageData(draft, 'details') || {};
    const worldSeed = isPlainObject(world.worldSeed) ? world.worldSeed : {};
    const seed = isPlainObject(world.seed) ? world.seed : {};
    const kindByPlural = {
      locations: 'location', routes: 'route', npcs: 'npc', factions: 'faction',
      books: 'book', lore: 'lore', handouts: 'handout'
    };
    const collections = [
      { scope: 'outline', kind: 'session', path: 'outline.sessions', list: outline.sessions },
      { scope: 'outline', kind: 'location', path: 'outline.locations', list: outline.locations },
      { scope: 'outline', kind: 'npc', path: 'outline.npcs', list: outline.npcs },
      { scope: 'outline', kind: 'event', path: 'outline.events', list: outline.events },
      { scope: 'outline', kind: 'quest', path: 'outline.quests', list: outline.quests },
      { scope: 'outline', kind: 'faction', path: 'outline.factions', list: outline.factions },
      { scope: 'outline', kind: 'arc', path: 'outline.arcs', list: outline.arcs }
    ];
    for (const [plural] of WORLD_SEED_KINDS) {
      collections.push({ scope: 'world', kind: kindByPlural[plural], path: `world.worldSeed.${plural}`, list: worldSeed[plural] });
    }
    collections.push(
      { scope: 'world', kind: 'quest', path: 'world.seed.quests', list: seed.quests },
      { scope: 'world', kind: 'npc', path: 'world.seed.npcs', list: seed.npcs },
      { scope: 'world', kind: 'book', path: 'world.seed.books', list: seed.books },
      { scope: 'world', kind: 'event', path: 'world.events', list: world.events },
      { scope: 'details', kind: 'worldDetail', path: 'details.worldDetails', list: details.worldDetails },
      { scope: 'details', kind: 'event', path: 'details.eventDetails', list: details.eventDetails },
      { scope: 'details', kind: 'check', path: 'details.checkDetails', list: details.checkDetails },
      { scope: 'details', kind: 'enemy', path: 'details.enemyDetails', list: details.enemyDetails },
      { scope: 'details', kind: 'book', path: 'details.bookDetails', list: details.bookDetails }
    );
    return collections;
  }

  function scenarioSearch(draft, args) {
    const query = oneLine(args.query, 200);
    if (!query) return { ok: false, error: 'search 需要 query。' };
    const needle = query.toLowerCase();
    const scope = ['all', 'outline', 'world', 'details', 'files'].includes(args.scope) ? args.scope : 'all';
    const limit = DnD.clamp(DnD.intOr(args.limit, SEARCH_DEFAULT_LIMIT), 1, SEARCH_MAX_LIMIT);
    const results = [];

    if (scope !== 'files') {
      for (const collection of searchCollections(draft)) {
        if (scope !== 'all' && collection.scope !== scope) continue;
        asList(collection.list).forEach((entry, index) => {
          if (results.length >= limit) return;
          const id = searchEntryId(entry);
          const title = searchEntryTitle(entry);
          const strings = [title, id, ...searchStrings(entry)];
          let snippet = '';
          for (const value of strings) {
            if (!value) continue;
            if (!value.toLowerCase().includes(needle)) continue;
            snippet = searchSnippet(value, needle);
            break;
          }
          if (!snippet) return;
          results.push({
            scope: collection.scope,
            kind: collection.kind,
            id,
            title,
            path: `${collection.path}[${index}]`,
            snippet
          });
        });
      }
    }

    if ((scope === 'all' || scope === 'files') && results.length < limit) {
      const details = stageData(draft, 'details') || {};
      const files = isPlainObject(details.files) ? details.files : {};
      for (const path of Object.keys(files).sort()) {
        if (results.length >= limit) break;
        const body = String(files[path] == null ? '' : files[path]);
        let snippet = '';
        if (path.toLowerCase().includes(needle)) snippet = searchSnippet(path, needle);
        else if (body.toLowerCase().includes(needle)) snippet = searchSnippet(body, needle);
        if (!snippet) continue;
        results.push({ scope: 'files', kind: 'file', id: path, title: path, path, snippet });
      }
    }

    return { ok: true, results };
  }

  function outlineAuditSummary(outline) {
    return `outline ${asList(outline.sessions).length} sessions, ` +
      `${asList(outline.npcs).length} npcs, ${asList(outline.locations).length} locations, ` +
      `${asList(outline.events).length} events, ${asList(outline.quests).length} quests`;
  }

  function writeOutlineTool(draft, args, stage) {
    const normalized = normalizeOutline(args);
    const validation = validateOutline(normalized);
    const problems = asList(validation.problems);
    const warnings = asList(validation.warnings);
    if (!validation.ok) {
      const result = {
        ok: false,
        problems,
        warnings,
        coverage: DnD.deepClone(validation.coverage || {}),
        error: problems[0] || '大纲校验失败。'
      };
      return { ok: false, draft, result, problems, warnings };
    }
    const now = DnD.nowIso();
    const next = DnD.deepClone(draft);
    next.stages.outline.data = normalized;
    next.stages.outline.status = 'draft';
    next.stages.outline.updatedAt = now;
    next.stages.outline.validation = DnD.deepClone({
      ok: true,
      problems: [],
      warnings,
      coverage: validation.coverage
    });
    next.updatedAt = now;
    next.audit.push({
      at: now,
      stage: STAGES.includes(stage) ? stage : 'outline',
      tool: 'scenario_write_outline',
      summary: outlineAuditSummary(normalized),
      ok: true
    });
    while (next.audit.length > MAX_AUDIT) next.audit.shift();
    const result = {
      ok: true,
      problems: [],
      warnings,
      coverage: DnD.deepClone(validation.coverage || {}),
      ids: {
        sessions: normalized.sessions.map((s) => s.id),
        npcs: normalized.npcs.map((n) => n.id),
        locations: normalized.locations.map((l) => l.id),
        events: normalized.events.map((e) => e.id),
        quests: normalized.quests.map((q) => q.id),
        factions: normalized.factions.map((f) => f.id)
      }
    };
    return { ok: true, draft: next, result, problems: [], warnings };
  }

  /* ------------------------------------------------------------------ */
  /* Stage 2 tools                                                      */
  /* ------------------------------------------------------------------ */

  function stage2Failure(draft, problems, options) {
    const opts = isPlainObject(options) ? options : {};
    const list = asList(problems).filter(Boolean);
    const warnings = asList(opts.warnings);
    const result = {
      ok: false,
      problems: list,
      warnings,
      error: list[0] || '阶段 2 写入失败。'
    };
    if (opts.coverage) result.coverage = DnD.deepClone(opts.coverage);
    return { ok: false, draft, result, problems: list, warnings };
  }

  // Stage-2 writes start from the seeded world. A draft that reaches the stage
  // without data gets the same outline-derived stubs; existing data is only
  // re-normalized so every writer can rely on the four world keys.
  function stage2Draft(draft) {
    const next = DnD.deepClone(draft);
    if (!isPlainObject(next.stages.world.data)) seedStage2(next);
    else next.stages.world.data = normalizeWorld(next.stages.world.data);
    return next;
  }

  // The effective id of an item that has not been normalized yet: explicit id
  // first, then the same title/name/label fallbacks its normalizer uses.
  function stage2ItemKey(item, fields) {
    if (!isPlainObject(item)) return '';
    const explicit = slugOr(item.id);
    if (explicit) return explicit;
    for (const field of fields) {
      const value = slugOr(item[field]);
      if (value) return value;
    }
    return '';
  }

  function stage2InvalidKeyMessage(label, indices, fields) {
    const shown = indices.map((index) => index + 1).join(', ');
    return `${label} 的第 ${shown} 项无法推导 id（需要 id 或 ${fields.join('/')}）。`;
  }

  // Upsert by effective id, preserving fields the caller did not send. Nested
  // `meta` is merged one level so a later write cannot drop route from/to or
  // location region by sending a partial meta object.
  function stage2Upsert(list, items, fields) {
    const keyFields = asList(fields);
    const out = asList(list).map((entry) => DnD.deepClone(entry));
    let added = 0;
    let updated = 0;
    const invalid = [];
    asList(items).forEach((raw, index) => {
      const item = DnD.deepClone(raw);
      const key = stage2ItemKey(item, keyFields);
      if (!key) {
        invalid.push(index);
        return;
      }
      if (!slugOr(item.id)) item.id = key;
      let found = -1;
      for (let i = 0; i < out.length; i++) {
        if (isPlainObject(out[i]) && stage2ItemKey(out[i], keyFields) === key) {
          found = i;
          break;
        }
      }
      if (found < 0) {
        out.push(item);
        added++;
        return;
      }
      const existing = out[found];
      const merged = Object.assign({}, existing, item, { id: existing.id || key });
      if (isPlainObject(existing.meta) && isPlainObject(item.meta)) {
        merged.meta = Object.assign({}, existing.meta, item.meta);
      }
      out[found] = merged;
      updated++;
    });
    return { list: out, added, updated, invalid };
  }

  function stage2Remove(list, rawIds) {
    const ids = [];
    for (const raw of asList(rawIds)) {
      const id = slugOr(raw);
      if (id && !ids.includes(id)) ids.push(id);
    }
    const wanted = new Set(ids);
    const existing = new Set(asList(list).map((entry) => (isPlainObject(entry) ? entry.id : '')).filter(Boolean));
    const out = asList(list).filter((entry) => !(isPlainObject(entry) && wanted.has(entry.id)));
    return {
      list: out,
      removed: asList(list).length - out.length,
      missing: ids.filter((id) => !existing.has(id))
    };
  }

  function stage2OutlineIds(draft, plural) {
    const outline = stageData(draft, 'outline') || {};
    // `derived` marks a stage-2 preview quest; only authored stage-1 entities
    // are protected from stage-2 removal.
    return new Set(asList(outline[plural])
      .filter((entry) => isPlainObject(entry) && entry.derived !== true)
      .map((entry) => entry.id)
      .filter(Boolean));
  }

  // `seed.quests` is the source of truth for quest↔session links. Stage 2 may
  // add or remove quests, but it cannot edit the approved outline, so after the
  // world passes validation the outline's quest list and per-session questIds
  // are rebuilt as a derived preview: authored quests keep `derived: false`,
  // stage-2 additions are marked `derived: true`, and a derived quest disappears
  // once its seed record is gone. This must run only after validateWorld:
  // deriving first would hide a removed main outline quest from the world
  // coverage check (validateWorld compares against the original outline ids).
  function stage2OutlineQuestPreview(seedQuest, questId, derived) {
    return {
      id: questId,
      title: oneLine(seedQuest.title, 160),
      category: QUEST_CATEGORIES.includes(seedQuest.category) ? seedQuest.category : 'main',
      objective: text(seedQuest.objective, MAX_WORLD_TEXT),
      reward: oneLine(seedQuest.reward, 500),
      notes: text(seedQuest.notes, MAX_WORLD_TEXT),
      sessionIds: DnD.uniqueStrings(seedQuest.sessions, 20, 120),
      derived
    };
  }

  function syncOutlineQuestPreview(draft) {
    const outline = isPlainObject(draft.stages.outline.data) ? draft.stages.outline.data : null;
    const world = isPlainObject(draft.stages.world.data) ? draft.stages.world.data : null;
    if (!outline || !world || !isPlainObject(world.seed)) return;
    const seedById = new Map();
    for (const quest of asList(world.seed.quests)) {
      if (!isPlainObject(quest)) continue;
      const questId = slugOr(quest.id);
      if (!questId || seedById.has(questId)) continue;
      seedById.set(questId, quest);
    }
    const quests = [];
    const seen = new Set();
    for (const existing of asList(outline.quests)) {
      if (!isPlainObject(existing)) continue;
      const questId = slugOr(existing.id);
      if (!questId || seen.has(questId)) continue;
      const derived = existing.derived === true;
      const seedQuest = seedById.get(questId);
      if (!seedQuest) {
        // A non-derived quest without a seed record is a validation failure;
        // keep it as authored rather than silently dropping it here.
        if (derived) continue;
        seen.add(questId);
        quests.push(Object.assign({}, existing, { id: questId, derived: false }));
        continue;
      }
      seen.add(questId);
      quests.push(stage2OutlineQuestPreview(seedQuest, questId, derived));
    }
    for (const [questId, seedQuest] of seedById) {
      if (seen.has(questId)) continue;
      seen.add(questId);
      quests.push(stage2OutlineQuestPreview(seedQuest, questId, true));
    }
    outline.quests = quests.slice(0, MAX_OUTLINE_QUESTS);
    const bySession = new Map();
    for (const quest of outline.quests) {
      for (const sessionId of asList(quest.sessionIds)) {
        if (!bySession.has(sessionId)) bySession.set(sessionId, new Set());
        bySession.get(sessionId).add(quest.id);
      }
    }
    for (const session of asList(outline.sessions)) {
      if (!isPlainObject(session)) continue;
      const sessionId = slugOr(session.id);
      session.questIds = [...(bySession.get(sessionId) || [])].sort();
    }
  }

  // Before stage-2 world validation, drop derived preview quests whose seed
  // records were removed so coverage does not demand a quest the agent just
  // deleted. Authored (non-derived) outline quests are never pruned.
  function pruneDerivedOutlineQuests(draft) {
    const outline = isPlainObject(draft.stages.outline.data) ? draft.stages.outline.data : null;
    const world = isPlainObject(draft.stages.world.data) ? draft.stages.world.data : null;
    if (!outline || !world || !isPlainObject(world.seed)) return;
    const seedIds = new Set(asList(world.seed.quests)
      .map((quest) => (isPlainObject(quest) ? slugOr(quest.id) : ''))
      .filter(Boolean));
    outline.quests = asList(outline.quests).filter((quest) => (
      !isPlainObject(quest) || quest.derived !== true || seedIds.has(slugOr(quest.id))
    ));
  }

  function commitStage2World(next, stage, tool, summary, validation) {
    const now = DnD.nowIso();
    const warnings = asList(validation.warnings);
    next.stages.world.status = 'draft';
    next.stages.world.updatedAt = now;
    next.stages.world.validation = DnD.deepClone({
      ok: true,
      problems: [],
      warnings,
      coverage: validation.coverage
    });
    next.updatedAt = now;
    next.audit.push({
      at: now,
      stage: STAGES.includes(stage) ? stage : 'world',
      tool,
      summary,
      ok: true
    });
    while (next.audit.length > MAX_AUDIT) next.audit.shift();
    return { ok: true, problems: [], warnings, coverage: DnD.deepClone(validation.coverage || {}) };
  }

  // Stage 5 writes can touch more than one stage at once (for example an
  // outline event plus a world event). Mark every changed stage as a draft and
  // record a single audit row under the current stage.
  function commitTouched(next, stages, stage, tool, summary) {
    const now = DnD.nowIso();
    for (const key of asList(stages)) {
      const entry = next.stages[key] || normalizeStage(null, key);
      entry.status = 'draft';
      entry.updatedAt = now;
      // `local` marks that only the write's own reference checks ran; the full
      // stage/final gate stays in scenario_finish.
      entry.validation = DnD.deepClone({ ok: true, problems: [], warnings: [], local: true });
      next.stages[key] = entry;
    }
    next.updatedAt = now;
    next.audit.push({
      at: now,
      stage: STAGES.includes(stage) ? stage : 'review',
      tool,
      summary,
      ok: true
    });
    while (next.audit.length > MAX_AUDIT) next.audit.shift();
    return { ok: true, problems: [], warnings: [], local: true };
  }

  function upsertWorldTool(draft, args, stage) {
    const reviewMode = stage === 'review';
    const kind = oneLine(args.kind, 40);
    if (!STAGE2_WORLD_KINDS.includes(kind)) {
      return stage2Failure(draft, [`kind 必须是 ${STAGE2_WORLD_KINDS.join('/')}。`]);
    }
    const rawItems = args.items == null ? [] : args.items;
    const rawRemove = args.removeIds == null ? [] : args.removeIds;
    if (!Array.isArray(rawItems)) return stage2Failure(draft, ['items 必须是数组。']);
    if (!Array.isArray(rawRemove)) return stage2Failure(draft, ['removeIds 必须是数组。']);
    if (rawItems.length > MAX_STAGE2_ITEMS || rawRemove.length > MAX_STAGE2_ITEMS) {
      return stage2Failure(draft, [`items / removeIds 每次最多 ${MAX_STAGE2_ITEMS} 条。`]);
    }
    if (!rawItems.length && !rawRemove.length) {
      return stage2Failure(draft, ['items 与 removeIds 至少提供一个。']);
    }
    if (rawItems.some((entry) => !isPlainObject(entry))) {
      return stage2Failure(draft, ['items 的每一项必须是对象。']);
    }
    const removeIds = rawRemove.map((id) => slugOr(id)).filter(Boolean);
    const outlineIds = stage2OutlineIds(draft, kind);
    const blocked = removeIds.filter((id) => outlineIds.has(id));
    if (blocked.length) {
      return stage2Failure(draft, [
        `大纲 ${kind} 的 id 不能由阶段 2 删除: ${blocked.join(', ')}；请回阶段 1 处理。`
      ]);
    }

    const next = stage2Draft(draft);
    const data = next.stages.world.data;
    const merged = stage2Upsert(data.worldSeed[kind], rawItems, STAGE2_WORLD_KEY_FIELDS);
    if (merged.invalid.length) {
      return stage2Failure(draft, [
        stage2InvalidKeyMessage(`worldSeed.${kind}`, merged.invalid, STAGE2_WORLD_KEY_FIELDS)
      ]);
    }
    const removed = stage2Remove(merged.list, removeIds);
    if (removed.missing.length) {
      return stage2Failure(draft, [`worldSeed.${kind} 中不存在 id: ${removed.missing.join(', ')}。`]);
    }
    data.worldSeed[kind] = removed.list;
    next.stages.world.data = normalizeWorld(data);
    const validation = validateWorld(next, reviewMode ? { coverage: false } : null);
    if (!validation.ok) {
      return stage2Failure(draft, validation.problems, {
        warnings: validation.warnings,
        coverage: validation.coverage
      });
    }
    const result = commitStage2World(
      next,
      stage,
      'scenario_upsert_world',
      `worldSeed.${kind}: +${merged.added} ~${merged.updated} -${removed.removed}`,
      validation
    );
    return { ok: true, draft: next, result, problems: [], warnings: asList(validation.warnings) };
  }

  function updateSeedTool(draft, args, stage) {
    const reviewMode = stage === 'review';
    const provided = {};
    for (const key of STAGE2_SEED_ARRAYS) {
      if (args[key] == null) continue;
      if (!Array.isArray(args[key])) return stage2Failure(draft, [`seed.${key} 必须是数组。`]);
      if (args[key].length > MAX_STAGE2_ITEMS) {
        return stage2Failure(draft, [`seed.${key} 每次最多 ${MAX_STAGE2_ITEMS} 条。`]);
      }
      if (args[key].some((entry) => !isPlainObject(entry))) {
        return stage2Failure(draft, [`seed.${key} 的每一项必须是对象。`]);
      }
      provided[key] = args[key];
    }
    if (args.clocks != null && !isPlainObject(args.clocks)) {
      return stage2Failure(draft, ['clocks 必须是对象。']);
    }
    if (args.flags != null && !isPlainObject(args.flags)) {
      return stage2Failure(draft, ['flags 必须是对象。']);
    }
    if (args.start != null && !isPlainObject(args.start)) {
      return stage2Failure(draft, ['start 必须是对象。']);
    }
    if (args.dmNotes != null && typeof args.dmNotes !== 'string') {
      return stage2Failure(draft, ['dmNotes 必须是字符串。']);
    }
    const rawRemove = args.removeIds == null ? [] : args.removeIds;
    if (!Array.isArray(rawRemove)) return stage2Failure(draft, ['removeIds 必须是数组。']);
    if (rawRemove.length > MAX_STAGE2_ITEMS) {
      return stage2Failure(draft, [`removeIds 每次最多 ${MAX_STAGE2_ITEMS} 条。`]);
    }
    const removes = [];
    const seenRemoves = new Set();
    for (const entry of rawRemove) {
      if (!isPlainObject(entry)) {
        return stage2Failure(draft, ['removeIds 的每一项必须是 { kind, id }。']);
      }
      const listKey = STAGE2_REMOVE_KINDS[oneLine(entry.kind, 20)];
      if (!listKey) return stage2Failure(draft, ['removeIds.kind 必须是 quest/npc/book。']);
      const id = slugOr(entry.id);
      if (!id) return stage2Failure(draft, ['removeIds.id 不能为空。']);
      const key = `${listKey}:${id}`;
      if (seenRemoves.has(key)) continue;
      seenRemoves.add(key);
      removes.push({ list: listKey, id });
    }
    if (!Object.keys(provided).length && args.clocks == null && args.flags == null &&
        args.dmNotes == null && args.start == null && !removes.length) {
      return stage2Failure(draft, ['至少提供一个更新字段或 removeIds。']);
    }

    // Outline quests and NPCs belong to stage 1; stage 2 may flesh them out but
    // never delete them. Other outline entities are not stored in seed lists.
    const outlineQuests = stage2OutlineIds(draft, 'quests');
    const outlineNpcs = stage2OutlineIds(draft, 'npcs');
    const blocked = removes.filter((entry) => (
      (entry.list === 'quests' && outlineQuests.has(entry.id)) ||
      (entry.list === 'npcs' && outlineNpcs.has(entry.id))
    ));
    if (blocked.length) {
      const labels = blocked.map((entry) => `seed.${entry.list}/${entry.id}`).join(', ');
      return stage2Failure(draft, [`大纲引用的记录不能由阶段 2 删除: ${labels}；请回阶段 1 处理。`]);
    }

    const next = stage2Draft(draft);
    const data = next.stages.world.data;
    const seed = data.seed;
    const counts = {};
    for (const key of STAGE2_SEED_ARRAYS) {
      const fields = STAGE2_SEED_KEY_FIELDS[key];
      const merged = stage2Upsert(seed[key], provided[key] || [], fields);
      if (merged.invalid.length) {
        return stage2Failure(draft, [stage2InvalidKeyMessage(`seed.${key}`, merged.invalid, fields)]);
      }
      seed[key] = merged.list;
      counts[key] = { added: merged.added, updated: merged.updated, removed: 0 };
    }
    for (const entry of removes) {
      const removed = stage2Remove(seed[entry.list], [entry.id]);
      if (removed.missing.length) {
        return stage2Failure(draft, [`seed.${entry.list} 中不存在 id: ${entry.id}。`]);
      }
      seed[entry.list] = removed.list;
      counts[entry.list].removed += removed.removed;
    }
    if (args.clocks != null) {
      const mergedClocks = Object.assign({}, seed.clocks);
      for (const [name, rawClock] of Object.entries(args.clocks)) {
        const key = DnD.slugify(oneLine(name, 80));
        if (!key) continue;
        const current = isPlainObject(mergedClocks[key]) ? mergedClocks[key] : {};
        mergedClocks[key] = isPlainObject(rawClock) ? Object.assign({}, current, rawClock) : rawClock;
      }
      seed.clocks = mergedClocks;
    }
    if (args.flags != null) seed.flags = Object.assign({}, seed.flags, args.flags);
    if (args.dmNotes != null) seed.dmNotes = args.dmNotes;
    if (args.start != null) data.start = Object.assign({}, data.start, args.start);
    next.stages.world.data = normalizeWorld(data);
    pruneDerivedOutlineQuests(next);
    const validation = validateWorld(next, reviewMode ? { coverage: false } : null);
    if (!validation.ok) {
      return stage2Failure(draft, validation.problems, {
        warnings: validation.warnings,
        coverage: validation.coverage
      });
    }
    syncOutlineQuestPreview(next);
    const summary = STAGE2_SEED_ARRAYS
      .map((key) => `${key} +${counts[key].added} ~${counts[key].updated} -${counts[key].removed}`)
      .join(', ');
    const result = commitStage2World(
      next,
      stage,
      'scenario_update_seed',
      summary,
      validation
    );
    Object.assign(result, { changed: DnD.deepClone(counts) });
    return { ok: true, draft: next, result, problems: [], warnings: asList(validation.warnings) };
  }

  // Incoming references to an event id. Both `scenario_delete` and stage-5
  // `scenario_upsert_events` removals refuse these instead of cascading.
  function eventReferenceProblems(draft, id, prefix) {
    const details = stageData(draft, 'details') || {};
    const stats = stageData(draft, 'stats') || {};
    const problems = [];
    const blocked = (what) => problems.push(`${what} 仍引用${prefix} '${id}'，不能删除；请先清理引用。`);
    for (const detail of asList(details.eventDetails)) {
      if (isPlainObject(detail) && slugOr(detail.eventId) === id) {
        blocked(`事件细节 '${detail.sessionId || '?'}:${id}'`);
      }
    }
    for (const detail of asList(details.checkDetails)) {
      if (isPlainObject(detail) && slugOr(detail.eventId) === id) blocked(`检定 '${detail.checkId || '?'}'`);
    }
    for (const detail of asList(details.enemyDetails)) {
      if (isPlainObject(detail) && slugOr(detail.eventId) === id) blocked(`敌人 '${detail.enemyId || '?'}'`);
    }
    for (const row of asList(stats.sessionPlan)) {
      for (const keyEvent of asList(isPlainObject(row) && row.keyEvents)) {
        if (isPlainObject(keyEvent) && slugOr(keyEvent.id) === id) {
          blocked(`数值 sessionPlan '${row.id || '?'}' 的 keyEvents`);
        }
      }
    }
    return problems;
  }

  function upsertEventsTool(draft, args, stage) {
    const reviewMode = stage === 'review';
    const rawEvents = args.events == null ? [] : args.events;
    const rawRemove = args.removeIds == null ? [] : args.removeIds;
    if (!Array.isArray(rawEvents)) return stage2Failure(draft, ['events 必须是数组。']);
    if (!Array.isArray(rawRemove)) return stage2Failure(draft, ['removeIds 必须是数组。']);
    if (rawEvents.length > MAX_STAGE2_ITEMS || rawRemove.length > MAX_STAGE2_ITEMS) {
      return stage2Failure(draft, [`events / removeIds 每次最多 ${MAX_STAGE2_ITEMS} 条。`]);
    }
    if (!rawEvents.length && !rawRemove.length) {
      return stage2Failure(draft, ['events 与 removeIds 至少提供一个。']);
    }
    if (rawEvents.some((entry) => !isPlainObject(entry))) {
      return stage2Failure(draft, ['events 的每一项必须是对象。']);
    }
    const eventKeys = rawEvents.map((entry) => stage2ItemKey(entry, STAGE2_EVENT_KEY_FIELDS));
    const invalidKeys = eventKeys
      .map((key, index) => (key ? -1 : index))
      .filter((index) => index >= 0);
    if (invalidKeys.length) {
      return stage2Failure(draft, [
        stage2InvalidKeyMessage('events', invalidKeys, STAGE2_EVENT_KEY_FIELDS)
      ]);
    }

    const next = stage2Draft(draft);
    const outline = isPlainObject(next.stages.outline.data) ? next.stages.outline.data : null;
    const outlineEvents = outline ? asList(outline.events) : [];
    const outlineById = new Map(
      outlineEvents
        .filter((entry) => isPlainObject(entry) && entry.id)
        .map((entry) => [entry.id, entry])
    );

    // Stage 5 may edit an existing outline event in place; every stage still
    // routes new ids to world.events. Only scenario_delete removes outline
    // events, after its reference check.
    const outlineItems = [];
    const worldItems = [];
    rawEvents.forEach((entry, index) => {
      if (reviewMode && outlineById.has(eventKeys[index])) outlineItems.push(entry);
      else worldItems.push(entry);
    });
    if (!reviewMode) {
      const collided = [...new Set(eventKeys.filter((id) => outlineById.has(id)))];
      if (collided.length) {
        return stage2Failure(draft, [
          `不能修改大纲事件: ${collided.join(', ')}；阶段 2 只能新增独立事件。`
        ]);
      }
    }
    const removeIds = rawRemove.map((id) => slugOr(id)).filter(Boolean);
    const outlineRemoveIds = reviewMode ? removeIds.filter((id) => outlineById.has(id)) : [];
    const worldRemoveIds = reviewMode
      ? removeIds.filter((id) => !outlineById.has(id))
      : removeIds;
    if (!reviewMode) {
      const blockedRemoves = removeIds.filter((id) => outlineById.has(id));
      if (blockedRemoves.length) {
        return stage2Failure(draft, [
          `不能通过本工具删除大纲事件: ${blockedRemoves.join(', ')}；请用 scenario_delete 清理引用后再删除。`
        ]);
      }
    } else if (outlineRemoveIds.length) {
      // Stage 5 may remove an outline event here, but only after its detail and
      // stats references are gone; otherwise return the reference list and
      // leave the draft untouched.
      const referenceProblems = [];
      for (const id of outlineRemoveIds) {
        referenceProblems.push(...eventReferenceProblems(draft, id, '大纲事件'));
      }
      if (referenceProblems.length) return stage2Failure(draft, referenceProblems);
    }

    const data = next.stages.world.data;
    const existingById = new Map(asList(data.events).map((entry) => [entry.id, entry]));
    for (const entry of worldItems) {
      const id = stage2ItemKey(entry, STAGE2_EVENT_KEY_FIELDS);
      const existing = existingById.get(id);
      const description = Object.prototype.hasOwnProperty.call(entry, 'description')
        ? entry.description
        : (existing ? existing.description : '');
      if (!text(description)) {
        return stage2Failure(draft, [`world.events '${id}' 缺少 description。`]);
      }
    }

    // Stage 5 keeps local reference validation: an edit may move an event, but
    // it must not introduce a dangling session or quest link. Completeness is
    // scenario_finish's job, not this incremental write's.
    if (reviewMode) {
      const sessionIds = new Set(
        asList(outline && outline.sessions).map((s) => (isPlainObject(s) ? slugOr(s.id) : '')).filter(Boolean)
      );
      const questIds = new Set([
        ...asList(outline && outline.quests).map((q) => (isPlainObject(q) ? slugOr(q.id) : '')),
        ...asList(data.seed && data.seed.quests).map((q) => (isPlainObject(q) ? slugOr(q.id) : ''))
      ].filter(Boolean));
      for (const entry of [...outlineItems, ...worldItems]) {
        const id = stage2ItemKey(entry, STAGE2_EVENT_KEY_FIELDS);
        const existing = outlineById.get(id) || existingById.get(id) || {};
        const sessionId = Object.prototype.hasOwnProperty.call(entry, 'sessionId')
          ? slugOr(entry.sessionId)
          : slugOr(existing.sessionId);
        if (sessionId && !sessionIds.has(sessionId)) {
          return stage2Failure(draft, [`事件 '${id}' 的 sessionId 引用不存在的 session: '${sessionId}'。`]);
        }
        const questId = Object.prototype.hasOwnProperty.call(entry, 'questId')
          ? slugOr(entry.questId)
          : slugOr(existing.questId);
        if (questId && !questIds.has(questId)) {
          return stage2Failure(draft, [`事件 '${id}' 的 questId 引用不存在的 quest: '${questId}'。`]);
        }
      }
    }

    let outlineUpdated = 0;
    let outlineRemoved = 0;
    if (outlineItems.length || outlineRemoveIds.length) {
      let list = outlineEvents;
      if (outlineItems.length) {
        const mergedOutline = stage2Upsert(list, outlineItems, STAGE2_EVENT_KEY_FIELDS);
        if (mergedOutline.invalid.length) {
          return stage2Failure(draft, [
            stage2InvalidKeyMessage('outline.events', mergedOutline.invalid, STAGE2_EVENT_KEY_FIELDS)
          ]);
        }
        list = mergedOutline.list;
        outlineUpdated = mergedOutline.updated;
      }
      if (outlineRemoveIds.length) {
        const removedOutline = stage2Remove(list, outlineRemoveIds);
        if (removedOutline.missing.length) {
          return stage2Failure(draft, [`outline.events 中不存在 id: ${removedOutline.missing.join(', ')}。`]);
        }
        list = removedOutline.list;
        outlineRemoved = removedOutline.removed;
      }
      outline.events = list;
      next.stages.outline.data = normalizeOutline(outline);
    }

    const merged = stage2Upsert(data.events, worldItems, STAGE2_EVENT_KEY_FIELDS);
    if (merged.invalid.length) {
      return stage2Failure(draft, [
        stage2InvalidKeyMessage('world.events', merged.invalid, STAGE2_EVENT_KEY_FIELDS)
      ]);
    }
    const removed = stage2Remove(merged.list, worldRemoveIds);
    if (removed.missing.length) {
      return stage2Failure(draft, [`world.events 中不存在 id: ${removed.missing.join(', ')}。`]);
    }
    data.events = removed.list;
    next.stages.world.data = normalizeWorld(data);

    if (reviewMode) {
      // A merge across the two event stores must not leave one id in both.
      const seen = new Set();
      const duplicates = [];
      for (const entry of [...asList(outline.events), ...asList(next.stages.world.data.events)]) {
        if (!isPlainObject(entry) || !entry.id) continue;
        if (seen.has(entry.id)) duplicates.push(entry.id);
        else seen.add(entry.id);
      }
      if (duplicates.length) {
        return stage2Failure(draft, [
          `事件 id 在大纲与世界之间重复: ${[...new Set(duplicates)].join(', ')}。`
        ]);
      }
      const touched = [];
      if (outlineUpdated || outlineRemoved) touched.push('outline');
      if (worldItems.length || worldRemoveIds.length) touched.push('world');
      const result = commitTouched(
        next,
        touched,
        stage,
        'scenario_upsert_events',
        `outline.events ~${outlineUpdated} -${outlineRemoved}; world.events: +${merged.added} ~${merged.updated} -${removed.removed}`
      );
      return { ok: true, draft: next, result, problems: [], warnings: [] };
    }

    const validation = validateWorld(next);
    if (!validation.ok) {
      return stage2Failure(draft, validation.problems, {
        warnings: validation.warnings,
        coverage: validation.coverage
      });
    }
    const result = commitStage2World(
      next,
      stage,
      'scenario_upsert_events',
      `world.events: +${merged.added} ~${merged.updated} -${removed.removed}`,
      validation
    );
    return { ok: true, draft: next, result, problems: [], warnings: asList(validation.warnings) };
  }

  /* ------------------------------------------------------------------ */
  /* Stage 3 tools                                                      */
  /* ------------------------------------------------------------------ */

  function stage3Failure(draft, problems) {
    const list = asList(problems).filter(Boolean);
    const result = {
      ok: false,
      problems: list,
      warnings: [],
      error: list[0] || '阶段 3 写入失败。'
    };
    return { ok: false, draft, result, problems: list, warnings: [] };
  }

  // Stage-3 writes only normalize and check their own change. Full details
  // coverage (every event body, adventure length, ...) is the job of
  // scenario_finish so incremental authoring is not blocked by missing rows.
  function detailsDraft(draft) {
    const next = DnD.deepClone(draft);
    next.stages.details.data = normalizeDetails(next.stages.details.data || {});
    return next;
  }

  function commitDetails(next, stage, tool, summary) {
    const now = DnD.nowIso();
    next.stages.details.status = 'draft';
    next.stages.details.updatedAt = now;
    // `local` marks that only the incremental check ran; scenario_finish stores
    // the full validateDetails result later.
    next.stages.details.validation = DnD.deepClone({
      ok: true,
      problems: [],
      warnings: [],
      local: true
    });
    next.updatedAt = now;
    next.audit.push({
      at: now,
      stage: STAGES.includes(stage) ? stage : 'details',
      tool,
      summary,
      ok: true
    });
    while (next.audit.length > MAX_AUDIT) next.audit.shift();
    return { ok: true, problems: [], warnings: [], local: true };
  }

  function writeFileTool(draft, args, stage) {
    const rawPath = typeof args.path === 'string' ? args.path : '';
    const path = safeScenarioPath(rawPath);
    if (!path) {
      return stage3Failure(draft, [
        `非法文件路径: '${rawPath}'。只允许 dm/ 或 players/ 下的 .md/.txt。`
      ]);
    }
    const mode = args.mode == null ? 'replace' : oneLine(args.mode, 20);
    if (!FILE_WRITE_MODES.includes(mode)) {
      return stage3Failure(draft, [`mode 必须是 ${FILE_WRITE_MODES.join('/')}。`]);
    }

    const next = detailsDraft(draft);
    const data = next.stages.details.data;
    const files = isPlainObject(data.files) ? data.files : {};
    const exists = Object.prototype.hasOwnProperty.call(files, path);
    const existing = exists ? String(files[path] == null ? '' : files[path]) : '';

    if (mode === 'delete') {
      if (path === 'dm/adventure.md') {
        return stage3Failure(draft, ['dm/adventure.md 不允许删除。']);
      }
      if (!exists) return stage3Failure(draft, [`文件不存在: '${path}'。`]);
      delete files[path];
      data.files = files;
      next.stages.details.data = normalizeDetails(data);
      if (Object.prototype.hasOwnProperty.call(next.stages.details.data.files, path)) {
        return stage3Failure(draft, [`文件删除失败: '${path}'。`]);
      }
      const result = commitDetails(next, stage, 'scenario_write_file', `delete ${path}`);
      Object.assign(result, { path, mode, chars: 0 });
      return { ok: true, draft: next, result, problems: [], warnings: [] };
    }

    if (typeof args.content !== 'string') {
      return stage3Failure(draft, ['content 必须是字符串。']);
    }
    if (args.content.length > MAX_STAGE3_FILE_CHARS) {
      return stage3Failure(draft, [
        `单次 content 最多 ${MAX_STAGE3_FILE_CHARS} 字（当前 ${args.content.length}）。`
      ]);
    }
    if (!args.content.trim()) {
      return stage3Failure(draft, ['content 不能为空；删除文件请用 mode=delete。']);
    }

    const body = mode === 'append' && existing ? `${existing}\n${args.content}` : args.content;
    const paths = Object.keys(files);
    if (!exists && paths.length >= MAX_DETAIL_FILES) {
      return stage3Failure(draft, [`文件数量已到上限 ${MAX_DETAIL_FILES}。`]);
    }
    if (body.length > MAX_DETAIL_FILE_CHARS) {
      return stage3Failure(draft, [
        `文件 '${path}' 超过单文件上限 ${MAX_DETAIL_FILE_CHARS} 字（当前 ${body.length}）。`
      ]);
    }
    let total = body.length;
    for (const other of paths) {
      if (other === path) continue;
      total += String(files[other] == null ? '' : files[other]).length;
    }
    if (total > MAX_DETAIL_TOTAL_CHARS) {
      return stage3Failure(draft, [
        `文件总字数超过上限 ${MAX_DETAIL_TOTAL_CHARS}（当前 ${total}）。`
      ]);
    }

    files[path] = body;
    data.files = files;
    next.stages.details.data = normalizeDetails(data);
    const stored = next.stages.details.data.files[path];
    if (typeof stored !== 'string' || !stored) {
      return stage3Failure(draft, [`文件写入后为空或无法保存: '${path}'。`]);
    }
    const result = commitDetails(
      next,
      stage,
      'scenario_write_file',
      `${mode} ${path} (${body.length} chars)`
    );
    Object.assign(result, { path, mode, chars: body.length });
    return { ok: true, draft: next, result, problems: [], warnings: [] };
  }

  // References that a stage-3 detail record may point at: outline+world events
  // per session, stage-2 worldSeed entities per kind, and seed books.
  function detailRefs(draft) {
    const outline = stageData(draft, 'outline') || {};
    const world = stageData(draft, 'world') || {};
    const worldSeed = isPlainObject(world.worldSeed) ? world.worldSeed : {};
    const seed = isPlainObject(world.seed) ? world.seed : {};
    const eventsBySession = new Map();
    for (const entry of [...asList(outline.events), ...asList(world.events)]) {
      if (!isPlainObject(entry)) continue;
      const sessionId = slugOr(entry.sessionId);
      const eventId = slugOr(entry.id);
      if (!sessionId || !eventId) continue;
      if (!eventsBySession.has(sessionId)) eventsBySession.set(sessionId, new Set());
      eventsBySession.get(sessionId).add(eventId);
    }
    const worldIds = {};
    for (const [plural, kind] of WORLD_SEED_KINDS) {
      worldIds[kind] = new Set(
        asList(worldSeed[plural]).map((entry) => slugOr(entry && entry.id)).filter(Boolean)
      );
    }
    const bookIds = new Set(
      asList(seed.books).map((entry) => slugOr(entry && entry.id)).filter(Boolean)
    );
    return { eventsBySession, worldIds, bookIds };
  }

  function detailKey(target, item) {
    if (!isPlainObject(item)) return '';
    if (target === 'worldEntity') {
      const kind = oneLine(item.kind, 40);
      const id = slugOr(item.id);
      return kind && id ? `${kind}:${id}` : '';
    }
    if (target === 'event') {
      const sessionId = slugOr(item.sessionId);
      const eventId = slugOr(item.eventId);
      return sessionId && eventId ? `${sessionId}:${eventId}` : '';
    }
    if (target === 'check') {
      const sessionId = slugOr(item.sessionId);
      const checkId = slugOr(item.checkId);
      return sessionId && checkId ? `${sessionId}:${checkId}` : '';
    }
    if (target === 'enemy') {
      const sessionId = slugOr(item.sessionId);
      const enemyId = slugOr(item.enemyId);
      return sessionId && enemyId ? `${sessionId}:${enemyId}` : '';
    }
    if (target === 'book') return slugOr(item.id);
    return '';
  }

  function eventExistsInSession(refs, sessionId, eventId) {
    return (refs.eventsBySession.get(sessionId) || new Set()).has(eventId);
  }

  function updateDetailTool(draft, args, stage) {
    const target = oneLine(args.target, 40);
    if (!DETAIL_TARGETS.includes(target)) {
      return stage3Failure(draft, [`target 必须是 ${DETAIL_TARGETS.join('/')}。`]);
    }
    if (!Array.isArray(args.items)) return stage3Failure(draft, ['items 必须是数组。']);
    if (!args.items.length) return stage3Failure(draft, ['items 不能为空。']);
    if (args.items.length > MAX_STAGE3_ITEMS) {
      return stage3Failure(draft, [`items 每次最多 ${MAX_STAGE3_ITEMS} 条。`]);
    }
    if (args.items.some((entry) => !isPlainObject(entry))) {
      return stage3Failure(draft, ['items 的每一项必须是对象。']);
    }
    if ((target === 'dmNotes' || target === 'start') && args.items.length !== 1) {
      return stage3Failure(draft, [`${target} 每次只能写 1 条。`]);
    }

    const next = detailsDraft(draft);
    const data = next.stages.details.data;
    const refs = detailRefs(next);

    if (target === 'dmNotes') {
      const value = args.items[0].text;
      if (typeof value !== 'string' || !value.trim()) {
        return stage3Failure(draft, ['dmNotes 需要非空 text。']);
      }
      if (value.length > MAX_DETAIL_DM_NOTES) {
        return stage3Failure(draft, [`dmNotes 超过上限 ${MAX_DETAIL_DM_NOTES} 字。`]);
      }
      data.dmNotes = value;
      next.stages.details.data = normalizeDetails(data);
      const result = commitDetails(next, stage, 'scenario_update_detail', `dmNotes (${value.length} chars)`);
      Object.assign(result, { target, chars: value.length });
      return { ok: true, draft: next, result, problems: [], warnings: [] };
    }

    if (target === 'start') {
      const opening = args.items[0].opening;
      if (typeof opening !== 'string' || !opening.trim()) {
        return stage3Failure(draft, ['start 需要非空 opening。']);
      }
      if (opening.length > MAX_DETAIL_OPENING) {
        return stage3Failure(draft, [`start.opening 超过上限 ${MAX_DETAIL_OPENING} 字。`]);
      }
      data.start = { opening };
      next.stages.details.data = normalizeDetails(data);
      const result = commitDetails(next, stage, 'scenario_update_detail', `start.opening (${opening.length} chars)`);
      Object.assign(result, { target, chars: opening.length });
      return { ok: true, draft: next, result, problems: [], warnings: [] };
    }

    // Validate every item and its references before mutating the clone.
    for (const item of args.items) {
      if (target === 'worldEntity') {
        const kind = oneLine(item.kind, 40);
        if (!WORLD_DETAIL_KINDS.includes(kind)) {
          return stage3Failure(draft, [`worldEntity.kind 必须是 ${WORLD_DETAIL_KINDS.join('/')}。`]);
        }
        const id = slugOr(item.id);
        if (!id) return stage3Failure(draft, ['worldEntity.id 不能为空。']);
        const known = refs.worldIds[kind];
        if (!known || !known.has(id)) {
          const plural = WORLD_DETAIL_PLURALS[kind] || kind;
          return stage3Failure(draft, [
            `worldSeed.${plural} 中不存在 ${kind} '${id}'；阶段 3 只能细化已有实体。`
          ]);
        }
        if (typeof item.body !== 'string' || !item.body.trim()) {
          return stage3Failure(draft, [`worldEntity '${id}' 需要非空 body。`]);
        }
        continue;
      }

      if (target === 'event') {
        const sessionId = slugOr(item.sessionId);
        const eventId = slugOr(item.eventId);
        if (!sessionId || !eventId) {
          return stage3Failure(draft, ['event 需要 sessionId 与 eventId。']);
        }
        if (!eventExistsInSession(refs, sessionId, eventId)) {
          return stage3Failure(draft, [
            `session '${sessionId}' 中不存在事件 '${eventId}'；阶段 3 不能新建事件。`
          ]);
        }
        for (const field of ['description', 'alternatives', 'failureForward']) {
          if (item[field] != null && typeof item[field] !== 'string') {
            return stage3Failure(draft, [`event.${field} 必须是字符串。`]);
          }
        }
        if (item.clues != null && !Array.isArray(item.clues)) {
          return stage3Failure(draft, ['event.clues 必须是数组。']);
        }
        continue;
      }

      if (target === 'check' || target === 'enemy') {
        const idField = target === 'check' ? 'checkId' : 'enemyId';
        const sessionId = slugOr(item.sessionId);
        const eventId = slugOr(item.eventId);
        const detailId = slugOr(item[idField]);
        if (!sessionId || !eventId || !detailId) {
          return stage3Failure(draft, [`${target} 需要 sessionId、eventId 与 ${idField}。`]);
        }
        if (!eventExistsInSession(refs, sessionId, eventId)) {
          return stage3Failure(draft, [
            `session '${sessionId}' 中不存在事件 '${eventId}'；${target} 必须挂到本 session 的事件。`
          ]);
        }
        const fields = target === 'check'
          ? ['label', 'success', 'failure', 'note']
          : ['label', 'trigger', 'notes'];
        for (const field of fields) {
          if (item[field] != null && typeof item[field] !== 'string') {
            return stage3Failure(draft, [`${target}.${field} 必须是字符串。`]);
          }
        }
        continue;
      }

      if (target === 'book') {
        const id = slugOr(item.id);
        if (!id) return stage3Failure(draft, ['book.id 不能为空。']);
        if (!refs.bookIds.has(id)) {
          return stage3Failure(draft, [`seed.books 中不存在书籍 '${id}'；阶段 3 不能新建书籍。`]);
        }
        for (const field of ['description', 'possible_effects', 'possibleEffects']) {
          if (item[field] != null && typeof item[field] !== 'string') {
            return stage3Failure(draft, [`book.${field} 必须是字符串。`]);
          }
        }
        if (item.discoveries != null && !Array.isArray(item.discoveries)) {
          return stage3Failure(draft, ['book.discoveries 必须是数组。']);
        }
        if (item.onComplete != null && !isPlainObject(item.onComplete)) {
          return stage3Failure(draft, ['book.onComplete 必须是对象。']);
        }
      }
    }

    const arrayKey = DETAIL_ARRAYS[target];
    const list = asList(data[arrayKey]).map((entry) => DnD.deepClone(entry));
    let added = 0;
    let updated = 0;
    for (const item of args.items) {
      const key = detailKey(target, item);
      if (!key) return stage3Failure(draft, [`无法推导 ${target} 的记录 id。`]);
      let found = -1;
      for (let i = 0; i < list.length; i++) {
        if (detailKey(target, list[i]) === key) {
          found = i;
          break;
        }
      }
      if (found < 0) {
        list.push(DnD.deepClone(item));
        added++;
      } else {
        list[found] = Object.assign({}, list[found], item);
        updated++;
      }
    }
    data[arrayKey] = list;
    next.stages.details.data = normalizeDetails(data);

    const normalizedList = asList(next.stages.details.data[arrayKey]);
    for (const item of args.items) {
      const key = detailKey(target, item);
      if (!normalizedList.some((entry) => detailKey(target, entry) === key)) {
        return stage3Failure(draft, [`${target} 写入后不存在或 id 非法: ${key}。`]);
      }
    }

    // check/enemy ids are unique inside one session; event details are unique
    // per session+event. Duplicates can only come from pre-existing bad data.
    if (target === 'event' || target === 'check' || target === 'enemy') {
      const seen = new Set();
      const duplicates = [];
      for (const entry of normalizedList) {
        const key = detailKey(target, entry);
        if (!key) continue;
        if (seen.has(key)) duplicates.push(key);
        else seen.add(key);
      }
      if (duplicates.length) {
        return stage3Failure(draft, [
          `${target} id 重复: ${[...new Set(duplicates)].join(', ')}。`
        ]);
      }
    }

    const result = commitDetails(
      next,
      stage,
      'scenario_update_detail',
      `${target}: +${added} ~${updated}`
    );
    Object.assign(result, { target, added, updated });
    return { ok: true, draft: next, result, problems: [], warnings: [] };
  }

  /* ------------------------------------------------------------------ */
  /* Stage 4 tools                                                      */
  /* ------------------------------------------------------------------ */

  function stage4Failure(draft, problems) {
    const list = asList(problems).filter(Boolean);
    const result = {
      ok: false,
      problems: list,
      warnings: [],
      error: list[0] || '阶段 4 写入失败。'
    };
    return { ok: false, draft, result, problems: list, warnings: [] };
  }

  // Strict numeric readers for the write tool: normalization clamps silently,
  // so a bad value must be rejected before it can be stored as a clamped one.
  function statsInteger(value) {
    return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) ? value : null;
  }

  function statsNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  function statsNonNegativeIntProblem(label, value) {
    const int = statsInteger(value);
    if (int == null) return `${label} 必须是整数。`;
    if (int < 0) return `${label} 不能为负（当前 ${int}）。`;
    return '';
  }

  function statsIntRangeProblem(label, value, min, max) {
    const int = statsInteger(value);
    if (int == null) return `${label} 必须是整数。`;
    if (int < min || int > max) return `${label} 必须在 ${min}–${max} 之间（当前 ${int}）。`;
    return '';
  }

  // Local references for stage 4: every id must already exist in outline,
  // world or details. Stage 4 never creates narrative entities.
  function statsRefs(draft) {
    const outline = stageData(draft, 'outline') || {};
    const world = stageData(draft, 'world') || {};
    const details = stageData(draft, 'details') || {};
    const worldSeed = isPlainObject(world.worldSeed) ? world.worldSeed : {};
    const seed = isPlainObject(world.seed) ? world.seed : {};
    const idsBySession = (list, idField) => {
      const out = new Map();
      for (const entry of asList(list)) {
        if (!isPlainObject(entry)) continue;
        const sessionId = slugOr(entry.sessionId);
        const entryId = slugOr(entry[idField]);
        if (!sessionId || !entryId) continue;
        if (!out.has(sessionId)) out.set(sessionId, new Set());
        out.get(sessionId).add(entryId);
      }
      return out;
    };
    const eventsBySession = new Map();
    for (const event of [...asList(outline.events), ...asList(world.events)]) {
      if (!isPlainObject(event)) continue;
      const sessionId = slugOr(event.sessionId);
      const eventId = slugOr(event.id);
      if (!sessionId || !eventId) continue;
      if (!eventsBySession.has(sessionId)) eventsBySession.set(sessionId, new Set());
      eventsBySession.get(sessionId).add(eventId);
    }
    return {
      sessionIds: idSet(outline.sessions),
      eventsBySession,
      checksBySession: idsBySession(details.checkDetails, 'checkId'),
      enemiesBySession: idsBySession(details.enemyDetails, 'enemyId'),
      questIds: new Set([
        ...idSet(outline.quests),
        ...idSet(seed.quests)
      ]),
      bookIds: idSet(seed.books),
      routeIds: idSet(worldSeed.routes),
      locationIds: idSet(worldSeed.locations),
      itemIds: idSet(worldSeed.items)
    };
  }

  // Stage 4 owns the whole fallback block: a partial payload would be silently
  // completed by normalizeStatsFallback, so every key, role and range edge must
  // be present in the write itself.
  function statsFallbackProblem(item, sessionId) {
    const prefix = `fallback '${sessionId}'`;
    if (!isPlainObject(item.xp)) return `${prefix}.xp 必须是包含全部 XP 档位的对象。`;
    for (const [key, value] of Object.entries(item.xp)) {
      if (!FALLBACK_XP_KEYS.includes(key)) return `${prefix}.xp 含未知键 '${key}'。`;
      const problem = statsNonNegativeIntProblem(`${prefix}.xp.${key}`, value);
      if (problem) return problem;
    }
    for (const key of FALLBACK_XP_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(item.xp, key)) {
        return `${prefix}.xp 缺少键 '${key}'；fallback 必须一次写完整。`;
      }
    }

    if (!isPlainObject(item.dc)) return `${prefix}.dc 必须是包含全部 DC 档位的对象。`;
    for (const [key, value] of Object.entries(item.dc)) {
      if (!FALLBACK_DC_KEYS.includes(key)) return `${prefix}.dc 含未知键 '${key}'。`;
      const problem = statsIntRangeProblem(`${prefix}.dc.${key}`, value, 1, 40);
      if (problem) return problem;
    }
    for (const key of FALLBACK_DC_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(item.dc, key)) {
        return `${prefix}.dc 缺少键 '${key}'；fallback 必须一次写完整。`;
      }
    }

    if (!isPlainObject(item.enemy)) return `${prefix}.enemy 必须是包含全部敌人角色的对象。`;
    for (const role of Object.keys(item.enemy)) {
      if (!ENEMY_ROLES.includes(role)) return `${prefix}.enemy 含未知角色 '${role}'。`;
    }
    for (const role of ENEMY_ROLES) {
      const template = item.enemy[role];
      if (!isPlainObject(template)) {
        return `${prefix}.enemy.${role} 缺失；fallback 必须一次写完整。`;
      }
      for (const field of ['cr', 'xp', 'hp', 'ac']) {
        const range = template[field];
        if (!isPlainObject(range)) {
          return `${prefix}.enemy.${role}.${field} 必须是 { min, max }。`;
        }
        const numeric = field === 'cr' ? statsNumber : statsInteger;
        for (const edge of ['min', 'max']) {
          if (range[edge] == null) {
            return `${prefix}.enemy.${role}.${field}.${edge} 不能为空；fallback 必须一次写完整。`;
          }
          const value = numeric(range[edge]);
          if (value == null || value < 0) {
            return `${prefix}.enemy.${role}.${field}.${edge} 必须是非负${field === 'cr' ? '数字' : '整数'}。`;
          }
        }
      }
      if (template.attacks != null) {
        if (!Array.isArray(template.attacks)) return `${prefix}.enemy.${role}.attacks 必须是数组。`;
        if (template.attacks.length > MAX_KEY_ENEMY_ATTACKS) {
          return `${prefix}.enemy.${role}.attacks 最多 ${MAX_KEY_ENEMY_ATTACKS} 条。`;
        }
        if (template.attacks.some((attack) => !isPlainObject(attack))) {
          return `${prefix}.enemy.${role}.attacks 的每一项必须是对象。`;
        }
      }
    }
    return '';
  }

  function statsBookRollProblem(label, roll) {
    if (roll == null) return '';
    if (!isPlainObject(roll)) return `${label} 必须是对象或 null。`;
    if (roll.ability != null && !DnD.ABILITY_KEYS.includes(oneLine(roll.ability, 20))) {
      return `${label}.ability 必须是六项属性之一。`;
    }
    if (roll.dc != null) {
      const problem = statsIntRangeProblem(`${label}.dc`, roll.dc, 1, 40);
      if (problem) return problem;
    }
    return '';
  }

  // Returns '' when the item is valid. Validation happens against local refs
  // only; the full stage gate stays in scenario_finish.
  function statsItemProblem(target, item, refs) {
    if (!isPlainObject(item)) return 'items 的每一项必须是对象。';
    if (target === 'session') {
      const id = slugOr(item.id);
      if (!id) return 'session.id 不能为空。';
      if (!refs.sessionIds.has(id)) return `session '${id}' 不存在于大纲；阶段 4 不能新建 session。`;
      if (item.xpBudget != null) return statsNonNegativeIntProblem(`session '${id}'.xpBudget`, item.xpBudget);
      return '';
    }
    if (target === 'event') {
      const sessionId = slugOr(item.sessionId);
      const eventId = slugOr(item.eventId);
      if (!sessionId || !eventId) return 'event 需要 sessionId 与 eventId。';
      if (!refs.sessionIds.has(sessionId)) return `session '${sessionId}' 不存在于大纲。`;
      if (!(refs.eventsBySession.get(sessionId) || new Set()).has(eventId)) {
        return `session '${sessionId}' 中不存在事件 '${eventId}'；阶段 4 不能新建事件。`;
      }
      if (item.xp != null) return statsNonNegativeIntProblem(`event '${eventId}'.xp`, item.xp);
      return '';
    }
    if (target === 'check') {
      const sessionId = slugOr(item.sessionId);
      const checkId = slugOr(item.checkId);
      if (!sessionId || !checkId) return 'check 需要 sessionId 与 checkId。';
      if (!refs.sessionIds.has(sessionId)) return `session '${sessionId}' 不存在于大纲。`;
      if (!(refs.checksBySession.get(sessionId) || new Set()).has(checkId)) {
        return `session '${sessionId}' 中不存在检定 '${checkId}'；阶段 4 不能新建检定。`;
      }
      const type = item.type == null ? 'check' : oneLine(item.type, 20);
      if (!CHECK_TYPES.includes(type)) return `check '${checkId}'.type 必须是 check 或 save。`;
      if (!DnD.ABILITY_KEYS.includes(item.ability)) {
        return `check '${checkId}'.ability 必须是六项属性之一。`;
      }
      if (type === 'check' && !DnD.SKILLS.includes(item.skill)) {
        return `check '${checkId}'.skill 不是已知技能。`;
      }
      if (type === 'save' && item.skill != null && oneLine(item.skill, 60)) {
        return `check '${checkId}' 是 save，不使用 skill。`;
      }
      if (item.dc == null) return `check '${checkId}'.dc 不能为空。`;
      return statsIntRangeProblem(`check '${checkId}'.dc`, item.dc, 1, 40);
    }
    if (target === 'enemy') {
      const sessionId = slugOr(item.sessionId);
      const enemyId = slugOr(item.enemyId);
      if (!sessionId || !enemyId) return 'enemy 需要 sessionId 与 enemyId。';
      if (!refs.sessionIds.has(sessionId)) return `session '${sessionId}' 不存在于大纲。`;
      if (!(refs.enemiesBySession.get(sessionId) || new Set()).has(enemyId)) {
        return `session '${sessionId}' 中不存在敌人 '${enemyId}'；阶段 4 不能新建敌人。`;
      }
      if (item.role != null && !ENEMY_ROLES.includes(item.role)) {
        return `enemy '${enemyId}'.role 必须是 ${ENEMY_ROLES.join('/')}。`;
      }
      if (item.count != null) {
        const problem = statsIntRangeProblem(`enemy '${enemyId}'.count`, item.count, 1, MAX_KEY_ENEMY_COUNT);
        if (problem) return problem;
      }
      if (item.cr != null) {
        const cr = statsNumber(item.cr);
        if (cr == null || cr < 0) return `enemy '${enemyId}'.cr 必须是非负数字。`;
      }
      for (const field of ['xp', 'hp', 'ac']) {
        if (item[field] == null) continue;
        const problem = statsNonNegativeIntProblem(`enemy '${enemyId}'.${field}`, item[field]);
        if (problem) return problem;
      }
      if (item.attacks != null) {
        if (!Array.isArray(item.attacks)) return `enemy '${enemyId}'.attacks 必须是数组。`;
        if (item.attacks.length > MAX_KEY_ENEMY_ATTACKS) {
          return `enemy '${enemyId}'.attacks 最多 ${MAX_KEY_ENEMY_ATTACKS} 条。`;
        }
        for (const attack of item.attacks) {
          if (!isPlainObject(attack)) return `enemy '${enemyId}'.attacks 的每一项必须是对象。`;
          if (attack.name != null && typeof attack.name !== 'string') return `enemy '${enemyId}'.attacks.name 必须是字符串。`;
          if (attack.bonus != null && statsInteger(attack.bonus) == null) {
            return `enemy '${enemyId}'.attacks.bonus 必须是整数。`;
          }
          if (attack.damage != null && typeof attack.damage !== 'string') {
            return `enemy '${enemyId}'.attacks.damage 必须是字符串。`;
          }
        }
      }
      return '';
    }
    if (target === 'fallback') {
      const sessionId = slugOr(item.sessionId);
      if (!sessionId) return 'fallback 需要 sessionId。';
      if (!refs.sessionIds.has(sessionId)) return `session '${sessionId}' 不存在于大纲。`;
      return statsFallbackProblem(item, sessionId);
    }
    if (target === 'item') {
      const id = slugOr(item.id);
      if (!id) return 'item.id 不能为空。';
      if (!refs.itemIds.has(id)) return `预设物品 '${id}' 不存在于阶段 2；阶段 4 不能新建物品。`;
      if (item.tier != null) {
        const problem = statsIntRangeProblem(`item '${id}'.tier`, item.tier, 0, 5);
        if (problem) return problem;
      }
      if (item.damage != null) {
        const normalized = DnD.normalizeInventoryItem({ name: 'preset', damage: item.damage }).damage;
        if (!normalized) return `item '${id}'.damage 必须是合法骰式，例如 1d8 / 2d6 / 1d8+1。`;
      }
      if (item.damageType != null && typeof item.damageType !== 'string') {
        return `item '${id}'.damageType 必须是字符串。`;
      }
      if (item.weaponProperties != null) {
        if (!Array.isArray(item.weaponProperties)) return `item '${id}'.weaponProperties 必须是数组。`;
        if (item.weaponProperties.some((value) => typeof value !== 'string')) {
          return `item '${id}'.weaponProperties 的每一项必须是字符串。`;
        }
      }
      if (item.requirements != null) {
        const problem = DnD.validateEquipmentRequirementsInput(item.requirements, null);
        if (problem) return `item '${id}'.requirements：${problem}`;
      }
      if (item.effects != null) {
        const problem = DnD.validateEquipmentEffectsInput(item.effects);
        if (problem) return `item '${id}'.effects：${problem}`;
      }
      if (item.price != null) {
        const problem = statsNonNegativeIntProblem(`item '${id}'.price`, item.price);
        if (problem) return problem;
      }
      return '';
    }
    if (target === 'quest') {
      const id = slugOr(item.id);
      if (!id) return 'quest.id 不能为空。';
      if (!refs.questIds.has(id)) return `任务 '${id}' 不存在于大纲或 seed.quests；阶段 4 不能新建任务。`;
      if (item.xp != null) {
        const problem = statsNonNegativeIntProblem(`quest '${id}'.xp`, item.xp);
        if (problem) return problem;
      }
      if (item.xpScope != null && !DnD.XP_SCOPES.includes(item.xpScope)) {
        return `quest '${id}'.xpScope 必须是 ${DnD.XP_SCOPES.join('/')}。`;
      }
      return '';
    }
    if (target === 'route') {
      const id = slugOr(item.id);
      if (!id) return 'route.id 不能为空。';
      if (!refs.routeIds.has(id)) return `路线 '${id}' 不存在于 worldSeed.routes；阶段 4 不能新建路线。`;
      if (item.minutes != null) {
        const problem = statsIntRangeProblem(`route '${id}'.minutes`, item.minutes, 0, MAX_STATS_ROUTE_MINUTES);
        if (problem) return problem;
      }
      if (item.danger != null && !ROUTE_DANGERS.includes(item.danger)) {
        return `route '${id}'.danger 必须是 ${ROUTE_DANGERS.join('/')}。`;
      }
      if (item.encounterChance != null) {
        const problem = statsIntRangeProblem(`route '${id}'.encounterChance`, item.encounterChance, 0, 100);
        if (problem) return problem;
      }
      if (item.waypoints != null) {
        if (!Array.isArray(item.waypoints)) return `route '${id}'.waypoints 必须是数组。`;
        for (const waypoint of item.waypoints) {
          if (!isPlainObject(waypoint)) return `route '${id}'.waypoints 的每一项必须是对象。`;
          if (waypoint.atTravelMinute != null) {
            const problem = statsNonNegativeIntProblem(`route '${id}'.waypoints.atTravelMinute`, waypoint.atTravelMinute);
            if (problem) return problem;
          }
          if (waypoint.name != null && typeof waypoint.name !== 'string') {
            return `route '${id}'.waypoints.name 必须是字符串。`;
          }
          if (waypoint.stop != null && typeof waypoint.stop !== 'boolean') {
            return `route '${id}'.waypoints.stop 必须是布尔值。`;
          }
        }
      }
      return '';
    }
    if (target === 'location') {
      const id = slugOr(item.id);
      if (!id) return 'location.id 不能为空。';
      if (!refs.locationIds.has(id)) return `地点 '${id}' 不存在于 worldSeed.locations；阶段 4 不能新建地点。`;
      if (item.threat != null && !LOCATION_THREATS.includes(item.threat)) {
        return `location '${id}'.threat 必须是 ${LOCATION_THREATS.join('/')}。`;
      }
      if (item.level != null) {
        const problem = statsIntRangeProblem(`location '${id}'.level`, item.level, 0, 20);
        if (problem) return problem;
      }
      return '';
    }
    if (target === 'book') {
      const id = slugOr(item.id);
      if (!id) return 'book.id 不能为空。';
      if (!refs.bookIds.has(id)) return `书籍 '${id}' 不存在于 seed.books；阶段 4 不能新建书籍。`;
      if (item.minutes != null) {
        const problem = statsNonNegativeIntProblem(`book '${id}'.minutes`, item.minutes);
        if (problem) return problem;
      }
      for (const field of ['check', 'save']) {
        const problem = statsBookRollProblem(`book '${id}'.${field}`, item[field]);
        if (problem) return problem;
      }
      if (item.onComplete != null) {
        if (!isPlainObject(item.onComplete)) return `book '${id}'.onComplete 必须是对象或 null。`;
        if (item.onComplete.xp != null) {
          const problem = statsNonNegativeIntProblem(`book '${id}'.onComplete.xp`, item.onComplete.xp);
          if (problem) return problem;
        }
        if (item.onComplete.abilities != null) {
          if (!isPlainObject(item.onComplete.abilities)) {
            return `book '${id}'.onComplete.abilities 必须是对象。`;
          }
          for (const [key, amount] of Object.entries(item.onComplete.abilities)) {
            if (!DnD.ABILITY_KEYS.includes(key)) {
              return `book '${id}'.onComplete.abilities 含未知属性 '${key}'。`;
            }
            const problem = statsIntRangeProblem(`book '${id}'.onComplete.abilities.${key}`, amount, -20, 20);
            if (problem) return problem;
          }
        }
      }
      return '';
    }
    return `未知 target: ${target}。`;
  }

  function statsPick(item, fields) {
    const out = {};
    for (const field of fields) {
      if (item[field] !== undefined) out[field] = DnD.deepClone(item[field]);
    }
    return out;
  }

  // Merge a stats row by `id`, preserving fields the caller did not send.
  function statsCollectionUpsert(list, id, patch) {
    const out = asList(list).map((entry) => DnD.deepClone(entry));
    for (let i = 0; i < out.length; i++) {
      if (!isPlainObject(out[i]) || slugOr(out[i].id) !== id) continue;
      out[i] = Object.assign({}, out[i], patch, { id: out[i].id || id });
      return { list: out, added: 0, updated: 1 };
    }
    out.push(Object.assign({ id }, patch));
    return { list: out, added: 1, updated: 0 };
  }

  function statsPlanRow(plan, sessionId) {
    for (const row of plan) {
      if (isPlainObject(row) && slugOr(row.id) === sessionId) return row;
    }
    const row = { id: sessionId };
    plan.push(row);
    return row;
  }

  function statsNestedUpsert(row, key, id, patch) {
    const merged = statsCollectionUpsert(row[key], id, patch);
    row[key] = merged.list;
    return merged;
  }

  function setStatsTool(draft, args, stage) {
    const target = oneLine(args.target, 40);
    if (!STATS_TARGETS.includes(target)) {
      return stage4Failure(draft, [`target 必须是 ${STATS_TARGETS.join('/')}。`]);
    }
    if (!Array.isArray(args.items)) return stage4Failure(draft, ['items 必须是数组。']);
    if (!args.items.length) return stage4Failure(draft, ['items 不能为空。']);
    if (args.items.length > MAX_STAGE4_ITEMS) {
      return stage4Failure(draft, [`items 每次最多 ${MAX_STAGE4_ITEMS} 条。`]);
    }

    // Validate every item against local refs and ranges before touching the clone.
    const refs = statsRefs(draft);
    for (const item of args.items) {
      const problem = statsItemProblem(target, item, refs);
      if (problem) return stage4Failure(draft, [problem]);
    }

    const next = DnD.deepClone(draft);
    const data = isPlainObject(next.stages.stats.data) ? next.stages.stats.data : {};
    let added = 0;
    let updated = 0;

    if (target === 'session' || target === 'event' || target === 'check' ||
        target === 'enemy' || target === 'fallback') {
      const plan = asList(data.sessionPlan).map((row) => DnD.deepClone(row));
      for (const item of args.items) {
        const sessionId = slugOr(item.sessionId || item.id);
        const row = statsPlanRow(plan, sessionId);
        if (target === 'session') {
          const patch = statsPick(item, ['xpBudget']);
          const had = Object.keys(row).length > 1 || Object.prototype.hasOwnProperty.call(row, 'xpBudget');
          Object.assign(row, patch);
          if (had) updated++;
          else added++;
        } else if (target === 'event') {
          const merged = statsNestedUpsert(row, 'keyEvents', slugOr(item.eventId), statsPick(item, ['xp']));
          added += merged.added;
          updated += merged.updated;
        } else if (target === 'check') {
          const type = item.type == null ? 'check' : oneLine(item.type, 20);
          const patch = statsPick(item, ['type', 'ability', 'dc']);
          patch.type = type;
          if (type === 'check') patch.skill = oneLine(item.skill, 60);
          else patch.skill = '';
          const merged = statsNestedUpsert(row, 'keyChecks', slugOr(item.checkId), patch);
          added += merged.added;
          updated += merged.updated;
        } else if (target === 'enemy') {
          const merged = statsNestedUpsert(
            row,
            'keyEnemies',
            slugOr(item.enemyId),
            statsPick(item, ['count', 'role', 'cr', 'xp', 'hp', 'ac', 'attacks'])
          );
          added += merged.added;
          updated += merged.updated;
        } else {
          const fallback = isPlainObject(row.fallback) ? DnD.deepClone(row.fallback) : {};
          if (isPlainObject(item.xp)) {
            fallback.xp = Object.assign({}, isPlainObject(fallback.xp) ? fallback.xp : {}, DnD.deepClone(item.xp));
          }
          if (isPlainObject(item.dc)) {
            fallback.dc = Object.assign({}, isPlainObject(fallback.dc) ? fallback.dc : {}, DnD.deepClone(item.dc));
          }
          if (isPlainObject(item.enemy)) {
            const enemy = isPlainObject(fallback.enemy) ? fallback.enemy : {};
            for (const [role, template] of Object.entries(item.enemy)) {
              enemy[role] = Object.assign(
                {},
                isPlainObject(enemy[role]) ? enemy[role] : {},
                DnD.deepClone(template)
              );
            }
            fallback.enemy = enemy;
          }
          row.fallback = fallback;
          added++;
        }
      }
      data.sessionPlan = plan;
    } else {
      const collection = target === 'quest' ? 'quests'
        : target === 'route' ? 'routes'
          : target === 'location' ? 'locations'
            : target === 'item' ? 'items' : 'books';
      let list = asList(data[collection]).map((entry) => DnD.deepClone(entry));
      for (const item of args.items) {
        const id = slugOr(item.id);
        const fields = target === 'quest' ? ['xp', 'xpScope']
          : target === 'route' ? ['minutes', 'danger', 'encounterChance', 'waypoints']
            : target === 'location' ? ['threat', 'level']
              : target === 'item' ? ['tier', 'damage', 'damageType', 'weaponProperties', 'requirements', 'effects', 'price']
                : ['minutes', 'check', 'save', 'onComplete'];
        const merged = statsCollectionUpsert(list, id, statsPick(item, fields));
        list = merged.list;
        added += merged.added;
        updated += merged.updated;
      }
      data[collection] = list;
    }

    next.stages.stats.data = normalizeStats(data);

    // Guard normalization: it must not silently drop a record the tool accepted.
    const stored = next.stages.stats.data;
    const missing = [];
    const planHas = (sessionId, key, id) => {
      const row = asList(stored.sessionPlan).find((entry) => isPlainObject(entry) && slugOr(entry.id) === sessionId);
      return !!row && asList(row[key]).some((entry) => isPlainObject(entry) && slugOr(entry.id) === id);
    };
    for (const item of args.items) {
      if (target === 'session') {
        if (!asList(stored.sessionPlan).some((row) => isPlainObject(row) && slugOr(row.id) === slugOr(item.id))) {
          missing.push(`session '${slugOr(item.id)}'`);
        }
      } else if (target === 'event') {
        if (!planHas(slugOr(item.sessionId), 'keyEvents', slugOr(item.eventId))) {
          missing.push(`event '${slugOr(item.eventId)}'`);
        }
      } else if (target === 'check') {
        if (!planHas(slugOr(item.sessionId), 'keyChecks', slugOr(item.checkId))) {
          missing.push(`check '${slugOr(item.checkId)}'`);
        }
      } else if (target === 'enemy') {
        if (!planHas(slugOr(item.sessionId), 'keyEnemies', slugOr(item.enemyId))) {
          missing.push(`enemy '${slugOr(item.enemyId)}'`);
        }
      } else if (target === 'fallback') {
        if (!asList(stored.sessionPlan).some((row) => isPlainObject(row) && slugOr(row.id) === slugOr(item.sessionId))) {
          missing.push(`fallback '${slugOr(item.sessionId)}'`);
        }
      } else {
        const collection = target === 'quest' ? 'quests'
          : target === 'route' ? 'routes'
            : target === 'location' ? 'locations'
              : target === 'item' ? 'items' : 'books';
        if (!asList(stored[collection]).some((entry) => isPlainObject(entry) && slugOr(entry.id) === slugOr(item.id))) {
          missing.push(`${target} '${slugOr(item.id)}'`);
        }
      }
    }
    if (missing.length) {
      return stage4Failure(draft, [`阶段 4 写入后不存在或 id 非法: ${[...new Set(missing)].join(', ')}。`]);
    }

    const now = DnD.nowIso();
    next.stages.stats.status = 'draft';
    next.stages.stats.updatedAt = now;
    // `local` marks that only the incremental checks ran; scenario_finish stores
    // the full validateStats result later.
    next.stages.stats.validation = DnD.deepClone({
      ok: true,
      problems: [],
      warnings: [],
      local: true
    });
    next.updatedAt = now;
    next.audit.push({
      at: now,
      stage: STAGES.includes(stage) ? stage : 'stats',
      tool: 'scenario_set_stats',
      summary: `${target}: +${added} ~${updated}`,
      ok: true
    });
    while (next.audit.length > MAX_AUDIT) next.audit.shift();
    const result = { ok: true, target, added, updated, problems: [], warnings: [], local: true };
    return { ok: true, draft: next, result, problems: [], warnings: [] };
  }

  /* ------------------------------------------------------------------ */
  /* Stage 5 delete and review finish                                   */
  /* ------------------------------------------------------------------ */

  function deleteFailure(draft, problems) {
    const list = asList(problems).filter(Boolean);
    const result = {
      ok: false,
      problems: list,
      warnings: [],
      error: list[0] || '删除失败。'
    };
    return { ok: false, draft, result, problems: list, warnings: [] };
  }

  function deleteCommit(next, touchedStage, stage, label) {
    const result = commitTouched(next, [touchedStage], stage, 'scenario_delete', `delete ${label}`);
    Object.assign(result, { target: label });
    return { ok: true, draft: next, result, problems: [], warnings: [] };
  }

  // A loose identity match for free-text references (location names in route
  // endpoints, start.currentLocation, NPC meta.location) that may hold either
  // an id or the entity title.
  function sameEntityRef(value, id, title) {
    const raw = oneLine(value, 160);
    if (!raw) return false;
    if (slugOr(raw) === id) return true;
    return !!title && raw.toLowerCase() === oneLine(title, 160).toLowerCase();
  }

  // Keep the outline linear after a session is removed: numbers restart at 1
  // and every nextId points at the following session (last stays '').
  function relinkSessions(rawSessions) {
    const list = asList(rawSessions).filter(isPlainObject);
    return list.map((session, index) => Object.assign({}, session, {
      number: index + 1,
      nextId: index + 1 < list.length ? (list[index + 1].id || '') : ''
    }));
  }

  function deleteSessionTool(draft, args, stage, outline, world, details, stats) {
    const id = slugOr(args.id);
    if (!id) return deleteFailure(draft, ['session 需要 id。']);
    const sessions = asList(outline.sessions);
    const session = sessions.find((entry) => isPlainObject(entry) && slugOr(entry.id) === id);
    if (!session) return deleteFailure(draft, [`大纲中不存在 session '${id}'。`]);
    const problems = [];
    const blocked = (what) => problems.push(`${what} 仍引用 session '${id}'，不能删除；请先清理引用。`);
    for (const event of [...asList(outline.events), ...asList(world.events)]) {
      if (isPlainObject(event) && slugOr(event.sessionId) === id) blocked(`事件 '${event.id || '?'}'`);
    }
    for (const detail of asList(details.eventDetails)) {
      if (isPlainObject(detail) && slugOr(detail.sessionId) === id) blocked(`事件细节 '${detail.eventId || '?'}'`);
    }
    for (const detail of asList(details.checkDetails)) {
      if (isPlainObject(detail) && slugOr(detail.sessionId) === id) blocked(`检定 '${detail.checkId || '?'}'`);
    }
    for (const detail of asList(details.enemyDetails)) {
      if (isPlainObject(detail) && slugOr(detail.sessionId) === id) blocked(`敌人 '${detail.enemyId || '?'}'`);
    }
    for (const quest of asList(world.seed && world.seed.quests)) {
      if (isPlainObject(quest) && asList(quest.sessions).map(slugOr).includes(id)) {
        blocked(`任务 '${quest.id || '?'}' 的 sessions`);
      }
    }
    if (asList(session.questIds).length) blocked(`session.questIds [${asList(session.questIds).join(', ')}]`);
    for (const row of asList(stats.sessionPlan)) {
      if (isPlainObject(row) && slugOr(row.id) === id) blocked(`数值 sessionPlan '${id}'`);
    }
    for (const arc of asList(outline.arcs)) {
      if (isPlainObject(arc) && asList(arc.sessionIds).map(slugOr).includes(id)) {
        blocked(`故事弧 '${arc.id || '?'}' 的 sessionIds`);
      }
    }
    if (problems.length) return deleteFailure(draft, problems);
    const next = DnD.deepClone(draft);
    next.stages.outline.data = normalizeOutline(Object.assign({}, DnD.deepClone(outline), {
      sessions: relinkSessions(sessions.filter((entry) => !(isPlainObject(entry) && slugOr(entry.id) === id)))
    }));
    return deleteCommit(next, 'outline', stage, `session '${id}'`);
  }

  function deleteEventTool(draft, args, stage, outline, world) {
    const id = slugOr(args.id);
    if (!id) return deleteFailure(draft, ['event 需要 id。']);
    const outlineEvent = asList(outline.events)
      .find((entry) => isPlainObject(entry) && slugOr(entry.id) === id);
    const worldEvent = asList(world.events)
      .find((entry) => isPlainObject(entry) && slugOr(entry.id) === id);
    if (!outlineEvent && !worldEvent) return deleteFailure(draft, [`事件 '${id}' 不存在。`]);
    if (outlineEvent && worldEvent) {
      return deleteFailure(draft, [`事件 '${id}' 在大纲与世界之间重复，无法确定删除目标。`]);
    }
    const problems = eventReferenceProblems(draft, id, '事件');
    if (problems.length) return deleteFailure(draft, problems);

    const next = DnD.deepClone(draft);
    if (outlineEvent) {
      const data = DnD.deepClone(outline);
      data.events = asList(outline.events).filter((entry) => !(isPlainObject(entry) && slugOr(entry.id) === id));
      next.stages.outline.data = normalizeOutline(data);
      return deleteCommit(next, 'outline', stage, `event '${id}'`);
    }
    const data = DnD.deepClone(world);
    data.events = asList(world.events).filter((entry) => !(isPlainObject(entry) && slugOr(entry.id) === id));
    next.stages.world.data = normalizeWorld(data);
    return deleteCommit(next, 'world', stage, `event '${id}'`);
  }

  function deleteWorldEntityTool(draft, args, stage, outline, world, details, stats) {
    const kind = oneLine(args.kind, 40);
    if (!WORLD_DETAIL_KINDS.includes(kind)) {
      return deleteFailure(draft, [`worldEntity 需要 kind（${WORLD_DETAIL_KINDS.join('/')}）。`]);
    }
    const id = slugOr(args.id);
    if (!id) return deleteFailure(draft, ['worldEntity 需要 id。']);
    const plural = WORLD_DETAIL_PLURALS[kind];
    const list = asList(world.worldSeed && world.worldSeed[plural]);
    const entity = list.find((entry) => isPlainObject(entry) && slugOr(entry.id) === id);
    if (!entity) return deleteFailure(draft, [`worldSeed.${plural} 中不存在 '${id}'。`]);
    const title = oneLine(entity.title, 160);
    const matches = (value) => sameEntityRef(value, id, title);
    const problems = [];

    // Stage 1 owns outline locations/npcs/factions; a review delete cannot
    // silently orphan an approved outline record.
    const outlineList = kind === 'location' ? outline.locations
      : kind === 'npc' ? outline.npcs
        : kind === 'faction' ? outline.factions : null;
    if (outlineList && asList(outlineList).some((entry) => isPlainObject(entry) && slugOr(entry.id) === id)) {
      problems.push(`大纲 ${plural} 仍引用该 ${kind} '${id}'，不能删除；请先重写大纲。`);
    }
    for (const detail of asList(details.worldDetails)) {
      if (isPlainObject(detail) && oneLine(detail.kind, 40) === kind && slugOr(detail.id) === id) {
        problems.push(`细节 worldDetails '${kind}:${id}' 仍引用该记录。`);
      }
    }

    if (kind === 'location') {
      for (const route of asList(world.worldSeed && world.worldSeed.routes)) {
        const meta = isPlainObject(route && route.meta) ? route.meta : {};
        if (matches(meta.from) || matches(meta.to)) {
          problems.push(`路线 '${route.id || '?'}' 的 meta.from/to 引用地点 '${id}'。`);
        }
      }
      for (const npc of asList(world.worldSeed && world.worldSeed.npcs)) {
        const meta = isPlainObject(npc && npc.meta) ? npc.meta : {};
        if (matches(meta.location) || matches(meta.locationId)) {
          problems.push(`NPC '${npc.id || '?'}' 的 meta.location 引用地点 '${id}'。`);
        }
      }
      for (const npc of asList(world.seed && world.seed.npcs)) {
        if (matches(npc && npc.location)) {
          problems.push(`seed.npcs '${npc.id || '?'}' 的 location 引用地点 '${id}'。`);
        }
      }
      if (matches(world.start && world.start.currentLocation)) {
        problems.push(`start.currentLocation 引用地点 '${id}'。`);
      }
      for (const row of asList(stats.locations)) {
        if (isPlainObject(row) && slugOr(row.id) === id) problems.push(`数值 locations 引用地点 '${id}'。`);
      }
    }
    if (kind === 'npc') {
      for (const quest of asList(world.seed && world.seed.quests)) {
        if (isPlainObject(quest) && slugOr(quest.giver) === id) {
          problems.push(`任务 '${quest.id || '?'}' 的 giver 引用 NPC '${id}'。`);
        }
      }
    }
    if (kind === 'route') {
      for (const row of asList(stats.routes)) {
        if (isPlainObject(row) && slugOr(row.id) === id) problems.push(`数值 routes 引用路线 '${id}'。`);
      }
    }
    if (problems.length) return deleteFailure(draft, problems);

    const next = DnD.deepClone(draft);
    const data = DnD.deepClone(world);
    data.worldSeed = DnD.deepClone(world.worldSeed || {});
    data.worldSeed[plural] = list.filter((entry) => !(isPlainObject(entry) && slugOr(entry.id) === id));
    next.stages.world.data = normalizeWorld(data);
    return deleteCommit(next, 'world', stage, `worldEntity ${kind} '${id}'`);
  }

  function deleteQuestTool(draft, args, stage, outline, world, details, stats) {
    const id = slugOr(args.id);
    if (!id) return deleteFailure(draft, ['quest 需要 id。']);
    const quests = asList(world.seed && world.seed.quests);
    const quest = quests.find((entry) => isPlainObject(entry) && slugOr(entry.id) === id);
    if (!quest) return deleteFailure(draft, [`seed.quests 中不存在任务 '${id}'。`]);
    const problems = [];
    for (const session of asList(outline.sessions)) {
      if (isPlainObject(session) && asList(session.questIds).map(slugOr).includes(id)) {
        problems.push(`session '${session.id || '?'}' 的 questIds 引用任务 '${id}'。`);
      }
    }
    for (const event of [...asList(outline.events), ...asList(world.events)]) {
      if (isPlainObject(event) && slugOr(event.questId) === id) {
        problems.push(`事件 '${event.id || '?'}' 的 questId 引用任务 '${id}'。`);
      }
    }
    for (const row of asList(stats.quests)) {
      if (isPlainObject(row) && slugOr(row.id) === id) problems.push(`数值 quests 引用任务 '${id}'。`);
    }
    const outlineQuest = asList(outline.quests)
      .find((entry) => isPlainObject(entry) && slugOr(entry.id) === id);
    if (outlineQuest && outlineQuest.derived !== true) {
      problems.push(`大纲任务 '${id}' 引用该任务（阶段 1 主任务），不能删除；请先重写大纲。`);
    }
    if (problems.length) return deleteFailure(draft, problems);

    const next = DnD.deepClone(draft);
    const data = DnD.deepClone(world);
    data.seed = DnD.deepClone(world.seed || {});
    data.seed.quests = quests.filter((entry) => !(isPlainObject(entry) && slugOr(entry.id) === id));
    next.stages.world.data = normalizeWorld(data);
    syncOutlineQuestPreview(next);
    return deleteCommit(next, 'world', stage, `quest '${id}'`);
  }

  function deleteBookTool(draft, args, stage, outline, world, details, stats) {
    const id = slugOr(args.id);
    if (!id) return deleteFailure(draft, ['book 需要 id。']);
    const books = asList(world.seed && world.seed.books);
    const book = books.find((entry) => isPlainObject(entry) && slugOr(entry.id) === id);
    if (!book) return deleteFailure(draft, [`seed.books 中不存在书籍 '${id}'。`]);
    const problems = [];
    for (const detail of asList(details.bookDetails)) {
      if (isPlainObject(detail) && slugOr(detail.id) === id) problems.push(`细节 bookDetails 引用书籍 '${id}'。`);
    }
    for (const row of asList(stats.books)) {
      if (isPlainObject(row) && slugOr(row.id) === id) problems.push(`数值 books 引用书籍 '${id}'。`);
    }
    if (problems.length) return deleteFailure(draft, problems);

    const next = DnD.deepClone(draft);
    const data = DnD.deepClone(world);
    data.seed = DnD.deepClone(world.seed || {});
    data.seed.books = books.filter((entry) => !(isPlainObject(entry) && slugOr(entry.id) === id));
    next.stages.world.data = normalizeWorld(data);
    return deleteCommit(next, 'world', stage, `book '${id}'`);
  }

  function deleteDetailTool(draft, args, stage, target, details, stats) {
    const idField = target === 'check' ? 'checkId' : 'enemyId';
    const arrayKey = target === 'check' ? 'checkDetails' : 'enemyDetails';
    const id = slugOr(args.id);
    if (!id) return deleteFailure(draft, [`${target} 需要 id。`]);
    const sessionId = slugOr(args.sessionId);
    const all = asList(details[arrayKey]);
    const matches = all.filter((entry) => (
      isPlainObject(entry) &&
      slugOr(entry[idField]) === id &&
      (!sessionId || slugOr(entry.sessionId) === sessionId)
    ));
    if (!matches.length) {
      return deleteFailure(draft, [
        `details.${arrayKey} 中不存在 ${target} '${id}'${sessionId ? `（session ${sessionId}）` : ''}。`
      ]);
    }
    if (matches.length > 1) {
      return deleteFailure(draft, [
        `${target} '${id}' 出现在多个 session 中，请提供 sessionId 以定位。`
      ]);
    }
    const problems = [];
    const statKey = target === 'check' ? 'keyChecks' : 'keyEnemies';
    for (const row of asList(stats.sessionPlan)) {
      if (!isPlainObject(row)) continue;
      if (sessionId && slugOr(row.id) !== sessionId) continue;
      for (const entry of asList(row[statKey])) {
        if (isPlainObject(entry) && slugOr(entry.id) === id) {
          problems.push(`数值 sessionPlan '${row.id || '?'}' 的 ${statKey} 引用 ${target} '${id}'。`);
        }
      }
    }
    if (problems.length) return deleteFailure(draft, problems);

    const index = all.indexOf(matches[0]);
    const next = DnD.deepClone(draft);
    const data = DnD.deepClone(details);
    data[arrayKey] = all.filter((entry, i) => i !== index);
    next.stages.details.data = normalizeDetails(data);
    return deleteCommit(next, 'details', stage, `${target} '${id}'`);
  }

  function deleteFileTool(draft, args, stage, details) {
    const rawPath = typeof args.path === 'string' ? args.path : '';
    const path = safeScenarioPath(rawPath);
    if (!path) {
      return deleteFailure(draft, [
        `非法文件路径: '${rawPath}'。只允许 dm/ 或 players/ 下的 .md/.txt。`
      ]);
    }
    if (path === 'dm/adventure.md') return deleteFailure(draft, ['dm/adventure.md 不允许删除。']);
    const files = isPlainObject(details.files) ? details.files : {};
    if (!Object.prototype.hasOwnProperty.call(files, path)) {
      return deleteFailure(draft, [`文件不存在: '${path}'。`]);
    }
    const next = DnD.deepClone(draft);
    const data = DnD.deepClone(details);
    data.files = DnD.deepClone(files);
    delete data.files[path];
    next.stages.details.data = normalizeDetails(data);
    return deleteCommit(next, 'details', stage, `file '${path}'`);
  }

  function deleteTool(draft, args, stage) {
    const target = oneLine(args.target, 40);
    if (!DELETE_TARGETS.includes(target)) {
      return deleteFailure(draft, [`target 必须是 ${DELETE_TARGETS.join('/')}。`]);
    }
    const outline = stageData(draft, 'outline') || {};
    const world = stageData(draft, 'world') || {};
    const details = stageData(draft, 'details') || {};
    const stats = stageData(draft, 'stats') || {};
    if (target === 'session') return deleteSessionTool(draft, args, stage, outline, world, details, stats);
    if (target === 'event') return deleteEventTool(draft, args, stage, outline, world);
    if (target === 'worldEntity') return deleteWorldEntityTool(draft, args, stage, outline, world, details, stats);
    if (target === 'quest') return deleteQuestTool(draft, args, stage, outline, world, details, stats);
    if (target === 'book') return deleteBookTool(draft, args, stage, outline, world, details, stats);
    if (target === 'check' || target === 'enemy') return deleteDetailTool(draft, args, stage, target, details, stats);
    return deleteFileTool(draft, args, stage, details);
  }

  // Stage 5 is the last gate: full draft validation plus the player-summary
  // secret audit. Review stays revisable, so a pass marks the stage ready but
  // returns no next stage.
  function reviewFinishTool(draft, args) {
    const validation = validateDraft(draft);
    const problems = asList(validation.problems).slice();
    const warnings = asList(validation.warnings).slice();
    const coverage = DnD.deepClone(validation.coverage || {});
    try {
      const summary = buildSummary(draft, 'player');
      problems.push(...asList(summary && summary.secretProblems));
    } catch (e) {
      problems.push(`无法生成玩家摘要：${e && e.message ? e.message : e}`);
    }
    const unique = [...new Set(problems)];
    if (unique.length) {
      const result = {
        ok: false,
        problems: unique,
        warnings,
        coverage,
        error: unique[0]
      };
      return { ok: false, draft, result, problems: unique, warnings };
    }
    const now = DnD.nowIso();
    const next = DnD.deepClone(draft);
    const entry = next.stages.review || normalizeStage(null, 'review');
    entry.validation = DnD.deepClone({ ok: true, problems: [], warnings, coverage });
    entry.updatedAt = now;
    entry.status = 'ready';
    next.stages.review = entry;
    next.updatedAt = now;
    const summary = oneLine(args.summary, 300) || '汇总与修订完成';
    next.audit.push({ at: now, stage: 'review', tool: 'scenario_finish', summary, ok: true });
    while (next.audit.length > MAX_AUDIT) next.audit.shift();
    const result = { ok: true, problems: [], warnings, coverage, nextStage: '' };
    return { ok: true, draft: next, result, problems: [], warnings };
  }

  function finishTool(draft, args, stage) {
    if (stage === 'review') return reviewFinishTool(draft, args);
    const validation = validateStage(draft, stage);
    const problems = asList(validation.problems);
    const warnings = asList(validation.warnings);
    const coverage = DnD.deepClone(validation.coverage || {});
    const label = STAGE_LABELS[stage] || stage;
    // A failed finish is a no-op: return the original draft untouched, with no
    // validation/status/audit mutation and no next stage to advance to.
    if (!validation.ok) {
      const result = {
        ok: false,
        problems,
        warnings,
        coverage,
        error: problems[0] || `${label} 校验失败。`
      };
      return { ok: false, draft, result, problems, warnings };
    }
    const now = DnD.nowIso();
    const next = DnD.deepClone(draft);
    const entry = next.stages[stage] || normalizeStage(null, stage);
    entry.validation = DnD.deepClone({ ok: true, problems: [], warnings, coverage });
    entry.updatedAt = now;
    entry.status = 'ready';
    next.stages[stage] = entry;
    next.updatedAt = now;
    const summary = oneLine(args.summary, 300) || `${label} 完成`;
    next.audit.push({ at: now, stage, tool: 'scenario_finish', summary, ok: true });
    while (next.audit.length > MAX_AUDIT) next.audit.shift();
    const nextStage = stage === 'outline' ? 'world'
      : stage === 'world' ? 'details'
        : stage === 'details' ? 'stats'
          : stage === 'stats' ? 'review' : '';
    const result = { ok: true, problems: [], warnings, coverage, nextStage };
    return { ok: true, draft: next, result, problems: [], warnings };
  }

  // Single entry point for the model-facing tools. The stage allowlist is
  // checked before dispatch; reads never touch the draft, writes clone first
  // and only return the clone when the stage validator accepts it.
  function executeTool(name, args, draft, stage) {
    const tool = oneLine(name, 80);
    const base = isPlainObject(draft) ? draft : createDraft({ mode: 'create' });
    const current = STAGES.includes(stage) ? stage : (STAGES.includes(base.currentStage) ? base.currentStage : STAGES[0]);
    const allowed = STAGE_TOOL_NAMES[current] || [];
    const input = isPlainObject(args) ? args : {};
    if (!allowed.includes(tool)) {
      return toolFailure(base, `当前阶段不允许工具 ${tool || '(空)'}。`, 'tool_not_allowed');
    }

    if (tool === 'scenario_read') {
      const read = readTarget(base, current, input);
      return read.ok ? toolSuccess(base, read.value) : toolFailure(base, read.error, 'read_failed');
    }
    if (tool === 'scenario_search') {
      const found = scenarioSearch(base, input);
      return found.ok ? toolSuccess(base, found.results) : toolFailure(base, found.error, 'search_failed');
    }
    if (tool === 'scenario_write_outline') return writeOutlineTool(base, input, current);
    if (tool === 'scenario_upsert_world') return upsertWorldTool(base, input, current);
    if (tool === 'scenario_update_seed') return updateSeedTool(base, input, current);
    if (tool === 'scenario_upsert_events') return upsertEventsTool(base, input, current);
    if (tool === 'scenario_write_file') return writeFileTool(base, input, current);
    if (tool === 'scenario_update_detail') return updateDetailTool(base, input, current);
    if (tool === 'scenario_set_stats') return setStatsTool(base, input, current);
    if (tool === 'scenario_delete') return deleteTool(base, input, current);
    if (tool === 'scenario_finish') return finishTool(base, input, current);
    return toolFailure(base, `未实现的工具 ${tool}。`, 'tool_not_implemented');
  }

  /* ------------------------------------------------------------------ */
  /* Agent prompts                                                      */
  /* ------------------------------------------------------------------ */

  // Base + stage blocks are stable: they never depend on the draft, so a stage
  // run can reuse them across tool rounds and repair attempts. Only the user
  // block is dynamic (brief, compact summary, validation, allowed tools).
  const PROMPT_LIST_LIMIT = 20;
  const PROMPT_WORLD_LIST_LIMIT = 10;
  const PROMPT_PROBLEM_LIMIT = 20;
  const PROMPT_TEXT_LIMIT = 300;

  const BASE_SYSTEM_PROMPT = [
    '你是「剧本专家」，为桌面角色扮演游戏创作可直接开团的剧本包。',
    '',
    '## 硬性规则',
    '- 不预设结构化玩家角色、固定阵容或角色卡；需要指代参与者时写「队伍」「玩家」。',
    '- 只处理当前剧本草稿，不读取或写入 API key、供应商配置、.env、其他剧本、存档或本地路径。',
    '- 默认使用中文；brief.language 指定其他语言时遵循 brief。使用 SRD 或可授权规则内容，不复制受版权保护的原文。',
    '- 人名、地名、组织、线索、事件必须具体可指认；禁止「神秘力量」「未知存在」「某个地方」这类空泛填充。',
    '- 持久状态只通过提供的工具写入当前草稿；不要声称已保存到剧本库或磁盘。',
    '- 先读 summary 或相关实体，再分批写入；完成阶段时调用 scenario_finish；工具失败时按 problems/hint 修复，不静默跳过。',
    '',
    '## 五阶段边界',
    '1. 大纲 outline：只搭 meta、arcs、sessions、npcs、locations、events、quests、factions 的骨架。',
    '2. 世界 world：把大纲展开成 worldSeed、seed、新增事件和 start；实体正文保持摘要级。',
    '3. 细节 details：写 files、worldDetails、eventDetails、checkDetails、enemyDetails、bookDetails、dmNotes 和开场。',
    '4. 数值 stats：只给已有记录补 XP、DC、敌人 statblock、fallback、路线和地点数值。',
    '5. 汇总与修订 review：全权限跨阶段修订，跑完整校验和摘要安全检查，不自动保存。',
    '',
    '阶段之间按 id 衔接。已批准阶段的 id 不重命名；下游阶段只细化已有实体，除非该阶段明确允许新增或删除。',
    '',
    '## 安全边界',
    '- 不输出玩家角色数据、真实个人信息或任何敏感凭据。',
    '- 玩家可见内容和 DM 秘密保持结构隔离：秘密、真实动机、隐藏线索和数值只放 DM 字段或 dm/ 文件。',
    '- 工具只接受当前草稿的 id/kind/path；不要尝试绝对路径、URL 或任意文件系统路径。'
  ].join('\n');

  const STAGE_SYSTEM_PROMPTS = {
    outline: [
      '## 阶段 1（大纲）',
      '本阶段只写：meta、arcs、sessions、npcs、locations、events、quests、factions。',
      '不写：worldSeed、seed、files，也不写任何数值（XP、DC、HP、AC、CR、奖励金额、时长）或长段正文。',
      '',
      '写作要求：',
      '- 先立核心冲突、幕结构和 session 节奏；每个 session 说明它推进什么、玩家面对什么选择。',
      '- session.number 从 1 连续编号，nextId 线性指向下一场，最后一场为空；id 由系统 slugify，同阶段同类型内唯一。',
      '- 每个关键事件写清：谁在什么条件下做什么、后果是什么、发生在哪里；description 只写这些，不写数值。',
      '- 每个关键事件写 trigger（≤100 字）：只写何时/何地/谁/为什么可能发生；不要写进展、成功/失败或结果。',
      '- 主要 NPC 至少写 role/motivation/secretHint，主要地点写 region/type，派系写 goal/stance；任务标明 main/side。',
      '- meta.playerIdentity 写 2–5 句：玩家队伍在开局世界中的身份、隶属/不隶属关系、权限，以及哪些城镇/组织事务不能被强行安排；玩家可见。',
      '- 任务与 session 的双向引用先在大纲里保持一致；阶段 2 会以 seed.quests.sessions 为唯一真相源再校验一次。',
      '',
      '完成标准：标题、前提、玩家身份、等级范围齐全；至少 1 个 session；id 唯一；event.sessionId、event.questId、quest.sessionIds、session.questIds、npc.locationId 都能解析。调用 scenario_finish 通过本阶段校验后再结束。'
    ].join('\n'),
    world: [
      '## 阶段 2（世界框架）',
      '本阶段把已批准的大纲展开成可检索的世界：worldSeed 的 locations、routes、npcs、factions、books、lore、handouts、items 八类（items 是可选预设战利品）；seed 的 quests、npcs、books、clocks、flags、dmNotes；本阶段新增的 world.events；以及 start。',
      '',
      '写作要求：',
      '- 大纲里的每个地点、NPC、派系和任务都必须有同 id 的对应记录；只能新增，不能删除或覆盖大纲实体。',
      '- 每个 worldSeed 实体写一行 summary 和 1–2 段 body；细节留给阶段 3，不写长正文。',
      '- 每个实体都标记 visibility（dm/players）和 secret（boolean）；默认非 handout 为 dm，handout 为 players；玩家已经知道的地点/NPC/派系标为 players。',
      '- 路线用 meta.from / meta.to 指向地点标题或 id；路线时长、危险度、遭遇率等数值留到阶段 4。',
      '- seed.quests 引用存在的 session；clocks 写 label/value/max；flags 必须是对象；start 写地点、区域、日期、时段、天气、开场 session 和短开场；可选 start.items 写开局物品（name/tags/description），`start.itemRecipients` 选 `human`（默认，只发主控人类）或 `all`（发给所有角色）。',
      '- 阶段 2 只新增事件，不改大纲事件；历史或世界背景写进 worldSeed.lore，不新增顶层事件字段。',
      '- 预设物品写 meta.item（结构化：name/slot/tier/weaponType/damage/damageType/weaponProperties/range/requirements/effects/price/description）和 meta.spawn（source/trigger/questId/sessionId/eventId/location/once）；tier 只给 DM 看，不要写进 body 或 description。',
      '- 每个新增事件写 trigger（≤100 字）：只写何时/何地/谁/为什么可能发生；不要写进展、成功/失败或结果。',
      '- 不写 files，不写 XP/DC/敌人 statblock 或任何路线/地点数值。',
      '',
      '完成标准：大纲地点、NPC、派系、任务全部覆盖；引用可解析；调用 scenario_finish 通过本阶段校验后再结束。'
    ].join('\n'),
    details: [
      '## 阶段 3（细节填充）',
      '本阶段写：files、worldDetails、eventDetails、checkDetails、enemyDetails、bookDetails、dmNotes 和 start.opening。',
      '',
      '写作要求：',
      '- 先读 outline 和 world，按已有实体和事件细化；不新增实体 id，也不改大纲结构。',
      '- dm/adventure.md 至少 1200 字；建议 dm/secrets.md 至少 600 字、dm/screen.md 至少 300 字。',
      '- dmNotes 必须写（非空）；它会在生成战役时成为 world/notes/dm.md。',
      '- 把大纲的 arcs 幕结构写进 dm/adventure.md，让 DM 能按幕推进。',
      '- 每个主要地点和主要 NPC 至少一段完整正文；每个 session 至少有一个关键事件、一条可调查线索或一个挑战。',
      '- trigger 只是索引摘要；完整事件仍写进 eventDetails 和 dm/adventure.md。',
      '- 写清秘密、误导、冗余线索、非战斗路径和失败推进；玩家手札只写玩家可见内容，DM 秘密只放 dm/ 文件。',
      '- 只写 prose、线索和叙述字段；不写 ability、skill、DC、count、CR、XP、HP、AC 等数值或 statblock，留到阶段 4。',
      '- 文件路径只能是 dm/ 或 players/ 下的 .md/.txt；不写 players/memory/。',
      '',
      '完成标准：事件细节覆盖全部大纲事件和阶段 2 新增事件；主要地点/NPC 有正文；文件路径与大小合法；调用 scenario_finish 通过本阶段校验后再结束。'
    ].join('\n'),
    stats: [
      '## 阶段 4（数值结算）',
      '本阶段只填机制和数值：XP 预算、事件 XP、检定、敌人 statblock、fallback、任务 XP、书籍数值、路线数值、地点难度、预设物品数值。',
      '',
      '写作要求：',
      '- 所有记录都必须引用阶段 1–3 已存在的 id；不新增故事、不改正文、不新造实体。',
      '- 每个 session 的 fallback 必须完整：全部固定 XP 类别、五档 DC、minion/standard/elite/boss 四种敌人的 cr/xp/hp/ac/attacks。',
      '- XP 预算参考等级区间和 session 数；实际预算可高于参考值，但不要明显低于参考值。',
      '- DC 硬范围 1–40；敌人 count 1–24、attacks 最多 12；路线 minutes > 0、danger 为 safe/unsafe、encounterChance 0–100。',
      '- 每个主要地点必须填 threat（safe/easy/medium/hard/deadly），可选填 level。',
      '- 预设物品只更新阶段 2 已存在的 item：tier 0–5、damage 为合法骰式、effects 最多 12 条；不要新建物品。',
      '- 只更新工具声明的数值/枚举字段；label、trigger、notes 等叙述字段保持阶段 3 的值。',
      '',
      '完成标准：引用存在、fallback 完整、数值在范围内；调用 scenario_finish 通过本阶段校验和完整剧本校验后再结束。'
    ].join('\n'),
    review: [
      '## 阶段 5（汇总与全权限修订）',
      '本阶段拥有跨阶段全权限：可以修改剧情、session、任务、主要 NPC/地点/事件、世界、seed、文件、细节和数值；可以新增或删除实体、调整 session 数量、改标题和正文。',
      '',
      '修订要求：',
      '- 全权限只表示可以跨阶段写当前草稿，不表示可以绕过工具、跳过校验或直接写剧本库。',
      '- 先读 summary、当前校验和用户要求涉及的实体，再分批修改；保持 id 与引用关系，不静默重命名 id。',
      '- 合并/拆分实体用「新建 + 删除旧 id + 更新引用」；删除被引用记录前先清理引用或显式级联，工具会返回引用清单。',
      '- 修改后重新检查任务—session 链接、事件—检定/敌人链接和 fallback 完整性。',
      '- 完成后运行完整 Scenario.validate、工作流覆盖校验和玩家摘要安全检查，修复所有硬性问题。',
      '- 玩家安全摘要默认隐藏 dm/ 文件、visibility:dm 或 secret:true 的实体、真实动机、隐藏线索和数值；不要把这些内容写进玩家可见字段。',
      '- 不自动保存；保存始终由用户显式触发。',
      '',
      '完成标准：完整校验无硬性问题；调用 scenario_finish 结束本轮修订，用户仍可继续提要求。'
    ].join('\n')
  };

  // Open-world guidance is a stable block: it depends only on brief.structure,
  // never on the current draft. Sigil examples are generic; a specific scenario
  // may use different site/pressure files.
  const OPEN_WORLD_PROMPTS = {
    outline: [
      '## 开放世界模式',
      '- 单 session 可以承载整段战役；nextId 为空。多 session 时仍保持线性 nextId（最终 schema 是线性的）。',
      '- arcs 写压力阶段而非线性幕；先想清楚地点与路线网，地点是玩家选择的节点，不是按顺序经过的关卡。',
      '- 关键事件写清地点/时间/触发条件；建议至少 6 个地点、2 个派系、1 个主线 + 支线。',
      '- 给主要地点写 type/region，给派系写目标/立场，给任务标 main/side。'
    ].join('\n'),
    world: [
      '## 开放世界模式',
      '- 建立 hub 到各地点的路线网；hub 地点标 meta.role="hub"，尽量有地点间捷径/环路。',
      '- 用 seed.clocks 表现重复压力，用 worldSeed.items 预设钥匙、关键奖励和独特物品。',
      '- 地点 meta 标 type/facility/dungeon/repeatable/threat；设施地点可用 meta.parent 指向 hub。',
      '- 路线 meta.from/to 必须能解析到地点 id 或标题；不要只写描述性方向。'
    ].join('\n'),
    details: [
      '## 开放世界模式',
      '- 为每个主要地点写独立 DM 分层文件（dm/sites/、dm/dungeons/ 或等价组织）；把重复压力、秘密、重铸/解谜方法、支线写成独立 DM 文件。',
      '- 示例可以是 dm/reforging.md、dm/assaults.md，但不是所有开放世界剧本的硬性文件名。',
      '- 关键事件写地点/时间/条件触发；玩家文件不得泄露 DM 真相；每个地点至少一个非战斗解法和一个重访点。'
    ].join('\n'),
    stats: [
      '## 开放世界模式',
      '- 所有地点/路线填数值；fallback 覆盖即兴旅行、夜间遭遇和重复压力。',
      '- 关键敌人覆盖主 Boss、小 Boss 和波次；按剧本等级范围给缩放建议。',
      '- 不要硬编码“袭击/围城/1–8 级”这类特定内容；用当前草稿的等级、时钟和地点。'
    ].join('\n'),
    review: [
      '## 开放世界模式',
      '- 检查锁钥图是否有不可解的死锁、玩家可见文件是否泄露 DM 真相。',
      '- 检查压力时钟是否可被玩家影响、失败是否有推进而不是只有 TPK。',
      '- 检查城镇/设施/NPC 是否有实际作用；不写 NPC 针对玩家的阴谋或背叛。'
    ].join('\n')
  };

  function promptTitle(entry) {
    return oneLine(entry && (entry.title || entry.name || entry.label), 160);
  }

  function promptRef(entry, extra) {
    if (!isPlainObject(entry)) return '';
    const parts = [oneLine(entry.id, 120), promptTitle(entry)].filter(Boolean);
    const suffix = oneLine(extra, 160);
    if (suffix) parts.push(suffix);
    return parts.join(' · ');
  }

  function promptRefList(label, items, limit) {
    const entries = asList(items).map((entry) => oneLine(entry, 200)).filter(Boolean);
    if (!entries.length) return `- ${label}：无`;
    const max = limit || PROMPT_LIST_LIMIT;
    const shown = entries.slice(0, max);
    const more = entries.length > max ? `；…（共 ${entries.length} 个，仅列前 ${max} 个）` : '';
    return `- ${label}：${shown.join('；')}${more}`;
  }

  function promptList(label, list, extraFn, limit) {
    const items = asList(list)
      .filter(isPlainObject)
      .map((entry) => promptRef(entry, extraFn ? extraFn(entry) : ''))
      .filter(Boolean);
    return promptRefList(label, items, limit);
  }

  function promptOutlineLines(outline) {
    const data = isPlainObject(outline) ? outline : {};
    const meta = isPlainObject(data.meta) ? data.meta : {};
    const level = isPlainObject(meta.level) ? meta.level : {};
    const lines = ['### 阶段 1 · 大纲'];
    const overview = [];
    if (meta.title) overview.push(`标题《${oneLine(meta.title, MAX_TITLE)}》`);
    if (DnD.intOr(level.min, 0) > 0) {
      overview.push(`等级 ${DnD.intOr(level.min, 1)}–${DnD.intOr(level.max, 1)}`);
    }
    if (meta.players) overview.push(`人数 ${oneLine(meta.players, 60)}`);
    if (meta.sessions) overview.push(`session 数 ${oneLine(meta.sessions, 60)}`);
    if (meta.language) overview.push(`语言 ${oneLine(meta.language, 40)}`);
    if (meta.tone) overview.push(`基调 ${oneLine(meta.tone, 120)}`);
    lines.push(`- 概览：${overview.join('；') || '（空）'}`);
    if (meta.premise) lines.push(`- 前提：${oneLine(meta.premise, PROMPT_TEXT_LIMIT)}`);
    lines.push(
      `- 计数：sessions ${asList(data.sessions).length} · locations ${asList(data.locations).length}` +
      ` · npcs ${asList(data.npcs).length} · events ${asList(data.events).length}` +
      ` · quests ${asList(data.quests).length} · factions ${asList(data.factions).length}` +
      ` · arcs ${asList(data.arcs).length}`
    );
    lines.push(promptList('sessions', data.sessions, (session) => {
      const number = DnD.intOr(session.number, 0);
      return [number > 0 ? `#${number}` : '', session.nextId ? `next=${session.nextId}` : 'next=空']
        .filter(Boolean)
        .join(' ');
    }));
    lines.push(promptList('locations', data.locations, (location) => location.region || ''));
    lines.push(promptList('npcs', data.npcs, (npc) => (npc.locationId ? `@${npc.locationId}` : '')));
    lines.push(promptList('events', data.events, (event) => {
      const session = event.sessionId || '?';
      return event.questId ? `${session}/${event.questId}` : session;
    }));
    lines.push(promptList('quests', data.quests, (quest) => {
      const category = quest.category === 'side' ? '支线' : '主线';
      const sessions = asList(quest.sessionIds).join(',');
      return sessions ? `${category} ${sessions}` : category;
    }));
    lines.push(promptList('factions', data.factions));
    if (asList(data.arcs).length) {
      lines.push(promptList('arcs', data.arcs, (arc) => asList(arc.sessionIds).join(',')));
    }
    return lines;
  }

  function promptWorldLines(world) {
    const data = isPlainObject(world) ? world : {};
    const worldSeed = isPlainObject(data.worldSeed) ? data.worldSeed : {};
    const seed = isPlainObject(data.seed) ? data.seed : {};
    const start = isPlainObject(data.start) ? data.start : {};
    const lines = ['### 阶段 2 · 世界'];
    lines.push(`- worldSeed 计数：${WORLD_SEED_KINDS.map(([plural]) => `${plural} ${asList(worldSeed[plural]).length}`).join(' · ')}`);
    for (const [plural] of WORLD_SEED_KINDS) {
      if (!asList(worldSeed[plural]).length) continue;
      lines.push(promptList(plural, worldSeed[plural], (entity) => {
        const visibility = entity.visibility === 'players' ? 'players' : 'dm';
        return entity.secret === true ? `${visibility} · secret` : visibility;
      }, PROMPT_WORLD_LIST_LIMIT));
    }
    const clockCount = Object.keys(isPlainObject(seed.clocks) ? seed.clocks : {}).length;
    const flagCount = Object.keys(isPlainObject(seed.flags) ? seed.flags : {}).length;
    lines.push(
      `- seed 计数：quests ${asList(seed.quests).length} · npcs ${asList(seed.npcs).length}` +
      ` · books ${asList(seed.books).length} · clocks ${clockCount} · flags ${flagCount}`
    );
    if (asList(seed.quests).length) {
      lines.push(promptList('seed.quests', seed.quests, (quest) => (quest.category === 'side' ? '支线' : '主线'), PROMPT_WORLD_LIST_LIMIT));
    }
    if (asList(seed.npcs).length) {
      lines.push(promptList('seed.npcs', seed.npcs, (npc) => npc.location || '', PROMPT_WORLD_LIST_LIMIT));
    }
    if (asList(seed.books).length) {
      lines.push(promptList('seed.books', seed.books, (book) => book.language || '', PROMPT_WORLD_LIST_LIMIT));
    }
    if (asList(data.events).length) {
      lines.push(promptList('world.events', data.events, (event) => event.sessionId || '', PROMPT_WORLD_LIST_LIMIT));
    }
    const startBits = [];
    if (start.currentLocation) startBits.push(`地点 ${oneLine(start.currentLocation, 160)}`);
    if (start.region) startBits.push(`区域 ${oneLine(start.region, 120)}`);
    if (start.inWorldDate) startBits.push(`日期 ${oneLine(start.inWorldDate, 100)}`);
    if (start.timeOfDay) startBits.push(`时段 ${oneLine(start.timeOfDay, 60)}`);
    if (start.weather) startBits.push(`天气 ${oneLine(start.weather, 100)}`);
    if (start.sessionTitle) startBits.push(`开场 session ${oneLine(start.sessionTitle, 160)}`);
    lines.push(`- start：${startBits.join('；') || '（空）'}`);
    return lines;
  }

  function promptDetailsLines(details) {
    const data = isPlainObject(details) ? details : {};
    const files = isPlainObject(data.files) ? data.files : {};
    const paths = Object.keys(files).sort();
    const lines = ['### 阶段 3 · 细节'];
    lines.push(
      `- 计数：files ${paths.length} · worldDetails ${asList(data.worldDetails).length}` +
      ` · eventDetails ${asList(data.eventDetails).length} · checkDetails ${asList(data.checkDetails).length}` +
      ` · enemyDetails ${asList(data.enemyDetails).length} · bookDetails ${asList(data.bookDetails).length}`
    );
    if (paths.length) {
      const entries = paths.map((path) => `${path}（${String(files[path] == null ? '' : files[path]).length} 字）`);
      lines.push(promptRefList('文件', entries, PROMPT_LIST_LIMIT));
    } else {
      lines.push('- 文件：无');
    }
    lines.push(promptRefList('worldDetails', asList(data.worldDetails).map((detail) => {
      return `${oneLine(detail.kind, 40)}:${oneLine(detail.id, 120)}`;
    })));
    lines.push(promptRefList('eventDetails', asList(data.eventDetails).map((detail) => {
      return `${oneLine(detail.sessionId, 80)}:${oneLine(detail.eventId, 120)}`;
    })));
    lines.push(promptRefList('checkDetails', asList(data.checkDetails).map((detail) => {
      return `${oneLine(detail.sessionId, 80)}:${oneLine(detail.checkId, 120)}`;
    })));
    lines.push(promptRefList('enemyDetails', asList(data.enemyDetails).map((detail) => {
      return `${oneLine(detail.sessionId, 80)}:${oneLine(detail.enemyId, 120)}`;
    })));
    lines.push(promptRefList('bookDetails', asList(data.bookDetails).map((detail) => oneLine(detail.id, 120))));
    const opening = isPlainObject(data.start) && text(data.start.opening) ? text(data.start.opening) : '';
    lines.push(`- dmNotes：${text(data.dmNotes).length} 字 · start.opening：${opening.length} 字`);
    return lines;
  }

  function promptStatsLines(stats, outline) {
    const data = isPlainObject(stats) ? stats : {};
    const source = isPlainObject(outline) ? outline : {};
    const plan = asList(data.sessionPlan);
    const lines = ['### 阶段 4 · 数值'];
    const referenceXp = referenceXpPerSession(source.meta, asList(source.sessions).length);
    if (referenceXp > 0) lines.push(`- 等级参考 XP/session：约 ${Math.round(referenceXp)}`);
    if (plan.length) {
      lines.push(promptRefList('sessionPlan', plan.map((session) => {
        const id = oneLine(session.id, 80) || '?';
        const budget = Math.max(0, DnD.intOr(session.xpBudget, 0));
        const fallback = isPlainObject(session.fallback) ? 'fallback✓' : 'fallback✗';
        return `${id} XP ${budget} ${fallback}`;
      })));
    } else {
      lines.push('- sessionPlan：无');
    }
    lines.push(
      `- 计数：quests ${asList(data.quests).length} · books ${asList(data.books).length}` +
      ` · routes ${asList(data.routes).length} · locations ${asList(data.locations).length}`
    );
    if (asList(data.quests).length) {
      lines.push(promptRefList('quests', asList(data.quests).map((quest) => {
        return `${oneLine(quest.id, 80)} XP ${Math.max(0, DnD.intOr(quest.xp, 0))}`;
      })));
    }
    if (asList(data.books).length) {
      lines.push(promptRefList('books', asList(data.books).map((book) => {
        return `${oneLine(book.id, 80)} ${Math.max(0, DnD.intOr(book.minutes, 0))} 分钟`;
      })));
    }
    if (asList(data.routes).length) {
      lines.push(promptRefList('routes', asList(data.routes).map((route) => {
        return `${oneLine(route.id, 80)} ${Math.max(0, DnD.intOr(route.minutes, 0))} 分钟`;
      })));
    }
    if (asList(data.locations).length) {
      lines.push(promptRefList('locations', asList(data.locations).map((location) => {
        return `${oneLine(location.id, 80)} ${oneLine(location.threat, 40) || '无 threat'}`;
      })));
    }
    return lines;
  }

  function promptStageSummaryLines(stage, draft) {
    const data = isPlainObject(draft) ? draft : {};
    const outline = stageData(data, 'outline') || {};
    const lines = [];
    if (stage === 'review') {
      lines.push('### 阶段状态');
      for (const [index, name] of STAGES.entries()) {
        const entry = isPlainObject(data.stages) && isPlainObject(data.stages[name]) ? data.stages[name] : {};
        lines.push(`- ${index + 1}. ${STAGE_LABELS[name]}（${name}）：${entry.status || 'pending'}`);
      }
      lines.push('');
    }
    lines.push(...promptOutlineLines(outline));
    if (stage !== 'outline') {
      lines.push(...promptWorldLines(stageData(data, 'world')));
    }
    if (stage === 'details' || stage === 'stats' || stage === 'review') {
      lines.push(...promptDetailsLines(stageData(data, 'details')));
    }
    if (stage === 'stats' || stage === 'review') {
      lines.push(...promptStatsLines(stageData(data, 'stats'), outline));
    }
    return lines;
  }

  function promptBriefLines(draft) {
    const data = isPlainObject(draft) ? draft : {};
    const brief = normalizeBrief(data.brief);
    const lines = ['## 创作 brief'];
    lines.push(`- 模式：${MODES.includes(data.mode) ? data.mode : 'create'}`);
    lines.push(`- 结构：${brief.structure === 'open' ? '开放世界（沙盒）' : '线性剧情'}`);
    if (brief.title) lines.push(`- 标题：${brief.title}`);
    if (brief.premise) lines.push(`- 前提：${oneLine(brief.premise, PROMPT_TEXT_LIMIT)}`);
    if (brief.playerIdentity) lines.push(`- 玩家身份：${oneLine(brief.playerIdentity, PROMPT_TEXT_LIMIT)}`);
    if (brief.tone) lines.push(`- 基调：${brief.tone}`);
    lines.push(`- 等级：${brief.levelMin}–${brief.levelMax} · 人数：${brief.players} · session 数：${brief.sessions} · 语言：${brief.language}`);
    if (brief.notes) lines.push(`- 备注：${oneLine(brief.notes, PROMPT_TEXT_LIMIT)}`);
    if (data.mode === 'file' && brief.fileName) {
      lines.push(`- 源文件：${brief.fileName}（需要原文时用 scenario_read 的 source 目标按需读取，不要整段复述）`);
    }
    const sources = asList(data.sources).filter(isPlainObject).slice(-PROMPT_LIST_LIMIT);
    if (sources.length) {
      const titles = sources.map((source) => oneLine(source.title || source.url, 160)).filter(Boolean);
      if (titles.length) lines.push(`- 来源：${titles.join('；')}`);
    }
    return lines;
  }

  function promptValidation(stage, draft) {
    let result;
    try {
      result = stage === 'review' ? validateDraft(draft) : validateStage(draft, stage);
    } catch (e) {
      return { problems: [`无法运行校验：${e && e.message ? e.message : e}`], warnings: [] };
    }
    const problems = [...new Set(asList(result.problems))];
    const warnings = [...new Set(asList(result.warnings))];
    if (stage === 'review') {
      try {
        const summary = buildSummary(isPlainObject(draft) ? draft : {}, 'player');
        for (const problem of asList(summary && summary.secretProblems)) {
          if (!problems.includes(problem)) problems.push(problem);
        }
      } catch (e) {
        problems.push(`无法生成玩家摘要：${e && e.message ? e.message : e}`);
      }
    }
    return { problems, warnings };
  }

  function promptProblemLines(label, list) {
    const items = [...new Set(asList(list).map((item) => oneLine(item, 500)).filter(Boolean))];
    if (!items.length) return [`- ${label}：无。`];
    const lines = [`- ${label}：`];
    for (const item of items.slice(0, PROMPT_PROBLEM_LIMIT)) lines.push(`  - ${item}`);
    if (items.length > PROMPT_PROBLEM_LIMIT) {
      lines.push(`  - …（共 ${items.length} 条，仅显示前 ${PROMPT_PROBLEM_LIMIT} 条）`);
    }
    return lines;
  }

  function buildStageUserPrompt(stage, draft, options) {
    const opts = isPlainObject(options) ? options : {};
    const data = isPlainObject(draft) ? draft : {};
    const lines = [
      '# 本次阶段任务',
      `- 阶段：第 ${STAGES.indexOf(stage) + 1} 阶段 · ${STAGE_LABELS[stage]}（${stage}）`,
      ''
    ];
    lines.push(...promptBriefLines(data));
    lines.push('', '## 当前草稿摘要（id、标题与计数，不含完整正文）', '');
    lines.push(...promptStageSummaryLines(stage, data));
    const validation = promptValidation(stage, data);
    lines.push('', '## 当前校验', '');
    lines.push(...promptProblemLines('硬性问题', validation.problems));
    lines.push(...promptProblemLines('警告', validation.warnings));
    const tools = STAGE_TOOL_NAMES[stage] || STAGE_TOOL_NAMES.outline;
    lines.push('', '## 本阶段可用工具', '');
    for (const name of tools) lines.push(`- ${name}`);
    lines.push('只使用以上工具；调用未列出的工具会被系统拒绝。需要更多上下文时先用 scenario_read 的 summary/entity/file 目标按需读取。');
    const feedback = text(opts.feedback, MAX_BRIEF_TEXT);
    if (feedback) lines.push('', '## 用户补充要求', '', feedback);
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // Returns the stable system prompt for a stage plus the dynamic user block.
  // Unknown stages fall back to the outline prompt rather than emitting an
  // invalid system message.
  function stagePrompt(stage, draft, options) {
    const key = STAGES.includes(stage) ? stage : STAGES[0];
    const world = DnD.Worldview.get(draft?.worldviewId || options?.worldviewId) || DnD.Worldview.default();
    const worldview = String(world?.worldview || '').trim();
    const worldviewBlock = worldview
      ? `## 全局世界观\n用户 brief 与剧本内部设定优先；以下只用于补足未覆盖内容的风格与宏观锚点。\n${worldview}`
      : '';
    const openBlock = draft?.brief?.structure === 'open' ? (OPEN_WORLD_PROMPTS[key] || '') : '';
    return {
      system: [BASE_SYSTEM_PROMPT, worldviewBlock, openBlock, STAGE_SYSTEM_PROMPTS[key]].filter(Boolean).join('\n\n'),
      user: buildStageUserPrompt(key, draft, options)
    };
  }

  /* ------------------------------------------------------------------ */
  /* Stage run loop                                                     */
  /* ------------------------------------------------------------------ */

  // The loop is deterministic except for the injected model call: it owns the
  // tool budget, the repair rounds and the abort contract, so a stage run can
  // be replayed and audited without touching the network or the draft store.
  //
  // Hard budgets follow design 7.5: stages 1-4 allow 12 model rounds, 40 tool
  // calls and 240k cumulative characters; stage 5 allows 20 / 80 / 480k. Only
  // the single-result cap is window-scaled, via `toolResultLimits`.
  const DEFAULT_STAGE_ROUNDS = 12;
  const REVIEW_STAGE_ROUNDS = 20;
  const MAX_STAGE_TOOL_CALLS = 40;
  const REVIEW_STAGE_TOOL_CALLS = 80;
  const MAX_STAGE_TOOL_CHARS = 240000;
  const REVIEW_STAGE_TOOL_CHARS = 480000;
  const MAX_HISTORY_MESSAGES = 20;
  const MAX_HISTORY_TEXT = 4000;
  const MAX_UNPRODUCTIVE_TURNS = 2;
  const SINGLE_RESULT_HINT = '缩小单次读取：scenario_read 用 limit/offset 分批，或改用 target=entity/file 读取单个实体或文件。';
  // Design 7.6: a model that cannot drive the staged tools gets a diagnostic
  // instead of another repair round.
  const NO_TOOL_SUPPORT_MESSAGE = '当前模型不支持分阶段工具调用；请换支持 function calling 的模型，或使用快速生成。';

  // Chat history is replayed as plain text only: tool calls and tool results
  // from earlier runs stay in that run's messages, never in the next one.
  function historyMessages(raw) {
    return asList(raw)
      .filter(isPlainObject)
      .slice(-MAX_HISTORY_MESSAGES)
      .map((entry) => {
        const content = text(entry.content != null ? entry.content : entry.text, MAX_HISTORY_TEXT);
        if (!content) return null;
        return { role: entry.role === 'assistant' ? 'assistant' : 'user', content };
      })
      .filter(Boolean);
  }

  function parseToolArguments(raw) {
    if (isPlainObject(raw)) return { ok: true, value: raw };
    if (raw == null) return { ok: true, value: {} };
    if (typeof raw !== 'string') return { ok: false };
    if (!raw.trim()) return { ok: true, value: {} };
    try {
      const parsed = JSON.parse(raw);
      return isPlainObject(parsed) ? { ok: true, value: parsed } : { ok: false };
    } catch (e) {
      return { ok: false };
    }
  }

  // Echoed tool calls always carry the JSON-string arguments every
  // OpenAI-compatible provider expects, even when the adapter handed us an
  // already-parsed object.
  function normalizeToolCall(entry, round, index) {
    const source = isPlainObject(entry) ? entry : {};
    const fn = isPlainObject(source.function) ? source.function : {};
    let args = fn.arguments;
    if (typeof args !== 'string') {
      try {
        args = args == null ? '{}' : JSON.stringify(args);
      } catch (e) {
        args = '{}';
      }
    }
    return {
      id: oneLine(source.id, 120) || `call_${round + 1}_${index + 1}`,
      type: 'function',
      function: { name: oneLine(fn.name, 80), arguments: args }
    };
  }

  // Stage 1 may answer with one full outline inside <scenario_json> instead of
  // calling scenario_write_outline. A bare JSON object and a fenced block are
  // tolerated; anything else is treated as a repairable miss.
  function extractScenarioJson(content) {
    const body = typeof content === 'string' ? content : '';
    const tagged = body.match(/<scenario_json>([\s\S]*?)<\/scenario_json>/i);
    let candidate = (tagged ? tagged[1] : body).trim();
    if (!candidate) return null;
    const fenced = candidate.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
    if (fenced) candidate = fenced[1].trim();
    if (!tagged && !candidate.startsWith('{')) return null;
    try {
      const parsed = JSON.parse(candidate);
      return isPlainObject(parsed) ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function emitStageEvent(onEvent, event) {
    if (typeof onEvent !== 'function') return;
    // Progress callbacks are UI only; a throwing listener must not kill a run.
    try {
      onEvent(event);
    } catch (e) {
      /* ignore */
    }
  }

  // Progress events are a bounded view of one call: the draft stays in the run
  // result, so a listener cannot accidentally persist or log a whole draft.
  function toolEvent(name, outcome) {
    const result = isPlainObject(outcome) && outcome.result !== undefined ? outcome.result : {};
    return {
      type: 'tool',
      name,
      ok: !!(outcome && outcome.ok),
      result,
      problems: asList(outcome && outcome.problems),
      warnings: asList(outcome && outcome.warnings)
    };
  }

  function abortedStageResult(draft) {
    return { draft, aborted: true, result: null };
  }

  function failedStageResult(draft, error, problems, hint) {
    const message = text(error, 1000) || '阶段运行失败。';
    const list = [...new Set(asList(problems).map((p) => oneLine(p, 500)).filter(Boolean))];
    const result = {
      ok: false,
      error: message,
      message,
      problems: list.length ? list : [message]
    };
    const next = oneLine(hint, 300);
    if (next) result.hint = next;
    return { draft, aborted: false, result };
  }

  function stageRepairPrompt(stage, problems) {
    const label = STAGE_LABELS[stage] || stage;
    const lines = [`上一次回复没有让「${label}」阶段通过校验。`, '硬性问题：'];
    const list = [...new Set(asList(problems).map((p) => oneLine(p, 500)).filter(Boolean))];
    for (const problem of list.slice(0, PROMPT_PROBLEM_LIMIT)) lines.push(`- ${problem}`);
    if (!list.length) lines.push('- 没有可用的工具调用，也没有返回可解析的阶段内容。');
    lines.push('请修正这些问题：只使用本阶段允许的工具分批写入，然后调用 scenario_finish。');
    if (stage === 'outline') lines.push('也可以用 <scenario_json>{...}</scenario_json> 返回完整大纲。');
    return lines.join('\n');
  }

  // Runs one stage: model call -> tool calls -> validation/finish. The API call
  // is injected as `input.call(messages, options)` and returns
  // `{ content, toolCalls }`. Nothing here reaches the network or the store.
  async function runStage(input) {
    const opts = isPlainObject(input) ? input : {};
    const stage = STAGES.includes(opts.stage) ? opts.stage : STAGES[0];
    const profile = isPlainObject(opts.profile) ? opts.profile : {};
    const call = opts.call;
    const signal = opts.signal;
    let currentDraft = isPlainObject(opts.draft) ? opts.draft : createDraft({ mode: 'create' });

    if (typeof call !== 'function') {
      return failedStageResult(
        currentDraft,
        '缺少 call 注入：runStage 需要 input.call(messages, options)。',
        [],
        '由调用方注入 API 适配器；本模块不直接访问网络。'
      );
    }

    const isReview = stage === 'review';
    const roundCap = isReview ? REVIEW_STAGE_ROUNDS : DEFAULT_STAGE_ROUNDS;
    const callCap = isReview ? REVIEW_STAGE_TOOL_CALLS : MAX_STAGE_TOOL_CALLS;
    const charCap = isReview ? REVIEW_STAGE_TOOL_CHARS : MAX_STAGE_TOOL_CHARS;
    // A missing window falls back to the default inside toolResultLimits.
    const singleCap = toolResultLimits(stage, opts.contextWindow).single;
    const maxRounds = DnD.clamp(DnD.intOr(opts.maxRounds, roundCap), 1, roundCap);

    const prompt = stagePrompt(stage, currentDraft, {
      feedback: opts.feedback,
      worldviewId: currentDraft.worldviewId || opts.worldviewId
    });
    // History is context, the brief is the instruction: the current user brief
    // (including feedback) must stay the last user message.
    const messages = [
      { role: 'system', content: prompt.system },
      ...historyMessages(opts.history),
      { role: 'user', content: prompt.user }
    ];
    const requestOptions = {
      tools: toolsFor(stage, { research: currentDraft.mode === 'research' }),
      maxTokens: stageMaxTokens(stage, profile.maxTokens),
      signal
    };

    let toolCallCount = 0;
    let toolCharCount = 0;
    let unproductiveTurns = 0;

    // Count and report one executed call. A payload above the single-result cap
    // is discarded before it can reach the message list or the draft.
    function noteTool(name, outcome) {
      const result = isPlainObject(outcome) && outcome.result !== undefined ? outcome.result : {};
      const payload = JSON.stringify(result);
      toolCallCount += 1;
      toolCharCount += payload.length;
      if (payload.length > singleCap) {
        const message = `单次工具结果 ${payload.length} 字符超过上限 ${singleCap} 字符，已丢弃该结果并停止本阶段。`;
        emitStageEvent(opts.onEvent, toolEvent(name, {
          ok: false,
          result: { ok: false, error: message, hint: SINGLE_RESULT_HINT },
          problems: [message],
          warnings: []
        }));
        return { payload: '', oversized: message };
      }
      if (outcome && outcome.ok && isPlainObject(outcome.draft)) currentDraft = outcome.draft;
      emitStageEvent(opts.onEvent, toolEvent(name, outcome));
      return { payload, oversized: '' };
    }

    function oversizedFailure(message) {
      return failedStageResult(currentDraft, message, [message], SINGLE_RESULT_HINT);
    }

    function badArgumentsOutcome(name) {
      return {
        ok: false,
        draft: currentDraft,
        result: {
          ok: false,
          error: `${name || '(空)'} 的工具参数不是有效 JSON 对象。`,
          code: 'bad_arguments',
          hint: 'arguments 必须是 JSON 对象字符串。'
        },
        problems: [`${name || '(空)'} 的工具参数不是有效 JSON 对象。`],
        warnings: []
      };
    }

    function callLimitFailure() {
      return failedStageResult(
        currentDraft,
        `工具调用超过上限 ${callCap} 次，已停止本阶段。`,
        [],
        '先读 summary 再分批写入，减少工具调用次数后重新运行。'
      );
    }

    function cumulativeFailure() {
      if (toolCharCount > charCap) {
        return failedStageResult(
          currentDraft,
          `工具结果累计超过 ${charCap} 字符上限，已停止本阶段。`,
          [],
          '减少单次读取量，用 scenario_read 的 limit/范围参数分批读取。'
        );
      }
      return null;
    }

    for (let round = 0; round < maxRounds; round += 1) {
      if (signal && signal.aborted) return abortedStageResult(currentDraft);

      let response;
      try {
        response = await call(messages, requestOptions);
      } catch (err) {
        if (
          (err && err.name === 'AbortError') ||
          (err && err.code === 'ABORT_ERR') ||
          (signal && signal.aborted)
        ) {
          return abortedStageResult(currentDraft);
        }
        const message = text(err && err.message ? err.message : err, 1000) || '模型调用失败。';
        return failedStageResult(
          currentDraft,
          message,
          [message],
          '检查供应商配置与网络后重试；已写入的工具结果仍保留在草稿中。'
        );
      }
      if (signal && signal.aborted) return abortedStageResult(currentDraft);

      const result = isPlainObject(response) ? response : {};
      const content = typeof result.content === 'string' ? result.content : '';
      const calls = asList(result.toolCalls);

      if (calls.length) {
        const echoed = calls.map((entry, index) => normalizeToolCall(entry, round, index));
        messages.push({ role: 'assistant', content, tool_calls: echoed });
        for (const entry of echoed) {
          // Check before executing: an over-budget call must not mutate the
          // returned draft.
          if (toolCallCount >= callCap) return callLimitFailure();
          const name = entry.function.name;
          const parsed = parseToolArguments(entry.function.arguments);
          const outcome = parsed.ok
            ? executeTool(name, parsed.value, currentDraft, stage)
            : badArgumentsOutcome(name);
          const noted = noteTool(name, outcome);
          if (noted.oversized) return oversizedFailure(noted.oversized);
          messages.push({ role: 'tool', tool_call_id: entry.id, content: noted.payload });
          const overCumulative = cumulativeFailure();
          if (overCumulative) return overCumulative;
          if (outcome && outcome.ok && isPlainObject(outcome.result) && outcome.result.ok && name === 'scenario_finish') {
            return { draft: currentDraft, aborted: false, result: outcome.result };
          }
        }
        // A tool round is productive even if it does not finish; it breaks the
        // consecutive no-tool streak that design 7.6 measures.
        unproductiveTurns = 0;
        continue;
      }

      // No tool calls: accept the stage payload directly. Stage 1 may ship a
      // full <scenario_json>; every other stage finishes from the current draft.
      let completed = null;
      let problems = [];
      let handledInline = false;
      if (stage === 'outline') {
        const parsedOutline = extractScenarioJson(content);
        if (parsedOutline) {
          handledInline = true;
          if (toolCallCount >= callCap) return callLimitFailure();
          const write = executeTool('scenario_write_outline', parsedOutline, currentDraft, stage);
          const wrote = noteTool('scenario_write_outline', write);
          if (wrote.oversized) return oversizedFailure(wrote.oversized);
          if (write.ok) {
            if (toolCallCount >= callCap) return callLimitFailure();
            const finish = executeTool('scenario_finish', {}, currentDraft, stage);
            const finished = noteTool('scenario_finish', finish);
            if (finished.oversized) return oversizedFailure(finished.oversized);
            if (finish.ok && finish.result && finish.result.ok) completed = finish.result;
            else problems = asList(finish.problems);
          } else {
            problems = asList(write.problems);
          }
        }
      }
      if (!handledInline) {
        if (toolCallCount >= callCap) return callLimitFailure();
        const finish = executeTool('scenario_finish', {}, currentDraft, stage);
        const finished = noteTool('scenario_finish', finish);
        if (finished.oversized) return oversizedFailure(finished.oversized);
        if (finish.ok && finish.result && finish.result.ok) completed = finish.result;
        else problems = asList(finish.problems);
      }
      const overCumulative = cumulativeFailure();
      if (overCumulative) return overCumulative;
      if (completed) return { draft: currentDraft, aborted: false, result: completed };

      messages.push({ role: 'assistant', content });
      if (handledInline) {
        // A parseable-but-invalid stage JSON breaks the silent streak and is a
        // content problem, so it gets the normal repair prompt.
        unproductiveTurns = 0;
      } else {
        unproductiveTurns += 1;
        // Two consecutive silent turns mean the model cannot drive the staged
        // tools at all (design 7.6), so a repair prompt would only burn rounds.
        if (unproductiveTurns >= MAX_UNPRODUCTIVE_TURNS) {
          return failedStageResult(
            currentDraft,
            NO_TOOL_SUPPORT_MESSAGE,
            problems,
            '换用支持 function calling 的模型，或直接使用快速生成。'
          );
        }
      }
      messages.push({ role: 'user', content: stageRepairPrompt(stage, problems) });
    }

    return failedStageResult(
      currentDraft,
      `已达到最大轮次 ${maxRounds}，阶段仍未完成。`,
      [],
      '模型可能持续调用工具却始终不 finish，或一直不调用工具；换用更可靠的 function calling 模型，补充 feedback 后重试。'
    );
  }

  /* ------------------------------------------------------------------ */
  /* Draft store                                                        */
  /* ------------------------------------------------------------------ */

  function createDraftStore(options) {
    const opts = isPlainObject(options) ? options : {};
    const storage = DnD.createLibraryStore({
      dbName: opts.dbName || DRAFT_STORE.dbName,
      dbVersion: opts.dbVersion || DRAFT_STORE.dbVersion,
      storeName: opts.storeName || DRAFT_STORE.storeName,
      lsKey: opts.lsKey || DRAFT_STORE.lsKey,
      lsFormat: opts.lsFormat || DRAFT_STORE.lsFormat,
      lsField: opts.lsField || DRAFT_STORE.lsField,
      version: DRAFT_STORE.version,
      label: opts.label || DRAFT_STORE.label
    });

    async function readDrafts() {
      const rows = await storage.readAll();
      return asList(rows).map(normalizeDraft);
    }

    async function list() {
      const drafts = await readDrafts();
      return drafts.sort((a, b) => {
        const updated = String(b.updatedAt).localeCompare(String(a.updatedAt));
        if (updated) return updated;
        return String(b.createdAt).localeCompare(String(a.createdAt));
      });
    }

    async function get(id) {
      const key = oneLine(id, 120);
      if (!key) return null;
      const drafts = await readDrafts();
      return drafts.find((draft) => draft.id === key) || null;
    }

    async function save(draft) {
      const normalized = normalizeDraft(draft);
      normalized.updatedAt = DnD.nowIso();
      const drafts = await readDrafts();
      const index = drafts.findIndex((entry) => entry.id === normalized.id);
      if (index >= 0) drafts[index] = normalized;
      else drafts.push(normalized);
      await storage.writeAll(drafts);
      return normalized;
    }

    async function remove(id) {
      const key = oneLine(id, 120);
      if (!key) return false;
      const drafts = await readDrafts();
      const kept = drafts.filter((draft) => draft.id !== key);
      if (kept.length === drafts.length) return false;
      await storage.writeAll(kept);
      return true;
    }

    function info() {
      return {
        storage: storage.isFallback() ? 'localStorage' : 'indexedDB',
        warning: storage.warning()
      };
    }

    return { list, get, save, remove, info };
  }

  DnD.ScenarioWorkflow = {
    VERSION,
    STAGES,
    STAGE_LABELS,
    DEFAULT_CONTEXT_WINDOW,
    MAX_CONTEXT_WINDOW,
    MIN_CONTEXT_WINDOW,
    MAX_CHAT_PER_STAGE,
    MAX_VERSIONS_PER_STAGE,
    MAX_AUDIT,
    resolveContextWindow,
    stageMaxTokens,
    toolResultLimits,
    createDraft,
    normalizeDraft,
    draftFromScenario,
    createDraftStore,
    normalizeOutline,
    normalizeWorld,
    normalizeDetails,
    normalizeStats,
    seedStage2,
    validateStage,
    validateDraft,
    assembleScenario,
    buildSummary,
    stagePrompt,
    toolsFor,
    executeTool,
    runStage
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
