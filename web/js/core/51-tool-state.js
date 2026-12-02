// Slice: 掷骰、状态、日志、tick、时间跳、session、备份. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  function toolRollDice(game, args) {
    const expression = args.expression || args.expr || '1d20';
    const mode = args.mode || (args.adv ? 'advantage' : args.dis ? 'disadvantage' : 'normal');
    const record = rollDice(expression, {
      reason: args.reason || 'unspecified roll',
      mode,
      count: args.count,
      dc: args.dc,
      secret: args.secret
    });
    pushRoll(game, record, { secret: record.secret });
    const failed = record.results.some((result) => {
      const outcome = rollOutcome(record, result);
      return outcome.key === 'failure' || outcome.key === 'critical-failure';
    });
    const message = formatRollRecord(record)
      + (record.secret ? '\n（幕后判定：结果只给你，没有显示在玩家聊天。不要把具体数值直接说给玩家，只叙述角色能感知到的结果。）' : '')
      + (failed ? '\n[提醒] 这次检定失败。掷骰前声明的失败后果必须在本回合叙述中兑现（水声、暴露、损坏、时间流逝、警报等）；如果接下来还要让 AI 玩家反应，先调用 narrate 写出可感知的直接后果，再 call_player / ask_party。不要只写 NPC 的反应而跳过失败本身。' : '');
    return toolResult(true, message, { roll: record, secret: record.secret });
  }

  function toolGetState(game, args) {
    if (args.path) {
      const value = getPath(game.state, parsePath(args.path));
      if (value === undefined) throw new Error(`no value at ${args.path}`);
      return toolResult(true, JSON.stringify(value, null, 2));
    }
    return toolResult(true, JSON.stringify(compactState(game.state), null, 2));
  }

  function toolSetState(game, args) {
    const parts = parsePath(args.path);
    if (!parts.length) throw new Error('path required');
    if (parts[0] === 'books' || parts[0] === 'readings') {
      throw new Error('books and reading records are managed by the book tool; set_state cannot write them');
    }
    if (parts[0] === 'world' && (parts.length === 1 || ['day', 'minute', 'beat', 'timeOfDay', 'weather', 'lastWorldTurnBeat', 'lastWorldTurnDay', 'nextWorldTurnBeat'].includes(parts[1]))) {
      throw new Error('world clock and weather are maintained by tick / DM2; use tick or request_time_skip');
    }
    const old = setPath(game.state, parts, deepClone(args.value));
    if (parts.length === 2 && parts[0] === 'campaign' && parts[1] === 'name' && typeof args.value === 'string') {
      game.title = args.value;
    }
    touchGame(game);
    return toolResult(true, `${parts.join('.')}: ${JSON.stringify(old)} → ${JSON.stringify(args.value)}`);
  }

  function toolLogEvent(game, args) {
    const text = String(args.text || '').trim();
    if (!text) throw new Error('text is required');
    const thread = activeThread(game);
    if (!args.secret && (!thread || thread.kind === 'main')) addSessionEntry(game, text);
    const entry = appendWorldLog(game, {
      kind: args.kind || 'scene',
      summary: text,
      threadId: thread?.id || '',
      at: thread?.clock,
      location: thread?.location,
      actors: args.actors,
      tags: args.tags,
      secret: args.secret,
      changes: args.changes
    });
    return toolResult(true, `logged ${args.secret ? 'secret ' : ''}#${entry.seq}${thread ? ` [${thread.name}]` : ''}: ${text}`);
  }

  function resolveWorldClockTarget(world, args) {
    const from = worldClockSnapshot(world);
    if (args.to_day !== undefined || args.to_minute !== undefined) {
      return {
        day: Math.max(1, intOr(args.to_day, from.day)),
        minute: normalizeMinute(args.to_minute, from.minute)
      };
    }
    if (args.advance_minutes !== undefined) {
      const minutes = intOr(args.advance_minutes, 0);
      if (minutes === 0) throw new Error('tick needs a positive time advance');
      return addWorldMinutes(from, minutes);
    }
    throw new Error('tick requires advance_minutes or to_day/to_minute');
  }

  function toolTick(game, args, ctx) {
    const thread = activeThread(game);
    // The main line is the table clock. If a world turn or time skip advanced
    // world time while the table was between turns, heal the gap before
    // computing the new target; otherwise applyWorldClock(world, target) would
    // reject a target that is still behind the world clock after the main
    // thread clock had already been mutated.
    if (thread && thread.kind === 'main') syncWorldToMainThread(game);
    const isMain = !thread || thread.kind === 'main';
    const activeIds = thread ? activeCharacterIds(game, thread) : [];
    if (thread && !activeIds.length) {
      const waits = waitingCharacterIds(game, thread).map((id) => `${game.characters[id]?.name || id} 至 ${worldClockText(game.waits[id].until)}`).join('、');
      throw new Error(`this line has no active characters (${waits || 'all present characters are waiting'}); use thread wake first`);
    }
    const humanWait = isMain ? mainHumanWait(game) : null;
    const waitHeartbeat = !!ctx?.waitHeartbeat;
    if (humanWait && !waitHeartbeat) {
      throw new Error(`the human player is waiting until ${worldClockText(humanWait.until)} (${humanWait.activity}); only the wait heartbeat may advance the main clock; use thread wake to interrupt`);
    }
    const currentClock = thread ? thread.clock : game.state.world;
    const before = worldClockSnapshot(currentClock);
    const target = resolveWorldClockTarget(currentClock, args || {});
    const delta = diffWorldClock(before, target);
    if (delta <= 0) throw new Error('tick must move time forward; the clock cannot move backwards');
    if (isMain && humanWait && diffWorldClock(target, humanWait.until) < 0) {
      throw new Error(`the main wait heartbeat can advance at most to ${worldClockText(humanWait.until)}; the player is still waiting`);
    }
    if (isMain && delta >= LONG_SKIP_MINUTES) {
      throw new Error('this is a long time skip (24 hours or more); confirm with the player and use request_time_skip');
    }
    if (!isMain) {
      const frontier = mainFrontierClock(game);
      const frontierAbs = clockToAbsolute(frontier);
      const fromAbs = clockToAbsolute(before);
      const targetAbs = clockToAbsolute(target);
      const lead = sideLineLeadMinutes(ctx?.settings);
      const maxTick = sideLineTickMinutes(ctx?.settings);
      if (fromAbs < frontierAbs) {
        // Catching up to already-elapsed frontier time is allowed; passing the
        // frontier in the same tick would be a lead and needs a later heartbeat.
        if (targetAbs > frontierAbs) {
          throw new Error(`side lines can catch up to the main frontier (${worldClockText(frontier)}) but cannot pass it in the same tick; catch up first, then tick again`);
        }
      } else {
        if (targetAbs > frontierAbs + lead) {
          throw new Error(`side lines can advance at most ${lead} minutes past the main frontier (${worldClockText(frontier)}); use thread wait for a longer activity`);
        }
        if (delta > maxTick) {
          throw new Error(`side lines can advance at most ${maxTick} minutes per tick; use thread wait for a longer activity`);
        }
      }
    }
    const after = applyWorldClock(thread ? thread.clock : game.state.world, target);
    if (thread) {
      thread.beat = Math.max(0, intOr(thread.beat, 0)) + 1;
      thread.updatedAt = nowIso();
    }
    if (isMain) {
      applyWorldClock(game.state.world, target);
      if (args.in_world_date) game.state.world.inWorldDate = String(args.in_world_date);
      game.state.world.beat = Math.max(0, intOr(game.state.world.beat, 0)) + 1;
    }
    const wakeEvents = thread ? wakeDueWaits(game, thread) : [];

    const every = clamp(intOr(ctx?.settings?.worldTurnEveryBeats, 4), 1, 20);
    const reasons = [];
    let due = false;
    if (isMain) {
      const w = game.state.world;
      if (w.day > intOr(w.lastWorldTurnDay, w.day)) reasons.push('跨日');
      if (w.beat - intOr(w.lastWorldTurnBeat, 0) >= every) reasons.push(`每 ${every} 个 beat`);
      if (w.beat >= intOr(w.nextWorldTurnBeat, every)) reasons.push('到达世界回合阈值');
      due = reasons.length > 0;
      if (due) {
        game.worldTurnDue = { due: true, reasons: uniqueStrings(reasons, 8, 120), requestedAt: nowIso() };
        w.nextWorldTurnBeat = Math.max(w.beat + 1, intOr(w.nextWorldTurnBeat, w.beat + every));
      }
    }

    const summary = oneLine(args.summary || args.reason || `时间推进 ${formatWorldClock(before)} → ${formatWorldClock(target)}`, 1000);
    const entry = appendWorldLog(game, {
      kind: 'tick',
      summary,
      threadId: thread?.id || '',
      at: thread?.clock,
      location: thread?.location,
      tags: ['tick']
    });
    touchGame(game);
    const name = thread ? `[${thread.name}] ` : '';
    const message = `${name}时间：第 ${before.day} 天 ${formatWorldClock(before)} → 第 ${after.day} 天 ${formatWorldClock(after)}`
      + (due ? `；世界回合到期（${reasons.join('、')}）` : '')
      + (wakeEvents.length ? `；等待到期：${wakeEvents.map((wake) => `${game.characters[wake.characterId]?.name || wake.characterId}（${wake.activity}）`).join('、')}` : '');
    const result = toolResult(true, message, {
      clock: after,
      threadId: thread?.id || '',
      worldTurnDue: due,
      wakeEvents,
      logSeq: entry.seq
    });
    if (due) result.deferred = { type: 'tick', reason: reasons.join('、'), clock: after, threadId: thread?.id || '' };
    return result;
  }

  function toolRequestTimeSkip(game, args) {
    const thread = activeThread(game);
    if (thread && thread.kind !== 'main') {
      throw new Error('side lines cannot request a long time skip; use thread wait for rest/read/travel and let the main line pass time');
    }
    if (mainHumanWait(game)) {
      throw new Error('the human player is waiting; use thread wake to interrupt the wait before request_time_skip');
    }
    const before = worldClockSnapshot(game.state.world);
    const target = resolveWorldClockTarget(game.state.world, args || {});
    const delta = diffWorldClock(before, target);
    if (delta < LONG_SKIP_MINUTES) {
      throw new Error(`request_time_skip is only for 24 hours or more; use tick for this ${delta}-minute advance`);
    }
    const reason = String(args.reason || '').trim();
    if (!reason) throw new Error('reason is required for a long time skip');
    const request = normalizeTimeSkip({
      requestedBy: game.activeCharacterId,
      from: { day: before.day, minute: before.minute },
      to: target,
      reason,
      activities: args.activities,
      conditions: args.conditions,
      status: 'pending'
    });
    if (!request) throw new Error('could not create time skip request');
    game.timeSkips = normalizeTimeSkips(game.timeSkips);
    game.timeSkips.push(request);
    if (game.timeSkips.length > MAX_TIME_SKIPS) game.timeSkips.splice(0, game.timeSkips.length - MAX_TIME_SKIPS);
    touchGame(game);
    return toolResult(true, `时间跳跃请求已提交给世界引擎：第 ${before.day} 天 ${formatWorldClock(before)} → 第 ${target.day} 天 ${formatWorldClock(target)}`, {
      request,
      deferred: { type: 'time_skip', timeSkipId: request.id, request }
    });
  }

  function toolNewSession(game, args) {
    const title = String(args.title || '').trim();
    if (!title) throw new Error('title is required');
    const s = startNewSession(game, title);
    return toolResult(true, `started session ${s.number}: ${s.title}`);
  }

  function toolBackup(game, args) {
    const b = backupGame(game, args.label);
    return toolResult(true, `backup written: ${b.label}`);
  }
