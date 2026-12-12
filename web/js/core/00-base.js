// Slice: IIFE 开头、版本与全部常量表. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
/*
 * DnD Open Table — core engine
 * MIT License. No dependencies. Runs in a browser or in Node's vm for tests.
 *
 * This file is deliberately UI-free: dice, campaign state, character math,
 * DM tools, prompt builders, save/export, and a small safe Markdown renderer.
 */
(function (global) {
  'use strict';

  const DnD = global.DnD || (global.DnD = {});

  const APP_NAME = 'DnD Open Table';
  const VERSION = '0.36.0';
  const FORMAT_GAME = 'dnd-open-game';
  const FORMAT_SAVE = 'dnd-open-save';

  // Built-in ruleset packs are injected from library/rulesets/<id>/ by
  // tools/rulesets.mjs at build time and in the test harness. The default
  // pack supplies the legacy 5e constants below; new code should resolve the
  // active pack through DnD.Ruleset instead of assuming these are universal.
  const BUILTIN_RULESETS = __BUILTIN_RULESETS__;
  const DEFAULT_RULESET = BUILTIN_RULESETS.find((pack) => pack.id === 'dnd5e') || BUILTIN_RULESETS[0];
  if (!DEFAULT_RULESET) throw new Error('core requires at least one built-in ruleset');

  // Built-in world packs are injected from library/worlds/<id>/ by
  // tools/worlds.mjs at build time and in the test harness. `duanji` is the
  // default; `blackmarsh` is an optional CC BY 4.0 adaptation.
  const BUILTIN_WORLDS = __BUILTIN_WORLDS__;
  const DEFAULT_WORLD = BUILTIN_WORLDS.find((pack) => pack.id === 'duanji') || BUILTIN_WORLDS[0];
  if (!DEFAULT_WORLD) throw new Error('core requires at least one built-in world');

  const ABILITY_KEYS = DEFAULT_RULESET.attributes.map((attr) => attr.key);
  const ABILITY_LABELS = Object.fromEntries(
    DEFAULT_RULESET.attributes.map((attr) => [attr.key, attr.label || String(attr.key).toUpperCase()])
  );
  const ABILITY_ZH = Object.fromEntries(
    DEFAULT_RULESET.attributes.map((attr) => [attr.key, attr.zh || attr.label || attr.key])
  );
  const SKILL_ABILITIES = { ...(DEFAULT_RULESET.skills || {}) };
  const SKILLS = Object.keys(SKILL_ABILITIES);
  const CLASS_HIT_DICE = { ...(DEFAULT_RULESET.hitDice || {}) };
  const XP_THRESHOLDS = Array.isArray(DEFAULT_RULESET.progression?.xpThresholds)
    ? DEFAULT_RULESET.progression.xpThresholds.slice()
    : [0];
  const XP_SCOPES = ['party', 'participants', 'ids'];
  const CONTROLLER_LABELS = { human: '人类玩家', ai: 'AI 玩家', dm: 'DM 同伴' };
  const MAX_INVENTORY_ITEMS = 100;
  const MAX_ITEM_QUANTITY = 9999;
  const MAX_ITEM_TAGS = 8;
  const MAX_ITEM_NAME = 120;
  const MAX_ITEM_DESCRIPTION = 1200;
  const ITEM_SLOTS = Array.isArray(DEFAULT_RULESET.inventory?.slots)
    ? DEFAULT_RULESET.inventory.slots.slice()
    : ['weapon', 'armor', 'shield', 'accessory'];
  const ITEM_SLOT_LABELS = { ...(DEFAULT_RULESET.inventory?.slotLabels || {}) };
  const MAX_ITEM_UPDATES = 20;
  const MAX_UPDATE_TEXT = 600;
  const MAX_ITEM_EFFECTS = 12;
  const MAX_ITEM_WEAPON_PROPERTIES = 10;
  const MAX_ITEM_EFFECT_TEXT = 120;
  const MAX_ITEM_EFFECT_NOTE = 200;
  const EQUIPMENT_SOURCES = ['dm', 'scenario', 'legacy'];
  const EQUIPMENT_EFFECT_KINDS = ['attack', 'damage', 'ac', 'save', 'check', 'initiative', 'speed', 'hp', 'other'];
  const MAX_BOOKS = 200;
  const MAX_BOOK_DISCOVERIES = 20;
  const MAX_BOOK_RESULTS = 50;
  const MAX_READING_NOTES = 2000;
  const BOOK_CHECK_SCOPES = ['group', 'each'];
  const BOOK_CHECK_TIMINGS = ['start', 'completion'];
  const LANGUAGE_ALIASES = {
    '通用语': 'common',
    '精灵语': 'elvish',
    '矮人语': 'dwarvish',
    '龙语': 'draconic',
    '炼狱语': 'infernal',
    '天界语': 'celestial',
    '地底通用语': 'undercommon',
    '深渊语': 'abyssal',
    '木族语': 'sylvan',
    '兽人语': 'orc',
    '巨人语': 'giant',
    '哥布林语': 'goblin',
    '半身人语': 'halfling',
    '侏儒语': 'gnomish',
    '深潜语': 'deep-speech'
  };
  const UPDATE_KINDS = ['inferred', 'confirmed', 'rumor', 'correction', 'other'];
  const UPDATE_KIND_LABELS = {
    inferred: '推断',
    confirmed: '确认',
    rumor: '传闻',
    correction: '更正',
    other: '补充'
  };
  const QUEST_STATUSES = ['offered', 'active', 'completed', 'failed', 'abandoned', 'declined'];
  const QUEST_CATEGORIES = ['main', 'side'];
  const QUEST_CATEGORY_LABELS = { main: '主线', side: '支线' };
  const QUEST_STAGE_STATUSES = ['pending', 'active', 'done', 'failed'];
  const QUEST_STAGE_LABELS = { pending: '待办', active: '进行中', done: '完成', failed: '失败' };
  const QUEST_STATUS_LABELS = {
    offered: '待决定',
    active: '进行中',
    completed: '已完成',
    failed: '已失败',
    abandoned: '已放弃',
    declined: '已拒绝'
  };
  const QUEST_EVENT_LABELS = {
    created: '新任务',
    offered: '任务委托',
    accepted: '已接受任务',
    declined: '已拒绝任务',
    stage_done: '子目标完成',
    stage_failed: '子目标失败',
    stage_added: '新子目标',
    completed: '任务完成',
    failed: '任务失败',
    abandoned: '任务已放弃',
    shared: '任务已共享',
    merged: '任务同步',
    contact_merged: '任务已更新'
  };
  const CONTACT_KINDS = ['courier', 'signal', 'telepathy', 'device', 'rendezvous', 'rumor'];
  const CONTACT_KIND_LABELS = {
    courier: '信使',
    signal: '喊话/信号',
    telepathy: '心灵感应',
    device: '法器',
    rendezvous: '死信箱',
    rumor: '传闻'
  };
  const CONTACT_DIRECTIONS = ['one_way', 'both'];
  const CONTACT_MODES = ['instant', 'travel', 'rendezvous'];
  const CONTACT_PRIVACY = ['private', 'observed', 'public'];
  const CONTACT_FIDELITY = ['exact', 'distorted', 'summary'];
  const CONTACT_RECEIPTS = ['none', 'failure', 'delivery'];
  const CONTACT_STATUSES = ['open', 'blocked', 'closed'];
  const DISPATCH_STATUSES = ['queued', 'waiting', 'delivered', 'resolved', 'blocked', 'lost', 'intercepted', 'returned'];
  const DISPATCH_CONFIRMATIONS = ['pending', 'accepted', 'declined', 'unmatched', 'superseded'];
  const MEMORY_KINDS = ['observation', 'relationship', 'promise', 'clue', 'goal', 'emotion', 'summary', 'intent'];
  const MEMORY_KIND_LABELS = {
    observation: '观察',
    relationship: '关系',
    promise: '承诺',
    clue: '线索',
    goal: '目标',
    emotion: '情绪',
    summary: '摘要',
    intent: '意图'
  };
  const MEMORY_CONFIDENCE = ['certain', 'likely', 'rumor'];
  const MEMORY_CONFIDENCE_LABELS = { certain: '确定', likely: '可能', rumor: '传闻' };
  const MAX_MEMORIES_PER_CHARACTER = 200;
  const MAX_MEMORY_TEXT = 800;
  const MEMORY_COMPACT_THRESHOLD = 80;
  const MEMORY_COMPACT_KEEP = 40;
  const MAX_THREAD_PENDING = 20;
  const MAX_PLANS = 64;
  const MAX_LINKS = 24;
  const MAX_DISPATCHES = 200;
  const MAX_DISPATCH_BODY = 2000;
  const MAX_DISPATCH_QUESTS = 8;
  const MAX_SIDE_SCHEDULER_STEPS = 32;
  const MAX_SIDE_LEAD_MINUTES = 60;
  const MAX_SIDE_TICK_MINUTES = 60;
  const PROMPT_CACHE_MARKER = '\n<!-- DND-CACHE-BREAK -->\n';
  const DEFAULT_CONTENT_BRIEF_CHARS = 9000;
  const DEFAULT_CONTEXT_BUDGET_TOKENS = 100000;
  const TIME_OF_DAY_LABELS = {
    dawn: '黎明',
    morning: '上午',
    midday: '正午',
    afternoon: '下午',
    dusk: '黄昏',
    evening: '傍晚',
    night: '夜晚',
    midnight: '午夜'
  };
  const TIME_OF_DAY_MINUTES = {
    midnight: 0,
    dawn: 360,
    morning: 480,
    midday: 720,
    afternoon: 840,
    dusk: 1080,
    evening: 1200,
    night: 1320
  };
  const WORLD_LOG_KINDS = ['scene', 'decision', 'combat', 'travel', 'npc', 'discovery', 'world', 'clock', 'tick', 'time-skip', 'other'];
  const MAX_WORLD_LOG = 1000;
  const MAX_WORLD_EVENTS = 200;
  const MAX_WORLD_BRIEF = 4000;
  const MAX_WORLD_TURNS = 100;
  const MAX_TIME_SKIPS = 50;
  const LONG_SKIP_MINUTES = 1440;
  const SURVIVAL_MAX = 100;
  const SURVIVAL_RATE_PER_HOUR = 2;
  const SURVIVAL_LOW_THRESHOLD = 25;
  const SURVIVAL_SHORT_REST_PER_HOUR = 10;
  const SURVIVAL_LONG_REST_ENERGY = 100;
  const WAIT_INTERRUPT_GRACE_MINUTES = 30;
  const MAX_PAUSED_WAITS = 24;
  const TRAVEL_LEG_MINUTES = 120;
  const TRAVEL_LEG_MIN = 30;
  const TRAVEL_LEG_MAX = 240;
  const TRAVEL_MIN_DURATION = 30;
  const TRAVEL_MAX_DURATION = 43200;
  const TRAVEL_DEFAULT_ENCOUNTER_CHANCE = 20;
  const TRAVEL_DECISION_MINUTES = 360;
  const TRAVEL_DECISION_MIN = 60;
  const TRAVEL_DECISION_MAX = 720;
  const TRAVEL_NIGHT_START_MINUTE = 1200;
  const MAX_JOURNEYS = 8;
  const MAX_JOURNEY_RECORDS = 24;
  const MAX_JOURNEY_EVENTS = 20;
  const MAX_TRAVEL_CHECKPOINT_RESPONSES = 24;
  const WORLD_FS_VERSION = 1;
  const WORLD_KINDS = ['location', 'route', 'map', 'npc', 'faction', 'book', 'lore', 'quest', 'event', 'brief', 'note', 'handout', 'session', 'item'];
  const WORLD_KIND_PREFIX = {
    location: 'world/locations/',
    route: 'world/routes/',
    map: 'world/maps/',
    npc: 'world/npcs/',
    faction: 'world/factions/',
    book: 'world/books/',
    lore: 'world/lore/',
    quest: 'world/quests/',
    event: 'world/events/',
    brief: 'world/briefs/',
    note: 'world/notes/',
    handout: 'world/handouts/',
    session: 'world/sessions/',
    item: 'world/items/'
  };
  const MAX_WORLD_FILE_CHARS = 50000;
  const MAX_WORLD_SUMMARY_CHARS = 500;
  const MAX_WORLD_TITLE_CHARS = 160;
  const MAX_WORLD_TAGS = 12;
  const MAX_WORLD_ALIASES = 20;
  const MAX_WORLD_LINKS = 20;
  const MAX_WORLD_FILES_ACTIVE = 2000;
  const MAX_WORLD_FILES_ARCHIVED = 3000;
  const MAX_WORLD_FILES_TOTAL = 5000;
  const MAX_WORLD_RECENT = 100;
  const MAX_WORLD_READ_LINES = 4000;
  const DEFAULT_WORLD_READ_LINES = 2000;
  const DEFAULT_WORLD_MANIFEST_CHARS = 4000;
  const DEFAULT_WORLD_WORKING_SET_CHARS = 3000;
  const DEFAULT_SESSION_TAIL_CHARS = 1500;
  const SESSION_LOOT_INDEX_MAX = 6;
  const SESSION_LOOT_INDEX_CHARS = 900;
  const WORLD_SCOPES = ['global', 'thread'];
  const WORLD_VISIBILITIES = ['dm', 'players'];
