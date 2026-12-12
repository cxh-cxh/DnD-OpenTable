// Slice: DM2 世界工具实现. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  function toolWorldSnapshot(game, args) {
    const world = worldClockSnapshot(game.state.world);
    const payload = {
      world: {
        ...world,
        currentLocation: game.state.world.currentLocation,
        region: game.state.world.region,
        inWorldDate: formatWorldDate(game.state.world),
        weather: game.state.world.weather,
        beat: game.state.world.beat,
        lastWorldTurnBeat: game.state.world.lastWorldTurnBeat,
        lastWorldTurnDay: game.state.world.lastWorldTurnDay
      },
      npcs: game.state.npcs,
      quests: game.state.quests,
      clocks: game.state.clocks,
      flags: game.state.flags,
      brief: game.worldBrief,
      pendingTimeSkips: (game.timeSkips || []).filter((s) => s.status === 'pending')
    };
    if (args.include_log) {
      payload.recentLog = recentWorldLog(game, { limit: 20 });
    }
    return toolResult(true, JSON.stringify(payload, null, 2));
  }

  function toolWorldReadLog(game, args) {
    const entries = recentWorldLog(game, {
      sinceSeq: intOr(args.since_seq, 0),
      limit: intOr(args.limit, 40)
    });
    if (!entries.length) return toolResult(true, 'no new world log entries');
    return toolResult(true, truncate(entries.map(formatWorldLogEntry).join('\n\n'), 24000));
  }

  function toolWorldAdvanceTime(game, args) {
    const before = worldClockSnapshot(game.state.world);
    const target = resolveWorldClockTarget(game.state.world, args || {});
    const delta = diffWorldClock(before, target);
    if (delta < 0) throw new Error('world clock cannot move backwards');
    if (delta === 0) return toolResult(true, `world clock unchanged: ${worldClockText(game.state.world)}`);
    const after = applyWorldClock(game.state.world, target);
    if (args.in_world_date) game.state.world.inWorldDate = String(args.in_world_date);
    game.state.world.beat = Math.max(0, intOr(game.state.world.beat, 0)) + 1;
    syncWorldToMainThread(game);
    appendWorldLog(game, {
      kind: 'world',
      summary: oneLine(args.reason || `世界时间推进 ${formatWorldClock(before)} → ${formatWorldClock(target)}`, 1000),
      tags: ['world-time']
    });
    return toolResult(true, `world time: ${worldClockText(before)} → ${worldClockText(after)}`);
  }

  function toolWorldTimeSkipResult(game, args) {
    const id = oneLine(args.time_skip_id, 80);
    const record = (game.timeSkips || []).find((skip) => skip.id === id);
    if (!record) throw new Error(`time skip not found: ${id || '(none)'}`);
    if (record.status !== 'pending') throw new Error(`time skip ${id} is already ${record.status}`);
    const status = ['approved', 'modified', 'rejected'].includes(args.status) ? args.status : 'rejected';
    const now = worldClockSnapshot(game.state.world);
    if (status === 'rejected') {
      if (diffWorldClock(record.from, now) !== 0) {
        throw new Error('cannot reject a time skip after advancing the clock; reject before advancing');
      }
      record.status = 'rejected';
      record.summary = truncate(String(args.summary || ''), 2000) || '世界引擎拒绝了这个时间跳跃。';
      record.decisionReason = truncate(String(args.reason || ''), 1000);
      appendWorldLog(game, {
        kind: 'time-skip',
        summary: `时间跳跃被拒绝：${record.summary}`,
        tags: ['time-skip', 'rejected']
      });
      touchGame(game);
      return toolResult(true, `time skip rejected: ${record.summary}`);
    }

    const actual = {
      day: Math.max(1, intOr(args.actual_day, record.to.day)),
      minute: normalizeMinute(args.actual_minute, record.to.minute)
    };
    if (diffWorldClock(record.from, actual) < 0) throw new Error('time skip cannot end before it starts');
    if (diffWorldClock(actual, record.to) < 0) throw new Error('time skip cannot end after the requested end');
    if (diffWorldClock(now, actual) < 0) throw new Error('world clock already advanced past the time skip result');
    if (status === 'approved' && diffWorldClock(actual, record.to) !== 0) {
      throw new Error('approved time skip must end at the requested time; use status=modified for an interrupted skip');
    }
    applyWorldClock(game.state.world, actual);
    if (args.in_world_date) game.state.world.inWorldDate = String(args.in_world_date);
    record.status = status;
    record.actualTo = actual;
    record.interruptedAt = args.interrupted_day !== undefined
      ? {
          day: Math.max(1, intOr(args.interrupted_day, actual.day)),
          minute: normalizeMinute(args.interrupted_minute, actual.minute)
        }
      : null;
    record.summary = truncate(String(args.summary || ''), 2000) || `时间推进到 ${worldClockText(actual)}。`;
    record.decisionReason = truncate(String(args.reason || ''), 1000);
    game.state.world.beat = Math.max(0, intOr(game.state.world.beat, 0)) + 1;
    syncWorldToMainThread(game);
    const survival = applyTimeSkipOutcome(game, record, actual);
    appendWorldLog(game, {
      kind: 'time-skip',
      summary: `${record.status === 'modified' ? '时间跳跃被中断/修改' : '时间跳跃完成'}：${record.summary}`,
      tags: ['time-skip', record.status]
    });
    touchGame(game);
    const survivalText = survival.recoveries.length
      ? `；生存补充：${survival.recoveries.map((entry) => `${game.characters[entry.characterId]?.name || entry.characterId}（饱腹 +${Math.round(entry.satiety)}，精力 +${Math.round(entry.energy)}）`).join('、')}`
      : '';
    return toolResult(true, `time skip ${record.status}: ${worldClockText(record.from)} → ${worldClockText(actual)}\n${record.summary}${survivalText}`, survivalEnabled(game) ? { survival } : {});
  }

  function toolWorldSetWeather(game, args) {
    const weather = oneLine(args.weather, 80);
    if (!weather) throw new Error('weather is required');
    const old = game.state.world.weather;
    game.state.world.weather = weather;
    appendWorldLog(game, {
      kind: 'world',
      summary: oneLine(args.note || `天气：${old} → ${weather}`, 1000),
      tags: ['weather']
    });
    return toolResult(true, `weather: ${old} → ${weather}`);
  }

  function toolWorldNpcUpdate(game, args) {
    const id = slugify(args.id || args.name || '');
    const npc = (game.state.npcs || []).find((entry) => entry.id === id);
    if (!npc) throw new Error(`NPC not found: ${id || '(none)'}`);
    const locked = !!npc.inScene;
    if (locked && (args.location !== undefined || args.status !== undefined || args.attitude !== undefined)) {
      throw new Error(`${npc.name} is in the current scene (inScene=true); do not move, kill or re-attitude them from the world layer`);
    }
    for (const key of ['location', 'attitude', 'status', 'agenda', 'nextActionAt', 'notes']) {
      if (args[key] !== undefined) npc[key] = String(args[key]);
    }
    if (args.next_action_at !== undefined) npc.nextActionAt = String(args.next_action_at);
    if (args.notes !== undefined) {
      const thread = activeThread(game);
      syncNpcWorldFile(game, npc, { notes: npc.notes }, thread, 'dm2');
    }
    touchGame(game);
    return toolResult(true, `NPC ${npc.id} updated: ${npc.location || '?'} · ${npc.status || 'active'}${npc.agenda ? ` · ${npc.agenda}` : ''}`);
  }

  function toolWorldClockUpdate(game, args) {
    const name = slugify(args.name || '');
    if (!name) throw new Error('clock name is required');
    if (!game.state.clocks?.[name]) {
      throw new Error(`world layer cannot create a new clock: ${name}; only update clocks defined by the scenario or DM1`);
    }
    // DM2 is the global background layer: it may change a clock's value/max/
    // label, but never move it to a line or delete it. Ignore raw action or
    // thread_id fields from text-mode calls; native schema does not expose them.
    const { action, thread_id, ...rest } = args;
    return toolClock(game, { ...rest, action: 'set', name });
  }

  function toolWorldFlagUpdate(game, args) {
    const key = oneLine(args.key, 120);
    if (!key) throw new Error('key is required');
    const value = deepClone(args.value);
    setPath(game.state.flags, parsePath(key), value);
    touchGame(game);
    appendWorldLog(game, {
      kind: 'world',
      summary: `世界 flag ${key} 已更新。`,
      tags: ['flag'],
      secret: true
    });
    return toolResult(true, `flag ${key}: ${JSON.stringify(value)}`);
  }

  function toolWorldEvent(game, args, ctx) {
    const budget = ctx?.worldTurnBudget;
    if (budget) {
      budget.events = intOr(budget.events, 0) + 1;
      if (budget.events > 2) {
        budget.events = 2;
        throw new Error('世界回合最多写 2 个 world_event；请把其余变化合并进 world_brief 或 NPC notes。');
      }
    }
    const event = appendWorldEvent(game, {
      text: args.text,
      scope: args.scope,
      location: args.location,
      region: args.region,
      importance: args.importance,
      expiresAt: args.expires_in_days !== undefined
        ? addWorldMinutes(worldClockSnapshot(game.state.world), Math.max(1, intOr(args.expires_in_days, 1)) * 1440)
        : null,
      source: 'dm2'
    });
    const slug = slugify(event.text) || 'event';
    worldWrite(game, {
      path: `world/events/${String(event.seq).padStart(4, '0')}-${slug}.md`,
      kind: 'event',
      title: truncate(event.text, 80),
      summary: event.text,
      body: event.text,
      scope: 'global',
      visibility: 'dm',
      meta: {
        eventId: event.id,
        scope: event.scope,
        region: event.region,
        location: event.location,
        day: event.at.day,
        minute: event.at.minute,
        importance: event.importance,
        expiresAt: event.expiresAt
      }
    }, { actor: 'dm2', threadId: '' });
    worldRotateKind(game, 'event', 300);
    return toolResult(true, `world event #${event.seq} [${event.scope}] ${event.text}`);
  }

  function toolWorldBrief(game, args) {
    const brief = setWorldBrief(game, args.text);
    if (!brief) throw new Error('brief text is required');
    const slug = slugify(brief.text) || 'brief';
    worldWrite(game, {
      path: `world/briefs/${String(worldNextSeq(game)).padStart(4, '0')}-${slug}.md`,
      kind: 'brief',
      title: 'World Brief',
      summary: brief.text,
      body: brief.text,
      scope: 'global',
      visibility: 'dm',
      meta: { at: brief.at }
    }, { actor: 'dm2', threadId: '' });
    worldRotateKind(game, 'brief', 100);
    return toolResult(true, `world brief updated (${brief.text.length} chars)`);
  }

  function toolWorldRoll(game, args) {
    const expression = args.expression || '1d20';
    const mode = args.mode || (args.adv ? 'advantage' : args.dis ? 'disadvantage' : 'normal');
    const record = rollDice(expression, {
      reason: `[世界] ${args.reason || 'world roll'}`,
      mode
    });
    game.rolls.push(record);
    touchGame(game);
    return toolResult(true, formatRollRecord(record), { roll: record });
  }
