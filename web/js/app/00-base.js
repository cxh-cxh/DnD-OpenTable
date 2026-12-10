/*
 * DnD Open Table — browser application
 * MIT License. No build tooling, no dependencies.
 *
 * This file is the first slice of the UI IIFE. The rest live in
 * web/js/app/*.js and are concatenated in filename order by build.mjs.
 * 00-base.js opens the IIFE; 99-boot.js closes it. Do not wrap the
 * middle slices in their own IIFE.
 */
(function () {
  'use strict';

  const DnD = window.DnD;
  const CONTENT = window.__DND_CONTENT__ || { files: {}, seed: null, manifest: null, builtAt: null };
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = DnD.escapeHtml;
  const attr = DnD.escapeAttr;

  function rulesetName(id) {
    const pack = DnD.Ruleset.get(id) || DnD.Ruleset.default();
    return pack?.name || 'D&D 5e SRD';
  }

  const APP = {
    content: CONTENT,
    settings: null,
    game: null,
    games: [],
    activeId: null,
    busy: false,
    busyLabel: '',
    abort: null,
    headless: null,
    waitHeartbeat: false,
    cycleRunning: false,
    lastTurnAborted: false,
    lastContextUsage: null,
    composerMode: 'talk',
    roundJobs: null,
    roundJobsGameId: '',
    battleIntro: null,
    tableTalkFollowUps: [],
    saveTimer: null,
    savedAt: null,
    saveStorage: '',
    saveError: null,
    saveErrorShown: false,
    missingSavePath: '',
    modals: [],
    contentSelected: null,
    legacyApi: null,
    apiSelectedId: '',
    apiDraft: null,
    apiAdding: false,
    apiScreenOpen: false,
    apiBusy: false,
    scenarioScreenOpen: false,
    scenarioSelectedId: '',
    scenarioDraft: null,
    scenarioChat: [],
    scenarioVersions: [],
    scenarioBusy: false,
    scenarioJob: null,
    scenarioJobMode: '',
    scenarioSource: null,
    scenarioFilter: '',
    scenarioCurrent: null,
    characterScreenOpen: false,
    characterSelectedId: '',
    characterFilter: '',
    characterCurrent: null,
    characterDraft: null,
    characterChat: [],
    characterVersions: [],
    characterSession: null,
    characterPhase: '',
    characterJob: null,
    characterAfterGenerate: null,
    characterEditingId: '',
    characterReview: null,
    adaptScreenOpen: false,
    adaptSelectedScenarioId: '',
    adaptScenario: null,
    adaptTeam: [],
    adaptFilter: '',
    adaptEvaluation: null,
    adaptError: '',
    adaptBusy: false,
    adaptJob: null,
    adaptAdaptingId: '',
    adaptReturn: false,
    adaptSurvival: false
  };

  /* ------------------------------------------------------------------ */
  /* Settings                                                           */
  /* ------------------------------------------------------------------ */

  const SETTINGS_KEY = 'dnd-open.settings.v2';
  const LEGACY_SETTINGS_KEY = 'dnd-open.settings.v1';

  const DEFAULT_ASSIGNMENTS = {
    dm: { providerId: '', model: '', temperature: 0.85, maxTokens: 0, reasoningEffort: '', toolMode: 'auto' },
    worldDm: { providerId: '', model: '', temperature: 0.55, maxTokens: 2200, reasoningEffort: '', toolMode: 'auto' },
    player: { providerId: '', model: '', temperature: 0.8, maxTokens: 0, reasoningEffort: '' },
    scenario: { providerId: '', model: '', temperature: 0.7, maxTokens: 24000, reasoningEffort: '', timeoutMs: 600000 },
    character: { providerId: '', model: '', temperature: 0.8, maxTokens: 4096, reasoningEffort: '', timeoutMs: 300000 },
    adapt: { providerId: '', model: '', temperature: 0.6, maxTokens: 4096, reasoningEffort: '', timeoutMs: 300000 }
  };
  const DEFAULT_SETTINGS = {
    version: 2,
    theme: 'dark',
    assignments: DEFAULT_ASSIGNMENTS,
    contextMode: 'standard',
    worldview: 'duanji',
    historyLimit: 40,
    historyBudgetChars: 30000,
    maxToolIterations: 14,
    maxWorldToolIterations: 12,
    worldTurnEveryBeats: 4,
    sideLineCycles: true,
    encyclopediaArchivist: true,
    sideLineMaxLead: 60,
    sideLineMaxTick: 60,
    contentInjection: 'retrieval',
    contentBriefChars: DnD.DEFAULT_CONTENT_BRIEF_CHARS || 9000,
    worldManifestChars: DnD.DEFAULT_WORLD_MANIFEST_CHARS || 4000,
    worldWorkingSetChars: DnD.DEFAULT_WORLD_WORKING_SET_CHARS || 3000,
    sessionTailChars: DnD.DEFAULT_SESSION_TAIL_CHARS || 1500,
    scenarioContextBudgetTokens: DnD.Scenario?.DEFAULT_SCENARIO_CONTEXT_BUDGET_TOKENS || 96000,
    contextBudgetTokens: DnD.DEFAULT_CONTEXT_BUDGET_TOKENS || 100000,
    showDiceBreakdown: true,
    spoilersUnlocked: false
  };

  function normalizeAssignment(raw, fallback) {
    const a = { ...(fallback || {}), ...(raw || {}) };
    a.providerId = String(a.providerId || '').trim();
    a.model = String(a.model || '').trim();
    a.temperature = DnD.clamp(DnD.numberOr(a.temperature, fallback?.temperature ?? 0.8), 0, 2);
    a.maxTokens = DnD.clamp(DnD.intOr(a.maxTokens, fallback?.maxTokens ?? 0), 0, 32000);
    a.reasoningEffort = ['minimal', 'low', 'medium', 'high'].includes(a.reasoningEffort) ? a.reasoningEffort : '';
    if (fallback && Object.prototype.hasOwnProperty.call(fallback, 'toolMode')) {
      a.toolMode = ['native', 'text', 'auto'].includes(a.toolMode) ? a.toolMode : 'auto';
    } else {
      delete a.toolMode;
    }
    if (fallback && Object.prototype.hasOwnProperty.call(fallback, 'timeoutMs')) {
      a.timeoutMs = DnD.clamp(DnD.intOr(a.timeoutMs, fallback.timeoutMs), 10000, 600000);
    } else {
      delete a.timeoutMs;
    }
    return a;
  }

  function assignmentsFromLegacy(api) {
    const dm = api?.dm || {};
    const player = api?.player || {};
    return {
      dm: normalizeAssignment({
        providerId: '',
        model: dm.model || '',
        temperature: dm.temperature,
        maxTokens: dm.maxTokens,
        toolMode: dm.toolMode
      }, DEFAULT_ASSIGNMENTS.dm),
      worldDm: normalizeAssignment({}, DEFAULT_ASSIGNMENTS.worldDm),
      player: normalizeAssignment({
        providerId: '',
        model: player.model || '',
        temperature: player.temperature,
        maxTokens: player.maxTokens
      }, DEFAULT_ASSIGNMENTS.player),
      scenario: normalizeAssignment({}, DEFAULT_ASSIGNMENTS.scenario),
      character: normalizeAssignment({}, DEFAULT_ASSIGNMENTS.character),
      adapt: normalizeAssignment({}, DEFAULT_ASSIGNMENTS.adapt)
    };
  }

  function mergeSettings(raw) {
    const s = { ...DEFAULT_SETTINGS, ...(raw || {}) };
    const source = s.assignments || assignmentsFromLegacy(raw?.api);
    s.assignments = Object.fromEntries(
      Object.keys(DEFAULT_ASSIGNMENTS).map((role) => [
        role,
        normalizeAssignment(source?.[role], DEFAULT_ASSIGNMENTS[role])
      ])
    );
    delete s.api;
    s.version = 2;
    for (const role of ['dm', 'player']) {
      if ([1800, 1600, 5000].includes(DnD.intOr(source?.[role]?.maxTokens, 0))) {
        s.assignments[role].maxTokens = 0;
      }
    }
    if (!['standard', 'compact', 'full'].includes(s.contextMode)) s.contextMode = 'standard';
    if (!['dark', 'parchment', 'greywater'].includes(s.theme)) s.theme = 'dark';
    s.historyLimit = DnD.clamp(DnD.intOr(s.historyLimit, 40), 4, 200);
    s.historyBudgetChars = DnD.clamp(DnD.intOr(s.historyBudgetChars, 30000), 4000, 200000);
    s.maxToolIterations = DnD.clamp(DnD.intOr(s.maxToolIterations, 14), 2, 40);
    s.maxWorldToolIterations = DnD.clamp(DnD.intOr(s.maxWorldToolIterations, 12), 1, 20);
    // The old default (8) is below what a normal world turn needs (9–10 tool
    // rounds); it was never exposed in settings, so migrate it once.
    if (DnD.intOr(raw?.maxWorldToolIterations, 0) === 8) s.maxWorldToolIterations = 12;
    s.worldTurnEveryBeats = DnD.clamp(DnD.intOr(s.worldTurnEveryBeats, 4), 1, 20);
    s.sideLineCycles = s.sideLineCycles !== false;
    s.encyclopediaArchivist = s.encyclopediaArchivist !== false;
    s.worldview = DnD.Worldview.normalizeId(s.worldview);
    s.sideLineMaxLead = DnD.clamp(DnD.intOr(s.sideLineMaxLead, 60), 0, 1440);
    s.sideLineMaxTick = DnD.clamp(DnD.intOr(s.sideLineMaxTick, 60), 1, 1440);
    delete s.sideLineMaxThreads;
    if (!['retrieval', 'full'].includes(s.contentInjection)) s.contentInjection = 'retrieval';
    s.contentBriefChars = DnD.clamp(DnD.intOr(s.contentBriefChars, 9000), 2000, 60000);
    s.worldManifestChars = DnD.clamp(DnD.intOr(s.worldManifestChars, 4000), 1000, 12000);
    s.worldWorkingSetChars = DnD.clamp(DnD.intOr(s.worldWorkingSetChars, 3000), 1000, 8000);
    s.sessionTailChars = DnD.clamp(DnD.intOr(s.sessionTailChars, 1500), 500, 4000);
    s.scenarioContextBudgetTokens = DnD.clamp(DnD.intOr(s.scenarioContextBudgetTokens, 96000), 32000, 200000);
    s.contextBudgetTokens = DnD.clamp(DnD.intOr(s.contextBudgetTokens, 100000), 8000, 200000);
    s.showDiceBreakdown = s.showDiceBreakdown !== false;
    return s;
  }

  function loadSettings() {
    let raw = null;
    try {
      raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    } catch {
      raw = null;
    }
    if (!raw) {
      try {
        const old = JSON.parse(localStorage.getItem(LEGACY_SETTINGS_KEY) || 'null');
        if (old) {
          APP.legacyApi = old.api && typeof old.api === 'object' ? old.api : null;
          raw = { ...old, version: 2, assignments: assignmentsFromLegacy(old.api) };
        }
      } catch {
        raw = null;
      }
    }
    return mergeSettings(raw || {});
  }

  function persistSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(APP.settings));
    } catch (e) {
      toast(`设置保存失败：${e.message}`, 'bad');
    }
  }

  function applyTheme() {
    document.body.classList.toggle('theme-parchment', APP.settings.theme === 'parchment');
    document.body.classList.toggle('theme-greywater', APP.settings.theme === 'greywater');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', APP.settings.theme === 'parchment' ? '#d8cbb4' : APP.settings.theme === 'greywater' ? '#091014' : '#0d0c0a');
  }

  function dmReady() {
    return DnD.ApiConfig.isReady(APP.settings.assignments.dm);
  }

  function worldDmBinding() {
    const override = APP.settings.assignments.worldDm;
    return DnD.ApiConfig.isReady(override) ? override : APP.settings.assignments.dm;
  }

  function worldDmReady() {
    return DnD.ApiConfig.isReady(worldDmBinding());
  }

  function playerReady(id) {
    return DnD.ApiConfig.isReady(DnD.playerProfile(APP.game, id, APP.settings));
  }

  function assignmentLabel(binding) {
    const provider = DnD.ApiConfig.get(binding?.providerId);
    if (!provider) return '未配置 API';
    return `${provider.name} · ${binding.model || provider.models[0] || '未选模型'}`;
  }

  function scenarioReady() {
    return DnD.ApiConfig.isReady(APP.settings.assignments.scenario);
  }

  function characterReady() {
    return DnD.ApiConfig.isReady(APP.settings.assignments.character);
  }

  function adaptReady() {
    return DnD.ApiConfig.isReady(APP.settings.assignments.adapt);
  }

  function contentForGame(game) {
    return DnD.Scenario.contentForGame(APP.content, game || APP.game);
  }

  /* ------------------------------------------------------------------ */
  /* Storage                                                            */
  /* ------------------------------------------------------------------ */

  // The store owns IndexedDB/localStorage and the server-mode file backend.
  // It is created before boot and initialized only after ApiConfig resolves
  // the mode (see 99-boot.js).
  const Store = DnD.createSaveStore({
    isServerMode: () => DnD.ApiConfig?.info?.().mode === 'server',
    files: () => DnD.SaveFiles.create()
  });

  /* ------------------------------------------------------------------ */
  /* Utilities                                                          */
  /* ------------------------------------------------------------------ */

  function toast(message, kind) {
    const root = $('#toastRoot');
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast ${kind || ''}`.trim();
    el.textContent = String(message);
    root.appendChild(el);
    while (root.children.length > 4) root.removeChild(root.firstChild);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(4px)';
      setTimeout(() => el.remove(), 200);
    }, kind === 'bad' ? 6000 : 3600);
  }

  function download(filename, content, type) {
    const blob = new Blob([content], { type: type || 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function safeFilename(text) {
    return DnD.slugify(text) || 'dnd';
  }

  function dateStamp() {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  }

  function initials(name) {
    const s = String(name || '?').trim();
    if (!s) return '?';
    const parts = s.split(/\s+/).filter(Boolean);
    if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase();
    return s.slice(0, 2).toUpperCase();
  }

  function controllerBadge(controller) {
    const label = DnD.CONTROLLER_LABELS[controller] || '?';
    const cls = controller === 'human' ? 'badge-human' : controller === 'ai' ? 'badge-ai' : 'badge-dm';
    return `<span class="badge ${cls}">${esc(label)}</span>`;
  }

  function attitudeClass(attitude) {
    const a = String(attitude || 'neutral').toLowerCase();
    if (['friendly', 'hostile', 'suspicious', 'neutral'].includes(a)) return a;
    return 'neutral';
  }

  function hpClass(current, max) {
    const pct = max > 0 ? current / max : 0;
    if (pct <= 0.25) return 'crit';
    if (pct <= 0.55) return 'warn';
    return '';
  }

  function questStageMark(status) {
    if (status === 'done') return '✓';
    if (status === 'failed') return '✕';
    if (status === 'active') return '●';
    return '○';
  }

  function questCategoryLabel(category) {
    return category === 'side' ? '支线' : '主线';
  }

  function questCategoryClass(category) {
    return category === 'side' ? 'quest-category-side' : 'quest-category-main';
  }

  function questCategoryBadge(category) {
    const kind = category === 'side' ? 'side' : 'main';
    return `<span class="badge quest-category ${kind}">${esc(questCategoryLabel(kind))}</span>`;
  }

  function questStatusLabel(status) {
    if (status === 'offered') return '待决定';
    if (status === 'completed') return '已完成';
    if (status === 'failed') return '已失败';
    if (status === 'abandoned') return '已放弃';
    if (status === 'declined') return '已拒绝';
    return '进行中';
  }

  function questStatusBadge(status) {
    const cls = status === 'completed'
      ? 'badge-human'
      : status === 'failed'
        ? 'badge-danger'
        : status === 'offered'
          ? 'badge-ai'
          : '';
    return `<span class="badge${cls ? ` ${cls}` : ''}">${esc(questStatusLabel(status))}</span>`;
  }

  function questEventLabel(event) {
    return {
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
    }[event] || '任务更新';
  }

  function questEventIcon(event) {
    if (event === 'completed' || event === 'stage_done' || event === 'accepted') return '✓';
    if (event === 'failed' || event === 'stage_failed' || event === 'declined') return '✕';
    if (event === 'stage_added' || event === 'shared') return '＋';
    if (event === 'merged') return '⇄';
    if (event === 'contact_merged') return '✉';
    return '📜';
  }

  function questEventStagesHtml(quest, limit) {
    const stages = quest?.stages || [];
    if (!stages.length) {
      return quest?.objective ? `<div class="quest-event-objective">${esc(quest.objective)}</div>` : '';
    }
    const shown = limit ? stages.slice(0, limit) : stages;
    return `<div class="quest-stage-list">${shown.map((stage) => `
      <div class="quest-stage ${esc(stage.status)}">
        <span class="quest-mark">${questStageMark(stage.status)}</span>
        <span class="quest-stage-text">${esc(stage.text)}</span>
      </div>`).join('')}${stages.length > shown.length ? `<div class="quest-more">还有 ${stages.length - shown.length} 段</div>` : ''}</div>`;
  }

  function formatMsgTime(ts) {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function isNearBottom(scroller, threshold) {
    return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < (threshold || 140);
  }

  function closeSidebar() {
    $('#sidebar')?.classList.remove('open');
    $('#sidebarScrim')?.classList.add('hidden');
  }

  /* ------------------------------------------------------------------ */
  /* Persistence of the game                                            */
  /* ------------------------------------------------------------------ */

  // A save is addressed by its file path in server mode, by `idb:<id>` for an
  // IndexedDB-only recovery entry, and by the game id in browser mode. The
  // UI must carry this key instead of a bare id so duplicate ids in different
  // files stay distinct.
  function saveKeyFor(game) {
    return game?.meta?.recoveryKey || game?.meta?.savePath || game?.id || '';
  }

  function saveStorageLabel(info) {
    const current = info || Store.info();
    if (current.storage === 'files') return '本地文件（saves/）';
    if (current.storage === 'indexedDB (fallback)') return 'indexedDB (fallback)';
    if (current.storage === 'localStorage') return 'localStorage';
    return current.storage || 'indexedDB';
  }

  function saveFileLabel(filePath) {
    if (!filePath) return '';
    return `saves/${filePath}${/\.json$/i.test(filePath) ? '' : '/'}`;
  }

  function clearSavePath(game) {
    if (!game || !game.meta) return game;
    delete game.meta.savePath;
    delete game.meta.recoveryKey;
    delete game.meta.recoveryPath;
    if (game.meta.source === 'indexeddb') delete game.meta.source;
    return game;
  }

  function scheduleSave(options) {
    if (!APP.game) return null;
    const opts = options || {};
    const policy = DnD.defaultSavePolicy || {};
    const delayMs = Number.isFinite(Number(opts.delayMs)) ? Number(opts.delayMs) : (policy.debounceMs || 450);
    const reason = opts.reason || 'auto';
    clearTimeout(APP.saveTimer);
    APP.saveTimer = setTimeout(() => {
      APP.saveTimer = null;
      saveGameNow({ reason }).catch((e) => {
        // A failing hard save retries on the next debounce; prompt once so a
        // 413/422 does not produce a toast on every keystroke. Manual saves
        // and refreshes reset the flag.
        if (!APP.saveErrorShown) {
          APP.saveErrorShown = true;
          toast(`自动保存失败：${e.message}`, 'bad');
        }
      });
    }, delayMs);
    return delayMs;
  }

  async function saveGameNow(options) {
    if (!APP.game) return { ok: false, path: '', storage: '' };
    const opts = options || {};
    const reason = opts.reason || 'manual';
    clearTimeout(APP.saveTimer);
    APP.saveTimer = null;
    const game = APP.game;
    const beforeKey = saveKeyFor(game);
    game.updatedAt = DnD.nowIso();

    let result;
    try {
      result = await Store.put(game, {
        path: opts.path || game.meta?.savePath || '',
        reason,
        signal: opts.signal
      });
    } catch (error) {
      APP.saveError = String(error?.message || error);
      throw error;
    }

    const info = Store.info();
    const storedPath = typeof result === 'string' ? result : '';
    // `''` means the write fell back to IndexedDB. Never stamp it into
    // meta.savePath; the recovery key / previous path stays the active key.
    const savedPath = info.fileMode
      ? (info.fallback ? '' : (storedPath || game.meta?.savePath || ''))
      : (storedPath || game.id);
    const activeKey = info.fileMode
      ? (savedPath || game.meta?.recoveryKey || game.meta?.savePath || game.id)
      : (storedPath || game.id);

    Store.setActive(activeKey);
    APP.activeId = activeKey;
    APP.savedAt = DnD.nowIso();
    APP.saveError = null;
    APP.saveErrorShown = false;
    APP.saveStorage = info.storage;
    if (!info.fallback) APP.missingSavePath = '';
    game.meta = {
      ...(game.meta || {}),
      lastSave: { at: APP.savedAt, reason, path: savedPath, storage: info.storage }
    };

    const idx = APP.games.findIndex((g) => g === game || saveKeyFor(g) === beforeKey || saveKeyFor(g) === activeKey);
    if (idx >= 0) APP.games[idx] = game;
    else APP.games.push(game);
    // A successful save can supersede a stale row with the same path. This
    // happens when a recovery entry is saved to <id>/ while the old file
    // row is still in memory, or after the current file was deleted and
    // recreated. Keep exactly one row per save key; after a successful file
    // write, also drop any leftover IndexedDB recovery row for the same id.
    const savedKey = saveKeyFor(game);
    APP.games = APP.games.filter((g) => g === game || saveKeyFor(g) !== savedKey);
    if (!APP.games.includes(game)) APP.games.push(game);
    if (info.fileMode && !info.fallback) {
      APP.games = APP.games.filter((g) => g === game || !(g.id === game.id && g.meta?.recoveryKey));
    }
    const status = $('#saveStatus');
    if (status) status.textContent = info.fallback ? '已保存到浏览器' : '已保存';
    return { ok: true, path: savedPath, storage: info.storage };
  }

  async function loadGameByKey(key) {
    if (APP.busy) {
      toast('先等当前回合结束，再切换战役', 'bad');
      return false;
    }
    const raw = await Store.get(key);
    if (!raw) {
      toast('找不到这个存档', 'bad');
      return false;
    }
    const game = DnD.ensureGame(raw);
    const addedQuestionCards = DnD.ensureRoundQuestionCards(game);
    const info = Store.info();
    const activeKey = info.fileMode
      ? (game.meta?.savePath || game.meta?.recoveryKey || String(key || game.id))
      : game.id;
    APP.game = game;
    APP.activeId = activeKey;
    Store.setActive(activeKey);
    APP.saveError = null;
    APP.saveStorage = info.storage;
    if (addedQuestionCards) scheduleSave();
    resetRoundRuntimeForGame();
    clearBattleIntro();
    ensureActiveCharacter();
    closeAllModals();
    closeSidebar();
    APP.composerDrafts = { talk: '', action: '' };
    APP.composerMode = (game.chat || []).some((m) => m.role === 'dm') ? 'action' : 'talk';
    renderAll();
    await resumeOpenRounds();
    return true;
  }

  // Backwards-compatible alias: ids still resolve through the store's id index.
  async function loadGameById(id) {
    return loadGameByKey(id);
  }

  async function refreshGames() {
    const currentPath = APP.game?.meta?.savePath || '';
    const seenKeys = new Set();
    APP.games = (await Store.list()).map((g) => {
      try {
        return DnD.ensureGame(g);
      } catch {
        return g;
      }
    }).filter(Boolean).filter((g) => {
      const key = saveKeyFor(g);
      if (seenKeys.has(key)) return false;
      seenKeys.add(key);
      return true;
    }).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

    const info = Store.info();
    APP.saveStorage = info.storage;
    // A successful list is the user's manual/refresh recovery point; allow
    // the next hard auto-save failure to prompt again.
    APP.saveErrorShown = false;
    if (currentPath && info.fileMode && !info.fallback) {
      const present = APP.games.some((g) => g.meta?.savePath === currentPath);
      if (!present) {
        if (APP.missingSavePath !== currentPath) {
          APP.missingSavePath = currentPath;
          toast(`当前存档目录 ${saveFileLabel(currentPath)} 已被外部删除；继续保存会重新创建它。`, 'bad');
        }
      } else {
        APP.missingSavePath = '';
      }
    } else {
      APP.missingSavePath = '';
    }
    return APP.games;
  }

  function rosterLocked() {
    return !!(APP.game && DnD.campaignHasStarted(APP.game));
  }

  function ensureActiveCharacter() {
    if (!APP.game) return;
    const humans = DnD.activeHumans(APP.game);
    if (!APP.game.activeCharacterId || !APP.game.characters[APP.game.activeCharacterId]) {
      APP.game.activeCharacterId = humans[0] || Object.keys(APP.game.characters)[0] || '';
    }
    if (humans.length && !humans.includes(APP.game.activeCharacterId)) {
      APP.game.activeCharacterId = humans[0];
    }
  }

