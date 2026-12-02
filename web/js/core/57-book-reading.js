// Slice: 书籍状态、检定/豁免、阅读结算. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/reading.md
  function bookListIdsForLine(game, args) {
    const thread = activeThread(game);
    const present = thread?.present || [];
    const ids = new Set();
    if (args.all === true) {
      for (const book of game.state.books || []) ids.add(book.id);
      return ids;
    }
    for (const id of present) {
      const ch = game.characters[id];
      for (const item of ch?.inventory || []) if (item.bookId) ids.add(item.bookId);
      for (const bookId of Object.keys(game.readings?.[id] || {})) ids.add(bookId);
    }
    const location = normalizeLanguageKey(thread?.location || '');
    for (const book of game.state.books || []) {
      if (location && (book.locations || []).some((entry) => normalizeLanguageKey(entry) === location)) ids.add(book.id);
    }
    for (const [characterId, wait] of Object.entries(game.waits || {})) {
      if (present.includes(characterId) && wait.reading?.bookId) ids.add(wait.reading.bookId);
    }
    return ids;
  }

  function bookStatusLine(game, book, thread, characterId) {
    const lines = [];
    const present = new Set(thread?.present || []);
    const onlyId = oneLine(characterId, 80);
    const copies = Object.values(game.characters || {}).reduce(
      (n, ch) => n + (ch.inventory || []).filter((item) => item.bookId === book.id).length,
      0
    );
    lines.push(`${book.id} — 《${book.title}》 · ${book.language || '无语言门槛'} · ${formatReadingMinutes(book.minutes)} · ${book.repeatable ? '可重读' : '一次性'}${copies ? ` · 副本 ${copies}` : ''}${book.locations?.length ? ` · 地点：${book.locations.join('、')}` : ''}`);
    let records = Object.entries(game.readings || {})
      .map(([ownerId, map]) => ({ characterId: ownerId, record: map?.[book.id] }))
      .filter((entry) => entry.record);
    if (onlyId) records = records.filter((entry) => entry.characterId === onlyId);
    for (const { characterId: ownerId, record } of records) {
      const name = game.characters[ownerId]?.name || ownerId;
      const mark = present.has(ownerId) ? '' : '（不在当前线）';
      const parts = [
        `${record.progressMinutes}/${book.minutes}`,
        record.completedAt ? '已读完' : '未完成',
        `完成 ${record.completionCount || 0}`,
        `尝试 ${record.attempts || 0}`,
        `失败 ${record.failures || 0}`
      ];
      if (record.effectsApplied) parts.push('效果已应用');
      if (record.lastCheck) parts.push(`最近检定 ${record.lastCheck.success ? '成功' : '失败'} ${record.lastCheck.total}/${record.lastCheck.dc ?? '?'}`);
      if (record.lastSave) parts.push(`最近豁免 ${record.lastSave.success ? '成功' : '失败'} ${record.lastSave.total}/${record.lastSave.dc ?? '?'}`);
      lines.push(`- ${name}${mark}: ${parts.join(' · ')}`);
      if (record.results?.length) lines.push(`  结果：${record.results.join('、')}`);
      if (record.notes) lines.push(`  阅读注记：${record.notes}`);
    }
    const waits = Object.entries(game.waits || {})
      .map(([ownerId, wait]) => ({ characterId: ownerId, wait }))
      .filter((entry) => entry.wait.reading?.bookId === book.id && (!onlyId || entry.characterId === onlyId));
    for (const { characterId: ownerId, wait } of waits) {
      const name = game.characters[ownerId]?.name || ownerId;
      const reading = wait.reading;
      const check = reading.check
        ? ` · 检定 DC ${reading.check.dc} · 加值 ${reading.check.modifier >= 0 ? '+' : ''}${reading.check.modifier} · ${reading.check.mode} · ${reading.check.scope}${reading.check.note ? ` · ${reading.check.note}` : ''}`
        : '';
      const save = reading.save
        ? ` · 豁免 DC ${reading.save.dc} · 加值 ${reading.save.modifier >= 0 ? '+' : ''}${reading.save.modifier} · ${reading.save.mode}${reading.save.note ? ` · ${reading.save.note}` : ''}`
        : '';
      const group = reading.progressMode === 'shared' ? ` · 基准 ${reading.groupBaseProgress ?? 0}` : '';
      lines.push(`- 阅读中 ${name}: 至 ${worldClockText(wait.until)} · ${reading.progressMode}${group}${reading.failed ? ' · 失败等待' : ''}${reading.reRead ? ' · 重读' : ''}${check}${save}`);
    }
    const pending = (book.discoveries || []).filter((entry) => !entry.text);
    if (pending.length) lines.push(`- 待揭示: ${pending.map((entry) => entry.label).join('、')}`);
    return lines.join('\n');
  }

  function bookCheckModifier(ch, check) {
    if (!ch || !check) return 0;
    if (check.skill) return characterSkillBonus(ch, check.skill);
    return abilityMod(ch.abilities?.[check.ability]);
  }

  function rollBookCheck(game, ch, check, options) {
    const override = options?.result;
    const dc = options?.dc != null ? clamp(intOr(options.dc, check.dc), 1, 40) : check.dc;
    if (override === 'success' || override === 'failure') {
      return { success: override === 'success', total: 0, dc, roll: null };
    }
    const modifier = bookCheckModifier(ch, check) + intOr(options?.modifier, 0);
    const mode = ['normal', 'advantage', 'disadvantage'].includes(options?.mode)
      ? options.mode
      : 'normal';
    const record = rollDice(`1d20${signed(modifier)}`, {
      reason: options?.reason || 'reading check',
      mode,
      dc,
      secret: !!check.secret
    });
    pushRoll(game, record, { secret: record.secret });
    const outcome = rollOutcome(record, record.results[0]);
    return {
      success: ['success', 'critical-success'].includes(outcome.key),
      total: record.results[0]?.total || 0,
      dc,
      roll: record
    };
  }

  function pushReadingChatEvent(game, event) {
    const participants = uniqueStrings(event?.participants, 24, 80);
    const text = oneLine(event?.text, 500);
    if (!participants.length || !text) return null;
    return pushChat(game, {
      role: 'reading',
      author: 'reading',
      threadId: event.threadId || game.state.activeThreadId,
      witnesses: participants,
      text,
      meta: {
        kind: event.kind || 'complete',
        bookId: oneLine(event.bookId, 120),
        bookTitle: oneLine(event.bookTitle, 160),
        characterIds: participants,
        resultTags: uniqueStrings(event.resultTags, MAX_BOOK_RESULTS, 120),
        pending: Math.max(0, intOr(event.pending, 0))
      }
    });
  }

  function applyBookEffects(game, ch, effects, record) {
    const e = normalizeEffectSet(effects);
    if (!ch.spells) ch.spells = { ability: '', cantrips: [], known: [], slots: {} };
    if (!Array.isArray(ch.spells.cantrips)) ch.spells.cantrips = [];
    if (!Array.isArray(ch.spells.known)) ch.spells.known = [];
    if (!Array.isArray(ch.features)) ch.features = [];
    if (!ch.combat) ch.combat = { hp: { current: 0, max: 0, temp: 0 }, conditions: [] };
    if (!Array.isArray(ch.combat.conditions)) ch.combat.conditions = [];
    for (const spell of e.spells) {
      if (!ch.spells.known.includes(spell)) ch.spells.known.push(spell);
    }
    for (const cantrip of e.cantrips) {
      if (!ch.spells.cantrips.includes(cantrip)) ch.spells.cantrips.push(cantrip);
    }
    for (const feature of e.features) {
      if (!ch.features.includes(feature)) ch.features.push(feature);
    }
    for (const [key, amount] of Object.entries(e.abilities)) {
      if (!ABILITY_KEYS.includes(key) || !amount) continue;
      ch.abilities[key] = clamp(intOr(ch.abilities[key], 10) + amount, 1, 30);
    }
    if (e.xp > 0) addCharacterXp(ch, e.xp);
    for (const condition of e.conditions) {
      if (!ch.combat.conditions.includes(condition)) ch.combat.conditions.push(condition);
    }
    if (e.exhaustion > 0) ch.combat.exhaustion = clamp(intOr(ch.combat.exhaustion, 0) + e.exhaustion, 0, 6);
    if (e.hp > 0) applyDamage(ch, e.hp);
    if (e.tags.length) record.results = uniqueStrings([...record.results, ...e.tags], MAX_BOOK_RESULTS, 120);
    if (e.notes) record.notes = [record.notes, e.notes].filter(Boolean).join('\n\n');
    return record.results;
  }

  function rollBookSave(game, ch, save, options) {
    const dc = options?.dc != null ? clamp(intOr(options.dc, save.dc), 1, 40) : save.dc;
    const override = options?.result;
    if (override === 'success' || override === 'failure') {
      return { success: override === 'success', total: 0, dc, roll: null };
    }
    const modifier = characterSaveBonus(ch, save.ability) + intOr(options?.modifier, 0);
    const mode = ['normal', 'advantage', 'disadvantage'].includes(options?.mode)
      ? options.mode
      : 'normal';
    const record = rollDice(`1d20${signed(modifier)}`, {
      reason: options?.reason || 'reading save',
      mode,
      dc,
      secret: !!save.secret
    });
    pushRoll(game, record, { secret: record.secret });
    const outcome = rollOutcome(record, record.results[0]);
    return {
      success: ['success', 'critical-success'].includes(outcome.key),
      total: record.results[0]?.total || 0,
      dc,
      roll: record
    };
  }

  function settleReadingWait(game, characterId, wait, at, reason) {
    const reading = wait?.reading;
    if (!reading?.bookId) return null;
    const book = bookById(game, reading.bookId);
    if (!book) return null;
    const record = readingRecordFor(game, characterId, book.id, { create: true });
    if (!record) return null;
    if (reading.failed) {
      return { progress: record.progressMinutes, completed: false, results: record.results, note: `阅读《${book.title}》失败` };
    }
    const elapsed = clamp(diffWorldClock(wait.startedAt, at), 0, reading.sessionMinutes);
    let progress;
    if (reading.progressMode === 'own') {
      progress = Math.min(book.minutes, reading.baseProgress + elapsed);
    } else {
      const shared = Math.min(book.minutes, (reading.groupBaseProgress || 0) + elapsed);
      progress = Math.min(book.minutes, Math.max(reading.baseProgress, shared));
    }
    record.progressMinutes = progress;
    record.lastReadAt = nowIso();
    let completed = false;
    let note;
    if (progress >= book.minutes) {
      if (reading.reRead) {
        record.lastCompletedAt = nowIso();
        record.completionCount += 1;
        completed = true;
        note = `重读完成《${book.title}》`;
        touchGame(game);
        return { progress, completed, results: record.results, note };
      }
      const ch = game.characters[characterId];
      if (reading.check?.timing === 'completion' || book.check?.timing === 'completion') {
        const checkSpec = {
          ability: reading.check?.ability || book.check.ability,
          skill: reading.check?.skill || '',
          secret: reading.check?.secret !== undefined ? !!reading.check.secret : !!book.check.secret
        };
        const override = reading.check?.results?.[characterId] || reading.check?.override || '';
        let check;
        if ((reading.check?.scope || book.check.scope) === 'group') {
          const sessionWaits = Object.values(game.waits || {})
            .filter((wait) => wait.reading?.sessionId === reading.sessionId);
          let shared = reading.check?.groupResult
            || sessionWaits.map((wait) => wait.reading?.check?.groupResult).find(Boolean);
          if (!shared) {
            const leadId = reading.check?.leadId || characterId;
            const lead = game.characters[leadId] || ch;
            const rolled = rollBookCheck(game, lead, checkSpec, {
              modifier: reading.check?.modifier || 0,
              mode: reading.check?.mode || 'normal',
              dc: reading.check?.dc,
              result: override,
              reason: `读完《${book.title}》的 ${checkSpec.ability.toUpperCase()} 检定`
            });
            shared = { success: rolled.success, total: rolled.total, dc: rolled.dc };
          }
          for (const wait of sessionWaits) {
            if (!wait.reading.check) wait.reading.check = normalizeReadingRollSnapshot({}, 'check');
            wait.reading.check.groupResult = shared;
          }
          check = { success: shared.success, total: shared.total, dc: shared.dc };
        } else {
          check = rollBookCheck(game, ch, checkSpec, {
            modifier: reading.check?.modifier || 0,
            mode: reading.check?.mode || 'normal',
            dc: reading.check?.dc,
            result: override,
            reason: `读完《${book.title}》的 ${checkSpec.ability.toUpperCase()} 检定`
          });
        }
        record.lastCheck = { kind: 'check', total: check.total, dc: check.dc, success: check.success, at: nowIso(), note: reading.check?.note || '' };
        if (!check.success) {
          record.progressMinutes = clamp(intOr(book.check.fail.progressMinutes, 0), 0, book.minutes);
          record.failures += 1;
          if (book.check.fail.result) {
            record.results = uniqueStrings([...record.results, book.check.fail.result], MAX_BOOK_RESULTS, 120);
          }
          pushReadingChatEvent(game, {
            kind: 'failed',
            threadId: activeThread(game)?.id,
            participants: [characterId],
            bookId: book.id,
            bookTitle: book.title,
            text: `${game.characters[characterId]?.name || characterId} 没能完成《${book.title}》`
          });
          touchGame(game);
          return { progress: record.progressMinutes, completed: false, results: record.results, note: `完成检定失败《${book.title}》` };
        }
      }
      if (book.save) {
        const saveSpec = {
          ability: reading.save?.ability || book.save.ability,
          secret: reading.save?.secret !== undefined ? !!reading.save.secret : !!book.save.secret
        };
        const override = reading.save?.results?.[characterId] || reading.save?.override || reading.saveResult || '';
        const save = rollBookSave(game, ch, saveSpec, {
          modifier: reading.save?.modifier || 0,
          mode: reading.save?.mode || 'normal',
          dc: reading.save?.dc,
          result: override,
          reason: `读完《${book.title}》的 ${saveSpec.ability.toUpperCase()} 豁免`
        });
        record.lastSave = { kind: 'save', total: save.total, dc: save.dc, success: save.success, at: nowIso(), note: reading.save?.note || '' };
        applyBookEffects(game, ch, save.success ? book.save.onSuccess : book.save.onFail, record);
        if (!save.success) record.failures += 1;
      }
      if (!record.effectsApplied) {
        applyBookEffects(game, ch, book.onComplete, record);
        record.effectsApplied = true;
        record.results = uniqueStrings([...record.results, '已读完'], MAX_BOOK_RESULTS, 120);
        if (!record.completedAt) record.completedAt = nowIso();
      }
      record.lastCompletedAt = nowIso();
      record.completionCount += 1;
      for (const discovery of book.discoveries || []) {
        if (discovery.text) {
          record.results = uniqueStrings([...record.results, `揭示：${discovery.label}`], MAX_BOOK_RESULTS, 120);
        }
      }
      completed = true;
      note = `读完《${book.title}》`;
      const readerName = game.characters[characterId]?.name || characterId;
      const tags = record.results.filter((tag) => tag !== '已读完').slice(0, 4).map((tag) => ` · ${tag}`).join('');
      pushReadingChatEvent(game, {
        kind: 'complete',
        threadId: activeThread(game)?.id,
        participants: reading.participants?.length ? reading.participants : [characterId],
        bookId: book.id,
        bookTitle: book.title,
        resultTags: record.results,
        pending: (book.discoveries || []).filter((entry) => !entry.text).length,
        text: `${readerName} 读完了《${book.title}》${tags}`
      });
    } else {
      note = `阅读《${book.title}》+${elapsed} 分钟（累计 ${progress}/${book.minutes}）`;
    }
    touchGame(game);
    return { progress, completed, results: record.results, note };
  }
