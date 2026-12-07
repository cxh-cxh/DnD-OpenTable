// Slice: 主线重命名/校准、建线、移除、移动. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/threads.md
  function renameLegacyMainThread(game, thread) {
    if (!thread || thread.kind !== 'side') return;
    if (String(thread.name || '').trim() !== '主线') return;
    const names = (thread.present || [])
      .map((id) => game.characters[id]?.name || id)
      .filter(Boolean)
      .join('、');
    thread.name = `${thread.location || '支线'}${names ? `（${names}）` : ''}`;
  }

  function reconcileMainThread(game, options) {
    const threads = game.state.threads || [];
    const activeId = oneLine(game.activeCharacterId, 80);
    let main = activeId ? threads.find((thread) => thread.status !== 'closed' && thread.present.includes(activeId)) : null;
    if (!main) main = threads.find((thread) => thread.kind === 'main' && thread.status !== 'closed');
    if (!main) main = threads.find((thread) => thread.status !== 'closed');
    if (!main) {
      main = normalizeThread({
        id: 'main',
        name: '主线',
        location: game.state.world.currentLocation,
        region: game.state.world.region,
        present: activeId ? [activeId] : [],
        clock: worldClockSnapshot(game.state.world)
      });
      threads.push(main);
    }
    if (activeId && !main.present.includes(activeId)) main.present.push(activeId);
    for (const thread of threads) {
      thread.kind = thread.id === main.id ? 'main' : 'side';
      if (thread.status === 'closed' && thread.kind === 'main') thread.status = 'open';
      renameLegacyMainThread(game, thread);
    }
    game.state.threads = threads;
    // A headless side-line turn still has to keep operating on its own line even
    // though the human line is the true `main` line. Without this, a thread
    // tool inside a side heartbeat would redirect every later tool call (tick,
    // narrate, round) to the human line.
    const keepActiveId = oneLine(options?.keepActiveThreadId, 80);
    const kept = keepActiveId
      ? threads.find((thread) => thread.id === keepActiveId && thread.status !== 'closed')
      : null;
    game.state.activeThreadId = kept ? kept.id : main.id;
    syncWorldToMainThread(game);
    return main;
  }

  function ensureThreads(game) {
    game.state.threads = normalizeThreads(game.state.threads);
    const threadList = game.state.threads;
    const humanIds = Object.entries(game.players || {})
      .filter(([, player]) => player.controller === 'human')
      .map(([id]) => id)
      .filter((id) => game.characters[id]);
    if (!game.activeCharacterId || !game.characters[game.activeCharacterId]) {
      game.activeCharacterId = humanIds[0] || Object.keys(game.characters)[0] || '';
    }
    if (humanIds.length && game.players[game.activeCharacterId]?.controller !== 'human') {
      game.activeCharacterId = humanIds[0];
    }

    if (!threadList.length) {
      threadList.push(normalizeThread({
        id: 'main',
        name: '主线',
        kind: 'main',
        location: game.state.world.currentLocation,
        region: game.state.world.region,
        present: Object.keys(game.characters),
        clock: worldClockSnapshot(game.state.world)
      }));
    }

    for (const thread of threadList) {
      thread.present = thread.present.filter((id) => game.characters[id]);
    }

    // Legacy saves used lastCycleId = cycleNumber + 1 as a one-shot skip
    // marker. When every side line was new, no cycle ever started and the
    // marker never expired. Migrate it to an explicit one-shot flag.
    const cycleNumber = Math.max(0, intOr(game.state.cycleNumber, 0));
    for (const thread of threadList) {
      if (thread.kind !== 'side' || thread.status === 'closed') continue;
      if (!thread.skipPending && thread.lastCycleId > cycleNumber) {
        thread.skipPending = true;
        thread.lastCycleId = cycleNumber;
      }
    }

    const activeId = oneLine(game.activeCharacterId, 80);
    let main = activeId ? threadList.find((thread) => thread.status !== 'closed' && thread.present.includes(activeId)) : null;
    if (!main) main = threadList.find((thread) => thread.kind === 'main' && thread.status !== 'closed');
    if (!main) main = threadList.find((thread) => thread.status !== 'closed') || threadList[0];
    if (!main) return null;
    if (activeId && !main.present.includes(activeId)) main.present.push(activeId);

    const ordered = [main, ...threadList.filter((thread) => thread !== main)];
    const seen = new Set();
    for (const thread of ordered) {
      thread.present = thread.present.filter((id) => {
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
    }
    for (const id of Object.keys(game.characters)) {
      if (!seen.has(id)) {
        main.present.push(id);
        seen.add(id);
      }
    }

    for (const thread of threadList) {
      thread.kind = thread.id === main.id ? 'main' : 'side';
      if (thread.kind === 'side') renameLegacyMainThread(game, thread);
    }

    // 0.26.x stored wait on the line, which froze every character in it. That
    // breaks rotating watch and a player resting while same-line AI act.
    // Migrate each legacy line wait to the characters that actually wait.
    game.waits = isPlainObject(game.waits) ? game.waits : {};
    game.lastWakes = isPlainObject(game.lastWakes) ? game.lastWakes : {};
    let migratedWait = false;
    for (const thread of threadList) {
      if (!thread.wait && !thread.lastWake) continue;
      let targets;
      if (thread.kind === 'main') {
        targets = activeId && thread.present.includes(activeId) && game.players[activeId]?.controller === 'human'
          ? [activeId]
          : thread.present.filter((id) => game.players[id]?.controller === 'human');
        if (!targets.length) {
          targets = thread.present.filter((id) => game.players[id]?.controller === 'ai' && game.players[id]?.enabled);
        }
        if (!targets.length) targets = thread.present.slice();
      } else {
        targets = thread.present.filter((id) => game.players[id]?.controller === 'ai' && game.players[id]?.enabled);
        if (!targets.length) targets = thread.present.slice();
      }
      for (const id of targets) {
        if (thread.wait && !game.waits[id]) game.waits[id] = deepClone(thread.wait);
        if (thread.lastWake && !game.lastWakes[id]) game.lastWakes[id] = deepClone(thread.lastWake);
        migratedWait = true;
      }
      thread.wait = null;
      thread.lastWake = null;
    }
    const presentEverywhere = new Set(threadList.flatMap((thread) => thread.present));
    for (const id of Object.keys(game.waits)) {
      if (!game.characters[id] || !presentEverywhere.has(id)) delete game.waits[id];
    }
    for (const id of Object.keys(game.lastWakes)) {
      if (!game.characters[id]) delete game.lastWakes[id];
    }
    if (migratedWait) {
      appendWorldLog(game, {
        kind: 'world',
        summary: '旧版线级等待已迁移为角色级等待。',
        threadId: main.id,
        at: main.clock,
        location: main.location,
        tags: ['wait', 'migration'],
        secret: true
      });
    }
    game.state.activeThreadId = main.id;
    syncWorldToMainThread(game);

    for (const message of game.chat || []) {
      if (!message.threadId || !threadList.some((thread) => thread.id === message.threadId)) {
        message.threadId = main.id;
      }
      if (message.witnesses === undefined) {
        if (message.role === 'ai-player' && message.meta?.private && message.characterId) {
          message.witnesses = [message.characterId];
        } else if (message.role === 'system' || message.role === 'error') {
          message.witnesses = null;
        } else {
          message.witnesses = main.present.slice();
        }
      }
    }
    for (const entry of game.worldLog || []) {
      if (!entry.threadId) entry.threadId = main.id;
    }
    return main;
  }

  function removeCharactersFromThreads(game, characterIds, options) {
    const ids = new Set(characterIds);
    const at = normalizeThreadClock(options?.at || game.state.world, game.state.world);
    if (!options?.skipReadingInterrupt) {
      interruptReadingSessionsForCharacters(
        game,
        [...ids],
        options?.reason || 'move',
        at,
        options?.note || 'character left the line'
      );
    }
    for (const thread of game.state.threads || []) {
      thread.present = thread.present.filter((id) => !ids.has(id));
      const journey = journeyForThread(game, thread.id);
      if (!journey || !['traveling', 'paused'].includes(journey.status)) continue;
      const removed = journey.participantIds.filter((id) => ids.has(id));
      if (!removed.length) continue;
      journey.participantIds = journey.participantIds.filter((id) => !ids.has(id));
      if (!journey.participantIds.length) {
        journey.status = 'cancelled';
        journey.eta = null;
      } else if (journey.status === 'traveling') {
        pauseJourney(game, thread, journey, 'interrupt');
      }
      journey.updatedAt = nowIso();
    }
    const cleared = [];
    for (const id of ids) {
      if (game.pausedWaits?.[id]) delete game.pausedWaits[id];
      if (!game.waits?.[id]) continue;
      const wake = clearCharacterWait(game, id, {
        reason: options?.reason || 'move',
        at,
        note: options?.note || 'character left the line'
      });
      if (wake) cleared.push(wake);
    }
    if (cleared.length) {
      appendWorldLog(game, {
        kind: 'tick',
        summary: `移动打断等待：${cleared.map((wake) => `${game.characters[wake.characterId]?.name || wake.characterId}（${wake.activity}）`).join('、')}`,
        threadId: options?.threadId || '',
        at: normalizeThreadClock(options?.at || game.state.world, game.state.world),
        location: options?.location || '',
        tags: ['thread', 'wait', options?.reason || 'move'],
        secret: true
      });
    }
  }

  function moveCharactersToThread(game, characterIds, threadId, options) {
    const target = threadById(game, threadId);
    if (!target || target.status === 'closed') throw new Error(`thread not found or closed: ${threadId}`);
    const ids = uniqueStrings(characterIds, 24, 80).filter((id) => game.characters[id]);
    const targetJourney = journeyForThread(game, target.id);
    const activeJourney = (journey) => !!journey && ['traveling', 'paused'].includes(journey.status);
    const targetActive = activeJourney(targetJourney);
    const sourceJourneys = Object.values(game.journeys || {}).filter((journey) => (
      journey.threadId !== target.id
      && activeJourney(journey)
      && journey.participantIds.some((id) => ids.includes(id))
    ));
    const transfer = sourceJourneys.length === 1
      && sourceJourneys[0].participantIds.every((id) => ids.includes(id))
      ? sourceJourneys[0]
      : null;
    const sourceThread = transfer ? threadById(game, transfer.threadId) : null;
    const transferStatus = transfer?.status || '';
    const transferPauseReason = transfer?.pauseReason || '';
    const transferPausedAt = transfer?.pausedAt || null;
    const routeMismatch = targetActive && !!transfer && !sameJourneyRoute(transfer, targetJourney);
    removeCharactersFromThreads(game, ids, {
      reason: options?.reason || 'move',
      at: options?.at || target.clock,
      note: options?.note,
      threadId: target.id,
      location: target.location,
      skipReadingInterrupt: !!options?.skipReadingInterrupt
    });
    const mergedPresent = uniqueStrings([...target.present, ...ids], 24, 80);
    let chosenJourney = null;
    let chosenFromSource = false;
    if (targetActive && transfer) {
      if (journeyProgressScore(transfer) > journeyProgressScore(targetJourney)) {
        chosenJourney = transfer;
        chosenFromSource = true;
      } else {
        chosenJourney = targetJourney;
      }
    } else if (targetActive) {
      chosenJourney = targetJourney;
    } else if (transfer) {
      chosenJourney = transfer;
      chosenFromSource = true;
    }
    if (chosenJourney) {
      if (chosenFromSource) {
        delete game.journeys[transfer.threadId];
        if (targetJourney && targetJourney !== transfer) delete game.journeys[target.id];
        transfer.threadId = target.id;
        transfer.participantIds = mergedPresent;
        transfer.status = transferStatus;
        transfer.pauseReason = transferStatus === 'paused' ? transferPauseReason : '';
        transfer.pausedAt = transferStatus === 'paused' ? transferPausedAt : null;
        transfer.eta = null;
        transfer.updatedAt = nowIso();
        game.journeys[target.id] = transfer;
        if (sourceThread) {
          target.location = sourceThread.location;
          target.region = sourceThread.region;
        }
      } else {
        if (transfer) delete game.journeys[transfer.threadId];
        targetJourney.participantIds = mergedPresent;
        targetJourney.updatedAt = nowIso();
      }
    }
    for (const id of ids) {
      if (!target.present.includes(id)) target.present.push(id);
    }
    target.pendingMergeInto = '';
    target.updatedAt = nowIso();
    if (routeMismatch) {
      appendWorldLog(game, {
        kind: 'world',
        summary: `移动汇合 ${target.name}（${target.id}）：路线不一致，按进度更多的 journey 合并`,
        threadId: target.id,
        at: target.clock,
        location: target.location,
        tags: ['thread', 'move', 'travel']
      });
    }
    return target;
  }
