// Slice: 掷骰、状态、日志、tick、时间跳、session、备份. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  function findRollAmmo(game, args) {
    if (args.consume_ammo !== true) return null;
    const id = oneLine(args.character_id, 80);
    if (!id) throw new Error('consume_ammo requires character_id');
    const ch = characterById(game, id);
    const wanted = oneLine(args.ammo_item_id, 80);
    let item = wanted ? (ch.inventory || []).find((entry) => entry.id === wanted) : null;
    if (wanted && !item) throw new Error(`ammo item not found: ${wanted}`);
    if (!item) {
      item = (ch.inventory || []).find((entry) => (entry.tags || [])
        .some((tag) => ['ammunition', 'ammo'].includes(String(tag).toLowerCase())));
    }
    if (!item) throw new Error(`${ch.name} has no ammunition; the ranged attack cannot be made`);
    const quantity = Math.trunc(Number(item.quantity) || 0);
    if (quantity < 1) throw new Error(`${ch.name} has no ${item.name} left; the ranged attack cannot be made`);
    return { ch, item };
  }

  function consumeRollAmmo(game, ammo) {
    if (!ammo?.item || !ammo?.ch) return '';
    const { ch, item } = ammo;
    item.quantity = Math.max(0, Math.trunc(Number(item.quantity) || 0) - 1);
    const remaining = item.quantity;
    if (remaining <= 0) {
      ch.inventory = (ch.inventory || []).filter((entry) => entry.id !== item.id);
    }
    const thread = activeThread(game);
    pushInventoryChatEvent(game, {
      kind: 'consume',
      threadId: thread?.id || game.state.activeThreadId,
      itemId: item.id,
      itemName: item.name,
      quantity: 1,
      remaining,
      characterId: ch.id,
      characterName: ch.name
    });
    touchGame(game);
    return `；消耗「${item.name}」×1（剩余 ${Math.max(0, remaining)}）`;
  }

  function hasArg(args, key) {
    return args[key] !== undefined && args[key] !== null && args[key] !== '';
  }

  // check_id 命中的关键检定的 DM 可见提示行：标签、属性/技能、DC 与成功/失败提示。
  // 只做展示，不硬结算后果；成功/失败仍由 DM 叙述。
  function keyCheckNote(check) {
    const label = oneLine(check?.label, 160);
    const ability = oneLine(check?.ability, 20);
    const skill = oneLine(check?.skill, 40);
    const dc = intOr(check?.dc, 0);
    const tag = [ability ? ability.toUpperCase() : '', skill].filter(Boolean).join('/');
    const parts = ['关键检定'];
    if (label) parts.push(label);
    if (tag) parts.push(tag);
    parts.push(`DC ${dc}`);
    const success = oneLine(check?.success, 1000);
    const failure = oneLine(check?.failure, 1000);
    if (success) parts.push(`成功：${success}`);
    if (failure) parts.push(`失败：${failure}`);
    return parts.join(' · ');
  }

  function resolveRollDifficulty(game, args) {
    const provided = ['check_id', 'dc_tier', 'dc'].filter((key) => hasArg(args, key));
    if (provided.length > 1) {
      throw new Error('check_id、dc_tier、dc 只能三选一；请只提供其中一个。');
    }
    let dc = args.dc;
    let checkNote = '';
    if (hasArg(args, 'check_id')) {
      const check = findSessionKeyCheck(game, args.check_id);
      if (!check) {
        if (!currentPlanSession(game)) throw new Error('本剧本未定义 sessionPlan；check_id 需要当前 session 的 keyChecks。请直接传 dc。');
        throw new Error(`check_id 未找到：${args.check_id}；当前 session 的 keyChecks 里没有该检定。`);
      }
      dc = check.dc;
      checkNote = keyCheckNote(check);
    } else if (hasArg(args, 'dc_tier')) {
      const tier = oneLine(args.dc_tier, 40);
      const plan = currentPlanSession(game);
      if (!plan) throw new Error('本剧本未定义 sessionPlan；dc_tier 需要当前 session 的 fallback.dc。请直接传 dc。');
      const value = plan?.fallback?.dc?.[tier];
      if (value === undefined || value === null || !Number.isFinite(Number(value))) {
        throw new Error(`dc_tier 未找到：${tier}；当前 session 的 fallback.dc 里没有该档位。`);
      }
      dc = Number(value);
      checkNote = `DC 档位 ${tier} → DC ${Math.trunc(dc)}`;
    }
    return { dc, checkNote };
  }

  function currentRollThread(game, ctx) {
    return (ctx?.headlessThreadId && threadById(game, ctx.headlessThreadId))
      || (ctx?.threadId && threadById(game, ctx.threadId))
      || activeThread(game);
  }

  function assertRollCharacterPresent(game, thread, id) {
    if (!id || !thread) return null;
    const ch = characterById(game, id);
    if (!thread.present.includes(ch.id)) {
      throw new Error(`${ch.name} is not in the current line (${thread.name}); roll in that character's scene`);
    }
    return ch;
  }

  function toolRollDice(game, args, ctx) {
    const expression = args.expression || args.expr || '1d20';
    const thread = currentRollThread(game, ctx);
    const rollCharacterId = oneLine(args.character_id, 80);
    assertRollCharacterPresent(game, thread, rollCharacterId);
    const mode = args.mode || (args.adv ? 'advantage' : args.dis ? 'disadvantage' : 'normal');
    const { dc, checkNote } = resolveRollDifficulty(game, args);
    const ammo = findRollAmmo(game, args);
    const record = rollDice(expression, {
      reason: args.reason || 'unspecified roll',
      mode,
      count: args.count,
      dc,
      secret: args.secret
    });
    pushRoll(game, record, { secret: record.secret });
    const ammoNote = consumeRollAmmo(game, ammo);
    const reason = String(args.reason || '');
    const ammoReminder = args.consume_ammo !== true
      && !!oneLine(args.character_id, 80)
      && /攻击|射击|射箭|投掷/.test(reason)
      && !/伤害|damage/i.test(reason)
      ? '\n[提醒] 这次掷骰看起来是远程攻击/投掷，但没有带 consume_ammo:true；如果确实是攻击骰，请立即用 inventory consume 补扣弹药/投掷物，下一次无弹药攻击会被拒绝。'
      : '';
    const failed = record.results.some((result) => {
      const outcome = rollOutcome(record, result);
      return outcome.key === 'failure' || outcome.key === 'critical-failure';
    });
    const message = formatRollRecord(record)
      + ammoNote
      + ammoReminder
      + (checkNote ? `\n${checkNote}` : '')
      + (record.secret ? '\n（幕后判定：结果只给你，没有显示在玩家聊天。不要把具体数值直接说给玩家，只叙述角色能感知到的结果。）' : '')
      + (failed ? '\n[提醒] 这次检定失败。掷骰前声明的失败后果必须在本回合叙述中兑现（水声、暴露、损坏、时间流逝、警报等）；如果接下来还要让 AI 玩家反应，先调用 narrate 写出可感知的直接后果，再 `round open`。不要只写 NPC 的反应而跳过失败本身。' : '');
    return toolResult(true, message, { roll: record, secret: record.secret });
  }

  function toolRollCheck(game, args, ctx) {
    const thread = currentRollThread(game, ctx);
    const characterId = oneLine(args.character_id, 80);
    const ch = characterId ? assertRollCharacterPresent(game, thread, characterId) : null;
    const ruleset = rulesetFor(game);
    const kind = String(ruleset.check?.kind || 'd20_vs_dc');
    let dc = null;
    let checkNote = '';
    if (kind === 'd100_under') {
      if (hasArg(args, 'dc') || hasArg(args, 'dc_tier') || hasArg(args, 'check_id')) {
        throw new Error('d100 roll-under 检定使用 target/difficulty；dc/dc_tier/check_id 是 d20 检定的参数。');
      }
    } else {
      ({ dc, checkNote } = resolveRollDifficulty(game, args));
    }
    const check = resolveCheck(game, ch, {
      attribute: args.attribute,
      skill: args.skill,
      save: args.save,
      target: args.target,
      dc,
      difficulty: args.difficulty,
      mode: args.mode || (args.adv ? 'advantage' : args.dis ? 'disadvantage' : 'normal'),
      reason: args.reason || 'check',
      secret: args.secret,
      rng: ctx?.rng
    });
    if (check.kind === 'd20_vs_dc' && check.dc == null) {
      throw new Error('roll_check 需要 dc、dc_tier、check_id 或规则包 difficulty；没有 DC 的原始 d20 请用 roll_dice。');
    }
    pushRoll(game, check.record, { secret: check.record.secret });
    const detail = check.kind === 'd100_under'
      ? `\n${checkResultText(check)}`
      : `\nDC ${check.dc}`;
    const failed = check.success === false;
    const message = formatRollRecord(check.record)
      + detail
      + (checkNote ? `\n${checkNote}` : '')
      + (check.record.secret ? '\n（幕后判定：结果只给你，没有显示在玩家聊天。不要把具体数值直接说给玩家，只叙述角色能感知到的结果。）' : '')
      + (failed ? '\n[提醒] 这次检定失败。掷骰前声明的失败后果必须在本回合叙述中兑现（水声、暴露、损坏、时间流逝、警报等）；如果接下来还要让 AI 玩家反应，先调用 narrate 写出可感知的直接后果，再 `round open`。不要只写 NPC 的反应而跳过失败本身。' : '');
    return toolResult(true, message, { roll: check.record, check, secret: check.record.secret });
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
    if (parts[0] === 'encyclopedia') {
      throw new Error('encyclopedia entries are managed by the encyclopedia tool; set_state cannot write them');
    }
    if (['session', 'quests', 'xpAwards', 'levelUps', 'sessionEventClaims', 'questXpClaims'].includes(parts[0])) {
      throw new Error(`${parts[0]} is protected; manage it with advance_session, quest, character xp, or character levelup`);
    }
    if (parts[0] === 'campaign' && parts[1] === 'rulesetId') {
      throw new Error('campaign.rulesetId is fixed at campaign setup and cannot be changed with set_state');
    }
    if (parts[0] === 'books' || parts[0] === 'readings') {
      throw new Error('books and reading records are managed by the book tool; set_state cannot write them');
    }
    if (parts[0] === 'campaign' && parts[1] === 'rules') {
      throw new Error('campaign rules are fixed at setup; use setSurvivalEnabled before the campaign starts');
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
    const rest = args?.rest === undefined ? '' : String(args.rest);
    if (rest && !['short', 'long'].includes(rest)) throw new Error('rest must be short or long');
    const thread = activeThread(game);
    const journey = thread ? journeyForThread(game, thread.id) : null;
    if (journey?.status === 'traveling' && !ctx?.roundResolve) {
      throw new Error('active journey: use round resolve with travel_minutes, or travel stop before ticking');
    }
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
    if (!isMain && !ctx?.roundResolve) {
      // Non-round side heartbeats pace themselves to the main frontier. A round
      // resolve is different: it advances by the duration the DM chose for the
      // actions in that round, even when that crosses the current main clock.
      // The blocking scheduler then re-sorts lines and lets the earliest one run.
      const frontier = mainFrontierClock(game);
      const frontierAbs = clockToAbsolute(frontier);
      const fromAbs = clockToAbsolute(before);
      const targetAbs = clockToAbsolute(target);
      const lead = sideLineLeadMinutes(ctx?.settings);
      const maxTick = sideLineTickMinutes(ctx?.settings);
      if (fromAbs < frontierAbs) {
        // Catching up to already-elapsed frontier time is allowed; passing the
        // frontier in a heartbeat would be a lead and needs a later event.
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
    const expiredStatuses = thread ? settleThreadStatuses(game, thread, target) : [];
    settleThreadSurvival(game, thread, target, {
      mode: args?.survival_mode,
      multiplier: args?.survival_multiplier
    });
    let survivalText = '';
    if (rest && survivalEnabled(game)) {
      const energy = args.energy_recovery !== undefined
        ? clamp(numberOr(args.energy_recovery, 0), 0, SURVIVAL_MAX)
        : survivalRestEnergy(rest, delta);
      const satiety = args.satiety_recovery !== undefined
        ? clamp(numberOr(args.satiety_recovery, 0), 0, SURVIVAL_MAX)
        : 0;
      const applied = [];
      for (const id of activeIds) {
        const recovery = recoverSurvival(game, id, { satiety, energy }, target);
        if (recovery && (recovery.satiety || recovery.energy)) {
          applied.push(`${game.characters[id]?.name || id}（饱腹 ${recovery.satiety >= 0 ? '+' : ''}${Math.round(recovery.satiety)}，精力 ${recovery.energy >= 0 ? '+' : ''}${Math.round(recovery.energy)}）`);
        }
      }
      if (applied.length) survivalText = `；生存：${applied.join('、')}`;
    }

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
    const statusText = expiredStatuses.length
      ? `；状态结束：${expiredStatuses.map((entry) => `${entry.characterName} — ${entry.name}`).join('、')}`
      : '';
    const message = `${name}时间：第 ${before.day} 天 ${formatWorldClock(before)} → 第 ${after.day} 天 ${formatWorldClock(after)}`
      + (due ? `；世界回合到期（${reasons.join('、')}）` : '')
      + (wakeEvents.length ? `；等待到期：${wakeEvents.map((wake) => `${game.characters[wake.characterId]?.name || wake.characterId}（${wake.activity}）`).join('、')}` : '')
      + statusText
      + survivalText;
    const result = toolResult(true, message, {
      clock: after,
      threadId: thread?.id || '',
      worldTurnDue: due,
      wakeEvents,
      expiredStatuses,
      logSeq: entry.seq
    });
    if (due) result.deferred = { type: 'tick', reason: reasons.join('、'), clock: after, threadId: thread?.id || '' };
    return result;
  }

  function createTimeSkipRequest(game, options) {
    const opts = options || {};
    const from = worldClockSnapshot(opts.from || game.state.world);
    const to = normalizeThreadClock(opts.to, from);
    const request = normalizeTimeSkip({
      requestedBy: opts.requestedBy || game.activeCharacterId,
      from,
      to,
      reason: opts.reason,
      activities: opts.activities,
      conditions: opts.conditions,
      kind: opts.kind || 'time-skip',
      wait: opts.wait,
      travel: opts.travel,
      survivalMode: opts.survivalMode,
      survivalUpkeep: opts.survivalUpkeep,
      status: 'pending'
    });
    if (!request) return null;
    game.timeSkips = normalizeTimeSkips(game.timeSkips);
    game.timeSkips.push(request);
    if (game.timeSkips.length > MAX_TIME_SKIPS) game.timeSkips.splice(0, game.timeSkips.length - MAX_TIME_SKIPS);
    touchGame(game);
    return request;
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
      survivalUpkeep: survivalEnabled(game) ? normalizeSurvivalUpkeep(args.survival) : [],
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

  function toolAdvanceSession(game, args) {
    const res = advanceSession(game, args);
    const card = Array.isArray(res.card) ? res.card : [];
    const warnings = Array.isArray(res.warnings) ? res.warnings : [];
    const message = `advanced to session ${res.session.number}: ${res.session.title}`
      + (warnings.length ? `\n[提醒] 以下已完成任务尚未领取任务 XP：${warnings.join('、')}。可在推进前用 round resolve（quest_id）补发，或明确放弃。` : '')
      + (card.length ? `\n${card.join('\n')}` : '');
    return toolResult(true, message, { session: res.session, previous: res.previous, card: res.card });
  }

  function toolNewSession(game, args) {
    return toolAdvanceSession(game, {});
  }

  function toolBackup(game, args) {
    const b = backupGame(game, args.label);
    return toolResult(true, `backup written: ${b.label}`);
  }
