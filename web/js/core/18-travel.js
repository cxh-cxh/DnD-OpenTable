// Slice: journey state, travel lifecycle, checkpoints and arrival. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/travel.md
  function normalizeTravelCheckpoint(raw, fallbackClock) {
    if (!isPlainObject(raw)) return null;
    const fallback = normalizeThreadClock(fallbackClock, { day: 1, minute: 480 });
    const reasons = uniqueStrings(raw.reasons, 8, 40).filter((reason) => (
      ['checkin', 'encounter', 'supplies', 'waypoint', 'night', 'arrive'].includes(reason)
    ));
    return {
      id: oneLine(raw.id, 80) || uid('checkpoint'),
      at: isPlainObject(raw.at) ? normalizeThreadClock(raw.at, fallback) : fallback,
      mode: raw.mode === 'simultaneous' ? 'simultaneous' : 'sequential_broadcast',
      reasons: reasons.length ? reasons : ['checkin'],
      roundCount: clamp(intOr(raw.roundCount, 0), 0, 999),
      createdAt: oneLine(raw.createdAt, 40) || nowIso()
    };
  }

  function normalizeJourney(raw, fallbackClock) {
    if (!isPlainObject(raw)) return null;
    const threadId = oneLine(raw.threadId, 80);
    const from = oneLine(raw.from, 160);
    const to = oneLine(raw.to, 160);
    if (!threadId || !from || !to) return null;
    const fallback = normalizeThreadClock(fallbackClock, { day: 1, minute: 480 });
    const startedAt = isPlainObject(raw.startedAt) ? normalizeThreadClock(raw.startedAt, fallback) : fallback;
    const remainingMinutes = clamp(intOr(raw.remainingMinutes, TRAVEL_MIN_DURATION), 0, TRAVEL_MAX_DURATION);
    const rawElapsedMinutes = Math.max(0, intOr(raw.travelElapsedMinutes, 0));
    const totalMinutes = clamp(intOr(raw.totalMinutes, rawElapsedMinutes + remainingMinutes), 0, TRAVEL_MAX_DURATION);
    const travelElapsedMinutes = Math.min(rawElapsedMinutes, totalMinutes);
    const legMinutes = clamp(intOr(raw.legMinutes, TRAVEL_LEG_MINUTES), TRAVEL_LEG_MIN, TRAVEL_LEG_MAX);
    const autoContinue = raw.autoContinue === true;
    const checkinMinutes = autoContinue
      ? 0
      : clamp(intOr(raw.checkinMinutes, TRAVEL_DECISION_MINUTES), 0, TRAVEL_DECISION_MAX);
    const waypoints = (Array.isArray(raw.waypoints) ? raw.waypoints : [])
      .map((waypoint) => ({
        atTravelMinute: Math.max(0, intOr(waypoint?.atTravelMinute ?? waypoint?.at_travel_minute, 0)),
        name: oneLine(waypoint?.name || waypoint?.title, 160),
        type: oneLine(waypoint?.type, 40),
        stop: waypoint?.stop !== false
      }))
      .filter((waypoint) => waypoint.atTravelMinute > 0)
      .sort((a, b) => a.atTravelMinute - b.atTravelMinute)
      .slice(0, 24);
    const events = (Array.isArray(raw.events) ? raw.events : []).slice(-MAX_JOURNEY_EVENTS).map((event) => ({
      at: isPlainObject(event?.at) ? normalizeThreadClock(event.at, startedAt) : startedAt,
      type: ['check', 'pause', 'resume', 'arrive'].includes(event?.type) ? event.type : 'check',
      summary: oneLine(event?.summary || event?.text, 300)
    }));
    const status = ['traveling', 'paused', 'arrived', 'cancelled'].includes(raw.status) ? raw.status : 'paused';
    const danger = ['safe', 'unsafe'].includes(raw.danger) ? raw.danger : 'unsafe';
    return {
      id: oneLine(raw.id, 80) || uid('journey'),
      threadId,
      participantIds: uniqueStrings(raw.participantIds, 24, 80),
      from,
      to,
      routeId: oneLine(raw.routeId, 120),
      startedAt,
      lastProgressAt: isPlainObject(raw.lastProgressAt) ? normalizeThreadClock(raw.lastProgressAt, startedAt) : startedAt,
      eta: isPlainObject(raw.eta) ? normalizeThreadClock(raw.eta, startedAt) : null,
      remainingMinutes: status === 'arrived' ? 0 : clamp(intOr(raw.remainingMinutes, totalMinutes), 0, totalMinutes),
      totalMinutes,
      travelElapsedMinutes,
      legMinutes,
      legIndex: Math.max(0, intOr(raw.legIndex, 0)),
      nextCheckpointAt: isPlainObject(raw.nextCheckpointAt) ? normalizeThreadClock(raw.nextCheckpointAt, startedAt) : null,
      checkinMinutes,
      travelMinutesSinceDecision: Math.max(0, intOr(raw.travelMinutesSinceDecision, 0)),
      campAtNight: raw.campAtNight !== false,
      autoContinue,
      waypoints,
      waypointIndex: clamp(intOr(raw.waypointIndex, 0), 0, waypoints.length),
      checkpoint: normalizeTravelCheckpoint(raw.checkpoint, startedAt),
      danger,
      encounterChance: clamp(intOr(raw.encounterChance, danger === 'safe' ? 0 : TRAVEL_DEFAULT_ENCOUNTER_CHANCE), 0, 100),
      encounterIntervalMinutes: clamp(intOr(raw.encounterIntervalMinutes, intOr(raw.legMinutes, 120)), 30, 720),
      lastTravelMinutes: clamp(intOr(raw.lastTravelMinutes, 0), 0, 120),
      selfSufficient: raw.selfSufficient === true,
      supplies: oneLine(raw.supplies, 500),
      status,
      pauseReason: ['manual', 'combat', 'encounter', 'supplies', 'checkin', 'interrupt'].includes(raw.pauseReason) ? raw.pauseReason : '',
      pausedAt: isPlainObject(raw.pausedAt) ? normalizeThreadClock(raw.pausedAt, startedAt) : null,
      events,
      createdAt: oneLine(raw.createdAt, 40) || nowIso(),
      updatedAt: oneLine(raw.updatedAt, 40) || nowIso()
    };
  }

  function normalizeJourneys(raw, game) {
    if (!isPlainObject(raw)) return {};
    const entries = Object.values(raw)
      .map((journey) => normalizeJourney(journey))
      .filter(Boolean)
      .filter((journey) => !game || !!threadById(game, journey.threadId))
      .map((journey) => {
        if (!game) return journey;
        journey.participantIds = journey.participantIds.filter((id) => !!game.characters?.[id]);
        if (!journey.participantIds.length && ['traveling', 'paused'].includes(journey.status)) {
          journey.status = 'cancelled';
          journey.checkpoint = null;
          journey.nextCheckpointAt = null;
          journey.eta = null;
        }
        return journey;
      })
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    const kept = entries.slice(-MAX_JOURNEY_RECORDS);
    return Object.fromEntries(kept.map((journey) => [journey.threadId, journey]));
  }

  function journeyForThread(game, threadId) {
    const id = oneLine(threadId, 80);
    return id ? game?.journeys?.[id] || null : null;
  }

  function journeyProgress(journey) {
    if (!journey) return { percent: 0, elapsed: 0, total: 0, remaining: 0, statusText: '', label: '' };
    const elapsed = Math.max(0, intOr(journey.travelElapsedMinutes, 0));
    const remaining = Math.max(0, intOr(journey.remainingMinutes, 0));
    const total = Math.max(0, intOr(journey.totalMinutes, elapsed + remaining));
    const percent = total > 0 ? clamp(Math.round((elapsed / total) * 100), 0, 100) : 0;
    return {
      percent,
      elapsed,
      total,
      remaining,
      statusText: journey.status || '',
      label: `${journey.from || ''} → ${journey.to || ''}`
    };
  }

  function travelTurnHint(journey) {
    if (!journey) return '';
    if (journey.status === 'traveling') {
      return '60 分钟旅行轮：先决定本轮是旅行还是遭遇/探索；旅行轮 duration 60、travel_minutes 按脚程；没有事件就写简短沿途或无事发生；事件可以跨多轮，结束后下一轮恢复 60 分钟旅行轮。';
    }
    if (journey.status === 'paused') {
      return '旅行暂停；处理完当前场景后 travel resume。';
    }
    return '';
  }

  function isTravelWait(wait) {
    return !!wait?.travel?.journeyId;
  }

  function travelWaitFor(game, characterId) {
    const wait = game?.waits?.[oneLine(characterId, 80)];
    return isTravelWait(wait) ? wait : null;
  }

  // Legacy wait-based travel path. Kept until Task 5/8 remove the scheduler and
  // app branches that still reference it; the travel tool no longer calls it.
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

  function completeJourneyArrival(game, journey, atClock) {
    const thread = threadById(game, journey.threadId);
    if (!thread) return null;
    const at = normalizeThreadClock(atClock, thread.clock);
    const extras = thread.present.filter((id) => !journey.participantIds.includes(id));
    if (extras.length) {
      journey.status = 'paused';
      journey.pauseReason = 'interrupt';
      touchGame(game);
      return journey;
    }
    for (const id of journey.participantIds) {
      if (!game.characters?.[id]) continue;
      if (journey.danger === 'safe') advanceSurvivalClock(game, id, at);
      else settleCharacterSurvival(game, id, at);
      game.lastWakes[id] = {
        reason: 'travel-arrive',
        at,
        activity: `抵达 ${journey.to}`,
        note: `${journey.from} → ${journey.to}`
      };
    }
    settleThreadStatuses(game, thread, at);
    const beforeLocation = thread.location;
    thread.location = journey.to;
    thread.updatedAt = nowIso();
    if (thread.kind === 'main') syncWorldToMainThread(game);
    interruptReadingSessionsForLocation(game, thread, beforeLocation, journey.to);
    const locationFile = worldFindLocation(game, journey.to, thread.id);
    if (locationFile) worldPin(game, { path: locationFile.path, thread_id: thread.id });
    journey.status = 'arrived';
    journey.remainingMinutes = 0;
    journey.travelElapsedMinutes = journey.totalMinutes;
    journey.updatedAt = nowIso();
    journey.events.push({ at, type: 'arrive', summary: `抵达 ${journey.to}` });
    if (journey.events.length > MAX_JOURNEY_EVENTS) journey.events.splice(0, journey.events.length - MAX_JOURNEY_EVENTS);
    appendWorldLog(game, {
      kind: 'travel',
      summary: `抵达 ${journey.to}：${journey.participantIds.map((id) => game.characters[id]?.name || id).join('、')}（${journey.from} → ${journey.to}）`,
      threadId: thread.id,
      at,
      location: journey.to,
      tags: ['travel', 'arrive']
    });
    pushChat(game, {
      role: 'system',
      threadId: thread.id,
      text: `抵达 ${journey.to}。`,
      meta: { includeInHistory: false, travelArrive: true }
    });
    touchGame(game);
    return journey;
  }

  function advanceJourneyOnRoundResolve(game, thread, requestedMinutes) {
    const journey = journeyForThread(game, thread?.id);
    if (!journey) return { journey: null, event: null, actualMinutes: 0 };
    if (journey.status !== 'traveling') throw new Error('journey is paused; travel resume first');
    const request = Math.max(0, intOr(requestedMinutes, 0));
    if (request <= 0) {
      journey.lastTravelMinutes = 0;
      // A non-travel round still moves the clock. Keep the route anchor on the
      // post-tick clock so travel stop cannot count event/fight time as travel.
      journey.lastProgressAt = thread.clock;
      journey.updatedAt = nowIso();
      touchGame(game);
      return { journey, event: null, actualMinutes: 0 };
    }
    const nextElapsed = Math.min(journey.totalMinutes, journey.travelElapsedMinutes + request);
    let actual = Math.max(0, nextElapsed - journey.travelElapsedMinutes);
    let event = null;

    while (journey.waypointIndex < journey.waypoints.length) {
      const waypoint = journey.waypoints[journey.waypointIndex];
      if (!waypoint || waypoint.atTravelMinute > nextElapsed) break;
      if (waypoint.stop) {
        actual = Math.max(0, Math.min(actual, waypoint.atTravelMinute - journey.travelElapsedMinutes));
        journey.waypointIndex += 1;
        event = { type: 'waypoint', reasons: ['waypoint'], name: waypoint.name || '', actualMinutes: actual, message: `到达路点：${waypoint.name || '路点'}` };
        break;
      }
      journey.waypointIndex += 1;
    }

    journey.travelElapsedMinutes += actual;
    journey.remainingMinutes = Math.max(0, journey.remainingMinutes - actual);
    journey.lastTravelMinutes = actual;
    journey.lastProgressAt = thread.clock;
    journey.updatedAt = nowIso();

    if (journey.remainingMinutes <= 0) {
      completeJourneyArrival(game, journey, thread.clock);
      return { journey, event: { type: 'arrival', reasons: ['arrival'], actualMinutes: actual, message: `到达 ${journey.to}` }, actualMinutes: actual };
    }

    if (event) {
      appendWorldLog(game, {
        kind: 'travel', summary: event.message, threadId: thread.id, at: thread.clock,
        location: thread.location, tags: ['travel', 'waypoint']
      });
      touchGame(game);
      return { journey, event, actualMinutes: actual };
    }

    if (survivalEnabled(game) && journey.danger === 'unsafe') {
      const threshold = survivalLowThreshold(game);
      const low = journey.participantIds.filter((id) => {
        const entry = game.survival?.[id];
        return entry && (entry.satiety < threshold || entry.energy < threshold);
      });
      if (low.length) {
        event = {
          type: 'supplies', reasons: ['supplies'], actualMinutes: actual,
          message: `补给不足：${low.map((id) => game.characters[id]?.name || id).join('、')}`
        };
      }
    }

    touchGame(game);
    return { journey, event, actualMinutes: actual };
  }

  function pauseJourney(game, thread, journey, reason) {
    if (isPlainObject(reason)) {
      const options = reason;
      const at = normalizeThreadClock(options?.at, journey.lastProgressAt || thread.clock);
      const pauseReason = ['encounter', 'supplies', 'checkin', 'interrupt'].includes(options?.reason)
        ? options.reason
        : 'interrupt';
      for (const id of journey.participantIds) {
        if (isTravelWait(game.waits?.[id])) delete game.waits[id];
        game.lastWakes[id] = {
          reason: pauseReason === 'supplies' ? 'travel-supplies' : (pauseReason === 'checkin' ? 'travel-checkin' : 'travel-event'),
          at,
          activity: `赶路 ${journey.from} → ${journey.to}`,
          note: oneLine(options?.note, 300)
        };
      }
      journey.status = 'paused';
      journey.pauseReason = pauseReason;
      journey.pausedAt = at;
      journey.eta = null;
      journey.nextCheckpointAt = null;
      journey.checkpoint = normalizeTravelCheckpoint({
        reasons: options?.reasons || [pauseReason]
      }, at);
      journey.updatedAt = nowIso();
      journey.events.push({ at, type: 'pause', summary: `旅行暂停：${pauseReason}` });
      if (journey.events.length > MAX_JOURNEY_EVENTS) journey.events.splice(0, journey.events.length - MAX_JOURNEY_EVENTS);
      appendWorldLog(game, {
        kind: 'travel',
        summary: `旅行暂停 ${journey.from} → ${journey.to}：${oneLine(options?.note || pauseReason, 300)}`,
        threadId: thread.id,
        at,
        location: thread.location,
        tags: ['travel', 'pause', pauseReason],
        secret: true
      });
      pushChat(game, {
        role: 'system',
        threadId: thread.id,
        text: `旅行暂停：${oneLine(options?.note || pauseReason, 300)}。`,
        meta: { includeInHistory: false, travelPause: true, pauseReason }
      });
      touchGame(game);
      return journey;
    }
    journey.status = 'paused';
    journey.pauseReason = reason === 'combat' ? 'combat' : 'manual';
    journey.updatedAt = nowIso();
    appendWorldLog(game, {
      kind: 'travel', summary: `旅行暂停 ${journey.from} → ${journey.to}：${journey.pauseReason}`,
      threadId: thread?.id || journey.threadId, at: thread?.clock || journey.lastProgressAt,
      location: thread?.location, tags: ['travel', 'pause', journey.pauseReason]
    });
    touchGame(game);
    return journey;
  }

  function settleTravelDue(game, thread) {
    const journey = thread ? journeyForThread(game, thread.id) : null;
    if (!journey || journey.status !== 'traveling' || !journey.nextCheckpointAt) return null;
    if (diffWorldClock(thread.clock, journey.nextCheckpointAt) > 0) return null;
    return settleTravelCheckpoint(game, thread, journey);
  }

  function travelDecisionReasons(journey, legStart, at) {
    const reasons = [];
    if (journey.campAtNight) {
      const startNight = Math.floor((clockToAbsolute(legStart) - TRAVEL_NIGHT_START_MINUTE) / 1440);
      const endNight = Math.floor((clockToAbsolute(at) - TRAVEL_NIGHT_START_MINUTE) / 1440);
      if (endNight > startNight) reasons.push('night');
    }
    while (journey.waypointIndex < journey.waypoints.length) {
      const waypoint = journey.waypoints[journey.waypointIndex];
      if (!waypoint || waypoint.atTravelMinute > journey.travelElapsedMinutes) break;
      if (waypoint.stop) {
        reasons.push('waypoint');
        break;
      }
      journey.waypointIndex += 1;
    }
    if (!journey.autoContinue && journey.checkinMinutes > 0
      && journey.travelMinutesSinceDecision >= journey.checkinMinutes) {
      reasons.push('checkin');
    }
    return reasons;
  }

  function buildTravelCheckpointBrief(game, journey) {
    if (!journey) return '';
    const party = journey.participantIds.map((id) => {
      const ch = game.characters?.[id];
      if (!ch) return id;
      const hp = ch.combat?.hp || { current: 0, max: 0 };
      const survival = survivalEntrySummary(game, id);
      const conditions = (ch.combat?.conditions || []).join('、') || '无异常';
      return `${ch.name}（HP ${hp.current}/${hp.max}；${conditions}${survival ? `；饱腹 ${survival.satiety}；精力 ${survival.energy}` : ''}）`;
    }).join('；');
    const checkpoint = journey.checkpoint;
    return [
      `旅行决策点：${journey.from} → ${journey.to}`,
      `原因：${(checkpoint?.reasons || []).join('、') || journey.pauseReason || 'checkin'}`,
      `时间：${worldClockText(journey.lastProgressAt || journey.startedAt)}；天气：${game.state.world.weather}`,
      `进度：已走 ${survivalDurationText(journey.travelElapsedMinutes)}；剩余 ${survivalDurationText(journey.remainingMinutes)}；危险：${journey.danger}`,
      `补给：${journey.supplies || '未记录'}`,
      `队伍：${party || '无人在场'}`,
      checkpoint
        ? `决策轮：已进行 ${checkpoint.roundCount || 0} 轮；可继续开轮、分线处理个别角色，或在 resolved 边界 resume/stop`
        : ''
    ].filter(Boolean).join('\n');
  }

  function buildTravelCheckpointMessage(game, journey) {
    return [
      `【旅行决策点】`,
      buildTravelCheckpointBrief(game, journey),
      '',
      '请先用 narrate 广播当前能感知的沿途情况与队伍状态，再用 round open（mode:"travel"）让当前线所有可行动角色表态；每个 round 用 round resolve(duration_minutes) 结算。',
      '这个 checkpoint 可以跨多个 round；留守护车/守营的角色可以先 thread wait 或分线，系统会按当前可行动角色开轮，不要求一次收齐所有人。',
      '在任意 resolved 边界，你可以继续 round open 探索/处理角色，thread split/move 留下守车者，或 travel resume/stop。本回合不要 travel resume/stop/thread wait。'
    ].join('\n');
  }

  function travelPromptLines(game, thread) {
    const journey = thread ? journeyForThread(game, thread.id) : null;
    if (!journey) return [];
    const progress = journeyProgress(journey);
    const lines = [
      `- 当前旅行：${journey.from} → ${journey.to} · ${journey.status}${journey.pauseReason ? `（${journey.pauseReason}）` : ''} · 已走 ${survivalDurationText(progress.elapsed)} / 总 ${survivalDurationText(progress.total)}（${progress.percent}%）· 剩余 ${survivalDurationText(progress.remaining)} 参考分钟 · 危险 ${journey.danger}${journey.supplies ? ` · 补给 ${journey.supplies}` : ''}。`
    ];
    if (journey.status === 'paused') {
      lines.push('- 旅行已暂停；处理完当前场景后用 `travel resume` 继续。要扎营/守夜先保持停止，再 `thread wait`，起身后 `travel resume`。');
      return lines;
    }
    if (journey.status !== 'traveling') return lines;
    lines.push('- 每次非战斗 round resolve 必须给 travel_minutes：0=非旅行场景；=duration_minutes 正常；>duration_minutes 急行（最多 2x）；<duration_minutes 慢行。');
    lines.push('- 旅行轮默认 60 分钟；遭遇/探索是独立的非旅行轮，可跨多轮，travel_minutes:0；事件结束后下一轮恢复 60 分钟旅行。');
    lines.push('- 在下一轮开场决定本轮是旅行、事件延续，还是新遭遇；用 roll_dice(secret) 按路线提示/随机表判断，系统不掷。');
    lines.push('- 没有事件就写“无事发生”或简短沿途；事件轮 duration 由你定，通常短于 60。');
    lines.push('- 安全旅行不排随机遭遇、暂停生存；不安全旅行正常扣资源；急行时生存消耗随 travel_minutes 加快（最多 2x）。');
    lines.push('- 系统只给 waypoint/低补给 notice，不自动暂停/开场景。');
    lines.push(`- DM-only 遭遇参考：约每 ${journey.encounterIntervalMinutes} 参考分钟一次，单次约 ${journey.encounterChance}%；只用来决定是否 roll_dice(secret)，不要写进玩家可见叙述或玩家 prompt。`);
    return lines;
  }

  function applyTravelTimeSkipOutcome(game, record, actual) {
    const thread = mainThreadOf(game);
    if (!thread) return { wakes: [], recoveries: [], fraction: 0, kind: 'travel' };
    const requested = Math.max(1, diffWorldClock(record.from, record.to));
    const actualDuration = Math.max(0, diffWorldClock(record.from, actual));
    const fraction = clamp(actualDuration / requested, 0, 1);
    let journey = journeyForThread(game, thread.id);
    if (!journey && record.travel) {
      journey = normalizeJourney({
        ...deepClone(record.travel),
        threadId: thread.id,
        status: 'paused'
      }, record.from);
      if (journey) game.journeys[thread.id] = journey;
    }
    if (!journey) return { wakes: [], recoveries: [], fraction, kind: 'travel' };
    if (record.status === 'rejected') {
      journey.status = 'cancelled';
      journey.pauseReason = '';
      journey.updatedAt = nowIso();
      touchGame(game);
      return { wakes: [], recoveries: [], fraction, kind: 'travel' };
    }
    if (record.status === 'approved') {
      journey.participantIds = uniqueStrings(journey.participantIds, 24, 80)
        .filter((id) => thread.present.includes(id) && game.characters[id]);
      completeJourneyArrival(game, journey, actual);
      return { wakes: [], recoveries: [], fraction, kind: 'travel' };
    }
    journey.remainingMinutes = Math.max(0, journey.remainingMinutes - Math.min(journey.remainingMinutes, actualDuration));
    journey.travelElapsedMinutes += actualDuration;
    journey.status = 'paused';
    journey.pauseReason = 'interrupt';
    journey.pausedAt = actual;
    for (const id of journey.participantIds) {
      if (survivalEnabled(game) && journey.danger === 'safe') advanceSurvivalClock(game, id, actual);
      game.lastWakes[id] = {
        reason: 'travel-event',
        at: normalizeThreadClock(actual, record.to),
        activity: `旅行中断：${journey.from} → ${journey.to}`,
        note: record.summary || '旅行被世界事件打断'
      };
    }
    journey.updatedAt = nowIso();
    journey.events.push({ at: actual, type: 'pause', summary: '旅行被世界事件打断' });
    if (journey.events.length > MAX_JOURNEY_EVENTS) journey.events.splice(0, journey.events.length - MAX_JOURNEY_EVENTS);
    appendWorldLog(game, {
      kind: 'travel',
      summary: `旅行中断 ${journey.from} → ${journey.to}：${oneLine(record.summary || '旅行被世界事件打断', 300)}`,
      threadId: thread.id,
      at: normalizeThreadClock(actual, record.to),
      location: thread.location,
      tags: ['travel', 'interrupt']
    });
    touchGame(game);
    return { wakes: [], recoveries: [], fraction, kind: 'travel' };
  }

  function settleTravelCheckpoint(game, thread, journey, options) {
    if (!thread || !journey || journey.status !== 'traveling') return { mode: 'continue' };
    const due = journey.nextCheckpointAt;
    if (!due) return { mode: 'continue' };
    if (diffWorldClock(thread.clock, due) > 0) {
      thread.clock = { day: due.day, minute: due.minute };
      if (thread.kind === 'main') syncWorldToMainThread(game);
    }
    const at = { day: due.day, minute: due.minute };
    thread.beat = Math.max(0, intOr(thread.beat, 0)) + 1;
    if (thread.kind === 'main') {
      syncWorldToMainThread(game);
      const world = game.state.world;
      world.beat = Math.max(0, intOr(world.beat, 0)) + 1;
      const every = 4;
      const reasons = [];
      if (world.day > intOr(world.lastWorldTurnDay, world.day)) reasons.push('跨日');
      if (world.beat - intOr(world.lastWorldTurnBeat, 0) >= every) reasons.push(`每 ${every} 个 beat`);
      if (world.beat >= intOr(world.nextWorldTurnBeat, every)) reasons.push('到达世界回合阈值');
      if (reasons.length) {
        game.worldTurnDue = { due: true, reasons: uniqueStrings(reasons, 8, 120), requestedAt: nowIso() };
        world.nextWorldTurnBeat = Math.max(world.beat + 1, intOr(world.nextWorldTurnBeat, world.beat + every));
      }
    }
    const legStart = { day: journey.lastProgressAt.day, minute: journey.lastProgressAt.minute };
    const legDuration = Math.max(0, diffWorldClock(journey.lastProgressAt, at));
    journey.remainingMinutes = Math.max(0, journey.remainingMinutes - legDuration);
    journey.travelElapsedMinutes += legDuration;
    journey.travelMinutesSinceDecision += legDuration;
    journey.lastProgressAt = at;
    journey.legIndex += 1;
    const decisionReasons = journey.danger === 'safe' ? [] : travelDecisionReasons(journey, legStart, at);
    for (const id of journey.participantIds) {
      if (!game.characters?.[id]) continue;
      if (journey.danger === 'safe') advanceSurvivalClock(game, id, at);
      else settleCharacterSurvival(game, id, at);
    }
    settleThreadStatuses(game, thread, at);
    if (journey.danger === 'unsafe') {
      const threshold = survivalLowThreshold(game);
      const low = journey.participantIds.filter((id) => {
        const entry = game.survival?.[id];
        return entry && (entry.satiety < threshold || entry.energy < threshold);
      });
      if (low.length) {
        journey.travelMinutesSinceDecision = 0;
        pauseJourney(game, thread, journey, {
          at,
          reason: 'supplies',
          reasons: ['supplies', ...decisionReasons],
          note: `补给不足：${low.map((id) => game.characters[id]?.name || id).join('、')}`
        });
        return { mode: 'pause', reason: 'supplies', clock: at };
      }
      const chance = clamp(journey.encounterChance * legDuration / 120, 0, 100);
      if (chance > 0) {
        const record = rollDice('1d100', { reason: `travel encounter check: ${journey.from} → ${journey.to}`, secret: true });
        pushRoll(game, record, { secret: true });
        const rolled = Number(record.results?.[0]?.total ?? 0);
        if (rolled <= chance) {
          journey.travelMinutesSinceDecision = 0;
          pauseJourney(game, thread, journey, {
            at,
            reason: 'encounter',
            reasons: ['encounter', ...decisionReasons],
            note: '旅途中出现情况'
          });
          return { mode: 'pause', reason: 'encounter', clock: at };
        }
      }
    }
    if (journey.remainingMinutes <= 0) {
      completeJourneyArrival(game, journey, at);
      return { mode: 'arrive', clock: at };
    }
    if (decisionReasons.length) {
      journey.travelMinutesSinceDecision = 0;
      if (decisionReasons.includes('waypoint')) journey.waypointIndex += 1;
      pauseJourney(game, thread, journey, {
        at,
        reason: 'checkin',
        reasons: decisionReasons,
        note: `旅行决策点：${decisionReasons.join('、')}`
      });
      return { mode: 'checkin', clock: at };
    }
    startTravelWait(game, thread, journey, Math.min(journey.legMinutes, journey.remainingMinutes));
    return { mode: 'continue', clock: at, journey };
  }
