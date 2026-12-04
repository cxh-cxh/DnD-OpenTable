// Slice: 内容工具、场景、手札、叙述、round. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/players.md
  function toolReadContent(game, args, ctx) {
    const res = readContent(ctx.content, args.path, args);
    return toolResult(true, `[${res.path} — lines ${res.startLine}-${res.startLine + res.text.split('\n').length - 1} of ${res.totalLines}]\n${res.text}`);
  }

  function toolSearchContent(game, args, ctx) {
    const results = searchContent(ctx.content, args.query, args);
    if (!results.length) return toolResult(true, `no matches for "${args.query}"`);
    return toolResult(true, results.map((r) => [`## ${r.path}`, ...r.hits.map((h) => `L${h.line}: ${h.text}`)].join('\n')).join('\n\n'));
  }

  function toolListContent(game, args, ctx) {
    const entries = listContent(ctx.content, args.prefix);
    if (!entries.length) return toolResult(true, 'no matching content files');
    return toolResult(true, entries.map((e) => `${e.path} (${formatBytes(e.size)})${e.heading ? ` — ${e.heading}` : ''}`).join('\n'));
  }

  function toolSetScene(game, args) {
    const thread = activeThread(game);
    const round = thread ? roundForThread(game, thread.id) : null;
    if (round?.phase === 'review') {
      throw new Error('set_scene is locked during round review; resolve the round first, then split/move and set the new line scene');
    }
    if (thread) {
      const beforeLocation = thread.location;
      const nextLocation = args.location !== undefined && args.location !== null && args.location !== ''
        ? String(args.location)
        : beforeLocation;
      const journey = journeyForThread(game, thread.id);
      if (nextLocation !== beforeLocation && journey && ['traveling', 'paused'].includes(journey.status)) {
        if (routeEndpointMatches(nextLocation, journey.to)) {
          const extras = thread.present.filter((id) => !journey.participantIds.includes(id));
          if (extras.length) {
            throw new Error(`cannot finish the journey at ${journey.to}: present characters are not journey participants (${extras.join(', ')}); update the journey first`);
          }
          completeJourneyArrival(game, journey, thread.clock);
        } else if (journey.status === 'traveling') {
          throw new Error(`active journey ${journey.from} → ${journey.to} (${survivalDurationText(journey.remainingMinutes)} left): resolve the round with travel_minutes:0, then travel stop, before moving to ${nextLocation}`);
        }
      }
      if (nextLocation !== beforeLocation) thread.location = nextLocation;
      if (args.region !== undefined && args.region !== null && args.region !== '') thread.region = String(args.region);
      if (beforeLocation !== thread.location) {
        interruptReadingSessionsForLocation(game, thread, beforeLocation, thread.location);
      }
      thread.updatedAt = nowIso();
      if (thread.kind === 'main') {
        game.state.world.currentLocation = thread.location;
        game.state.world.region = thread.region;
      }
      if (args.in_world_date) game.state.world.inWorldDate = String(args.in_world_date);
      const locationFile = worldFindLocation(game, thread.location, thread.id);
      if (game.worldFs?.pins?.[thread.id]) {
        for (const pathValue of [...game.worldFs.pins[thread.id]]) {
          const pinned = worldFileByPath(game, pathValue);
          if (pinned?.kind === 'location') worldUnpin(game, { path: pathValue, thread_id: thread.id });
        }
      }
      if (locationFile) worldPin(game, { path: locationFile.path, thread_id: thread.id });
      touchGame(game);
      return toolResult(true, `[${thread.name}] scene: ${beforeLocation} · ${formatWorldDate(game.state.world)} → ${thread.location} · ${formatWorldDate(game.state.world)}。时间推进请用 tick。`);
    }
    const before = deepClone(game.state.world);
    for (const [key, value] of Object.entries({
      currentLocation: args.location,
      region: args.region,
      inWorldDate: args.in_world_date
    })) {
      if (value !== undefined && value !== null && value !== '') game.state.world[key] = String(value);
    }
    touchGame(game);
    return toolResult(true, `scene: ${before.currentLocation} · ${formatWorldDate(before)} → ${game.state.world.currentLocation} · ${formatWorldDate(game.state.world)}。时间推进请用 tick。`);
  }

  function toolShowHandout(game, args) {
    const title = String(args.title || 'Handout').trim();
    const text = String(args.markdown || args.text || '').trim();
    if (!text) throw new Error('markdown is required');
    const thread = activeThread(game);
    const slug = slugify(title) || 'handout';
    const pathValue = `world/handouts/${slug}.md`;
    const existing = worldFileByPath(game, pathValue);
    if (existing) {
      worldAppend(game, {
        path: pathValue,
        summary: oneLine(text, 500),
        text: `\n\n---\n\n${text}`,
        base_rev: existing.rev
      }, { actor: 'dm1', threadId: thread?.id });
    } else {
      worldWrite(game, {
        path: pathValue,
        kind: 'handout',
        title,
        summary: oneLine(text, 500),
        body: text,
        visibility: 'players',
        scope: 'global'
      }, { actor: 'dm1', threadId: thread?.id });
    }
    pushChat(game, { role: 'handout', author: 'dm', title, text, threadId: thread?.id });
    return toolResult(true, `handout shown on ${thread ? `[${thread.name}]` : 'the table'}: ${title}`);
  }

  function toolNarrate(game, args, ctx) {
    const text = String(args.text || '').trim();
    if (!text) throw new Error('narrate requires text');
    const thread = activeThread(game);
    const threadId = ctx?.threadId || thread?.id || game.state.activeThreadId || 'main';
    const round = roundForThread(game, threadId);
    if (round?.phase === 'review' && round.mode !== 'battle') {
      throw new Error('narrate is locked during round review; call round resolve first, then split/move and narrate the new line');
    }
    const message = pushChat(game, {
      role: 'dm',
      author: 'DM',
      threadId,
      text,
      meta: { midTurn: true }
    });
    return toolResult(true, `mid-turn narration sent to [${thread?.name || threadId}]: ${truncate(text, 200)}`, {
      narrated: true,
      messageId: message.id,
      threadId
    });
  }

  function toolAskPlayers(game, args, ctx) {
    const a = isPlainObject(args) ? args : {};
    const thread = activeThread(game);
    const threadId = ctx?.headlessThreadId || ctx?.threadId || thread?.id || game.state.activeThreadId || 'main';
    const current = threadById(game, threadId);
    if (!current) throw new Error('ask_players needs an active thread');
    const round = roundForThread(game, threadId);
    if (round?.phase === 'review') {
      throw new Error('ask_players is not available during round review; use round reference');
    }
    if (round?.reference || round?.conflict || round?.rejections?.length || round?.warnings?.length) {
      throw new Error('ask_players requires clearing the open reference/conflict/rejection/warning first');
    }
    const rawTargets = Array.isArray(a.targets) ? a.targets : [a.targets];
    const requested = uniqueStrings(rawTargets, 6, 80);
    if (!requested.length) throw new Error('ask_players requires at least one target');
    const accepted = [];
    const skipped = [];
    for (const id of requested) {
      const ch = game.characters?.[id];
      const player = game.players?.[id];
      if (!ch) {
        skipped.push(`${id}：角色不存在`);
        continue;
      }
      if (player?.controller !== 'ai') {
        skipped.push(`${id}：不是 AI 玩家`);
        continue;
      }
      if (!player.enabled) {
        skipped.push(`${id}：AI 未启用`);
        continue;
      }
      if (!(current.present || []).includes(id)) {
        skipped.push(`${id}：不在当前线`);
        continue;
      }
      const entry = round?.participants?.find((value) => value.id === id);
      const battleCurrent = round?.mode === 'battle' ? battleCurrentActor(round) : null;
      const isCurrentBattleActor = battleCurrent?.kind === 'character' && battleCurrent.id === id;
      // Battle participants start as `thinking` even when they are not the
      // current actor. Only the current actor is actually submitting, so other
      // battle participants must remain available for table talk.
      if (entry?.status === 'thinking' && (round?.mode !== 'battle' || isCurrentBattleActor)) {
        skipped.push(`${id}：正在提交本轮行动`);
        continue;
      }
      if (!roundCanAct(game, id)) {
        skipped.push(`${id}：无法回应（等待/昏迷/休息等）`);
        continue;
      }
      accepted.push(id);
    }
    if (!accepted.length) {
      throw new Error(`ask_players 没有可回应的目标：${skipped.join('；')}`);
    }
    const text = String(a.text || '').trim().slice(0, 1200);
    const names = accepted.map((id) => `${game.characters[id]?.name || id}（${id}）`).join('、');
    const note = `已请 ${names} 在桌边回应${skipped.length ? `；跳过：${skipped.join('；')}` : ''}。本回合结束后系统会逐个调用他们。`;
    return toolResult(true, note, {
      deferred: {
        type: 'tableTalk',
        payload: { threadId, targets: accepted, text }
      }
    });
  }

  function normalizeHandoffCompare(text) {
    return String(text || '')
      .replace(/\s+/g, '')
      .replace(/[，。；：！？、“”‘’"'*#>\-]/g, '')
      .toLowerCase();
  }

  function handoffSentences(text) {
    return (String(text || '').match(/[^。！？!?\n]+[。！？!?]?/g) || [])
      .map((part) => part.trim())
      .filter(Boolean);
  }

  function joinHandoffSentences(parts) {
    let out = '';
    for (const part of parts) {
      if (!out) {
        out = part;
        continue;
      }
      const prev = out.slice(-1);
      const next = part.slice(0, 1);
      const needsSpace = /[A-Za-z0-9.!?]$/.test(prev)
        && (/[A-Za-z0-9]/.test(next) || /[\u3400-\u9fff]/.test(next));
      out += `${needsSpace ? ' ' : ''}${part}`;
    }
    return out;
  }

  function cleanRoundHandoff(scene, handoff) {
    const text = String(handoff || '').trim();
    if (!text) return '';
    const sceneKey = normalizeHandoffCompare(scene);
    if (!sceneKey) return truncate(text, ROUND_MAX_HANDOFF);
    const sceneSentences = new Set(handoffSentences(scene)
      .map((sentence) => normalizeHandoffCompare(sentence))
      .filter(Boolean));
    const kept = handoffSentences(text).filter((sentence) => {
      const key = normalizeHandoffCompare(sentence);
      return !!key && key !== sceneKey && !sceneSentences.has(key);
    });
    return truncate(joinHandoffSentences(kept), ROUND_MAX_HANDOFF);
  }

  function ensureRoundQuestionCards(game) {
    let added = 0;
    for (const thread of game.state.threads || []) {
      if (thread.status === 'closed' || !thread.round || thread.round.phase !== 'declare') continue;
      const round = thread.round;
      const question = String(round.question || '').trim();
      const options = uniqueStrings(round.options, 8, 200);
      if (!question && !options.length) continue;
      if (!(round.participants || []).some((entry) => entry.controller === 'human')) continue;
      if ((game.chat || []).some((m) => (
        m.role === 'round-question'
        && (m.threadId || 'main') === thread.id
        && m.meta?.roundId === round.id
      ))) continue;
      let after = -1;
      for (let i = game.chat.length - 1; i >= 0; i--) {
        const m = game.chat[i];
        if ((m.threadId || 'main') === thread.id && m.meta?.roundId === round.id && (m.meta?.handoff || m.meta?.roundScene)) {
          after = i;
          break;
        }
      }
      const card = pushChat(game, {
        role: 'round-question',
        author: 'DM',
        threadId: thread.id,
        text: question || '你做什么？',
        meta: { roundId: round.id, question, options, includeInHistory: false }
      });
      if (after >= 0 && game.chat[game.chat.length - 1] === card) {
        game.chat.pop();
        game.chat.splice(after + 1, 0, card);
      }
      added += 1;
    }
    if (added) touchGame(game);
    return added;
  }

  function toolRound(game, args, ctx) {
    const a = isPlainObject(args) ? args : {};
    const action = roundToolAction(a);
    const thread = activeThread(game);
    const threadId = ctx?.headlessThreadId || ctx?.threadId || thread?.id || game.state.activeThreadId || 'main';
    if (action === 'status') {
      const round = roundForThread(game, threadId);
      const extra = round?.mode === 'battle'
        ? { battleEndHint: battleEndHint(game, threadId) }
        : undefined;
      return toolResult(true, roundSummary(game, threadId) || 'no active round', extra);
    }
    if (action === 'next') {
      const actor = oneLine(a.actor, 80);
      if (!actor) throw new Error('round next requires actor: the current actor key');
      const round = roundNext(game, threadId, { actor, note: a.note, stand_down: a.stand_down, stand_up: a.stand_up });
      const next = battleCurrentActor(round);
      return toolResult(true, next
        ? `battle turn → ${next.name}（${next.key}）`
        : 'battle turn → round_end; call round resolve', {
        next,
        turnPhase: round.battle.turnPhase,
        battle: round.battle
      });
    }
    if (action === 'join') {
      const round = roundJoin(game, threadId, {
        kind: a.kind,
        id: a.id,
        side: a.side,
        initiative: a.initiative,
        position: a.position
      });
      const actor = battleActorByKey(round, battleActorKey(a.kind, a.id));
      const current = battleCurrentActor(round);
      const joinedThisRound = !!actor && actor.status === 'active' && current?.key === actor.key;
      const joinText = !actor
        ? 'battle join: actor added'
        : actor.status === 'joined'
          ? `battle join: ${actor.name}（${actor.key}）加入下一轮最前面`
          : actor.status === 'active'
            ? `battle join: ${actor.name}（${actor.key}）加入本回合并立即行动`
            : `battle join: ${actor.name}（${actor.key}）加入本回合，按指定顺序等待行动`;
      return toolResult(true, joinText, {
        actor,
        joined: true,
        joinedThisRound,
        current: current?.key || '',
        turnPhase: round.battle.turnPhase,
        battle: round.battle
      });
    }
    if (action === 'resolve') {
      const round = roundForThread(game, threadId);
      if (!round) throw new Error('no round is open');
      const battle = round.mode === 'battle';
      if (battle) {
        if (round.battle?.turnPhase !== 'round_end') {
          throw new Error('battle round resolve requires round_end; call round next until every actor has acted');
        }
        if (a.duration_minutes !== undefined && intOr(a.duration_minutes, 0) !== BATTLE_ROUND_MINUTES) {
          throw new Error(`battle rounds resolve in exactly ${BATTLE_ROUND_MINUTES} minutes`);
        }
      } else if (round.phase !== 'review') {
        throw new Error('round resolve is only available during review');
      }
      if (!battle && intOr(a.duration_minutes, 0) > 60) {
        throw new Error('round resolve is capped at 60 minutes; use tick or thread wait for longer downtime');
      }
      if (round.reference || round.conflict || (round.rejections && round.rejections.length) || (round.warnings && round.warnings.length)) {
        throw new Error('round resolve requires clearing the open reference/conflict/rejection/warning first');
      }
      const minutes = battle ? BATTLE_ROUND_MINUTES : clamp(intOr(a.duration_minutes, 1), 1, 60);
      let journey = journeyForThread(game, threadId);
      const departureTo = battle ? '' : oneLine(a.departure_to, 160);
      const departureRouteId = battle ? '' : oneLine(a.departure_route_id, 120);
      const departureMinutes = battle ? 0 : intOr(a.departure_minutes, 0);
      const travelSupplied = hasArg(a, 'travel_minutes');
      const travelIsNumber = travelSupplied && Number.isFinite(Number(a.travel_minutes));
      let travelMinutes = battle ? 0 : clamp(intOr(a.travel_minutes, 0), 0, 120);
      if (!battle) {
        if (departureTo) {
          if (journey && ['traveling', 'paused'].includes(journey.status)) {
            throw new Error('this line already has an active journey; use travel_minutes instead of departure_to');
          }
          if (travelSupplied && !travelIsNumber) {
            throw new Error('travel_minutes must be numeric; omit it to use the round duration for a departure');
          }
          if (!travelSupplied) travelMinutes = minutes;
          if (travelMinutes > minutes * 2 && minutes > 0) {
            throw new Error('travel_minutes cannot exceed 2x duration_minutes');
          }
        } else {
          if (journey && journey.status === 'traveling' && !travelIsNumber) {
            throw new Error('active journey: round resolve requires travel_minutes (0 = non-travel scene; 60 = normal travel; >60 = fast)');
          }
          if (journey && ['paused', 'arrived', 'cancelled'].includes(journey.status) && travelMinutes > 0) {
            if (journey.status === 'paused') throw new Error('journey is paused; travel resume first');
            throw new Error('no active journey; travel_minutes must be 0 or omitted');
          }
          if (!journey && travelMinutes > 0) {
            throw new Error('no active journey; travel_minutes must be 0 or omitted');
          }
          if (travelMinutes > minutes * 2 && minutes > 0) {
            throw new Error('travel_minutes cannot exceed 2x duration_minutes');
          }
        }
      }
      const summary = oneLine(`第 ${round.number} 轮结算（耗时 ${minutes} 分钟）${a.note ? `：${a.note}` : ''}`, 500);
      const xpResolved = validateXpAwards(game, { threadId, round, awards: a.xp_awards });
      if (departureTo) {
        const route = departureRouteId ? worldFindRoute(game, departureRouteId, threadId) : null;
        const totalMinutes = departureMinutes || intOr(route?.meta?.minutes, 0);
        if (!totalMinutes) {
          throw new Error('departure_to requires departure_route_id or departure_minutes');
        }
        const departureDanger = route?.meta?.danger === 'safe' ? 'safe' : 'unsafe';
        if (departureDanger === 'safe' && totalMinutes >= LONG_SKIP_MINUTES && threadById(game, threadId)?.kind === 'main') {
          throw new Error('departure cannot start a long safe time-skip journey; use travel start separately');
        }
        travelStart(game, {
          action: 'start',
          thread_id: threadId,
          to: departureTo,
          ...(departureRouteId ? { route_id: departureRouteId } : {}),
          ...(departureMinutes ? { duration_minutes: departureMinutes } : {})
        }, ctx);
        journey = journeyForThread(game, threadId);
      }
      const survivalMode = travelMinutes > 0 && journey?.danger === 'safe' ? 'paused' : 'normal';
      const survivalMultiplier = travelMinutes > 0 && minutes > 0 ? clamp(travelMinutes / minutes, 1, 2) : 1;
      let tickResult;
      try {
        tickResult = toolTick(game, {
          advance_minutes: minutes,
          summary,
          survival_mode: survivalMode,
          survival_multiplier: survivalMultiplier
        }, { ...(ctx || {}), waitHeartbeat: true, roundResolve: true });
      } catch (e) {
        throw new Error(`round resolve failed (${minutes} minutes): ${e.message}. Use a shorter duration, wake a waiting character, or use downtime/time skip.`);
      }
      const resolved = roundResolve(game, threadId, { durationMinutes: minutes, note: a.note, travelMinutes });
      let advanced = null;
      if (!battle && journey?.status === 'traveling') {
        const roundThread = threadById(game, threadId) || thread;
        advanced = advanceJourneyOnRoundResolve(game, roundThread, travelMinutes);
        // Waypoint/arrival caps mean the stored route progress is the actual
        // reference minutes applied, not the requested number.
        resolved.travelMinutes = advanced.actualMinutes;
      }
      applyXpAwards(game, xpResolved, { threadId, round });
      let travelText = '';
      if (advanced?.journey) {
        const p = journeyProgress(advanced.journey);
        travelText = `\n旅行：${p.label} · ${p.percent}% · 剩余 ${survivalDurationText(p.remaining)} 参考分钟`;
        if (advanced.event?.message) travelText += `\n${advanced.event.message}`;
      }
      const result = toolResult(true, `${tickResult.result}\nround ${round.number} resolved; thread topology unlocked until the next round。若本轮有人离场，先叙述离场和留下的人，再 thread split/move，然后结束本回合；split 后不要再 narrate/set_scene/round open。主回合叙述只写离场和留下的人，不要写他们到新地点后的场景、购物、检定或物品；resolve 的 note 也只写本线和离场，不要汇总各线行动。${travelText}`, {
        round: resolved,
        tick: tickResult,
        journey: advanced?.journey || journey || null,
        travelEvent: advanced?.event || null
      });
      if (tickResult.deferred) result.deferred = tickResult.deferred;
      return result;
    }
    if (action === 'close') {
      const current = roundForThread(game, threadId);
      if (!current) return toolResult(true, 'no active round');
      // Battle close is the DM's explicit exit from the fight: it records why,
      // ends the battle and leaves the clock alone. The current turn must land
      // first so nobody's declaration is discarded mid-resolution.
      if (current.mode === 'battle' && current.battle) {
        if (current.battle.turnPhase === 'resolving') {
          throw new Error('battle round close is not available while the current turn is resolving; call round next first');
        }
        const reason = truncate(String(a.reason || '').trim(), BATTLE_MAX_NOTE);
        if (!reason) throw new Error('battle round close requires a reason and ends the battle (a resolved battle does not need close)');
        current.battle.endReason = reason;
        current.battle.turnPhase = 'ended';
        const closeThread = threadById(game, threadId) || thread;
        const closeJourney = journeyForThread(game, threadId);
        if (closeThread && closeJourney?.status === 'traveling') {
          closeJourney.lastProgressAt = closeThread.clock;
          pauseJourney(game, closeThread, closeJourney, 'combat');
        }
        const closed = roundClose(game, threadId);
        return toolResult(true, `battle round closed: ${reason}`, {
          round: closed,
          battle: closed.battle
        });
      }
      if (!['resolved', 'closed'].includes(current.phase)) {
        throw new Error('round close is only available after round resolve; use round resolve(duration_minutes) to finish the review first');
      }
      const closed = roundClose(game, threadId);
      return toolResult(true, closed ? `round closed: ${closed.id}` : 'no active round');
    }
    if (action === 'reference') {
      const from = oneLine(a.from, 80);
      const to = oneLine(a.to, 80);
      if (!from || !to) throw new Error('round reference requires from and to');
      const round = roundReference(game, threadId, from, to, a.text);
      return toolResult(true, `re-poll queued: ${from} → ${to}`, {
        deferred: {
          type: 'round',
          action: 'reference',
          payload: { threadId, roundId: round.id, from, to, text: String(a.text || '') }
        }
      });
    }
    if (action === 'conflict') {
      const target = oneLine(a.target, 80);
      const text = String(a.text || '').trim();
      if (!text) throw new Error('round conflict requires text');
      const round = roundConflict(game, threadId, text, target);
      return toolResult(true, `conflict reopened${target ? `: ${target}` : ''}`, {
        deferred: {
          type: 'round',
          action: 'conflict',
          payload: { threadId, roundId: round.id, target, text }
        }
      });
    }
    if (action === 'reject') {
      const target = oneLine(a.target, 80);
      const text = String(a.text || '').trim();
      if (!text) throw new Error('round reject requires text');
      const round = roundReject(game, threadId, text, target);
      const entry = round.participants.find((value) => value.id === target);
      const next = entry?.controller === 'human'
        ? 'the human will submit a new action'
        : 'the system will re-poll this AI';
      return toolResult(true, `action rejected: ${target}; ${next}. List the rejected action and your reason in the final text.`, {
        deferred: {
          type: 'round',
          action: 'reject',
          payload: { threadId, roundId: round.id, target, text }
        }
      });
    }
    if (action === 'warn') {
      const target = oneLine(a.target, 80);
      const text = String(a.text || '').trim();
      if (!text) throw new Error('round warn requires text');
      const round = roundWarn(game, threadId, text, target);
      return toolResult(true, `warning sent: ${target}; wait for confirmation.`, {
        deferred: {
          type: 'round',
          action: 'warn',
          payload: { threadId, roundId: round.id, target, text }
        }
      });
    }
    const pendingMerges = pendingMergeSources(game, threadId);
    if (pendingMerges.length) {
      throw new Error(`pending thread merge: ${pendingMerges.map((thread) => `${thread.name} (${thread.id})`).join('、')}; call thread merge before round open`);
    }
    const scene = truncate(String(a.scene || '').trim(), ROUND_MAX_SCENE);
    const handoff = cleanRoundHandoff(scene, a.handoff);
    const question = String(a.question || '').trim();
    if (!scene && !question) throw new Error('round open requires scene or question');
    if (handoff && !scene) throw new Error('round open handoff requires scene');
    if (ctx?.requireHandoff && scene && !handoff) {
      throw new Error('round open handoff must add new information; do not repeat scene');
    }
    const options = uniqueStrings(a.options, 8, 200);
    const mode = a.mode === 'battle' ? 'battle' : 'explore';
    const round = roundOpen(game, threadId, {
      scene,
      handoff,
      question,
      options,
      mode,
      order: a.order,
      dmActions: a.dm_actions
    });
    if (scene) {
      pushChat(game, {
        role: 'dm',
        author: 'DM',
        threadId,
        text: scene,
        meta: { roundId: round.id, roundScene: true }
      });
    }
    if (handoff) {
      pushChat(game, {
        role: 'dm',
        author: 'DM',
        threadId,
        text: handoff,
        meta: { roundId: round.id, handoff: true }
      });
    }
    if ((question || options.length) && round.participants.some((entry) => entry.controller === 'human')) {
      pushChat(game, {
        role: 'round-question',
        author: 'DM',
        threadId,
        text: question || '你做什么？',
        meta: { roundId: round.id, question, options, includeInHistory: false }
      });
    }
    const actual = round.participants.map((entry) => entry.id);
    const names = actual.map((id) => `${game.characters?.[id]?.name || id}（${id}）`).join('、');
    const note = `${mode === 'battle' ? 'battle' : 'party'} round: ${names}`;
    return toolResult(true, note, {
      deferred: {
        type: 'round',
        action: 'open',
        payload: {
          threadId,
          roundId: round.id,
          scene,
          handoff,
          question,
          options,
          mode,
          ids: round.participants.map((entry) => entry.id),
          source: String(a.source || '')
        }
      }
    });
  }
