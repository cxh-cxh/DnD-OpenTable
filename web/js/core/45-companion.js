// Slice: NPC companion lifecycle, offstage archive and lightweight NPC mirror. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/companions.md
  const COMPANION_LOYALTIES = ['loyal', 'steady', 'wavering', 'hostile'];
  const COMPANION_HISTORY_KINDS = ['join', 'battle', 'leave', 'note'];

  function companionLoyaltyLabel(loyalty) {
    return {
      loyal: '忠诚',
      steady: '稳定合作',
      wavering: '动摇',
      hostile: '敌对/随时可能背叛'
    }[loyalty] || '稳定合作';
  }

  function normalizeCompanionMeta(raw, fallbackClock) {
    if (!isPlainObject(raw)) return null;
    const clock = normalizeThreadClock(
      fallbackClock || raw.joinedAt || { day: 1, minute: 480 },
      { day: 1, minute: 480 }
    );
    const history = [];
    for (const value of (Array.isArray(raw.history) ? raw.history.slice(-20) : [])) {
      if (!isPlainObject(value)) continue;
      const kind = COMPANION_HISTORY_KINDS.includes(value.kind) ? value.kind : 'note';
      const text = truncate(String(value.text || ''), 300);
      if (!text) continue;
      history.push({
        at: normalizeThreadClock(value.at, clock),
        kind,
        text,
        key: oneLine(value.key, 120)
      });
    }
    return {
      loyalty: COMPANION_LOYALTIES.includes(raw.loyalty) ? raw.loyalty : 'steady',
      bond: truncate(String(raw.bond || '').trim(), 600),
      questIds: uniqueStrings(raw.questIds, 12, 80),
      publicNote: truncate(String(raw.publicNote || '').trim(), 600),
      dmNote: truncate(String(raw.dmNote || ''), 2000),
      joinedAt: normalizeThreadClock(raw.joinedAt, clock),
      joinedLocation: oneLine(raw.joinedLocation, 160),
      source: ['npc', 'created', 'restored'].includes(raw.source) ? raw.source : 'created',
      npcId: oneLine(raw.npcId, 80),
      history
    };
  }

  function resolveCompanionTargetThread(game, args, ctx) {
    const requested = oneLine(args.thread_id, 80);
    const thread = requested
      ? threadById(game, requested)
      : (ctx?.headlessThreadId ? threadById(game, ctx.headlessThreadId) : null)
        || (ctx?.threadId ? threadById(game, ctx.threadId) : null)
        || activeThread(game);
    if (!thread || thread.status === 'closed') {
      throw new Error(`target thread is closed or missing: ${requested || '(current)'}`);
    }
    if (thread.pendingMergeInto) {
      throw new Error(`target thread has a pending merge into ${thread.pendingMergeInto}; merge it first`);
    }
    if ((thread.present || []).length >= 24) {
      throw new Error('target thread already has 24 characters');
    }
    assertRoundBoundary(thread, 'join a companion');
    return thread;
  }

  function companionMetaFromJoinArgs(args, clock, location, source, npcId) {
    return normalizeCompanionMeta({
      loyalty: args.loyalty,
      bond: args.bond,
      questIds: args.quest_ids,
      publicNote: args.public_note,
      dmNote: args.dm_note,
      joinedAt: clock,
      joinedLocation: location,
      source,
      npcId,
      history: [{
        at: clock,
        kind: 'join',
        text: source === 'npc' ? '由 NPC 提升加入队伍' : '加入队伍',
        key: ''
      }]
    }, clock);
  }

  function applyCompanionHpAndAc(ch, args) {
    if (args.hp !== undefined) {
      const max = Math.max(1, intOr(args.hp, ch.combat.hp.max));
      ch.combat.hp = { current: max, max, temp: 0 };
      ch.resources.hp = { ...ch.combat.hp };
    }
    if (args.ac !== undefined) ch.combat.ac = Math.max(0, intOr(args.ac, ch.combat.ac));
  }

  function joinCompanion(game, args, ctx) {
    const a = isPlainObject(args) ? args : {};
    if (!campaignHasStarted(game)) throw new Error('campaign has not started; use character create at setup');
    const target = resolveCompanionTargetThread(game, a, ctx);
    const requestedNpcId = oneLine(a.npc_id, 80);
    const key = slugify(requestedNpcId || a.id || a.name || '');
    if (!key) throw new Error('companion join requires an id, name or npc_id');
    if (game.offstageCharacters?.[key]) {
      const ch = restoreCompanion(game, key, a, target);
      return { character: ch, thread: target, source: 'restored' };
    }
    if (game.characters[key]) throw new Error(`companion target already has an active character: ${key}`);
    const ruleset = rulesetFor(game);
    const progression = ruleset.progression?.mode === 'xp_levels' ? basicProgression(20) : undefined;
    let source = 'created';
    let ch;

    const npc = (game.state.npcs || []).find((entry) => entry.id === key);
    if (requestedNpcId && !npc) {
      throw new Error(`NPC not found: ${requestedNpcId}`);
    }
    if (npc) {
      if (npc.inScene && npc.threadId && npc.threadId !== target.id) {
        throw new Error(`NPC ${npc.id} is in another line; move them or set in_scene:false first`);
      }
      if (['dead', 'missing'].includes(String(npc.status || '').toLowerCase()) || intOr(npc.hp?.current, 1) <= 0) {
        throw new Error(`NPC ${npc.id} is dead and cannot join`);
      }
      ch = newCharacter(key, {
        name: npc.name || a.name || key,
        rulesetId: ruleset.id,
        race: a.race,
        class: a.class,
        level: a.level,
        abilities: a.abilities,
        attributes: a.attributes,
        resources: a.resources,
        skills: a.skills,
        ac: npc.ac || a.ac,
        progression
      });
      if (isPlainObject(npc.hp)) {
        const max = Math.max(1, intOr(npc.hp.max, 1));
        ch.combat.hp = {
          current: clamp(intOr(npc.hp.current, max), 0, max),
          max,
          temp: 0
        };
        ch.resources.hp = { ...ch.combat.hp };
      }
      ch.attacks = Array.isArray(npc.attacks)
        ? npc.attacks.slice(0, 12).map((attack) => ({
            name: attack.name,
            bonus: attack.bonus,
            damage: attack.damage
          }))
        : [];
      ch.combat.conditions = uniqueStrings(npc.conditions, 24, 80);
      ch.companion = companionMetaFromJoinArgs(a, target.clock, target.location, 'npc', npc.id);
      if (npc.notes) {
        ch.companion.dmNote = truncate(
          `${ch.companion.dmNote ? `${ch.companion.dmNote}\n` : ''}${npc.notes}`,
          2000
        );
      }
      ch.companion = normalizeCompanionMeta(ch.companion, target.clock);
      game.characters[key] = ch;
      game.players[key] = { controller: 'dm', enabled: false, api: null };
      game.state.npcs = game.state.npcs.filter((entry) => entry !== npc);
      source = 'npc';
    } else {
      const npcCollision = (game.state.npcs || []).find((entry) => entry.id === key);
      if (npcCollision) throw new Error(`NPC ${key} exists; use npc_id to promote it`);
      const name = oneLine(a.name, 120) || key;
      if (!name || name === 'untitled') throw new Error('companion join requires a name or npc_id');
      ch = newCharacter(key, {
        name,
        rulesetId: ruleset.id,
        race: a.race,
        class: a.class,
        level: a.level,
        abilities: a.abilities,
        attributes: a.attributes,
        resources: a.resources,
        skills: a.skills,
        ac: a.ac,
        progression
      });
      applyCompanionHpAndAc(ch, a);
      ch.companion = companionMetaFromJoinArgs(a, target.clock, target.location, 'created', '');
      game.characters[key] = ch;
      game.players[key] = { controller: 'dm', enabled: false, api: null };
    }

    if (!game.state.party.includes(key)) game.state.party.push(key);
    moveCharactersToThread(game, [key], target.id, { reason: 'companion-join', note: `companion ${key} joined` });
    ensureSurvivalEntry(game, key);
    ensureThreads(game);
    reconcileMainThread(game);
    appendWorldLog(game, {
      kind: 'npc',
      summary: `${ch.name}（${key}）加入队伍 @ ${target.name}`,
      threadId: target.id,
      at: target.clock,
      location: target.location,
      tags: ['companion', 'join']
    });
    touchGame(game);
    return { character: ch, thread: target, source };
  }

  function buildCompanionNpcMirror(game, ch, options) {
    const opts = options || {};
    const thread = opts.thread || characterThread(game, ch.id) || activeThread(game);
    const clock = thread?.clock || worldClockSnapshot(game.state.world);
    const reason = opts.reason || 'other';
    const attitude = opts.attitude || (reason === 'betrayed' ? 'hostile' : 'neutral');
    const status = reason === 'dead' ? 'dead' : reason === 'captured' ? 'captured' : '';
    const inScene = opts.stayInScene === true;
    const hp = reason === 'dead'
      ? { current: 0, max: Math.max(1, intOr(ch.combat.hp.max, 1)) }
      : { current: intOr(ch.combat.hp.current, 0), max: Math.max(1, intOr(ch.combat.hp.max, 1)) };
    const history = deepClone(ch.companion?.history || []);
    const line = `[前队友] ${ch.name}：${reason}${opts.note ? ` — ${opts.note}` : ''}；共同经历 ${history.filter((entry) => entry.kind === 'battle').length} 场战斗`;
    const notes = truncate([String(ch.notes || '').trim(), line].filter(Boolean).join('\n'), 4000);
    return {
      id: ch.id,
      name: ch.name,
      attitude,
      location: opts.location || thread?.location || game.state.world.currentLocation,
      notes,
      status,
      inScene,
      threadId: inScene ? (thread?.id || '') : '',
      hp,
      ac: intOr(ch.combat.ac, 10),
      attacks: (ch.attacks || []).slice(0, 12).map((attack) => ({
        name: attack.name,
        bonus: attack.bonus,
        damage: attack.damage
      })),
      conditions: uniqueStrings(ch.combat.conditions, 24, 80),
      role: ch.class || '',
      tags: ['former-companion'],
      companion: {
        characterId: ch.id,
        loyalty: ch.companion?.loyalty || 'steady',
        bond: ch.companion?.bond || '',
        questIds: deepClone(ch.companion?.questIds || []),
        publicNote: ch.companion?.publicNote || '',
        dmNote: ch.companion?.dmNote || '',
        joinedAt: ch.companion?.joinedAt,
        leftAt: clock,
        reason,
        history
      }
    };
  }

  function demoteInSceneNpcsForThread(game, threadId) {
    const id = oneLine(threadId, 80);
    if (!id) return;
    for (const npc of game.state.npcs || []) {
      if (npc.inScene && npc.threadId === id) {
        npc.inScene = false;
        npc.threadId = '';
      }
    }
    for (const archive of Object.values(game.offstageCharacters || {})) {
      if (archive.offstage?.inScene && archive.offstage.threadId === id) {
        archive.offstage.inScene = false;
        archive.offstage.threadId = '';
      }
    }
  }

  function closeEmptyCompanionSideThreads(game) {
    const closed = [];
    for (const thread of game.state.threads || []) {
      if (thread.kind === 'main' || thread.status === 'closed') continue;
      if ((thread.present || []).length) continue;
      if (thread.pendingMergeInto) continue;
      demoteInSceneNpcsForThread(game, thread.id);
      thread.status = 'closed';
      thread.summary = thread.summary || '所有角色已离开这条线。';
      closed.push(thread.id);
      if (game.state.activeThreadId === thread.id) game.state.activeThreadId = '';
    }
    if (closed.length) reconcileMainThread(game);
    return closed;
  }

  function archiveCompanion(game, id, options) {
    const ch = game.characters[id];
    if (!ch?.companion) throw new Error(`character ${id} is not a DM companion`);
    if (game.players[id]?.controller !== 'dm') throw new Error(`character ${id} is not DM-controlled`);
    const opts = options || {};
    const thread = opts.thread || characterThread(game, id) || activeThread(game);
    const clock = thread?.clock || worldClockSnapshot(game.state.world);
    const reason = opts.reason || 'dismissed';
    ch.companion.history = (ch.companion.history || []).slice(-19);
    ch.companion.history.push({
      at: clock,
      kind: 'leave',
      text: `${reason}${opts.note ? `：${opts.note}` : ''}`,
      key: ''
    });
    ch.companion = normalizeCompanionMeta(ch.companion, clock);
    if (reason === 'dead') {
      ch.combat.hp = { current: 0, max: Math.max(1, intOr(ch.combat.hp.max, 1)), temp: 0 };
      if (isPlainObject(ch.resources?.hp)) ch.resources.hp = { ...ch.combat.hp };
    }
    const npc = buildCompanionNpcMirror(game, ch, {
      ...opts,
      reason,
      thread,
      stayInScene: opts.stayInScene
    });
    const beforeNpcs = deepClone(game.state.npcs || []);
    game.state.npcs = (game.state.npcs || []).filter((entry) => entry.id !== id);
    game.state.npcs.push(npc);
    try {
      syncNpcWorldFile(game, npc, { name: npc.name, notes: npc.notes }, thread);
    } catch (e) {
      game.state.npcs = beforeNpcs;
      throw e;
    }
    const archive = {
      character: deepClone(ch),
      player: { controller: 'dm', enabled: false, api: null },
      survival: isPlainObject(game.survival?.[id]) ? deepClone(game.survival[id]) : null,
      readings: isPlainObject(game.readings?.[id]) ? deepClone(game.readings[id]) : null,
      plan: isPlainObject(game.plans?.[id]) ? deepClone(game.plans[id]) : null,
      memories: (game.memories || []).filter((memory) => memory.characterId === id).map((memory) => deepClone(memory)),
      archivedAt: nowIso(),
      offstage: {
        reason,
        note: opts.note || '',
        location: npc.location,
        threadId: npc.threadId || thread?.id || '',
        inScene: npc.inScene,
        attitude: npc.attitude,
        at: clock
      }
    };
    removeCharactersFromThreads(game, [id], {
      reason: 'companion-leave',
      at: clock,
      note: `${ch.name} left the party`,
      threadId: thread?.id,
      location: thread?.location
    });
    game.offstageCharacters = game.offstageCharacters || {};
    game.offstageCharacters[id] = archive;
    delete game.characters[id];
    delete game.players[id];
    delete game.survival[id];
    delete game.readings[id];
    delete game.plans[id];
    game.memories = (game.memories || []).filter((memory) => memory.characterId !== id);
    delete game.waits[id];
    delete game.pausedWaits[id];
    delete game.lastWakes[id];
    game.state.party = game.state.party.filter((entry) => entry !== id);
    if (game.activeCharacterId === id) {
      game.activeCharacterId = Object.keys(game.characters)[0] || '';
    }
    closeEmptyCompanionSideThreads(game);
    ensureThreads(game);
    appendWorldLog(game, {
      kind: 'npc',
      summary: `${npc.name}（${id}）离队：${reason}${npc.inScene ? `，仍在 ${npc.location}` : ` @ ${npc.location}`}`,
      threadId: thread?.id,
      at: clock,
      location: npc.location,
      tags: ['companion', 'leave', reason]
    });
    touchGame(game);
    return { archive, npc, thread };
  }

  function offstageCompanionView(game, id) {
    const archive = game.offstageCharacters?.[id] || null;
    const npc = (game.state.npcs || []).find((entry) => entry.id === id) || null;
    if (!archive && !npc?.companion?.characterId) return null;
    return {
      archive,
      npc,
      location: npc?.location || archive?.offstage?.location || '',
      status: npc?.status || (archive?.offstage?.reason === 'dead' ? 'dead' : ''),
      attitude: npc?.attitude || archive?.offstage?.attitude || 'neutral',
      inScene: npc ? npc.inScene === true : archive?.offstage?.inScene === true,
      threadId: npc?.threadId || archive?.offstage?.threadId || ''
    };
  }

  function restoreCompanion(game, id, args, target) {
    const archive = game.offstageCharacters?.[id];
    if (!archive) throw new Error(`offstage companion not found: ${id}`);
    const npc = (game.state.npcs || []).find((entry) => entry.id === id) || null;
    const npcThread = npc?.threadId ? threadById(game, npc.threadId) : null;
    const npcInScene = npc?.inScene === true && !!npcThread && npcThread.status !== 'closed';
    if (npc?.inScene && !npcInScene) {
      npc.inScene = false;
      npc.threadId = '';
    }
    const archiveThread = archive.offstage?.threadId ? threadById(game, archive.offstage.threadId) : null;
    const archiveInScene = archive.offstage?.inScene === true && !!archiveThread && archiveThread.status !== 'closed';
    const currentInScene = npc ? npcInScene : archiveInScene;
    const currentThreadId = npc
      ? (npcInScene ? npc.threadId : '')
      : (archiveInScene ? archive.offstage.threadId : '');
    if (currentInScene && currentThreadId && currentThreadId !== target.id) {
      throw new Error(`former companion is in another line (${currentThreadId}); rejoin them there or set the NPC in_scene:false`);
    }
    const status = String(npc?.status || '').toLowerCase();
    const archivedDead = !npc && (
      archive.offstage?.reason === 'dead'
      || intOr(archive.character?.combat?.hp?.current, 1) <= 0
    );
    if (['dead', 'missing'].includes(status) || archivedDead || (npc && intOr(npc.hp?.current, 1) <= 0)) {
      throw new Error(`NPC ${id} is dead and cannot join`);
    }
    const ch = normalizeCharacter(deepClone(archive.character));
    if (ch.rulesetId !== rulesetFor(game).id) {
      throw new Error(`companion ${id} belongs to ruleset ${ch.rulesetId}, current campaign is ${rulesetFor(game).id}`);
    }
    if (npc) {
      if (isPlainObject(npc.hp)) {
        const max = Math.max(1, intOr(npc.hp.max, ch.combat.hp.max));
        ch.combat.hp = {
          current: clamp(intOr(npc.hp.current, ch.combat.hp.current), 0, max),
          max,
          temp: 0
        };
        ch.resources.hp = { ...ch.combat.hp };
      }
      if (npc.ac !== undefined) ch.combat.ac = Math.max(0, intOr(npc.ac, ch.combat.ac));
      if (npc.conditions !== undefined) ch.combat.conditions = uniqueStrings(npc.conditions, 24, 80);
    }
    ch.companion = normalizeCompanionMeta(ch.companion, target.clock);
    if (npc?.notes) {
      const note = truncate(String(npc.notes), 2000);
      if (!ch.companion.dmNote.includes(note)) {
        ch.companion.dmNote = truncate(
          [ch.companion.dmNote, note].filter(Boolean).join('\n'),
          2000
        );
      }
    }
    ch.companion.history = (ch.companion.history || []).slice(-19);
    ch.companion.history.push({
      at: target.clock,
      kind: 'join',
      text: '重新加入队伍',
      key: ''
    });
    game.characters[id] = ch;
    game.players[id] = { controller: 'dm', enabled: false, api: null };
    if (archive.survival && survivalEnabled(game)) {
      const entry = normalizeSurvivalEntry(archive.survival, game, id, survivalRules(game));
      const clock = target.clock;
      const low = survivalRules(game)?.lowThreshold || 25;
      entry.lastSettledAt = clock;
      entry.satietyLowSince = entry.satiety < low ? clock : null;
      entry.energyLowSince = entry.energy < low ? clock : null;
      entry.satietyZeroSince = entry.satiety <= 0 ? clock : null;
      entry.energyZeroSince = entry.energy <= 0 ? clock : null;
      game.survival[id] = entry;
    } else {
      ensureSurvivalEntry(game, id);
    }
    if (archive.readings) {
      game.readings = game.readings || {};
      const restored = normalizeReadings({ [id]: archive.readings }, game.characters, game.state.books)[id];
      if (restored) game.readings[id] = restored;
    }
    if (archive.plan) {
      game.plans = game.plans || {};
      const plan = normalizePlans({ [id]: archive.plan })[id];
      if (plan) game.plans[id] = plan;
    }
    if (Array.isArray(archive.memories) && archive.memories.length) {
      game.memories = normalizeMemories([...(game.memories || []), ...archive.memories]);
    }
    delete game.offstageCharacters[id];
    if (npc) game.state.npcs = game.state.npcs.filter((entry) => entry !== npc);
    if (!game.state.party.includes(id)) game.state.party.push(id);
    moveCharactersToThread(game, [id], target.id, { reason: 'companion-join', note: `companion ${id} restored` });
    ensureThreads(game);
    reconcileMainThread(game);
    appendWorldLog(game, {
      kind: 'npc',
      summary: `${ch.name}（${id}）重新加入队伍 @ ${target.name}`,
      threadId: target.id,
      at: target.clock,
      location: target.location,
      tags: ['companion', 'join', 'restore']
    });
    touchGame(game);
    return ch;
  }

  function updateCompanion(game, args) {
    const id = slugify(args.id || '');
    if (!id) throw new Error('companion update requires id');
    const active = game.characters[id];
    const archive = game.offstageCharacters?.[id];
    if (!active?.companion && !archive) throw new Error(`companion not found: ${id}`);
    const target = active?.companion || archive.character.companion;
    if (args.loyalty !== undefined) {
      if (!COMPANION_LOYALTIES.includes(args.loyalty)) {
        throw new Error(`invalid companion loyalty: ${args.loyalty}`);
      }
      target.loyalty = args.loyalty;
    }
    if (args.bond !== undefined) target.bond = truncate(String(args.bond || '').trim(), 600);
    if (args.public_note !== undefined) target.publicNote = truncate(String(args.public_note || '').trim(), 600);
    if (args.dm_note !== undefined) target.dmNote = truncate(String(args.dm_note || ''), 2000);
    if (args.quest_ids !== undefined) {
      const ids = uniqueStrings(args.quest_ids, 12, 80);
      for (const questId of ids) {
        if (!(game.state.quests || []).some((quest) => quest.id === questId)) {
          throw new Error(`unknown quest id: ${questId}`);
        }
      }
      target.questIds = ids;
    }
    if (args.note) {
      target.history = (target.history || []).slice(-19);
      target.history.push({
        at: active
          ? (characterThread(game, id)?.clock || worldClockSnapshot(game.state.world))
          : archive.offstage.at,
        kind: 'note',
        text: truncate(String(args.note), 300),
        key: ''
      });
    }
    if (active) {
      active.companion = normalizeCompanionMeta(
        target,
        characterThread(game, id)?.clock || worldClockSnapshot(game.state.world)
      );
      touchGame(game);
      return { id, active: true };
    }
    archive.character.companion = normalizeCompanionMeta(target, archive.offstage.at);
    const npc = (game.state.npcs || []).find((entry) => entry.id === id);
    if (npc) {
      npc.companion = {
        ...(npc.companion || {}),
        ...deepClone(archive.character.companion)
      };
      if (args.attitude !== undefined) npc.attitude = args.attitude;
      const noteParts = [];
      if (args.note !== undefined) noteParts.push(args.note);
      if (args.dm_note !== undefined) noteParts.push(args.dm_note);
      for (const part of noteParts) {
        if (!part) continue;
        const text = String(part);
        if (!String(npc.notes || '').includes(text)) {
          npc.notes = truncate([npc.notes, text].filter(Boolean).join('\n'), 4000);
        }
      }
      syncNpcWorldFile(game, npc, { name: npc.name, notes: npc.notes }, threadById(game, npc.threadId) || null);
    }
    touchGame(game);
    return { id, active: false };
  }

  function listCompanions(game, args) {
    const active = [];
    for (const [id, ch] of Object.entries(game.characters || {})) {
      if (!ch.companion) continue;
      const thread = characterThread(game, id);
      const questIds = ch.companion.questIds || [];
      active.push({
        id,
        name: ch.name,
        loyalty: ch.companion.loyalty,
        line: thread?.name || '',
        location: thread?.location || '',
        hp: ch.combat.hp,
        bond: ch.companion.bond,
        questIds,
        questTitles: questIds.map(
          (questId) => (game.state.quests || []).find((quest) => quest.id === questId)?.title || questId
        )
      });
    }
    const offstage = [];
    if (args.offstage === true) {
      for (const [id, archive] of Object.entries(game.offstageCharacters || {})) {
        const view = offstageCompanionView(game, id);
        if (!view) continue;
        const questIds = archive.character.companion?.questIds || [];
        offstage.push({
          id,
          name: archive.character.name,
          reason: view.archive?.offstage?.reason || 'other',
          location: view.location,
          status: view.status,
          attitude: view.attitude,
          archivedAt: archive.archivedAt || '',
          lastHistory: (archive.character.companion?.history || []).slice(-1)[0]?.text || '',
          questIds,
          questTitles: questIds.map(
            (questId) => (game.state.quests || []).find((quest) => quest.id === questId)?.title || questId
          )
        });
      }
      offstage.sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)));
      offstage.splice(20);
    }
    return { active, offstage };
  }

  function recordCompanionHistory(game, id, kind, text, options) {
    const ch = game.characters?.[id];
    if (!ch?.companion) return null;
    const opts = options || {};
    if (opts.key && (ch.companion.history || []).some((entry) => entry.key === opts.key && entry.kind === kind)) {
      return null;
    }
    ch.companion.history = (ch.companion.history || []).slice(-19);
    const entry = {
      at: normalizeThreadClock(opts.at || worldClockSnapshot(game.state.world), { day: 1, minute: 480 }),
      kind,
      text: truncate(String(text || ''), 300),
      key: oneLine(opts.key, 120)
    };
    ch.companion.history.push(entry);
    ch.companion = normalizeCompanionMeta(ch.companion, entry.at);
    return entry;
  }

  function recordCompanionBattleStart(game, round) {
    if (round?.mode !== 'battle' || !round.battle?.id) return [];
    const thread = threadById(game, round.threadId);
    const ids = [];
    for (const actor of round.battle.order || []) {
      if (actor.kind !== 'character') continue;
      const entry = recordCompanionHistory(
        game,
        actor.id,
        'battle',
        `与队伍并肩战斗：${thread?.name || round.threadId}`,
        {
          at: thread?.clock || worldClockSnapshot(game.state.world),
          key: round.battle.id
        }
      );
      if (entry) ids.push(actor.id);
    }
    return ids;
  }

  function recordCompanionBattleJoin(game, round, id) {
    if (round?.mode !== 'battle' || !round.battle?.id) return null;
    const thread = threadById(game, round.threadId);
    return recordCompanionHistory(
      game,
      id,
      'battle',
      `与队伍并肩战斗：${thread?.name || round.threadId}`,
      {
        at: thread?.clock || worldClockSnapshot(game.state.world),
        key: round.battle.id
      }
    );
  }

  function companionPromptLines(game, thread) {
    const ids = thread
      ? thread.present
      : (game.state.party.length ? game.state.party : Object.keys(game.characters || {}));
    const lines = [];
    for (const id of ids) {
      const ch = game.characters[id];
      if (!ch?.companion) continue;
      const quests = (ch.companion.questIds || [])
        .map((questId) => (game.state.quests || []).find((quest) => quest.id === questId)?.title || questId)
        .filter(Boolean);
      lines.push(`- ${id} ${ch.name}：忠诚 ${companionLoyaltyLabel(ch.companion.loyalty)}；羁绊：${ch.companion.bond || '—'}；任务：${quests.join('、') || '—'}；公开：${ch.companion.publicNote || '—'}；幕后：${ch.companion.dmNote || '—'}`);
    }
    return lines.length ? ['## NPC 队友（当前线）', ...lines] : [];
  }

  function offstageCompanionPromptLines(game) {
    const entries = Object.entries(game.offstageCharacters || {})
      .sort((a, b) => String(b[1].archivedAt || '').localeCompare(String(a[1].archivedAt || '')))
      .slice(0, 6);
    const lines = [];
    for (const [id, archive] of entries) {
      const view = offstageCompanionView(game, id);
      if (!view) continue;
      const history = (archive.character.companion?.history || []).slice(-2).map((entry) => entry.text).filter(Boolean);
      const quests = (archive.character.companion?.questIds || [])
        .map((questId) => (game.state.quests || []).find((quest) => quest.id === questId)?.title || questId)
        .filter(Boolean);
      lines.push(`- ${id} ${archive.character.name}：${archive.offstage.reason} @ ${view.location || '—'}；共同经历：${history.join('；') || '—'}；未结任务：${quests.join('、') || '—'}`);
    }
    return lines.length ? ['## 离队 NPC（offstage）', ...lines] : [];
  }

  function toolCompanion(game, args, ctx) {
    const a = isPlainObject(args) ? args : {};
    const action = String(a.action || 'list');
    if (action === 'join') {
      const joined = joinCompanion(game, a, ctx);
      return toolResult(true, `companion joined: ${joined.character.id} — ${joined.character.name} [${joined.thread.name}]`, {
        id: joined.character.id,
        threadId: joined.thread.id,
        loyalty: joined.character.companion.loyalty
      });
    }
    if (action === 'leave') {
      if (!campaignHasStarted(game)) throw new Error('campaign has not started');
      const id = slugify(a.id || '');
      if (!id) throw new Error('companion leave requires id');
      const ch = game.characters[id];
      if (!ch?.companion) throw new Error(`character ${id} is not a DM companion`);
      if (game.players[id]?.controller !== 'dm') throw new Error(`character ${id} is not DM-controlled`);
      const thread = characterThread(game, id) || activeThread(game);
      assertRoundBoundary(thread, 'leave a companion');
      const reason = ['dismissed', 'fled', 'betrayed', 'dead', 'captured', 'other'].includes(a.reason)
        ? a.reason
        : 'dismissed';
      const stayInScene = a.stay_in_scene !== undefined
        ? a.stay_in_scene === true
        : ['betrayed', 'dead', 'captured'].includes(reason);
      const left = archiveCompanion(game, id, {
        reason,
        note: a.note || '',
        location: a.location || thread?.location || game.state.world.currentLocation,
        stayInScene,
        attitude: a.attitude
      });
      return toolResult(true, `companion left: ${id} — ${left.npc.inScene ? `in scene @ ${left.npc.location}` : `offstage @ ${left.npc.location}`}`, {
        id,
        npcId: left.npc.id,
        inScene: left.npc.inScene,
        location: left.npc.location,
        reason
      });
    }
    if (action === 'update') {
      const updated = updateCompanion(game, a);
      return toolResult(true, `companion updated: ${updated.id} (${updated.active ? 'active' : 'offstage'})`);
    }
    if (action === 'list') {
      const data = listCompanions(game, a);
      const activeLines = data.active.map((entry) => `${entry.id}\t${entry.name}\t${companionLoyaltyLabel(entry.loyalty)}\t${entry.line || '—'}\t${entry.location || '—'}\tHP ${entry.hp.current}/${entry.hp.max}\t${entry.bond || '—'}\t${entry.questTitles.join('、') || '—'}`);
      const offstageLines = data.offstage.map((entry) => `${entry.id}\t${entry.name}\t${entry.reason}\t${entry.location || '—'}\t${entry.status || '—'}\t${entry.questTitles.join('、') || '—'}\t${entry.lastHistory || '—'}`);
      const sections = [];
      if (activeLines.length) sections.push(`active:\n${activeLines.join('\n')}`);
      if (offstageLines.length) sections.push(`offstage:\n${offstageLines.join('\n')}`);
      return toolResult(true, sections.join('\n\n') || 'no companions');
    }
    throw new Error(`unsupported companion action: ${action}`);
  }

  function normalizeOffstageCharacters(raw, game) {
    const out = {};
    const characters = isPlainObject(game?.characters) ? game.characters : {};
    for (const [key, value] of Object.entries(isPlainObject(raw) ? raw : {})) {
      if (!isPlainObject(value) || !isPlainObject(value.character)) continue;
      const id = slugify(key || value.character.id || '');
      if (!id || characters[id]) continue;
      const character = normalizeCharacter({ ...value.character, id });
      const offstage = isPlainObject(value.offstage) ? value.offstage : {};
      out[id] = {
        character,
        player: { controller: 'dm', enabled: false, api: null },
        survival: isPlainObject(value.survival) ? deepClone(value.survival) : null,
        readings: isPlainObject(value.readings) ? deepClone(value.readings) : null,
        plan: isPlainObject(value.plan) ? deepClone(value.plan) : null,
        memories: (Array.isArray(value.memories) ? value.memories : [])
          .filter((memory) => isPlainObject(memory) && memory.characterId === id)
          .slice(0, 200),
        archivedAt: oneLine(value.archivedAt, 40) || nowIso(),
        offstage: {
          reason: ['dismissed', 'fled', 'betrayed', 'dead', 'captured', 'other'].includes(offstage.reason)
            ? offstage.reason
            : 'other',
          note: truncate(String(offstage.note || ''), 2000),
          location: oneLine(offstage.location, 160),
          threadId: oneLine(offstage.threadId, 80),
          inScene: offstage.inScene === true,
          attitude: oneLine(offstage.attitude, 40) || 'neutral',
          at: normalizeThreadClock(offstage.at, { day: 1, minute: 480 })
        }
      };
    }
    return out;
  }
