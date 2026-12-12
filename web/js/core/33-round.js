// Slice: round state for exploration/battle. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/players.md
  // Declared contract: the round modes exposed to the DM schema.
  const ROUND_MODES = ['explore', 'battle'];
  const ROUND_ACTIONS = ['open', 'status', 'join', 'next', 'reference', 'conflict', 'reject', 'warn', 'close', 'resolve'];
  const ROUND_REVIEW_HANDLED_ACTIONS = ['resolve', 'reject', 'reference', 'conflict', 'warn', 'close'];
  const ROUND_PHASES = ['declare', 'review', 'resolved', 'closed'];
  const ROUND_STATUSES = ['pending', 'thinking', 'declared', 'submitted', 'referenced', 'timeout', 'excluded', 'resolved'];
  const ROUND_ACTED = ['declared', 'submitted', 'timeout'];
  const ROUND_MAX_REVISIONS = 3;
  const ROUND_MAX_PARTICIPANTS = 24;
  const ROUND_MAX_OPTIONS = 8;
  const ROUND_MAX_SCENE = 4000;
  const ROUND_MAX_HANDOFF = 600;
  const ROUND_MAX_QUESTION = 1000;
  const ROUND_MAX_TALK = 500;
  const ROUND_MAX_ACTION = 2000;
  const ROUND_MAX_INTENT = 1000;
  const ROUND_MAX_REFERENCE = 500;
  const BATTLE_TURN_PHASES = ['declaring', 'resolving', 'round_end', 'ended'];
  const BATTLE_ACTOR_STATUSES = ['pending', 'active', 'declared', 'resolved', 'skipped', 'joined', 'left'];
  const BATTLE_SIDES = ['party', 'enemy', 'neutral'];
  const BATTLE_MAX_ORDER = 48;
  const BATTLE_MAX_NOTE = 500;
  const BATTLE_ROUND_MINUTES = 2;

  function normalizeRound(raw, fallbackClock) {
    if (!isPlainObject(raw)) return null;
    const source = raw;
    const mode = source.mode === 'battle' ? 'battle' : 'explore';
    const participants = [];
    const seen = new Set();
    for (const value of Array.isArray(source.participants) ? source.participants : []) {
      if (!isPlainObject(value)) continue;
      const id = oneLine(value.id, 80);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const controller = ['human', 'ai', 'dm'].includes(value.controller) ? value.controller : 'ai';
      const status = ROUND_STATUSES.includes(value.status) ? value.status : 'pending';
      participants.push({
        id,
        controller,
        status,
        talk: truncate(String(value.talk || ''), ROUND_MAX_TALK),
        action: truncate(String(value.action || ''), ROUND_MAX_ACTION),
        intent: truncate(String(value.intent || ''), ROUND_MAX_INTENT),
        target: oneLine(value.target, 80),
        confirmedAction: truncate(String(value.confirmedAction || ''), ROUND_MAX_ACTION),
        revisions: clamp(intOr(value.revisions, 0), 0, ROUND_MAX_REVISIONS),
        updatedAt: oneLine(value.updatedAt, 40) || nowIso()
      });
      if (participants.length >= ROUND_MAX_PARTICIPANTS) break;
    }
    const ref = isPlainObject(source.reference) ? source.reference : null;
    const reference = ref && oneLine(ref.from, 80) && oneLine(ref.to, 80)
      ? {
          from: oneLine(ref.from, 80),
          to: oneLine(ref.to, 80),
          text: truncate(String(ref.text || ''), ROUND_MAX_REFERENCE)
        }
      : null;
    const rejectedList = Array.isArray(source.rejections)
      ? source.rejections
      : (isPlainObject(source.rejection) ? [source.rejection] : []);
    const rejections = [];
    for (const raw of rejectedList) {
      if (!isPlainObject(raw)) continue;
      const target = oneLine(raw.target, 80);
      if (!target || rejections.some((entry) => entry.target === target)) continue;
      rejections.push({
        target,
        text: truncate(String(raw.text || ''), ROUND_MAX_REFERENCE),
        originalAction: truncate(String(raw.originalAction || ''), ROUND_MAX_ACTION),
        at: oneLine(raw.at, 40) || nowIso()
      });
      if (rejections.length >= ROUND_MAX_PARTICIPANTS) break;
    }
    const warnings = [];
    for (const raw of Array.isArray(source.warnings) ? source.warnings : []) {
      if (!isPlainObject(raw)) continue;
      const target = oneLine(raw.target, 80);
      if (!target || warnings.some((entry) => entry.target === target)) continue;
      warnings.push({
        target,
        text: truncate(String(raw.text || ''), ROUND_MAX_REFERENCE),
        originalAction: truncate(String(raw.originalAction || ''), ROUND_MAX_ACTION),
        at: oneLine(raw.at, 40) || nowIso()
      });
      if (warnings.length >= ROUND_MAX_PARTICIPANTS) break;
    }
    return {
      id: oneLine(source.id, 80) || uid('round'),
      threadId: oneLine(source.threadId, 80),
      mode,
      phase: ROUND_PHASES.includes(source.phase) ? source.phase : 'declare',
      number: Math.max(1, intOr(source.number, 1)),
      scene: truncate(String(source.scene || ''), ROUND_MAX_SCENE),
      handoff: truncate(String(source.handoff || ''), ROUND_MAX_HANDOFF),
      question: truncate(String(source.question || ''), ROUND_MAX_QUESTION),
      options: uniqueStrings(source.options, ROUND_MAX_OPTIONS, 200),
      participants,
      battle: mode === 'battle' ? normalizeBattle(source.battle) : null,
      reference,
      conflict: truncate(String(source.conflict || ''), ROUND_MAX_REFERENCE),
      conflictTarget: oneLine(source.conflictTarget, 80),
      rejections,
      warnings,
      maxRevisions: clamp(intOr(source.maxRevisions, ROUND_MAX_REVISIONS), 1, ROUND_MAX_REVISIONS),
      durationMinutes: clamp(intOr(source.durationMinutes, 0), 0, 1440),
      travelMinutes: clamp(intOr(source.travelMinutes, 0), 0, 120),
      resolveNote: truncate(String(source.resolveNote || ''), 500),
      openedAt: oneLine(source.openedAt, 40) || nowIso(),
      resolvedAt: oneLine(source.resolvedAt, 40) || '',
      updatedAt: oneLine(source.updatedAt, 40) || nowIso()
    };
  }

  function battleActorKey(kind, id) {
    const value = oneLine(id, 80);
    if (!value) return '';
    return `${kind === 'npc' ? 'npc' : 'character'}:${slugify(value)}`;
  }

  function normalizeBattleActor(raw) {
    if (!isPlainObject(raw)) return null;
    const kind = raw.kind === 'npc' ? 'npc' : 'character';
    const id = oneLine(raw.id, 80);
    if (!id) return null;
    const controller = kind === 'npc'
      ? 'dm'
      : (['human', 'ai', 'dm'].includes(raw.controller) ? raw.controller : 'ai');
    return {
      key: battleActorKey(kind, id),
      id,
      kind,
      name: oneLine(raw.name, 120) || id,
      controller,
      side: BATTLE_SIDES.includes(raw.side) ? raw.side : 'neutral',
      initiative: intOr(raw.initiative, 0),
      status: BATTLE_ACTOR_STATUSES.includes(raw.status) ? raw.status : 'pending',
      standDown: raw.standDown === true,
      action: truncate(String(raw.action || ''), ROUND_MAX_ACTION),
      note: truncate(String(raw.note || ''), BATTLE_MAX_NOTE),
      updatedAt: oneLine(raw.updatedAt, 40) || nowIso()
    };
  }

  function normalizeBattle(raw) {
    if (!isPlainObject(raw)) return null;
    const order = [];
    const seen = new Set();
    for (const value of Array.isArray(raw.order) ? raw.order : []) {
      const actor = normalizeBattleActor(value);
      if (!actor || seen.has(actor.key)) continue;
      seen.add(actor.key);
      order.push(actor);
      if (order.length >= BATTLE_MAX_ORDER) break;
    }
    const turnPhase = BATTLE_TURN_PHASES.includes(raw.turnPhase) ? raw.turnPhase : 'declaring';
    // round_end/ended park the cursor at order.length (past the last actor) so
    // no actor reads as current; otherwise the cursor stays on a real entry.
    const maxTurnIndex = turnPhase === 'round_end' || turnPhase === 'ended' ? order.length : Math.max(0, order.length - 1);
    return {
      id: oneLine(raw.id, 80) || uid('battle'),
      order,
      turnIndex: clamp(intOr(raw.turnIndex, 0), 0, maxTurnIndex),
      turnPhase,
      endReason: truncate(String(raw.endReason || ''), BATTLE_MAX_NOTE),
      // Persisted per round so a page reload cannot re-show the battle intro.
      // Consecutive battle rounds copy this marker; a closed encounter starts false.
      introShown: raw.introShown === true
    };
  }

  function battleCurrentActor(round) {
    const battle = round?.battle;
    if (!battle || !Array.isArray(battle.order) || !battle.order.length) return null;
    if (battle.turnPhase === 'round_end' || battle.turnPhase === 'ended') return null;
    return battle.order[clamp(intOr(battle.turnIndex, 0), 0, battle.order.length - 1)] || null;
  }

  function battleActorByKey(round, key) {
    const value = oneLine(key, 80);
    if (!value) return null;
    return (round?.battle?.order || []).find((actor) => actor.key === value) || null;
  }

  // 战斗结束提示：只按系统可判定的事实给建议（是否还有能行动的双方），
  // 由 DM 决定是否真的结束；系统不会自动 close。left/skipped 条目即使角色卡
  // 仍可行动也不再计为可用。
  function battleEndHint(game, threadId) {
    const thread = threadById(game, threadId);
    const round = thread?.round;
    const battle = round?.mode === 'battle' ? round.battle : null;
    const sides = {
      party: { total: 0, usable: 0 },
      enemy: { total: 0, usable: 0 }
    };
    if (!battle) return { canEnd: false, reasons: [], sides, ceasefire: false };
    let usableCount = 0;
    let allStandDown = true;
    for (const actor of battle.order || []) {
      const side = actor.side === 'party' ? 'party' : actor.side === 'enemy' ? 'enemy' : null;
      if (side) sides[side].total += 1;
      if (['left', 'skipped'].includes(actor.status)) continue;
      if (!battleActorUsable(game, thread, actor)) continue;
      usableCount += 1;
      if (!actor.standDown) allStandDown = false;
      if (side) sides[side].usable += 1;
    }
    const hasSides = sides.party.total > 0 || sides.enemy.total > 0;
    const reasons = [];
    if (hasSides) {
      if (!sides.enemy.usable) reasons.push('no usable enemy actors');
      if (!sides.party.usable) reasons.push('no usable party actors');
    }
    const ceasefire = usableCount > 0 && allStandDown;
    if (ceasefire) reasons.push('all usable actors stand down');
    return { canEnd: reasons.length > 0, reasons, sides, ceasefire };
  }

  function roundForThread(game, threadId) {
    const thread = threadById(game, threadId);
    return thread?.round || null;
  }

  function activeRound(game) {
    const thread = activeThread(game);
    return thread?.round || null;
  }

  // 战斗轮只在当前行动者结算（resolving）期间锁住分线拓扑；declare 阶段允许
  // 战斗中途离开，但把角色 move/merge 进战斗线必须等到 resolved 边界。
  function roundTopologyLocked(thread) {
    const round = thread?.round;
    if (!round || !['declare', 'review'].includes(round.phase)) return false;
    if (round.mode === 'battle' && round.battle?.turnPhase !== 'resolving') return false;
    return true;
  }

  function roundCanAct(game, characterId) {
    const id = oneLine(characterId, 80);
    if (!id) return false;
    const ch = game?.characters?.[id];
    const player = game?.players?.[id];
    if (!ch || !player) return false;
    if (!['human', 'ai', 'dm'].includes(player.controller)) return false;
    if (player.controller === 'ai' && !player.enabled) return false;
    if (game.waits?.[id]) return false;
    const hp = ch.combat?.hp;
    if (hp && intOr(hp.current, 1) <= 0) return false;
    const conditions = (ch.combat?.conditions || []).map((value) => String(value).toLowerCase());
    if (conditions.some((value) => /unconscious|dying|dead|incapacitated|resting|asleep|stunned|paralyzed|petrified|昏迷|濒死|死亡|休息|麻痹|石化/.test(value))) return false;
    return true;
  }

  function roundParticipantIds(game, thread) {
    return uniqueStrings(thread?.present, ROUND_MAX_PARTICIPANTS, 80)
      .filter((id) => roundCanAct(game, id));
  }

  // 战斗可用性校验：角色必须在当前线且可行动；NPC 必须在场、属于当前线、有 HP 且非失能状态
  // （status 与 conditions 两条线都要看，NPC 的 conditions 是自由文本列表）。
  function battleActorUsable(game, thread, actor) {
    const kind = actor?.kind === 'npc' ? 'npc' : 'character';
    const id = oneLine(actor?.id, 80);
    if (!id) return false;
    if (kind === 'character') {
      const ch = game?.characters?.[id];
      if (!ch) return false;
      if (!(thread?.present || []).includes(id)) return false;
      return roundCanAct(game, id);
    }
    const npc = (game?.state?.npcs || []).find((entry) => entry.id === id);
    if (!npc) return false;
    if (!npc.inScene) return false;
    if (npc.threadId !== thread?.id) return false;
    const hp = isPlainObject(npc.hp) ? npc.hp : null;
    if (!hp || intOr(hp.current, 0) <= 0) return false;
    const status = String(npc.status || '').toLowerCase();
    if (/(dead|unconscious|fled|surrendered|missing|死亡|昏迷|逃跑|逃离|投降|失踪)/.test(status)) return false;
    const conditions = (Array.isArray(npc.conditions) ? npc.conditions : []).map((value) => String(value).toLowerCase());
    if (conditions.some((value) => /unconscious|dying|dead|incapacitated|resting|asleep|stunned|paralyzed|petrified|昏迷|濒死|死亡|休息|麻痹|石化/.test(value))) return false;
    return true;
  }

  // NPC “不再是这条线的人/这场战斗的人”的状态。HP 归零或失能 condition 只是暂时
  // 无法行动（skipped），不算离场。
  const BATTLE_LEFT_NPC_STATUS = /(dead|fled|surrendered|missing|死亡|逃跑|逃离|投降|失踪)/;

  // 区分“已离开当前线”（left，复用顺序时丢弃）和“仍在场但暂时无法行动”
  // （skipped，只让出当前轮；下一次 round open 恢复可用时会重置为 pending）。
  function battleActorState(game, thread, actor) {
    if (battleActorUsable(game, thread, actor)) return 'active';
    const kind = actor?.kind === 'npc' ? 'npc' : 'character';
    const id = oneLine(actor?.id, 80);
    if (!id) return 'left';
    if (kind === 'character') {
      if (!game?.characters?.[id]) return 'left';
      return (thread?.present || []).includes(id) ? 'skipped' : 'left';
    }
    const npc = (game?.state?.npcs || []).find((entry) => entry.id === id);
    if (!npc || !npc.inScene || npc.threadId !== thread?.id) return 'left';
    if (BATTLE_LEFT_NPC_STATUS.test(String(npc.status || '').toLowerCase())) return 'left';
    return 'skipped';
  }

  // 本轮不再行动的角色退出 participants（拿不到本轮战斗 XP、不进入装备清单），
  // 但 order 条目保留，下一轮可用时由 roundOpen 重置。
  function benchBattleParticipant(round, actor) {
    if (actor?.kind !== 'character') return false;
    const before = round.participants.length;
    round.participants = round.participants.filter((entry) => entry.id !== actor.id);
    return round.participants.length !== before;
  }

  function roundOpen(game, threadId, options) {
    const thread = threadById(game, threadId) || activeThread(game);
    if (!thread) throw new Error('round needs an active thread');
    if (thread.status === 'closed') throw new Error('cannot open a round on a closed thread');
    if (thread.round && ['declare', 'review'].includes(thread.round.phase)) {
      throw new Error('a round is already open on this line; close or resolve it before opening another');
    }
    // Only one round may be unresolved at a time. After a resolve, the system
    // schedules the earliest line; only that line may open the next round.
    const openElsewhere = openRoundThread(game);
    if (openElsewhere && openElsewhere.id !== thread.id) {
      throw new Error(`另一条分线还有未结算的 round：${openElsewhere.name}（${openElsewhere.id}，${worldClockText(openElsewhere.clock)}）。先结算它，系统会重新调度；本回合不要在「${thread.name}」开新轮。`);
    }
    const scheduled = scheduledLineThread(game);
    if (scheduled && scheduled.id !== thread.id) {
      throw new Error(`还没轮到「${thread.name}」：下一条是 ${scheduled.name}（${scheduled.id}，${worldClockText(scheduled.clock)}）。本回合不要重试 round open，直接结束叙述；轮到时系统会调度这条线。`);
    }
    const opts = isPlainObject(options) ? options : {};
    const number = Math.max(1, intOr(thread.round?.number, 0) + 1);
    if (opts.mode === 'battle') {
      // A battle round opened before the previous battle round is closed is a
      // continuation. Only the first round of an encounter may show the
      // battle-intro overlay; `round close` starts a fresh encounter.
      const continuesEncounter = !!thread.round
        && thread.round.mode === 'battle'
        && thread.round.phase !== 'closed';
      const battleId = continuesEncounter && thread.round?.battle?.id
        ? thread.round.battle.id
        : uid('battle');
      const built = buildBattleOrder(game, thread, opts.order, thread.round);
      // Combat is not travel time: pause the route as the fight starts so the
      // journey cannot keep advertising travel rounds or silently accumulate
      // route progress during the battle.
      const journey = journeyForThread(game, thread.id);
      if (journey?.status === 'traveling') pauseJourney(game, thread, journey, 'combat');
      const round = normalizeRound({
        id: uid('round'),
        threadId: thread.id,
        mode: 'battle',
        phase: 'declare',
        number,
        scene: opts.scene,
        handoff: opts.handoff,
        question: opts.question,
        options: opts.options,
        maxRevisions: opts.maxRevisions,
        openedAt: nowIso(),
        participants: built.participants,
        battle: {
          id: battleId,
          order: built.order,
          turnIndex: 0,
          turnPhase: 'declaring',
          endReason: '',
          introShown: continuesEncounter
        }
      });
      thread.round = round;
      thread.updatedAt = nowIso();
      recordCompanionBattleStart(game, round);
      touchGame(game);
      return round;
    }
    const able = roundParticipantIds(game, thread);
    const ids = able;
    if (!ids.length) throw new Error('round needs at least one able participant');
    const round = normalizeRound({
      id: uid('round'),
      threadId: thread.id,
      mode: 'explore',
      phase: 'declare',
      number,
      scene: opts.scene,
      handoff: opts.handoff,
      question: opts.question,
      options: opts.options,
      maxRevisions: opts.maxRevisions,
      openedAt: nowIso(),
      participants: ids.map((id) => {
        const controller = game.players[id]?.controller || 'ai';
        return {
          id,
          controller,
          status: controller === 'human' ? 'pending' : controller === 'dm' ? 'declared' : 'thinking',
          talk: '',
          action: controller === 'dm' ? String(opts.dmActions?.[id] || '') : '',
          intent: '',
          target: '',
          revisions: 0
        };
      })
    });
    thread.round = round;
    thread.updatedAt = nowIso();
    touchGame(game);
    return round;
  }

  function roundToolAction(args) {
    const value = String(isPlainObject(args) ? args.action || '' : '').trim().toLowerCase();
    return ROUND_ACTIONS.includes(value) ? value : 'open';
  }

  function roundReviewActionHandled(action) {
    return ROUND_REVIEW_HANDLED_ACTIONS.includes(String(action || '').trim().toLowerCase());
  }

  function roundOpeningText(round, ...extra) {
    const parts = [round?.scene, round?.handoff, ...extra]
      .map((value) => String(value || '').trim())
      .filter(Boolean);
    const seen = new Set();
    const unique = [];
    for (const part of parts) {
      if (seen.has(part)) continue;
      seen.add(part);
      unique.push(part);
    }
    return unique.join('\n\n');
  }

  function roundOpeningArgsError(args) {
    const a = isPlainObject(args) ? args : {};
    if (!String(a.scene || '').trim()) return 'ERROR: opening round requires scene';
    if (!String(a.handoff || '').trim()) return 'ERROR: opening round requires handoff';
    return '';
  }

  function roundDeclare(game, threadId, characterId, payload) {
    const round = roundForThread(game, threadId);
    if (!round) throw new Error('no round is open');
    if (round.phase === 'resolved' || round.phase === 'closed') throw new Error('round is already closed');
    const id = oneLine(characterId, 80);
    const entry = round.participants.find((value) => value.id === id);
    if (!entry) throw new Error(`not a round participant: ${id}`);
    let battleActor = null;
    if (round.mode === 'battle') {
      const current = battleCurrentActor(round);
      if (round.battle?.turnPhase !== 'declaring') {
        throw new Error('battle round is not accepting declarations');
      }
      if (!current || current.kind !== 'character' || current.id !== id) {
        throw new Error(`only the current actor may declare; current actor is ${current ? current.key : 'none'}`);
      }
      if (current.controller === 'dm') {
        throw new Error(`${current.key} is DM-controlled and cannot declare; settle it with round next`);
      }
      battleActor = current;
    }
    const data = isPlainObject(payload) ? payload : {};
    const warning = (round.warnings || []).find((value) => value.target === id) || null;
    entry.status = ROUND_STATUSES.includes(data.status)
      ? data.status
      : (entry.controller === 'human' ? 'submitted' : 'declared');
    if (data.talk !== undefined) entry.talk = truncate(String(data.talk || ''), ROUND_MAX_TALK);
    if (data.action !== undefined) {
      entry.action = truncate(String(data.action || ''), ROUND_MAX_ACTION);
      if (data.confirmed === true) entry.confirmedAction = entry.action;
      else if (warning && entry.action === warning.originalAction) entry.confirmedAction = entry.action;
      else entry.confirmedAction = '';
    }
    if (data.intent !== undefined) entry.intent = truncate(String(data.intent || ''), ROUND_MAX_INTENT);
    if (data.target !== undefined) entry.target = oneLine(data.target, 80);
    if (data.revision) entry.revisions = clamp(entry.revisions + 1, 0, round.maxRevisions);
    entry.updatedAt = nowIso();
    if (round.reference?.to === id) round.reference = null;
    if (round.conflictTarget === id) {
      round.conflict = '';
      round.conflictTarget = '';
    }
    if (round.rejections?.length) {
      round.rejections = round.rejections.filter((entry) => entry.target !== id);
    }
    if (round.warnings?.length) {
      round.warnings = round.warnings.filter((entry) => entry.target !== id);
    }
    if (battleActor) {
      battleActor.status = 'declared';
      battleActor.updatedAt = entry.updatedAt;
      round.battle.turnPhase = 'resolving';
    }
    round.updatedAt = nowIso();
    touchGame(game);
    return round;
  }

  function clearProneConditions(list) {
    if (!Array.isArray(list)) return { list, removed: false };
    const next = list.filter((value) => {
      const text = String(value || '').trim().toLowerCase();
      return text !== 'prone' && text !== '倒地';
    });
    return { list: next, removed: next.length !== list.length };
  }

  function roundNext(game, threadId, options) {
    const round = roundForThread(game, threadId);
    if (!round) throw new Error('no round is open');
    if (round.phase === 'resolved' || round.phase === 'closed') throw new Error('round is already closed');
    const battle = round.battle;
    if (round.mode !== 'battle' || !battle) throw new Error('round next is only available in battle rounds');
    if (!['declaring', 'resolving'].includes(battle.turnPhase)) {
      throw new Error(`battle round is not taking turns (${battle.turnPhase})`);
    }
    const current = battleCurrentActor(round);
    if (!current) throw new Error('battle round has no current actor');
    const opts = isPlainObject(options) ? options : {};
    const actorKey = oneLine(opts.actor, 80);
    if (!actorKey || actorKey !== current.key) {
      throw new Error(`round next requires the current actor; current actor is ${current.key}`);
    }
    if (current.kind === 'character' && current.controller !== 'dm') {
      if (!['declared', 'submitted'].includes(current.status)) {
        throw new Error(`${current.key} must declare before round next`);
      }
    } else {
      const note = truncate(String(opts.note || '').trim(), BATTLE_MAX_NOTE);
      if (!note) throw new Error(`round next requires a note for ${current.key}`);
      current.note = note;
    }
    if (opts.stand_down !== undefined) current.standDown = opts.stand_down === true;
    if (opts.stand_up === true) {
      if (current.kind === 'character') {
        const ch = game.characters?.[current.id];
        if (ch?.combat) {
          const cleared = clearProneConditions(ch.combat.conditions);
          if (cleared.removed) ch.combat.conditions = cleared.list;
        }
      } else if (current.kind === 'npc') {
        const npc = (game.state.npcs || []).find((entry) => entry.id === current.id);
        if (npc) {
          const cleared = clearProneConditions(npc.conditions);
          if (cleared.removed) npc.conditions = cleared.list;
        }
      }
    }
    // Participants only hold characters; an NPC sharing a PC id must not mark
    // that PC's turn resolved.
    const participant = current.kind === 'character'
      ? round.participants.find((entry) => entry.id === current.id)
      : null;
    if (participant) {
      participant.status = 'resolved';
      participant.updatedAt = nowIso();
    }
    current.status = 'resolved';
    current.updatedAt = nowIso();
    const thread = threadById(game, round.threadId);
    let nextIndex = -1;
    for (let i = battle.turnIndex + 1; i < battle.order.length; i += 1) {
      const candidate = battle.order[i];
      if (candidate.status !== 'pending') continue;
      if (!battleActorUsable(game, thread, candidate)) {
        // 离场者丢弃、暂时倒下者只让出本轮，两者都不再拿本轮战斗 XP。
        candidate.status = battleActorState(game, thread, candidate) === 'left' ? 'left' : 'skipped';
        candidate.updatedAt = nowIso();
        benchBattleParticipant(round, candidate);
        continue;
      }
      nextIndex = i;
      break;
    }
    if (nextIndex >= 0) {
      battle.turnIndex = nextIndex;
      battle.turnPhase = 'declaring';
      const nextActor = battle.order[nextIndex];
      nextActor.status = 'active';
      nextActor.updatedAt = nowIso();
      if (nextActor.kind === 'character') {
        const nextParticipant = round.participants.find((entry) => entry.id === nextActor.id);
        if (nextParticipant) {
          nextParticipant.status = nextActor.controller === 'ai' ? 'thinking' : 'pending';
          nextParticipant.updatedAt = nowIso();
        }
      }
    } else {
      battle.turnIndex = battle.order.length;
      battle.turnPhase = 'round_end';
    }
    round.updatedAt = nowIso();
    touchGame(game);
    return round;
  }

  function roundReference(game, threadId, fromId, toId, text) {
    const round = roundForThread(game, threadId);
    if (!round) throw new Error('no round is open');
    if (round.mode === 'battle') throw new Error('battle rounds do not use review actions');
    if (round.phase === 'resolved' || round.phase === 'closed') throw new Error('round is already closed');
    if (round.phase !== 'review') throw new Error('round reference is only available during the review phase');
    const from = round.participants.find((value) => value.id === oneLine(fromId, 80));
    const to = round.participants.find((value) => value.id === oneLine(toId, 80));
    if (!from || !to || from.id === to.id) throw new Error('round reference requires two different round participants');
    if (to.controller === 'dm') throw new Error('DM-controlled companions are narrated, not re-polled');
    if (round.conflict) throw new Error('a conflict is already open; resolve it before opening a reference');
    if (round.reference && round.reference.to !== to.id) {
      throw new Error('another reference is already open; resolve it before opening a second one');
    }
    if ((round.rejections || []).some((value) => value.target === to.id)
      || (round.warnings || []).some((value) => value.target === to.id)) {
      throw new Error(`${to.id} already has a rejected/warned action; clear it before opening a reference`);
    }
    if (to.revisions >= round.maxRevisions) {
      to.status = 'timeout';
      to.action = to.action || '维持原行动';
      if (round.reference?.to === to.id) round.reference = null;
      round.updatedAt = nowIso();
      touchGame(game);
      throw new Error(`${to.id} reached the revision limit; resolve with its current action`);
    }
    round.reference = {
      from: from.id,
      to: to.id,
      text: truncate(String(text || ''), ROUND_MAX_REFERENCE)
    };
    to.status = 'referenced';
    to.updatedAt = nowIso();
    round.updatedAt = nowIso();
    touchGame(game);
    return round;
  }

  function roundConflict(game, threadId, text, target) {
    const round = roundForThread(game, threadId);
    if (!round) throw new Error('no round is open');
    if (round.mode === 'battle') throw new Error('battle rounds do not use review actions');
    if (round.phase === 'resolved' || round.phase === 'closed') throw new Error('round is already closed');
    if (round.phase !== 'review') throw new Error('round conflict is only available during the review phase');
    if (round.conflict) throw new Error('a conflict is already open; resolve it before opening another');
    const id = oneLine(target, 80);
    if (!id) throw new Error('round conflict requires a target');
    const entry = round.participants.find((value) => value.id === id);
    if (!entry) throw new Error('conflict target is not a round participant');
    if (entry.controller === 'dm') throw new Error('DM-controlled companions are narrated, not re-polled');
    if (round.reference) throw new Error('a reference is already open; resolve it before opening a conflict');
    if ((round.rejections || []).some((value) => value.target === id)
      || (round.warnings || []).some((value) => value.target === id)) {
      throw new Error(`${id} already has a rejected/warned action; clear it before opening a conflict`);
    }
    if (entry.revisions >= round.maxRevisions) {
      entry.status = 'timeout';
      entry.action = entry.action || '维持原行动';
      round.conflict = '';
      round.conflictTarget = '';
      round.updatedAt = nowIso();
      touchGame(game);
      throw new Error(`${entry.id} reached the revision limit; resolve with its current action`);
    }
    round.conflict = truncate(String(text || ''), ROUND_MAX_REFERENCE);
    round.conflictTarget = id;
    entry.status = 'referenced';
    entry.updatedAt = nowIso();
    round.updatedAt = nowIso();
    touchGame(game);
    return round;
  }

  function roundClearConflict(game, threadId) {
    const round = roundForThread(game, threadId);
    if (!round) return null;
    round.conflict = '';
    round.conflictTarget = '';
    round.updatedAt = nowIso();
    touchGame(game);
    return round;
  }

  function roundReject(game, threadId, text, target) {
    const round = roundForThread(game, threadId);
    if (!round) throw new Error('no round is open');
    if (round.mode === 'battle') throw new Error('battle rounds do not use review actions');
    if (round.phase === 'resolved' || round.phase === 'closed') throw new Error('round is already closed');
    if (round.phase !== 'review') throw new Error('round reject is only available during the review phase');
    const id = oneLine(target, 80);
    if (!id) throw new Error('round reject requires a target');
    const entry = round.participants.find((value) => value.id === id);
    if (!entry) throw new Error('reject target is not a round participant');
    if (entry.controller === 'dm') {
      throw new Error('DM-controlled companions are narrated, not rejected');
    }
    if (round.reference?.to === id || round.conflictTarget === id) {
      throw new Error(`${id} already has an open reference/conflict; clear it before rejecting`);
    }
    const reason = truncate(String(text || '').trim(), ROUND_MAX_REFERENCE);
    if (!reason) throw new Error('round reject requires a reason');
    if ((round.rejections || []).some((value) => value.target === id)) {
      throw new Error(`${id} already has a rejected action waiting for a new declaration`);
    }
    if (entry.revisions >= round.maxRevisions) {
      entry.status = 'timeout';
      entry.action = entry.action || '（未提交有效行动）';
      entry.updatedAt = nowIso();
      round.updatedAt = nowIso();
      touchGame(game);
      throw new Error(`${entry.id} reached the rejection limit; resolve with its current action`);
    }
    if (round.warnings?.length) {
      round.warnings = round.warnings.filter((value) => value.target !== id);
    }
    round.rejections = round.rejections || [];
    round.rejections.push({
      target: id,
      text: reason,
      originalAction: truncate(String(entry.action || ''), ROUND_MAX_ACTION),
      at: nowIso()
    });
    entry.status = entry.controller === 'human' ? 'pending' : 'thinking';
    entry.action = '';
    entry.talk = '';
    entry.intent = '';
    entry.target = '';
    entry.updatedAt = nowIso();
    round.updatedAt = nowIso();
    touchGame(game);
    return round;
  }

  function roundClearRejections(game, threadId, target) {
    const round = roundForThread(game, threadId);
    if (!round) return null;
    const id = oneLine(target, 80);
    round.rejections = id
      ? (round.rejections || []).filter((entry) => entry.target !== id)
      : [];
    round.updatedAt = nowIso();
    touchGame(game);
    return round;
  }

  function roundWarn(game, threadId, text, target) {
    const round = roundForThread(game, threadId);
    if (!round) throw new Error('no round is open');
    if (round.mode === 'battle') throw new Error('battle rounds do not use review actions');
    if (round.phase === 'resolved' || round.phase === 'closed') throw new Error('round is already closed');
    if (round.phase !== 'review') throw new Error('round warn is only available during the review phase');
    const id = oneLine(target, 80);
    if (!id) throw new Error('round warn requires a target');
    const entry = round.participants.find((value) => value.id === id);
    if (!entry) throw new Error('warning target is not a round participant');
    if (entry.controller === 'dm') throw new Error('DM-controlled companions are narrated, not warned');
    if (round.reference?.to === id || round.conflictTarget === id) {
      throw new Error(`${id} already has an open reference/conflict; clear it before warning`);
    }
    const reason = truncate(String(text || '').trim(), ROUND_MAX_REFERENCE);
    if (!reason) throw new Error('round warn requires a warning text');
    round.warnings = round.warnings || [];
    if (round.warnings.some((value) => value.target === id)) {
      throw new Error(`${id} already has an open warning`);
    }
    if ((round.rejections || []).some((value) => value.target === id)) {
      throw new Error(`${id} already has a rejected action waiting for a new declaration`);
    }
    round.warnings.push({
      target: id,
      text: reason,
      originalAction: truncate(String(entry.action || ''), ROUND_MAX_ACTION),
      at: nowIso()
    });
    entry.status = entry.controller === 'human' ? 'pending' : 'thinking';
    entry.confirmedAction = '';
    entry.updatedAt = nowIso();
    round.updatedAt = nowIso();
    touchGame(game);
    return round;
  }

  function roundClearWarnings(game, threadId, target) {
    const round = roundForThread(game, threadId);
    if (!round) return null;
    const id = oneLine(target, 80);
    round.warnings = id
      ? (round.warnings || []).filter((entry) => entry.target !== id)
      : [];
    round.updatedAt = nowIso();
    touchGame(game);
    return round;
  }

  function roundSyncEligibility(game, threadId) {
    const round = roundForThread(game, threadId);
    if (!round || !['declare', 'review'].includes(round.phase)) return false;
    let changed = false;
    for (const entry of round.participants) {
      if (ROUND_ACTED.includes(entry.status) || entry.status === 'excluded') continue;
      if (!roundCanAct(game, entry.id)) {
        entry.status = 'excluded';
        if (!entry.action) entry.action = '（本轮不参与：等待/无法行动）';
        entry.updatedAt = nowIso();
        changed = true;
      }
    }
    if (changed) {
      round.updatedAt = nowIso();
      touchGame(game);
    }
    return changed;
  }

  function roundMarkReview(game, threadId) {
    const round = roundForThread(game, threadId);
    if (!round) return round;
    if (round.mode === 'battle') throw new Error('battle rounds do not enter review');
    if (round.phase !== 'declare') return round;
    round.phase = 'review';
    round.updatedAt = nowIso();
    touchGame(game);
    return round;
  }

  function roundCanAutoResolve(game, threadId) {
    const round = roundForThread(game, threadId);
    if (!round || !['declare', 'review'].includes(round.phase)) return false;
    // Battle rounds advance actor by actor through `round next`, never by
    // polling every participant, so they are never auto-resolved.
    if (round.mode === 'battle') return false;
    roundSyncEligibility(game, threadId);
    if (!round.participants.length) return false;
    if (round.reference || round.conflict || (round.rejections && round.rejections.length) || (round.warnings && round.warnings.length)) return false;
    if (!round.participants.every((entry) => ROUND_ACTED.includes(entry.status) || entry.status === 'excluded')) return false;
    const human = round.participants.find((entry) => entry.controller === 'human');
    if (human && human.status !== 'submitted') return false;
    return true;
  }

  function earlierRoundThreads(game, threadId) {
    const thread = threadById(game, threadId);
    if (!thread) return [];
    return (game.state.threads || []).filter((side) => (
      side.id !== threadId
      && side.status !== 'closed'
      && side.round
      && ['declare', 'review'].includes(side.round.phase)
      && diffWorldClock(side.clock, thread.clock) > 0
    ));
  }

  const ROUND_EQUIPMENT_ITEM_LIMIT = 24;
  const ROUND_INFO_TAG_PATTERN = /信息|情报|info|information|文件|票据|线索|笔记|手札|密码|信件|文书|日志/i;

  // The review summary is where the DM verifies that an action only uses items
  // the character actually carries. A silent 12-item cap hid the 15th item
  // (Maro's 柜印提单), so the DM added a second copy. Information items are the
  // ones that get annotated or duplicated, so they are always listed in full;
  // only ordinary items are capped, and the cap is always stated explicitly.
  function roundEquipmentItemNames(ch, entry) {
    const items = (ch.inventory || []).filter((item) => item && item.name);
    const actionText = `${entry.action || ''}\n${entry.intent || ''}`.toLowerCase();
    const isInfo = (item) => (item.tags || []).some((tag) => ROUND_INFO_TAG_PATTERN.test(String(tag || '')));
    const coreName = (item) => String(item.name || '')
      .replace(/\s*[（(][^（）()]*[）)]\s*$/u, '')
      .trim()
      .toLowerCase();
    const mentioned = (item) => {
      const full = String(item.name || '').toLowerCase();
      const core = coreName(item);
      return (full.length >= 2 && actionText.includes(full))
        || (core.length >= 2 && actionText.includes(core));
    };
    const namesOf = (list, limit) => {
      const names = [];
      const seen = new Set();
      for (const item of list) {
        const name = oneLine(item.name, 80);
        const key = name.toLowerCase();
        if (!name || seen.has(key)) continue;
        seen.add(key);
        names.push(name);
        if (limit && names.length >= limit) break;
      }
      return names;
    };
    const infoItems = [];
    const otherItems = [];
    for (const item of items) (isInfo(item) ? infoItems : otherItems).push(item);
    const rank = (item) => mentioned(item) ? 0 : item.equipped ? 1 : 2;
    const otherSorted = otherItems
      .map((item, index) => ({ item, index }))
      .sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index)
      .map((row) => row.item);
    const infoNames = namesOf(infoItems);
    const otherNames = namesOf(otherSorted, ROUND_EQUIPMENT_ITEM_LIMIT);
    const otherTotal = new Set(otherItems.map((item) => oneLine(item.name, 80).toLowerCase()).filter(Boolean)).size;
    return { infoNames, otherNames, otherTotal };
  }

  function roundEquipmentSummary(game, threadId) {
    const round = roundForThread(game, threadId);
    if (!round) return '';
    const lines = [];
    for (const entry of round.participants) {
      const ch = game.characters?.[entry.id];
      if (!ch) continue;
      const equipped = (ch.inventory || [])
        .filter((item) => item.slot === 'weapon' && item.equipped)
        .map((item) => {
          const bits = [`${item.name}${item.damage ? ` ${item.damage}` : ''}${item.damageType ? ` ${item.damageType}` : ''}`];
          const effects = (item.effects || []).slice(0, 2).map(equipmentEffectSummary);
          if (effects.length) bits.push(`（${effects.join('，')}）`);
          return bits.join('');
        });
      const attacks = equipped.length
        ? uniqueStrings(equipped, 8, 120)
        : uniqueStrings((ch.attacks || []).map((attack) => attack?.name), 8, 80);
      const { infoNames, otherNames, otherTotal } = roundEquipmentItemNames(ch, entry);
      const otherTruncated = otherTotal > otherNames.length
        ? `…（另有 ${otherTotal - otherNames.length} 件其他物品，完整清单用 character show）`
        : '';
      lines.push(`- ${ch.name || entry.id}（${entry.controller} / ${entry.id}）攻击：${attacks.join('、') || '无'}；信息物品：${infoNames.join('、') || '无'}；其他物品：${otherNames.join('、') || '无'}${otherTruncated}`);
    }
    return lines.join('\n');
  }

  // 战斗摘要只列战斗顺序（不是全场 participants）：当前行动者、编号顺序、
  // 每个行动者的状态/行动/备注，以及系统可判定的结束提示。NPC HP/AC 不进
  // 这里；这份文本只给 DM。
  function battleRoundSummary(game, round, threadId) {
    const battle = round.battle || { order: [], turnPhase: 'declaring' };
    const current = battleCurrentActor(round);
    const lines = [`[第 ${round.number} 轮 battle · ${round.phase}]`];
    if (current) {
      lines.push(`当前行动者：${current.name}（${current.kind}/${current.controller}/${current.side}）`);
    } else {
      lines.push(`当前行动者：无（${battle.turnPhase}）`);
    }
    if (round.durationMinutes > 0) lines.push(`本轮耗时：${round.durationMinutes} 分钟`);
    if (round.resolveNote) lines.push(`结算备注：${round.resolveNote}`);
    lines.push('顺序：');
    battle.order.forEach((actor, index) => {
      const participant = actor.kind === 'character'
        ? round.participants.find((entry) => entry.id === actor.id)
        : null;
      const action = actor.action || participant?.action || '';
      const intent = actor.controller === 'ai' ? (participant?.intent || '') : '';
      let line = `${index + 1}. ${actor.name}（${actor.kind}/${actor.controller}/${actor.side}）— ${actor.status}`;
      if (current && actor.key === current.key) line += ' ← 当前';
      if (actor.standDown) line += ' · 停手';
      if (action) line += ` · 行动：${action}`;
      if (actor.note) line += ` · 备注：${actor.note}`;
      if (intent) line += ` · INTENT: ${intent}`;
      lines.push(line);
    });
    lines.push(`回合阶段（turnPhase）：${battle.turnPhase}`);
    const hint = battleEndHint(game, threadId);
    if (hint.canEnd) {
      lines.push(`结束提示：${hint.reasons.join('；')}（party ${hint.sides.party.usable}/${hint.sides.party.total} · enemy ${hint.sides.enemy.usable}/${hint.sides.enemy.total}）— 是否结束由你决定，结束时用 round close 写清原因。`);
    } else {
      lines.push(`结束提示：双方仍有可行动单位（party ${hint.sides.party.usable}/${hint.sides.party.total} · enemy ${hint.sides.enemy.usable}/${hint.sides.enemy.total}）。`);
    }
    if (hint.ceasefire) lines.push('停手提示：所有可行动者都已收起武器；由你决定是否结束战斗（round close(reason)）。');
    return lines.join('\n');
  }

  function roundSummary(game, threadId) {
    const round = roundForThread(game, threadId);
    if (!round) return '';
    if (round.mode === 'battle') return battleRoundSummary(game, round, threadId);
    const lines = [`[第 ${round.number} 轮 ${round.phase}]`];
    const journey = journeyForThread(game, round.threadId);
    if (journey) {
      const p = journeyProgress(journey);
      lines.push(`旅行：${p.label} · ${p.percent}% · 剩余 ${survivalDurationText(p.remaining)} 参考分钟`);
    }
    if (round.travelMinutes > 0) lines.push(`本轮路线推进：${round.travelMinutes} 参考分钟`);
    if (round.durationMinutes > 0) lines.push(`本轮耗时：${round.durationMinutes} 分钟`);
    if (round.resolveNote) lines.push(`结算备注：${round.resolveNote}`);
    for (const entry of round.participants) {
      const name = game.characters?.[entry.id]?.name || entry.id;
      let line = `- ${name}（${entry.controller} / ${entry.id}）：${entry.action || '（未行动）'}`;
      if (entry.controller === 'ai' && entry.intent) line += `（INTENT: ${entry.intent}）`;
      if (entry.controller === 'ai' && entry.target) line += `（TARGET: ${entry.target}）`;
      if (entry.confirmedAction) line += '（已确认继续）';
      if (entry.status === 'timeout') line += '（超时回退）';
      lines.push(line);
    }
    if (round.reference) {
      const from = game.characters?.[round.reference.from]?.name || round.reference.from;
      const to = game.characters?.[round.reference.to]?.name || round.reference.to;
      lines.push(`引用：${from} → ${to}：${round.reference.text}`);
    }
    if (round.conflict) {
      const targetName = round.conflictTarget ? (game.characters?.[round.conflictTarget]?.name || round.conflictTarget) : '';
      lines.push(`冲突：${round.conflict}${targetName ? `（请 ${targetName} 调整）` : ''}`);
    }
    for (const rejection of round.rejections || []) {
      const targetName = game.characters?.[rejection.target]?.name || rejection.target;
      lines.push(`退回行动：${targetName}（原行动：${rejection.originalAction || '（空）'}；原因：${rejection.text}）`);
    }
    for (const warning of round.warnings || []) {
      const targetName = game.characters?.[warning.target]?.name || warning.target;
      lines.push(`危险警告：${targetName}（原行动：${warning.originalAction || '（空）'}；${warning.text}）— 等待确认`);
    }
    const pending = round.phase === 'declare' || round.phase === 'review'
      ? round.participants.filter((entry) => !ROUND_ACTED.includes(entry.status) && entry.status !== 'excluded' && entry.status !== 'resolved')
      : [];
    if (pending.length) {
      lines.push(`未确认：${pending.map((entry) => game.characters?.[entry.id]?.name || entry.id).join('、')}`);
    }
    return lines.join('\n');
  }

  function roundResolve(game, threadId, options) {
    const round = roundForThread(game, threadId);
    if (!round) return null;
    const opts = isPlainObject(options) ? options : {};
    const battle = round.mode === 'battle';
    if (battle && round.battle?.turnPhase !== 'round_end') {
      throw new Error('battle round resolve requires round_end');
    }
    if (!battle && intOr(opts.durationMinutes, 0) > 60) {
      throw new Error('round resolve is capped at 60 minutes; use tick or thread wait for longer downtime');
    }
    round.phase = 'resolved';
    // A battle round lasts BATTLE_ROUND_MINUTES by definition; any other
    // duration would let the table stretch a single exchange into a long rest.
    round.durationMinutes = battle ? BATTLE_ROUND_MINUTES : clamp(intOr(opts.durationMinutes, 1), 1, 60);
    round.travelMinutes = battle ? 0 : clamp(intOr(opts.travelMinutes, 0), 0, 120);
    round.resolveNote = truncate(String(opts.note || ''), 500);
    round.resolvedAt = nowIso();
    round.rejections = [];
    round.warnings = [];
    for (const entry of round.participants) {
      if (entry.status !== 'excluded') entry.status = 'resolved';
    }
    if (battle) {
      round.battle.turnPhase = 'ended';
      // Defensive: a battle round opened outside roundOpen must still stop the
      // route before the next tick treats the fight as active travel.
      const battleJourney = journeyForThread(game, threadId);
      const battleThread = threadById(game, threadId);
      if (battleThread && battleJourney?.status === 'traveling') {
        battleJourney.lastProgressAt = battleThread.clock;
        pauseJourney(game, battleThread, battleJourney, 'combat');
      }
    }
    round.updatedAt = nowIso();
    touchGame(game);
    return round;
  }

  function roundClose(game, threadId) {
    const round = roundForThread(game, threadId);
    if (!round) return null;
    round.phase = 'closed';
    round.reference = null;
    round.conflict = '';
    round.conflictTarget = '';
    round.rejections = [];
    round.warnings = [];
    round.updatedAt = nowIso();
    if (round.mode === 'battle') cleanupCombatNpcs(game, threadId, { battleEnd: true });
    touchGame(game);
    return round;
  }
