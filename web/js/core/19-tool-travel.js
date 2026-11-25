// Slice: travel tool implementation. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/travel.md
  function startTravelWait(game, thread, journey, minutes) {
    const duration = clamp(intOr(minutes, journey.legMinutes), 1, TRAVEL_MAX_DURATION);
    const waits = [];
    for (const id of journey.participantIds) {
      const wait = normalizeCharacterWait({
        activity: `赶路 ${journey.from} → ${journey.to}`,
        startedAt: thread.clock,
        until: addWorldMinutes(thread.clock, duration),
        reason: 'travel',
        interruptible: true,
        survivalMode: journey.danger === 'safe' ? 'paused' : 'normal',
        travel: { journeyId: journey.id }
      }, thread.clock);
      if (!wait) continue;
      game.waits[id] = wait;
      delete game.lastWakes[id];
      waits.push({ characterId: id, ...wait });
    }
    journey.nextCheckpointAt = addWorldMinutes(thread.clock, duration);
    journey.eta = addWorldMinutes(thread.clock, journey.remainingMinutes);
    journey.updatedAt = nowIso();
    return waits;
  }

  function travelStart(game, args, ctx) {
    const thread = args.thread_id ? threadById(game, args.thread_id) : activeThread(game);
    if (!thread || thread.status === 'closed') throw new Error('travel requires an open current line');
    const existing = journeyForThread(game, thread.id);
    if (existing && ['traveling', 'paused'].includes(existing.status)) {
      throw new Error(`this line already has an active journey (${existing.status}); finish or cancel it first`);
    }
    const activeJourneys = Object.values(game.journeys || {})
      .filter((entry) => ['traveling', 'paused'].includes(entry.status)).length;
    if (activeJourneys >= MAX_JOURNEYS) throw new Error(`too many active journeys (max ${MAX_JOURNEYS})`);
    const present = uniqueStrings(thread.present, 24, 80).filter((id) => game.characters[id]);
    if (!present.length) throw new Error('travel requires at least one present character');
    const waiting = present.filter((id) => game.waits?.[id]);
    if (waiting.length) {
      throw new Error(`these characters are waiting: ${waiting.map((id) => game.characters[id]?.name || id).join('、')}; wake them first`);
    }
    const to = oneLine(args.to, 160);
    if (!to) throw new Error('travel requires a destination (to)');
    if (String(thread.location || '').trim().toLowerCase() === to.toLowerCase()) {
      throw new Error('the destination is already the current location');
    }
    for (const id of present) delete game.pausedWaits?.[id];
    const route = args.route_id ? worldFindRoute(game, args.route_id, thread.id) : null;
    if (args.route_id && !route) throw new Error(`route not found: ${args.route_id}`);
    const meta = route?.meta || {};
    if (route && String(meta.from || '').trim().toLowerCase() !== String(thread.location || '').trim().toLowerCase()) {
      throw new Error(`route starts at ${meta.from || '(unknown)'}, not ${thread.location}; pass duration_minutes for a freeform route`);
    }
    const explicitDuration = args.duration_minutes !== undefined && args.duration_minutes !== null;
    let duration = explicitDuration ? intOr(args.duration_minutes, 0) : intOr(meta.minutes, 0);
    if (!duration) throw new Error('travel requires duration_minutes or a route with minutes');
    duration = clamp(duration, TRAVEL_MIN_DURATION, TRAVEL_MAX_DURATION);
    const danger = ['safe', 'unsafe'].includes(args.danger)
      ? args.danger
      : (['safe', 'unsafe'].includes(meta.danger) ? meta.danger : 'unsafe');
    const selfSufficient = args.self_sufficient === true;
    if (danger === 'safe' && !selfSufficient) {
      throw new Error('safe travel requires self_sufficient: true; otherwise use danger: unsafe');
    }
    const legMinutes = clamp(intOr(args.leg_minutes, meta.legMinutes || TRAVEL_LEG_MINUTES), TRAVEL_LEG_MIN, TRAVEL_LEG_MAX);
    const encounterChance = clamp(intOr(args.encounter_chance, meta.encounterChance ?? (danger === 'safe' ? 0 : TRAVEL_DEFAULT_ENCOUNTER_CHANCE)), 0, 100);
    const autoContinue = args.auto_continue === true
      || (thread.kind === 'side' && args.auto_continue === undefined);
    const checkinMinutes = autoContinue
      ? 0
      : clamp(intOr(args.checkin_minutes, meta.checkinMinutes || TRAVEL_DECISION_MINUTES), 0, TRAVEL_DECISION_MAX);
    const waypoints = Array.isArray(args.waypoints) ? args.waypoints : (Array.isArray(meta.waypoints) ? meta.waypoints : []);
    const journey = normalizeJourney({
      id: uid('journey'),
      threadId: thread.id,
      participantIds: present,
      from: thread.location,
      to,
      routeId: route ? oneLine(route.meta?.id || route.path, 120) : '',
      startedAt: thread.clock,
      lastProgressAt: thread.clock,
      remainingMinutes: duration,
      legMinutes,
      checkinMinutes,
      travelElapsedMinutes: 0,
      travelMinutesSinceDecision: 0,
      campAtNight: args.camp_at_night !== false,
      autoContinue,
      waypoints,
      danger,
      encounterChance,
      selfSufficient,
      supplies: oneLine(args.supplies || meta.supplies, 500),
      status: 'traveling',
      pauseReason: '',
      events: []
    }, thread.clock);
    if (!journey) throw new Error('could not create the journey');
    if (danger === 'safe' && thread.kind === 'main' && duration >= LONG_SKIP_MINUTES) {
      const request = createTimeSkipRequest(game, {
        requestedBy: game.activeCharacterId,
        from: thread.clock,
        to: addWorldMinutes(thread.clock, duration),
        reason: oneLine(args.reason || `travel ${journey.from} → ${journey.to}`, 1000),
        kind: 'travel',
        survivalMode: 'paused',
        travel: journey
      });
      if (!request) throw new Error('could not create the travel time skip request');
      return toolResult(true, `旅行请求已提交给世界引擎：${journey.from} → ${journey.to}（${duration} 分钟）`, {
        request,
        deferred: { type: 'time_skip', timeSkipId: request.id, request }
      });
    }
    game.journeys[thread.id] = journey;
    const firstLeg = danger === 'safe' ? duration : Math.min(legMinutes, duration);
    startTravelWait(game, thread, journey, firstLeg);
    if (danger === 'unsafe') journey.nextCheckpointAt = addWorldMinutes(thread.clock, firstLeg);
    thread.updatedAt = nowIso();
    appendWorldLog(game, {
      kind: 'travel',
      summary: `出发 ${journey.from} → ${journey.to}：${present.map((id) => game.characters[id]?.name || id).join('、')}（${duration} 分钟，${danger}）`,
      threadId: thread.id,
      at: thread.clock,
      location: thread.location,
      tags: ['travel', 'start']
    });
    pushChat(game, {
      role: 'system',
      threadId: thread.id,
      text: `队伍从 ${journey.from} 出发前往 ${journey.to}，预计 ${survivalDurationText(duration)}。`,
      meta: { includeInHistory: false, travelStart: true }
    });
    touchGame(game);
    return toolResult(true, `[${thread.name}] travel started: ${journey.from} → ${journey.to}; ${duration} minutes; ${danger}; next check ${worldClockText(journey.nextCheckpointAt)}`, {
      journey,
      clock: thread.clock
    });
  }

  function travelStatus(game, args, ctx) {
    const thread = args.thread_id ? threadById(game, args.thread_id) : activeThread(game);
    if (!thread) throw new Error('thread not found');
    const journey = journeyForThread(game, thread.id);
    if (!journey) return toolResult(true, `[${thread.name}] no journey`);
    const checkpoint = journey.checkpoint
      ? `；决策点：已进行 ${journey.checkpoint.roundCount || 0} 轮（可继续开轮或 resume/stop）`
      : '';
    return toolResult(true, `[${thread.name}] ${journey.from} → ${journey.to} · ${journey.status}${journey.pauseReason ? `（${journey.pauseReason}）` : ''} · 剩余 ${survivalDurationText(journey.remainingMinutes)} · ETA ${journey.eta ? worldClockText(journey.eta) : '—'} · 下一检查 ${journey.nextCheckpointAt ? worldClockText(journey.nextCheckpointAt) : '—'} · 危险 ${journey.danger}${journey.supplies ? ` · 补给 ${journey.supplies}` : ''}${checkpoint}`, { journey });
  }

  function travelStop(game, args, ctx) {
    const thread = args.thread_id ? threadById(game, args.thread_id) : activeThread(game);
    if (!thread) throw new Error('thread not found');
    const journey = journeyForThread(game, thread.id);
    if (!journey || !['traveling', 'paused'].includes(journey.status)) throw new Error('no active journey to stop');
    if (journey.status === 'paused' && !journey.checkpoint) throw new Error('the journey is already paused');
    if (journey.status === 'traveling' && journey.nextCheckpointAt
      && diffWorldClock(thread.clock, journey.nextCheckpointAt) <= 0) {
      const checkpoint = settleTravelCheckpoint(game, thread, journey);
      if (checkpoint.mode !== 'continue') {
        return toolResult(true, `[${thread.name}] checkpoint reached before stopping`, { journey, checkpoint });
      }
    }
    if (journey.status === 'traveling') {
      const at = normalizeThreadClock(thread.clock, journey.lastProgressAt);
      const elapsed = Math.max(0, diffWorldClock(journey.lastProgressAt, at));
      journey.remainingMinutes = Math.max(0, journey.remainingMinutes - elapsed);
      journey.travelElapsedMinutes += elapsed;
      journey.travelMinutesSinceDecision = 0;
      journey.lastProgressAt = at;
    }
    for (const id of journey.participantIds) {
      if (isTravelWait(game.waits?.[id])) delete game.waits[id];
    }
    journey.status = 'paused';
    journey.pauseReason = 'manual';
    journey.pausedAt = thread.clock;
    journey.eta = null;
    journey.nextCheckpointAt = null;
    journey.checkpoint = null;
    journey.updatedAt = nowIso();
    appendWorldLog(game, {
      kind: 'travel',
      summary: `旅行停下 ${journey.from} → ${journey.to}：${oneLine(args.reason || args.note || 'manual', 300)}`,
      threadId: thread.id,
      at: thread.clock,
      location: thread.location,
      tags: ['travel', 'stop']
    });
    touchGame(game);
    return toolResult(true, `[${thread.name}] journey paused; remaining ${survivalDurationText(journey.remainingMinutes)}`, { journey });
  }

  function travelResume(game, args, ctx) {
    const thread = args.thread_id ? threadById(game, args.thread_id) : activeThread(game);
    if (!thread) throw new Error('thread not found');
    const journey = journeyForThread(game, thread.id);
    if (!journey || journey.status !== 'paused') throw new Error('no paused journey to resume');
    const waiting = thread.present.filter((id) => game.waits?.[id]);
    if (waiting.length) {
      throw new Error(`these characters are still waiting: ${waiting.map((id) => game.characters[id]?.name || id).join('、')}; use thread wake first`);
    }
    journey.participantIds = uniqueStrings([...journey.participantIds, ...thread.present], 24, 80)
      .filter((id) => game.characters[id] && thread.present.includes(id));
    const threshold = survivalLowThreshold(game);
    const low = journey.participantIds.filter((id) => {
      const entry = game.survival?.[id];
      return entry && (entry.satiety < threshold || entry.energy < threshold);
    });
    if (low.length && args.force !== true) {
      throw new Error(`补给不足：${low.map((id) => game.characters[id]?.name || id).join('、')}；先进食/休息，或 force:true 带 note 强行赶路。`);
    }
    if (low.length && args.force === true && !oneLine(args.note, 300)) {
      throw new Error('force resume requires a note');
    }
    if (args.checkin_minutes !== undefined) {
      journey.checkinMinutes = clamp(intOr(args.checkin_minutes, journey.checkinMinutes), 0, TRAVEL_DECISION_MAX);
      journey.autoContinue = journey.checkinMinutes === 0;
    }
    if (args.auto_continue !== undefined) {
      journey.autoContinue = args.auto_continue === true;
      if (journey.autoContinue) journey.checkinMinutes = 0;
    }
    if (args.camp_at_night !== undefined) journey.campAtNight = args.camp_at_night !== false;
    journey.lastProgressAt = thread.clock;
    journey.travelMinutesSinceDecision = 0;
    journey.checkpoint = null;
    if (journey.remainingMinutes <= 0) {
      completeJourneyArrival(game, journey, thread.clock);
      return toolResult(true, `[${thread.name}] arrived at ${journey.to}`, { journey });
    }
    if (journey.danger === 'safe' && thread.kind === 'main' && journey.remainingMinutes >= LONG_SKIP_MINUTES) {
      // Keep the journey paused while the world engine considers the request;
      // a rejected/failed request must not leave a traveling journey with no
      // checkpoint or travel wait.
      journey.status = 'paused';
      journey.pauseReason = 'interrupt';
      journey.pausedAt = thread.clock;
      journey.eta = null;
      journey.nextCheckpointAt = null;
      journey.checkpoint = null;
      journey.updatedAt = nowIso();
      const request = createTimeSkipRequest(game, {
        requestedBy: game.activeCharacterId,
        from: thread.clock,
        to: addWorldMinutes(thread.clock, journey.remainingMinutes),
        reason: oneLine(args.reason || `resume travel ${journey.from} → ${journey.to}`, 1000),
        kind: 'travel',
        survivalMode: 'paused',
        travel: journey
      });
      if (!request) throw new Error('could not create the travel time skip request');
      return toolResult(true, `[${thread.name}] travel resumed as a time skip`, {
        request,
        deferred: { type: 'time_skip', timeSkipId: request.id, request }
      });
    }
    journey.status = 'traveling';
    journey.pauseReason = '';
    journey.pausedAt = null;
    journey.eta = addWorldMinutes(thread.clock, journey.remainingMinutes);
    startTravelWait(game, thread, journey, journey.danger === 'safe'
      ? journey.remainingMinutes
      : Math.min(journey.legMinutes, journey.remainingMinutes));
    appendWorldLog(game, {
      kind: 'travel',
      summary: `继续旅行 ${journey.from} → ${journey.to}；剩余 ${journey.remainingMinutes} 分钟`,
      threadId: thread.id,
      at: thread.clock,
      location: thread.location,
      tags: ['travel', 'resume']
    });
    touchGame(game);
    return toolResult(true, `[${thread.name}] travel resumed; remaining ${survivalDurationText(journey.remainingMinutes)}`, { journey });
  }

  function travelCancel(game, args, ctx) {
    const thread = args.thread_id ? threadById(game, args.thread_id) : activeThread(game);
    if (!thread) throw new Error('thread not found');
    const journey = journeyForThread(game, thread.id);
    if (!journey || !['traveling', 'paused'].includes(journey.status)) throw new Error('no active journey to cancel');
    for (const id of journey.participantIds) {
      if (isTravelWait(game.waits?.[id])) delete game.waits[id];
    }
    journey.status = 'cancelled';
    journey.checkpoint = null;
    journey.eta = null;
    journey.nextCheckpointAt = null;
    journey.updatedAt = nowIso();
    touchGame(game);
    return toolResult(true, `[${thread.name}] journey cancelled`, { journey });
  }

  function toolTravel(game, args, ctx) {
    const action = String(args.action || 'status');
    const thread = activeThread(game);
    if (thread?.round && ['declare', 'review'].includes(thread.round.phase)
      && ['start', 'stop', 'resume', 'cancel'].includes(action)) {
      throw new Error(`cannot ${action} travel during round ${thread.round.number} (${thread.round.phase}); resolve the round first`);
    }
    if (action === 'start') return travelStart(game, args, ctx);
    if (action === 'status') return travelStatus(game, args, ctx);
    if (action === 'stop') return travelStop(game, args, ctx);
    if (action === 'resume') return travelResume(game, args, ctx);
    if (action === 'cancel') return travelCancel(game, args, ctx);
    throw new Error(`unknown travel action: ${action}`);
  }
