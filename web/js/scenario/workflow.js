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

  function timestamp(value, fallback) {
    const s = typeof value === 'string' ? value.trim() : '';
    return s || fallback || '';
  }

  function newDraftId() {
    return DnD.uid('draft').replace(/^draft_/, 'draft-');
  }

  function normalizeBrief(raw) {
    const input = isPlainObject(raw) ? raw : {};
    return {
      title: oneLine(input.title, MAX_TITLE),
      premise: text(input.premise, MAX_BRIEF_TEXT),
      tone: oneLine(input.tone, 200),
      players: oneLine(input.players, 60) || '3–5',
      levelMin: DnD.clamp(DnD.intOr(input.levelMin, 1), 1, 20),
      levelMax: DnD.clamp(DnD.intOr(input.levelMax, 3), 1, 20),
      sessions: oneLine(input.sessions, 60) || '2–4',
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
      brief: normalizeBrief(input.brief),
      status: DRAFT_STATUSES.includes(input.status) ? input.status : 'active',
      currentStage: STAGES.includes(input.currentStage) ? input.currentStage : STAGES[0],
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
      mode: MODES.includes(input.mode) ? input.mode : 'create',
      brief: normalizeBrief(input),
      status: 'active',
      currentStage: STAGES[0],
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
    MAX_CHAT_PER_STAGE,
    MAX_VERSIONS_PER_STAGE,
    MAX_AUDIT,
    createDraft,
    normalizeDraft,
    createDraftStore
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
