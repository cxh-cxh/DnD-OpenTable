/*
 * DnD Open Table — standalone character cards.
 * MIT License. No dependencies.
 *
 * A character card is a complete, self-contained D&D 5e player character.
 * Character cards are deliberately decoupled from scenarios: a card never
 * references a campaign or a DM secret, and any card can be used in any
 * scenario. Scenario influence is recorded only as inspiration metadata.
 *
 * Storage:
 *   - user cards live in IndexedDB (localStorage fallback) in browser mode,
 *     or in library/characters/*.json when served by server.mjs
 *   - exported cards are plain JSON with a wrapper:
 *     { format: 'dnd-open-character', version: 1, character: {...} }
 *
 * The character expert agent writes, checks and revises these cards. It never
 * receives API configuration, keys, campaign state, or DM-only scenario files.
 */
(function (global) {
  'use strict';

  const DnD = global.DnD || (global.DnD = {});

  const FORMAT = 'dnd-open-character';
  const LIBRARY_FORMAT = 'dnd-open-character-library';
  const VERSION = 1;
  const DB_NAME = 'dnd-open-characters';
  const DB_VERSION = 1;
  const STORE = 'characters';
  const LS_KEY = 'dnd-open.characters.v1';
  const FILE_KIND = 'characters';
  const FILE_ROOT = 'library/characters';
  const MODES = ['free', 'scenario', 'manual', 'import'];
  const MODE_LABELS = {
    free: '自由模式',
    scenario: '剧情模式',
    manual: '手填',
    import: '导入'
  };
  const ORIGIN_KINDS = ['agent', 'manual', 'import', 'campaign', 'duplicate'];
  const MAX_TEXT = 12000;
  const MAX_PLAYER_FILES = 24000;

  const state = {
    initialized: false,
    storage: 'none',
    warning: '',
    user: [],
    fileMode: false,
    readOnly: false,
    fileRoot: '',
    fileBackend: null,
    warnings: [],
    truncated: false
  };

  /* ------------------------------------------------------------------ */
  /* Helpers                                                            */
  /* ------------------------------------------------------------------ */

  const str = DnD.str;
  const oneLine = DnD.oneLine;
  const uniqueStrings = DnD.uniqueStrings;
  const isObject = DnD.isPlainObject;

  const SECRET_KEY = /^(api[-_]?key|authorization|extraheaders|headers|password|secret|accesstoken|refreshtoken|token)$/i;
  const UNSAFE_KEY = /^(__proto__|prototype|constructor)$/i;

  function scrub(value, depth) {
    if (depth > 8 || value == null) return value;
    if (Array.isArray(value)) return value.map((item) => scrub(item, depth + 1));
    if (!isObject(value)) return value;
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (UNSAFE_KEY.test(key) || SECRET_KEY.test(key)) continue;
      out[key] = scrub(item, depth + 1);
    }
    return out;
  }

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

  function characterId(value) {
    const stable = stableId(value);
    if (stable) return stable;
    const slug = DnD.slugify(str(value, 120));
    if (!slug) return `character-${Date.now().toString(36)}`;
    return RESERVED_IDS.has(slug.toLowerCase()) ? `id-${slug}` : slug;
  }

  function withSuffix(base, suffix) {
    return `${base.slice(0, Math.max(1, MAX_ID - suffix.length))}${suffix}`;
  }

  function uniqueId(base, taken) {
    const used = new Set(taken || []);
    const id = characterId(base);
    if (!used.has(id)) return id;
    for (let i = 2; i < 1000; i++) {
      const next = withSuffix(id, `-${i}`);
      if (!used.has(next)) return next;
    }
    return withSuffix(id, `-${Date.now().toString(36)}`);
  }

  function safeMode(value) {
    return MODES.includes(value) ? value : 'manual';
  }

  function safeOrdered(value) {
    return ['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(String(value).toLowerCase())
      ? String(value).toLowerCase()
      : '';
  }

  function normalizeOrigin(raw) {
    const o = isObject(raw) ? raw : {};
    return {
      kind: ORIGIN_KINDS.includes(o.kind) ? o.kind : 'manual',
      model: oneLine(o.model, 160),
      providerId: oneLine(o.providerId, 120),
      notes: str(o.notes, 1200),
      createdAt: oneLine(o.createdAt, 40)
    };
  }

  function normalizeCardMeta(raw, fallbackMode) {
    const m = isObject(raw) ? raw : {};
    let mode = safeMode(m.mode || fallbackMode || 'manual');
    const scenarioId = oneLine(m.scenarioId, 120);
    const scenarioTitle = oneLine(m.scenarioTitle || m.scenario, 160);
    if (mode === 'scenario' && !scenarioId && !scenarioTitle) mode = 'free';
    return {
      mode,
      concept: str(m.concept, 1600),
      tags: uniqueStrings(m.tags, 12, 40),
      scenarioId,
      scenarioTitle,
      scenarioLevel: oneLine(m.scenarioLevel, 40),
      origin: normalizeOrigin(m.origin)
    };
  }

  function normalizeAttack(raw) {
    if (typeof raw === 'string') {
      return { name: oneLine(raw, 120) || 'Attack', bonus: 0, damage: '', notes: '', range: '' };
    }
    const a = isObject(raw) ? raw : {};
    return {
      name: oneLine(a.name, 120) || 'Attack',
      bonus: DnD.intOr(a.bonus, 0),
      damage: oneLine(a.damage, 120),
      notes: str(a.notes, 500),
      range: oneLine(a.range, 100)
    };
  }

  function normalizeStringList(list, maxItems, maxLen) {
    const out = [];
    for (const raw of Array.isArray(list) ? list : []) {
      const value = str(raw, maxLen);
      if (value) out.push(value);
      if (out.length >= maxItems) break;
    }
    return out;
  }

  function normalizeSpellSlots(raw) {
    const out = {};
    for (const [level, value] of Object.entries(isObject(raw) ? raw : {})) {
      const key = String(level).replace(/[^0-9]/g, '');
      if (!key || Number(key) < 1 || Number(key) > 9) continue;
      const n = DnD.clamp(DnD.intOr(value, 0), 0, 20);
      if (n > 0) out[key] = n;
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Normalization / validation                                         */
  /* ------------------------------------------------------------------ */

  function sourceOf(raw) {
    if (isObject(raw) && isObject(raw.character)) return raw.character;
    return isObject(raw) ? raw : {};
  }

  function normalize(raw) {
    const src = scrub(sourceOf(raw));
    const wrapper = scrub(isObject(raw) ? raw : {});
    const id = characterId(src.id || wrapper.id || src.name);
    const name = oneLine(src.name || wrapper.name, 80);
    const sourceHp = isObject(src.combat?.hp) && (src.combat.hp.max != null || src.combat.hp.current != null);
    const sourceAc = isObject(src.combat) && src.combat.ac != null;
    const sourceHitDice = isObject(src.combat?.hitDice) && src.combat.hitDice.total;
    const core = DnD.normalizeCharacter({
      ...src,
      id,
      name: name || '未命名角色'
    });

    core.id = id;
    core.name = name || '未命名角色';
    core.race = oneLine(core.race, 60) || 'Human';
    core.class = oneLine(core.class, 60) || 'Adventurer';
    core.subclass = oneLine(core.subclass, 80);
    core.level = DnD.clamp(DnD.intOr(core.level, 1), 1, 20);
    core.background = oneLine(core.background, 120) || '通用';
    core.alignment = oneLine(core.alignment, 60);
    core.player = '';

    for (const key of DnD.ABILITY_KEYS) {
      core.abilities[key] = DnD.clamp(DnD.intOr(core.abilities[key], 10), 1, 30);
    }
    core.proficiency.bonus = DnD.proficiencyBonus(core.level);
    core.proficiency.saves = uniqueStrings(core.proficiency.saves, 6, 12)
      .map((s) => safeOrdered(s))
      .filter(Boolean);
    core.proficiency.skills = uniqueStrings(core.proficiency.skills, 24, 40)
      .map((s) => s.toLowerCase())
      .filter((s) => DnD.SKILLS.includes(s));
    core.proficiency.expertise = uniqueStrings(core.proficiency.expertise, 24, 40)
      .map((s) => s.toLowerCase())
      .filter((s) => core.proficiency.skills.includes(s));
    core.proficiency.tools = uniqueStrings(core.proficiency.tools, 20, 60);
    core.proficiency.languages = uniqueStrings(core.proficiency.languages, 20, 40);
    if (!core.proficiency.languages.length) core.proficiency.languages = ['Common'];

    const hitDie = DnD.CLASS_HIT_DICE[String(core.class).toLowerCase()] || 8;
    const conMod = DnD.abilityMod(core.abilities.con);
    if (!sourceHp) {
      const first = Math.max(1, hitDie + conMod);
      const max = core.level === 1 ? first : first + (core.level - 1) * (Math.floor(hitDie / 2) + 1 + conMod);
      core.combat.hp = { current: max, max, temp: 0 };
    }
    core.combat.ac = DnD.clamp(DnD.intOr(core.combat.ac, 10 + DnD.abilityMod(core.abilities.dex)), 1, 40);
    if (!sourceAc) core.combat.ac = DnD.clamp(10 + DnD.abilityMod(core.abilities.dex), 1, 40);
    core.combat.speed = DnD.clamp(DnD.intOr(core.combat.speed, 30), 0, 200);
    core.combat.initiative = DnD.abilityMod(core.abilities.dex);
    core.combat.hp.max = Math.max(1, DnD.intOr(core.combat.hp.max, 1));
    core.combat.hp.current = DnD.clamp(DnD.intOr(core.combat.hp.current, core.combat.hp.max), 0, core.combat.hp.max);
    core.combat.hp.temp = Math.max(0, DnD.intOr(core.combat.hp.temp, 0));
    core.combat.hitDice.total = oneLine(sourceHitDice || core.combat.hitDice.total, 30) || `${core.level}d${hitDie}`;
    if (!sourceHitDice) core.combat.hitDice = { total: `${core.level}d${hitDie}`, remaining: core.level };
    core.combat.hitDice.remaining = DnD.clamp(DnD.intOr(core.combat.hitDice.remaining, core.level), 0, core.level);
    core.combat.conditions = uniqueStrings(core.combat.conditions, 24, 80);
    core.combat.exhaustion = DnD.clamp(DnD.intOr(core.combat.exhaustion, 0), 0, 6);

    core.attacks = (Array.isArray(core.attacks) ? core.attacks : []).slice(0, 24).map(normalizeAttack);
    core.inventory = DnD.normalizeInventory(core.inventory, core.equipment);
    core.equipment = core.inventory.map((item) => item.name);
    core.features = normalizeStringList(core.features, 80, 600);
    core.notes = str(core.notes, MAX_TEXT);
    core.personality = {
      traits: str(core.personality?.traits, 2000),
      ideals: str(core.personality?.ideals, 2000),
      bonds: str(core.personality?.bonds, 2000),
      flaws: str(core.personality?.flaws, 2000)
    };

    const spellAbility = safeOrdered(core.spells?.ability);
    core.spells = {
      ability: spellAbility,
      saveDC: spellAbility ? 8 + core.proficiency.bonus + DnD.abilityMod(core.abilities[spellAbility]) : DnD.intOr(core.spells?.saveDC, 0),
      attackBonus: spellAbility ? core.proficiency.bonus + DnD.abilityMod(core.abilities[spellAbility]) : DnD.intOr(core.spells?.attackBonus, 0),
      cantrips: normalizeStringList(core.spells?.cantrips, 40, 120),
      known: normalizeStringList(core.spells?.known, 80, 120),
      slots: normalizeSpellSlots(core.spells?.slots)
    };

    core.currency = {
      cp: Math.max(0, DnD.intOr(core.currency?.cp, 0)),
      sp: Math.max(0, DnD.intOr(core.currency?.sp, 0)),
      ep: Math.max(0, DnD.intOr(core.currency?.ep, 0)),
      gp: Math.max(0, DnD.intOr(core.currency?.gp, 0)),
      pp: Math.max(0, DnD.intOr(core.currency?.pp, 0))
    };
    core.xp = Math.max(0, DnD.intOr(core.xp, 0));
    core.inspiration = !!core.inspiration;
    core.senses = {
      passivePerception: 10 + DnD.characterSkillBonus(core, 'perception'),
      passiveInsight: 10 + DnD.characterSkillBonus(core, 'insight'),
      darkvision: DnD.clamp(DnD.intOr(core.senses?.darkvision, 0), 0, 240)
    };
    core.createdAt = oneLine(core.createdAt || wrapper.createdAt, 40) || DnD.nowIso();
    core.updatedAt = oneLine(core.updatedAt || wrapper.updatedAt, 40) || DnD.nowIso();

    const metaSource = wrapper.card || wrapper.meta || {};
    const fallbackMode = wrapper.format === FORMAT ? undefined : (src.mode || 'manual');
    const card = normalizeCardMeta(metaSource, fallbackMode);
    if (card.mode === 'scenario' && !card.scenarioTitle) card.scenarioTitle = oneLine(src.scenarioTitle, 160);

    return {
      ...core,
      format: FORMAT,
      version: VERSION,
      card
    };
  }

  function validate(raw) {
    const src = sourceOf(raw);
    const character = normalize(raw);
    const problems = [];
    const warnings = [];

    if (!oneLine(src.name, 80) || character.name === '未命名角色') {
      problems.push('缺少角色名（name）。');
    }
    if (!oneLine(src.race, 60)) problems.push('缺少种族（race）。');
    if (!oneLine(src.class || src.klass, 60)) problems.push('缺少职业（class）。');
    if (!isObject(src.abilities)) {
      problems.push('缺少六项属性（abilities）。');
    } else {
      for (const key of DnD.ABILITY_KEYS) {
        const n = DnD.intOr(src.abilities[key], NaN);
        if (!Number.isFinite(n) || n < 1 || n > 30) {
          problems.push(`属性 ${key.toUpperCase()} 必须是 1–30 的整数。`);
        }
      }
    }
    const rawLevel = src.level;
    if (rawLevel !== undefined && (DnD.intOr(rawLevel, 0) < 1 || DnD.intOr(rawLevel, 0) > 20)) {
      problems.push('等级（level）必须在 1–20 之间。');
    }
    if (!Number.isFinite(Number(character.combat.hp.max)) || character.combat.hp.max < 1) {
      problems.push('生命值上限（combat.hp.max）必须大于 0。');
    }
    if (!character.proficiency.skills.length) warnings.push('还没有选择技能熟练。');
    if (!character.proficiency.saves.length) warnings.push('还没有选择豁免熟练。');
    if (!character.attacks.length) warnings.push('还没有写攻击或常用动作。');
    if (!character.features.length) warnings.push('还没有写职业/种族特性。');
    if (!character.personality.traits && !character.personality.ideals && !character.personality.bonds && !character.personality.flaws) {
      warnings.push('还没有写性格（特质/理想/羁绊/缺陷）。');
    }

    return { ok: problems.length === 0, problems, warnings, character };
  }

  /* ------------------------------------------------------------------ */
  /* JSON parsing                                                       */
  /* ------------------------------------------------------------------ */

  const extractTag = DnD.extractTag;

  function parseObject(text) {
    return DnD.parseJsonObject(text, '没有找到合法的角色 JSON。');
  }

  function parseJson(text) {
    const body = extractTag(text, 'character_json') || text;
    const data = parseObject(body);
    if (!oneLine(data.name, 80)) throw new Error('角色 JSON 缺少 name 字段。');
    return normalize(data);
  }

  function safeDraft(raw) {
    if (!isObject(raw)) return null;
    const src = isObject(raw.character) ? raw.character : raw;
    const out = {};
    for (const key of [
      'name', 'race', 'class', 'klass', 'subclass', 'level', 'background', 'alignment',
      'concept', 'abilities', 'proficiency', 'combat', 'attacks', 'inventory', 'equipment', 'features',
      'spells', 'currency', 'xp', 'inspiration', 'personality', 'notes'
    ]) {
      if (src[key] === undefined || src[key] === null) continue;
      out[key] = typeof src[key] === 'string' ? str(src[key], 4000) : DnD.deepClone(src[key]);
    }
    if (isObject(raw.card)) out.card = DnD.deepClone(raw.card);
    return out;
  }

  function parseTurn(text) {
    const turnText = extractTag(text, 'character_turn');
    if (!turnText) {
      if (extractTag(text, 'character_json')) {
        return {
          final: true,
          character: parseJson(text),
          message: '',
          options: [],
          draft: null,
          done: true
        };
      }
      throw new Error('模型没有输出 <character_turn> 或 <character_json>。');
    }
    const data = parseObject(turnText);
    const options = (Array.isArray(data.options) ? data.options : [])
      .map((option) => {
        if (typeof option === 'string') return { label: oneLine(option, 120), value: str(option, 500) };
        const o = isObject(option) ? option : {};
        const label = oneLine(o.label || o.name, 120);
        return {
          label,
          value: str(o.value || o.label || o.name, 500),
          hint: oneLine(o.hint || o.detail, 200)
        };
      })
      .filter((o) => o.label)
      .slice(0, 6);
    const turn = {
      final: false,
      character: null,
      message: str(data.message || data.question, 4000),
      options,
      draft: safeDraft(data.draft),
      done: !!data.done
    };
    if (isObject(data.character)) {
      turn.character = normalize(data.character);
      turn.final = true;
    }
    return turn;
  }

  function parseReview(text) {
    const block = extractTag(text, 'character_review');
    if (block) return str(block, 6000);
    const plain = String(text || '')
      .replace(/<character_json>[\s\S]*?<\/character_json>/i, '')
      .replace(/```[\s\S]*?```/g, '')
      .trim();
    return str(plain, 6000);
  }

  /* ------------------------------------------------------------------ */
  /* Storage                                                            */
  /* ------------------------------------------------------------------ */

  const library = DnD.createLibraryStore({
    dbName: DB_NAME,
    dbVersion: DB_VERSION,
    storeName: STORE,
    lsKey: LS_KEY,
    lsFormat: LIBRARY_FORMAT,
    lsField: 'characters',
    version: VERSION,
    label: '角色库'
  });

  async function readUser() {
    return (await library.readAll()).map(normalize);
  }

  async function writeUser(list) {
    const clean = list.map((c) => ({ ...normalize(c), updatedAt: DnD.nowIso() }));
    await library.writeAll(clean);
    state.storage = library.isFallback() ? 'localStorage' : 'indexedDB';
    const warning = library.warning();
    if (warning) state.warning = warning;
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* File-backed library (server mode)                                  */
  /* ------------------------------------------------------------------ */

  // Server mode keeps `library/characters/*.json` as the only truth. Browser
  // mode (no ApiConfig / no file adapter, e.g. opening dist/index.html
  // directly) keeps using IndexedDB exactly as before.
  function fileLibrary() {
    const mode = DnD.ApiConfig?.info?.().mode;
    if (mode !== 'server' || !DnD.FileLibrary) return null;
    return DnD.FileLibrary.create(FILE_KIND);
  }

  // Only `updatedAt` counts; a missing/invalid stamp is 0 so an existing file
  // always wins over an untimestamped legacy record.
  function stamp(item) {
    return Date.parse(item?.updatedAt || '') || 0;
  }

  function addWarning(file, error) {
    if (!state.warnings.some((w) => w && w.file === file && w.error === error)) {
      state.warnings.push({ file, error });
    }
  }

  // Filename stem is the canonical id; the wrapper's inner id may be stale
  // after an external rename.
  function normalizeFileItems(items) {
    const out = [];
    for (const entry of Array.isArray(items) ? items : []) {
      if (!entry || typeof entry.id !== 'string' || !entry.id) continue;
      const inner = entry.item && typeof entry.item === 'object' ? entry.item : null;
      if (inner && typeof inner.id === 'string' && inner.id !== entry.id) {
        addWarning(`${entry.id}.json`, 'internal id differs from filename');
      }
      const item = inner ? { ...inner, id: entry.id } : { id: entry.id };
      out.push(normalize(item));
    }
    return out;
  }

  function fileUnavailable(e) {
    state.user = [];
    state.storage = 'files (unavailable)';
    state.fileMode = true;
    state.readOnly = true;
    state.warning = `本地文件库不可用，库暂时只读：${e?.message || e}；修复后点“刷新文件库”`;
    state.warnings = [];
    state.truncated = false;
  }

  // Loads files; on the first run (no `.initialized` marker) it also merges
  // the legacy IndexedDB library in. Reused by init() and reload() so a failed
  // migration is retried instead of being masked by a bare re-list.
  async function loadFileLibrary() {
    const backend = state.fileBackend;
    let meta;
    try {
      meta = await backend.list();
    } catch (e) {
      fileUnavailable(e);
      return false;
    }
    state.warnings = Array.isArray(meta.warnings) ? meta.warnings.slice() : [];
    state.truncated = !!meta.truncated;

    // A truncated list means some files were not returned; migrating now could
    // overwrite files we never saw, so stay read-only until the library is split.
    if (!meta.initialized && state.truncated) {
      fileUnavailable(new Error('文件库超过 500 项，列表已截断，无法安全迁移；请先拆分或归档 library/'));
      return false;
    }

    const files = new Map();
    for (const entry of Array.isArray(meta.items) ? meta.items : []) {
      if (!entry || typeof entry.id !== 'string' || !entry.id) continue;
      files.set(entry.id, entry.item);
    }

    if (!meta.initialized) {
      let legacyRaw;
      try {
        // Compare the raw legacy `updatedAt`; normalize() would fill a missing
        // timestamp with now and make an untimestamped record look newest.
        legacyRaw = await library.readAll();
      } catch (e) {
        fileUnavailable(e);
        return false;
      }
      try {
        for (const raw of legacyRaw) {
          const local = normalize(raw);
          const id = local.id;
          if (!id) continue;
          // A hand-authored file without a usable timestamp is authoritative.
          // Only replace it when both stamps are valid and local is newer.
          const fileStamp = stamp(files.get(id));
          const localStamp = stamp(raw);
          if (files.has(id) && !(localStamp > 0 && fileStamp > 0 && localStamp > fileStamp)) continue;
          await backend.put(local);
          files.set(id, local);
        }
        // Only a completed migration creates the marker; a failure above
        // leaves it absent so the next reload retries idempotently.
        await backend.init();
      } catch (e) {
        fileUnavailable(e);
        return false;
      }
    }

    const merged = [...files].map(([id, item]) => ({ id, item }));
    let items = merged;
    if (!meta.initialized) {
      try {
        const after = await backend.list();
        state.warnings = Array.isArray(after.warnings) ? after.warnings.slice() : state.warnings;
        state.truncated = !!after.truncated;
        items = Array.isArray(after.items) ? after.items : merged;
      } catch {
        // The migration already committed; fall back to the merged view and
        // let the next reload refresh from disk.
      }
    }

    state.user = normalizeFileItems(items);
    state.storage = 'files';
    state.fileMode = true;
    state.readOnly = false;
    state.warning = '';
    return true;
  }

  function requireWritable() {
    if (state.readOnly) {
      throw new Error('本地文件库不可用，库暂时只读；请修复后点“刷新文件库”再试。');
    }
  }

  async function init() {
    if (state.initialized) return info();
    const backend = fileLibrary();
    if (backend) {
      state.fileBackend = backend;
      state.fileRoot = FILE_ROOT;
      state.fileMode = true;
      await loadFileLibrary();
    } else {
      try {
        state.user = await readUser();
        state.storage = library.isFallback() ? 'localStorage' : 'indexedDB';
        const warning = library.warning();
        if (warning) state.warning = warning;
      } catch (e) {
        state.user = library.readLocal().map(normalize);
        state.storage = 'localStorage';
        state.warning = `读取角色库失败：${e?.message || e}`;
      }
    }
    state.initialized = true;
    return info();
  }

  async function reload() {
    if (!state.initialized) return init();
    if (state.fileBackend) {
      // Full load/migration path: retries a missing marker and clears readOnly
      // only after a successful read.
      await loadFileLibrary();
    } else {
      try {
        state.user = await readUser();
        state.storage = library.isFallback() ? 'localStorage' : 'indexedDB';
        state.warning = library.warning() || '';
      } catch (e) {
        state.user = library.readLocal().map(normalize);
        state.storage = 'localStorage';
        state.warning = `读取角色库失败：${e?.message || e}`;
      }
    }
    return info();
  }

  function info() {
    return {
      initialized: state.initialized,
      storage: state.storage,
      warning: state.warning,
      count: state.user.length,
      fileMode: state.fileMode,
      readOnly: state.readOnly,
      fileRoot: state.fileRoot,
      warnings: state.warnings.slice(),
      truncated: state.truncated
    };
  }

  function metadata(raw) {
    const c = normalize(raw);
    const hp = c.combat.hp;
    return {
      format: c.format,
      version: c.version,
      id: c.id,
      name: c.name,
      race: c.race,
      class: c.class,
      subclass: c.subclass,
      level: c.level,
      background: c.background,
      alignment: c.alignment,
      mode: c.card.mode,
      concept: c.card.concept,
      tags: c.card.tags,
      scenarioId: c.card.scenarioId,
      scenarioTitle: c.card.scenarioTitle,
      origin: c.card.origin,
      hp: { current: hp.current, max: hp.max, temp: hp.temp },
      ac: c.combat.ac,
      speed: c.combat.speed,
      summary: `${c.race} ${c.class} ${c.level}`,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt
    };
  }

  function list() {
    return state.user
      .map(metadata)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  async function get(id) {
    if (!state.initialized) await init();
    const found = state.user.find((c) => c.id === id);
    return found ? normalize(found) : null;
  }

  async function save(raw, options) {
    if (!state.initialized) await init();
    const opts = options || {};
    const character = normalize(raw);
    if (opts.asNew) {
      const taken = state.user.map((c) => c.id);
      character.id = uniqueId(character.id, taken);
    }
    if (opts.originKind) character.card.origin.kind = opts.originKind;
    character.updatedAt = DnD.nowIso();
    if (!character.createdAt) character.createdAt = character.updatedAt;
    const idx = state.user.findIndex((c) => c.id === character.id);
    if (idx >= 0) {
      character.createdAt = state.user[idx].createdAt || character.createdAt;
      character.card.origin.createdAt = state.user[idx].card?.origin?.createdAt || character.card.origin.createdAt;
    }
    if (!character.card.origin.createdAt) character.card.origin.createdAt = character.createdAt;
    const next = state.user.slice();
    if (idx >= 0) next[idx] = character;
    else next.push(character);
    if (state.fileMode) {
      requireWritable();
      try {
        await state.fileBackend.put(character);
      } catch (e) {
        throw new Error(`保存到本地文件库失败：${e?.message || e}`);
      }
      state.user = normalizeFileItems(next.map((c) => ({ id: c.id, item: c })));
      return normalize(character);
    }
    await writeUser(next);
    state.user = next.map(normalize);
    return normalize(character);
  }

  async function remove(id) {
    if (!state.initialized) await init();
    const next = state.user.filter((c) => c.id !== id);
    if (state.fileMode) {
      requireWritable();
      try {
        await state.fileBackend.remove(id);
      } catch (e) {
        throw new Error(`删除本地文件库条目失败：${e?.message || e}`);
      }
      state.user = normalizeFileItems(next.map((c) => ({ id: c.id, item: c })));
      return true;
    }
    await writeUser(next);
    state.user = next.map(normalize);
    return true;
  }

  async function duplicate(id) {
    const source = await get(id);
    if (!source) throw new Error('角色不存在');
    const taken = state.user.map((c) => c.id);
    const copy = normalize({
      ...source,
      id: uniqueId(`${source.id.slice(0, MAX_ID - 5)}-copy`, taken),
      name: `${source.name}（副本）`,
      card: { ...source.card, origin: { ...source.card.origin, kind: 'duplicate' } }
    });
    return save(copy, { asNew: false });
  }

  function exportJson(raw) {
    const character = normalize(raw);
    return JSON.stringify({
      format: FORMAT,
      version: VERSION,
      exportedAt: DnD.nowIso(),
      character: { ...character, format: undefined, version: undefined }
    }, null, 2);
  }

  function exportLibrary() {
    return JSON.stringify({
      format: LIBRARY_FORMAT,
      version: VERSION,
      exportedAt: DnD.nowIso(),
      characters: state.user.map(normalize)
    }, null, 2);
  }

  function extractImportItems(data) {
    if (Array.isArray(data)) return data;
    if (isObject(data?.character)) return [data.character];
    if (Array.isArray(data?.characters)) return data.characters;
    if (isObject(data?.characters)) return Object.values(data.characters);
    if (isObject(data)) return [data];
    return [];
  }

  function importJson(text) {
    let data;
    try {
      data = JSON.parse(String(text || '').replace(/^\uFEFF/, ''));
    } catch (e) {
      throw new Error(`JSON 解析失败：${e.message}`);
    }
    const items = extractImportItems(data)
      .filter((item) => isObject(item) && item.id !== 'template' && item.id !== '_template')
      .filter((item) => oneLine(item.name, 80) && isObject(item.abilities));
    const out = [];
    for (const item of items) {
      const character = normalize(item);
      character.card.mode = 'import';
      character.card.origin.kind = 'import';
      out.push(character);
    }
    if (!out.length) throw new Error('文件里没有找到带名字和属性的角色卡。');
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Campaign integration                                               */
  /* ------------------------------------------------------------------ */

  function fromCharacter(raw, meta) {
    const c = DnD.normalizeCharacter(raw);
    const m = isObject(meta) ? meta : {};
    return normalize({
      ...c,
      card: {
        mode: m.mode || 'manual',
        concept: m.concept || '',
        tags: m.tags || [],
        scenarioId: m.scenarioId || '',
        scenarioTitle: m.scenarioTitle || '',
        scenarioLevel: m.scenarioLevel || '',
        origin: {
          kind: m.originKind || 'campaign',
          model: m.model || '',
          providerId: m.providerId || '',
          notes: m.notes || '',
          createdAt: DnD.nowIso()
        }
      }
    });
  }

  function toGameCharacter(raw, options) {
    const opts = options || {};
    const card = normalize(raw);
    const taken = opts.taken || [];
    // DnD.normalizeCharacter slugifies the id; slugify before the uniqueness
    // check so `my_card` and `my-card` cannot both pass and then collide.
    const base = DnD.slugify(opts.id || card.id || card.name) || 'adventurer';
    const id = uniqueId(base, taken);
    const out = DnD.normalizeCharacter({ ...card, id });
    delete out.format;
    delete out.version;
    delete out.card;
    out.player = '';
    out.updatedAt = DnD.nowIso();
    if (opts.fresh !== false) {
      out.combat.hp.current = out.combat.hp.max;
      out.combat.hp.temp = 0;
      out.combat.deathSaves = { successes: 0, failures: 0 };
      out.combat.conditions = [];
      out.combat.exhaustion = 0;
    }
    return out;
  }

  function attachToGame(game, raw, options) {
    if (!game || !isObject(game.characters) || !isObject(game.state)) {
      throw new Error('没有可加入的战役。');
    }
    const opts = options || {};
    const controller = ['human', 'ai', 'dm'].includes(opts.controller) ? opts.controller : 'human';
    const character = toGameCharacter(raw, { taken: Object.keys(game.characters) });
    game.characters[character.id] = character;
    if (!Array.isArray(game.state.party)) game.state.party = [];
    if (!game.state.party.includes(character.id)) game.state.party.push(character.id);
    game.players[character.id] = {
      controller,
      enabled: controller === 'ai',
      api: null
    };
    if (controller === 'human' && (!game.activeCharacterId || game.players[game.activeCharacterId]?.controller !== 'human')) {
      game.activeCharacterId = character.id;
    } else if (!game.activeCharacterId) {
      game.activeCharacterId = character.id;
    }
    return character;
  }

  /* ------------------------------------------------------------------ */
  /* Agent prompts                                                      */
  /* ------------------------------------------------------------------ */

  function systemPrompt() {
    const schema = {
      format: 'dnd-open-character',
      version: 1,
      name: '角色名',
      race: 'Human',
      class: 'Fighter',
      subclass: '可选',
      level: 1,
      background: '背景（自由模式写“通用”）',
      alignment: 'True Neutral',
      abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
      proficiency: {
        saves: ['str', 'con'],
        skills: ['athletics', 'perception'],
        expertise: [],
        tools: [],
        languages: ['Common']
      },
      combat: {
        ac: 16,
        speed: 30,
        hp: { current: 11, max: 11, temp: 0 },
        hitDice: { total: '1d10', remaining: 1 }
      },
      attacks: [{ name: 'Longsword', bonus: 5, damage: '1d8+3 slashing', notes: '' }],
      inventory: [
        { name: 'Longsword', tags: ['武器', '近战'], slot: 'weapon', equipped: true, description: '1d8+3 挥砍。' },
        { name: 'Chain Mail', tags: ['护甲', '重甲'], slot: 'armor', equipped: true, description: 'AC 16。' },
        { name: 'Potion of Healing', tags: ['消耗品', '治疗'], description: '恢复 2d4+2 HP。' },
        { name: 'Elara 的便条', tags: ['信息'], description: '“地窖第三块砖后。”' },
        { name: '手绘村庄地图', tags: ['信息', '地图'], description: '【村庄】方位：上北。图例：S=南门；M=市场；T=钟楼。路线：S→M→T。' }
      ],
      features: ['Second Wind'],
      spells: {
        ability: '',
        saveDC: 0,
        attackBonus: 0,
        cantrips: [],
        known: [],
        slots: {}
      },
      currency: { cp: 0, sp: 0, ep: 0, gp: 10, pp: 0 },
      xp: 0,
      personality: { traits: '', ideals: '', bonds: '', flaws: '' },
      notes: '外观、习惯、人际关系、可被 DM 利用的钩子。',
      card: {
        mode: 'free | scenario | manual',
        concept: '一句话概念',
        tags: ['frontline', 'noble'],
        scenarioId: '仅剧情模式填写',
        scenarioTitle: '仅剧情模式填写',
        scenarioLevel: '例如 1–3'
      }
    };
    return [
      '# 角色：角色专家 agent',
      '',
      '你是 DnD Open Table 的角色专家，负责第二层：创建、校验和修正独立的 D&D 5e 角色卡。你不写剧本、不运行游戏、不替 DM 决定剧情，也不接触 API 配置、密钥或存档。',
      '',
      '## 硬性规则',
      '1. 角色卡必须独立于剧本：不写战役进度、DM 秘密、其他角色的秘密或玩家控制者（人类/AI/DM）。',
      '2. 剧情模式只使用用户提供的“玩家可见”剧本信息。不要编造未提供的 DM 秘密、真凶、结局或地图。',
      '3. 最终只输出一个合法 JSON 对象，放在 <character_json>...</character_json> 中。不要输出解释、Markdown 代码块或第二个 JSON。',
      '4. 交互提问时，只输出一个 <character_turn>...</character_turn> JSON 对象。',
      '5. 校验手填角色卡时，先输出 <character_review>简短中文检查结果</character_review>，再输出 <character_json>完整修正版</character_json>。',
      '6. 不包含真实个人信息、API Key、密码、本地文件路径或任何凭据。不要复制受版权保护的长段原文。',
      '7. 中文为主；D&D 专有名词、职业、法术、怪物名可保留英文。',
      '8. 角色必须能在 D&D 5e 规则下直接运行：属性 1–30、等级 1–20、HP/AC/熟练/攻击/背包齐全。',
      '',
      '## 职业与生命骰',
      '- Barbarian d12, Fighter/Paladin/Ranger d10, Bard/Cleric/Druid/Monk/Rogue/Warlock d8, Sorcerer/Wizard d6。',
      '- 使用标准职业英文名；自定义职业时给出合理的生命骰与特性。',
      '',
      '## 角色 JSON 结构',
      '```json',
      JSON.stringify(schema, null, 2),
      '```',
      '',
      '## 数值要求',
      '- 技能与豁免使用小写英文键：athletics、perception、sleight of hand、str、dex 等。',
      '- HP 用职业生命骰 + CON 调整值计算；1 级取满骰，升级取平均值或合理值。',
      '- AC 要与装备一致（无甲 10 + DEX，轻甲/中甲/重甲按规则）。',
      '- 施法者填写 spells.ability，并给出 saveDC、attackBonus、cantrips、known、slots。',
      '- 至少 2 条 features、1 个可用攻击或常用动作、3 件 inventory；每件物品写 name、tags、description，描述保持 1–2 句。',
      '- 武器/护甲/盾牌/饰品类物品设置 slot（weapon/armor/shield/accessory）；equipped 只标记创建时已经穿在身上的初始装备。普通物品不要写 slot 或 equipped。',
      '- 信息物品（笔记、密码、暗号）把内容放在 description 里；不要另造隐藏字段。描述必须自包含：换一个上下文也能读懂。地图/示意图用符号+图例+地点/路线，不要只写“一张地图”。',
      '- 至少写 2 条 personality（特质/理想/羁绊/缺陷中的任意组合）。',
      '- notes 里写外观、习惯、与剧情可连接的钩子；不要写 DM 秘密。',
      '- 自由模式背景写“通用”；剧情模式背景要与剧本设定契合，但不要绑定到具体战役进度。',
      '',
      '## 交互提问协议',
      '需要提问时输出：',
      '<character_turn>',
      JSON.stringify({
        message: '用中文提出一个问题，并简短说明为什么问。',
        options: [
          { label: '选项标题', value: '玩家选择后发给你的完整回答', hint: '可选说明' },
          { label: '另一个选项', value: '另一个完整回答' }
        ],
        draft: { name: '已经确定的部分角色字段' },
        done: false
      }, null, 2),
      '</character_turn>',
      '',
      '- 每轮只问一个问题，给 3–5 个具体选项；玩家也可以自由输入。',
      '- draft 放“目前已经确定”的角色字段，可以是部分字段；不要为了填满而编造玩家没同意的重要设定。',
      '- 玩家说“随机”时，你替他做决定并写进 draft，不要反问。',
      '- 问 3–5 轮后，或玩家要求“直接生成”时，输出完整 <character_json>。',
      '- 不要重复已经回答过的问题；先问概念/职业/种族，再问背景、性格、战斗风格和剧情钩子。'
    ].join('\n');
  }

  function playerContext(raw) {
    const s = isObject(raw) ? raw : {};
    const level = isObject(s.level) ? s.level : {};
    const files = {};
    let total = 0;
    for (const [path, body] of Object.entries(isObject(s.files) ? s.files : {})) {
      if (!/^players\//i.test(path)) continue;
      if (/^players\/memory\//i.test(path)) continue;
      if (!/\.(md|txt)$/i.test(path)) continue;
      const text = typeof body === 'string' ? body.replace(/\u0000/g, '') : '';
      if (!text.trim()) continue;
      const clipped = text.slice(0, 12000);
      if (total + clipped.length > MAX_PLAYER_FILES) break;
      files[path] = clipped;
      total += clipped.length;
    }
    const start = isObject(s.start) ? s.start : {};
    return {
      id: oneLine(s.id, 120),
      title: oneLine(s.title, 160),
      subtitle: oneLine(s.subtitle, 240),
      premise: str(s.premise, 3000),
      tone: str(s.tone, 600),
      tags: uniqueStrings(s.tags, 16, 40),
      level: {
        min: DnD.clamp(DnD.intOr(level.min, 1), 1, 20),
        max: DnD.clamp(DnD.intOr(level.max, level.min || 1), 1, 20)
      },
      players: oneLine(s.players, 60),
      sessions: oneLine(s.sessions, 60),
      contentWarnings: uniqueStrings(s.contentWarnings, 20, 120),
      start: {
        currentLocation: oneLine(start.currentLocation || start.location, 160),
        region: oneLine(start.region, 200),
        inWorldDate: oneLine(start.inWorldDate || start.date, 100),
        timeOfDay: oneLine(start.timeOfDay || start.time, 60),
        weather: oneLine(start.weather, 100),
        sessionTitle: oneLine(start.sessionTitle || start.title, 160),
        opening: str(start.opening, 3000)
      },
      playerFiles: files
    };
  }

  function scenarioBlock(raw) {
    return [
      '<scenario_context>',
      JSON.stringify(playerContext(raw), null, 2),
      '</scenario_context>'
    ].join('\n');
  }

  function preferenceBlock(prefs) {
    const p = isObject(prefs) ? prefs : {};
    return [
      p.concept ? `- 角色概念：${str(p.concept, 1200)}` : '',
      p.name ? `- 期望名字：${oneLine(p.name, 80)}` : '',
      p.race ? `- 种族偏好：${oneLine(p.race, 60)}` : '',
      p.class ? `- 职业偏好：${oneLine(p.class, 60)}` : '',
      p.level ? `- 目标等级：${DnD.clamp(DnD.intOr(p.level, 1), 1, 20)}` : '',
      p.background ? `- 背景偏好：${oneLine(p.background, 120)}` : '',
      p.notes ? `- 额外要求：${str(p.notes, 2000)}` : '',
      p.background === '通用' || p.mode === 'free' ? '- 背景使用“通用”，不要绑定任何剧本。' : ''
    ].filter(Boolean).join('\n');
  }

  function interviewPrompt(params) {
    const p = params || {};
    const session = p.session || {};
    const mode = session.mode === 'scenario' ? '剧情模式' : '自由模式';
    const prefs = session.preferences || {};
    const transcript = (Array.isArray(session.transcript) ? session.transcript : [])
      .slice(-12)
      .map((m) => `${m.role === 'user' ? '玩家' : '专家'}：${str(m.text, 1200)}`)
      .join('\n') || '（还没有对话）';
    const draft = session.draft && Object.keys(session.draft).length
      ? JSON.stringify(session.draft, null, 2).slice(0, 9000)
      : '（空）';
    const step = Math.max(1, DnD.intOr(session.step, 0) + 1);

    if (p.finalize) {
      return [
        '# 任务：结束问答，生成完整角色卡',
        '',
        `模式：${mode}`,
        `玩家偏好：\n${preferenceBlock(prefs) || '- 无特别偏好'}`,
        session.scenario ? `\n玩家可见剧本信息：\n${scenarioBlock(session.scenario)}` : '',
        '',
        '当前草稿：',
        '<draft_character>',
        draft,
        '</draft_character>',
        '',
        '对话记录：',
        transcript,
        '',
        '现在补全所有缺失字段，输出完整的 <character_json>...</character_json>。',
        '- 保留玩家已经确认的名字、种族、职业、背景和性格。',
        '- 不要创建 DM 秘密或战役进度。',
        '- 数值必须可运行；不确定时给合理默认值。',
        session.mode === 'scenario'
          ? '- 背景、动机和剧情钩子要和上面的玩家可见剧本信息契合，但不要把角色绑定到某一场战役。'
          : '- 背景写“通用”，不要依赖任何具体剧本。',
        '- 只输出 <character_json>，不要输出解释。'
      ].filter(Boolean).join('\n');
    }

    return [
      '# 任务：交互式创建角色卡',
      '',
      `模式：${mode}`,
      `进度：第 ${step} 步（建议最多 6 步）`,
      '',
      '玩家偏好：',
      preferenceBlock(prefs) || '- 无特别偏好',
      '',
      session.scenario ? `玩家可见剧本信息（只用于让角色契合世界，不要泄露或编造 DM 秘密）：\n${scenarioBlock(session.scenario)}` : '',
      '',
      '当前草稿：',
      '<draft_character>',
      draft,
      '</draft_character>',
      '',
      '对话记录：',
      transcript,
      '',
      p.answer ? `本轮玩家回答：\n${str(p.answer, 3000)}` : '',
      p.random ? '本轮玩家要求：随机决定这一步（由你替玩家选择，不要反问）。' : '',
      '',
      '任务：',
      '- 根据玩家回答更新 draft；只写已经确定或由你随机决定的字段。',
      '- 然后提出下一个最关键的问题，给 3–5 个具体选项；玩家也可以自由输入。',
      '- 如果信息已经足够（通常 3–5 轮后），直接输出完整 <character_json>，不要再提问。',
      '- 如果玩家在回答里说“直接生成/你决定/随便”，就结束问答并输出完整角色卡。',
      '- 每轮只问一个问题；不要重复已回答的问题。',
      '- 输出 <character_turn> 时只包含 message、options、draft、done 四个字段。',
      '',
      '现在只输出 <character_turn> 或 <character_json>。'
    ].filter(Boolean).join('\n');
  }

  function reviewPrompt(raw, problems) {
    const character = normalize(raw);
    return [
      '# 任务：校验并修正玩家手填的角色卡',
      '',
      '玩家直接填写了下面这张角色卡。请检查格式、数值、缺失字段和 D&D 5e 可运行性，并在不改变玩家核心概念的前提下修正。',
      '',
      '检查重点：',
      '- 名字、种族、职业、等级、背景是否齐全；自由模式背景用“通用”。',
      '- 六项属性是否 1–30；HP/AC/先攻/熟练加值/被动察觉是否一致。',
      '- 技能与豁免是否使用小写英文键；是否存在不存在的技能。',
      '- 攻击、背包、特性、法术是否与职业和等级匹配；背包物品是否有 name、tags、简短 description，装备类物品是否有 slot。',
      '- 性格（特质/理想/羁绊/缺陷）和 notes 是否足以让 DM 使用。',
      '- 不要添加战役进度、DM 秘密、其他角色秘密或玩家控制者。',
      '',
      (Array.isArray(problems) && problems.length)
        ? `自动校验发现的问题：\n${problems.map((x) => `- ${x}`).join('\n')}`
        : '自动校验没有发现硬性错误，但仍请检查完整性和可运行性。',
      '',
      '玩家原卡：',
      '<character_to_review>',
      JSON.stringify(character, null, 2),
      '</character_to_review>',
      '',
      '输出格式：',
      '<character_review>',
      '- 用中文列出你改了哪些地方；如果无需修改，写“格式完整，无需修改”。',
      '</character_review>',
      '<character_json>',
      '{完整修正版角色卡}',
      '</character_json>',
      '',
      '只输出这两个块，不要输出其他解释。'
    ].join('\n');
  }

  function revisionPrompt(raw, feedback) {
    const character = normalize(raw);
    return [
      '# 任务：按玩家意见修改角色卡',
      '',
      '只修改下面明确提出的部分；不要重写玩家没有提到的名字、职业、属性、背景或性格。',
      '仍然遵守：角色卡独立于剧本、不写 DM 秘密、不写玩家控制者、不接触 API 配置或密钥。',
      '',
      '修改意见：',
      str(feedback, 4000),
      '',
      '当前角色卡完整 JSON：',
      '<current_character>',
      JSON.stringify(character, null, 2),
      '</current_character>',
      '',
      '要求：',
      '- 输出修改后的完整角色卡，不是 diff，也不是修改说明。',
      '- 保留原 id 和 card 的 mode/concept/tags/scenario 来源；不要编造来源。',
      '- 如果玩家要求“更强/更弱/更黑暗/换职业/增加剧情钩子”，要落实到具体数值与文字。',
      '- 数值必须仍然可运行。',
      '',
      '现在只输出 <character_json>...</character_json>。'
    ].join('\n');
  }

  function repairPrompt(problems, current) {
    return [
      '你刚才输出的角色卡没有通过校验：',
      ...(Array.isArray(problems) ? problems : []).map((p) => `- ${p}`),
      '',
      current ? '需要修正的当前版本：' : '',
      current ? '<current_character>' : '',
      current ? JSON.stringify(normalize(current), null, 2) : '',
      current ? '</current_character>' : '',
      '',
      '请只输出修正后的完整 <character_json>...</character_json>。不要解释。'
    ].filter(Boolean).join('\n');
  }

  function draftPreview(raw) {
    return normalize(raw || {});
  }

  /* ------------------------------------------------------------------ */
  /* Exports                                                            */
  /* ------------------------------------------------------------------ */

  Object.assign(DnD, {
    Character: {
      FORMAT,
      LIBRARY_FORMAT,
      VERSION,
      MODES,
      MODE_LABELS,
      normalize,
      validate,
      metadata,
      list,
      get,
      save,
      remove,
      duplicate,
      exportJson,
      exportLibrary,
      importJson,
      init,
      info,
      reload,
      fromCharacter,
      toGameCharacter,
      attachToGame,
      playerContext,
      systemPrompt,
      interviewPrompt,
      reviewPrompt,
      revisionPrompt,
      repairPrompt,
      parseJson,
      parseTurn,
      parseReview,
      draftPreview,
      safeDraft
    }
  });
})(typeof window !== 'undefined' ? window : this);
