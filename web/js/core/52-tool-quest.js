// Slice: 任务卡、阶段推进、toolQuest. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/quests-contacts.md
  function questChatSnapshot(quest) {
    return {
      id: quest.id,
      rootId: questRootId(quest),
      title: quest.title,
      status: quest.status,
      category: inferQuestCategory(quest),
      objective: quest.objective,
      giver: quest.giver,
      reward: quest.reward,
      parallel: !!quest.parallel,
      pendingMerge: !!quest.pendingMerge,
      stages: (quest.stages || []).map((stage) => ({ text: stage.text, status: stage.status }))
    };
  }

  function pushQuestChatEvent(game, quest, event, extra) {
    if (!quest) return null;
    const label = QUEST_EVENT_LABELS[event] || '任务更新';
    const stage = extra?.stage
      ? { text: extra.stage.text, status: extra.stage.status }
      : null;
    const added = extra?.added ? deepClone(extra.added) : [];
    const merge = extra?.merge
      ? {
          ...deepClone(extra.merge),
          conflicts: Array.isArray(extra.merge.conflicts) ? deepClone(extra.merge.conflicts) : []
        }
      : null;
    let text = `${label}：【${QUEST_CATEGORY_LABELS[inferQuestCategory(quest)] || '主线'}】${quest.title}`;
    if (stage) text += ` — ${stage.text}（${QUEST_STAGE_LABELS[stage.status] || stage.status}）`;
    if (added.length) text += ` — 新增：${added.join('、')}`;
    if (merge) {
      if (merge.contact) {
        text += ` — 经 ${merge.fromCharacterName || '传讯'} 的${merge.channelLabel || '传讯'}传讯确认（来源：${merge.sourceThreadName || merge.sourceThreadId}）`;
      } else {
        text += merge.newQuest
          ? ` — 新增共享任务（来源：${merge.sourceThreadName || merge.sourceThreadId}）`
          : ` — 系统同步（来源：${merge.sourceThreadName || merge.sourceThreadId}）`;
      }
    }
    if (quest.giver) text += `；委托人：${quest.giver}`;
    return pushChat(game, {
      role: 'quest',
      author: 'quest',
      threadId: quest.threadId || game.state.activeThreadId || 'main',
      witnesses: quest.threadId ? uniqueStrings(quest.knownTo, 80, 80) : null,
      text,
      meta: {
        event,
        questId: quest.id,
        quest: questChatSnapshot(quest),
        stage,
        added,
        merge,
        progress: questProgress(quest)
      }
    });
  }

  function applyQuestStatus(quest, status) {
    quest.status = normalizeQuestStatus(status);
    const stages = quest.stages || [];
    if (quest.status === 'completed') {
      for (const stage of stages) stage.status = 'done';
    } else if (quest.status === 'failed') {
      for (const stage of stages) {
        if (stage.status !== 'done') stage.status = 'failed';
      }
    } else if (quest.status === 'offered' || quest.status === 'abandoned' || quest.status === 'declined') {
      for (const stage of stages) {
        if (stage.status === 'active') stage.status = 'pending';
      }
    } else if (quest.status === 'active') {
      if (quest.parallel) {
        for (const stage of stages) {
          if (stage.status === 'pending') stage.status = 'active';
        }
      } else {
        const activeStages = stages.filter((stage) => stage.status === 'active');
        for (const extra of activeStages.slice(1)) extra.status = 'pending';
        if (!activeStages.length) {
          const next = stages.find((stage) => stage.status === 'pending');
          if (next) next.status = 'active';
        }
      }
    }
    quest.resolvedAt = ['active', 'offered'].includes(quest.status)
      ? null
      : (quest.resolvedAt || nowIso());
  }

  function lastFinalEvent(beforeStatus, status) {
    if (status === beforeStatus) return '';
    if (status === 'completed') return 'completed';
    if (status === 'failed') return 'failed';
    if (status === 'declined') return 'declined';
    if (status === 'abandoned') return 'abandoned';
    if (status === 'offered') return 'offered';
    if (status === 'active' && beforeStatus === 'offered') return 'accepted';
    return '';
  }

  function updateQuestStage(quest, ref, status) {
    const key = String(ref ?? '').trim();
    const index = /^\d+$/.test(key) ? Number(key) - 1 : -1;
    const stage = (index >= 0 ? quest.stages[index] : null)
      || quest.stages.find((entry) => entry.text === key)
      || quest.stages.find((entry) => entry.text.includes(key));
    if (!stage) throw new Error(`quest stage not found: ${key}`);
    const next = normalizeQuestStageStatus(status);
    if (!next) throw new Error(`invalid stage status: ${status}`);
    if (next === 'active' && !quest.parallel) {
      for (const other of quest.stages) {
        if (other !== stage && other.status === 'active') other.status = 'pending';
      }
    }
    stage.status = next;
    if (next === 'done' || next === 'failed') {
      if (quest.parallel) {
        for (const entry of quest.stages) {
          if (entry.status === 'pending') entry.status = 'active';
        }
      } else if (!quest.stages.some((entry) => entry.status === 'active')) {
        const pending = quest.stages.find((entry) => entry.status === 'pending');
        if (pending) pending.status = 'active';
      }
    }
    const open = quest.stages.filter((entry) => entry.status === 'active' || entry.status === 'pending');
    if (!open.length && quest.stages.length) {
      if (quest.stages.some((entry) => entry.status === 'failed')) applyQuestStatus(quest, 'failed');
      else applyQuestStatus(quest, 'completed');
    }
    return stage;
  }

  function toolQuest(game, args) {
    const action = String(args.action || 'list');
    const thread = activeThread(game);
    const quests = game.state.quests;
    const scopedThreadId = () => {
      if (args.thread_id === 'global') return '';
      if (args.thread_id) {
        const id = oneLine(args.thread_id, 80);
        if (!threadById(game, id)) throw new Error(`thread not found: ${id}`);
        return id;
      }
      return thread?.id || '';
    };
    const knownToFor = (threadId) => {
      const ids = characterIdsFrom(game, args.known_to);
      if (ids.length) return ids;
      return defaultQuestKnownTo(game.state, threadId);
    };
    const shareWithHumans = (q) => {
      const present = thread?.present?.length
        ? thread.present
        : (thread && thread.kind !== 'main' ? [] : game.state.party);
      const humans = activeHumans(game).filter((id) => present.includes(id) || !thread);
      const before = (q.knownTo || []).length;
      q.knownTo = uniqueStrings([...(q.knownTo || []), ...humans], 80, 80);
      return q.knownTo.length - before;
    };
    const normalizeSessions = (value) => Array.isArray(value)
      ? uniqueStrings(value, 12, 80)
      : (value == null ? [] : uniqueStrings(String(value).split(/[,，、|\s]+/), 12, 80));
    if (action === 'list') {
      const present = new Set(thread?.present || []);
      const visible = quests.filter((q) => !thread || !q.threadId || q.threadId === thread.id
        || (q.knownTo || []).some((id) => present.has(id)));
      const statusFilter = ['offered', 'active', 'completed', 'failed', 'abandoned', 'declined'].includes(args.status) ? args.status : '';
      const categoryFilter = normalizeQuestCategory(args.category);
      const showAll = args.include_archived === true || args.status === 'all';
      let rows = showAll
        ? visible
        : statusFilter
          ? visible.filter((q) => q.status === statusFilter)
          : visible.filter((q) => q.status === 'active' || q.status === 'offered' || q.pendingMerge);
      if (categoryFilter) rows = rows.filter((q) => inferQuestCategory(q) === categoryFilter);
      if (!rows.length) return toolResult(true, 'no quests for this line');
      return toolResult(true, rows.map((q) => {
        const progress = questProgress(q);
        const stages = (q.stages || []).map((stage, index) => `${index + 1}.[${stage.status}] ${stage.text}`).join('; ');
        const known = (q.knownTo || []).map((id) => game.characters[id]?.name || id).join('/');
        const meta = [
          `类别：${QUEST_CATEGORY_LABELS[inferQuestCategory(q)] || '主线'}`,
          q.giver ? `委托人：${q.giver}` : '',
          q.threadId ? (q.threadId !== thread?.id ? `线：${q.threadId}` : '') : '[全局]',
          q.rootId && q.rootId !== q.id ? `根：${q.rootId}` : '',
          q.parallel ? '并行' : '',
          q.pendingMerge ? `待合并${q.mergeTargetId ? `→${q.mergeTargetId}` : ''}` : '',
          (q.mergeConflicts || []).length ? `待裁决冲突 ${q.mergeConflicts.length}` : '',
          progress.total ? `进度 ${progress.done}/${progress.total}` : '',
          known ? `知情：${known}` : '',
          q.resolvedAt ? `归档：${q.resolvedAt}` : ''
        ].filter(Boolean).join(' · ');
        const conflicts = (q.mergeConflicts || [])
          .map((conflict) => `${conflict.stage}:${conflict.left}/${conflict.right}`)
          .join('；');
        return `[${q.status}] ${q.id} — ${q.title}${meta ? ` · ${meta}` : ''}${stages ? `\n  ${stages}` : ''}${conflicts ? `\n  冲突：${conflicts}` : ''}`;
      }).join('\n'));
    }
    if (action === 'add') {
      const title = String(args.title || '').trim();
      if (!title) throw new Error('title is required');
      const id = slugify(args.id || title);
      if (quests.some((q) => q.id === id)) throw new Error(`quest already exists: ${id}`);
      const threadId = scopedThreadId();
      const requestedStatus = normalizeQuestStatus(args.status);
      const offer = args.offer === true || requestedStatus === 'offered';
      const status = offer ? 'offered' : requestedStatus;
      if (args.category !== undefined && !normalizeQuestCategory(args.category)) {
        throw new Error('category must be main or side');
      }
      if (args.xpScope !== undefined && !XP_SCOPES.includes(args.xpScope)) {
        throw new Error(`xpScope must be one of ${XP_SCOPES.join('/')}`);
      }
      const targetList = normalizeQuestTargets(args.targets);
      const parallel = args.parallel === true || targetList.length > 0;
      const quest = {
        id,
        rootId: id,
        title,
        status,
        category: inferQuestCategory({
          category: args.category,
          giver: args.giver,
          status,
          source: args.source
        }),
        objective: args.objective || '',
        giver: args.giver || '',
        reward: args.reward || '',
        notes: args.notes || '',
        file: args.file || '',
        stages: normalizeQuestStages(args.stages, args.objective, status, args.targets, parallel),
        parallel,
        threadId,
        knownTo: knownToFor(threadId),
        source: args.source === 'player' ? 'player' : 'dm',
        xp: Math.max(0, intOr(args.xp, 0)),
        xpScope: XP_SCOPES.includes(args.xpScope) ? args.xpScope : 'party',
        sessions: normalizeSessions(args.sessions),
        createdAt: nowIso(),
        updatedAt: nowIso(),
        offeredAt: offer ? nowIso() : null,
        respondedAt: null,
        respondedBy: '',
        resolvedAt: ['active', 'offered'].includes(status) ? null : nowIso()
      };
      if (quest.file && worldPathKind(quest.file) !== 'quest') throw new Error(`quest file must be under world/quests/: ${quest.file}`);
      if (offer) {
        const questThread = threadId ? threadById(game, threadId) : thread;
        const present = questThread?.present?.length
          ? questThread.present
          : (questThread?.kind === 'main' ? game.state.party : []);
        const human = activeHumans(game).find((characterId) => quest.knownTo.includes(characterId)
          && present.includes(characterId));
        if (!human) {
          throw new Error('quest offer needs the human player in the current line; for AI, decide with `round open` first, then add the quest as active or declined');
        }
      }
      const shared = args.share ? shareWithHumans(quest) : 0;
      quests.push(quest);
      touchGame(game);
      const progress = questProgress(quest);
      const event = offer ? 'offered' : (status === 'active' ? 'created' : '');
      if (event) pushQuestChatEvent(game, quest, event);
      return toolResult(
        true,
        `quest added: ${id} — ${title} · ${QUEST_CATEGORY_LABELS[quest.category] || '主线'}${threadId ? ` [${threadId}]` : ' [全局]'}${progress.total ? ` · ${progress.total} stages` : ''}${args.share ? ` · 分享给 ${shared} 名人类` : ''}${offer ? ' · 已生成委托卡；玩家尚未回应，不要假定接受或拒绝，结束本轮等待玩家发送' : ''}`,
        { questEvent: !!event }
      );
    }
    if (action === 'update' || action === 'done' || action === 'fail') {
      const id = slugify(args.id || '');
      const q = quests.find((x) => x.id === id);
      if (!q) throw new Error(`quest not found: ${id}`);
      if (thread && q.threadId && q.threadId !== thread.id && args.thread_id === undefined) {
        throw new Error(`quest ${q.id} belongs to another line (${q.threadId}); update it from that line or pass thread_id to move it`);
      }
      const before = {
        status: q.status,
        stages: (q.stages || []).map((stage) => ({ ...stage })),
        knownTo: [...(q.knownTo || [])]
      };
      const events = [];
      for (const key of ['title', 'objective', 'giver', 'reward', 'notes']) {
        if (args[key] !== undefined) q[key] = args[key];
      }
      if (args.file !== undefined) {
        const file = oneLine(args.file, 240);
        if (file && worldPathKind(file) !== 'quest') throw new Error(`quest file must be under world/quests/: ${file}`);
        q.file = file;
      }
      if (args.category !== undefined) {
        const category = normalizeQuestCategory(args.category);
        if (!category) throw new Error('category must be main or side');
        q.category = category;
      }
      if (args.xp !== undefined) q.xp = Math.max(0, intOr(args.xp, 0));
      if (args.xpScope !== undefined) {
        if (!XP_SCOPES.includes(args.xpScope)) throw new Error(`xpScope must be one of ${XP_SCOPES.join('/')}`);
        q.xpScope = args.xpScope;
      }
      if (args.sessions !== undefined) q.sessions = normalizeSessions(args.sessions);
      if (args.stages !== undefined) {
        const previous = new Map(before.stages.map((stage) => [stage.text, stage.status]));
        const targetList = normalizeQuestTargets(args.targets);
        if (args.parallel !== undefined) q.parallel = !!args.parallel;
        if (targetList.length) q.parallel = true;
        q.stages = normalizeQuestStages(args.stages, args.objective ?? q.objective, 'offered', args.targets, q.parallel);
        for (const stage of q.stages) {
          if (previous.has(stage.text)) stage.status = previous.get(stage.text);
        }
        applyQuestStatus(q, q.status);
        const oldTexts = new Set(before.stages.map((stage) => stage.text));
        const added = q.stages.filter((stage) => !oldTexts.has(stage.text)).map((stage) => stage.text);
        if (added.length) events.push({ event: 'stage_added', added });
      }
      let changedStage = null;
      if (args.stage !== undefined) {
        if (args.stage_status === undefined) throw new Error('stage update requires stage_status');
        changedStage = updateQuestStage(q, args.stage, args.stage_status);
      } else if (args.stage_status !== undefined) {
        throw new Error('stage_status requires stage');
      }
      if (args.known_to !== undefined) {
        const ids = characterIdsFrom(game, args.known_to);
        if (ids.length) q.knownTo = ids;
      }
      const shared = args.share ? shareWithHumans(q) : 0;
      if (args.thread_id !== undefined) {
        const nextThreadId = args.thread_id === 'global' ? '' : oneLine(args.thread_id, 80);
        if (nextThreadId && !threadById(game, nextThreadId)) {
          throw new Error(`thread not found: ${nextThreadId}`);
        }
        q.threadId = nextThreadId;
      }
      if (q.status === 'active' && q.stages.length
        && !q.stages.some((stage) => stage.status === 'active' || stage.status === 'pending')) {
        applyQuestStatus(q, q.stages.some((stage) => stage.status === 'failed') ? 'failed' : 'completed');
      }
      if (action === 'done') applyQuestStatus(q, 'completed');
      else if (action === 'fail') applyQuestStatus(q, 'failed');
      else if (args.status !== undefined) applyQuestStatus(q, args.status);
      if (args.stage !== undefined || args.stages !== undefined || args.status !== undefined
        || args.category !== undefined || action === 'done' || action === 'fail') {
        q.mergeConflicts = [];
      }
      if (before.status === 'offered' && q.status !== 'offered') {
        q.respondedAt = nowIso();
        q.respondedBy = activeHumans(game)[0] || game.activeCharacterId || '';
      }
      if (q.status === 'offered' && before.status !== 'offered') {
        q.offeredAt = nowIso();
        q.respondedAt = null;
        q.respondedBy = '';
      }
      const sharedHumans = q.knownTo.filter((characterId) => !before.knownTo.includes(characterId)
        && game.players[characterId]?.controller === 'human');
      if (sharedHumans.length) events.push({ event: 'shared' });
      if (changedStage && (changedStage.status === 'done' || changedStage.status === 'failed')
        && action !== 'done' && action !== 'fail' && args.status === undefined) {
        events.push({
          event: changedStage.status === 'done' ? 'stage_done' : 'stage_failed',
          stage: changedStage
        });
      }
      const finalEvent = lastFinalEvent(before.status, q.status);
      if (finalEvent) events.push({ event: finalEvent });
      q.updatedAt = nowIso();
      for (const entry of events) pushQuestChatEvent(game, q, entry.event, entry);
      touchGame(game);
      const progress = questProgress(q);
      return toolResult(
        true,
        `quest ${q.id}: ${q.status}${q.threadId ? ` [${q.threadId}]` : ' [全局]'}${progress.total ? ` · 进度 ${progress.done}/${progress.total}` : ''}${args.share ? ` · 分享给 ${shared} 名人类` : ''}`,
        { questEvent: events.length > 0 }
      );
    }
    if (action === 'delete') {
      const id = slugify(args.id || '');
      const q = quests.find((x) => x.id === id);
      if (!q) throw new Error(`quest not found: ${id}`);
      if (thread && q.threadId && q.threadId !== thread.id) {
        throw new Error(`quest ${q.id} belongs to another line (${q.threadId}); delete it from that line`);
      }
      game.state.quests = quests.filter((x) => x.id !== id);
      touchGame(game);
      return toolResult(true, `quest deleted: ${id}`);
    }
    throw new Error(`unknown quest action: ${action}`);
  }
