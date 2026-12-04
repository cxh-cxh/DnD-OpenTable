// Slice: 回合结算时的 XP 发放与领取（事件 / 即兴 / 任务 / 手动）. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const MAX_XP_AWARDS = 1000;

  // 本轮参与者的领取名单：剔除 status === 'excluded' 的角色。
  function roundXpRecipients(round) {
    return (Array.isArray(round?.participants) ? round.participants : [])
      .filter((entry) => entry.status !== 'excluded')
      .map((entry) => oneLine(entry.id, 80))
      .filter(Boolean);
  }

  // 事件领取的稳定字符串键：session:eventId。
  function eventClaimKey(sessionNumber, eventId) {
    return `${intOr(sessionNumber, 0)}:${oneLine(eventId, 120)}`;
  }

  // 按分支 id 优先，其次 root id，解析可领取 XP 的任务。
  function resolveQuestForXp(game, threadId, questId) {
    const key = oneLine(questId, 80);
    if (!key) return null;
    const quests = game?.state?.quests || [];
    const byBranch = quests.find((quest) => quest.id === key && quest.threadId === threadId)
      || quests.find((quest) => quest.id === key);
    if (byBranch) return byBranch;
    return findQuestByRoot(game, threadId, key);
  }

  // 校验领取名单：每个 id 必须是已知角色。
  function assertKnownRecipients(game, ids) {
    for (const id of ids || []) {
      if (!game.characters?.[id]) throw new Error(`unknown XP recipient: ${id}`);
    }
  }

  // 单条 XP 奖励的领取名单，按来源与 scope 解析；返回角色 id 数组。
  function questXpRecipients(game, scope, ids, participants) {
    if (scope === 'party') return (game.state.party || []).slice();
    if (scope === 'participants') {
      if (!participants.length) {
        throw new Error('quest XP participants scope requires at least one round participant');
      }
      return participants.slice();
    }
    const list = uniqueStrings(Array.isArray(ids) ? ids : (ids ? [ids] : []), 80, 80);
    if (!list.length) throw new Error('quest XP ids scope requires at least one party member id');
    for (const id of list) {
      if (!(game.state.party || []).includes(id)) {
        throw new Error(`quest XP ids must be party members: ${id}`);
      }
    }
    return list;
  }

  // 校验整组 xp_awards，不改动任何状态；返回 { awards, totals }。
  function validateXpAwards(game, options) {
    const opts = isPlainObject(options) ? options : {};
    const threadId = oneLine(opts.threadId, 80);
    const round = opts.round || roundForThread(game, threadId);
    const planSession = opts.planSession || currentPlanSession(game);
    const sessionNumber = intOr(game.state.session.number, intOr(planSession?.number, 0));
    const participants = roundXpRecipients(round);
    if (opts.awards != null && !Array.isArray(opts.awards)) {
      throw new Error('xp_awards must be an array of award objects');
    }
    const rawAwards = Array.isArray(opts.awards) ? opts.awards : [];
    const awards = [];
    const totals = {};
    const seenEvents = new Set();
    const seenQuests = new Set();

    for (const raw of rawAwards) {
      const a = isPlainObject(raw) ? raw : {};
      const hasEvent = a.event_id !== undefined && a.event_id !== null && a.event_id !== '';
      const hasKind = a.kind !== undefined && a.kind !== null && a.kind !== '';
      const hasQuest = a.quest_id !== undefined && a.quest_id !== null && a.quest_id !== '';
      const hasXp = a.xp !== undefined && a.xp !== null && a.xp !== '';
      const sourceCount = (hasEvent ? 1 : 0) + (hasKind ? 1 : 0) + (hasQuest ? 1 : 0);
      if (sourceCount > 1) {
        throw new Error('xp_award must specify exactly one of event_id, kind, or quest_id');
      }
      if (sourceCount === 0 && !hasXp) {
        throw new Error('xp_award requires event_id, kind, quest_id, or xp');
      }

      let resolved;
      if (hasEvent) {
        const eventId = oneLine(a.event_id, 120);
        const events = Array.isArray(planSession?.keyEvents) ? planSession.keyEvents : [];
        const event = events.find((entry) => oneLine(entry?.id, 120) === eventId);
        if (!event) throw new Error(`event not found in the current session plan: ${eventId}`);
        if (isSessionEventClaimed(game, sessionNumber, event)) {
          throw new Error(`event XP already claimed this session: ${eventId}`);
        }
        const journey = journeyForThread(game, threadId);
        if (journey && ['traveling', 'paused'].includes(journey.status) && journey.remainingMinutes > 0) {
          const destination = oneLine(journey.to, 160);
          const eventText = [event?.label, event?.description, eventTriggerText(planSession, event)].filter(Boolean).join(' ');
          if (destination && /抵达|到达|进城|进站|arrive/i.test(eventText) && eventText.includes(destination)) {
            throw new Error(`event ${eventId} is an arrival event for ${destination}, but the journey still has ${survivalDurationText(journey.remainingMinutes)} left; resolve travel_minutes before awarding it`);
          }
        }
        if (seenEvents.has(eventId)) throw new Error(`duplicate event XP award in this resolve: ${eventId}`);
        seenEvents.add(eventId);
        resolved = {
          source: 'event',
          eventId,
          kind: oneLine(event?.kind, 40),
          questId: '',
          scope: 'participants',
          xp: intOr(event?.xp, 0),
          recipientIds: participants.slice(),
          note: oneLine(a.note, 500)
        };
      } else if (hasKind) {
        const kind = oneLine(a.kind, 40);
        const fallback = isPlainObject(planSession?.fallback) ? planSession.fallback : {};
        const xpTable = isPlainObject(fallback.xp) ? fallback.xp : {};
        if (!Object.prototype.hasOwnProperty.call(xpTable, kind)) {
          throw new Error(`kind not in the current session fallback.xp: ${kind}`);
        }
        resolved = {
          source: 'kind',
          eventId: '',
          kind,
          questId: '',
          scope: 'participants',
          xp: intOr(xpTable[kind], 0),
          recipientIds: participants.slice(),
          note: oneLine(a.note, 500)
        };
      } else if (hasQuest) {
        const questId = oneLine(a.quest_id, 80);
        const quest = resolveQuestForXp(game, threadId, questId);
        if (!quest) throw new Error(`quest not found: ${questId}`);
        if (quest.status !== 'completed') {
          throw new Error(`quest XP requires a completed quest: ${questId} (${quest.status})`);
        }
        const rootId = questRootId(quest);
        if (isPlainObject(game.questXpClaims?.[rootId])) {
          throw new Error(`quest XP already claimed: ${rootId}`);
        }
        if (seenQuests.has(rootId)) throw new Error(`duplicate quest XP award in this resolve: ${rootId}`);
        seenQuests.add(rootId);
        const scope = XP_SCOPES.includes(a.scope) ? a.scope
          : (XP_SCOPES.includes(quest.xpScope) ? quest.xpScope : 'party');
        resolved = {
          source: 'quest',
          eventId: '',
          kind: '',
          questId,
          scope,
          xp: intOr(quest.xp, 0),
          recipientIds: questXpRecipients(game, scope, a.ids, participants),
          note: oneLine(a.note, 500)
        };
      } else {
        resolved = {
          source: 'manual',
          eventId: '',
          kind: '',
          questId: '',
          scope: 'participants',
          xp: intOr(a.xp, 0),
          recipientIds: participants.slice(),
          note: oneLine(a.note, 500)
        };
      }

      if (hasXp) resolved.xp = intOr(a.xp, 0);
      if (resolved.xp < 0) throw new Error('xp cannot be negative');
      assertKnownRecipients(game, resolved.recipientIds);

      awards.push(resolved);
      for (const id of resolved.recipientIds) {
        totals[id] = intOr(totals[id], 0) + resolved.xp;
      }
    }

    return { awards, totals };
  }

  // 紧凑的世界日志摘要：按角色列出本组合计 XP。
  function xpAwardSummary(game, totals) {
    const parts = Object.entries(totals || {})
      .map(([id, xp]) => `${game.characters?.[id]?.name || id} 获得 ${intOr(xp, 0)} XP`);
    return oneLine(parts.join('、') || '无人获得 XP', 1000);
  }

  // 应用已校验的 XP：加 XP、写 xpAwarded、写领取记录、追加审计日志、写日志并 touch。
  function applyXpAwards(game, resolved, options) {
    const opts = isPlainObject(options) ? options : {};
    const threadId = oneLine(opts.threadId, 80);
    const round = opts.round || roundForThread(game, threadId);
    const planSession = opts.planSession || currentPlanSession(game);
    const sessionNumber = intOr(game.state.session.number, intOr(planSession?.number, 0));
    const awards = Array.isArray(resolved?.awards) ? resolved.awards : [];
    const totals = isPlainObject(resolved?.totals) ? resolved.totals : {};
    if (!awards.length) return { logEntry: null, totals };

    game.sessionEventClaims = isPlainObject(game.sessionEventClaims) ? game.sessionEventClaims : {};
    game.questXpClaims = isPlainObject(game.questXpClaims) ? game.questXpClaims : {};
    game.xpAwards = Array.isArray(game.xpAwards) ? game.xpAwards : [];

    for (const award of awards) {
      for (const id of award.recipientIds || []) {
        const ch = game.characters[id];
        if (ch) addCharacterXp(ch, award.xp);
        game.state.session.xpAwarded[id] = intOr(game.state.session.xpAwarded[id], 0) + award.xp;
      }
      if (award.source === 'event' && award.eventId) {
        game.sessionEventClaims[sessionNumber] = isPlainObject(game.sessionEventClaims[sessionNumber])
          ? game.sessionEventClaims[sessionNumber]
          : {};
        game.sessionEventClaims[sessionNumber][award.eventId] = {
          key: eventClaimKey(sessionNumber, award.eventId),
          eventId: award.eventId,
          sessionNumber,
          xp: intOr(award.xp, 0),
          recipientIds: [...(award.recipientIds || [])],
          claimedAt: nowIso()
        };
      }
      if (award.source === 'quest' && award.questId) {
        const quest = resolveQuestForXp(game, threadId, award.questId);
        const rootId = quest ? questRootId(quest) : oneLine(award.questId, 80);
        game.questXpClaims[rootId] = {
          rootId,
          questId: award.questId,
          scope: oneLine(award.scope, 40),
          perCharacter: intOr(award.xp, 0),
          recipientIds: [...(award.recipientIds || [])],
          claimedAt: nowIso()
        };
      }
    }

    game.xpAwards.push({
      id: uid('xp'),
      ts: nowIso(),
      sessionNumber,
      threadId,
      roundNumber: round ? intOr(round.number, 0) : 0,
      awards: awards.map((award) => ({
        source: award.source,
        eventId: oneLine(award.eventId, 120),
        kind: oneLine(award.kind, 40),
        questId: oneLine(award.questId, 80),
        scope: oneLine(award.scope, 40),
        xp: intOr(award.xp, 0),
        recipientIds: [...(award.recipientIds || [])],
        note: oneLine(award.note, 500)
      })),
      totals: deepClone(totals)
    });
    if (game.xpAwards.length > MAX_XP_AWARDS) {
      game.xpAwards.splice(0, game.xpAwards.length - MAX_XP_AWARDS);
    }

    const summary = xpAwardSummary(game, totals);
    const logEntry = appendWorldLog(game, {
      kind: 'other',
      summary,
      threadId,
      tags: ['xp']
    });
    if (Object.keys(totals || {}).length) {
      pushChat(game, {
        role: 'system',
        threadId: threadId || game.state.activeThreadId || 'main',
        text: summary,
        meta: {
          includeInHistory: false,
          xp: true,
          totals: deepClone(totals)
        }
      });
    }
    touchGame(game);
    return { logEntry, totals };
  }
