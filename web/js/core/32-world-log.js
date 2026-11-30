// Slice: 聊天/roll、session、世界日志、事件、简报、时间跳. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/world-fs.md
  function pushChat(game, message) {
    const threadId = oneLine(message.threadId, 80) || game.state.activeThreadId || 'main';
    const thread = threadById(game, threadId)
      || (game.state.threads || []).find((entry) => entry.id === threadId);
    let witnesses = message.witnesses;
    if (witnesses === undefined) {
      if (message.meta?.private && message.characterId) witnesses = [message.characterId];
      else if (message.meta?.global) witnesses = null;
      else witnesses = thread?.present?.slice() ?? null;
    }
    const msg = {
      id: message.id || uid('msg'),
      ts: message.ts || nowIso(),
      role: message.role || 'system',
      ...message,
      threadId,
      witnesses
    };
    game.chat.push(msg);
    touchGame(game);
    return msg;
  }

  function pushRoll(game, record, options) {
    game.rolls.push(record);
    if (!options?.secret && !record?.secret) {
      pushChat(game, {
        role: 'roll',
        author: 'dice',
        record,
        text: formatRollRecord(record),
        threadId: options?.threadId
      });
    }
    return record;
  }

  function currentSession(game) {
    let s = game.sessions.find((x) => x.number === game.state.session.number);
    if (!s) {
      s = {
        number: game.state.session.number,
        title: game.state.session.title,
        file: '',
        content: `# Session ${game.state.session.number} — ${game.state.session.title}\n\n`
      };
      game.sessions.push(s);
      game.sessions.sort((a, b) => a.number - b.number);
    }
    return s;
  }

  function addSessionEntry(game, text) {
    const s = currentSession(game);
    if (!s.content.endsWith('\n')) s.content += '\n';
    s.content += `- **${formatClockTime()}** ${text}\n`;
    game.state.campaign.lastPlayed = nowIso();
    touchGame(game);
    return s;
  }

  function startNewSession(game, title) {
    game.state.session.number = Number(game.state.session.number || 0) + 1;
    game.state.session.title = title;
    game.state.session.log = `sessions/${String(game.state.session.number).padStart(3, '0')}-${slugify(title)}.md`;
    const content = `# Session ${game.state.session.number} — ${title}\n\n`;
    game.sessions.push({ number: game.state.session.number, title, file: '', content });
    game.sessions.sort((a, b) => a.number - b.number);
    touchGame(game);
    return game.state.session;
  }

  function normalizeWorldLogEntry(raw) {
    const e = isPlainObject(raw) ? raw : {};
    const summary = oneLine(e.summary || e.text, 1000);
    if (!summary) return null;
    const at = isPlainObject(e.at) ? e.at : {};
    const kind = WORLD_LOG_KINDS.includes(e.kind) ? e.kind : 'scene';
    return {
      id: oneLine(e.id, 80) || uid('log'),
      seq: Math.max(0, intOr(e.seq, 0)),
      threadId: oneLine(e.threadId, 80),
      at: {
        day: Math.max(1, intOr(at.day, 1)),
        minute: normalizeMinute(at.minute, 480)
      },
      kind,
      summary,
      location: oneLine(e.location, 160),
      actors: uniqueStrings(e.actors, 20, 80),
      secret: !!e.secret,
      tags: uniqueStrings(e.tags, 12, 40),
      changes: isPlainObject(e.changes) ? deepClone(e.changes) : null,
      createdAt: oneLine(e.createdAt, 40) || nowIso()
    };
  }

  function normalizeWorldLog(raw, startSeq) {
    const list = Array.isArray(raw) ? raw.slice(-MAX_WORLD_LOG) : [];
    const out = [];
    for (const item of list) {
      const entry = normalizeWorldLogEntry(item);
      if (entry) out.push(entry);
    }
    out.sort((a, b) => intOr(a.seq, 0) - intOr(b.seq, 0));
    let next = Math.max(0, intOr(startSeq, 0));
    for (const entry of out) {
      if (!entry.seq) entry.seq = ++next;
      else next = Math.max(next, entry.seq);
    }
    return out;
  }

  function appendWorldLog(game, raw) {
    game.worldLog = normalizeWorldLog(game.worldLog, game.worldLogSeq);
    game.worldLogSeq = Math.max(0, intOr(game.worldLogSeq, 0));
    for (const entry of game.worldLog) game.worldLogSeq = Math.max(game.worldLogSeq, entry.seq);
    const thread = threadById(game, raw?.threadId || game.state.activeThreadId);
    const current = thread ? thread.clock : worldClockSnapshot(game.state.world);
    const entry = normalizeWorldLogEntry({
      ...(raw || {}),
      seq: game.worldLogSeq + 1,
      threadId: raw?.threadId || thread?.id || '',
      at: raw?.at || { day: current.day, minute: current.minute },
      location: raw?.location || thread?.location || game.state.world.currentLocation
    });
    if (!entry) throw new Error('world log summary is required');
    game.worldLogSeq = entry.seq;
    game.worldLog.push(entry);
    if (game.worldLog.length > MAX_WORLD_LOG) game.worldLog.splice(0, game.worldLog.length - MAX_WORLD_LOG);
    touchGame(game);
    return entry;
  }

  function recentWorldLog(game, options) {
    const opts = options || {};
    const since = intOr(opts.sinceSeq, 0);
    const limit = clamp(intOr(opts.limit, 40), 1, 200);
    return (game.worldLog || [])
      .filter((entry) => intOr(entry.seq, 0) > since)
      .slice(-limit);
  }

  function formatWorldLogEntry(entry) {
    if (!entry) return '';
    const at = entry.at || {};
    const when = `第 ${Math.max(1, intOr(at.day, 1))} 天 ${formatClockMinutes(at.minute)}`;
    const where = entry.location ? ` @ ${entry.location}` : '';
    const thread = entry.threadId ? ` [${entry.threadId}]` : '';
    const secret = entry.secret ? ' [秘密]' : '';
    return `#${entry.seq} ${when} [${entry.kind}]${thread}${where}${secret}\n${entry.summary}`;
  }

  function normalizeWorldEvent(raw) {
    const e = isPlainObject(raw) ? raw : {};
    const text = oneLine(e.text, 600);
    if (!text) return null;
    const scope = ['global', 'region', 'location'].includes(e.scope)
      ? e.scope
      : (e.location ? 'location' : e.region ? 'region' : 'global');
    const at = isPlainObject(e.at) ? e.at : {};
    return {
      id: oneLine(e.id, 80) || uid('event'),
      seq: Math.max(0, intOr(e.seq, 0)),
      at: {
        day: Math.max(1, intOr(at.day, 1)),
        minute: normalizeMinute(at.minute, 480)
      },
      scope,
      location: oneLine(e.location, 160),
      region: oneLine(e.region, 160),
      text,
      importance: clamp(intOr(e.importance, 3), 1, 5),
      expiresAt: isPlainObject(e.expiresAt)
        ? {
            day: Math.max(1, intOr(e.expiresAt.day, 1)),
            minute: normalizeMinute(e.expiresAt.minute, 480)
          }
        : null,
      source: oneLine(e.source, 40) || 'dm2',
      createdAt: oneLine(e.createdAt, 40) || nowIso()
    };
  }

  function normalizeWorldEvents(raw) {
    const list = Array.isArray(raw) ? raw.slice(-MAX_WORLD_EVENTS) : [];
    const out = [];
    for (const item of list) {
      const event = normalizeWorldEvent(item);
      if (event) out.push(event);
    }
    out.sort((a, b) => intOr(a.seq, 0) - intOr(b.seq, 0));
    let next = 0;
    for (const event of out) {
      if (!event.seq) event.seq = ++next;
      else next = Math.max(next, event.seq);
    }
    return out;
  }

  function appendWorldEvent(game, raw) {
    game.worldEvents = normalizeWorldEvents(game.worldEvents);
    let next = Math.max(0, intOr(game.worldEventSeq, 0));
    for (const event of game.worldEvents) next = Math.max(next, event.seq);
    const current = worldClockSnapshot(game.state.world);
    const event = normalizeWorldEvent({
      ...(raw || {}),
      seq: next + 1,
      at: raw?.at || { day: current.day, minute: current.minute }
    });
    if (!event) throw new Error('world event text is required');
    game.worldEventSeq = event.seq;
    game.worldEvents.push(event);
    if (game.worldEvents.length > MAX_WORLD_EVENTS) game.worldEvents.splice(0, game.worldEvents.length - MAX_WORLD_EVENTS);
    touchGame(game);
    return event;
  }

  function activeWorldEvents(game, options) {
    const opts = options || {};
    const w = game.state.world;
    const now = clockToAbsolute(w);
    const limit = clamp(intOr(opts.limit, 8), 1, 50);
    return (game.worldEvents || [])
      .filter((event) => {
        if (event.expiresAt && clockToAbsolute(event.expiresAt) <= now) return false;
        if (event.scope === 'global') return true;
        if (event.scope === 'region') return !event.region || event.region === w.region;
        return !event.location || event.location === w.currentLocation;
      })
      .sort((a, b) => intOr(a.seq, 0) - intOr(b.seq, 0))
      .slice(-limit);
  }

  function normalizeWorldBrief(raw) {
    if (raw == null || raw === '') return null;
    const source = typeof raw === 'string' ? { text: raw } : raw;
    if (!isPlainObject(source)) return null;
    const text = String(source.text || '').trim();
    if (!text) return null;
    const at = isPlainObject(source.at) ? source.at : null;
    return {
      text: truncate(text, MAX_WORLD_BRIEF),
      at: at
        ? {
            day: Math.max(1, intOr(at.day, 1)),
            minute: normalizeMinute(at.minute, 480)
          }
        : null,
      updatedAt: oneLine(source.updatedAt, 40) || nowIso()
    };
  }

  function setWorldBrief(game, text, at) {
    const brief = normalizeWorldBrief({
      text,
      at: at || worldClockSnapshot(game.state.world),
      updatedAt: nowIso()
    });
    game.worldBrief = brief;
    touchGame(game);
    return brief;
  }

  function normalizeWorldTurn(raw) {
    const t = isPlainObject(raw) ? raw : {};
    const text = oneLine(t.summary, 2000);
    if (!text) return null;
    return {
      id: oneLine(t.id, 80) || uid('worldturn'),
      at: isPlainObject(t.at)
        ? {
            day: Math.max(1, intOr(t.at.day, 1)),
            minute: normalizeMinute(t.at.minute, 480)
          }
        : null,
      beat: Math.max(0, intOr(t.beat, 0)),
      kind: t.kind === 'time-skip' ? 'time-skip' : 'world',
      summary: text,
      createdAt: oneLine(t.createdAt, 40) || nowIso()
    };
  }

  function normalizeWorldTurns(raw) {
    return (Array.isArray(raw) ? raw : [])
      .map(normalizeWorldTurn)
      .filter(Boolean)
      .slice(0, MAX_WORLD_TURNS);
  }

  function appendWorldTurn(game, raw) {
    game.worldTurns = normalizeWorldTurns(game.worldTurns);
    const w = game.state.world;
    const entry = normalizeWorldTurn({
      ...(raw || {}),
      at: raw?.at || { day: w.day, minute: w.minute },
      beat: raw?.beat !== undefined ? raw.beat : w.beat
    });
    if (!entry) return null;
    game.worldTurns.unshift(entry);
    if (game.worldTurns.length > MAX_WORLD_TURNS) game.worldTurns.length = MAX_WORLD_TURNS;
    touchGame(game);
    return entry;
  }

  function normalizeTimeSkip(raw) {
    const s = isPlainObject(raw) ? raw : {};
    const from = isPlainObject(s.from) ? s.from : null;
    const to = isPlainObject(s.to) ? s.to : null;
    if (!from || !to) return null;
    const status = ['pending', 'approved', 'modified', 'rejected'].includes(s.status) ? s.status : 'pending';
    const out = {
      id: oneLine(s.id, 80) || uid('skip'),
      requestedBy: oneLine(s.requestedBy, 80),
      from: {
        day: Math.max(1, intOr(from.day, 1)),
        minute: normalizeMinute(from.minute, 480)
      },
      to: {
        day: Math.max(1, intOr(to.day, 1)),
        minute: normalizeMinute(to.minute, 480)
      },
      reason: oneLine(s.reason, 1000),
      activities: (Array.isArray(s.activities) ? s.activities : []).slice(0, 12).map((a) => ({
        characterId: oneLine(a?.characterId || a?.character_id || a?.id, 80),
        activity: oneLine(a?.activity || a?.text, 240)
      })).filter((a) => a.activity),
      conditions: uniqueStrings(s.conditions, 12, 200),
      status,
      actualTo: isPlainObject(s.actualTo)
        ? {
            day: Math.max(1, intOr(s.actualTo.day, 1)),
            minute: normalizeMinute(s.actualTo.minute, 480)
          }
        : null,
      interruptedAt: isPlainObject(s.interruptedAt)
        ? {
            day: Math.max(1, intOr(s.interruptedAt.day, 1)),
            minute: normalizeMinute(s.interruptedAt.minute, 480)
          }
        : null,
      summary: truncate(String(s.summary || ''), 2000),
      decisionReason: oneLine(s.decisionReason, 1000),
      kind: ['time-skip', 'wait', 'travel'].includes(s.kind) ? s.kind : 'time-skip',
      survivalMode: s.survivalMode === 'paused' ? 'paused' : 'normal',
      wait: isPlainObject(s.wait)
        ? {
            activity: oneLine(s.wait.activity, 240),
            until: isPlainObject(s.wait.until) ? normalizeThreadClock(s.wait.until, from) : null,
            rest: ['short', 'long'].includes(s.wait.rest) ? s.wait.rest : '',
            satietyRecovery: s.wait.satietyRecovery == null ? null : clamp(numberOr(s.wait.satietyRecovery, 0), 0, SURVIVAL_MAX),
            energyRecovery: s.wait.energyRecovery == null ? null : clamp(numberOr(s.wait.energyRecovery, 0), 0, SURVIVAL_MAX),
            participants: uniqueStrings(s.wait.participants, 24, 80)
          }
        : null,
      travel: isPlainObject(s.travel) ? deepClone(s.travel) : null,
      createdAt: oneLine(s.createdAt, 40) || nowIso()
    };
    const survivalUpkeep = normalizeSurvivalUpkeep(s.survivalUpkeep || s.survival);
    if (survivalUpkeep.length) out.survivalUpkeep = survivalUpkeep;
    return out;
  }

  function normalizeTimeSkips(raw) {
    return (Array.isArray(raw) ? raw : [])
      .map(normalizeTimeSkip)
      .filter(Boolean)
      .slice(-MAX_TIME_SKIPS);
  }

  function normalizeWorldTurnDue(raw) {
    const d = isPlainObject(raw) ? raw : {};
    return {
      due: !!d.due,
      reasons: uniqueStrings(d.reasons, 8, 120),
      requestedAt: oneLine(d.requestedAt, 40) || null
    };
  }
