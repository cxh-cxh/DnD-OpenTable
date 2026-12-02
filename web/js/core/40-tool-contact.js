// Slice: toolContact. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/quests-contacts.md
  function toolContact(game, args) {
    const action = String(args.action || 'list');
    const thread = activeThread(game);
    if (action === 'link') {
      const existing = args.link_id ? linkById(game, args.link_id) : null;
      if (args.link_id && !existing) throw new Error(`link not found: ${args.link_id}`);
      if (existing) {
        if (args.status !== undefined) {
          existing.status = CONTACT_STATUSES.includes(args.status) ? args.status : existing.status;
        }
        if (args.conditions !== undefined) existing.conditions = truncate(String(args.conditions), 800);
        if (args.notes !== undefined) existing.notes = truncate(String(args.notes), 1200);
        if (args.delay_minutes !== undefined) existing.delayMinutes = clamp(intOr(args.delay_minutes, existing.delayMinutes), 0, 10080);
        existing.updatedAt = nowIso();
        touchGame(game);
        return toolResult(true, `link updated: ${contactLinkSummary(game, existing)}`);
      }
      const fromId = oneLine(args.from_character_id, 80)
        || activeHumans(game)[0]
        || game.activeCharacterId;
      const toId = oneLine(args.to_character_id, 80);
      if (!fromId || !game.characters[fromId]) throw new Error('from_character_id is required and must be a character');
      if (!toId || !game.characters[toId]) throw new Error('to_character_id is required and must be a character');
      if (fromId === toId) throw new Error('a contact link needs two different characters');
      if ((game.state.links || []).length >= MAX_LINKS) throw new Error(`too many contact links (max ${MAX_LINKS})`);
      const link = normalizeLink({
        id: uid('lnk'),
        a: fromId,
        b: toId,
        kind: args.kind,
        direction: args.direction || defaultContactDirection(args.kind),
        mode: args.mode,
        delay_minutes: args.delay_minutes,
        privacy: args.privacy,
        fidelity: args.fidelity,
        receipt: args.receipt,
        conditions: args.conditions,
        requires_item_a: args.requires_item_a,
        requires_item_b: args.requires_item_b,
        status: args.status || 'open',
        notes: args.notes,
        createdAt: nowIso(),
        updatedAt: nowIso()
      }, (game.state.links || []).length);
      if (!link) throw new Error('could not create contact link');
      game.state.links.push(link);
      touchGame(game);
      return toolResult(true, `link created: ${contactLinkSummary(game, link)}`);
    }

    if (action === 'send') {
      let link = args.link_id ? linkById(game, args.link_id) : null;
      if (args.link_id && !link) throw new Error(`link not found: ${args.link_id}`);
      let newLink = false;
      let fromId = oneLine(args.from_character_id, 80);
      let toId = oneLine(args.to_character_id, 80);
      if (link) {
        if (!fromId) {
          fromId = thread?.present?.includes(link.b) && !thread?.present?.includes(link.a)
            ? link.b
            : link.a;
        }
        toId = toId || (fromId === link.a ? link.b : link.a);
        const matchesForward = fromId === link.a && toId === link.b;
        const matchesBackward = fromId === link.b && toId === link.a;
        if (!matchesForward && !matchesBackward) {
          throw new Error('from/to do not match this contact link');
        }
        if (link.direction === 'one_way' && !matchesForward) {
          throw new Error('this contact link is one-way and cannot send in that direction');
        }
      } else {
        fromId = fromId || activeHumans(game)[0] || game.activeCharacterId;
        if (!toId) throw new Error('to_character_id is required, or pass link_id');
        if (!args.kind) throw new Error('contact send without link_id requires kind (courier/signal/telepathy/device/rendezvous/rumor)');
        if (!args.mode) throw new Error('contact send without link_id requires mode (instant/travel/rendezvous)');
        if (!fromId || !game.characters[fromId]) throw new Error('from_character_id is required and must be a character');
        if (!game.characters[toId]) throw new Error('to_character_id must be a character');
        if (fromId === toId) throw new Error('a contact needs two different characters');
        if ((game.state.links || []).length >= MAX_LINKS) throw new Error(`too many contact links (max ${MAX_LINKS})`);
        link = normalizeLink({
          id: uid('lnk'),
          a: fromId,
          b: toId,
          kind: args.kind,
          direction: args.direction || defaultContactDirection(args.kind),
          mode: args.mode,
          delay_minutes: args.delay_minutes,
          privacy: args.privacy,
          fidelity: args.fidelity,
          receipt: args.receipt,
          conditions: args.conditions,
          requires_item_a: args.requires_item_a,
          requires_item_b: args.requires_item_b,
          status: 'open',
          notes: args.notes,
          createdAt: nowIso(),
          updatedAt: nowIso()
        }, (game.state.links || []).length);
        if (!link) throw new Error('could not create contact link');
        newLink = true;
      }
      if (link.status !== 'open') throw new Error(`contact link is ${link.status}`);
      if ((game.state.dispatches || []).length >= MAX_DISPATCHES) {
        trimDispatches(game);
        if ((game.state.dispatches || []).length >= MAX_DISPATCHES) {
          throw new Error(`too many stored dispatches (max ${MAX_DISPATCHES}); resolve or let old ones archive`);
        }
      }
      const fromThread = characterThread(game, fromId);
      const toThread = characterThread(game, toId);
      if (!fromThread) throw new Error(`${contactCharacterName(game, fromId)} is not in any open line`);
      if (!toThread) throw new Error(`${contactCharacterName(game, toId)} is not in any open line`);
      if (fromThread.id === toThread.id) {
        throw new Error('both characters are in the same line; use normal chat instead of contact');
      }
      if (thread && fromThread.id !== thread.id) {
        throw new Error(`${contactCharacterName(game, fromId)} is not in the current line (${thread.name})`);
      }
      if (link.requiresItemA && !characterHasContactItem(game, link.a, link.requiresItemA)) {
        throw new Error(`contact link requires item on ${contactCharacterName(game, link.a)}: ${link.requiresItemA}`);
      }
      if (link.requiresItemB && !characterHasContactItem(game, link.b, link.requiresItemB)) {
        throw new Error(`contact link requires item on ${contactCharacterName(game, link.b)}: ${link.requiresItemB}`);
      }
      const requested = Array.isArray(args.quest_ids)
        ? args.quest_ids
        : String(args.quest_ids || '').split(',');
      const questIds = uniqueStrings(requested.map((id) => slugify(String(id || ''))), MAX_DISPATCH_QUESTS + 1, 80);
      if (questIds.length > MAX_DISPATCH_QUESTS) {
        throw new Error(`one contact can carry at most ${MAX_DISPATCH_QUESTS} quest lines`);
      }
      const snapshots = [];
      for (const questId of questIds) {
        const quest = (game.state.quests || []).find((entry) => entry.id === questId);
        if (!quest) throw new Error(`quest not found: ${questId}`);
        if (!quest.threadId) {
          throw new Error(`quest ${quest.id} is global and already shared; mention it in text instead of attaching a snapshot`);
        }
        if (!['active', 'completed', 'failed'].includes(quest.status)) {
          throw new Error(`quest ${quest.id} is ${quest.status}; only active/completed/failed task lines can be attached`);
        }
        if (quest.threadId !== fromThread.id) {
          throw new Error(`quest ${quest.id} belongs to another line (${quest.threadId}); only the sender's current-line quest can be shared`);
        }
        if ((quest.stages || []).length > 32) {
          throw new Error(`quest ${quest.id} has more than 32 stages; split it before sharing a complete task line`);
        }
        if (!(quest.knownTo || []).includes(fromId)) {
          throw new Error(`${contactCharacterName(game, fromId)} does not know quest ${quest.id}`);
        }
        const snapshot = questSnapshotFromQuest(game, quest);
        if (!snapshot) throw new Error(`could not snapshot quest ${quest.id}`);
        snapshots.push(snapshot);
      }
      const body = truncate(String(args.body ?? args.text ?? '').trim(), MAX_DISPATCH_BODY);
      if (!body && !snapshots.length) throw new Error('contact send needs body/text or quest_ids');
      if (newLink) game.state.links.push(link);
      const dispatchId = uid('dsp');
      const baseAbs = Math.max(clockToAbsolute(fromThread.clock), clockToAbsolute(toThread.clock));
      const delay = link.mode === 'instant' ? 0 : Math.max(0, link.delayMinutes);
      const deliverAt = absoluteToClock(baseAbs + delay);
      const sentAt = worldClockSnapshot(fromThread.clock);
      const dispatch = normalizeDispatch({
        id: dispatchId,
        linkId: link.id,
        fromCharacterId: fromId,
        toCharacterId: toId,
        fromThreadId: fromThread.id,
        toThreadId: toThread.id,
        rendezvousThreadId: link.mode === 'rendezvous' ? toThread.id : '',
        body,
        questSnapshots: snapshots,
        status: 'queued',
        sentAt,
        deliverAt,
        sentCycle: Math.max(0, intOr(game.state.cycleNumber, 0)),
        senderWitnesses: link.privacy === 'private' ? [fromId] : uniqueStrings(fromThread.present, 24, 80),
        anonymous: !!args.anonymous,
        trueSender: fromId,
        fidelity: link.fidelity,
        privacy: link.privacy,
        notes: args.notes,
        createdAt: nowIso(),
        updatedAt: nowIso()
      }, (game.state.dispatches || []).length);
      if (!dispatch) throw new Error('could not create dispatch');
      if (!Array.isArray(game.state.dispatches)) game.state.dispatches = [];
      game.state.dispatches.push(dispatch);
      trimDispatches(game);
      pushDispatchChatEvent(game, dispatch, 'out');
      const questLine = snapshots.length
        ? `；附完整任务线：${snapshots.map((snapshot) => snapshot.title).join('、')}`
        : '';
      addContactMemory(game, fromId,
        `（传讯）我通过${contactKindLabel(link)}向${contactCharacterName(game, toId)}传讯：${body || '（没有正文）'}${questLine}。`,
        { importance: snapshots.length ? 4 : 3, confidence: contactFidelityConfidence(link.fidelity), kind: 'summary' });
      const delivered = deliverDispatch(game, dispatch);
      touchGame(game);
      const timing = link.mode === 'instant'
        ? '即时'
        : link.mode === 'rendezvous'
          ? '等收件人到达'
          : `延迟 ${link.delayMinutes} 分钟`;
      const stateText = delivered?.delivered
        ? '已送达'
        : delivered?.blocked
          ? '通道在送达时封闭，未送达'
          : delivered?.waiting
            ? '等待收件人所在线'
            : `预计 ${dispatch.deliverAt?.label || ''} 送达`;
      const unmatched = snapshots.length > 0
        && dispatch.questSnapshots.every((snapshot) => snapshot.confirmation === 'unmatched');
      return toolResult(true,
        `contact sent ${dispatch.id} · ${contactCharacterName(game, fromId)} → ${contactCharacterName(game, toId)} · ${contactKindLabel(link)} · ${timing} · ${stateText} · link ${link.id}`
        + (snapshots.length ? `\n任务线：${snapshots.map((snapshot) => `${snapshot.title}【${QUEST_CATEGORY_LABELS[inferQuestCategory(snapshot)] || '主线'}】（${snapshot.status}，${snapshot.stages.length} 阶段）`).join('、')}。收件人必须在自己的线确认后，才能用 contact resolve 执行合并；不要替收件人更新。` : '')
        + (unmatched ? '\n收件线没有匹配的任务分支；任务线只展示，不会自动创建。' : ''));
    }

    if (action === 'resolve') {
      const dispatch = (game.state.dispatches || []).find((entry) => entry.id === oneLine(args.dispatch_id, 80));
      if (!dispatch) throw new Error(`dispatch not found: ${args.dispatch_id || ''}`);
      if (dispatch.status !== 'delivered') {
        throw new Error(`dispatch ${dispatch.id} is ${dispatch.status}; confirm it only after delivery`);
      }
      const decision = String(args.decision || '').toLowerCase();
      if (!['accept', 'decline'].includes(decision)) throw new Error('decision must be accept or decline');
      const requestedIds = uniqueStrings(Array.isArray(args.snapshot_ids) ? args.snapshot_ids : [], 24, 80);
      let targets = requestedIds.length
        ? dispatch.questSnapshots.filter((snapshot) => requestedIds.includes(snapshot.id))
        : dispatch.questSnapshots.filter((snapshot) => snapshot.confirmation === 'pending');
      if (!targets.length) throw new Error('no pending quest snapshots to resolve');
      const acceptedBy = oneLine(args.character_id, 80) || dispatch.toCharacterId;
      if (!game.characters[acceptedBy]) throw new Error(`character not found: ${acceptedBy}`);
      const recipientThread = characterThread(game, dispatch.toCharacterId);
      if (!recipientThread) throw new Error('recipient is not in an open line');
      if (!recipientThread.present.includes(acceptedBy)) {
        throw new Error(`${contactCharacterName(game, acceptedBy)} is not in the recipient line`);
      }
      const reports = [];
      for (const snapshot of targets) {
        if (snapshot.confirmation !== 'pending') {
          reports.push(`${snapshot.title}: already ${snapshot.confirmation}`);
          continue;
        }
        const target = resolveContactTarget(game, dispatch, snapshot);
        if (!target) {
          snapshot.confirmation = 'unmatched';
          snapshot.resolvedAt = nowIso();
          snapshot.resolvedBy = acceptedBy;
          snapshot.note = 'no matching quest branch in the recipient line; contact does not auto-adopt';
          addContactMemory(game, acceptedBy,
            `（传讯）我收到了任务线「${snapshot.title}」，但本线没有对应任务分支；系统没有自动创建任务。`,
            { importance: 3, confidence: contactFidelityConfidence(dispatch.fidelity), kind: 'summary' });
          reports.push(`${snapshot.title}: unmatched（没有本线分支，未自动创建）`);
          continue;
        }
        if (decision === 'decline') {
          snapshot.confirmation = 'declined';
          snapshot.resolvedAt = nowIso();
          snapshot.resolvedBy = acceptedBy;
          if (args.note) snapshot.note = truncate(String(args.note), 600);
          const link = linkById(game, dispatch.linkId);
          const from = dispatch.anonymous ? '匿名' : contactCharacterName(game, dispatch.fromCharacterId);
          addContactMemory(game, acceptedBy,
            `（传讯）我暂不更新 ${from} 通过${contactKindLabel(link)}传来的任务线「${snapshot.title}」；本线任务保持不变。`,
            { importance: 3, confidence: contactFidelityConfidence(dispatch.fidelity), kind: 'summary' });
          reports.push(`${snapshot.title}: declined（任务未改变）`);
          continue;
        }
        const report = applyQuestSnapshot(game, target, snapshot, { dispatch, acceptedBy });
        if (!report.ok) {
          snapshot.confirmation = 'unmatched';
          snapshot.resolvedAt = nowIso();
          snapshot.resolvedBy = acceptedBy;
          snapshot.note = report.reason || 'not mergeable';
          reports.push(`${snapshot.title}: not merged（${report.reason || 'not mergeable'}）`);
          continue;
        }
        snapshot.confirmation = 'accepted';
        snapshot.resolvedAt = nowIso();
        snapshot.resolvedBy = acceptedBy;
        snapshot.conflicts = report.conflicts || [];
        reports.push(`${snapshot.title}: merged → ${report.status}${report.conflicts.length ? `；${report.conflicts.length} 处冲突待裁决` : ''}`);
      }
      if (contactDispatchPending(dispatch).length === 0) {
        dispatch.status = 'resolved';
        dispatch.resolvedAt = nowIso();
      }
      dispatch.updatedAt = nowIso();
      touchGame(game);
      return toolResult(true, reports.join('\n'));
    }

    if (action === 'close') {
      const link = linkById(game, args.link_id || '');
      if (!link) throw new Error(`link not found: ${args.link_id || ''}`);
      link.status = 'closed';
      link.updatedAt = nowIso();
      touchGame(game);
      return toolResult(true, `link closed: ${contactLinkSummary(game, link)}`);
    }

    if (action === 'list') {
      const links = (game.state.links || [])
        .filter((link) => !args.link_id || link.id === oneLine(args.link_id, 80))
        .map((link) => contactLinkSummary(game, link));
      const dispatches = (game.state.dispatches || [])
        .filter((dispatch) => !args.dispatch_id || dispatch.id === oneLine(args.dispatch_id, 80))
        .filter((dispatch) => !args.link_id || dispatch.linkId === oneLine(args.link_id, 80))
        .slice(-20)
        .map((dispatch) => contactDispatchSummary(game, dispatch));
      return toolResult(true, [
        links.length ? `## 通道\n${links.join('\n')}` : '## 通道\n（无）',
        dispatches.length ? `## 传讯\n${dispatches.join('\n')}` : '## 传讯\n（无）'
      ].join('\n\n'));
    }

    throw new Error(`unknown contact action: ${action}`);
  }
