// Slice: battle order construction, reconciliation and mid-round joins. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/battle-round.md

  // 从别的地点到来的角色只能在 resolved 边界进入战斗线；活动战斗轮中途
  // 不能 move/merge 进来（召唤物用 round join，不走分线）。
  function assertBattleArrivalUnlocked(thread) {
    const round = thread?.round;
    if (!round || round.mode !== 'battle' || ['resolved', 'closed'].includes(round.phase)) return;
    throw new Error(`cannot bring characters into ${thread.name} during an active battle round; resolve the round first`);
  }

  // The last character leaving an active battle line ends the encounter. The
  // line may still be kept open for a pending boundary merge; only the round
  // is closed here, and no time is advanced.
  function closeBattleOnEmptyLine(game, thread) {
    const round = thread?.round;
    if (!round || round.mode !== 'battle' || !round.battle) return false;
    if (!['declare', 'review'].includes(round.phase)) return false;
    if ((thread.present || []).length) return false;
    const reason = '所有角色离开战斗线';
    round.battle.endReason = reason;
    round.battle.turnPhase = 'ended';
    roundClose(game, thread.id);
    appendWorldLog(game, {
      kind: 'combat',
      summary: `战斗结束：${thread.name} 已无角色，自动结束战斗（${reason}）`,
      threadId: thread.id,
      at: thread.clock,
      location: thread.location,
      tags: ['battle', 'thread']
    });
    return true;
  }

  // 构建战斗先攻顺序与参与者列表。rawOrder 为显式顺序时逐项校验并拒绝非法项；
  // rawOrder 缺省时仅在上一轮为已结算的战斗轮且未结束的情况下复用并丢弃失效项。
  function buildBattleOrder(game, thread, rawOrder, previousRound) {
    if (rawOrder !== undefined && rawOrder !== null && !Array.isArray(rawOrder)) {
      throw new Error('battle open order must be an array of { kind, id, side } entries');
    }
    const explicit = Array.isArray(rawOrder);
    let source;
    if (explicit) {
      if (!rawOrder.length) throw new Error('battle open requires at least one entry in order');
      source = rawOrder;
    } else {
      const prev = previousRound?.battle;
      if (
        previousRound?.mode === 'battle'
        && previousRound.phase === 'resolved'
        && Array.isArray(prev?.order)
        && prev.order.length
        && !prev.endReason
      ) {
        source = prev.order;
      } else {
        throw new Error('battle open requires an order');
      }
    }
    const order = [];
    const participants = [];
    const seen = new Set();
    const prioritizedJoins = new Set();
    for (const raw of source) {
      // 复用旧顺序时丢弃已离开战斗的条目（大多仍存活、仍在场）。
      if (!explicit && raw?.status === 'left') continue;
      const kind = raw?.kind === 'npc' ? 'npc' : 'character';
      const id = oneLine(raw?.id, 80);
      if (!id) {
        if (!explicit) continue;
        throw new Error('battle order entry requires an id');
      }
      if (!BATTLE_SIDES.includes(raw?.side)) {
        if (!explicit) continue;
        throw new Error(`battle order entry "${id}" requires side: party, enemy or neutral`);
      }
      const entry = { kind, id, side: raw?.side, initiative: raw?.initiative };
      if (!battleActorUsable(game, thread, entry)) {
        if (!explicit) continue;
        throw new Error(`battle order entry "${id}" is not usable on the current line`);
      }
      const name = kind === 'npc'
        ? ((game.state?.npcs || []).find((n) => n.id === id)?.name || id)
        : (game.characters?.[id]?.name || id);
      const controller = kind === 'npc' ? 'dm' : (game.players?.[id]?.controller || 'ai');
      const actor = normalizeBattleActor({
        kind,
        id,
        name,
        controller,
        side: entry.side,
        initiative: entry.initiative,
        status: 'pending',
        standDown: raw?.standDown === true
      });
      if (!actor) {
        if (!explicit) continue;
        throw new Error(`battle order entry "${id}" is invalid`);
      }
      if (seen.has(actor.key)) {
        if (!explicit) continue;
        throw new Error(`duplicate battle actor in order: ${actor.key}`);
      }
      seen.add(actor.key);
      order.push(actor);
      // A join at a resolved boundary stays `joined`; put it at the front of
      // the next round so the late arrival still gets a priority action.
      if (!explicit && raw?.status === 'joined') prioritizedJoins.add(actor.key);
      if (order.length > BATTLE_MAX_ORDER) {
        throw new Error(`battle order supports at most ${BATTLE_MAX_ORDER} entries`);
      }
      if (kind === 'character') {
        participants.push({
          id,
          controller,
          status: controller === 'human' ? 'pending' : controller === 'dm' ? 'declared' : 'pending',
          talk: '',
          action: '',
          intent: '',
          target: '',
          revisions: 0
        });
        // ROUND_MAX_PARTICIPANTS truncates the participant list; a larger
        // character order would leave actors that can never declare or advance.
        if (participants.length > ROUND_MAX_PARTICIPANTS) {
          throw new Error(`battle order supports at most ${ROUND_MAX_PARTICIPANTS} character entries; move some characters to another line or keep them out of this fight`);
        }
      }
    }
    if (!order.length) throw new Error('battle open requires an order');
    if (prioritizedJoins.size) {
      const front = order.filter((actor) => prioritizedJoins.has(actor.key));
      const rest = order.filter((actor) => !prioritizedJoins.has(actor.key));
      order.splice(0, order.length, ...front, ...rest);
      const participantById = new Map(participants.map((entry) => [entry.id, entry]));
      const orderedParticipants = order
        .filter((actor) => actor.kind === 'character')
        .map((actor) => participantById.get(actor.id))
        .filter(Boolean);
      participants.splice(0, participants.length, ...orderedParticipants);
    }
    order[0].status = 'active';
    for (let i = 1; i < order.length; i += 1) order[i].status = 'pending';
    // Only the current actor is actually preparing a declaration. Marking every
    // AI participant as thinking made table-talk/ask_players treat them as busy.
    const first = order[0];
    for (const entry of participants) {
      if (entry.controller !== 'ai') continue;
      entry.status = first.kind === 'character' && first.id === entry.id ? 'thinking' : 'pending';
    }
    return { order, participants };
  }

  // 分线拓扑或 HP/状态变化后对账先攻顺序：离开当前线的行动者标记 left（复用顺序
  // 时丢弃），仍在场但暂时无法行动的标记 skipped（只让出当前轮，order 条目保留）。
  // 两类都退出本轮 participants。当前行动者在 declare 阶段被跳过时推进到下一位；
  // resolving 期间不在改状态/推进，交给 roundNext 结束该行动者的回合。新到场的
  // 角色不会自动加入，只有 roundJoin 能进入战斗顺序。
  function reconcileBattleOrder(game, threadId) {
    const thread = threadById(game, threadId);
    const round = thread?.round;
    if (!thread || !round || round.mode !== 'battle' || !round.battle) return null;
    const battle = round.battle;
    let changed = false;
    const current = battleCurrentActor(round);
    for (const actor of battle.order) {
      // 已行动（resolved）或已离场（left）的条目不重写：保留本轮 participant、
      // action 与 XP，即使之后倒地或被移出。只有 pending/joined/active 可以被 bench。
      if (['left', 'resolved'].includes(actor.status)) continue;
      const state = battleActorState(game, thread, actor);
      if (state === 'active') continue;
      if (actor === current && battle.turnPhase === 'resolving') continue;
      const status = state === 'left' ? 'left' : 'skipped';
      if (actor.status !== status) {
        actor.status = status;
        actor.updatedAt = nowIso();
        changed = true;
      }
      if (benchBattleParticipant(round, actor)) changed = true;
    }
    // 当前行动者在 declare 阶段已无法行动（离场或倒下）：跳过其回合并推进。
    if (current && ['left', 'skipped'].includes(current.status) && battle.turnPhase === 'declaring') {
      changed = true;
      let nextIndex = -1;
      for (let i = battle.turnIndex + 1; i < battle.order.length; i += 1) {
        const candidate = battle.order[i];
        if (candidate.status !== 'pending') continue;
        if (!battleActorUsable(game, thread, candidate)) {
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
        battle.order[nextIndex].status = 'active';
        battle.order[nextIndex].updatedAt = nowIso();
      } else {
        battle.turnIndex = battle.order.length;
        battle.turnPhase = 'round_end';
      }
    }
    if (!changed) return round;
    round.updatedAt = nowIso();
    touchGame(game);
    return round;
  }

  // 战斗进行中加入者立即成为当前行动者，原当前行动者改为 pending；本轮加入者进入 participants 并拿到本轮装备/XP。resolved 边界加入则标记 joined，下一轮 round open 排到最前面。
  function roundJoin(game, threadId, options) {
    const thread = threadById(game, threadId);
    if (!thread) throw new Error('round join needs an active thread');
    const round = thread.round;
    if (!round || round.mode !== 'battle' || !round.battle) {
      throw new Error('round join is only available in battle rounds');
    }
    if (round.phase === 'closed') throw new Error('round is already closed');
    if (round.battle.turnPhase === 'resolving') {
      throw new Error('round join is not available while the current turn is resolving');
    }
    const opts = isPlainObject(options) ? options : {};
    const kind = opts.kind === 'npc' ? 'npc' : 'character';
    const id = oneLine(opts.id, 80);
    if (!id) throw new Error('round join requires an id');
    if (!battleActorUsable(game, thread, { kind, id })) {
      throw new Error(`battle join entry "${id}" is not usable on the current line`);
    }
    const key = battleActorKey(kind, id);
    const existing = battleActorByKey(round, key);
    if (existing && existing.status !== 'left') {
      throw new Error(`battle actor already in this order: ${key}`);
    }
    if (kind === 'character') {
      const characters = round.battle.order.filter((actor) => (
        actor.kind === 'character' && actor.status !== 'left' && actor.key !== key
      )).length;
      if (characters >= ROUND_MAX_PARTICIPANTS) {
        throw new Error(`battle order supports at most ${ROUND_MAX_PARTICIPANTS} character entries`);
      }
    }
    if (!existing && round.battle.order.length >= BATTLE_MAX_ORDER) {
      throw new Error(`battle order is full (max ${BATTLE_MAX_ORDER})`);
    }
    const controller = kind === 'npc' ? 'dm' : (game.players?.[id]?.controller || 'ai');
    const name = kind === 'npc'
      ? ((game.state?.npcs || []).find((npc) => npc.id === id)?.name || id)
      : (game.characters?.[id]?.name || id);
    // A join during an active battle is ordered by the DM (`first` / `next` /
    // `last`, default next). At a resolved boundary the round is already over,
    // so the actor waits for the next round and buildBattleOrder moves it first.
    const sameRound = round.phase === 'declare'
      && ['declaring', 'round_end'].includes(round.battle.turnPhase);
    const position = ['first', 'next', 'last'].includes(opts.position) ? opts.position : 'next';
    const current = battleCurrentActor(round);
    let actor;
    if (existing) {
      existing.status = 'pending';
      existing.name = name;
      existing.controller = controller;
      if (BATTLE_SIDES.includes(opts.side)) existing.side = opts.side;
      if (opts.initiative !== undefined) existing.initiative = intOr(opts.initiative, existing.initiative);
      existing.action = '';
      existing.note = '';
      existing.standDown = false;
      existing.updatedAt = nowIso();
      actor = existing;
    } else {
      actor = normalizeBattleActor({
        kind,
        id,
        name,
        controller,
        side: opts.side,
        initiative: opts.initiative,
        status: 'pending'
      });
      if (!actor) throw new Error(`battle join entry "${id}" is invalid`);
      actor.updatedAt = nowIso();
      round.battle.order.push(actor);
    }
    if (sameRound) {
      const oldIndex = round.battle.order.indexOf(actor);
      if (oldIndex >= 0) round.battle.order.splice(oldIndex, 1);
      const atRoundEnd = round.battle.turnPhase === 'round_end' || !current;
      const makesCurrent = atRoundEnd || position === 'first';
      let insertIndex = 0;
      if (!makesCurrent && position === 'last') {
        insertIndex = round.battle.order.length;
      } else if (!makesCurrent) {
        const currentIndex = round.battle.order.indexOf(current);
        insertIndex = currentIndex >= 0 ? currentIndex + 1 : round.battle.order.length;
      }
      if (makesCurrent && current && current !== actor && current.status === 'active' && round.battle.turnPhase === 'declaring') {
        current.status = 'pending';
        current.updatedAt = nowIso();
        const currentParticipant = round.participants.find((entry) => entry.id === current.id);
        if (currentParticipant) {
          currentParticipant.status = current.controller === 'dm' ? 'declared' : 'pending';
          currentParticipant.updatedAt = current.updatedAt;
        }
      }
      round.battle.order.splice(insertIndex, 0, actor);
      actor.status = makesCurrent ? 'active' : 'pending';
      actor.updatedAt = nowIso();
      round.battle.turnPhase = 'declaring';
      if (makesCurrent) {
        round.battle.turnIndex = 0;
      } else {
        const currentIndex = round.battle.order.indexOf(current);
        round.battle.turnIndex = currentIndex >= 0 ? currentIndex : 0;
      }
      if (kind === 'character') {
        const participantStatus = makesCurrent
          ? (controller === 'human' ? 'pending' : controller === 'dm' ? 'declared' : 'thinking')
          : (controller === 'dm' ? 'declared' : 'pending');
        const participant = round.participants.find((entry) => entry.id === id);
        if (participant) {
          participant.controller = controller;
          participant.status = participantStatus;
          participant.updatedAt = actor.updatedAt;
        } else {
          round.participants.push({
            id,
            controller,
            status: participantStatus,
            talk: '',
            action: '',
            intent: '',
            target: '',
            revisions: 0
          });
        }
        const participantById = new Map(round.participants.map((entry) => [entry.id, entry]));
        const ordered = round.battle.order
          .filter((entry) => entry.kind === 'character')
          .map((entry) => participantById.get(entry.id))
          .filter(Boolean);
        const orderedIds = new Set(ordered.map((entry) => entry.id));
        round.participants = [...ordered, ...round.participants.filter((entry) => !orderedIds.has(entry.id))];
      }
    } else {
      actor.status = 'joined';
    }
    if (kind === 'character') recordCompanionBattleJoin(game, round, id);
    round.updatedAt = nowIso();
    touchGame(game);
    return round;
  }
