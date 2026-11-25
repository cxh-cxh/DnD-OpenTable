// Slice: 任务分支、自动合并、跨线移动. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/quests-contacts.md
  function questRootId(quest) {
    return oneLine(quest?.rootId, 80) || oneLine(quest?.id, 80);
  }

  function findQuestByRoot(game, threadId, rootId, options) {
    const key = oneLine(rootId, 80);
    if (!key) return null;
    const matches = (game.state.quests || []).filter((quest) => quest.threadId === threadId && questRootId(quest) === key);
    if (!matches.length) return null;
    if (options?.preferVisible) {
      return matches.find((quest) => !quest.pendingMerge && questKnownToHuman(game, quest))
        || matches.find((quest) => !quest.pendingMerge)
        || matches[0];
    }
    return matches[0];
  }

  function uniqueQuestCopyId(game, rootId, threadId) {
    const base = (slugify(`${rootId}-${threadId || 'line'}`) || 'quest-branch').slice(0, 80);
    let id = base;
    let n = 2;
    while ((game.state.quests || []).some((quest) => quest.id === id)) {
      const suffix = `-${n++}`;
      id = `${base.slice(0, 80 - suffix.length)}${suffix}`;
    }
    return id;
  }

  function questKnownToHuman(game, quest) {
    const humans = activeHumans(game);
    return (quest?.knownTo || []).some((id) => humans.includes(id));
  }

  function mergeStageStatus(left, right) {
    if (left === right) return { status: left, conflict: false };
    const statuses = new Set([left, right]);
    if (statuses.has('done') && statuses.has('failed')) return { status: left, conflict: true };
    if (statuses.has('done')) return { status: 'done', conflict: false };
    if (statuses.has('failed')) return { status: 'failed', conflict: false };
    if (statuses.has('active')) return { status: 'active', conflict: false };
    return { status: left || right || 'pending', conflict: false };
  }

  function mergeQuestStatus(left, right) {
    if (left === right) return left;
    const statuses = new Set([left, right]);
    if (statuses.has('active')) return 'active';
    if (statuses.has('completed')) return 'completed';
    if (statuses.has('failed')) return 'failed';
    if (statuses.has('offered')) return 'offered';
    if (statuses.has('declined')) return 'declined';
    return left || right || 'active';
  }

  function forkQuestForLine(game, quest, targetThreadId, knownTo, sourceThreadId) {
    const rootId = questRootId(quest);
    const copy = deepClone(quest);
    copy.id = uniqueQuestCopyId(game, rootId, targetThreadId);
    copy.rootId = rootId;
    copy.threadId = targetThreadId;
    copy.knownTo = uniqueStrings(knownTo, 80, 80);
    copy.forkedAt = nowIso();
    copy.forkedFrom = sourceThreadId;
    copy.pendingMerge = false;
    copy.mergeTargetId = '';
    copy.mergeConflicts = [];
    copy.mergedFrom = [];
    copy.updatedAt = copy.forkedAt;
    game.state.quests.push(copy);
    return copy;
  }

  function addQuestMergeMemory(game, quest, options) {
    if (!quest) return;
    const sourceThreadId = options?.sourceThreadId || '';
    const sourceName = threadById(game, sourceThreadId)?.name || sourceThreadId || '其他线';
    const stages = (quest.stages || [])
      .map((stage, index) => `${index + 1}.${QUEST_STAGE_LABELS[stage.status] || stage.status} ${stage.text}`)
      .join('；');
    const text = truncate(
      options?.newQuest
        ? `（系统同步）分线汇合（来源：${sourceName}）后，新任务「${quest.title}」加入队伍共享任务列表：${stages || '无阶段'}。这次更新来自系统合并，不是我在场景里听到的对话。`
        : `（系统同步）分线汇合（来源：${sourceName}）后，任务「${quest.title}」由系统自动合并为队伍共享状态：${stages || '无阶段'}。这次更新来自系统合并，不是我在场景里听到的对话。`,
      800
    );
    const aiIds = uniqueStrings((quest.knownTo || []).filter((id) => (
      game.players[id]?.controller === 'ai' && game.characters[id]
    )), 80, 80);
    if (!aiIds.length) return;
    if (!Array.isArray(game.memories)) game.memories = [];
    for (const id of aiIds) {
      const count = game.memories.filter((memory) => memory.characterId === id).length;
      if (count >= MAX_MEMORIES_PER_CHARACTER) continue;
      const memory = normalizeMemoryEntry({
        characterId: id,
        kind: 'summary',
        text,
        importance: 4,
        confidence: 'certain',
        source: 'system',
        session: game.state.session.number,
        createdAt: nowIso()
      }, id);
      if (memory) game.memories.push(memory);
    }
  }

  function mergeQuestBranches(game, target, source, options) {
    if (!target || !source || target.id === source.id) return null;
    const sourceThreadId = options?.sourceThreadId || source.forkedFrom || source.threadId || '';
    const sourceThread = threadById(game, sourceThreadId);
    const byText = new Map();
    const conflicts = [];
    const targetActive = (target.stages || []).filter((stage) => stage.status === 'active').map((stage) => stage.text);
    const sourceActive = (source.stages || []).filter((stage) => stage.status === 'active').map((stage) => stage.text);
    const sameActive = targetActive.length === sourceActive.length
      && targetActive.every((text) => sourceActive.includes(text));
    if (targetActive.length && sourceActive.length && !sameActive) {
      conflicts.push({
        stage: '后续子目标',
        kind: 'next',
        left: targetActive.join('、'),
        right: sourceActive.join('、'),
        from: sourceThreadId
      });
    }
    const addStage = (stage) => {
      if (!stage?.text) return;
      const entry = byText.get(stage.text);
      if (!entry) {
        byText.set(stage.text, { text: stage.text, status: stage.status || 'pending' });
        return;
      }
      const left = entry.status;
      const merged = mergeStageStatus(left, stage.status || 'pending');
      entry.status = merged.status;
      if (merged.conflict) {
        conflicts.push({
          stage: stage.text,
          kind: 'stage',
          left,
          right: stage.status || 'pending',
          from: sourceThreadId
        });
      }
    };
    for (const stage of target.stages || []) addStage(stage);
    for (const stage of source.stages || []) addStage(stage);
    target.stages = [...byText.values()];
    const statusBefore = target.status;
    if (statusBefore !== source.status
      && ['completed', 'failed'].includes(statusBefore)
      && ['completed', 'failed'].includes(source.status)) {
      conflicts.push({ stage: '任务状态', kind: 'status', left: statusBefore, right: source.status, from: sourceThreadId });
    }
    const targetCategory = inferQuestCategory(target);
    const sourceCategory = inferQuestCategory(source);
    if (targetCategory !== sourceCategory) {
      conflicts.push({ stage: '任务分类', kind: 'category', left: targetCategory, right: sourceCategory, from: sourceThreadId });
    }
    target.category = targetCategory;
    target.status = mergeQuestStatus(target.status, source.status);
    target.knownTo = uniqueStrings([...(target.knownTo || []), ...(source.knownTo || [])], 80, 80);
    target.parallel = !!(target.parallel || source.parallel
      || target.stages.filter((stage) => stage.status === 'active').length > 1);
    if (!target.objective && source.objective) target.objective = source.objective;
    if (!target.giver && source.giver) target.giver = source.giver;
    if (!target.reward && source.reward) target.reward = source.reward;
    if (!target.notes && source.notes) target.notes = source.notes;
    // Quest XP: keep the target's reward when both branches define one; flag the
    // divergence for DM review. Sessions union; xpScope keeps the target value.
    if (target.xp && source.xp && intOr(target.xp, 0) !== intOr(source.xp, 0)) {
      conflicts.push({
        stage: '任务奖励',
        kind: 'reward',
        left: String(intOr(target.xp, 0)),
        right: String(intOr(source.xp, 0)),
        from: sourceThreadId
      });
    }
    target.xp = target.xp || source.xp;
    target.xpScope = target.xpScope || source.xpScope || 'party';
    target.sessions = uniqueStrings([...(target.sessions || []), ...(source.sessions || [])], 12, 80);
    target.rootId = questRootId(target);
    target.mergedFrom = uniqueStrings([...(target.mergedFrom || []), source.id], 24, 160);
    const conflictKeys = new Set();
    target.mergeConflicts = [...(target.mergeConflicts || []), ...conflicts].filter((conflict) => {
      const key = `${conflict.stage}|${conflict.left}|${conflict.right}`;
      if (conflictKeys.has(key)) return false;
      conflictKeys.add(key);
      return true;
    });
    target.pendingMerge = false;
    target.mergeTargetId = '';
    target.updatedAt = nowIso();
    target.resolvedAt = ['active', 'offered'].includes(target.status)
      ? null
      : (target.resolvedAt || target.updatedAt);
    game.state.quests = (game.state.quests || []).filter((quest) => quest.id !== source.id);
    for (const quest of game.state.quests) {
      if (quest.mergeTargetId === source.id) quest.mergeTargetId = target.id;
    }
    addQuestMergeMemory(game, target, { sourceThreadId });
    pushQuestChatEvent(game, target, 'merged', {
      merge: {
        sourceThreadId,
        sourceThreadName: sourceThread?.name || sourceThreadId,
        sourceQuestId: source.id,
        sourceTitle: source.title
      }
    });
    return { target, source, conflicts, sourceThreadId };
  }

  function autoMergePendingQuests(game) {
    for (const quest of [...(game.state.quests || [])]) {
      if (!quest.pendingMerge) continue;
      let target = (game.state.quests || []).find((entry) => entry.id === quest.mergeTargetId && entry.id !== quest.id);
      if (!target) target = findQuestByRoot(game, quest.threadId, questRootId(quest), { preferVisible: true });
      if (!target || target.id === quest.id || questRootId(target) !== questRootId(quest)) {
        quest.pendingMerge = false;
        quest.mergeTargetId = '';
        continue;
      }
      target.knownTo = uniqueStrings([...(target.knownTo || []), ...(threadById(game, target.threadId)?.present || [])], 80, 80);
      mergeQuestBranches(game, target, quest, { sourceThreadId: quest.forkedFrom || quest.threadId });
    }
  }

  function moveQuestsForCharacters(game, characterIds, fromThreadId, toThreadId, options) {
    const moved = new Set(characterIds);
    const notes = [];
    const targetThread = threadById(game, toThreadId);
    const targetPresent = targetThread?.present || [];
    for (const quest of [...(game.state.quests || [])]) {
      if (quest.threadId !== fromThreadId || !quest.threadId) continue;
      const knownTo = Array.isArray(quest.knownTo) ? quest.knownTo : [];
      if (!knownTo.length) continue;
      const movingKnown = knownTo.filter((id) => moved.has(id));
      if (!movingKnown.length) continue;
      const remainingKnown = knownTo.filter((id) => !moved.has(id));
      const rootId = questRootId(quest);
      const targetQuest = findQuestByRoot(game, toThreadId, rootId, { preferVisible: true });
      if (!remainingKnown.length) {
        quest.rootId = rootId;
        if (targetQuest) {
          targetQuest.knownTo = uniqueStrings([...(targetQuest.knownTo || []), ...targetPresent, ...movingKnown], 80, 80);
          const report = mergeQuestBranches(game, targetQuest, quest, { sourceThreadId: fromThreadId });
          if (report) {
            notes.push(`任务同步：${report.target.title}（${report.target.id}）${report.conflicts.length ? `；${report.conflicts.length} 处剧情冲突待 DM 裁决` : '；分支已合并'}`);
          }
        } else {
          quest.threadId = toThreadId;
          quest.knownTo = uniqueStrings([...(quest.knownTo || []), ...targetPresent, ...movingKnown], 80, 80);
          quest.updatedAt = nowIso();
          if (options?.notify) {
            addQuestMergeMemory(game, quest, { sourceThreadId: fromThreadId, newQuest: true });
            pushQuestChatEvent(game, quest, 'merged', {
              merge: {
                newQuest: true,
                sourceThreadId: fromThreadId,
                sourceThreadName: threadById(game, fromThreadId)?.name || fromThreadId,
                sourceQuestId: quest.id,
                sourceTitle: quest.title
              }
            });
            notes.push(`任务同步：新增共享任务 ${quest.title}（${quest.id}）`);
          }
        }
        continue;
      }
      if (quest.status !== 'active') continue;
      quest.rootId = rootId;
      if (targetQuest) continue;
      quest.knownTo = uniqueStrings(remainingKnown, 80, 80);
      quest.updatedAt = nowIso();
      const copy = forkQuestForLine(game, quest, toThreadId, movingKnown, fromThreadId);
      notes.push(`任务分支：${copy.title}（${copy.id}）`);
    }
    return notes;
  }
