// Slice: round state for exploration/travel/battle. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/players.md
  const ROUND_MODES = ['explore', 'travel', 'battle'];
  const ROUND_PHASES = ['declare', 'review', 'resolved', 'closed'];
  const ROUND_STATUSES = ['pending', 'thinking', 'declared', 'submitted', 'referenced', 'timeout', 'excluded', 'resolved'];
  const ROUND_ACTED = ['declared', 'submitted', 'timeout'];
  const ROUND_MAX_REVISIONS = 3;
  const ROUND_MAX_PARTICIPANTS = 24;
  const ROUND_MAX_OPTIONS = 8;
  const ROUND_MAX_SCENE = 4000;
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
      mode: ROUND_MODES.includes(source.mode) ? source.mode : 'explore',
      phase: ROUND_PHASES.includes(source.phase) ? source.phase : 'declare',
      number: Math.max(1, intOr(source.number, 1)),
      scene: truncate(String(source.scene || ''), ROUND_MAX_SCENE),
      question: truncate(String(source.question || ''), ROUND_MAX_QUESTION),
      options: uniqueStrings(source.options, ROUND_MAX_OPTIONS, 200),
      participants,
      battle: source.mode === 'battle' ? normalizeBattle(source.battle) : null,
      reference,
      conflict: truncate(String(source.conflict || ''), ROUND_MAX_REFERENCE),
      conflictTarget: oneLine(source.conflictTarget, 80),
      rejections,
      warnings,
      maxRevisions: clamp(intOr(source.maxRevisions, ROUND_MAX_REVISIONS), 1, ROUND_MAX_REVISIONS),
      durationMinutes: clamp(intOr(source.durationMinutes, 0), 0, 1440),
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
    if (!battle) return { canEnd: false, reasons: [], sides };
    for (const actor of battle.order || []) {
      const side = actor.side === 'party' ? 'party' : actor.side === 'enemy' ? 'enemy' : null;
      if (!side) continue;
      sides[side].total += 1;
      if (['left', 'skipped'].includes(actor.status)) continue;
      if (!battleActorUsable(game, thread, actor)) continue;
      sides[side].usable += 1;
    }
    // A neutral-only order (or one with no party/enemy entries at all) gives no
    // meaningful "side is empty" signal; do not claim the battle can end.
    if (!sides.party.total && !sides.enemy.total) return { canEnd: false, reasons: [], sides };
    const reasons = [];
    if (!sides.enemy.usable) reasons.push('no usable enemy actors');
    if (!sides.party.usable) reasons.push('no usable party actors');
    return { canEnd: reasons.length > 0, reasons, sides };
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
  // 战中途加入/离开，由 reconcileBattleOrder 同步先攻顺序。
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
    if (conditions.some((value) => /unconscious|dead|incapacitated|resting|asleep|stunned|paralyzed|petrified|昏迷|死亡|休息|麻痹|石化/.test(value))) return false;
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
    if (conditions.some((value) => /unconscious|dead|incapacitated|resting|asleep|stunned|paralyzed|petrified|昏迷|死亡|休息|麻痹|石化/.test(value))) return false;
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
        status: 'pending'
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
      const built = buildBattleOrder(game, thread, opts.order, thread.round);
      const round = normalizeRound({
        id: uid('round'),
        threadId: thread.id,
        mode: 'battle',
        phase: 'declare',
        number,
        scene: opts.scene,
        question: opts.question,
        options: opts.options,
        maxRevisions: opts.maxRevisions,
        openedAt: nowIso(),
        participants: built.participants,
        battle: {
          order: built.order,
          turnIndex: 0,
          turnPhase: 'declaring',
          endReason: '',
          introShown: continuesEncounter
        }
      });
      thread.round = round;
      thread.updatedAt = nowIso();
      touchGame(game);
      return round;
    }
    const able = roundParticipantIds(game, thread);
    const ids = able;
    if (!ids.length) throw new Error('round needs at least one able participant');
    if (opts.mode === 'travel') {
      const journey = journeyForThread(game, thread.id);
      if (!journey || journey.status !== 'paused' || !journey.checkpoint) {
        throw new Error('travel round needs a paused journey checkpoint');
      }
      journey.checkpoint.roundCount = Math.max(0, intOr(journey.checkpoint.roundCount, 0)) + 1;
      journey.updatedAt = nowIso();
    }
    const round = normalizeRound({
      id: uid('round'),
      threadId: thread.id,
      mode: opts.mode,
      phase: 'declare',
      number,
      scene: opts.scene,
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
    // A join during an active battle gets an immediate priority turn in this
    // round. At a resolved boundary the round is already over, so the actor
    // waits for the next round and buildBattleOrder moves it to the front.
    const sameRound = round.phase === 'declare'
      && ['declaring', 'round_end'].includes(round.battle.turnPhase);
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
      if (current && current !== actor && current.status === 'active' && round.battle.turnPhase === 'declaring') {
        current.status = 'pending';
        current.updatedAt = nowIso();
        const currentParticipant = round.participants.find((entry) => entry.id === current.id);
        if (currentParticipant) {
          currentParticipant.status = current.controller === 'dm' ? 'declared' : 'pending';
          currentParticipant.updatedAt = current.updatedAt;
        }
      }
      round.battle.order.unshift(actor);
      actor.status = 'active';
      actor.updatedAt = nowIso();
      round.battle.turnIndex = 0;
      round.battle.turnPhase = 'declaring';
      if (kind === 'character') {
        round.participants = round.participants.filter((entry) => entry.id !== id);
        round.participants.unshift({
          id,
          controller,
          status: controller === 'human' ? 'pending' : controller === 'dm' ? 'declared' : 'thinking',
          talk: '',
          action: '',
          intent: '',
          target: '',
          revisions: 0
        });
      }
    } else {
      actor.status = 'joined';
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

  function roundEquipmentSummary(game, threadId) {
    const round = roundForThread(game, threadId);
    if (!round) return '';
    const lines = [];
    for (const entry of round.participants) {
      const ch = game.characters?.[entry.id];
      if (!ch) continue;
      const attacks = uniqueStrings((ch.attacks || []).map((attack) => attack?.name), 8, 80);
      const inventory = uniqueStrings((ch.inventory || []).map((item) => item?.name), 12, 80);
      lines.push(`- ${ch.name || entry.id}（${entry.controller} / ${entry.id}）攻击：${attacks.join('、') || '无'}；背包：${inventory.join('、') || '无'}`);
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
    return lines.join('\n');
  }

  function roundSummary(game, threadId) {
    const round = roundForThread(game, threadId);
    if (!round) return '';
    if (round.mode === 'battle') return battleRoundSummary(game, round, threadId);
    const lines = [`[第 ${round.number} 轮 ${round.phase}]`];
    if (round.mode === 'travel') {
      const journey = journeyForThread(game, round.threadId);
      const checkpoint = journey?.checkpoint;
      if (checkpoint) lines.push(`旅行决策点：${(checkpoint.reasons || []).join('、')}（第 ${checkpoint.roundCount || 1} 轮）`);
    }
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
    round.phase = 'resolved';
    // A battle round lasts BATTLE_ROUND_MINUTES by definition; any other
    // duration would let the table stretch a single exchange into a long rest.
    round.durationMinutes = battle ? BATTLE_ROUND_MINUTES : clamp(intOr(opts.durationMinutes, 1), 1, 1440);
    round.resolveNote = truncate(String(opts.note || ''), 500);
    round.resolvedAt = nowIso();
    round.rejections = [];
    round.warnings = [];
    for (const entry of round.participants) {
      if (entry.status !== 'excluded') entry.status = 'resolved';
    }
    if (battle) round.battle.turnPhase = 'ended';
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
    touchGame(game);
    return round;
  }
