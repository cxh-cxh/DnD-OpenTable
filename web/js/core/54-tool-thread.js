// Slice: toolThread、toolClock. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/threads.md
  function uniqueThreadId(game, base) {
    const root = slugify(base || 'thread');
    let id = root;
    let n = 2;
    while (threadById(game, id)) id = `${root}-${n++}`;
    return id;
  }

  function pendingMergeSources(game, threadId) {
    const target = oneLine(threadId, 80);
    if (!target) return [];
    return (game.state.threads || []).filter((thread) => (
      thread.id !== target
      && thread.status !== 'closed'
      && thread.pendingMergeInto === target
    ));
  }

  const THREAD_CARRYOVER_ROLES = ['dm', 'player', 'ai-player'];

  // When a character changes lines, the DM for the destination only receives
  // that line's chat history. Carry the last few messages the mover personally
  // witnessed so the DM can keep continuity without exposing the source line's
  // summary or secrets to the other characters.
  function threadCarryoverText(game, source, characterIds) {
    if (!source || !characterIds?.length) return '';
    const ids = uniqueStrings(characterIds, 24, 80).filter((id) => game.characters?.[id]);
    if (!ids.length) return '';
    const recent = (game.chat || []).filter((message) => {
      if ((message.threadId || 'main') !== source.id) return false;
      if (!THREAD_CARRYOVER_ROLES.includes(message.role)) return false;
      return ids.some((id) => chatVisibleTo(game, message, id, source.id));
    }).slice(-2);
    if (!recent.length) return '';
    const names = ids.map((id) => game.characters[id]?.name || id).join('、');
    const lines = recent.map((message) => {
      const who = message.role === 'dm'
        ? 'DM'
        : (game.characters[message.characterId]?.name || message.author || '玩家');
      return `- ${who}：${truncate(String(message.text || '').replace(/\s+/g, ' '), 400)}`;
    });
    return `【离场携带记忆】${names} 离开「${source.name}」（${source.location} · ${worldClockText(source.clock)}）前的最后经过：\n${lines.join('\n')}\n这些只属于 ${names} 的亲历记忆；当前线其他角色不知道，除非 ${names} 主动说出。不要把它写成当前线其他角色的见闻，也不要用它推断其他线现在的状态。`;
  }

  function pushThreadCarryover(game, target, characterIds, source) {
    if (!target || !source) return null;
    const ids = uniqueStrings(characterIds, 24, 80);
    const text = threadCarryoverText(game, source, ids);
    if (!text) return null;
    return pushChat(game, {
      role: 'system',
      threadId: target.id,
      text,
      witnesses: ids,
      meta: { includeInHistory: true, threadCarryover: true, hidden: true, characterIds: ids }
    });
  }

  function assertThreadTopologyUnlocked(thread) {
    if (roundTopologyLocked(thread)) {
      throw new Error(`thread topology is locked during round ${thread.round.number} (${thread.round.phase}); resolve the round first`);
    }
  }

  function assertRoundBoundary(thread, action) {
    if (thread?.round && ['declare', 'review'].includes(thread.round.phase)) {
      throw new Error(`cannot ${action} during round ${thread.round.number} (${thread.round.phase}); resolve the round first`);
    }
  }

  function threadPresenceStatus(game, thread) {
    const ids = uniqueStrings(thread?.present, 24, 80);
    if (!ids.length) return '（无人在场）';
    return ids.map((id) => {
      const ch = game.characters[id];
      if (!ch) return `- ${id}: missing sheet`;
      const hp = ch.combat?.hp || { current: 0, max: 0, temp: 0 };
      const conditions = characterStatusSummary(ch, { maxDescription: 80 });
      const exhaustion = Math.max(0, intOr(ch.combat?.exhaustion, 0));
      const equipped = (ch.inventory || []).filter((item) => item.equipped).map((item) => item.name).join('、');
      const controller = CONTROLLER_LABELS[game.players?.[id]?.controller] || '?';
      const survival = survivalEntrySummary(game, id);
      const survivalText = survival ? `，饱腹 ${survival.satiety}，精力 ${survival.energy}` : '';
      return `- ${ch.name}（${id}，${controller}）：HP ${hp.current}/${hp.max}${hp.temp ? ` (+${hp.temp})` : ''}，AC ${ch.combat?.ac ?? '?'}，状态：${conditions}${exhaustion ? `，力竭 ${exhaustion}` : ''}${survivalText}${equipped ? `；装备：${equipped}` : ''}`;
    }).join('\n');
  }

  function threadWaitSummary(game, thread) {
    const parts = waitingCharacterIds(game, thread).map((id) => {
      const wait = game.waits[id];
      return `${game.characters[id]?.name || id} 至 ${worldClockText(wait.until)}（${wait.activity}${wait.interruptible === false ? '，不可打断' : ''}）`;
    });
    return parts.join('、');
  }

  function continueCharacterWait(game, characterId, options) {
    const id = oneLine(characterId, 80);
    if (!id || !game.characters?.[id]) throw new Error(`character not found: ${id || '(none)'}`);
    if (game.waits?.[id]) throw new Error(`${game.characters[id].name || id} already has an active wait`);
    const paused = game.pausedWaits?.[id];
    if (!paused) throw new Error(`${game.characters[id].name || id} has no paused wait to continue`);
    if (paused.journeyId) throw new Error('travel pauses must be resumed with the travel tool');
    const line = options?.thread || characterThread(game, id);
    const journey = line ? journeyForThread(game, line.id) : null;
    if (journey?.status === 'traveling') throw new Error('队伍正在赶路；先 travel stop 再继续等待。');
    if (paused.tier === 'long' && options?.thread?.kind === 'main') {
      throw new Error('long main-line waits cannot be continued in place; start a new long wait');
    }
    const threshold = survivalLowThreshold(game);
    const entry = ensureSurvivalEntry(game, id);
    if (!options?.force && entry && (entry.satiety < threshold || entry.energy < threshold)) {
      throw new Error(`${game.characters[id].name || id} is still low (satiety ${Math.round(entry.satiety)}, energy ${Math.round(entry.energy)}); eat or rest first, or pass force:true with a note`);
    }
    const thread = options?.thread || characterThread(game, id) || mainThreadOf(game);
    if (!thread || !thread.present.includes(id)) throw new Error(`${game.characters[id].name || id} is not present in the current line`);
    const at = normalizeThreadClock(thread.clock, thread.clock);
    const until = addWorldMinutes(at, paused.remainingMinutes);
    const wait = normalizeCharacterWait({
      activity: paused.activity,
      startedAt: at,
      until,
      reason: paused.reason,
      interruptible: paused.interruptible,
      rest: paused.rest,
      satietyRecovery: paused.satietyRecovery,
      energyRecovery: paused.energyRecovery,
      tier: paused.tier,
      selfSufficient: paused.selfSufficient,
      survivalMode: paused.survivalMode,
      totalMinutes: paused.remainingMinutes,
      recoveryTotal: paused.recoveryTotal,
      recoveryApplied: { satiety: 0, energy: 0 }
    }, at);
    if (!wait) throw new Error('could not rebuild the paused wait');
    game.waits[id] = wait;
    refreshWaitInterruptAt(game, id);
    delete game.pausedWaits[id];
    delete game.lastWakes[id];
    if (options?.force && options?.note) {
      appendWorldLog(game, {
        kind: 'tick',
        summary: `强制继续等待：${game.characters[id]?.name || id} — ${oneLine(options.note, 300)}`,
        threadId: thread.id,
        at,
        location: thread.location,
        tags: ['thread', 'wait', 'continue', 'force'],
        secret: true
      });
    }
    return { wait, paused };
  }

  function toolThread(game, args, ctx) {
    const action = String(args.action || 'list');
    const threads = game.state.threads || [];
    const current = activeThread(game);
    const keepActiveThreadId = oneLine(ctx?.headlessThreadId, 80);
    const reconcile = () => reconcileMainThread(game, { keepActiveThreadId });

    if (action === 'list') {
      if (!threads.length) return toolResult(true, 'no threads');
      return toolResult(true, threads.map((thread) => {
        const mark = thread.id === current?.id ? '*' : ' ';
        const pending = (thread.pending || []).filter((entry) => entry.status !== 'resolved').length;
        const wait = threadWaitSummary(game, thread);
        return `${mark} [${thread.kind}] ${thread.id} — ${thread.name} @ ${thread.location} · ${worldClockText(thread.clock)} · ${thread.status} · 在场：${threadPresentNames(game, thread)}${pending ? ` · 待办 ${pending}` : ''}${wait ? ` · 等待：${wait}` : ''}${thread.summary ? `\n    ${thread.summary}` : ''}`;
      }).join('\n'));
    }

    if (action === 'summarize') {
      const thread = args.thread_id ? threadById(game, args.thread_id) : current;
      if (!thread) throw new Error('thread not found');
      thread.summary = truncate(String(args.summary || args.text || ''), 2000);
      thread.updatedAt = nowIso();
      touchGame(game);
      return toolResult(true, `[${thread.name}] summary updated`);
    }

    if (action === 'continue') {
      const thread = args.thread_id ? threadById(game, args.thread_id) : current;
      if (!thread) throw new Error('thread not found');
      assertRoundBoundary(thread, 'continue wait');
      const requested = uniqueStrings([
        ...(Array.isArray(args.character_ids) ? args.character_ids : []),
        ...(args.character_id ? [args.character_id] : [])
      ], 24, 80).filter((id) => game.characters[id]);
      const targets = requested.length
        ? requested
        : thread.present.filter((id) => game.pausedWaits?.[id] && !game.waits?.[id]);
      if (!targets.length) throw new Error(`[${thread.name}] has no paused waits to continue`);
      const continued = [];
      for (const id of targets) {
        const result = continueCharacterWait(game, id, {
          thread,
          force: args.force === true,
          note: args.note
        });
        continued.push({ characterId: id, ...result.wait });
      }
      thread.updatedAt = nowIso();
      touchGame(game);
      return toolResult(true, `[${thread.name}] continued wait for ${continued.map((wait) => `${game.characters[wait.characterId]?.name || wait.characterId}（至 ${worldClockText(wait.until)}）`).join('、')}`, {
        waits: continued,
        clock: thread.clock
      });
    }

    if (action === 'wait') {
      const thread = args.thread_id ? threadById(game, args.thread_id) : current;
      if (!thread) throw new Error('thread not found');
      assertRoundBoundary(thread, 'start a wait');
      if (thread.status === 'closed') throw new Error(`thread is closed: ${thread.id}`);
      const present = uniqueStrings(thread.present, 24, 80);
      const requested = uniqueStrings([
        ...(Array.isArray(args.character_ids) ? args.character_ids : []),
        ...(args.character_id ? [args.character_id] : [])
      ], 24, 80).filter((id) => game.characters[id]);
      const outside = requested.filter((id) => !present.includes(id));
      if (outside.length) {
        throw new Error(`${outside.map((id) => game.characters[id]?.name || id).join('、')} not in [${thread.name}] (${thread.id}); move them first`);
      }
      if (args.clear) {
        const targets = requested.length ? requested : present;
        const cleared = [];
        const pausedCleared = [];
        for (const id of targets) {
          const wake = clearCharacterWait(game, id, {
            reason: 'clear',
            at: thread.clock,
            note: 'wait cleared'
          });
          if (wake) cleared.push(wake);
          if (game.pausedWaits?.[id]) {
            delete game.pausedWaits[id];
            pausedCleared.push(id);
          }
        }
        if (!cleared.length && !pausedCleared.length) return toolResult(true, `[${thread.name}] no character waits to clear`);
        thread.updatedAt = nowIso();
        appendWorldLog(game, {
          kind: 'tick',
          summary: `等待取消 ${thread.name}：${cleared.map((wake) => `${game.characters[wake.characterId]?.name || wake.characterId}（${wake.activity}）`).join('、')}`,
          threadId: thread.id,
          at: thread.clock,
          location: thread.location,
          tags: ['thread', 'wait', 'clear'],
          secret: true
        });
        touchGame(game);
        return toolResult(true, `[${thread.name}] wait cleared for ${cleared.map((wake) => game.characters[wake.characterId]?.name || wake.characterId).join('、')}`, {
          cleared,
          clock: thread.clock
        });
      }
      let targets;
      if (requested.length) {
        targets = requested;
      } else if (args.all_present) {
        targets = present;
      } else if (thread.kind === 'main') {
        const humans = present.filter((id) => game.players[id]?.controller === 'human');
        targets = humans.length
          ? humans
          : present.filter((id) => game.players[id]?.controller === 'ai' && game.players[id]?.enabled);
      } else {
        targets = present.filter((id) => game.players[id]?.controller === 'ai' && game.players[id]?.enabled);
      }
      targets = uniqueStrings(targets, 24, 80);
      if (!targets.length) throw new Error(`wait needs at least one character in [${thread.name}]; pass character_ids or all_present`);
      const blocked = targets.filter((id) => {
        const line = characterThread(game, id);
        const journey = line ? journeyForThread(game, line.id) : null;
        return journey?.status === 'traveling';
      });
      if (blocked.length) throw new Error('队伍正在赶路；先 travel stop 再休息/守夜。');
      const activity = oneLine(args.activity || args.text || args.reason, 240);
      if (!activity) throw new Error('wait requires activity (what the character is doing)');
      const until = resolveWorldClockTarget(thread.clock, args || {});
      const duration = diffWorldClock(thread.clock, until);
      if (duration <= 0) throw new Error('wait must end after the line clock');
      const isLong = duration >= LONG_SKIP_MINUTES;
      if (isLong && args.self_sufficient !== true) {
        throw new Error('24 小时以上的等待需要自给自足（旅店/补给/庇护）；用更短的 wait，或先安排补给。');
      }
      const rest = ['short', 'long'].includes(args.rest) ? args.rest : '';
      const satietyRecovery = args.satiety_recovery == null
        ? null
        : clamp(numberOr(args.satiety_recovery, 0), 0, SURVIVAL_MAX);
      const energyRecovery = args.energy_recovery == null
        ? (rest ? survivalRestEnergy(rest, duration) : null)
        : clamp(numberOr(args.energy_recovery, 0), 0, SURVIVAL_MAX);
      if (isLong) {
        const active = targets.filter((id) => game.waits?.[id]);
        if (active.length) throw new Error(`these characters already have an active wait: ${active.map((id) => game.characters[id]?.name || id).join('、')}`);
      }
      if (isLong && thread.kind === 'main') {
        const request = createTimeSkipRequest(game, {
          requestedBy: game.activeCharacterId,
          from: thread.clock,
          to: until,
          reason: activity,
          kind: 'wait',
          survivalMode: 'paused',
          wait: {
            activity,
            until,
            rest,
            satietyRecovery,
            energyRecovery,
            participants: targets
          }
        });
        if (!request) throw new Error('could not create the long-wait time skip request');
        touchGame(game);
        return toolResult(true, `[${thread.name}] 长等待已提交给世界引擎：${activity}（${worldClockText(thread.clock)} → ${worldClockText(until)}）`, {
          request,
          deferred: { type: 'time_skip', timeSkipId: request.id, request }
        });
      }
      const waits = [];
      for (const id of targets) {
        const existing = game.waits?.[id];
        if (existing?.reading) settleReadingWait(game, id, existing, thread.clock, 'interrupt');
        if (existing) settleWaitSurvival(game, id, existing, thread.clock);
        const wait = normalizeCharacterWait({
          activity,
          until,
          reason: args.reason,
          startedAt: rest ? thread.clock : (existing?.startedAt || thread.clock),
          interruptible: args.interruptible,
          rest,
          satietyRecovery,
          energyRecovery,
          tier: isLong ? 'long' : undefined,
          selfSufficient: isLong ? true : false
        }, thread.clock);
        if (!wait) throw new Error(`could not create wait for ${game.characters[id]?.name || id}`);
        game.waits[id] = wait;
        refreshWaitInterruptAt(game, id);
        delete game.lastWakes[id];
        waits.push({ characterId: id, ...game.waits[id] });
      }
      thread.updatedAt = nowIso();
      appendWorldLog(game, {
        kind: 'tick',
        summary: `${waits.some((wait) => game.waits[wait.characterId]?.startedAt && diffWorldClock(wait.startedAt, thread.clock) < 0) ? '等待更新' : '等待开始'} ${thread.name}：${waits.map((wait) => game.characters[wait.characterId]?.name || wait.characterId).join('、')} — ${activity}（${worldClockText(thread.clock)} → ${worldClockText(until)}）`,
        threadId: thread.id,
        at: thread.clock,
        location: thread.location,
        tags: ['thread', 'wait', 'character'],
        secret: true
      });
      touchGame(game);
      return toolResult(true, `[${thread.name}] waiting until ${worldClockText(until)}: ${waits.map((wait) => game.characters[wait.characterId]?.name || wait.characterId).join('、')} — ${activity}; line clock stays at ${worldClockText(thread.clock)}. Active characters in the line still get heartbeats; waiting characters are skipped.`, {
        waits,
        clock: thread.clock
      });
    }

    if (action === 'wake') {
      const thread = args.thread_id ? threadById(game, args.thread_id) : current;
      if (!thread) throw new Error('thread not found');
      assertRoundBoundary(thread, 'wake a character');
      const present = uniqueStrings(thread.present, 24, 80);
      const requested = uniqueStrings([
        ...(Array.isArray(args.character_ids) ? args.character_ids : []),
        ...(args.character_id ? [args.character_id] : [])
      ], 24, 80).filter((id) => game.characters[id]);
      const targets = requested.length ? requested : waitingCharacterIds(game, thread);
      if (!targets.length) throw new Error(`[${thread.name}] has no waiting characters`);
      const outside = targets.filter((id) => !present.includes(id));
      if (outside.length) {
        throw new Error(`${outside.map((id) => game.characters[id]?.name || id).join('、')} not in [${thread.name}] (${thread.id})`);
      }
      const notWaiting = targets.filter((id) => !game.waits?.[id]);
      if (notWaiting.length) {
        throw new Error(`${notWaiting.map((id) => game.characters[id]?.name || id).join('、')} not waiting in [${thread.name}]`);
      }
      const locked = targets.filter((id) => game.waits[id].interruptible === false);
      if (locked.length) {
        throw new Error(`${locked.map((id) => game.characters[id]?.name || id).join('、')} wait is marked non-interruptible; use thread wait clear before waking`);
      }
      let at = null;
      if (args.at_day !== undefined || args.at_minute !== undefined || args.advance_minutes !== undefined) {
        at = resolveWorldClockTarget(thread.clock, {
          to_day: args.at_day !== undefined ? args.at_day : args.to_day,
          to_minute: args.at_minute !== undefined ? args.at_minute : args.to_minute,
          advance_minutes: args.advance_minutes
        });
      } else if (thread.kind !== 'main') {
        const frontier = mainFrontierClock(game);
        at = diffWorldClock(thread.clock, frontier) >= 0 ? frontier : thread.clock;
      }
      const wake = wakeCharacters(game, thread.id, targets, {
        reason: 'interrupt',
        at,
        note: args.reason || args.note || 'event'
      });
      if (!wake) throw new Error('could not wake thread');
      return toolResult(true, `[${thread.name}] wait interrupted for ${wake.characters.map((entry) => game.characters[entry.characterId]?.name || entry.characterId).join('、')} at ${worldClockText(wake.at)}: ${wake.activity}${wake.note ? `；${wake.note}` : ''}`, { wake });
    }


    if (action === 'pending') {
      const thread = args.thread_id ? threadById(game, args.thread_id) : current;
      if (!thread) throw new Error('thread not found');
      if (args.clear) {
        thread.pending = [];
        thread.updatedAt = nowIso();
        touchGame(game);
        return toolResult(true, `[${thread.name}] pending actions cleared`);
      }
      if (args.pending_id) {
        const pending = (thread.pending || []).find((entry) => entry.id === String(args.pending_id));
        if (!pending) throw new Error(`pending action not found: ${args.pending_id}`);
        pending.status = args.status === 'pending' ? 'pending' : 'resolved';
        thread.updatedAt = nowIso();
        touchGame(game);
        return toolResult(true, `[${thread.name}] ${pending.id} → ${pending.status}: ${pending.text}`);
      }
      const text = oneLine(args.text || args.summary, 500);
      if (text) {
        thread.pending = normalizePending(thread.pending);
        if (thread.pending.length >= MAX_THREAD_PENDING) throw new Error(`thread already has ${MAX_THREAD_PENDING} pending actions`);
        const next = thread.pending.reduce((max, entry) => Math.max(max, intOr(String(entry.id).replace(/\D/g, ''), 0)), 0) + 1;
        thread.pending.push({
          id: `p${next}`,
          text,
          characterId: oneLine(args.character_id, 80),
          status: 'pending',
          createdAt: nowIso()
        });
        thread.updatedAt = nowIso();
        touchGame(game);
        return toolResult(true, `[${thread.name}] pending ${next}: ${text}`);
      }
      const list = thread.pending || [];
      return toolResult(true, list.length
        ? list.map((entry) => `${entry.id} [${entry.status}]${entry.characterId ? ` ${game.characters[entry.characterId]?.name || entry.characterId}` : ''} — ${entry.text}`).join('\n')
        : 'no pending actions');
    }

    if (action === 'create' || action === 'split') {
      if (threads.filter((thread) => thread.status !== 'closed').length >= 24) {
        throw new Error('too many open threads (max 24)');
      }
      const base = current;
      if (action === 'split') assertThreadTopologyUnlocked(base);
      const name = oneLine(args.name, 120) || (action === 'split' ? `${base?.name || '主线'} 分线` : '侧线');
      const id = uniqueThreadId(game, args.thread_id || name);
      let ids = uniqueStrings(args.character_ids, 24, 80).filter((characterId) => game.characters[characterId]);
      const sourceThreads = ids.length
        ? threads.filter((thread) => ids.some((characterId) => thread.present.includes(characterId)))
        : [];
      if (action === 'create') {
        assertThreadTopologyUnlocked(base);
        for (const source of sourceThreads) assertThreadTopologyUnlocked(source);
      }
      const latestClock = sourceThreads.reduce(
        (max, thread) => (diffWorldClock(thread.clock, max) > 0 ? thread.clock : max),
        base?.clock || worldClockSnapshot(game.state.world)
      );
      if (action === 'split') {
        if (!base) throw new Error('no current thread to split');
        if (!ids.length) throw new Error('split requires character_ids');
        const outside = ids.filter((characterId) => !base.present.includes(characterId));
        if (outside.length) throw new Error(`not in the current line: ${outside.join(', ')}`);
      }
      removeCharactersFromThreads(game, ids, {
        reason: 'split',
        at: base?.clock || latestClock,
        note: `split to ${name}`,
        threadId: base?.id || '',
        location: base?.location || ''
      });
      const thread = normalizeThread({
        id,
        name,
        kind: 'side',
        location: args.location || base?.location || game.state.world.currentLocation,
        region: args.region || base?.region || game.state.world.region,
        present: ids,
        clock: latestClock,
        summary: args.summary || ''
      });
      threads.push(thread);
      game.state.threads = threads;
      const carryoverSources = action === 'split' && base ? [base] : sourceThreads;
      for (const source of carryoverSources) pushThreadCarryover(game, thread, ids, source);
      thread.lastCycleId = Math.max(0, intOr(game.state.cycleNumber, 0));
      thread.skipPending = true;
      let questNotes = [];
      if (action === 'split' && base) {
        questNotes = moveQuestsForCharacters(game, ids, base.id, thread.id);
        base.updatedAt = nowIso();
        if (!base.present.length && base.id !== thread.id) {
          demoteInSceneNpcsForThread(game, base.id);
          base.status = 'closed';
          base.summary = base.summary || '所有角色已离开这条线。';
        }
      }
      // Splitting/creating removes characters from their old lines; any battle
      // order on those lines must drop them and hand the turn to the next actor.
      const closedBattles = [];
      for (const source of sourceThreads) {
        reconcileBattleOrder(game, source.id);
        if (closeBattleOnEmptyLine(game, source)) closedBattles.push(source.name);
      }
      const main = reconcile();
      appendWorldLog(game, {
        kind: 'world',
        summary: `${action === 'split' ? '拆分' : '创建'}分线 ${thread.name}（${thread.id}）@ ${thread.location}；在场：${threadPresentNames(game, thread)}`,
        threadId: thread.id,
        at: thread.clock,
        location: thread.location,
        tags: ['thread', action]
      });
      touchGame(game);
      settleThreadSurvival(game, thread, thread.clock);
      const battleNote = closedBattles.length ? `\n战斗自动结束：${closedBattles.join('、')}（所有角色离开战斗线）` : '';
      return toolResult(true, `${action === 'split' ? 'split' : 'created'} [${thread.kind}] ${thread.id} — ${thread.name} @ ${thread.location}; 在场：${threadPresentNames(game, thread)}; 主线：${main.name} (${main.id})\n新线在场状态：\n${threadPresenceStatus(game, thread)}${questNotes.length ? `\n${questNotes.join('\n')}` : ''}${battleNote}`);
    }

    if (action === 'move') {
      const target = threadById(game, args.thread_id || '');
      if (!target) throw new Error('move requires a valid thread_id');
      if (target.status === 'closed') throw new Error(`target thread is closed: ${target.id}`);
      const ids = uniqueStrings(args.character_ids, 24, 80).filter((characterId) => game.characters[characterId]);
      if (!ids.length) throw new Error('move requires character_ids');
      const sources = threads.filter((thread) => thread.id !== target.id && ids.some((id) => thread.present.includes(id)));
      assertBattleArrivalUnlocked(target);
      assertThreadTopologyUnlocked(target);
      for (const source of sources) assertThreadTopologyUnlocked(source);
      const latest = sources.reduce((max, thread) => (diffWorldClock(thread.clock, max) > 0 ? thread.clock : max), target.clock);
      const beforeClock = { day: target.clock.day, minute: target.clock.minute };
      const questNotes = [];
      for (const source of sources) {
        questNotes.push(...moveQuestsForCharacters(game, ids, source.id, target.id, { notify: true }));
        interruptReadingSessionsForCharacters(game, ids, 'move', source.clock, `moved from ${source.name}`);
      }
      moveCharactersToThread(game, ids, target.id, {
        reason: 'move',
        at: latest,
        note: `moved to ${target.name}`,
        skipReadingInterrupt: true
      });
      if (diffWorldClock(target.clock, latest) > 0) {
        target.clock = { day: latest.day, minute: latest.minute };
        target.updatedAt = nowIso();
        appendWorldLog(game, {
          kind: 'world',
          summary: `移动对齐：${target.name} ${worldClockText(beforeClock)} → ${worldClockText(target.clock)}`,
          threadId: target.id,
          at: target.clock,
          location: target.location,
          tags: ['thread', 'move']
        });
      }
      for (const source of sources) pushThreadCarryover(game, target, ids, source);
      const movedNames = ids.map((id) => game.characters[id]?.name || id);
      const sourceNames = sources.map((source) => source.name).filter(Boolean);
      target.pendingArrivals = uniqueStrings([...(target.pendingArrivals || []), ...ids], 24, 80);
      for (const source of sources) {
        if ((source.present || []).length) continue;
        source.pendingMergeInto = target.id;
        source.updatedAt = nowIso();
      }
      pushChat(game, {
        role: 'system',
        threadId: target.id,
        text: `汇合到达：${movedNames.join('、')}${sourceNames.length ? ` 从 ${sourceNames.join('、')}` : ''}来到 ${target.name}。`,
        meta: { includeInHistory: true, threadArrival: true, characterIds: ids.slice() }
      });
      for (const line of [target, ...sources]) reconcileBattleOrder(game, line.id);
      const closedBattles = sources.filter((source) => closeBattleOnEmptyLine(game, source)).map((source) => source.name);
      const main = reconcile();
      touchGame(game);
      settleThreadSurvival(game, target, target.clock);
      const pendingSources = sources.filter((source) => source.pendingMergeInto === target.id).map((source) => source.name);
      const battleNote = closedBattles.length ? `\n战斗自动结束：${closedBattles.join('、')}（所有角色离开战斗线）` : '';
      return toolResult(true, `moved ${ids.join(', ')} to ${target.name} (${target.id}); 主线：${main.name} (${main.id})\n汇合到达：${movedNames.join('、')}${pendingSources.length ? `\n待汇合：${pendingSources.join('、')} 已空；下一次 round open 前先 thread merge。` : ''}\n汇合后在场状态：\n${threadPresenceStatus(game, target)}${questNotes.length ? `\n${questNotes.join('\n')}` : ''}${battleNote}`);
    }

    if (action === 'merge') {
      const from = threadById(game, args.from_thread_id || current?.id || '');
      const into = threadById(game, args.into_thread_id || args.thread_id || '');
      if (!from || !into) throw new Error('merge requires from_thread_id and into_thread_id');
      if (from.id === into.id) throw new Error('cannot merge a thread into itself');
      assertBattleArrivalUnlocked(into);
      assertThreadTopologyUnlocked(from);
      assertThreadTopologyUnlocked(into);
      if (from.status === 'closed') throw new Error(`thread is already closed: ${from.id}`);
      if (into.status === 'closed') throw new Error(`target thread is closed: ${into.id}`);
      const fromJourney = journeyForThread(game, from.id);
      const intoJourney = journeyForThread(game, into.id);
      const activeJourney = (journey) => !!journey && ['traveling', 'paused'].includes(journey.status);
      const fromActive = activeJourney(fromJourney);
      const intoActive = activeJourney(intoJourney);
      const chosenJourney = fromActive && intoActive
        ? (journeyProgressScore(fromJourney) > journeyProgressScore(intoJourney) ? fromJourney : intoJourney)
        : fromActive
          ? fromJourney
          : intoActive
            ? intoJourney
            : null;
      const chosenLine = chosenJourney === fromJourney ? from : chosenJourney === intoJourney ? into : null;
      const routeMismatch = fromActive && intoActive && !sameJourneyRoute(fromJourney, intoJourney);
      const mergedPresent = uniqueStrings([...into.present, ...from.present], 24, 80);
      const targetWaiters = into.present.filter((id) => !!game.waits?.[id]);
      if (chosenJourney) {
        if (game.journeys[from.id]) delete game.journeys[from.id];
        if (game.journeys[into.id]) delete game.journeys[into.id];
        chosenJourney.threadId = into.id;
        chosenJourney.participantIds = mergedPresent.slice();
        if (chosenJourney.status === 'traveling') {
          chosenJourney.pauseReason = '';
          chosenJourney.pausedAt = null;
        }
        chosenJourney.eta = null;
        chosenJourney.updatedAt = nowIso();
        game.journeys[into.id] = chosenJourney;
        if (chosenLine === from) {
          into.location = from.location;
          into.region = from.region;
        }
      } else if (game.journeys[from.id]) {
        delete game.journeys[from.id];
      }
      const arrivals = uniqueStrings(from.present, 24, 80);
      const arrivalNames = arrivals.map((id) => game.characters[id]?.name || id);
      for (const id of from.present) delete game.pausedWaits?.[id];
      into.present = mergedPresent;
      into.pendingArrivals = uniqueStrings([...(into.pendingArrivals || []), ...arrivals], 24, 80);
      const later = diffWorldClock(into.clock, from.clock) >= 0 ? from.clock : into.clock;
      const fromBefore = { day: from.clock.day, minute: from.clock.minute };
      const wakeNotes = [];
      if (chosenJourney?.status === 'traveling' && targetWaiters.length) {
        try {
          const targetWake = wakeCharacters(game, into.id, targetWaiters, {
            reason: 'merge',
            at: later,
            note: `并入 ${into.name}，旅行继续`
          });
          if (targetWake) wakeNotes.push(`${into.name}：${targetWake.activity}`);
        } catch (err) {
          chosenJourney.status = 'paused';
          chosenJourney.pauseReason = 'interrupt';
          chosenJourney.pausedAt = later;
          wakeNotes.push(`${into.name}：目标线等待未能打断，旅行改为暂停`);
        }
      }
      const travelNote = chosenJourney
        ? `旅行：${chosenJourney.from} → ${chosenJourney.to}（${chosenJourney.status}，已走 ${chosenJourney.travelElapsedMinutes}/${chosenJourney.totalMinutes}）`
        : '';
      interruptReadingSessionsForCharacters(game, from.present, 'merge', from.clock, `merged into ${into.name}`);
      const mergeWake = wakeCharacters(game, from.id, from.present, {
        reason: 'merge',
        at: later,
        note: `并入 ${into.name}`
      });
      if (mergeWake) wakeNotes.push(`${from.name}：${mergeWake.activity}`);
      into.clock = { day: later.day, minute: later.minute };
      into.beat = Math.max(intOr(into.beat, 0), intOr(from.beat, 0));
      if (args.summary) into.summary = truncate(String(args.summary), 2000);
      const questMerges = [];
      for (const quest of [...(game.state.quests || [])]) {
        if (quest.threadId !== from.id) continue;
        const rootId = questRootId(quest);
        quest.knownTo = uniqueStrings([...(quest.knownTo || []), ...(from.present || [])], 80, 80);
        const targetQuest = findQuestByRoot(game, into.id, rootId, { preferVisible: true });
        if (targetQuest) {
          targetQuest.knownTo = uniqueStrings([...(targetQuest.knownTo || []), ...into.present], 80, 80);
          const report = mergeQuestBranches(game, targetQuest, quest, { sourceThreadId: from.id });
          if (report) questMerges.push(report);
        } else {
          quest.threadId = into.id;
          quest.rootId = rootId;
          quest.pendingMerge = false;
          quest.mergeTargetId = '';
          quest.knownTo = uniqueStrings([...(quest.knownTo || []), ...into.present], 80, 80);
          quest.updatedAt = nowIso();
          addQuestMergeMemory(game, quest, { sourceThreadId: from.id, newQuest: true });
          pushQuestChatEvent(game, quest, 'merged', {
            merge: {
              newQuest: true,
              sourceThreadId: from.id,
              sourceThreadName: from.name,
              sourceQuestId: quest.id,
              sourceTitle: quest.title
            }
          });
          questMerges.push({ newQuest: true, target: quest, conflicts: [] });
        }
      }
      for (const clock of Object.values(game.state.clocks || {})) {
        if (clock && clock.threadId === from.id) clock.threadId = into.id;
      }
      if ((from.pending || []).length) {
        into.pending = normalizePending([...(into.pending || []), ...from.pending]).slice(0, MAX_THREAD_PENDING);
        from.pending = [];
      }
      for (const npc of game.state.npcs || []) {
        if (npc.inScene && npc.threadId === from.id) npc.threadId = into.id;
      }
      for (const archive of Object.values(game.offstageCharacters || {})) {
        if (archive.offstage?.threadId === from.id) archive.offstage.threadId = into.id;
      }
      pushThreadCarryover(game, into, arrivals, from);
      from.present = [];
      from.status = 'closed';
      from.mergedInto = into.id;
      from.pendingMergeInto = '';
      into.pendingMergeInto = '';
      from.clock = { day: later.day, minute: later.minute };
      from.location = into.location;
      from.updatedAt = nowIso();
      into.updatedAt = nowIso();
      // The merged line loses all of its actors; the destination line only gains
      // them through an explicit round join.
      reconcileBattleOrder(game, from.id);
      const battleClosed = closeBattleOnEmptyLine(game, from);
      reconcileBattleOrder(game, into.id);
      pushChat(game, {
        role: 'system',
        threadId: into.id,
        text: `${from.name} 与 ${into.name} 汇合。${arrivalNames.length ? `到达：${arrivalNames.join('、')}。` : ''}${wakeNotes.length ? `等待被打断：${wakeNotes.join('；')}。` : ''}`,
        meta: { includeInHistory: true }
      });
      const main = reconcile();
      const gap = diffWorldClock(fromBefore, later);
      appendWorldLog(game, {
        kind: 'world',
        summary: `汇合分线 ${from.name}（${from.id}）→ ${into.name}（${into.id}）${gap > 0 ? `；支线时钟 ${worldClockText(fromBefore)} → ${worldClockText(later)}` : ''}${wakeNotes.length ? `；等待打断：${wakeNotes.join('；')}` : ''}${travelNote ? `；${travelNote}` : ''}${routeMismatch ? '；路线不一致，按进度更多的 journey 合并' : ''}`,
        threadId: into.id,
        at: into.clock,
        location: into.location,
        tags: ['thread', 'merge']
      });
      touchGame(game);
      const questNotes = questMerges.map((report) => {
        if (report.newQuest) {
          return `任务同步：新增共享任务 ${report.target.title}（${report.target.id}）`;
        }
        const conflictText = report.conflicts.map((conflict) => `${conflict.stage}:${conflict.left}/${conflict.right}`).join('；');
        return `任务同步：${report.target.title}（${report.target.id}）${report.conflicts.length ? `；${report.conflicts.length} 处剧情冲突待 DM 裁决（${conflictText}）。用 quest update 处理` : '；分支已合并'}`;
      }).join('\n');
      settleThreadSurvival(game, into, into.clock);
      const battleNote = `${battleClosed ? `\n战斗自动结束：${from.name}（所有角色离开战斗线）` : ''}\n下一次必须 round open（当前线没有打开的 round 时）；不要只叙述就结束。`;
      return toolResult(true, `merged ${from.name} (${from.id}) into ${into.name} (${into.id}); 主线：${main.name} (${main.id})\n汇合到达：${arrivalNames.join('、') || '（无）'}\n汇合后在场状态：\n${threadPresenceStatus(game, into)}${travelNote ? `\n${travelNote}` : ''}${routeMismatch ? '\n路线不一致：已按进度更多的 journey 合并' : ''}${wakeNotes.length ? `\n等待打断：${wakeNotes.join('；')}` : ''}${questNotes ? `\n${questNotes}` : ''}${battleNote}`);
    }

    if (action === 'close') {
      const target = threadById(game, args.thread_id || '');
      if (!target) throw new Error('close requires thread_id');
      assertThreadTopologyUnlocked(target);
      if (current && current.id !== target.id) assertThreadTopologyUnlocked(current);
      if (target.id === current?.id) throw new Error('cannot close the current main line; move the human character first');
      const returning = target.present.slice();
      const questNotes = [];
      const closeWake = wakeCharacters(game, target.id, returning, {
        reason: 'close',
        at: target.clock,
        note: 'line closed'
      });
      const clockAligned = current && diffWorldClock(current.clock, target.clock) > 0;
      if (clockAligned) {
        current.clock = { day: target.clock.day, minute: target.clock.minute };
        current.updatedAt = nowIso();
      }
      if (returning.length && current) {
        moveCharactersToThread(game, returning, current.id, {
          reason: 'close',
          at: target.clock,
          note: 'line closed'
        });
      }
      if (current) {
        for (const quest of [...(game.state.quests || [])]) {
          if (quest.threadId !== target.id) continue;
          const rootId = questRootId(quest);
          quest.knownTo = uniqueStrings([...(quest.knownTo || []), ...returning], 80, 80);
          const targetQuest = findQuestByRoot(game, current.id, rootId, { preferVisible: true });
          if (targetQuest) {
            targetQuest.knownTo = uniqueStrings([...(targetQuest.knownTo || []), ...current.present], 80, 80);
            const report = mergeQuestBranches(game, targetQuest, quest, { sourceThreadId: target.id });
            if (report) {
              questNotes.push(`任务同步：${report.target.title}（${report.target.id}）${report.conflicts.length ? `；${report.conflicts.length} 处剧情冲突待 DM 裁决` : '；分支已合并'}`);
            }
          } else {
            quest.threadId = current.id;
            quest.rootId = rootId;
            quest.pendingMerge = false;
            quest.mergeTargetId = '';
            quest.knownTo = uniqueStrings([...(quest.knownTo || []), ...current.present], 80, 80);
            quest.updatedAt = nowIso();
            addQuestMergeMemory(game, quest, { sourceThreadId: target.id, newQuest: true });
            pushQuestChatEvent(game, quest, 'merged', {
              merge: {
                newQuest: true,
                sourceThreadId: target.id,
                sourceThreadName: target.name,
                sourceQuestId: quest.id,
                sourceTitle: quest.title
              }
            });
            questNotes.push(`任务同步：新增共享任务 ${quest.title}（${quest.id}）`);
          }
        }
      }
      demoteInSceneNpcsForThread(game, target.id);
      target.present = [];
      target.status = 'closed';
      target.updatedAt = nowIso();
      reconcileBattleOrder(game, target.id);
      const battleClosed = closeBattleOnEmptyLine(game, target);
      if (current) reconcileBattleOrder(game, current.id);
      const main = reconcile();
      if (current) settleThreadSurvival(game, current, current.clock);
      appendWorldLog(game, {
        kind: 'world',
        summary: `关闭分线 ${target.name}（${target.id}）${clockAligned ? `；当前线时钟对齐到 ${worldClockText(target.clock)}` : ''}`,
        threadId: target.id,
        at: target.clock,
        location: target.location,
        tags: ['thread', 'close']
      });
      touchGame(game);
      const battleNote = battleClosed ? `\n战斗自动结束：${target.name}（所有角色离开战斗线）` : '';
      return toolResult(true, `closed ${target.name} (${target.id}); 主线：${main.name} (${main.id})${closeWake ? `\n等待打断：${closeWake.activity}` : ''}${questNotes.length ? `\n${questNotes.join('\n')}` : ''}${battleNote}`);
    }

    throw new Error(`unknown thread action: ${action}`);
  }

  function toolClock(game, args) {
    const action = String(args.action || 'list');
    const thread = activeThread(game);
    const scopedThreadId = () => {
      if (args.thread_id === 'global') return '';
      if (args.thread_id) return oneLine(args.thread_id, 80);
      return thread?.id || '';
    };
    if (action === 'list') {
      const clocks = game.state.clocks || {};
      const names = Object.keys(clocks).filter((name) => {
        const c = clocks[name];
        return !thread || !c.threadId || c.threadId === thread.id;
      });
      if (!names.length) return toolResult(true, 'no clocks for this line');
      return toolResult(true, `${names.map((name) => {
        const c = clocks[name];
        return `${name}: ${c.value}/${c.max}${c.label ? ` — ${c.label}` : ''}${c.threadId ? '' : ' [全局]'}`;
      }).join('\n')}\n（内部进度；对玩家只描述可感知的迹象，不要报数字。）`);
    }
    if (action === 'set') {
      const name = slugify(args.name || '');
      if (!name) throw new Error('clock name is required');
      const existing = game.state.clocks[name] || { value: 0, max: 6, label: name };
      const existed = !!game.state.clocks[name];
      if (existing.threadId && thread && existing.threadId !== thread.id && args.thread_id === undefined) {
        throw new Error(`clock ${name} belongs to another line (${existing.threadId}); use thread_id to move it explicitly`);
      }
      const before = intOr(existing.value, 0);
      const value = intOr(args.value, existing.value);
      const max = Math.max(1, intOr(args.max, existing.max || 6));
      // Preserve an existing clock's scope. A global clock (threadId '') must
      // stay global when DM1/DM2 updates it without an explicit thread_id;
      // only a brand-new clock defaults to the active line.
      const threadId = args.thread_id !== undefined
        ? (args.thread_id === 'global' ? '' : oneLine(args.thread_id, 80))
        : (existed ? (existing.threadId || '') : scopedThreadId());
      const clock = { value: clamp(value, 0, max), max, label: args.label || existing.label || name, threadId };
      game.state.clocks[name] = clock;
      appendWorldLog(game, {
        kind: 'clock',
        summary: `clock ${name}: ${before}→${clock.value}/${clock.max}${clock.label ? ` · ${clock.label}` : ''}`,
        threadId: clock.threadId || undefined,
        tags: ['clock']
      });
      touchGame(game);
      return toolResult(true, `clock ${name}: ${clock.value}/${clock.max}${clock.label ? ` — ${clock.label}` : ''}${threadId ? ` [${threadId}]` : ' [全局]'}（内部进度；不要直接向玩家报数字。）`);
    }
    if (action === 'delete') {
      const name = slugify(args.name || '');
      const clock = game.state.clocks[name];
      if (!clock) throw new Error(`clock not found: ${name}`);
      if (clock.threadId && thread && clock.threadId !== thread.id && args.thread_id === undefined) {
        throw new Error(`clock ${name} belongs to another line (${clock.threadId}); delete it from that line`);
      }
      delete game.state.clocks[name];
      touchGame(game);
      return toolResult(true, `clock deleted: ${name}`);
    }
    throw new Error(`unknown clock action: ${action}`);
  }
