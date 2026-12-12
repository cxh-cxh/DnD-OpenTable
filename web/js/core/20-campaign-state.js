// Slice: 状态路径、campaign、game 对象. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  /* ------------------------------------------------------------------ */
  /* State paths                                                        */
  /* ------------------------------------------------------------------ */

  function parsePath(path) {
    if (!path) throw new Error('path is required (example: world.currentLocation)');
    const parts = String(path).split('.').filter((s) => s.length > 0);
    if (!parts.length) throw new Error('path is empty');
    for (const part of parts) {
      if (part === '__proto__' || part === 'prototype' || part === 'constructor') {
        throw new Error(`unsafe path segment: ${part}`);
      }
    }
    return parts;
  }

  function getPath(obj, parts) {
    let cur = obj;
    for (const key of parts) {
      if (cur === null || cur === undefined) return undefined;
      cur = cur[key];
    }
    return cur;
  }

  function setPath(obj, parts, value) {
    if (!parts.length) throw new Error('path is empty');
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      const key = parts[i];
      const nextKey = parts[i + 1];
      if (cur[key] === null || typeof cur[key] !== 'object') {
        cur[key] = /^\d+$/.test(nextKey) ? [] : {};
      }
      cur = cur[key];
    }
    const last = parts[parts.length - 1];
    const old = cur[last];
    cur[last] = value;
    return old;
  }

  function unsetPath(obj, parts) {
    const parent = getPath(obj, parts.slice(0, -1));
    if (!parent || typeof parent !== 'object') throw new Error(`no container at ${parts.slice(0, -1).join('.')}`);
    const key = parts[parts.length - 1];
    if (!(key in parent)) throw new Error(`no value at ${parts.join('.')}`);
    delete parent[key];
  }

  /* ------------------------------------------------------------------ */
  /* Campaign state                                                     */
  /* ------------------------------------------------------------------ */

  function createCampaign(options) {
    const opts = options || {};
    const ts = nowIso();
    const campaignRuleset = rulesetById(opts.rulesetId) || defaultRuleset();
    return {
      version: 1,
      campaign: {
        name: opts.name || 'A New Adventure',
        system: opts.system || campaignRuleset.name,
        rulesetId: normalizeRulesetId(opts.rulesetId),
        worldviewId: normalizeWorldviewId(opts.worldviewId),
        tone: opts.tone || 'Heroic fantasy, real stakes, no fudged dice.',
        premise: opts.premise || '',
        playerIdentity: opts.playerIdentity || '',
        createdAt: ts,
        updatedAt: ts,
        lastPlayed: null
      },
      session: {
        number: 1,
        title: opts.sessionTitle || 'Session 1',
        log: 'sessions/001-session-1.md',
        planId: '',
        summary: '',
        xpAwarded: {},
        startedAt: ts
      },
      world: {
        currentLocation: opts.currentLocation || 'The Crossroads',
        region: opts.region || '',
        inWorldDate: opts.inWorldDate || '第 1 天',
        timeOfDay: opts.timeOfDay || 'morning',
        weather: opts.weather || 'clear',
        day: Math.max(1, intOr(opts.day, 1)),
        minute: normalizeMinute(opts.minute, TIME_OF_DAY_MINUTES[opts.timeOfDay] ?? 480),
        beat: 0,
        lastWorldTurnBeat: 0,
        lastWorldTurnDay: 1,
        nextWorldTurnBeat: 4,
        lastWorldTurnAt: null
      },
      party: opts.party || [],
      quests: [],
      npcs: [],
      books: [],
      encyclopedia: [],
      flags: {},
      clocks: {},
      dmNotes: '',
      threads: [],
      activeThreadId: '',
      links: [],
      dispatches: [],
      cycle: null,
      cycleNumber: 0,
      lootAwards: {}
    };
  }

  function ensureCampaign(state) {
    const c = isPlainObject(state) ? deepClone(state) : createCampaign();
    c.version = intOr(c.version, 1);
    c.campaign = isPlainObject(c.campaign) ? c.campaign : {};
    c.campaign.name = c.campaign.name || 'A New Adventure';
    c.campaign.rulesetId = normalizeRulesetId(c.campaign.rulesetId);
    c.campaign.worldviewId = normalizeWorldviewId(c.campaign.worldviewId);
    c.campaign.system = c.campaign.system || (rulesetById(c.campaign.rulesetId) || defaultRuleset()).name;
    c.campaign.tone = c.campaign.tone || 'Heroic fantasy, real stakes, no fudged dice.';
    c.campaign.playerIdentity = truncate(String(c.campaign.playerIdentity || ''), 2000);
    c.campaign.createdAt = c.campaign.createdAt || nowIso();
    c.campaign.updatedAt = c.campaign.updatedAt || nowIso();
    c.campaign.lastPlayed = c.campaign.lastPlayed || null;
    c.campaign.rules = isPlainObject(c.campaign.rules) ? c.campaign.rules : {};
    const survivalRules = normalizeSurvivalRules(c.campaign.rules.survival);
    if (survivalRules) c.campaign.rules.survival = survivalRules;
    else delete c.campaign.rules.survival;
    c.session = isPlainObject(c.session) ? c.session : {};
    c.session.number = Math.max(1, intOr(c.session.number, 1));
    c.session.title = c.session.title || 'Session 1';
    c.session.log = c.session.log || `sessions/${String(c.session.number).padStart(3, '0')}-session.md`;
    c.session.planId = oneLine(c.session.planId, 80);
    c.session.summary = String(c.session.summary || '');
    c.session.xpAwarded = isPlainObject(c.session.xpAwarded) ? c.session.xpAwarded : {};
    c.session.startedAt = oneLine(c.session.startedAt, 40) || nowIso();
    c.world = isPlainObject(c.world) ? c.world : {};
    c.world.currentLocation = c.world.currentLocation || 'The Crossroads';
    c.world.region = c.world.region || '';
    c.world.day = Math.max(1, intOr(c.world.day, 1));
    const hadMinute = c.world.minute !== undefined && c.world.minute !== null && c.world.minute !== '';
    c.world.minute = normalizeMinute(
      c.world.minute,
      TIME_OF_DAY_MINUTES[c.world.timeOfDay] ?? 480
    );
    c.world.inWorldDate = c.world.inWorldDate || `第 ${c.world.day} 天`;
    c.world.timeOfDay = hadMinute
      ? deriveTimeOfDay(c.world.minute)
      : (c.world.timeOfDay || deriveTimeOfDay(c.world.minute));
    c.world.weather = c.world.weather || 'clear';
    c.world.beat = Math.max(0, intOr(c.world.beat, 0));
    c.world.lastWorldTurnBeat = clamp(intOr(c.world.lastWorldTurnBeat, 0), 0, c.world.beat);
    c.world.lastWorldTurnDay = Math.max(1, Math.min(c.world.day, intOr(c.world.lastWorldTurnDay, c.world.day)));
    c.world.nextWorldTurnBeat = Math.max(c.world.beat + 1, intOr(c.world.nextWorldTurnBeat, c.world.beat + 4));
    c.world.lastWorldTurnAt = c.world.lastWorldTurnAt || null;
    c.party = Array.isArray(c.party) ? c.party.map(String) : [];
    c.npcs = Array.isArray(c.npcs) ? c.npcs.filter(isPlainObject) : [];
    c.flags = isPlainObject(c.flags) ? c.flags : {};
    c.clocks = isPlainObject(c.clocks) ? c.clocks : {};
    for (const clock of Object.values(c.clocks)) {
      if (isPlainObject(clock)) clock.threadId = oneLine(clock.threadId, 80);
    }
    c.dmNotes = c.dmNotes == null ? '' : String(c.dmNotes);
    c.threads = normalizeThreads(c.threads);
    c.activeThreadId = oneLine(c.activeThreadId, 80);
    c.quests = Array.isArray(c.quests)
      ? c.quests.filter(isPlainObject).map((quest, index) => normalizeQuestRecord(quest, index, c))
      : [];
    c.links = normalizeLinks(c.links);
    c.dispatches = normalizeDispatches(c.dispatches);
    c.books = normalizeBooks(c.books);
    c.encyclopedia = normalizeEncyclopedia(c.encyclopedia);
    c.cycle = normalizeCycle(c.cycle);
    c.cycleNumber = Math.max(0, intOr(c.cycleNumber, c.cycle?.number || 0));
    c.lootAwards = isPlainObject(c.lootAwards) ? c.lootAwards : {};
    for (const [key, value] of Object.entries(c.lootAwards)) {
      if (!isPlainObject(value)) {
        delete c.lootAwards[key];
        continue;
      }
      c.lootAwards[key] = {
        at: oneLine(value.at, 40),
        to: oneLine(value.to, 80),
        itemId: oneLine(value.itemId, 80),
        count: Math.max(0, intOr(value.count, 0))
      };
    }
    return c;
  }

  function validateCampaign(state) {
    const c = ensureCampaign(state);
    const problems = [];
    for (const key of ['campaign', 'session', 'world']) {
      if (!isPlainObject(c[key])) problems.push(`missing object: ${key}`);
    }
    if (!Array.isArray(c.party)) problems.push('party must be an array');
    if (!Array.isArray(c.quests)) problems.push('quests must be an array');
    if (!Array.isArray(c.npcs)) problems.push('npcs must be an array');
    if (!isPlainObject(c.flags)) problems.push('flags must be an object');
    if (!isPlainObject(c.clocks)) problems.push('clocks must be an object');
    if (!Array.isArray(c.threads)) problems.push('threads must be an array');
    if (!Array.isArray(c.links)) problems.push('links must be an array');
    if (!Array.isArray(c.dispatches)) problems.push('dispatches must be an array');
    if (!Array.isArray(c.encyclopedia)) problems.push('encyclopedia must be an array');
    if (typeof c.activeThreadId !== 'string') problems.push('activeThreadId must be a string');
    return problems;
  }

  function compactState(state, options) {
    const c = ensureCampaign(state);
    const focusThreadId = oneLine(options?.threadId, 80);
    return {
      campaign: c.campaign,
      session: c.session,
      world: c.world,
      party: c.party,
      quests: c.quests,
      npcs: c.npcs,
      flags: c.flags,
      clocks: c.clocks,
      dmNotes: truncate(c.dmNotes, 5000),
      activeThreadId: options?.currentOnly && focusThreadId ? focusThreadId : c.activeThreadId,
      threads: (c.threads || [])
        .filter((thread) => !options?.currentOnly || thread.id === focusThreadId)
        .map((thread) => ({
          id: thread.id,
          name: thread.name,
          kind: thread.kind,
          status: thread.status,
          location: thread.location,
          present: thread.present,
          clock: thread.clock,
          beat: thread.beat,
          summary: truncate(thread.summary, 500),
          pending: thread.pending
        })),
      links: c.links,
      dispatches: (c.dispatches || []).slice(-40)
    };
  }

  function stateDigest(state, options) {
    const c = ensureCampaign(state);
    const w = c.world;
    const focusThreadId = oneLine(options?.threadId, 80);
    const focusThread = options?.currentOnly
      ? (c.threads || []).find((thread) => thread.id === focusThreadId)
      : null;
    const focusPresent = new Set(focusThread?.present || []);
    const inFocusThread = (threadId) => !options?.currentOnly || !threadId || threadId === focusThreadId;
    const inFocusParty = (characterId) => !options?.currentOnly || focusPresent.has(characterId);
    const inFocusDispatch = (dispatch) => !options?.currentOnly
      || dispatch.fromThreadId === focusThreadId
      || dispatch.toThreadId === focusThreadId
      || focusPresent.has(dispatch.fromCharacterId)
      || focusPresent.has(dispatch.toCharacterId);
    const waits = isPlainObject(options?.waits) ? options.waits : {};
    const pausedWaits = isPlainObject(options?.pausedWaits) ? options.pausedWaits : {};
    const journeys = isPlainObject(options?.journeys) ? options.journeys : {};
    const lastWakes = isPlainObject(options?.lastWakes) ? options.lastWakes : {};
    const characterName = (id) => options?.characters?.[id]?.name || id;
    return {
      campaign: {
        name: c.campaign.name,
        system: c.campaign.system,
        tone: c.campaign.tone,
        premise: c.campaign.premise
      },
      session: { number: c.session.number, title: c.session.title },
      world: {
        currentLocation: w.currentLocation,
        region: w.region,
        inWorldDate: w.inWorldDate,
        timeOfDay: w.timeOfDay,
        weather: w.weather,
        day: w.day,
        minute: w.minute,
        beat: w.beat,
        lastWorldTurnBeat: w.lastWorldTurnBeat,
        lastWorldTurnDay: w.lastWorldTurnDay,
        nextWorldTurnBeat: w.nextWorldTurnBeat
      },
      party: c.party,
      waits: Object.fromEntries(Object.entries(waits)
        .filter(([id]) => inFocusParty(id))
        .map(([id, wait]) => [id, {
          character: characterName(id),
          activity: wait.activity,
          until: wait.until,
          reason: wait.reason,
          interruptible: wait.interruptible,
          tier: wait.tier,
          survivalMode: wait.survivalMode,
          interruptAt: wait.interruptAt,
          travel: wait.travel || null
        }])),
      pausedWaits: Object.fromEntries(Object.entries(pausedWaits)
        .filter(([id]) => inFocusParty(id))
        .map(([id, paused]) => [id, {
          character: characterName(id),
          activity: paused.activity,
          remainingMinutes: paused.remainingMinutes,
          tier: paused.tier,
          reason: paused.reason,
          note: paused.note
        }])),
      lastWakes: Object.fromEntries(Object.entries(lastWakes)
        .filter(([id]) => inFocusParty(id))
        .map(([id, wake]) => [id, {
          character: characterName(id),
          reason: wake.reason,
          at: wake.at,
          activity: wake.activity,
          note: wake.note
        }])),
      journey: (() => {
        const journey = focusThreadId ? journeys[focusThreadId] : null;
        if (!journey) return null;
        return {
          from: journey.from,
          to: journey.to,
          status: journey.status,
          remainingMinutes: journey.remainingMinutes,
          totalMinutes: journey.totalMinutes,
          travelElapsedMinutes: journey.travelElapsedMinutes,
          eta: journey.eta,
          danger: journey.danger,
          selfSufficient: journey.selfSufficient,
          pauseReason: journey.pauseReason
        };
      })(),
      quests: c.quests.filter((q) => inFocusThread(q.threadId) && (q.status === 'active' || q.status === 'offered' || q.pendingMerge)).map((q) => {
        const progress = questProgress(q);
        return {
          id: q.id,
          title: q.title,
          status: q.status,
          category: inferQuestCategory(q),
          objective: q.objective,
          giver: q.giver,
          threadId: q.threadId,
          rootId: q.rootId !== q.id ? q.rootId : '',
          parallel: !!q.parallel,
          pendingMerge: !!q.pendingMerge,
          mergeConflicts: (q.mergeConflicts || []).length,
          progress: progress.total ? `${progress.done}/${progress.total}` : '',
          stages: (q.stages || []).map((stage, index) => `${index + 1}.${stage.status}:${stage.text}`).join(' | ')
        };
      }),
      archivedQuests: c.quests.filter((q) => inFocusThread(q.threadId) && ['completed', 'failed', 'abandoned', 'declined'].includes(q.status)).length,
      links: (c.links || []).filter((link) => link.status !== 'closed' && (!options?.currentOnly || inFocusParty(link.a) || inFocusParty(link.b))).map((link) => ({
        id: link.id,
        kind: link.kind,
        a: link.a,
        b: link.b,
        direction: link.direction,
        mode: link.mode,
        delayMinutes: link.delayMinutes,
        privacy: link.privacy,
        fidelity: link.fidelity,
        receipt: link.receipt,
        status: link.status,
        conditions: truncate(link.conditions, 300),
        requiresItemA: link.requiresItemA,
        requiresItemB: link.requiresItemB,
        notes: truncate(link.notes, 300)
      })),
      dispatches: (c.dispatches || [])
        .filter((dispatch) => dispatch.status !== 'resolved' && inFocusDispatch(dispatch))
        .slice(-12)
        .map((dispatch) => ({
          id: dispatch.id,
          from: dispatch.fromCharacterId,
          to: dispatch.toCharacterId,
          fromThreadId: dispatch.fromThreadId,
          toThreadId: dispatch.toThreadId,
          status: dispatch.status,
          stale: !!dispatch.stale,
          body: truncate(dispatch.body, 300),
          notes: truncate(dispatch.notes, 300),
          sentAt: dispatch.sentAt?.label || '',
          deliverAt: dispatch.deliverAt?.label || '',
          quests: (dispatch.questSnapshots || []).map((snapshot) => ({
            snapshotId: snapshot.id,
            title: snapshot.title,
            category: inferQuestCategory(snapshot),
            status: snapshot.status,
            confirmation: snapshot.confirmation,
            targetQuestId: snapshot.targetQuestId,
            stages: truncate((snapshot.stages || []).map((stage) => `${stage.status}:${stage.text}`).join(' | '), 600)
          }))
        })),
      npcs: c.npcs.filter((n) => !options?.currentOnly || !n.threadId || n.threadId === focusThreadId).map((n) => ({
        id: n.id,
        name: n.name,
        attitude: n.attitude,
        location: n.location,
        status: n.status,
        agenda: n.agenda,
        inScene: !!n.inScene,
        threadId: n.threadId
      })),
      flags: c.flags,
      clocks: options?.currentOnly
        ? Object.fromEntries(Object.entries(c.clocks || {}).filter(([, clock]) => !clock?.threadId || clock.threadId === focusThreadId))
        : c.clocks,
      dmNotes: '',
      activeThreadId: options?.currentOnly && focusThreadId ? focusThreadId : c.activeThreadId,
      threads: (c.threads || [])
        .filter((thread) => !options?.currentOnly || thread.id === focusThreadId)
        .map((thread) => ({
          id: thread.id,
          name: thread.name,
          kind: thread.kind,
          status: thread.status,
          location: thread.location,
          present: thread.present,
          clock: thread.clock,
          beat: thread.beat,
          summary: truncate(thread.summary, 400),
          pending: (thread.pending || []).filter((entry) => entry.status !== 'resolved'),
          lastCycleId: thread.lastCycleId
        }))
    };
  }

  function worldLine(state) {
    const c = ensureCampaign(state);
    const w = c.world;
    return `${w.currentLocation} · ${formatWorldDate(w)} · ${formatWorldClock(w)} · ${w.weather}`;
  }

  /* ------------------------------------------------------------------ */
  /* Game object                                                        */
  /* ------------------------------------------------------------------ */

  function inferController(ch) {
    const player = String(ch?.player || '').toLowerCase();
    if (/you|human|^me$|玩家/.test(player)) return 'human';
    if (/subagent|player [a-z]|player\s*\d|^ai$|bot|ai player/.test(player)) return 'ai';
    return 'dm';
  }

  function defaultPlayers(characters) {
    const out = {};
    for (const [id, ch] of Object.entries(characters || {})) {
      const controller = inferController(ch);
      out[id] = { controller, enabled: controller === 'ai', api: null };
    }
    return out;
  }

  function createGame(options) {
    const opts = options || {};
    const requestedRulesetId = normalizeRulesetId(
      opts.rulesetId || opts.scenario?.rulesetId || opts.campaign?.rulesetId || opts.state?.campaign?.rulesetId
    );
    const requestedWorldviewId = normalizeWorldviewId(
      opts.worldviewId || opts.scenario?.worldviewId || opts.campaign?.worldviewId || opts.state?.campaign?.worldviewId
    );
    const state = ensureCampaign(opts.state || createCampaign({
      ...(opts.campaign || {}),
      rulesetId: requestedRulesetId,
      worldviewId: requestedWorldviewId
    }));
    const gameRulesetId = requestedRulesetId;
    const gameRuleset = rulesetById(gameRulesetId) || defaultRuleset();
    if (state.campaign.rulesetId !== gameRulesetId) {
      if (!state.campaign.system || state.campaign.system === 'D&D 5e SRD') state.campaign.system = gameRuleset.name;
      state.campaign.rulesetId = gameRulesetId;
    }
    const characters = {};
    const addCharacter = (raw) => {
      const rawRulesetId = normalizeRulesetId(raw?.rulesetId || gameRulesetId);
      if (rawRulesetId !== gameRulesetId) {
        throw new Error(`角色 ${raw?.id || raw?.name || '(unknown)'} 属于规则包 ${rawRulesetId}，当前战役是 ${gameRulesetId}；请先做适配转换。`);
      }
      const ch = normalizeCharacter({ ...raw, rulesetId: rawRulesetId });
      characters[ch.id] = ch;
    };
    for (const raw of opts.characters || []) addCharacter(raw);
    for (const raw of Object.values(opts.characterMap || {})) addCharacter(raw);
    if (!state.party.length) state.party = Object.keys(characters);
    for (const id of Object.keys(characters)) {
      if (!state.party.includes(id)) state.party.push(id);
    }
    const players = { ...defaultPlayers(characters), ...(opts.players || {}) };
    for (const id of Object.keys(characters)) {
      if (!players[id]) players[id] = { controller: inferController(characters[id]), enabled: false, api: null };
    }

    const sessions = Array.isArray(opts.sessions) && opts.sessions.length
      ? opts.sessions.map((s) => ({
          number: intOr(s.number, 1),
          title: s.title || `Session ${s.number || 1}`,
          file: s.file || '',
          content: s.content || `# Session ${s.number || 1} — ${s.title || ''}\n\n`
        }))
      : [{
          number: 1,
          title: state.session.title || 'Session 1',
          file: '',
          content: `# Session 1 — ${state.session.title || 'Session 1'}\n\n`
        }];
    sessions.sort((a, b) => a.number - b.number);

    const game = {
      format: FORMAT_GAME,
      version: 1,
      id: opts.id || `${slugify(state.campaign.name)}-${Date.now().toString(36)}`,
      title: opts.title || state.campaign.name,
      rulesetId: gameRulesetId,
      worldviewId: requestedWorldviewId,
      createdAt: opts.createdAt || nowIso(),
      updatedAt: nowIso(),
      state,
      characters,
      players,
      memories: [],
      readings: {},
      plans: {},
      waits: {},
      pausedWaits: {},
      journeys: {},
      lastWakes: {},
      worldLog: [],
      worldLogSeq: 0,
      worldEvents: [],
      worldEventSeq: 0,
      worldBrief: null,
      worldTurns: [],
      timeSkips: [],
      worldTurnDue: { due: false, reasons: [], requestedAt: null },
      rolls: Array.isArray(opts.rolls) ? opts.rolls.map(normalizeRoll) : [],
      sessions,
      campaignNotes: opts.campaignNotes || '',
      chat: Array.isArray(opts.chat) ? opts.chat.map((m) => ({ ...m, id: m.id || uid('msg'), ts: m.ts || nowIso() })) : [],
      backups: [],
      activeCharacterId: opts.activeCharacterId || '',
      meta: opts.meta || { source: 'new' },
      scenario: opts.scenario ? deepClone(opts.scenario) : null
    };
    const humans = Object.entries(players).filter(([, p]) => p.controller === 'human').map(([id]) => id);
    if (!game.activeCharacterId || !characters[game.activeCharacterId]) {
      game.activeCharacterId = humans[0] || Object.keys(characters)[0] || '';
    }
    return ensureGame(game);
  }

  function createGameFromSeed(seed) {
    if (!seed || !seed.campaign) throw new Error('seed is missing campaign data');
    const game = createGame({
      state: seed.campaign,
      characterMap: seed.characters || {},
      rolls: seed.rolls || [],
      sessions: seed.sessions || [],
      campaignNotes: seed.campaignNotes || '',
      meta: {
        source: 'seed',
        seedTitle: seed.campaign?.campaign?.name || 'Example campaign',
        contentBuiltAt: seed.manifest?.syncedAt || null
      }
    });
    game.title = seed.campaign?.campaign?.name || game.title;
    game.meta.source = 'seed';
    return game;
  }

  function ensureGame(game) {
    const g = isPlainObject(game) ? deepClone(game) : createGame();
    g.format = FORMAT_GAME;
    g.version = 1;
    g.id = g.id || `${slugify(g.title || 'game')}-${Date.now().toString(36)}`;
    g.createdAt = g.createdAt || nowIso();
    g.updatedAt = g.updatedAt || nowIso();
    g.state = ensureCampaign(g.state);
    g.rulesetId = normalizeRulesetId(g.rulesetId || game?.scenario?.rulesetId || g.state.campaign.rulesetId);
    g.worldviewId = normalizeWorldviewId(g.worldviewId || game?.scenario?.worldviewId || g.state.campaign.worldviewId);
    g.state.campaign.worldviewId = g.worldviewId;
    const activeRuleset = rulesetById(g.rulesetId) || defaultRuleset();
    g.state.campaign.rulesetId = g.rulesetId;
    if (!g.state.campaign.system || g.state.campaign.system === 'D&D 5e SRD') g.state.campaign.system = activeRuleset.name;
    g.characters = {};
    if (isPlainObject(game?.characters)) {
      for (const [id, raw] of Object.entries(game.characters)) {
        const ch = normalizeCharacter({ ...raw, id: raw?.id || id, rulesetId: raw?.rulesetId || g.rulesetId });
        g.characters[ch.id] = ch;
      }
    }
    g.state.party = (Array.isArray(g.state.party) ? g.state.party : []).filter((id) => g.characters[id]);
    if (!g.state.party.length) g.state.party = Object.keys(g.characters);
    for (const id of Object.keys(g.characters)) {
      if (!g.state.party.includes(id)) g.state.party.push(id);
    }
    const inferred = defaultPlayers(g.characters);
    g.players = isPlainObject(game?.players) ? { ...inferred, ...game.players } : inferred;
    for (const id of Object.keys(g.characters)) {
      const p = g.players[id] || {};
      g.players[id] = {
        controller: ['human', 'ai', 'dm'].includes(p.controller) ? p.controller : inferred[id]?.controller || 'dm',
        enabled: p.enabled !== undefined ? !!p.enabled : inferred[id]?.controller === 'ai',
        api: sanitizePlayerApiOverride(p.api)
      };
    }
    for (const id of Object.keys(g.players)) {
      if (!g.characters[id]) delete g.players[id];
    }
    g.offstageCharacters = normalizeOffstageCharacters(game?.offstageCharacters, g);
    g.waits = normalizeWaits(game?.waits);
    g.pausedWaits = normalizePausedWaits(game?.pausedWaits, g);
    g.journeys = normalizeJourneys(game?.journeys, g);
    g.lastWakes = normalizeLastWakes(game?.lastWakes);
    for (const id of Object.keys(g.waits)) {
      if (!g.characters[id]) delete g.waits[id];
    }
    for (const id of Object.keys(g.lastWakes)) {
      if (!g.characters[id]) delete g.lastWakes[id];
    }
    g.memories = normalizeMemories(game?.memories);
    g.readings = normalizeReadings(game?.readings, g.characters, g.state.books);
    g.plans = normalizePlans(game?.plans);
    g.worldLog = normalizeWorldLog(game?.worldLog, game?.worldLogSeq);
    g.worldLogSeq = Math.max(intOr(game?.worldLogSeq, 0), ...g.worldLog.map((entry) => intOr(entry.seq, 0)), 0);
    g.worldEvents = normalizeWorldEvents(game?.worldEvents);
    g.worldEventSeq = Math.max(intOr(game?.worldEventSeq, 0), ...g.worldEvents.map((event) => intOr(event.seq, 0)), 0);
    g.worldBrief = normalizeWorldBrief(game?.worldBrief);
    g.worldTurns = normalizeWorldTurns(game?.worldTurns);
    g.timeSkips = normalizeTimeSkips(game?.timeSkips);
    g.worldTurnDue = normalizeWorldTurnDue(game?.worldTurnDue);
    g.rolls = Array.isArray(g.rolls) ? g.rolls.map(normalizeRoll) : [];
    g.xpAwards = Array.isArray(g.xpAwards) ? g.xpAwards : [];
    g.levelUps = Array.isArray(g.levelUps) ? g.levelUps : [];
    g.sessionEventClaims = isPlainObject(g.sessionEventClaims) ? g.sessionEventClaims : {};
    g.questXpClaims = isPlainObject(g.questXpClaims) ? g.questXpClaims : {};
    g.sessions = Array.isArray(g.sessions) && g.sessions.length
      ? g.sessions.map((s) => ({
          number: intOr(s.number, 1),
          title: s.title || `Session ${s.number || 1}`,
          file: s.file || '',
          content: s.content || `# Session ${s.number} — ${s.title || ''}\n\n`,
          planId: oneLine(s.planId, 80),
          summary: String(s.summary || ''),
          xpAwarded: isPlainObject(s.xpAwarded) ? s.xpAwarded : {},
          startedAt: oneLine(s.startedAt, 40),
          endedAt: oneLine(s.endedAt, 40)
        })).sort((a, b) => a.number - b.number)
      : [{
          number: g.state.session.number,
          title: g.state.session.title,
          file: '',
          content: `# Session ${g.state.session.number} — ${g.state.session.title}\n\n`,
          planId: '',
          summary: '',
          xpAwarded: {},
          startedAt: g.state.session.startedAt || '',
          endedAt: ''
        }];
    g.campaignNotes = g.campaignNotes == null ? '' : String(g.campaignNotes);
    g.chat = Array.isArray(g.chat) ? g.chat : [];
    g.backups = Array.isArray(g.backups)
      ? g.backups.map((b) => {
          if (!isPlainObject(b)) return b;
          const clean = scrubSecretFields(deepClone(b));
          clean.players = clean.players ? sanitizePlayersMap(clean.players) : clean.players;
          return clean;
        })
      : [];
    g.title = g.title || g.state.campaign.name || 'Untitled Campaign';
    g.scenario = isPlainObject(game?.scenario)
      ? scrubSecretFields(deepClone(game.scenario))
      : null;
    if (g.scenario) g.scenario.rulesetId = g.rulesetId;
    g.meta = isPlainObject(g.meta) ? g.meta : { source: 'imported' };
    const rulesetMismatches = Object.entries(g.characters)
      .filter(([, ch]) => ch.rulesetId !== g.rulesetId)
      .map(([id, ch]) => `${id}:${ch.rulesetId}`);
    if (rulesetMismatches.length) g.meta.rulesetMismatches = rulesetMismatches;
    else delete g.meta.rulesetMismatches;
    if (g.meta.reasoningTrace) g.meta.reasoningTrace = normalizeReasoningTrace(g.meta.reasoningTrace);
    ensureWorldFs(g);
    const humans = Object.entries(g.players).filter(([, p]) => p.controller === 'human').map(([id]) => id);
    if (!g.activeCharacterId || !g.characters[g.activeCharacterId]) {
      g.activeCharacterId = humans[0] || Object.keys(g.characters)[0] || '';
    }
    ensureThreads(g);
    g.survival = normalizeSurvivalState(g.survival, g);
    migrateLegacyTravelWaits(g);
    autoMergePendingQuests(g);
    deliverDueDispatches(g);
    if (g.state.cycle) g.state.cycle = null;
    return g;
  }

  function normalizeRoll(raw) {
    const r = isPlainObject(raw) ? deepClone(raw) : {};
    r.id = r.id || uuid();
    r.ts = r.ts || nowIso();
    r.expression = r.expression || '1d20';
    r.reason = r.reason || null;
    r.dc = r.dc == null || r.dc === '' ? null : Number.isFinite(Number(r.dc)) ? Math.max(1, Math.trunc(Number(r.dc))) : null;
    r.secret = !!r.secret;
    r.mode = r.mode || null;
    r.criticalMode = r.criticalMode === 'narrative' ? 'narrative' : null;
    r.check = isPlainObject(r.check) ? deepClone(r.check) : null;
    r.count = intOr(r.count, 1);
    r.results = Array.isArray(r.results)
      ? r.results.map((x) => ({
          parts: Array.isArray(x?.parts) ? x.parts : [],
          total: intOr(x?.total, 0),
          nat20: !!x?.nat20,
          nat1: !!x?.nat1
        }))
      : [];
    return r;
  }

  function touchGame(game) {
    game.updatedAt = nowIso();
    game.state.campaign.updatedAt = game.updatedAt;
    return game;
  }

  function addApiUsage(game, role, usage) {
    if (!game || !isPlainObject(usage)) return null;
    const promptTokens = Math.max(0, intOr(
      usage.prompt_tokens ?? usage.input_tokens ?? usage.promptTokens,
      0
    ));
    const completionTokens = Math.max(0, intOr(
      usage.completion_tokens ?? usage.output_tokens ?? usage.completionTokens,
      0
    ));
    const totalTokens = Math.max(0, intOr(
      usage.total_tokens ?? usage.totalTokens,
      promptTokens + completionTokens
    ));
    if (!promptTokens && !completionTokens && !totalTokens) return null;
    const key = ['dm', 'worldDm', 'player', 'scenario', 'character', 'adapt', 'archivist'].includes(role)
      ? role
      : 'other';
    game.usage = isPlainObject(game.usage) ? game.usage : {};
    const entry = isPlainObject(game.usage[key])
      ? game.usage[key]
      : { promptTokens: 0, completionTokens: 0, totalTokens: 0, cachedPromptTokens: 0, calls: 0 };
    entry.promptTokens += promptTokens;
    entry.completionTokens += completionTokens;
    entry.totalTokens += totalTokens;
    entry.cachedPromptTokens += Math.max(0, intOr(
      usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens,
      0
    ));
    entry.calls += 1;
    entry.updatedAt = nowIso();
    game.usage[key] = entry;
    touchGame(game);
    return entry;
  }
