// Slice: World FS 规范化、建库、种子、写/归档/置顶. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/world-fs.md
  /* ------------------------------------------------------------------ */
  /* World FS                                                           */
  /* ------------------------------------------------------------------ */

  function worldPathKind(pathValue) {
    let p;
    try {
      p = normalizeContentPath(pathValue);
    } catch {
      return '';
    }
    if (!p.startsWith('world/') || !/\.md$/i.test(p)) return '';
    for (const [kind, prefix] of Object.entries(WORLD_KIND_PREFIX)) {
      if (p.startsWith(prefix)) return kind;
    }
    return '';
  }

  function worldDefaultVisibility(kind, pathValue) {
    if (kind === 'handout') return 'players';
    if (kind === 'note' && ['world/notes/campaign.md', 'world/notes/campaign-card.md'].includes(pathValue)) return 'players';
    return 'dm';
  }

  function worldHeadings(body) {
    return uniqueStrings(String(body || '').split(/\r?\n/)
      .filter((line) => /^#{1,3}\s+/.test(line))
      .map((line) => line.replace(/^#{1,3}\s+/, '').trim()), 200, 160);
  }

  function normalizeWorldFile(raw, pathHint) {
    const src = isPlainObject(raw) ? deepClone(raw) : {};
    let p;
    try {
      p = normalizeContentPath(src.path || pathHint || '');
    } catch {
      return null;
    }
    const kind = oneLine(src.kind, 40);
    if (!WORLD_KINDS.includes(kind) || worldPathKind(p) !== kind) return null;
    const body = String(src.body == null ? '' : src.body).slice(0, MAX_WORLD_FILE_CHARS);
    const base = p.split('/').pop().replace(/\.md$/i, '');
    const title = oneLine(src.title || src.name || base, MAX_WORLD_TITLE_CHARS) || base;
    const summary = truncate(oneLine(src.summary || body.replace(/^#+\s*/, ''), MAX_WORLD_SUMMARY_CHARS), MAX_WORLD_SUMMARY_CHARS);
    const rawThreadId = oneLine(src.threadId !== undefined ? src.threadId : src.thread_id, 80);
    if (src.scope === 'thread' && !rawThreadId) return null;
    const scope = src.scope === 'thread' ? 'thread' : 'global';
    const threadId = scope === 'thread' ? rawThreadId : '';
    const visibility = WORLD_VISIBILITIES.includes(src.visibility)
      ? src.visibility
      : worldDefaultVisibility(kind, p);
    return {
      path: p,
      kind,
      title,
      summary,
      tags: uniqueStrings(src.tags, MAX_WORLD_TAGS, 40),
      aliases: uniqueStrings(src.aliases, MAX_WORLD_ALIASES, 80),
      body,
      scope,
      threadId,
      knownTo: uniqueStrings(src.knownTo, 80, 80),
      visibility: src.secret ? 'dm' : visibility,
      secret: !!src.secret,
      meta: isPlainObject(src.meta) ? deepClone(src.meta) : {},
      rev: Math.max(1, intOr(src.rev, 1)),
      createdAt: oneLine(src.createdAt, 40) || nowIso(),
      updatedAt: oneLine(src.updatedAt, 40) || nowIso(),
      createdBy: oneLine(src.createdBy, 40) || 'dm1',
      updatedBy: oneLine(src.updatedBy, 40) || oneLine(src.createdBy, 40) || 'dm1',
      archived: !!src.archived,
      archivedAt: oneLine(src.archivedAt, 40) || null,
      archiveReason: oneLine(src.archiveReason, 300) || ''
    };
  }

  function normalizeWorldFs(raw) {
    const src = isPlainObject(raw) ? raw : {};
    const files = {};
    let active = 0;
    let archived = 0;
    for (const [key, value] of Object.entries(isPlainObject(src.files) ? src.files : {})) {
      if (active + archived >= MAX_WORLD_FILES_TOTAL) break;
      const file = normalizeWorldFile({ ...(isPlainObject(value) ? value : {}), path: value?.path || key }, key);
      if (!file) continue;
      if (file.archived) {
        if (archived >= MAX_WORLD_FILES_ARCHIVED) continue;
        archived++;
      } else {
        if (active >= MAX_WORLD_FILES_ACTIVE) continue;
        active++;
      }
      files[file.path] = file;
    }
    const recent = (Array.isArray(src.recent) ? src.recent : [])
      .filter(isPlainObject)
      .slice(-MAX_WORLD_RECENT)
      .map((entry) => ({
        id: oneLine(entry.id, 80) || uid('wf'),
        path: oneLine(entry.path, 240),
        action: ['create', 'update', 'append', 'archive', 'restore'].includes(entry.action) ? entry.action : 'update',
        summary: truncate(oneLine(entry.summary, 500), 500),
        at: oneLine(entry.at, 40) || nowIso(),
        threadId: oneLine(entry.threadId, 80),
        createdBy: oneLine(entry.createdBy, 40) || 'dm1'
      }));
    const pins = {};
    for (const [threadId, list] of Object.entries(isPlainObject(src.pins) ? src.pins : {})) {
      const id = oneLine(threadId, 80);
      if (id) pins[id] = uniqueStrings(list, 40, 240);
    }
    return {
      version: WORLD_FS_VERSION,
      files,
      recent,
      pins,
      seq: Math.max(0, intOr(src.seq, 0)),
      seededScenarioId: oneLine(src.seededScenarioId, 120) || '',
      migratedAt: oneLine(src.migratedAt, 40) || null
    };
  }

  function worldFileByPath(game, pathValue) {
    let p;
    try {
      p = normalizeContentPath(pathValue);
    } catch {
      return null;
    }
    return game?.worldFs?.files?.[p] || null;
  }

  function worldCampaignCard(game) {
    return worldFileByPath(game, 'world/notes/campaign-card.md');
  }

  function worldCardBody(game) {
    const c = game?.state?.campaign || {};
    const adventure = game?.scenario?.files?.['dm/adventure.md'] || '';
    return [
      `# ${c.name || 'Campaign'}`,
      '',
      c.premise || '',
      c.tone ? `\nTone: ${c.tone}` : '',
      adventure ? `\n${truncate(adventure, 600)}` : ''
    ].join('\n').trim();
  }

  function worldFileFrontmatter(file) {
    const lines = ['---'];
    lines.push(`title: ${file.title}`);
    lines.push(`kind: ${file.kind}`);
    lines.push(`summary: ${file.summary}`);
    if (file.tags.length) lines.push(`tags: ${JSON.stringify(file.tags)}`);
    if (file.aliases.length) lines.push(`aliases: ${JSON.stringify(file.aliases)}`);
    lines.push(`scope: ${file.scope}`);
    lines.push(`visibility: ${file.visibility}`);
    lines.push(`rev: ${file.rev}`);
    if (file.archived) lines.push('archived: true');
    lines.push('---');
    return lines.join('\n');
  }

  // 将 sessionPlan.keyEvents 投影成 DM-only 的 world/events/plan-*.md。
  // 只补建缺失文件：DM 对事件卡的编辑不会被覆盖；完整事件正文仍留在
  // scenario/adventure.md，这里只做只读投影。
  function seedScenarioEvents(game, put) {
    let created = 0;
    const plan = Array.isArray(game?.scenario?.sessionPlan) ? game.scenario.sessionPlan : [];
    for (const session of plan) {
      if (!isPlainObject(session) || !session.id) continue;
      for (const event of Array.isArray(session.keyEvents) ? session.keyEvents : []) {
        if (!isPlainObject(event) || !event.id) continue;
        const path = scenarioEventFilePath(session.id, event.id);
        if (game.worldFs.files[path]) continue;
        const trigger = eventTriggerText(session, event);
        const description = String(event.description || '');
        const body = [
          '【使用方式】参考节拍，不是必做清单；按玩家行动决定是否发生；事件未发生不发放 XP。',
          '',
          `【触发】${trigger}`,
          '',
          `【完整事件】${description || '（未提供完整事件正文）'}`
        ].join('\n');
        const file = put(path, {
          kind: 'event',
          title: oneLine(event.label, 160) || oneLine(event.id, 120),
          summary: trigger,
          body,
          visibility: 'dm',
          scope: 'global',
          createdBy: 'system',
          meta: {
            sessionId: session.id,
            eventId: event.id,
            kind: event.kind || 'other',
            xp: Math.max(0, intOr(event.xp, 0)),
            questId: event.questId || '',
            once: event.once !== false,
            autoBody: true
          }
        });
        if (file) created += 1;
      }
    }
    return created;
  }

  function ensureWorldFs(game, options) {
    if (!isPlainObject(game.worldFs)) {
      game.worldFs = { version: WORLD_FS_VERSION, files: {}, recent: [], pins: {}, seq: 0, migratedAt: null };
    }
    game.worldFs = normalizeWorldFs(game.worldFs);
    const put = (pathValue, raw) => {
      if (game.worldFs.files[pathValue]) return game.worldFs.files[pathValue];
      if (!worldCapacity(game).canCreate) return null;
      const file = normalizeWorldFile({ ...raw, path: pathValue }, pathValue);
      if (!file) return null;
      game.worldFs.files[pathValue] = file;
      return file;
    };

    if (!game.worldFs.files['world/notes/campaign.md'] && game.campaignNotes) {
      put('world/notes/campaign.md', {
        kind: 'note', title: 'Campaign Notes', summary: oneLine(game.campaignNotes, 500),
        body: game.campaignNotes, visibility: 'players', scope: 'global'
      });
    }
    if (!game.worldFs.files['world/notes/dm.md']) {
      const dmNotes = String(game.state?.dmNotes || '');
      put('world/notes/dm.md', {
        kind: 'note', title: 'DM Notes', summary: oneLine(dmNotes, 500),
        body: dmNotes, visibility: 'dm', scope: 'global'
      });
    }
    if (!game.worldFs.files['world/notes/campaign-card.md']) {
      const body = worldCardBody(game);
      put('world/notes/campaign-card.md', {
        kind: 'note', title: 'Campaign Card', summary: oneLine(body, 500),
        body, visibility: 'players', scope: 'global', meta: { role: 'campaign-card', autoGenerated: true }
      });
    }
    seedWorldFromScenario(game);
    seedScenarioEvents(game, put);
    for (const npc of game.state?.npcs || []) {
      if (!npc?.id || !npc.notes || npc.file) continue;
      const pathValue = `world/npcs/${slugify(npc.id)}.md`;
      const file = put(pathValue, {
        kind: 'npc', title: npc.name || npc.id, summary: oneLine(npc.notes, 500),
        body: npc.notes, visibility: 'dm', scope: 'global', meta: { npcId: npc.id, autoBody: true }
      });
      if (file) npc.file = pathValue;
    }
    for (const file of Object.values(game.worldFs.files)) {
      if (file.kind !== 'npc') continue;
      const npcId = oneLine(file.meta?.npcId, 80) || file.path.split('/').pop().replace(/\.md$/i, '');
      const npc = (game.state?.npcs || []).find((entry) => entry.id === npcId);
      if (!npc) continue;
      file.title = npc.name || file.title;
      file.meta = {
        ...file.meta,
        npcId,
        status: npc.status || '',
        location: npc.location || '',
        attitude: npc.attitude || ''
      };
      if (npc.notes && file.meta?.autoBody) file.summary = oneLine(npc.notes, 500);
    }
    if (!game.worldFs.migratedAt) game.worldFs.migratedAt = nowIso();
    return game.worldFs;
  }

  const WORLD_SEED_DIRS = {
    location: 'locations',
    route: 'routes',
    npc: 'npcs',
    faction: 'factions',
    book: 'books',
    lore: 'lore',
    handout: 'handouts',
    item: 'items'
  };

  function seedWorldFromScenario(game) {
    const seed = game?.scenario?.worldSeed;
    if (!isPlainObject(seed)) return [];
    const scenarioId = oneLine(game.scenario.id, 120);
    if (!scenarioId || game.worldFs.seededScenarioId === scenarioId) return [];
    const locationTitleById = new Map(
      (Array.isArray(seed.locations) ? seed.locations : [])
        .filter((l) => l && l.id)
        .map((l) => [l.id, l.title || l.id])
    );
    const created = [];
    for (const [plural, kind] of Object.entries({
      locations: 'location',
      routes: 'route',
      npcs: 'npc',
      factions: 'faction',
      books: 'book',
      lore: 'lore',
      handouts: 'handout',
      items: 'item'
    })) {
      for (const entity of Array.isArray(seed[plural]) ? seed[plural] : []) {
        if (!entity || !WORLD_KINDS.includes(kind)) continue;
        const id = slugify(entity.id || entity.title || `${kind}-${created.length + 1}`);
        if (!id) continue;
        const pathValue = `world/${WORLD_SEED_DIRS[kind]}/${id}.md`;
        let file = worldFileByPath(game, pathValue);
        if (!file) {
          if (!worldCapacity(game).canCreate) continue;
          file = normalizeWorldFile({
            path: pathValue,
            kind,
            title: entity.title || id,
            summary: entity.summary || '',
            aliases: entity.aliases || [],
            body: entity.body || '',
            tags: entity.tags || [],
            scope: 'global',
            visibility: entity.visibility || (kind === 'handout' ? 'players' : 'dm'),
            secret: !!entity.secret,
            meta: { ...(isPlainObject(entity.meta) ? entity.meta : {}), source: 'scenario', scenarioId: game.scenario.id },
            createdBy: 'scenario',
            updatedBy: 'scenario'
          }, pathValue);
          if (!file) continue;
          game.worldFs.files[pathValue] = file;
          created.push(pathValue);
        }
        if (kind === 'npc') {
          const npcId = slugify(entity.meta?.npcId || entity.id || entity.title || id);
          if (!npcId) continue;
          game.state.npcs = Array.isArray(game.state.npcs) ? game.state.npcs : [];
          let npc = game.state.npcs.find((entry) => entry.id === npcId);
          if (!npc) {
            npc = {
              id: npcId,
              name: entity.title || npcId,
              attitude: entity.meta?.attitude || 'neutral',
              location: entity.meta?.location
                || locationTitleById.get(entity.meta?.locationId)
                || entity.meta?.locationId
                || '',
              notes: entity.summary || '',
              file: pathValue
            };
            game.state.npcs.push(npc);
          } else {
            npc.file = pathValue;
            if (!npc.notes && entity.summary) npc.notes = entity.summary;
          }
        }
        if (kind === 'book') {
          const bookId = slugify(entity.meta?.bookId || entity.id || entity.title || id);
          const book = (game.state.books || []).find((entry) => entry.id === bookId);
          if (book) book.file = pathValue;
        }
      }
    }
    game.worldFs.seededScenarioId = scenarioId;
    return created;
  }

  function worldCapacity(game) {
    const files = Object.values(game?.worldFs?.files || {});
    const archived = files.filter((file) => file?.archived).length;
    const active = files.length - archived;
    return {
      active,
      archived,
      total: files.length,
      canCreate: active < MAX_WORLD_FILES_ACTIVE && files.length < MAX_WORLD_FILES_TOTAL
    };
  }

  function worldRecordChange(game, pathValue, action, summary, options) {
    if (!game.worldFs) ensureWorldFs(game);
    const file = worldFileByPath(game, pathValue);
    const fileThreadId = file?.scope === 'thread' ? oneLine(file.threadId, 80) : '';
    const hasThread = !!options && Object.prototype.hasOwnProperty.call(options, 'threadId');
    const threadId = fileThreadId || (hasThread ? oneLine(options.threadId, 80) : oneLine(game.state?.activeThreadId, 80));
    const entry = {
      id: uid('wf'),
      path: pathValue,
      action,
      summary: truncate(oneLine(summary, 500), 500),
      at: nowIso(),
      threadId,
      createdBy: oneLine(options?.actor, 40) || 'dm1'
    };
    game.worldFs.recent.push(entry);
    if (game.worldFs.recent.length > MAX_WORLD_RECENT) {
      game.worldFs.recent.splice(0, game.worldFs.recent.length - MAX_WORLD_RECENT);
    }
    if (file?.scope !== 'thread') {
      appendWorldLog(game, {
        kind: 'other',
        summary: `[world] ${action} ${pathValue}${entry.summary ? ` — ${entry.summary}` : ''}`,
        threadId,
        tags: ['world-file', action]
      });
    }
    return entry;
  }

  function worldSyncNpcSummary(game, file) {
    if (file?.kind !== 'npc') return;
    const id = oneLine(file.meta?.npcId, 80) || slugify(file.path.split('/').pop().replace(/\.md$/i, ''));
    if (!id) return;
    file.meta.npcId = id;
    const npc = (game.state?.npcs || []).find((entry) => entry.id === id);
    if (npc) npc.notes = file.summary;
  }

  function worldAccessible(game, file, options) {
    if (!file) return false;
    if (options?.internal) return true;
    const threadId = options?.threadId !== undefined ? options.threadId : worldThreadId(game, undefined);
    return worldVisibleToThread(file, threadId, true);
  }

  function worldWrite(game, args, options) {
    const a = isPlainObject(args) ? args : {};
    let pathValue;
    try {
      pathValue = normalizeContentPath(a.path);
    } catch (e) {
      throw new Error(`world_write invalid path: ${e.message}`);
    }
    if (!game.worldFs) ensureWorldFs(game);
    const existing = worldFileByPath(game, pathValue);
    const kind = oneLine(a.kind, 40) || existing?.kind || '';
    if (!WORLD_KINDS.includes(kind) || worldPathKind(pathValue) !== kind) {
      throw new Error(`world_write kind/path mismatch: ${kind || '(missing)'} / ${pathValue}`);
    }
    if (existing?.archived) throw new Error(`world file is archived; restore it first: ${pathValue}`);
    if (existing && !worldAccessible(game, existing, options)) {
      throw new Error(`world file is not visible in this thread: ${pathValue}`);
    }
    const requestedScope = a.scope !== undefined ? a.scope : existing?.scope;
    const requestedThreadId = a.thread_id !== undefined ? a.thread_id : (a.threadId !== undefined ? a.threadId : existing?.threadId);
    if (requestedScope === 'thread' && !oneLine(requestedThreadId, 80)) {
      throw new Error('world_write thread scope requires thread_id');
    }
    if (!existing) {
      const cap = worldCapacity(game);
      if (!cap.canCreate) throw new Error(`world file capacity reached (${cap.active} active, ${cap.total} total); archive or export first`);
    }
    if (existing && a.base_rev === undefined) {
      throw new Error(`world_write conflict: revision required for ${pathValue} (current rev ${existing.rev})`);
    }
    if (existing && intOr(a.base_rev, -1) !== existing.rev) {
      throw new Error(`world_write conflict: ${pathValue} is rev ${existing.rev}, expected ${a.base_rev}`);
    }

    const mode = a.mode === 'replace' ? 'replace' : 'patch';
    if (mode === 'replace' && (a.body === undefined || a.title === undefined || a.summary === undefined)) {
      throw new Error('world_write replace requires title, summary and body');
    }
    const now = nowIso();
    let next;
    if (!existing || mode === 'replace') {
      const body = String(a.body == null ? '' : a.body);
      if (body.length > MAX_WORLD_FILE_CHARS) throw new Error(`world file body exceeds ${MAX_WORLD_FILE_CHARS} chars`);
      const meta = isPlainObject(a.meta) ? deepClone(a.meta) : {};
      if (a.body !== undefined && options?.keepAutoBody !== true) meta.autoBody = false;
      next = normalizeWorldFile({
        ...a,
        path: pathValue,
        kind,
        scope: requestedScope,
        threadId: requestedThreadId,
        body,
        meta,
        rev: existing ? existing.rev + 1 : 1,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
        createdBy: existing?.createdBy || oneLine(options?.actor, 40) || 'dm1',
        updatedBy: oneLine(options?.actor, 40) || 'dm1',
        archived: false,
        archivedAt: null,
        archiveReason: ''
      }, pathValue);
    } else {
      const body = a.body !== undefined ? String(a.body) : existing.body;
      if (body.length > MAX_WORLD_FILE_CHARS) throw new Error(`world file body exceeds ${MAX_WORLD_FILE_CHARS} chars`);
      const meta = { ...existing.meta };
      if (isPlainObject(a.meta)) Object.assign(meta, deepClone(a.meta));
      if (a.body !== undefined && options?.keepAutoBody !== true) meta.autoBody = false;
      next = normalizeWorldFile({
        ...existing,
        title: a.title !== undefined ? a.title : existing.title,
        summary: a.summary !== undefined ? a.summary : existing.summary,
        tags: a.tags !== undefined ? a.tags : existing.tags,
        aliases: a.aliases !== undefined ? a.aliases : existing.aliases,
        body,
        scope: requestedScope,
        threadId: requestedThreadId,
        knownTo: a.known_to !== undefined ? a.known_to : existing.knownTo,
        visibility: a.visibility !== undefined ? a.visibility : existing.visibility,
        secret: a.secret !== undefined ? a.secret : existing.secret,
        meta,
        rev: existing.rev + 1,
        updatedAt: now,
        updatedBy: oneLine(options?.actor, 40) || 'dm1'
      }, pathValue);
    }
    if (!next) throw new Error(`world_write could not normalize ${pathValue}`);
    if (next.kind === 'npc' && !next.meta.npcId) {
      next.meta.npcId = slugify(next.path.split('/').pop().replace(/\.md$/i, ''));
    }
    game.worldFs.files[pathValue] = next;
    worldSyncNpcSummary(game, next);
    worldRecordChange(game, pathValue, existing ? 'update' : 'create', next.summary, options);
    touchGame(game);
    return next;
  }

  function worldAppend(game, args, options) {
    const a = isPlainObject(args) ? args : {};
    const existing = worldFileByPath(game, a.path);
    if (!existing) throw new Error(`world file not found: ${a.path}`);
    if (!worldAccessible(game, existing, options)) throw new Error(`world file is not visible in this thread: ${a.path}`);
    if (existing.archived) throw new Error(`world file is archived; restore it first: ${existing.path}`);
    if (a.base_rev !== undefined && intOr(a.base_rev, -1) !== existing.rev) {
      throw new Error(`world_append conflict: ${existing.path} is rev ${existing.rev}, expected ${a.base_rev}`);
    }
    const text = String(a.text == null ? a.body == null ? '' : a.body : a.text);
    if (!text.trim()) throw new Error('world_append text is required');
    const body = `${existing.body}${existing.body.endsWith('\n') ? '' : '\n'}${text}`;
    if (body.length > MAX_WORLD_FILE_CHARS) throw new Error(`world file body exceeds ${MAX_WORLD_FILE_CHARS} chars`);
    const meta = { ...existing.meta };
    if (options?.keepAutoBody !== true) meta.autoBody = false;
    const next = normalizeWorldFile({
      ...existing,
      body,
      summary: a.summary !== undefined ? a.summary : existing.summary,
      meta,
      rev: existing.rev + 1,
      updatedAt: nowIso(),
      updatedBy: oneLine(options?.actor, 40) || 'dm1'
    }, existing.path);
    game.worldFs.files[existing.path] = next;
    worldSyncNpcSummary(game, next);
    worldRecordChange(game, existing.path, 'append', next.summary, options);
    touchGame(game);
    return next;
  }

  function worldArchive(game, args, options) {
    const a = isPlainObject(args) ? args : {};
    const existing = worldFileByPath(game, a.path);
    if (!existing) throw new Error(`world file not found: ${a.path}`);
    if (!worldAccessible(game, existing, options)) throw new Error(`world file is not visible in this thread: ${a.path}`);
    if (a.base_rev !== undefined && intOr(a.base_rev, -1) !== existing.rev) {
      throw new Error(`world_archive conflict: ${existing.path} is rev ${existing.rev}, expected ${a.base_rev}`);
    }
    if (!existing.archived && worldCapacity(game).archived >= MAX_WORLD_FILES_ARCHIVED) {
      throw new Error(`world archive capacity reached (${MAX_WORLD_FILES_ARCHIVED}); export or remove old archives first`);
    }
    const next = normalizeWorldFile({
      ...existing,
      rev: existing.rev + 1,
      archived: true,
      archivedAt: nowIso(),
      archiveReason: oneLine(a.reason, 300),
      updatedAt: nowIso(),
      updatedBy: oneLine(options?.actor, 40) || 'dm1'
    }, existing.path);
    game.worldFs.files[existing.path] = next;
    worldRecordChange(game, existing.path, 'archive', a.reason || existing.summary, options);
    touchGame(game);
    return next;
  }

  function worldRestore(game, args, options) {
    const a = isPlainObject(args) ? args : {};
    const existing = worldFileByPath(game, a.path);
    if (!existing) throw new Error(`world file not found: ${a.path}`);
    if (!worldAccessible(game, existing, options)) throw new Error(`world file is not visible in this thread: ${a.path}`);
    if (a.base_rev !== undefined && intOr(a.base_rev, -1) !== existing.rev) {
      throw new Error(`world_restore conflict: ${existing.path} is rev ${existing.rev}, expected ${a.base_rev}`);
    }
    const cap = worldCapacity(game);
    if (cap.active >= MAX_WORLD_FILES_ACTIVE || cap.total >= MAX_WORLD_FILES_TOTAL) {
      throw new Error(`world file capacity reached (${cap.active} active, ${cap.total} total); export or archive first`);
    }
    const next = normalizeWorldFile({
      ...existing,
      rev: existing.rev + 1,
      archived: false,
      archivedAt: null,
      archiveReason: '',
      updatedAt: nowIso(),
      updatedBy: oneLine(options?.actor, 40) || 'dm1'
    }, existing.path);
    game.worldFs.files[existing.path] = next;
    worldRecordChange(game, existing.path, 'restore', next.summary, options);
    touchGame(game);
    return next;
  }

  function worldPin(game, args) {
    const a = isPlainObject(args) ? args : {};
    const file = worldFileByPath(game, a.path);
    if (!file) throw new Error(`world file not found: ${a.path}`);
    const threadId = oneLine(a.thread_id || a.threadId || game.state?.activeThreadId, 80);
    if (!threadId) throw new Error('world_pin thread_id is required');
    if (!worldVisibleToThread(file, threadId, true)) throw new Error(`world file is not visible in this thread: ${file.path}`);
    if (!game.worldFs.pins[threadId]) game.worldFs.pins[threadId] = [];
    if (!game.worldFs.pins[threadId].includes(file.path)) {
      if (game.worldFs.pins[threadId].length >= 40) throw new Error('world_pin limit reached (40)');
      game.worldFs.pins[threadId].push(file.path);
    }
    touchGame(game);
    return file;
  }

  function worldUnpin(game, args) {
    const a = isPlainObject(args) ? args : {};
    const threadId = oneLine(a.thread_id || a.threadId || game.state?.activeThreadId, 80);
    if (!threadId || !game.worldFs.pins[threadId]) return false;
    let target = '';
    try { target = normalizeContentPath(a.path || ''); } catch { return false; }
    const before = game.worldFs.pins[threadId].length;
    game.worldFs.pins[threadId] = game.worldFs.pins[threadId].filter((pathValue) => pathValue !== target);
    const after = game.worldFs.pins[threadId].length;
    if (!after) delete game.worldFs.pins[threadId];
    touchGame(game);
    return after < before;
  }

  function worldNextSeq(game) {
    if (!game.worldFs) ensureWorldFs(game);
    game.worldFs.seq = Math.max(0, intOr(game.worldFs.seq, 0)) + 1;
    return game.worldFs.seq;
  }

  function worldRotateKind(game, kind, maxActive) {
    if (!game.worldFs) ensureWorldFs(game);
    const active = Object.values(game.worldFs.files)
      .filter((file) => file.kind === kind && !file.archived)
      // Scenario plan projections are regenerated from sessionPlan and must not
      // be auto-archived by the runtime event/brief rotation.
      .filter((file) => !(file.kind === 'event' && file.meta?.autoBody === true))
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.path).localeCompare(String(b.path)));
    const remove = Math.max(0, active.length - Math.max(0, intOr(maxActive, 0)));
    const archived = [];
    for (const file of active.slice(0, remove)) {
      worldArchive(game, { path: file.path, base_rev: file.rev, reason: `auto-rotated ${kind}` }, { internal: true, actor: 'system' });
      archived.push(file.path);
    }
    return archived;
  }
