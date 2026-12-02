// Slice: 语言、书籍、阅读记录规范化. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/reading.md
  function normalizeLanguageKey(value) {
    const raw = String(value == null ? '' : value).trim().toLowerCase().replace(/\s+/g, ' ');
    if (!raw) return '';
    return LANGUAGE_ALIASES[raw] || raw;
  }

  function characterKnowsLanguage(ch, language) {
    const wanted = normalizeLanguageKey(language);
    if (!wanted || wanted === 'none' || wanted === '无') return true;
    const known = (ch?.proficiency?.languages || []).map(normalizeLanguageKey);
    return known.includes(wanted);
  }

  function formatReadingMinutes(value) {
    const total = Math.max(0, intOr(value, 0));
    if (total < 60) return `${total} 分钟`;
    const hours = Math.floor(total / 60);
    const minutes = total % 60;
    return minutes ? `${hours} 小时 ${minutes} 分钟` : `${hours} 小时`;
  }

  function normalizeEffectSet(raw) {
    const e = isPlainObject(raw) ? raw : {};
    const abilities = {};
    const sourceAbilities = isPlainObject(e.abilities) ? e.abilities : {};
    for (const key of ABILITY_KEYS) {
      const amount = intOr(sourceAbilities[key], 0);
      if (amount) abilities[key] = clamp(amount, -20, 20);
    }
    return {
      spells: uniqueStrings(e.spells, 20, 120),
      cantrips: uniqueStrings(e.cantrips, 20, 120),
      features: uniqueStrings(e.features, 20, 120),
      abilities,
      xp: Math.max(0, intOr(e.xp, 0)),
      conditions: uniqueStrings(e.conditions, 20, 80),
      exhaustion: clamp(intOr(e.exhaustion, 0), 0, 6),
      hp: Math.max(0, intOr(e.hp, 0)),
      tags: uniqueStrings(e.tags, MAX_BOOK_RESULTS, 120),
      notes: normalizeItemDescription(e.notes, MAX_READING_NOTES)
    };
  }

  function normalizeBookCheck(raw, minutes) {
    if (!isPlainObject(raw)) return null;
    const ability = ABILITY_KEYS.includes(String(raw.ability || '').toLowerCase())
      ? String(raw.ability).toLowerCase()
      : 'int';
    const timing = BOOK_CHECK_TIMINGS.includes(raw.timing) ? raw.timing : 'start';
    const scope = BOOK_CHECK_SCOPES.includes(raw.scope) ? raw.scope : 'group';
    const fail = isPlainObject(raw.fail) ? raw.fail : {};
    return {
      ability,
      skill: oneLine(raw.skill, 60),
      dc: clamp(intOr(raw.dc, 10), 1, 40),
      timing,
      scope,
      secret: !!raw.secret,
      fail: {
        wasteMinutes: clamp(intOr(fail.waste_minutes ?? fail.wasteMinutes, 0), 0, 1440),
        progressMinutes: clamp(intOr(fail.progress_minutes ?? fail.progressMinutes, 0), 0, minutes),
        result: oneLine(fail.result, 120)
      }
    };
  }

  function normalizeBookSave(raw) {
    if (!isPlainObject(raw)) return null;
    const ability = ABILITY_KEYS.includes(String(raw.ability || '').toLowerCase())
      ? String(raw.ability).toLowerCase()
      : 'wis';
    return {
      ability,
      dc: clamp(intOr(raw.dc, 10), 1, 40),
      secret: !!raw.secret,
      onFail: normalizeEffectSet(raw.on_fail ?? raw.onFail),
      onSuccess: normalizeEffectSet(raw.on_success ?? raw.onSuccess)
    };
  }

  function normalizeBookDiscovery(raw, index) {
    const d = isPlainObject(raw) ? raw : {};
    const label = oneLine(d.label || d.title, 120);
    if (!label) return null;
    return {
      id: slugify(oneLine(d.id || label, 80)) || `discovery-${index + 1}`,
      label,
      kind: normalizeUpdateKind(d.kind || d.source),
      prompt: normalizeItemDescription(d.prompt, 4000),
      text: normalizeItemDescription(d.text, 4000)
    };
  }

  function normalizeBook(raw, index) {
    const b = isPlainObject(raw) ? raw : {};
    const title = oneLine(b.title || b.name, 160);
    if (!title) return null;
    const minutes = clamp(intOr(b.minutes ?? b.readingMinutes, 1), 1, 100000);
    const language = oneLine(b.language, 40);
    const check = normalizeBookCheck(b.check, minutes);
    const save = normalizeBookSave(b.save);
    const discoveries = [];
    for (const [i, value] of (Array.isArray(b.discoveries) ? b.discoveries : []).entries()) {
      const discovery = normalizeBookDiscovery(value, i);
      if (discovery) discoveries.push(discovery);
      if (discoveries.length >= MAX_BOOK_DISCOVERIES) break;
    }
    return {
      id: slugify(oneLine(b.id || title, 120)) || `book-${(index || 0) + 1}`,
      title,
      file: oneLine(b.file, 240),
      subtitle: oneLine(b.subtitle, 240),
      author: oneLine(b.author, 160),
      language: /^(none|无)$/i.test(language) ? '' : language,
      minutes,
      description: normalizeItemDescription(b.description, MAX_ITEM_DESCRIPTION),
      possibleEffects: normalizeItemDescription(b.possible_effects ?? b.possibleEffects, MAX_ITEM_DESCRIPTION),
      tags: normalizeItemTags(b.tags),
      check,
      save,
      onComplete: normalizeEffectSet(b.on_complete ?? b.onComplete),
      discoveries,
      repeatable: !!b.repeatable,
      locations: uniqueStrings(b.locations, 30, 160),
      origin: ['scenario', 'dm', 'builtin', 'import'].includes(b.origin) ? b.origin : 'dm',
      scenarioId: oneLine(b.scenarioId, 120),
      createdAt: oneLine(b.createdAt, 40) || nowIso(),
      updatedAt: oneLine(b.updatedAt, 40) || nowIso()
    };
  }

  function normalizeBooks(raw) {
    const out = [];
    const ids = new Set();
    for (const value of Array.isArray(raw) ? raw : []) {
      if (out.length >= MAX_BOOKS) break;
      const book = normalizeBook(value, out.length);
      if (!book) continue;
      if (ids.has(book.id)) {
        let n = 2;
        while (ids.has(`${book.id}-${n}`)) n += 1;
        book.id = `${book.id}-${n}`;
      }
      ids.add(book.id);
      out.push(book);
    }
    return out;
  }

  function bookById(game, id) {
    const key = oneLine(id, 120);
    if (!key) return null;
    return (game?.state?.books || []).find((book) => book.id === key) || null;
  }

  function normalizeReadingResult(raw) {
    if (!isPlainObject(raw)) return null;
    const total = intOr(raw.total, 0);
    const dc = raw.dc == null ? null : clamp(intOr(raw.dc, 0), 1, 40);
    return {
      kind: ['check', 'save'].includes(raw.kind) ? raw.kind : 'check',
      total,
      dc,
      success: !!raw.success,
      at: oneLine(raw.at, 40),
      note: oneLine(raw.note, 200)
    };
  }

  function normalizeReadingRecord(raw, book) {
    const r = isPlainObject(raw) ? raw : {};
    const minutes = Math.max(1, intOr(book?.minutes, 1));
    const completedAt = oneLine(r.completedAt ?? r.completed_at, 40);
    return {
      progressMinutes: clamp(intOr(r.progressMinutes ?? r.progress_minutes, 0), 0, minutes),
      completedAt,
      lastCompletedAt: oneLine(r.lastCompletedAt ?? r.last_completed_at, 40),
      completionCount: Math.max(intOr(r.completionCount ?? r.completion_count, completedAt ? 1 : 0), 0),
      effectsApplied: r.effectsApplied !== undefined ? !!r.effectsApplied : !!completedAt,
      results: uniqueStrings(r.results, MAX_BOOK_RESULTS, 120),
      notes: normalizeItemDescription(r.notes, MAX_READING_NOTES),
      attempts: Math.max(0, intOr(r.attempts, 0)),
      failures: Math.max(0, intOr(r.failures, 0)),
      lastReadAt: oneLine(r.lastReadAt ?? r.last_read_at, 40),
      lastCheck: normalizeReadingResult(r.lastCheck ?? r.last_check),
      lastSave: normalizeReadingResult(r.lastSave ?? r.last_save)
    };
  }

  function normalizeReadings(raw, characters, books) {
    const out = {};
    const characterIds = new Set(Object.keys(isPlainObject(characters) ? characters : {}));
    const bookMap = new Map((Array.isArray(books) ? books : []).map((book) => [book.id, book]));
    for (const [characterId, records] of Object.entries(isPlainObject(raw) ? raw : {})) {
      if (!characterIds.has(characterId) || !isPlainObject(records)) continue;
      const perBook = {};
      for (const [bookId, value] of Object.entries(records)) {
        const book = bookMap.get(bookId);
        if (!book) continue;
        const record = normalizeReadingRecord(value, book);
        if (record.progressMinutes > 0 || record.completedAt || record.results.length || record.attempts > 0 || record.failures > 0) {
          perBook[bookId] = record;
        }
      }
      if (Object.keys(perBook).length) out[characterId] = perBook;
    }
    return out;
  }

  function readingRecordFor(game, characterId, bookId, options) {
    const cid = oneLine(characterId, 80);
    const bid = oneLine(bookId, 120);
    if (!cid || !bid) return null;
    const existing = game?.readings?.[cid]?.[bid] || null;
    const book = bookById(game, bid);
    if (existing) {
      if (!book) return existing;
      const normalized = normalizeReadingRecord(existing, book);
      if (!game.readings) game.readings = {};
      if (!game.readings[cid]) game.readings[cid] = {};
      game.readings[cid][bid] = normalized;
      return normalized;
    }
    if (!options?.create || !book) return null;
    if (!game.readings) game.readings = {};
    if (!game.readings[cid]) game.readings[cid] = {};
    const record = normalizeReadingRecord({}, book);
    game.readings[cid][bid] = record;
    return record;
  }
