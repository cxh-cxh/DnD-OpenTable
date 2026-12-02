// Slice: bookStart. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/reading.md
  function bookStart(game, args, ctx) {
    const book = bookById(game, args.book_id);
    if (!book) throw new Error(`book not found: ${args.book_id}`);
    const thread = activeThread(game);
    if (!thread) throw new Error('no active line to start reading in');
    const present = new Set(thread.present || []);
    let requested = uniqueStrings([
      ...(Array.isArray(args.character_ids) ? args.character_ids : []),
      ...(args.character_id ? [args.character_id] : [])
    ], 24, 80);
    if (!requested.length && args.all_present) requested = [...present];
    if (!requested.length) throw new Error('book start needs at least one character');
    for (const id of requested) {
      if (!game.characters[id]) throw new Error(`character not found: ${id}`);
    }
    const outside = requested.filter((id) => !present.has(id));
    if (outside.length) {
      throw new Error(`${outside.map((id) => game.characters[id]?.name || id).join('、')} not in the current line (${thread.name}); move them first`);
    }
    const alreadyWaiting = requested.filter((id) => game.waits?.[id]);
    if (alreadyWaiting.length) {
      throw new Error(`${alreadyWaiting.map((id) => game.characters[id]?.name || id).join('、')} already waiting; use thread wake first`);
    }

    const source = ['item', 'library', 'npc'].includes(args.source) ? args.source : 'item';
    let item = null;
    if (source === 'item') {
      const itemId = oneLine(args.item_id, 80);
      const itemName = oneLine(args.item_name, 120).toLowerCase();
      for (const id of present) {
        const ch = game.characters[id];
        const found = (ch?.inventory || []).find((entry) => (
          itemId ? entry.id === itemId
            : itemName ? entry.name.toLowerCase() === itemName
              : entry.bookId === book.id
        ));
        if (found) {
          item = found;
          break;
        }
      }
      if (!item) throw new Error('item source book not found in the current line');
      if (item.bookId !== book.id) throw new Error(`item is not a copy of ${book.id}`);
    }

    const sourceNpcId = oneLine(args.source_npc_id, 80);
    const translatorNpcId = oneLine(args.translator_npc_id, 80);
    let translatorName = oneLine(args.translator_name, 120);
    const sceneNpc = (id) => {
      const npc = (game.state.npcs || []).find((entry) => entry.id === id);
      if (!npc) throw new Error(`NPC not found: ${id}`);
      if (!npc.inScene || (npc.threadId && npc.threadId !== thread.id)) {
        throw new Error(`${npc.name} is not in the current line`);
      }
      return npc;
    };
    if (sourceNpcId) sceneNpc(sourceNpcId);
    if (translatorNpcId) translatorName = translatorName || sceneNpc(translatorNpcId).name;

    const translatorId = oneLine(args.translator_id, 80);
    if (translatorId) {
      const translator = game.characters[translatorId];
      if (!translator) throw new Error(`translator not found: ${translatorId}`);
      if (!present.has(translatorId)) throw new Error(`${translator.name} is not in the current line`);
      if (book.language && !characterKnowsLanguage(translator, book.language)) {
        throw new Error(`${translator.name} does not know ${book.language}`);
      }
    }
    if (book.language) {
      const readersKnow = requested.some((id) => characterKnowsLanguage(game.characters[id], book.language));
      if (!readersKnow && !translatorId && !translatorName && !translatorNpcId) {
        throw new Error(`no reader or translator knows ${book.language}`);
      }
    }

    const blocked = requested.filter((id) => {
      const ch = game.characters[id];
      const hp = ch?.combat?.hp;
      const conditions = (ch?.combat?.conditions || []).map((value) => String(value).toLowerCase());
      return hp?.current === 0 || conditions.some((value) => ['unconscious', 'incapacitated', '昏迷', '无法行动'].includes(value));
    });
    if (blocked.length && !args.force) {
      throw new Error(`${blocked.map((id) => game.characters[id]?.name || id).join('、')} cannot read in the current state; use force with a note if appropriate`);
    }

    const overrides = isPlainObject(args.overrides) ? args.overrides : {};
    const rawCheckResults = overrides.check_results;
    const checkResults = isPlainObject(rawCheckResults) ? rawCheckResults : {};
    const singleCheckResult = ['success', 'failure'].includes(rawCheckResults) ? rawCheckResults : '';
    const requestedCheckResult = ['success', 'failure'].includes(args.check_result)
      ? args.check_result
      : (['success', 'failure'].includes(overrides.check_result) ? overrides.check_result : singleCheckResult);
    const checkModifier = intOr(overrides.check_modifier, 0);
    const checkMode = ['normal', 'advantage', 'disadvantage'].includes(overrides.check_mode)
      ? overrides.check_mode
      : 'normal';
    const checkDc = overrides.check_dc != null ? clamp(intOr(overrides.check_dc, book.check?.dc || 10), 1, 40) : undefined;
    const rawSaveResults = overrides.save_results;
    const saveResults = isPlainObject(rawSaveResults) ? rawSaveResults : {};
    const singleSaveResult = ['success', 'failure'].includes(rawSaveResults) ? rawSaveResults : '';
    const requestedSaveResult = ['success', 'failure'].includes(args.save_result) ? args.save_result : singleSaveResult;
    const saveModifier = intOr(overrides.save_modifier, 0);
    const saveMode = ['normal', 'advantage', 'disadvantage'].includes(overrides.save_mode)
      ? overrides.save_mode
      : 'normal';
    const saveDc = overrides.save_dc != null ? clamp(intOr(overrides.save_dc, book.save?.dc || 10), 1, 40) : undefined;
    const note = oneLine(overrides.note || args.note, 300);
    if (args.force && !note) throw new Error('book start force requires a note');
    const checkSnapshot = book.check ? {
      ability: book.check.ability,
      skill: book.check.skill,
      dc: checkDc ?? book.check.dc,
      mode: checkMode,
      modifier: checkModifier,
      scope: book.check.scope,
      timing: book.check.timing,
      secret: !!book.check.secret,
      leadId: '',
      override: requestedCheckResult,
      results: book.check.timing === 'completion' ? { ...checkResults } : {},
      groupResult: null,
      note
    } : null;
    const saveSnapshot = book.save ? {
      ability: book.save.ability,
      skill: '',
      dc: saveDc ?? book.save.dc,
      mode: saveMode,
      modifier: saveModifier,
      scope: 'each',
      timing: 'completion',
      secret: !!book.save.secret,
      leadId: '',
      override: requestedSaveResult,
      results: { ...saveResults },
      groupResult: null,
      note
    } : null;
    const overrideUsed = !!args.force
      || !!requestedCheckResult
      || !!requestedSaveResult
      || checkModifier !== 0
      || saveModifier !== 0
      || checkDc != null
      || saveDc != null
      || checkMode !== 'normal'
      || saveMode !== 'normal'
      || Object.keys(checkResults).length > 0
      || Object.keys(saveResults).length > 0;
    if (overrideUsed) {
      appendWorldLog(game, {
        kind: 'scene',
        summary: `阅读覆盖：${book.title}${args.force ? ' · force' : ''}${note ? ` · ${note}` : ''}`,
        threadId: thread.id,
        at: thread.clock,
        location: thread.location,
        tags: ['reading', 'override'],
        secret: true
      });
    }

    const records = new Map();
    let participants = [];
    for (const id of requested) {
      const record = readingRecordFor(game, id, book.id, { create: true });
      if (record.completedAt && !book.repeatable) continue;
      records.set(id, record);
      participants.push(id);
    }
    if (!participants.length) throw new Error(`all readers have already completed 《${book.title}》`);
    let groupLeadId = '';
    if (book.check?.scope === 'group') {
      const requestedLead = oneLine(args.lead_character_id, 80);
      if (requestedLead) {
        if (!participants.includes(requestedLead)) throw new Error(`lead reader must be one of the participants: ${requestedLead}`);
        groupLeadId = requestedLead;
      } else {
        groupLeadId = participants.slice().sort((a, b) => (
          bookCheckModifier(game.characters[b], book.check) - bookCheckModifier(game.characters[a], book.check)
        ))[0] || '';
      }
      if (checkSnapshot) checkSnapshot.leadId = groupLeadId;
    }

    const failedIds = new Set();
    let active = participants.slice();
    if (book.check?.timing === 'start') {
      if (book.check.scope === 'each') {
        for (const id of participants) {
          const record = records.get(id);
          const result = checkResults[id] || requestedCheckResult;
          const check = rollBookCheck(game, game.characters[id], book.check, {
            modifier: checkModifier,
            mode: checkMode,
            dc: checkDc,
            result,
            reason: `阅读《${book.title}》的 ${book.check.ability.toUpperCase()} 检定`
          });
          record.attempts += 1;
          record.lastReadAt = nowIso();
          record.lastCheck = { kind: 'check', total: check.total, dc: check.dc, success: check.success, at: nowIso(), note };
          checkSnapshot.results[id] = { success: check.success, total: check.total, dc: check.dc };
          if (!check.success) {
            record.failures += 1;
            failedIds.add(id);
            if (book.check.fail.result) record.results = uniqueStrings([...record.results, book.check.fail.result], MAX_BOOK_RESULTS, 120);
          }
        }
        active = participants.filter((id) => !failedIds.has(id));
      } else {
        const leadId = groupLeadId || participants[0];
        const check = rollBookCheck(game, game.characters[leadId], book.check, {
          modifier: checkModifier,
          mode: checkMode,
          dc: checkDc,
          result: requestedCheckResult || checkResults[leadId],
          reason: `阅读《${book.title}》的 ${book.check.ability.toUpperCase()} 检定`
        });
        for (const id of participants) {
          const record = records.get(id);
          record.attempts += 1;
          record.lastReadAt = nowIso();
          record.lastCheck = { kind: 'check', total: check.total, dc: check.dc, success: check.success, at: nowIso(), note };
          checkSnapshot.results[id] = { success: check.success, total: check.total, dc: check.dc };
          if (!check.success) {
            record.failures += 1;
            failedIds.add(id);
            if (book.check.fail.result) record.results = uniqueStrings([...record.results, book.check.fail.result], MAX_BOOK_RESULTS, 120);
          }
        }
        if (!check.success) active = [];
      }
    } else {
      for (const id of participants) {
        const record = records.get(id);
        record.attempts += 1;
        record.lastReadAt = nowIso();
      }
    }

    const progressMode = args.progress_mode === 'own' ? 'own' : 'shared';
    const nonCompleted = active.filter((id) => !records.get(id).completedAt);
    const groupBase = progressMode === 'shared' && nonCompleted.length
      ? Math.min(...nonCompleted.map((id) => records.get(id).progressMinutes))
      : 0;
    for (const id of active) {
      const record = records.get(id);
      if (record.completedAt && book.repeatable) record.progressMinutes = 0;
    }

    const requestedMinutes = args.session_minutes == null ? null : Math.max(1, intOr(args.session_minutes, 1));
    const sessionByChar = new Map();
    if (progressMode === 'shared') {
      const maxSession = Math.max(1, book.minutes - groupBase);
      let session = requestedMinutes == null ? maxSession : Math.min(requestedMinutes, maxSession);
      if (thread.kind === 'main') session = Math.min(session, 1439);
      for (const id of active) sessionByChar.set(id, session);
    } else {
      for (const id of active) {
        const record = records.get(id);
        const remaining = Math.max(1, book.minutes - (record.completedAt && book.repeatable ? 0 : record.progressMinutes));
        let session = requestedMinutes == null ? remaining : Math.min(requestedMinutes, remaining);
        if (thread.kind === 'main') session = Math.min(session, 1439);
        sessionByChar.set(id, session);
      }
    }

    const sessionId = uid('read');
    const sharedSession = progressMode === 'shared' && active.length ? sessionByChar.get(active[0]) : 0;
    let lastUntil = null;
    for (const id of active) {
      const record = records.get(id);
      const sessionMinutes = sessionByChar.get(id);
      const until = addWorldMinutes(thread.clock, sessionMinutes);
      lastUntil = until;
      const reading = {
        bookId: book.id,
        sessionId,
        participants: active.slice(),
        translatorId,
        translatorName,
        translatorNpcId,
        source,
        sourceItemId: item?.id || '',
        sourceNpcId,
        location: oneLine(args.location, 160) || thread.location,
        sessionMinutes,
        progressMode,
        groupBaseProgress: progressMode === 'shared' ? groupBase : null,
        baseProgress: record.completedAt && book.repeatable ? 0 : record.progressMinutes,
        failed: false,
        reRead: !!(record.completedAt && book.repeatable),
        check: checkSnapshot,
        save: saveSnapshot,
        saveResult: requestedSaveResult
      };
      game.waits[id] = normalizeCharacterWait({
        activity: `阅读《${book.title}》`,
        until,
        startedAt: thread.clock,
        reading,
        interruptible: args.interruptible
      }, thread.clock);
    }

    const wasteMinutes = book.check ? clamp(intOr(book.check.fail.wasteMinutes, 0), 0, 1440) : 0;
    if (wasteMinutes > 0) {
      for (const id of failedIds) {
        const record = records.get(id);
        let waste = wasteMinutes;
        if (thread.kind === 'main') waste = Math.min(waste, 1439);
        const until = addWorldMinutes(thread.clock, waste);
        lastUntil = until;
        const reading = {
          bookId: book.id,
          sessionId,
          participants: [id],
          translatorId,
          translatorName,
          translatorNpcId,
          source,
          sourceItemId: item?.id || '',
          sourceNpcId,
          location: oneLine(args.location, 160) || thread.location,
          sessionMinutes: waste,
          progressMode: 'shared',
          groupBaseProgress: null,
          baseProgress: record.progressMinutes,
          failed: true,
          reRead: false,
          check: checkSnapshot,
          save: null,
          saveResult: ''
        };
        game.waits[id] = normalizeCharacterWait({
          activity: `尝试阅读《${book.title}》但失败`,
          until,
          startedAt: thread.clock,
          reading,
          interruptible: true
        }, thread.clock);
      }
    }

    thread.updatedAt = nowIso();
    touchGame(game);
    const activeNames = active.map((id) => game.characters[id]?.name || id).join('、');
    const failedNames = [...failedIds].map((id) => game.characters[id]?.name || id).join('、');
    const parts = [];
    if (activeNames) {
      parts.push(`${activeNames} 开始阅读《${book.title}》，至 ${lastUntil ? worldClockText(lastUntil) : '—'}（${sharedSession || sessionByChar.get(active[0])} 分钟${progressMode === 'own' ? '，各自结束' : ''}）`);
    }
    if (failedNames) parts.push(`${failedNames} 阅读检定失败${wasteMinutes > 0 ? `，浪费 ${formatReadingMinutes(wasteMinutes)}` : ''}`);
    let remaining = 0;
    if (progressMode === 'shared' && active.length) {
      remaining = Math.max(0, book.minutes - groupBase - (sessionByChar.get(active[0]) || 0));
    } else {
      for (const id of active) {
        const record = records.get(id);
        remaining = Math.max(remaining, Math.max(0, book.minutes - record.progressMinutes - (sessionByChar.get(id) || 0)));
      }
    }
    if (remaining > 0) parts.push(`本次只能读到 ${formatReadingMinutes(sharedSession || sessionByChar.get(active[0]) || 0)}，剩余 ${formatReadingMinutes(remaining)}`);
    return toolResult(true, parts.join('；') || `《${book.title}》 reading started`);
  }
