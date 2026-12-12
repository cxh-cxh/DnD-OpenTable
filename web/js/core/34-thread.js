// Slice: 线程/等待规范化、可见性、主线识别. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/threads.md
  function normalizeThreadClock(raw, fallback) {
    const c = isPlainObject(raw) ? raw : {};
    const f = isPlainObject(fallback) ? fallback : {};
    return {
      day: Math.max(1, intOr(c.day, intOr(f.day, 1))),
      minute: normalizeMinute(c.minute, normalizeMinute(f.minute, 480))
    };
  }

  function normalizeWait(raw, clock) {
    if (!isPlainObject(raw)) return null;
    const activity = oneLine(raw.activity || raw.text, 240);
    if (!activity) return null;
    const until = normalizeThreadClock(raw.until, clock);
    if (diffWorldClock(clock, until) <= 0) return null;
    return {
      activity,
      until,
      reason: oneLine(raw.reason, 240),
      startedAt: normalizeThreadClock(raw.startedAt || clock, clock),
      interruptible: raw.interruptible !== false
    };
  }

  function normalizeLastWake(raw, clock) {
    if (!isPlainObject(raw)) return null;
    return {
      reason: ['until', 'interrupt', 'survival', 'travel-event', 'travel-supplies', 'travel-checkin', 'travel-arrive', 'merge', 'close', 'extend', 'move', 'split', 'clear'].includes(raw.reason) ? raw.reason : 'until',
      at: normalizeThreadClock(raw.at, clock),
      activity: oneLine(raw.activity, 240),
      note: oneLine(raw.note, 300),
      plannedUntil: isPlainObject(raw.plannedUntil) ? normalizeThreadClock(raw.plannedUntil, clock) : null
    };
  }

  function normalizeReadingRollSnapshot(raw, kind) {
    if (!isPlainObject(raw)) return null;
    return {
      ability: ABILITY_KEYS.includes(String(raw.ability || '').toLowerCase())
        ? String(raw.ability).toLowerCase()
        : (kind === 'save' ? 'wis' : 'int'),
      skill: oneLine(raw.skill, 60),
      dc: clamp(intOr(raw.dc, 10), 1, 40),
      mode: ['normal', 'advantage', 'disadvantage'].includes(raw.mode) ? raw.mode : 'normal',
      modifier: intOr(raw.modifier, 0),
      scope: BOOK_CHECK_SCOPES.includes(raw.scope) ? raw.scope : 'group',
      timing: BOOK_CHECK_TIMINGS.includes(raw.timing) ? raw.timing : (kind === 'save' ? 'completion' : 'start'),
      secret: !!raw.secret,
      leadId: oneLine(raw.leadId, 80),
      override: ['success', 'failure'].includes(raw.override) ? raw.override : '',
      results: isPlainObject(raw.results) ? { ...raw.results } : {},
      groupResult: isPlainObject(raw.groupResult) ? {
        success: !!raw.groupResult.success,
        total: intOr(raw.groupResult.total, 0),
        dc: clamp(intOr(raw.groupResult.dc, 10), 1, 40)
      } : null,
      note: oneLine(raw.note, 300)
    };
  }

  function normalizeReadingWait(raw) {
    if (!isPlainObject(raw)) return null;
    const bookId = oneLine(raw.bookId || raw.book_id, 120);
    if (!bookId) return null;
    return {
      bookId,
      sessionId: oneLine(raw.sessionId, 80) || uid('read'),
      participants: uniqueStrings(raw.participants, 24, 80),
      translatorId: oneLine(raw.translatorId, 80),
      translatorName: oneLine(raw.translatorName, 120),
      translatorNpcId: oneLine(raw.translatorNpcId, 80),
      source: ['item', 'library', 'npc'].includes(raw.source) ? raw.source : 'item',
      sourceItemId: oneLine(raw.sourceItemId, 80),
      sourceNpcId: oneLine(raw.sourceNpcId, 80),
      location: oneLine(raw.location, 160),
      sessionMinutes: clamp(intOr(raw.sessionMinutes, 0), 0, 100000),
      progressMode: raw.progressMode === 'own' ? 'own' : 'shared',
      groupBaseProgress: raw.groupBaseProgress == null ? null : Math.max(0, intOr(raw.groupBaseProgress, 0)),
      baseProgress: Math.max(0, intOr(raw.baseProgress, 0)),
      failed: !!raw.failed,
      reRead: !!raw.reRead,
      check: normalizeReadingRollSnapshot(raw.check, 'check'),
      save: normalizeReadingRollSnapshot(raw.save, 'save'),
      saveResult: ['success', 'failure'].includes(raw.saveResult) ? raw.saveResult : ''
    };
  }

  function normalizeCharacterWait(raw, fallbackClock) {
    if (!isPlainObject(raw)) return null;
    const activity = oneLine(raw.activity || raw.text, 240);
    if (!activity) return null;
    const fallback = normalizeThreadClock(fallbackClock, { day: 1, minute: 480 });
    const startedAt = normalizeThreadClock(raw.startedAt || raw.at || fallback, fallback);
    const until = normalizeThreadClock(raw.until, startedAt);
    const duration = diffWorldClock(startedAt, until);
    if (duration <= 0) return null;
    const totalMinutes = raw.totalMinutes == null ? duration : clamp(intOr(raw.totalMinutes, duration), 1, 100000);
    const selfSufficient = raw.selfSufficient === true;
    const inferredTier = duration >= LONG_SKIP_MINUTES ? 'long' : 'medium';
    const tier = ['medium', 'long'].includes(raw.tier) ? raw.tier : inferredTier;
    const survivalMode = ['normal', 'paused'].includes(raw.survivalMode)
      ? raw.survivalMode
      : (tier === 'long' && selfSufficient ? 'paused' : 'normal');
    const satietyRecovery = raw.satietyRecovery == null ? 0 : clamp(numberOr(raw.satietyRecovery, 0), 0, SURVIVAL_MAX);
    const energyRecovery = raw.energyRecovery == null
      ? (raw.rest ? survivalRestEnergy(raw.rest, totalMinutes) : 0)
      : clamp(numberOr(raw.energyRecovery, 0), 0, SURVIVAL_MAX);
    const recoveryTotal = isPlainObject(raw.recoveryTotal)
      ? {
          satiety: clamp(numberOr(raw.recoveryTotal.satiety, satietyRecovery), 0, SURVIVAL_MAX),
          energy: clamp(numberOr(raw.recoveryTotal.energy, energyRecovery), 0, SURVIVAL_MAX)
        }
      : { satiety: satietyRecovery, energy: energyRecovery };
    const recoveryApplied = isPlainObject(raw.recoveryApplied)
      ? {
          satiety: clamp(numberOr(raw.recoveryApplied.satiety, 0), 0, SURVIVAL_MAX),
          energy: clamp(numberOr(raw.recoveryApplied.energy, 0), 0, SURVIVAL_MAX)
        }
      : { satiety: 0, energy: 0 };
    return {
      activity,
      until,
      startedAt,
      reason: oneLine(raw.reason, 240),
      interruptible: raw.interruptible !== false,
      rest: ['short', 'long'].includes(raw.rest) ? raw.rest : '',
      satietyRecovery: raw.satietyRecovery == null ? null : satietyRecovery,
      energyRecovery: raw.energyRecovery == null ? null : energyRecovery,
      reading: normalizeReadingWait(raw.reading),
      tier,
      selfSufficient,
      survivalMode,
      totalMinutes,
      recoveryTotal,
      recoveryApplied,
      interruptAt: isPlainObject(raw.interruptAt) ? normalizeThreadClock(raw.interruptAt, startedAt) : null,
      travel: isPlainObject(raw.travel) ? { journeyId: oneLine(raw.travel.journeyId, 80) } : null
    };
  }

  function normalizeWaits(raw) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const [key, value] of Object.entries(raw)) {
      const id = oneLine(key, 80);
      if (!id) continue;
      const wait = normalizeCharacterWait(value);
      if (wait) out[id] = wait;
    }
    return out;
  }

  function normalizePausedWait(raw, fallbackClock) {
    if (!isPlainObject(raw)) return null;
    const activity = oneLine(raw.activity || raw.text, 240);
    if (!activity) return null;
    const fallback = normalizeThreadClock(fallbackClock, { day: 1, minute: 480 });
    const remaining = clamp(intOr(raw.remainingMinutes, 0), 1, 100000);
    const totalMinutes = clamp(intOr(raw.totalMinutes, remaining), remaining, 100000);
    const tier = ['medium', 'long'].includes(raw.tier)
      ? raw.tier
      : (totalMinutes >= LONG_SKIP_MINUTES ? 'long' : 'medium');
    const selfSufficient = raw.selfSufficient === true;
    const survivalMode = ['normal', 'paused'].includes(raw.survivalMode)
      ? raw.survivalMode
      : (tier === 'long' && selfSufficient ? 'paused' : 'normal');
    return {
      activity,
      tier,
      selfSufficient,
      survivalMode,
      totalMinutes,
      remainingMinutes: remaining,
      plannedUntil: isPlainObject(raw.plannedUntil) ? normalizeThreadClock(raw.plannedUntil, fallback) : null,
      reason: oneLine(raw.reason, 240),
      note: oneLine(raw.note, 300),
      interruptible: raw.interruptible !== false,
      rest: ['short', 'long'].includes(raw.rest) ? raw.rest : '',
      satietyRecovery: clamp(numberOr(raw.satietyRecovery, 0), 0, SURVIVAL_MAX),
      energyRecovery: clamp(numberOr(raw.energyRecovery, 0), 0, SURVIVAL_MAX),
      recoveryTotal: isPlainObject(raw.recoveryTotal)
        ? {
            satiety: clamp(numberOr(raw.recoveryTotal.satiety, 0), 0, SURVIVAL_MAX),
            energy: clamp(numberOr(raw.recoveryTotal.energy, 0), 0, SURVIVAL_MAX)
          }
        : {
            satiety: clamp(numberOr(raw.satietyRecovery, 0), 0, SURVIVAL_MAX),
            energy: clamp(raw.energyRecovery == null && raw.rest
              ? survivalRestEnergy(raw.rest, totalMinutes)
              : numberOr(raw.energyRecovery, 0), 0, SURVIVAL_MAX)
          },
      recoveryApplied: isPlainObject(raw.recoveryApplied)
        ? {
            satiety: clamp(numberOr(raw.recoveryApplied.satiety, 0), 0, SURVIVAL_MAX),
            energy: clamp(numberOr(raw.recoveryApplied.energy, 0), 0, SURVIVAL_MAX)
          }
        : { satiety: 0, energy: 0 },
      pausedAt: isPlainObject(raw.pausedAt) ? normalizeThreadClock(raw.pausedAt, fallback) : fallback,
      journeyId: oneLine(raw.journeyId, 80),
      updatedAt: oneLine(raw.updatedAt, 40) || nowIso()
    };
  }

  function normalizePausedWaits(raw, game) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    const worldClock = normalizeThreadClock(worldClockSnapshot(game?.state?.world), { day: 1, minute: 480 });
    for (const [key, value] of Object.entries(raw)) {
      const id = oneLine(key, 80);
      if (!id || !game?.characters?.[id]) continue;
      const fallback = characterThread(game, id)?.clock || mainThreadOf(game)?.clock || worldClock;
      const paused = normalizePausedWait(value, fallback);
      if (paused) out[id] = paused;
      if (Object.keys(out).length >= MAX_PAUSED_WAITS) break;
    }
    return out;
  }

  function normalizeLastWakes(raw) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const [key, value] of Object.entries(raw)) {
      const id = oneLine(key, 80);
      if (!id) continue;
      const wake = normalizeLastWake(value, { day: 1, minute: 480 });
      if (wake) out[id] = wake;
    }
    return out;
  }

  function normalizeThread(raw, fallback) {
    const source = isPlainObject(raw) ? raw : {};
    const fb = isPlainObject(fallback) ? fallback : {};
    const kind = source.kind === 'main' || fb.kind === 'main' ? 'main' : 'side';
    const clock = normalizeThreadClock(source.clock, fb.clock);
    return {
      id: oneLine(source.id, 80) || slugify(source.name || (kind === 'main' ? 'main' : 'side')),
      name: oneLine(source.name, 120) || (kind === 'main' ? '主线' : '侧线'),
      kind,
      status: source.status === 'closed' ? 'closed' : 'open',
      location: oneLine(source.location, 160) || oneLine(fb.location, 160) || 'Unknown',
      region: oneLine(source.region, 160) || oneLine(fb.region, 160) || '',
      present: uniqueStrings(source.present, 24, 80),
      clock,
      beat: Math.max(0, intOr(source.beat, intOr(fb.beat, 0))),
      summary: truncate(String(source.summary || ''), 2000),
      pending: normalizePending(source.pending),
      round: normalizeRound(source.round, clock),
      wait: normalizeWait(source.wait, clock),
      lastWake: normalizeLastWake(source.lastWake, clock),
      lastCycleId: Math.max(0, intOr(source.lastCycleId, 0)),
      skipPending: !!source.skipPending,
      parentId: oneLine(source.parentId, 80),
      mergedInto: oneLine(source.mergedInto, 80),
      pendingMergeInto: oneLine(source.pendingMergeInto, 80),
      pendingArrivals: uniqueStrings(source.pendingArrivals, 24, 80),
      createdAt: oneLine(source.createdAt, 40) || nowIso(),
      updatedAt: oneLine(source.updatedAt, 40) || nowIso()
    };
  }

  function normalizeThreads(raw) {
    const out = [];
    const ids = new Set();
    for (const value of Array.isArray(raw) ? raw : []) {
      const thread = normalizeThread(value);
      if (!thread || ids.has(thread.id)) continue;
      ids.add(thread.id);
      out.push(thread);
      if (out.length >= 24) break;
    }
    return out;
  }

  function clearThreadArrivals(game, threadId, characterIds) {
    const thread = threadById(game, threadId);
    if (!thread || !Array.isArray(thread.pendingArrivals) || !thread.pendingArrivals.length) return 0;
    const only = Array.isArray(characterIds) ? new Set(uniqueStrings(characterIds, 24, 80)) : null;
    const before = thread.pendingArrivals.length;
    thread.pendingArrivals = only
      ? thread.pendingArrivals.filter((id) => !only.has(id))
      : [];
    const count = before - thread.pendingArrivals.length;
    if (!count) return 0;
    thread.updatedAt = nowIso();
    touchGame(game);
    return count;
  }

  function normalizeCycle(raw) {
    if (!isPlainObject(raw)) return null;
    const number = Math.max(0, intOr(raw.number, 0));
    if (!number) return null;
    const phase = ['pretick', 'side', 'sync', 'done'].includes(raw.phase) ? raw.phase : 'pretick';
    const mainClock = isPlainObject(raw.mainClock)
      ? {
          day: Math.max(1, intOr(raw.mainClock.day, 1)),
          minute: normalizeMinute(raw.mainClock.minute, 480)
        }
      : null;
    return {
      id: oneLine(raw.id, 80) || `cycle-${number}`,
      number,
      phase,
      sideIds: uniqueStrings(raw.sideIds, 24, 80),
      mainClock,
      startedAt: oneLine(raw.startedAt, 40) || nowIso(),
      updatedAt: oneLine(raw.updatedAt, 40) || nowIso()
    };
  }

  function normalizePending(raw) {
    return (Array.isArray(raw) ? raw : []).slice(0, MAX_THREAD_PENDING).map((value, index) => {
      const p = isPlainObject(value) ? value : { text: value };
      const text = oneLine(p.text || p.summary, 500);
      if (!text) return null;
      return {
        id: oneLine(p.id, 40) || `p${index + 1}`,
        text,
        characterId: oneLine(p.characterId || p.character_id, 80),
        status: p.status === 'resolved' ? 'resolved' : 'pending',
        createdAt: oneLine(p.createdAt, 40) || nowIso()
      };
    }).filter(Boolean);
  }

  function threadById(game, id) {
    const key = oneLine(id, 80);
    if (!key) return null;
    return (game.state.threads || []).find((thread) => thread.id === key) || null;
  }

  function activeThread(game) {
    return threadById(game, game.state.activeThreadId)
      || (game.state.threads || []).find((thread) => thread.kind === 'main' && thread.status !== 'closed')
      || (game.state.threads || []).find((thread) => thread.status !== 'closed')
      || null;
  }

  function characterThread(game, characterId) {
    const id = oneLine(characterId, 80);
    if (!id) return null;
    return (game.state.threads || []).find((thread) => thread.status !== 'closed' && thread.present.includes(id)) || null;
  }

  function threadPresentNames(game, thread) {
    return (thread?.present || []).map((id) => game.characters[id]?.name || id).join('、') || '无人';
  }

  function chatVisibleTo(game, message, characterId, threadId) {
    if (message.meta?.hidden) return false;
    const tid = threadId || game.state.activeThreadId || 'main';
    if (message.threadId && message.threadId !== tid) return false;
    if (message.witnesses == null) return true;
    if (!characterId) return true;
    return Array.isArray(message.witnesses) && message.witnesses.includes(characterId);
  }

  function visibleChatMessages(game, characterId, threadId) {
    return (game.chat || []).filter((message) => chatVisibleTo(game, message, characterId, threadId));
  }

  function playerHistoryThreads(game, characterId, currentThreadId) {
    const id = oneLine(characterId, 80);
    const currentId = oneLine(currentThreadId, 80) || playerThreadId(game);
    const groups = new Map();
    const chat = Array.isArray(game.chat) ? game.chat : [];
    // Quest and dispatch cards can be copied to a character because they know
    // about the content, not because they stood in that line. They may appear
    // inside a visited line's history, but cannot be the only reason to list
    // a line the character never physically entered.
    const presenceRoles = new Set(['dm', 'player', 'ai-player', 'round-question', 'battle-start', 'handout', 'reading', 'shop']);
    for (let index = 0; index < chat.length; index += 1) {
      const message = chat[index];
      const threadId = oneLine(message?.threadId, 80);
      if (!id || !threadId) continue;
      if (!chatVisibleTo(game, message, id, threadId)) continue;
      // `witnesses: null` is a global system notice. It is safe in the live
      // current-line view, but not in another line's historical view.
      if (threadId !== currentId && !Array.isArray(message.witnesses)) continue;
      let group = groups.get(threadId);
      if (!group) {
        group = {
          thread: threadById(game, threadId) || {
            id: threadId,
            name: threadId,
            location: '',
            status: 'closed'
          },
          messages: [],
          lastIndex: index,
          presence: false
        };
        groups.set(threadId, group);
      }
      group.messages.push(message);
      group.lastIndex = index;
      if (presenceRoles.has(message.role)) group.presence = true;
    }
    return [...groups.values()]
      .filter((group) => group.thread.id === currentId || group.presence)
      .sort((a, b) => {
        if (a.thread.id === currentId) return -1;
        if (b.thread.id === currentId) return 1;
        return b.lastIndex - a.lastIndex;
      });
  }

  function visiblePartyIds(game, threadId) {
    const thread = threadId ? threadById(game, threadId) : activeThread(game);
    const ids = game.state.party.length ? game.state.party : Object.keys(game.characters);
    if (!thread) return ids;
    const present = new Set(thread.present || []);
    return ids.filter((id) => present.has(id));
  }

  function visibleNpcs(game, threadId) {
    const thread = threadId ? threadById(game, threadId) : activeThread(game);
    const npcs = game.state.npcs || [];
    if (!thread) return npcs;
    return npcs.filter((npc) => {
      if (!npc.inScene || !npc.threadId) return true;
      return npc.threadId === thread.id;
    });
  }

  function visibleQuests(game, threadId) {
    const thread = threadId ? threadById(game, threadId) : activeThread(game);
    return (game.state.quests || []).filter((quest) => !thread || !quest.threadId || quest.threadId === thread.id);
  }

  function visibleClocks(game, threadId) {
    const thread = threadId ? threadById(game, threadId) : activeThread(game);
    return Object.entries(game.state.clocks || {}).filter(([, clock]) => !thread || !clock.threadId || clock.threadId === thread.id);
  }

  function syncWorldToMainThread(game) {
    const main = (game.state.threads || []).find((thread) => thread.kind === 'main' && thread.status !== 'closed')
      || (game.state.threads || []).find((thread) => thread.status !== 'closed');
    if (!main) return null;
    if (clockToAbsolute(main.clock) < clockToAbsolute(game.state.world)) {
      main.clock = { day: game.state.world.day, minute: game.state.world.minute };
    }
    game.state.world.currentLocation = main.location;
    game.state.world.region = main.region;
    game.state.world.day = main.clock.day;
    game.state.world.minute = main.clock.minute;
    game.state.world.timeOfDay = deriveTimeOfDay(main.clock.minute);
    if (/^第\s*\d+\s*天$/.test(String(game.state.world.inWorldDate || '').trim())) {
      game.state.world.inWorldDate = `第 ${main.clock.day} 天`;
    }
    return main;
  }

  function mainThreadOf(game) {
    return (game.state.threads || []).find((thread) => thread.kind === 'main' && thread.status !== 'closed')
      || (game.state.threads || []).find((thread) => thread.status !== 'closed')
      || null;
  }

  function mainThreadClock(game) {
    const main = mainThreadOf(game);
    return main
      ? { day: main.clock.day, minute: main.clock.minute }
      : { day: game.state.world.day, minute: game.state.world.minute };
  }

  function playerThreadOf(game) {
    const activeId = oneLine(game.activeCharacterId, 80);
    if (!activeId) return mainThreadOf(game);
    const thread = (game.state.threads || []).find((entry) => (
      entry.status !== 'closed' && entry.present.includes(activeId)
    ));
    return thread || mainThreadOf(game);
  }

  function playerThreadId(game) {
    return playerThreadOf(game)?.id || '';
  }

  function schedulerThreads(game) {
    const playerId = playerThreadId(game);
    return (game.state.threads || []).filter((thread) => (
      thread.status !== 'closed'
      && thread.id !== playerId
      && (thread.present || []).length
    ));
  }

  function waitEffectiveUntil(wait) {
    if (!wait) return null;
    if (wait.travel) return wait.until;
    if (wait.interruptAt && diffWorldClock(wait.interruptAt, wait.until) > 0) return wait.interruptAt;
    return wait.until;
  }

  function characterWait(game, characterId) {
    const id = oneLine(characterId, 80);
    return id ? game?.waits?.[id] || null : null;
  }

  function waitingCharacterIds(game, thread) {
    return uniqueStrings(thread?.present, 24, 80).filter((id) => !!game?.waits?.[id]);
  }

  function activeCharacterIds(game, thread) {
    return uniqueStrings(thread?.present, 24, 80).filter((id) => !game?.waits?.[id]);
  }

  function activeAiPlayersInThread(game, thread, options) {
    const ready = options?.readyAiIds ? new Set(options.readyAiIds) : null;
    return activeCharacterIds(game, thread).filter((id) => {
      const p = game.players?.[id];
      if (p?.controller !== 'ai' || !p.enabled) return false;
      return !ready || ready.has(id);
    });
  }

  function waitingAiPlayersInThread(game, thread, options) {
    const ready = options?.readyAiIds ? new Set(options.readyAiIds) : null;
    return waitingCharacterIds(game, thread).filter((id) => {
      const p = game.players?.[id];
      if (p?.controller !== 'ai' || !p.enabled) return false;
      return !ready || ready.has(id);
    });
  }

  function nextCharacterWake(game, thread) {
    let earliest = null;
    for (const id of waitingCharacterIds(game, thread)) {
      const until = waitEffectiveUntil(game.waits[id]);
      if (!earliest || diffWorldClock(until, earliest) > 0) earliest = until;
    }
    return earliest ? { day: earliest.day, minute: earliest.minute } : null;
  }

  function mainHumanWait(game) {
    const main = mainThreadOf(game);
    if (!main) return null;
    const activeId = oneLine(game.activeCharacterId, 80);
    if (activeId && main.present.includes(activeId) && game.waits?.[activeId]) {
      return { characterId: activeId, ...game.waits[activeId] };
    }
    let earliest = null;
    for (const id of main.present) {
      if (game.players?.[id]?.controller !== 'human') continue;
      const wait = game.waits?.[id];
      if (!wait) continue;
      if (!earliest || diffWorldClock(waitEffectiveUntil(wait), waitEffectiveUntil(earliest)) > 0) earliest = { characterId: id, ...wait };
    }
    return earliest;
  }

  function mainFrontierClock(game) {
    const main = mainThreadOf(game);
    if (!main) return { day: game.state.world.day, minute: game.state.world.minute };
    const humanWait = mainHumanWait(game);
    if (humanWait) return { day: waitEffectiveUntil(humanWait).day, minute: waitEffectiveUntil(humanWait).minute };
    return { day: main.clock.day, minute: main.clock.minute };
  }

  function earliestLineThread(game) {
    const playerId = playerThreadId(game);
    const threads = (game.state.threads || []).filter((thread) => (
      thread.status !== 'closed' && (thread.present || []).length
    ));
    if (!threads.length) return null;
    const effectiveClock = (thread) => (
      thread.id === playerId ? mainFrontierClock(game) : thread.clock
    );
    threads.sort((a, b) => {
      const byTime = diffWorldClock(effectiveClock(b), effectiveClock(a));
      if (byTime) return byTime;
      if (a.id === playerId) return -1;
      if (b.id === playerId) return 1;
      return a.id.localeCompare(b.id);
    });
    return threads[0];
  }

  // A line with an unresolved round is the only line that may advance. This is
  // the system-level enforcement of the round protocol:
  // open -> resolve -> schedule -> open(scheduled).
  function openRoundThread(game) {
    const playerId = playerThreadId(game);
    const open = (game.state.threads || []).filter((thread) => (
      thread.status !== 'closed'
      && (thread.present || []).length
      && thread.round
      && ['declare', 'review'].includes(thread.round.phase)
    ));
    if (!open.length) return null;
    open.sort((a, b) => {
      if (a.id === playerId) return -1;
      if (b.id === playerId) return 1;
      const byTime = diffWorldClock(b.clock, a.clock);
      if (byTime) return byTime;
      return String(a.id).localeCompare(String(b.id));
    });
    return open[0];
  }

  function scheduledLineThread(game) {
    return openRoundThread(game) || earliestLineThread(game);
  }

  function sideThreads(game) {
    return (game.state.threads || []).filter((thread) => {
      if (thread.kind !== 'side' || thread.status === 'closed') return false;
      return (thread.present || []).some((id) => {
        const p = game.players[id];
        return p?.controller === 'ai' && p.enabled && !!game.characters[id];
      });
    });
  }

