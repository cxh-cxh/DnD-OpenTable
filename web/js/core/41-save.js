// Slice: 世界校验、备份/恢复、profile、导出/导入. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/security-and-keys.md
  function validateWorldState(game, options) {
    const problems = [];
    const w = game?.state?.world;
    if (!isPlainObject(w)) return ['world state is missing'];
    if (!Number.isInteger(w.day) || w.day < 1) problems.push('world.day must be a positive integer');
    if (!Number.isInteger(w.minute) || w.minute < 0 || w.minute > 1439) problems.push('world.minute must be 0-1439');
    if (options?.beforeClock && diffWorldClock(options.beforeClock, w) < 0) {
      problems.push('world clock moved backwards');
    }
    if ((game.worldLog || []).length > MAX_WORLD_LOG) problems.push('worldLog is too large');
    if ((game.worldEvents || []).length > MAX_WORLD_EVENTS) problems.push('worldEvents is too large');
    for (const skip of game.timeSkips || []) {
      if (!['pending', 'approved', 'modified', 'rejected'].includes(skip.status)) {
        problems.push(`time skip ${skip.id} has an invalid status`);
      }
    }
    for (const journey of Object.values(game.journeys || {})) {
      if (!['traveling', 'paused', 'arrived', 'cancelled'].includes(journey.status)) {
        problems.push(`journey ${journey.id} has an invalid status`);
      }
      if (journey.remainingMinutes < 0 || journey.remainingMinutes > TRAVEL_MAX_DURATION) {
        problems.push(`journey ${journey.id} has an invalid remaining time`);
      }
      if (!threadById(game, journey.threadId)) {
        problems.push(`journey ${journey.id} points at a missing thread`);
      }
    }
    return problems;
  }

  function backupGame(game, label) {
    const snapshot = {
      id: uid('backup'),
      label: label || `Backup ${formatDate(nowIso())}`,
      createdAt: nowIso(),
      state: deepClone(game.state),
      characters: deepClone(game.characters),
      offstageCharacters: deepClone(game.offstageCharacters || {}),
      players: deepClone(game.players),
      memories: deepClone(game.memories || []),
      readings: deepClone(game.readings || {}),
      plans: deepClone(game.plans || {}),
      survival: deepClone(game.survival || {}),
      waits: deepClone(game.waits || {}),
      pausedWaits: deepClone(game.pausedWaits || {}),
      journeys: deepClone(game.journeys || {}),
      lastWakes: deepClone(game.lastWakes || {}),
      worldLog: deepClone(game.worldLog || []),
      worldLogSeq: intOr(game.worldLogSeq, 0),
      worldEvents: deepClone(game.worldEvents || []),
      worldEventSeq: intOr(game.worldEventSeq, 0),
      worldBrief: deepClone(game.worldBrief || null),
      worldTurns: deepClone(game.worldTurns || []),
      timeSkips: deepClone(game.timeSkips || []),
      worldTurnDue: deepClone(game.worldTurnDue || null),
      rolls: deepClone(game.rolls),
      sessions: deepClone(game.sessions),
      chat: deepClone(game.chat),
      worldFs: deepClone(game.worldFs || null),
      campaignNotes: game.campaignNotes,
      activeCharacterId: game.activeCharacterId,
      rulesetId: game.rulesetId,
      scenario: deepClone(game.scenario),
      xpAwards: deepClone(game.xpAwards || []),
      levelUps: deepClone(game.levelUps || []),
      sessionEventClaims: deepClone(game.sessionEventClaims || {}),
      questXpClaims: deepClone(game.questXpClaims || {})
    };
    game.backups.unshift(snapshot);
    if (game.backups.length > 12) game.backups.length = 12;
    touchGame(game);
    return snapshot;
  }

  function restoreBackup(game, backupId) {
    const b = game.backups.find((x) => x.id === backupId);
    if (!b) throw new Error('backup not found');
    game.state = ensureCampaign(b.state);
    if (b.rulesetId) game.rulesetId = normalizeRulesetId(b.rulesetId);
    if (isPlainObject(b.scenario)) game.scenario = deepClone(b.scenario);
    game.state.campaign.rulesetId = game.rulesetId || game.state.campaign.rulesetId;
    game.characters = deepClone(b.characters);
    game.offstageCharacters = normalizeOffstageCharacters(b.offstageCharacters || {}, game);
    game.players = b.players ? sanitizePlayersMap(b.players) : game.players;
    game.memories = normalizeMemories(b.memories);
    game.readings = normalizeReadings(b.readings, game.characters, game.state.books);
    game.plans = normalizePlans(b.plans);
    game.waits = normalizeWaits(b.waits);
    game.pausedWaits = normalizePausedWaits(b.pausedWaits, game);
    game.journeys = normalizeJourneys(b.journeys, game);
    game.lastWakes = normalizeLastWakes(b.lastWakes);
    game.worldLog = normalizeWorldLog(b.worldLog, b.worldLogSeq);
    game.worldLogSeq = Math.max(intOr(b.worldLogSeq, 0), ...game.worldLog.map((entry) => intOr(entry.seq, 0)), 0);
    game.worldEvents = normalizeWorldEvents(b.worldEvents);
    game.worldEventSeq = Math.max(intOr(b.worldEventSeq, 0), ...game.worldEvents.map((event) => intOr(event.seq, 0)), 0);
    game.worldBrief = normalizeWorldBrief(b.worldBrief);
    game.worldTurns = normalizeWorldTurns(b.worldTurns);
    game.timeSkips = normalizeTimeSkips(b.timeSkips);
    game.worldTurnDue = normalizeWorldTurnDue(b.worldTurnDue);
    game.rolls = deepClone(b.rolls);
    game.sessions = deepClone(b.sessions);
    game.xpAwards = Array.isArray(b.xpAwards) ? deepClone(b.xpAwards) : [];
    game.levelUps = Array.isArray(b.levelUps) ? deepClone(b.levelUps) : [];
    game.sessionEventClaims = isPlainObject(b.sessionEventClaims) ? deepClone(b.sessionEventClaims) : {};
    game.questXpClaims = isPlainObject(b.questXpClaims) ? deepClone(b.questXpClaims) : {};
    game.chat = deepClone(b.chat);
    game.worldFs = normalizeWorldFs(b.worldFs);
    game.campaignNotes = b.campaignNotes || '';
    ensureWorldFs(game);
    game.activeCharacterId = b.activeCharacterId || game.activeCharacterId;
    ensureThreads(game);
    game.survival = normalizeSurvivalState(b.survival, game);
    touchGame(game);
    return game;
  }

  function campaignHasStarted(game) {
    return (game?.chat || []).some((message) => ['dm', 'player', 'ai-player'].includes(message.role));
  }

  function activeHumans(game) {
    return Object.entries(game.players)
      .filter(([, p]) => p.controller === 'human')
      .map(([id]) => id)
      .filter((id) => game.characters[id]);
  }

  function aiPlayers(game) {
    return Object.entries(game.players)
      .filter(([, p]) => p.controller === 'ai')
      .map(([id]) => id)
      .filter((id) => game.characters[id]);
  }

  function resolveProfile(base, override) {
    if (!override) return { ...base };
    return { ...base, ...override };
  }

  function playerProfile(game, charId, settings) {
    const base = settings?.assignments?.player || settings?.api?.player || {};
    const override = game.players?.[charId]?.api || null;
    return resolveProfile(base, override);
  }

  // Character-level overrides reference a provider and optionally a model.
  // They must never carry a base URL, key or extra headers.
  function sanitizePlayerApiOverride(raw) {
    if (!isPlainObject(raw)) return null;
    const out = {};
    if (typeof raw.providerId === 'string' && raw.providerId.trim()) out.providerId = raw.providerId.trim();
    if (typeof raw.model === 'string' && raw.model.trim()) out.model = raw.model.trim();
    if (Number.isFinite(Number(raw.temperature)) && raw.temperature !== '') out.temperature = Number(raw.temperature);
    if (Number.isFinite(Number(raw.maxTokens)) && raw.maxTokens !== '') out.maxTokens = Math.max(1, Math.trunc(Number(raw.maxTokens)));
    return Object.keys(out).length ? out : null;
  }

  function sanitizePlayersMap(raw) {
    if (!isPlainObject(raw)) return raw;
    const out = deepClone(raw);
    for (const p of Object.values(out)) {
      if (isPlainObject(p)) p.api = sanitizePlayerApiOverride(p.api);
    }
    return out;
  }

  function gameStats(game) {
    const chars = Object.values(game.characters || {});
    return {
      characters: chars.length,
      humans: activeHumans(game).length,
      ai: aiPlayers(game).length,
      quests: (game.state.quests || []).length,
      npcs: (game.state.npcs || []).length,
      rolls: (game.rolls || []).length,
      messages: (game.chat || []).length,
      backups: (game.backups || []).length,
      worldFiles: Object.keys(game.worldFs?.files || {}).length,
      worldChars: Object.values(game.worldFs?.files || {}).reduce((n, file) => n + String(file?.body || '').length, 0)
    };
  }

  /* ------------------------------------------------------------------ */
  /* Export / import                                                    */
  /* ------------------------------------------------------------------ */

  const SECRET_FIELDS = new Set(['apikey', 'api_key', 'authorization', 'x-api-key', 'extraheaders', 'extra_headers']);

  // Remove credential-shaped fields anywhere in a save or export. API keys
  // should never reach game state in the first place; this is defence in depth
  // for imported/legacy files and for data typed into notes.
  function scrubSecretFields(value) {
    if (Array.isArray(value)) {
      for (const item of value) scrubSecretFields(item);
      return value;
    }
    if (!isPlainObject(value)) return value;
    for (const key of Object.keys(value)) {
      if (SECRET_FIELDS.has(key.toLowerCase())) {
        delete value[key];
        continue;
      }
      scrubSecretFields(value[key]);
    }
    return value;
  }

  function scrubSecretValues(value, secrets) {
    const list = (secrets || []).filter((s) => typeof s === 'string' && s.length >= 6);
    if (!list.length) return value;
    const scrub = (s) => {
      let out = s;
      for (const secret of list) out = out.split(secret).join('[已隐藏]');
      return out;
    };
    const walk = (node) => {
      if (typeof node === 'string') return scrub(node);
      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) node[i] = walk(node[i]);
        return node;
      }
      if (isPlainObject(node)) {
        for (const key of Object.keys(node)) node[key] = walk(node[key]);
        return node;
      }
      return node;
    };
    return walk(value);
  }

  function normalizeReasoningTrace(raw) {
    const entries = [];
    for (const value of Array.isArray(raw) ? raw.slice(-10) : []) {
      if (!isPlainObject(value)) continue;
      let budget = 60000;
      const calls = [];
      for (const call of (Array.isArray(value.calls) ? value.calls : []).slice(-12)) {
        if (!isPlainObject(call)) continue;
        const reasoning = [];
        const seen = new Set();
        for (const part of (Array.isArray(call.reasoning) ? call.reasoning : []).slice(0, 20)) {
          if (!isPlainObject(part) || budget <= 0) continue;
          const text = truncate(String(part.text || ''), Math.min(20000, budget));
          if (!text || seen.has(text)) continue;
          seen.add(text);
          reasoning.push({ kind: oneLine(part.kind, 40) || 'reasoning', text });
          budget -= text.length;
        }
        if (reasoning.length) {
          calls.push({
            phase: oneLine(call.phase, 20) || 'main',
            finishReason: oneLine(call.finishReason, 60),
            reasoning
          });
        }
      }
      if (!calls.length) continue;
      entries.push({
        id: oneLine(value.id, 80) || uid('reason'),
        at: oneLine(value.at, 40) || nowIso(),
        day: Math.max(1, intOr(value.day, 1)),
        minute: clamp(intOr(value.minute, 0), 0, 1439),
        actor: ['dm1', 'dm2', 'ai'].includes(value.actor) ? value.actor : 'dm1',
        characterId: oneLine(value.characterId, 80),
        actorName: oneLine(value.actorName, 120),
        threadId: oneLine(value.threadId, 80),
        roundId: oneLine(value.roundId, 80),
        model: oneLine(value.model, 120),
        provider: oneLine(value.provider, 40),
        calls
      });
    }
    return entries.slice(-10);
  }

  function recordReasoningTrace(game, entry) {
    if (!game) return null;
    const normalizedEntry = normalizeReasoningTrace([entry])[0];
    if (!normalizedEntry) return null;
    game.meta = isPlainObject(game.meta) ? game.meta : {};
    const list = normalizeReasoningTrace(game.meta.reasoningTrace);
    list.push(normalizedEntry);
    game.meta.reasoningTrace = list.slice(-10);
    touchGame(game);
    return normalizedEntry;
  }

  function stripSecrets(game, secrets) {
    const clean = deepClone(game);
    clean.backups = [];
    if (isPlainObject(clean.meta)) delete clean.meta.reasoningTrace;
    scrubSecretFields(clean);
    scrubSecretValues(clean, secrets);
    if (clean.players) {
      for (const p of Object.values(clean.players)) {
        p.api = sanitizePlayerApiOverride(p.api);
      }
    }
    return clean;
  }

  function exportSave(game, options) {
    return {
      format: FORMAT_SAVE,
      version: 1,
      exportedAt: nowIso(),
      app: { name: APP_NAME, version: VERSION },
      game: stripSecrets(game, options?.secrets)
    };
  }

  // Lossless serializer for canonical saves/<path>/save.json files. Unlike exportSave it
  // keeps backups, chat, rolls, sessions and worldFs; it only removes
  // credential-shaped fields. `meta.savePath` is stamped by the reader, never
  // trusted from file content, so it is stripped on write.
  function exportLocalSave(game) {
    const copy = scrubSecretFields(deepClone(game));
    if (isPlainObject(copy?.meta)) delete copy.meta.savePath;
    return {
      format: FORMAT_SAVE,
      version: 1,
      exportedAt: nowIso(),
      app: { name: APP_NAME, version: VERSION },
      game: copy
    };
  }

  // Read a canonical save file: dnd-open-save wrapper, a dnd-open-game bare
  // game, or a bare {state, characters} object. `ensureGame` normalises and
  // preserves the id; meta.savePath is removed so the caller stamps the real
  // relative path.
  function readSaveGame(data) {
    if (!isPlainObject(data)) throw new Error('save file is not a JSON object');
    let raw = null;
    if (data.format === FORMAT_SAVE && isPlainObject(data.game)) raw = data.game;
    else if (data.format === FORMAT_GAME) raw = data;
    else if (data.state && data.characters) raw = data;
    else throw new Error('unrecognised save format');
    const game = ensureGame(raw);
    if (isPlainObject(game.meta)) delete game.meta.savePath;
    return game;
  }

  function importSave(data, options) {
    if (!isPlainObject(data)) throw new Error('save file is not a JSON object');
    let raw = null;
    if (data.format === FORMAT_SAVE && data.game) raw = deepClone(data.game);
    else if (data.format === FORMAT_GAME) raw = deepClone(data);
    else if (data.state && data.characters) raw = deepClone(data);
    else if (data.campaign && data.world) {
      // A bare original campaign.json; characters can be imported later.
      raw = {
        state: data,
        characters: {},
        players: {},
        rolls: [],
        sessions: [],
        campaignNotes: ''
      };
    } else if (data.campaign && Array.isArray(data.characters)) {
      // The format produced by tools/convert-save.mjs (dnd-open-for-cli).
      const chars = {};
      for (const ch of data.characters) {
        const norm = normalizeCharacter(ch);
        chars[norm.id] = norm;
      }
      raw = {
        state: data.campaign,
        characters: chars,
        players: defaultPlayers(chars),
        rolls: data.rolls || [],
        sessions: data.sessions || [],
        campaignNotes: data.campaignNotes || ''
      };
    } else {
      throw new Error('unrecognised save format');
    }
    const game = ensureGame(raw);
    scrubSecretFields(game);
    scrubSecretValues(game, options?.secrets);
    game.id = `${slugify(game.title || 'imported')}-${Date.now().toString(36)}`;
    game.meta = { ...(game.meta || {}), source: 'import' };
    delete game.meta.savePath;
    game.chat.push({
      id: uid('msg'),
      ts: nowIso(),
      role: 'system',
      text: `已导入战役「${game.title}」。`,
      meta: { includeInHistory: false }
    });
    return game;
  }

  function exportForCli(game, options) {
    const secrets = options?.secrets;
    return {
      format: 'dnd-open-for-cli',
      version: 1,
      exportedAt: nowIso(),
      campaign: scrubSecretValues(scrubSecretFields(deepClone(game.state)), secrets),
      characters: scrubSecretValues(scrubSecretFields(Object.values(deepClone(game.characters))), secrets),
      rolls: scrubSecretValues(scrubSecretFields(deepClone(game.rolls)), secrets),
      sessions: scrubSecretValues(scrubSecretFields(deepClone(game.sessions)), secrets),
      worldFiles: scrubSecretValues(scrubSecretFields(deepClone(Object.values(game.worldFs?.files || {}))), secrets),
      campaignNotes: scrubSecretValues(game.campaignNotes || '', secrets)
    };
  }

  function exportRollsJsonl(game, options) {
    const visible = (game.rolls || []).filter((record) => !record?.secret);
    const text = visible.map((r) => JSON.stringify(r)).join('\n') + (visible.length ? '\n' : '');
    return scrubSecretValues(text, options?.secrets);
  }

  function gameToMarkdown(game, options) {
    const lines = [];
    lines.push(`# ${game.title}`);
    lines.push('');
    lines.push(`**战役**：${game.state.campaign.name} · **系统**：${game.state.campaign.system}`);
    lines.push(`**当前**：${worldLine(game.state)}`);
    lines.push('');
    lines.push('## 队伍');
    for (const id of game.state.party) {
      const ch = game.characters[id];
      if (!ch) continue;
      const p = game.players[id] || {};
      lines.push(`- **${ch.name}**（${CONTROLLER_LABELS[p.controller] || '?'}）— ${characterSummary(ch)}`);
    }
    lines.push('');
    lines.push('## 任务');
    for (const q of game.state.quests || []) {
      const progress = questProgress(q);
      lines.push(`- [${q.status}] ${q.title}${q.objective ? ` — ${q.objective}` : ''}${progress.total ? ` (${progress.done}/${progress.total})` : ''}`);
      for (const stage of q.stages || []) lines.push(`  - [${stage.status}] ${stage.text}`);
    }
    lines.push('');
    lines.push('## 时钟');
    for (const [name, c] of Object.entries(game.state.clocks || {})) lines.push(`- ${c.label || name}: ${c.value}/${c.max}`);
    lines.push('');
    lines.push('## Session 日志');
    for (const s of game.sessions || []) {
      lines.push('');
      lines.push(s.content.trim());
    }
    lines.push('');
    lines.push('## 桌面记录');
    for (const m of game.chat || []) {
      if (m.role === 'roll') lines.push(`- 🎲 ${m.text.split('\n')[0]}`);
      else if (m.role === 'quest') lines.push(`- 📜 ${m.text}`);
      else if (m.role === 'inventory') lines.push(`- 🎒 ${m.text}`);
      else if (m.role === 'shop') lines.push(`- 🛒 ${m.text}`);
      else if (m.role === 'dispatch') lines.push(`- ✉ ${m.text}${m.meta?.body ? `：${m.meta.body}` : ''}`);
      else if (m.role === 'handout') lines.push(`- **手札：${m.title}**`);
      else if (m.role === 'system') lines.push(`- *${m.text}*`);
      else if (m.role === 'error') lines.push(`- **错误**：${m.text}`);
      else if (m.role === 'dm') lines.push(`- **DM**：${String(m.text).replace(/\n/g, ' ')}`);
      else {
        const name = game.characters[m.characterId]?.name || m.author || '玩家';
        lines.push(`- **${name}**：${String(m.text).replace(/\n/g, ' ')}`);
      }
    }
    lines.push('');
    return scrubSecretValues(lines.join('\n'), options?.secrets);
  }
