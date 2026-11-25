// Slice: 传讯投递、快照、确认、合并. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/quests-contacts.md
  function linkById(game, id) {
    const key = oneLine(id, 80);
    if (!key) return null;
    return (game.state.links || []).find((link) => link.id === key) || null;
  }

  function contactCharacterName(game, id) {
    return game.characters?.[id]?.name || id || '未知';
  }

  function contactKindLabel(link) {
    return CONTACT_KIND_LABELS[link?.kind] || '传讯';
  }

  function contactFidelityConfidence(fidelity) {
    if (fidelity === 'distorted') return 'likely';
    if (fidelity === 'summary') return 'rumor';
    return 'certain';
  }

  function characterHasContactItem(game, characterId, key) {
    if (!key) return true;
    const ch = game.characters?.[characterId];
    if (!ch) return false;
    const needle = String(key).toLowerCase();
    return (ch.inventory || []).some((item) => (
      String(item.id || '').toLowerCase() === needle
      || String(item.name || '').toLowerCase() === needle
    ));
  }

  function contactDispatchPending(dispatch) {
    return (dispatch?.questSnapshots || []).filter((snapshot) => snapshot.confirmation === 'pending');
  }

  function dispatchQuestSnapshotChat(snapshot) {
    return {
      id: snapshot.id,
      title: snapshot.title,
      status: snapshot.status,
      category: snapshot.category || 'main',
      objective: snapshot.objective,
      giver: snapshot.giver,
      reward: snapshot.reward,
      parallel: !!snapshot.parallel,
      stages: (snapshot.stages || []).map((stage) => ({ text: stage.text, status: stage.status }))
    };
  }

  function pushDispatchChatEvent(game, dispatch, direction) {
    const link = linkById(game, dispatch.linkId);
    const fromName = direction === 'in' && dispatch.anonymous
      ? '匿名'
      : contactCharacterName(game, dispatch.fromCharacterId);
    const toName = contactCharacterName(game, dispatch.toCharacterId);
    const kindLabel = contactKindLabel(link);
    const text = direction === 'out'
      ? `传讯已送出：${fromName} → ${toName}（${kindLabel}）`
      : `收到传讯：${fromName} → ${toName}（${kindLabel}）`;
    const threadId = direction === 'out' ? dispatch.fromThreadId : dispatch.toThreadId;
    const witnesses = direction === 'out' ? dispatch.senderWitnesses : dispatch.recipientWitnesses;
    return pushChat(game, {
      role: 'dispatch',
      author: 'dispatch',
      threadId: threadId || game.state.activeThreadId || 'main',
      witnesses,
      text,
      meta: {
        dispatchId: dispatch.id,
        direction,
        fromCharacterId: direction === 'in' && dispatch.anonymous ? '' : dispatch.fromCharacterId,
        toCharacterId: dispatch.toCharacterId,
        fromName,
        toName,
        anonymous: !!dispatch.anonymous,
        kind: link?.kind || '',
        kindLabel,
        body: dispatch.body,
        sentAt: dispatch.sentAt?.label || '',
        deliveredAt: dispatch.deliveredClock?.label || '',
        privacy: dispatch.privacy,
        fidelity: dispatch.fidelity,
        questSnapshots: (dispatch.questSnapshots || []).map(dispatchQuestSnapshotChat)
      }
    });
  }

  function addContactMemory(game, characterId, text, options) {
    if (!characterId || !game.characters[characterId]) return null;
    if (game.players[characterId]?.controller !== 'ai') return null;
    if (!Array.isArray(game.memories)) game.memories = [];
    const count = game.memories.filter((memory) => memory.characterId === characterId).length;
    if (count >= MAX_MEMORIES_PER_CHARACTER) return null;
    const memory = normalizeMemoryEntry({
      characterId,
      kind: options?.kind || 'summary',
      text: truncate(String(text || ''), MAX_MEMORY_TEXT),
      importance: clamp(intOr(options?.importance, 3), 1, 5),
      confidence: options?.confidence || 'certain',
      source: 'contact',
      session: game.state.session.number,
      createdAt: nowIso()
    }, characterId);
    if (memory) game.memories.push(memory);
    return memory;
  }

  function questSnapshotFromQuest(game, quest) {
    if (!quest) return null;
    const thread = threadById(game, quest.threadId);
    const clock = worldClockSnapshot(thread?.clock || game.state.world);
    let stages = (quest.stages || []).map((stage) => ({ text: stage.text, status: stage.status }));
    if (quest.status === 'completed') {
      stages = stages.map((stage) => ({ ...stage, status: 'done' }));
    } else if (quest.status === 'failed') {
      stages = stages.map((stage) => ({ ...stage, status: stage.status === 'done' ? 'done' : 'failed' }));
    }
    return normalizeDispatchQuest({
      id: uid('snap'),
      questId: quest.id,
      rootId: questRootId(quest),
      title: quest.title,
      objective: quest.objective,
      giver: quest.giver,
      reward: quest.reward,
      category: inferQuestCategory(quest),
      status: quest.status,
      stages,
      parallel: !!quest.parallel,
      xp: quest.xp,
      xpScope: quest.xpScope,
      sessions: quest.sessions,
      snapshotAt: clock,
      sourceThreadId: thread?.id || quest.threadId || '',
      sourceThreadName: thread?.name || quest.threadId || '',
      sourceQuestUpdatedAt: quest.updatedAt || '',
      confirmation: 'pending'
    }, 0);
  }

  function resolveContactTarget(game, dispatch, snapshot) {
    const thread = characterThread(game, dispatch.toCharacterId);
    if (!thread) {
      snapshot.targetQuestId = '';
      return null;
    }
    const target = findQuestByRoot(game, thread.id, snapshot.rootId, { preferVisible: true });
    if (!target) {
      snapshot.targetQuestId = '';
      return null;
    }
    if (target.threadId && !(target.knownTo || []).includes(dispatch.toCharacterId)) {
      snapshot.targetQuestId = '';
      return null;
    }
    snapshot.targetQuestId = target.id;
    return target;
  }

  function addQuestConflict(quest, conflict) {
    const key = `${conflict.stage}|${conflict.left}|${conflict.right}`;
    const existing = (quest.mergeConflicts || []).filter((entry) => (
      `${entry.stage}|${entry.left}|${entry.right}` !== key
    ));
    quest.mergeConflicts = [...existing, conflict].slice(-24);
  }

  function applyQuestSnapshot(game, target, snapshot, options) {
    if (!target || !snapshot) return { ok: false, reason: 'missing target or snapshot' };
    if (target.id !== snapshot.targetQuestId) {
      snapshot.targetQuestId = target.id;
    }
    if (questRootId(target) !== snapshot.rootId) {
      return { ok: false, reason: 'quest rootId mismatch', unmergeable: true };
    }
    if (['offered', 'declined', 'abandoned'].includes(target.status)
      || ['offered', 'declined', 'abandoned'].includes(snapshot.status)) {
      return { ok: false, reason: `quest status ${target.status}/${snapshot.status} needs DM adjudication`, unmergeable: true };
    }
    const dispatch = options?.dispatch;
    const link = dispatch ? linkById(game, dispatch.linkId) : null;
    const sourceThreadName = snapshot.sourceThreadName || snapshot.sourceThreadId || '其他线';
    const fromName = dispatch
      ? (dispatch.anonymous ? '匿名' : contactCharacterName(game, dispatch.fromCharacterId))
      : '传讯';
    const conflicts = [];
    const byText = new Map();
    for (const stage of target.stages || []) {
      if (!stage?.text) continue;
      byText.set(stage.text, { text: stage.text, status: stage.status || 'pending' });
    }
    for (const stage of snapshot.stages || []) {
      if (!stage?.text) continue;
      const entry = byText.get(stage.text);
      if (!entry) {
        byText.set(stage.text, { text: stage.text, status: stage.status || 'pending' });
        continue;
      }
      const merged = mergeStageStatus(entry.status, stage.status || 'pending');
      if (merged.conflict) {
        conflicts.push({
          stage: stage.text,
          kind: 'stage',
          left: entry.status,
          right: stage.status || 'pending',
          from: sourceThreadName,
          source: 'contact',
          dispatchId: dispatch?.id || '',
          snapshotId: snapshot.id
        });
      }
      entry.status = merged.status;
    }
    const stages = [...byText.values()];
    const snapshotTexts = new Set((snapshot.stages || []).map((stage) => stage.text));
    const targetOnlyUnresolved = stages.filter((stage) => (
      ['active', 'pending'].includes(stage.status) && !snapshotTexts.has(stage.text)
    ));
    const terminal = (status) => status === 'completed' || status === 'failed';
    let nextStatus = target.status;
    let statusConflict = null;
    if (target.status === snapshot.status) {
      nextStatus = target.status;
    } else if (terminal(target.status) && snapshot.status === 'active') {
      nextStatus = target.status;
      statusConflict = {
        stage: '任务状态',
        kind: 'status',
        left: target.status,
        right: snapshot.status,
        from: sourceThreadName,
        source: 'contact',
        dispatchId: dispatch?.id || '',
        snapshotId: snapshot.id
      };
    } else if (target.status === 'active' && terminal(snapshot.status)) {
      if (targetOnlyUnresolved.length) {
        nextStatus = 'active';
        statusConflict = {
          stage: '任务状态',
          kind: 'status',
          left: 'active',
          right: snapshot.status,
          note: `本线仍有未完成阶段：${targetOnlyUnresolved.map((stage) => stage.text).join('、')}`,
          from: sourceThreadName,
          source: 'contact',
          dispatchId: dispatch?.id || '',
          snapshotId: snapshot.id
        };
      } else {
        nextStatus = snapshot.status;
      }
    } else if (terminal(target.status) && terminal(snapshot.status)) {
      nextStatus = target.status;
      statusConflict = {
        stage: '任务状态',
        kind: 'status',
        left: target.status,
        right: snapshot.status,
        from: sourceThreadName,
        source: 'contact',
        dispatchId: dispatch?.id || '',
        snapshotId: snapshot.id
      };
    } else {
      nextStatus = target.status;
    }
    if (statusConflict) conflicts.push(statusConflict);
    const targetCategory = inferQuestCategory(target);
    const snapshotCategory = inferQuestCategory(snapshot);
    if (targetCategory !== snapshotCategory) {
      conflicts.push({
        stage: '任务分类',
        kind: 'category',
        left: targetCategory,
        right: snapshotCategory,
        from: sourceThreadName,
        source: 'contact',
        dispatchId: dispatch?.id || '',
        snapshotId: snapshot.id
      });
    }
    target.category = targetCategory;
    target.stages = stages;
    target.status = nextStatus;
    target.pendingMerge = false;
    target.mergeTargetId = '';
    target.parallel = !!(target.parallel || snapshot.parallel
      || stages.filter((stage) => stage.status === 'active').length > 1);
    if (!target.objective && snapshot.objective) target.objective = snapshot.objective;
    if (!target.giver && snapshot.giver) target.giver = snapshot.giver;
    if (!target.reward && snapshot.reward) target.reward = snapshot.reward;
    if (!target.xp) target.xp = snapshot.xp;
    if (!target.xpScope) target.xpScope = snapshot.xpScope || 'party';
    target.sessions = uniqueStrings([...(target.sessions || []), ...(snapshot.sessions || [])], 12, 80);
    if (options?.acceptedBy) {
      target.knownTo = uniqueStrings([...(target.knownTo || []), options.acceptedBy], 80, 80);
    }
    for (const conflict of conflicts) addQuestConflict(target, conflict);
    target.contactMerges = [...(target.contactMerges || []), {
      dispatchId: dispatch?.id || '',
      snapshotId: snapshot.id,
      fromCharacterId: dispatch?.fromCharacterId || '',
      fromName,
      sourceThreadName,
      snapshotAt: snapshot.snapshotAt?.label || '',
      acceptedBy: options?.acceptedBy || '',
      acceptedAt: nowIso(),
      status: nextStatus,
      conflicts: conflicts.length
    }].slice(-20);
    target.updatedAt = nowIso();
    target.resolvedAt = ['active', 'offered'].includes(target.status)
      ? null
      : (target.resolvedAt || target.updatedAt);
    const acceptedName = contactCharacterName(game, options?.acceptedBy || dispatch?.toCharacterId);
    const stageText = stages.map((stage, index) => `${index + 1}.${QUEST_STAGE_LABELS[stage.status] || stage.status} ${stage.text}`).join('；');
    pushQuestChatEvent(game, target, 'contact_merged', {
      merge: {
        contact: true,
        sourceThreadId: snapshot.sourceThreadId,
        sourceThreadName,
        sourceQuestId: snapshot.questId,
        sourceTitle: snapshot.title,
        fromCharacterName: fromName,
        channelLabel: contactKindLabel(link),
        dispatchId: dispatch?.id || '',
        snapshotId: snapshot.id
      }
    });
    const aiIds = uniqueStrings((target.knownTo || []).filter((id) => (
      game.players[id]?.controller === 'ai' && game.characters[id]
    )), 80, 80);
    for (const id of aiIds) {
      addContactMemory(game, id,
        `（传讯确认）${acceptedName} 确认了 ${fromName} 通过${contactKindLabel(link)}传来的完整任务线，系统合并到任务「${target.title}」：${stageText || '无阶段'}。这次更新来自传讯确认，不是分线汇合。`,
        { importance: 4, confidence: 'certain', kind: 'summary' });
    }
    return { ok: true, target, conflicts, status: nextStatus, stages };
  }

  function supersedeOlderContacts(game, dispatch) {
    const roots = new Set((dispatch.questSnapshots || [])
      .filter((snapshot) => snapshot.confirmation === 'pending' && snapshot.targetQuestId)
      .map((snapshot) => snapshot.rootId));
    if (!roots.size) return;
    for (const old of game.state.dispatches || []) {
      if (old.id === dispatch.id || old.toCharacterId !== dispatch.toCharacterId || old.status !== 'delivered') continue;
      let changed = false;
      const titles = [];
      for (const oldSnapshot of old.questSnapshots || []) {
        if (oldSnapshot.confirmation !== 'pending' || !roots.has(oldSnapshot.rootId)) continue;
        oldSnapshot.confirmation = 'superseded';
        oldSnapshot.resolvedAt = nowIso();
        oldSnapshot.note = `superseded by newer contact ${dispatch.id}`;
        titles.push(oldSnapshot.title);
        changed = true;
      }
      if (changed) {
        if (contactDispatchPending(old).length === 0) {
          old.status = 'resolved';
          old.resolvedAt = nowIso();
        }
        old.updatedAt = nowIso();
        const from = dispatch.anonymous ? '匿名' : contactCharacterName(game, dispatch.fromCharacterId);
        addContactMemory(game, old.toCharacterId,
          `（传讯）${from} 发来了更新的任务线；之前待确认的「${titles.join('、')}」已过期，以新传讯为准。`,
          { importance: 3, confidence: 'certain', kind: 'summary' });
      }
    }
  }

  function deliverDispatch(game, dispatch, options) {
    if (!dispatch || !['queued', 'waiting'].includes(dispatch.status)) return null;
    const toThread = characterThread(game, dispatch.toCharacterId);
    if (!toThread) {
      dispatch.status = 'waiting';
      dispatch.updatedAt = nowIso();
      return { waiting: true };
    }
    if (dispatch.rendezvousThreadId && dispatch.rendezvousThreadId !== toThread.id) {
      dispatch.status = 'waiting';
      dispatch.updatedAt = nowIso();
      return { waiting: true };
    }
    if (clockToAbsolute(toThread.clock) < clockToAbsolute(dispatch.deliverAt)) {
      return null;
    }
    const link = linkById(game, dispatch.linkId);
    if (link && link.status !== 'open') {
      dispatch.status = 'blocked';
      dispatch.notes = truncate(`${dispatch.notes ? `${dispatch.notes}\n` : ''}${nowIso()} 送达时通道 ${link.status}`, 1200);
      dispatch.updatedAt = nowIso();
      touchGame(game);
      return { blocked: true };
    }
    dispatch.toThreadId = toThread.id;
    dispatch.deliveredAt = nowIso();
    dispatch.deliveredClock = worldClockSnapshot(toThread.clock);
    dispatch.recipientWitnesses = dispatch.privacy === 'private'
      ? [dispatch.toCharacterId]
      : uniqueStrings(toThread.present, 24, 80);
    let pending = 0;
    for (const snapshot of dispatch.questSnapshots || []) {
      if (snapshot.confirmation !== 'pending') continue;
      const target = resolveContactTarget(game, dispatch, snapshot);
      if (!target) {
        snapshot.confirmation = 'unmatched';
        snapshot.resolvedAt = nowIso();
        snapshot.note = 'no matching quest branch in the recipient line';
        continue;
      }
      pending += 1;
    }
    dispatch.status = pending > 0 ? 'delivered' : 'resolved';
    if (!pending) dispatch.resolvedAt = nowIso();
    if (pending > 0) supersedeOlderContacts(game, dispatch);
    dispatch.stale = (dispatch.questSnapshots || []).some((snapshot) => {
      const source = (game.state.quests || []).find((quest) => quest.id === snapshot.questId);
      return !!(source && snapshot.sourceQuestUpdatedAt && source.updatedAt !== snapshot.sourceQuestUpdatedAt);
    });
    dispatch.updatedAt = nowIso();
    pushDispatchChatEvent(game, dispatch, 'in');
    const fromLabel = dispatch.anonymous ? '匿名' : contactCharacterName(game, dispatch.fromCharacterId);
    const questLine = (dispatch.questSnapshots || []).length
      ? `；附任务线：${dispatch.questSnapshots.map((snapshot) => `${snapshot.title}【${QUEST_CATEGORY_LABELS[inferQuestCategory(snapshot)] || '主线'}】（${QUEST_STATUS_LABELS[snapshot.status] || snapshot.status}）`).join('、')}`
      : '';
    const pendingLine = pending
      ? '；其中任务线等待我确认是否更新'
      : '';
    addContactMemory(game, dispatch.toCharacterId,
      `（传讯）${fromLabel} 通过${contactKindLabel(link)}传来：${dispatch.body || '（没有正文）'}${questLine}${pendingLine}。`,
      {
        importance: pending ? 4 : 3,
        confidence: contactFidelityConfidence(dispatch.fidelity),
        kind: pending ? 'summary' : 'observation'
      });
    touchGame(game);
    return { delivered: true, pending };
  }

  function deliverDueDispatches(game, options) {
    const delivered = [];
    for (const dispatch of game.state.dispatches || []) {
      if (!dispatch || !['queued', 'waiting'].includes(dispatch.status)) continue;
      if (options?.threadId) {
        const targetThread = characterThread(game, dispatch.toCharacterId);
        if (!targetThread || targetThread.id !== options.threadId) continue;
      }
      const result = deliverDispatch(game, dispatch, options);
      if (result?.delivered) delivered.push({ dispatch, ...result });
    }
    if (delivered.length) touchGame(game);
    return delivered;
  }

  function trimDispatches(game) {
    const list = game.state.dispatches || [];
    if (list.length <= MAX_DISPATCHES) return;
    const keep = [];
    const removable = list.filter((dispatch) => (
      dispatch.status !== 'queued'
      && dispatch.status !== 'waiting'
      && (!dispatch.questSnapshots || contactDispatchPending(dispatch).length === 0)
    ));
    const drop = new Set(removable.slice(0, Math.max(0, list.length - MAX_DISPATCHES)).map((dispatch) => dispatch.id));
    for (const dispatch of list) {
      if (!drop.has(dispatch.id)) keep.push(dispatch);
    }
    game.state.dispatches = keep;
  }

  function contactLinkSummary(game, link) {
    if (!link) return '';
    const arrow = link.direction === 'both' ? '↔' : '→';
    const timing = link.mode === 'instant' ? '即时' : link.mode === 'rendezvous' ? '等收件人' : `延迟 ${link.delayMinutes} 分钟`;
    return `${link.id} [${link.status}] ${contactCharacterName(game, link.a)} ${arrow} ${contactCharacterName(game, link.b)} · ${contactKindLabel(link)} · ${timing} · ${link.privacy}${link.conditions ? ` · ${link.conditions}` : ''}${link.notes ? ` · 备注：${link.notes}` : ''}`;
  }

  function contactDispatchSummary(game, dispatch) {
    const from = dispatch.anonymous
      ? `匿名（真实：${contactCharacterName(game, dispatch.fromCharacterId)}）`
      : contactCharacterName(game, dispatch.fromCharacterId);
    const quests = (dispatch.questSnapshots || []).map((snapshot) => (
      `${snapshot.title}[${snapshot.confirmation}${snapshot.targetQuestId ? `→${snapshot.targetQuestId}` : ''}]`
    )).join('、');
    return `${dispatch.id} [${dispatch.status}${dispatch.stale ? '/stale' : ''}] ${from} → ${contactCharacterName(game, dispatch.toCharacterId)} · ${dispatch.sentAt?.label || ''}${quests ? ` · 任务：${quests}` : ''}${dispatch.body ? ` · ${truncate(dispatch.body.replace(/\s+/g, ' '), 160)}` : ''}`;
  }
