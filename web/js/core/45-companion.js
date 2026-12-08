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
      bond: truncate(String(raw.bond || ''), 600),
      questIds: uniqueStrings(raw.questIds, 12, 80),
      publicNote: truncate(String(raw.publicNote || ''), 600),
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
    const key = slugify(a.npc_id || a.id || '');
    if (!key) throw new Error('companion join requires an id, name or npc_id');
    if (game.offstageCharacters?.[key]) {
      const offNpc = (game.state.npcs || []).find((entry) => entry.id === key);
      if (['dead', 'missing'].includes(String(offNpc?.status || '').toLowerCase()) || intOr(offNpc?.hp?.current, 1) <= 0) {
        throw new Error(`NPC ${key} is dead and cannot join`);
      }
      throw new Error('offstage companion restore is not implemented until the next task');
    }
    if (game.characters[key]) throw new Error(`companion target already has an active character: ${key}`);
    const ruleset = rulesetFor(game);
    const progression = ruleset.progression?.mode === 'xp_levels' ? basicProgression(20) : undefined;
    let source = 'created';
    let ch;

    const npc = (game.state.npcs || []).find((entry) => entry.id === key);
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

  function closeEmptyCompanionSideThreads(game) {
    const closed = [];
    for (const thread of game.state.threads || []) {
      if (thread.kind === 'main' || thread.status === 'closed') continue;
      if ((thread.present || []).length) continue;
      if (thread.pendingMergeInto) continue;
      for (const npc of game.state.npcs || []) {
        if (npc.inScene && npc.threadId === thread.id) {
          npc.inScene = false;
          npc.threadId = '';
        }
      }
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
    throw new Error(`unsupported companion action in this build: ${action}`);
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
