// Slice: 循环、最早事件调度、唤醒、finalize. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/threads.md
  function beginCycle(game) {
    const sides = schedulerThreads(game);
    const number = Math.max(1, intOr(game.state.cycleNumber, 0) + 1);
    game.state.cycleNumber = number;
    game.state.cycle = normalizeCycle({
      id: `cycle-${number}`,
      number,
      phase: 'side',
      sideIds: sides.map((thread) => thread.id),
      mainClock: mainThreadClock(game),
      startedAt: nowIso()
    });
    touchGame(game);
    return game.state.cycle;
  }

  function setCyclePhase(game, phase) {
    if (!game.state.cycle) return null;
    game.state.cycle.phase = ['pretick', 'side', 'sync', 'done'].includes(phase) ? phase : game.state.cycle.phase;
    game.state.cycle.updatedAt = nowIso();
    touchGame(game);
    return game.state.cycle;
  }

  function sideLineLeadMinutes(settings) {
    return clamp(intOr(settings?.sideLineMaxLead, MAX_SIDE_LEAD_MINUTES), 0, 1440);
  }

  function sideLineTickMinutes(settings) {
    return clamp(intOr(settings?.sideLineMaxTick, MAX_SIDE_TICK_MINUTES), 1, 1440);
  }

  function sideLineEvent(game, thread, settings, options) {
    if (!thread || thread.status === 'closed' || thread.skipPending) return null;
    const journey = journeyForThread(game, thread.id);
    if (journey?.status === 'traveling' && journey.nextCheckpointAt) {
      return {
        thread,
        kind: 'travel',
        time: { day: journey.nextCheckpointAt.day, minute: journey.nextCheckpointAt.minute },
        aiIds: [],
        wakeIds: []
      };
    }
    const exhausted = options?.exhausted instanceof Set ? options.exhausted : new Set(options?.exhausted || []);
    const active = activeAiPlayersInThread(game, thread, options);
    if (active.length && !exhausted.has(thread.id)) {
      return {
        thread,
        kind: 'active',
        time: { day: thread.clock.day, minute: thread.clock.minute },
        aiIds: active,
        wakeIds: []
      };
    }
    const waiting = waitingAiPlayersInThread(game, thread, options);
    if (!waiting.length) return null;
    let earliest = null;
    for (const id of waiting) {
      const until = waitEffectiveUntil(game.waits[id]);
      if (!earliest || diffWorldClock(until, earliest) > 0) earliest = until;
    }
    return {
      thread,
      kind: 'wake',
      time: { day: earliest.day, minute: earliest.minute },
      aiIds: [],
      wakeIds: waiting.filter((id) => diffWorldClock(waitEffectiveUntil(game.waits[id]), earliest) === 0)
    };
  }

  function mainLineEvent(game, options) {
    const main = mainThreadOf(game);
    const humanWait = mainHumanWait(game);
    if (!main) return null;
    const journey = journeyForThread(game, main.id);
    if (journey?.status === 'traveling' && journey.nextCheckpointAt) {
      return {
        thread: main,
        kind: 'travel',
        time: { day: journey.nextCheckpointAt.day, minute: journey.nextCheckpointAt.minute },
        aiIds: [],
        wakeIds: []
      };
    }
    if (!humanWait) return null;
    const exhausted = options?.exhausted instanceof Set ? options.exhausted : new Set(options?.exhausted || []);
    const humanUntil = waitEffectiveUntil(humanWait);
    if (diffWorldClock(main.clock, humanUntil) <= 0) {
      return {
        thread: main,
        kind: 'main-end',
        time: { day: humanUntil.day, minute: humanUntil.minute },
        aiIds: [],
        wakeIds: []
      };
    }
    const active = activeAiPlayersInThread(game, main, options);
    if (active.length && !exhausted.has(main.id)) {
      return {
        thread: main,
        kind: 'main-active',
        time: { day: main.clock.day, minute: main.clock.minute },
        aiIds: active,
        wakeIds: []
      };
    }
    const waiting = waitingAiPlayersInThread(game, main, options);
    let earliest = null;
    for (const id of waiting) {
      const until = waitEffectiveUntil(game.waits[id]);
      if (!earliest || diffWorldClock(until, earliest) > 0) earliest = until;
    }
    if (earliest && diffWorldClock(earliest, humanUntil) >= 0) {
      return {
        thread: main,
        kind: 'main-wake',
        time: { day: earliest.day, minute: earliest.minute },
        aiIds: [],
        wakeIds: waiting.filter((id) => diffWorldClock(waitEffectiveUntil(game.waits[id]), earliest) === 0)
      };
    }
    return {
      thread: main,
      kind: 'main-end',
      time: { day: humanUntil.day, minute: humanUntil.minute },
      aiIds: [],
      wakeIds: []
    };
  }

  function compareLineEvents(a, b, seen) {
    const byTime = diffWorldClock(b.time, a.time);
    if (byTime) return byTime;
    const rank = (event) => (event.kind === 'main-end' ? 0 : event.kind === 'wake' || event.kind === 'main-wake' ? 1 : 2);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    const seenDiff = (seen.has(a.thread.id) ? 1 : 0) - (seen.has(b.thread.id) ? 1 : 0);
    if (seenDiff) return seenDiff;
    const byCycle = (a.thread.lastCycleId || 0) - (b.thread.lastCycleId || 0);
    if (byCycle) return byCycle;
    return a.thread.id.localeCompare(b.thread.id);
  }

  function nextLineEvent(game, options) {
    const settings = options?.settings || {};
    const excluded = new Set([...(options?.exclude || []), ...(options?.processed || [])]);
    const seen = new Set(options?.seen || []);
    const exhausted = new Set(options?.exhausted || []);
    const eligible = options?.eligibleIds ? new Set(options.eligibleIds) : null;
    const frontier = mainFrontierClock(game);
    const events = [];
    for (const thread of schedulerThreads(game)) {
      if (excluded.has(thread.id)) continue;
      if (eligible && !eligible.has(thread.id)) continue;
      const event = sideLineEvent(game, thread, settings, { ...options, exhausted });
      if (!event) continue;
      // A side event after the human frontier waits for the player instead of
      // becoming a flash-forward. Catching up to the frontier is allowed.
      if (diffWorldClock(frontier, event.time) > 0) continue;
      events.push(event);
    }
    if (!options?.sidesOnly) {
      const mainEvent = mainLineEvent(game, { ...options, exhausted });
      if (mainEvent) events.push(mainEvent);
    }
    events.sort((a, b) => compareLineEvents(a, b, seen));
    return events[0] || null;
  }

  function nextSideLine(game, options) {
    return nextLineEvent(game, { ...options, sidesOnly: true });
  }

  function interruptReadingSession(game, sessionId, reason, at, note) {
    const ids = Object.entries(game.waits || {})
      .filter(([, wait]) => wait.reading?.sessionId === sessionId)
      .map(([id]) => id);
    if (!ids.length) return [];
    const thread = activeThread(game) || mainThreadOf(game);
    const fallback = thread?.clock || worldClockSnapshot(game.state.world);
    const wakeAt = normalizeThreadClock(at || fallback, fallback);
    const wakes = [];
    for (const id of ids) {
      const wait = game.waits?.[id];
      if (!wait) continue;
      const result = settleReadingWait(game, id, wait, wakeAt, reason);
      delete game.waits[id];
      const entry = {
        reason: ['until', 'interrupt', 'merge', 'close', 'move', 'split', 'clear'].includes(reason) ? reason : 'interrupt',
        at: wakeAt,
        activity: wait.activity,
        note: oneLine([oneLine(note, 300), result?.note].filter(Boolean).join('；'), 300),
        plannedUntil: { day: wait.until.day, minute: wait.until.minute }
      };
      game.lastWakes[id] = entry;
      wakes.push({ characterId: id, ...entry });
    }
    if (wakes.length) {
      if (thread) thread.updatedAt = nowIso();
      touchGame(game);
    }
    return wakes;
  }

  function interruptReadingSessionsForItem(game, itemId, reason, at, note) {
    const key = oneLine(itemId, 80);
    if (!key) return [];
    const sessionIds = new Set();
    for (const wait of Object.values(game.waits || {})) {
      if (wait.reading?.sourceItemId === key) sessionIds.add(wait.reading.sessionId);
    }
    return [...sessionIds].flatMap((sessionId) => interruptReadingSession(game, sessionId, reason, at, note));
  }

  function interruptReadingSessionsForCharacters(game, characterIds, reason, at, note) {
    const ids = uniqueStrings(characterIds, 24, 80);
    if (!ids.length) return [];
    const sessionIds = new Set();
    for (const [id, wait] of Object.entries(game.waits || {})) {
      if (!wait.reading) continue;
      if (
        ids.includes(id)
        || (wait.reading.participants || []).some((participant) => ids.includes(participant))
        || (wait.reading.translatorId && ids.includes(wait.reading.translatorId))
      ) {
        sessionIds.add(wait.reading.sessionId);
      }
    }
    return [...sessionIds].flatMap((sessionId) => interruptReadingSession(game, sessionId, reason, at, note));
  }

  function interruptReadingSessionsForLocation(game, thread, oldLocation, newLocation) {
    if (!thread) return [];
    if (normalizeLanguageKey(oldLocation) === normalizeLanguageKey(newLocation)) return [];
    const present = new Set(thread.present || []);
    const sessionIds = new Set();
    for (const [id, wait] of Object.entries(game.waits || {})) {
      if (!present.has(id) || !wait.reading) continue;
      if (wait.reading.source === 'library' || wait.reading.source === 'npc') {
        sessionIds.add(wait.reading.sessionId);
      }
    }
    return [...sessionIds].flatMap((sessionId) => interruptReadingSession(game, sessionId, 'interrupt', thread.clock, 'left the reading location'));
  }

  function interruptReadingSessionsForNpc(game, npc, reason, at, note) {
    const id = oneLine(npc?.id, 80);
    if (!id) return [];
    const sessionIds = new Set();
    for (const wait of Object.values(game.waits || {})) {
      if (wait.reading?.sourceNpcId === id || wait.reading?.translatorNpcId === id) {
        sessionIds.add(wait.reading.sessionId);
      }
    }
    return [...sessionIds].flatMap((sessionId) => interruptReadingSession(game, sessionId, reason, at, note));
  }

  function pauseCharacterWait(game, characterId, options) {
    const id = oneLine(characterId, 80);
    const wait = id ? game.waits?.[id] : null;
    if (!wait || wait.reading || wait.travel) return null;
    let at = normalizeThreadClock(options?.at || wait.until, wait.until);
    if (diffWorldClock(wait.startedAt, at) < 0) at = { day: wait.startedAt.day, minute: wait.startedAt.minute };
    const segment = settleWaitSegment(game, id, wait, at);
    const shrink = shrinkWaitRecovery(wait, at);
    const paused = normalizePausedWait({
      activity: wait.activity,
      tier: wait.tier,
      selfSufficient: wait.selfSufficient,
      survivalMode: wait.survivalMode,
      totalMinutes: shrink.totalMinutes,
      remainingMinutes: shrink.remainingMinutes,
      plannedUntil: wait.until,
      reason: options?.reason || 'interrupt',
      note: options?.note || '',
      interruptible: wait.interruptible,
      rest: wait.rest,
      satietyRecovery: wait.satietyRecovery,
      energyRecovery: wait.energyRecovery,
      recoveryTotal: shrink.recoveryTotal,
      recoveryApplied: { satiety: 0, energy: 0 },
      pausedAt: at
    }, at);
    if (!paused) return null;
    game.pausedWaits[id] = paused;
    delete game.waits[id];
    return { paused, segment, at };
  }

  function clearCharacterWait(game, characterId, options) {
    const id = oneLine(characterId, 80);
    const wait = id ? game.waits?.[id] : null;
    if (!wait) return null;
    const reason = ['until', 'interrupt', 'survival', 'merge', 'close', 'move', 'split', 'clear'].includes(options?.reason)
      ? options.reason
      : 'interrupt';
    let at = normalizeThreadClock(options?.at || wait.until, wait.until);
    if (diffWorldClock(wait.startedAt, at) < 0) at = { day: wait.startedAt.day, minute: wait.startedAt.minute };
    if (isTravelWait(wait)) {
      const journey = Object.values(game.journeys || {})
        .find((entry) => entry.id === wait.travel.journeyId);
      const thread = journey ? threadById(game, journey.threadId) : null;
      if (journey && thread && journey.status === 'traveling') {
        pauseJourney(game, thread, journey, {
          at,
          reason: reason === 'clear' ? 'manual' : 'interrupt',
          reasons: ['interrupt'],
          note: options?.note || 'travel wait interrupted'
        });
      } else {
        delete game.waits[id];
      }
      const entry = game.lastWakes[id];
      return entry ? { characterId: id, ...entry } : null;
    }
    if (options?.pause && !wait.reading && !wait.travel) {
      const pausedResult = pauseCharacterWait(game, id, { at, reason, note: options?.note });
      if (pausedResult) {
        const segment = pausedResult.segment;
        const survivalNote = segment && (segment.satiety || segment.energy)
          ? `饱腹 ${segment.satiety >= 0 ? '+' : ''}${Math.round(segment.satiety)}，精力 ${segment.energy >= 0 ? '+' : ''}${Math.round(segment.energy)}`
          : '';
        const entry = {
          reason,
          at,
          activity: wait.activity,
          note: oneLine([oneLine(options?.note, 300), survivalNote].filter(Boolean).join('；'), 300),
          plannedUntil: { day: wait.until.day, minute: wait.until.minute }
        };
        game.lastWakes[id] = entry;
        return { characterId: id, ...entry };
      }
    }
    const readingResult = wait.reading ? settleReadingWait(game, id, wait, at, reason) : null;
    const survivalResult = settleWaitSurvival(game, id, wait, at);
    const survivalNote = survivalResult && (survivalResult.satiety || survivalResult.energy)
      ? `饱腹 ${survivalResult.satiety >= 0 ? '+' : ''}${Math.round(survivalResult.satiety)}，精力 ${survivalResult.energy >= 0 ? '+' : ''}${Math.round(survivalResult.energy)}`
      : '';
    delete game.waits[id];
    const entry = {
      reason,
      at,
      activity: wait.activity,
      note: oneLine([oneLine(options?.note, 300), readingResult?.note, survivalNote].filter(Boolean).join('；'), 300),
      plannedUntil: { day: wait.until.day, minute: wait.until.minute }
    };
    game.lastWakes[id] = entry;
    return { characterId: id, ...entry };
  }

  function clearThreadWaits(game, thread, options) {
    if (!thread) return [];
    const out = [];
    for (const id of waitingCharacterIds(game, thread)) {
      const wake = clearCharacterWait(game, id, options);
      if (wake) out.push(wake);
    }
    if (out.length) {
      thread.updatedAt = nowIso();
      touchGame(game);
    }
    return out;
  }

  function wakeDueWaits(game, thread, options) {
    if (!thread) return [];
    const reason = ['until', 'interrupt'].includes(options?.reason) ? options.reason : 'until';
    const wakes = [];
    for (const id of waitingCharacterIds(game, thread)) {
      // The human player's wait ends through finalizeMainWait so the table gets
      // the visible "wait ended" card and the main clock advances once.
      if (game.players?.[id]?.controller === 'human') continue;
      const wait = game.waits[id];
      if (isTravelWait(wait)) continue;
      const effective = waitEffectiveUntil(wait);
      if (diffWorldClock(thread.clock, effective) > 0) continue;
      const later = diffWorldClock(effective, thread.clock) > 0;
      const interrupt = diffWorldClock(effective, wait.until) > 0;
      const wakeReason = interrupt ? 'survival' : reason;
      const at = { day: effective.day, minute: effective.minute };
      const wake = clearCharacterWait(game, id, {
        reason: wakeReason,
        at,
        pause: interrupt,
        note: options?.note || (later ? `在 ${worldClockText(at)} 醒来，现在 ${worldClockText(thread.clock)}` : '')
      });
      if (!wake) continue;
      wakes.push({ characterId: id, threadId: thread.id, ...wake });
      appendWorldLog(game, {
        kind: 'tick',
        summary: `等待${interrupt ? '中断' : '结束'} ${thread.name}：${game.characters[id]?.name || id} — ${wait.activity}（${worldClockText(at)}${later ? `；现在 ${worldClockText(thread.clock)}` : ''}）`,
        threadId: thread.id,
        at,
        location: thread.location,
        tags: ['thread', 'wait', interrupt ? 'survival' : 'wake'],
        secret: true
      });
    }
    if (wakes.length) {
      settleThreadSurvival(game, thread, thread.clock);
      thread.updatedAt = nowIso();
      touchGame(game);
    }
    return wakes;
  }

  function wakeCharacters(game, threadId, characterIds, options) {
    const thread = threadById(game, threadId);
    if (!thread) return null;
    const ids = uniqueStrings(characterIds, 24, 80).filter((id) => !!game.waits?.[id]);
    if (!ids.length) return null;
    const reason = ['until', 'interrupt', 'merge', 'close', 'move', 'split', 'clear'].includes(options?.reason)
      ? options.reason
      : 'interrupt';
    const advancesClock = ['until', 'interrupt', 'merge', 'close'].includes(reason);
    const wakes = [];
    let latestAt = { day: thread.clock.day, minute: thread.clock.minute };
    for (const id of ids) {
      const wait = game.waits[id];
      let at;
      if (options?.at) {
        at = normalizeThreadClock(options.at, thread.clock);
        if (diffWorldClock(thread.clock, at) < 0) at = { day: thread.clock.day, minute: thread.clock.minute };
        if (reason !== 'until' && diffWorldClock(wait.until, at) > 0) {
          at = { day: wait.until.day, minute: wait.until.minute };
        }
      } else {
        at = reason === 'until'
          ? { day: wait.until.day, minute: wait.until.minute }
          : { day: thread.clock.day, minute: thread.clock.minute };
      }
      const wake = clearCharacterWait(game, id, {
        reason,
        at,
        note: options?.note,
        pause: reason === 'interrupt'
      });
      if (!wake) continue;
      wakes.push(wake);
      if (diffWorldClock(latestAt, wake.at) > 0) latestAt = { day: wake.at.day, minute: wake.at.minute };
    }
    if (!wakes.length) return null;
    if (advancesClock && diffWorldClock(thread.clock, latestAt) > 0) {
      thread.clock = { day: latestAt.day, minute: latestAt.minute };
      if (thread.kind === 'main') syncWorldToMainThread(game);
    }
    settleThreadSurvival(game, thread, thread.clock);
    thread.updatedAt = nowIso();
    const activities = wakes.map((wake) => wake.activity).join('；');
    appendWorldLog(game, {
      kind: 'tick',
      summary: reason === 'until'
        ? `等待结束 ${thread.name}：${activities}（${worldClockText(latestAt)}）`
        : `等待被打断 ${thread.name}：${activities}；${options?.note || reason}（${worldClockText(latestAt)}）`,
      threadId: thread.id,
      at: latestAt,
      location: thread.location,
      tags: ['thread', 'wait', reason],
      secret: true
    });
    touchGame(game);
    return {
      threadId: thread.id,
      reason,
      at: latestAt,
      activity: activities,
      note: oneLine(options?.note, 300),
      characters: wakes,
      plannedUntil: wakes[0]?.plannedUntil || null
    };
  }

  function wakeThreadWait(game, threadId, options) {
    const thread = threadById(game, threadId);
    if (!thread) return null;
    return wakeCharacters(game, thread.id, waitingCharacterIds(game, thread), options);
  }

  function finalizeMainWait(game) {
    const main = mainThreadOf(game);
    if (!main) return null;
    const humanIds = main.present.filter((id) => (
      game.players?.[id]?.controller === 'human' && !!game.waits?.[id]
    ));
    if (!humanIds.length) return null;
    if (humanIds.some((id) => isTravelWait(game.waits[id]))) return null;
    let from = { day: main.clock.day, minute: main.clock.minute };
    let at = { day: main.clock.day, minute: main.clock.minute };
    let plannedUntil = null;
    for (const id of humanIds) {
      const wait = game.waits[id];
      const effective = waitEffectiveUntil(wait);
      if (diffWorldClock(wait.startedAt, from) > 0) from = { day: wait.startedAt.day, minute: wait.startedAt.minute };
      if (diffWorldClock(at, effective) > 0) at = { day: effective.day, minute: effective.minute };
      if (!plannedUntil || diffWorldClock(wait.until, plannedUntil) > 0) {
        plannedUntil = { day: wait.until.day, minute: wait.until.minute };
      }
    }
    const activities = [];
    let interruptedHuman = '';
    for (const id of humanIds) {
      const wait = game.waits[id];
      const effective = waitEffectiveUntil(wait);
      const interrupt = diffWorldClock(effective, wait.until) > 0;
      if (interrupt && !interruptedHuman) interruptedHuman = id;
      activities.push(`${wait.activity}${interrupt ? '（资源中断）' : ''}`);
      clearCharacterWait(game, id, {
        reason: interrupt ? 'survival' : 'until',
        at: { day: effective.day, minute: effective.minute },
        pause: interrupt,
        note: interrupt ? 'player wait interrupted by survival' : 'player wait ended'
      });
    }
    main.clock = { day: at.day, minute: at.minute };
    main.updatedAt = nowIso();
    syncWorldToMainThread(game);
    const wakes = wakeDueWaits(game, main);
    settleThreadSurvival(game, main, at);
    appendWorldLog(game, {
      kind: 'tick',
      summary: `主线等待结束：${activities.join('；')}（${worldClockText(from)} → ${worldClockText(at)}）`,
      threadId: main.id,
      at,
      location: main.location,
      tags: ['thread', 'wait', 'main'],
      secret: true
    });
    pushChat(game, {
      role: 'system',
      threadId: main.id,
      text: `${interruptedHuman ? '等待中断' : '等待结束'}：${activities.join('；')}（${worldClockText(from)} → ${worldClockText(at)}）。${interruptedHuman ? '进食/休息后可以继续。' : ''}`,
      meta: { includeInHistory: false, waitEnd: true, waitInterrupted: !!interruptedHuman, characterId: interruptedHuman }
    });
    touchGame(game);
    return {
      threadId: main.id,
      reason: 'until',
      at,
      activity: activities.join('；'),
      characters: humanIds,
      plannedUntil,
      wakes
    };
  }

  function finishCycle(game, cycle, processedIds) {
    const ids = uniqueStrings(processedIds, 24, 80);
    const names = [];
    if (cycle) {
      cycle.sideIds = ids;
      for (const id of ids) {
        const thread = threadById(game, id);
        if (!thread) continue;
        if (thread.status !== 'closed') thread.lastCycleId = cycle.number;
        names.push(thread.name);
      }
      appendWorldLog(game, {
        kind: 'world',
        summary: `循环 C${cycle.number} 处理：${names.join('、') || '无'}`,
        threadId: mainThreadOf(game)?.id || '',
        at: mainThreadClock(game),
        location: mainThreadOf(game)?.location || game.state.world.currentLocation,
        tags: ['cycle', 'side', 'done']
      });
      game.state.cycle = null;
    }
    touchGame(game);
    return { cycleNumber: cycle?.number || 0, ids, names };
  }
