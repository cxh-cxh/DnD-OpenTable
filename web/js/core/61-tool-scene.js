// Slice: 内容工具、场景、手札、叙述、call_player / ask_party. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/players.md
  function toolReadContent(game, args, ctx) {
    const res = readContent(ctx.content, args.path, args);
    return toolResult(true, `[${res.path} — lines ${res.startLine}-${res.startLine + res.text.split('\n').length - 1} of ${res.totalLines}]\n${res.text}`);
  }

  function toolSearchContent(game, args, ctx) {
    const results = searchContent(ctx.content, args.query, args);
    if (!results.length) return toolResult(true, `no matches for "${args.query}"`);
    return toolResult(true, results.map((r) => [`## ${r.path}`, ...r.hits.map((h) => `L${h.line}: ${h.text}`)].join('\n')).join('\n\n'));
  }

  function toolListContent(game, args, ctx) {
    const entries = listContent(ctx.content, args.prefix);
    if (!entries.length) return toolResult(true, 'no matching content files');
    return toolResult(true, entries.map((e) => `${e.path} (${formatBytes(e.size)})${e.heading ? ` — ${e.heading}` : ''}`).join('\n'));
  }

  function toolSetScene(game, args) {
    const thread = activeThread(game);
    if (thread) {
      const beforeLocation = thread.location;
      if (args.location !== undefined && args.location !== null && args.location !== '') thread.location = String(args.location);
      if (args.region !== undefined && args.region !== null && args.region !== '') thread.region = String(args.region);
      if (beforeLocation !== thread.location) {
        interruptReadingSessionsForLocation(game, thread, beforeLocation, thread.location);
      }
      thread.updatedAt = nowIso();
      if (thread.kind === 'main') {
        game.state.world.currentLocation = thread.location;
        game.state.world.region = thread.region;
      }
      if (args.in_world_date) game.state.world.inWorldDate = String(args.in_world_date);
      const locationFile = worldFindLocation(game, thread.location, thread.id);
      if (game.worldFs?.pins?.[thread.id]) {
        for (const pathValue of [...game.worldFs.pins[thread.id]]) {
          const pinned = worldFileByPath(game, pathValue);
          if (pinned?.kind === 'location') worldUnpin(game, { path: pathValue, thread_id: thread.id });
        }
      }
      if (locationFile) worldPin(game, { path: locationFile.path, thread_id: thread.id });
      touchGame(game);
      return toolResult(true, `[${thread.name}] scene: ${beforeLocation} · ${formatWorldDate(game.state.world)} → ${thread.location} · ${formatWorldDate(game.state.world)}。时间推进请用 tick。`);
    }
    const before = deepClone(game.state.world);
    for (const [key, value] of Object.entries({
      currentLocation: args.location,
      region: args.region,
      inWorldDate: args.in_world_date
    })) {
      if (value !== undefined && value !== null && value !== '') game.state.world[key] = String(value);
    }
    touchGame(game);
    return toolResult(true, `scene: ${before.currentLocation} · ${formatWorldDate(before)} → ${game.state.world.currentLocation} · ${formatWorldDate(game.state.world)}。时间推进请用 tick。`);
  }

  function toolShowHandout(game, args) {
    const title = String(args.title || 'Handout').trim();
    const text = String(args.markdown || args.text || '').trim();
    if (!text) throw new Error('markdown is required');
    const thread = activeThread(game);
    const slug = slugify(title) || 'handout';
    const pathValue = `world/handouts/${slug}.md`;
    const existing = worldFileByPath(game, pathValue);
    if (existing) {
      worldAppend(game, {
        path: pathValue,
        summary: oneLine(text, 500),
        text: `\n\n---\n\n${text}`,
        base_rev: existing.rev
      }, { actor: 'dm1', threadId: thread?.id });
    } else {
      worldWrite(game, {
        path: pathValue,
        kind: 'handout',
        title,
        summary: oneLine(text, 500),
        body: text,
        visibility: 'players',
        scope: 'global'
      }, { actor: 'dm1', threadId: thread?.id });
    }
    pushChat(game, { role: 'handout', author: 'dm', title, text, threadId: thread?.id });
    return toolResult(true, `handout shown on ${thread ? `[${thread.name}]` : 'the table'}: ${title}`);
  }

  function toolNarrate(game, args, ctx) {
    const text = String(args.text || '').trim();
    if (!text) throw new Error('narrate requires text');
    const thread = activeThread(game);
    const threadId = ctx?.threadId || thread?.id || game.state.activeThreadId || 'main';
    const message = pushChat(game, {
      role: 'dm',
      author: 'DM',
      threadId,
      text,
      meta: { midTurn: true }
    });
    return toolResult(true, `mid-turn narration sent to [${thread?.name || threadId}]: ${truncate(text, 200)}`, {
      narrated: true,
      messageId: message.id,
      threadId
    });
  }

  function toolCallPlayer(game, args) {
    const id = slugify(args.character_id || args.id || '');
    const ch = game.characters[id];
    if (!ch) throw new Error(`character not found: ${id}`);
    const p = game.players[id] || { controller: 'dm', enabled: false };
    if (p.controller === 'human') throw new Error(`${ch.name} is controlled by the human player. Address the human in the main chat; do not act for them.`);
    if (p.controller === 'dm') throw new Error(`${ch.name} is a DM-controlled NPC; narrate their actions directly, no call_player needed.`);
    if (!p.enabled) throw new Error(`${ch.name} is an AI player but is currently disabled. Do not act for them; ask the table to enable them.`);
    const thread = activeThread(game);
    if (thread && !thread.present.includes(id) && !characterThread(game, id)) {
      thread.present.push(id);
    }
    if (thread && !thread.present.includes(id)) {
      throw new Error(`${ch.name} is not in the current line (${thread.name}); use the thread tool to move them or wait for their line`);
    }
    const wait = game.waits?.[id];
    if (wait) {
      throw new Error(`${ch.name} is waiting until ${worldClockText(wait.until)} (${wait.activity}); use thread wake first or let another active AI act`);
    }
    const scene = String(args.scene || '').trim();
    if (!scene) throw new Error('scene is required; describe only what this character can perceive');
    return toolResult(true, '', {
      deferred: {
        type: 'call_player',
        characterId: id,
        threadId: thread?.id || '',
        scene,
        private: !!args.private
      }
    });
  }

  function toolAskParty(game, args) {
    const mode = ['decision', 'declare', 'spotlight'].includes(args.mode) ? args.mode : 'declare';
    const thread = activeThread(game);
    const requested = uniqueStrings(args.character_ids, 12, 80);
    let ids = requested.length
      ? requested
      : aiPlayers(game).filter((id) => game.players[id]?.enabled && (!thread || thread.present.includes(id)));
    ids = ids.filter((id) => game.characters[id]);
    const skipped = ids.filter((id) => !!game.waits?.[id]);
    ids = ids.filter((id) => !game.waits?.[id]);
    if (!ids.length) {
      const names = skipped.map((id) => `${game.characters[id]?.name || id}（至 ${worldClockText(game.waits[id].until)}）`).join('、');
      throw new Error(names
        ? `ask_party has no active AI: waiting characters ${names}; use thread wake first`
        : 'ask_party needs at least one AI player in the current line');
    }
    if (mode === 'spotlight') ids = ids.slice(0, 1);
    for (const id of ids) {
      const ch = game.characters[id];
      const p = game.players[id] || {};
      if (p.controller !== 'ai') throw new Error(`${ch.name} is not an AI player; ask_party only addresses AI players`);
      if (!p.enabled) throw new Error(`${ch.name} is an AI player but is currently disabled`);
      if (thread && !thread.present.includes(id)) {
        throw new Error(`${ch.name} is not in the current line (${thread.name}); use thread to move them or wait for their line`);
      }
    }
    const scene = String(args.scene || '').trim();
    const question = String(args.question || '').trim();
    if (!scene && !question) throw new Error('ask_party requires scene or question');
    if (mode === 'decision' && !question) throw new Error('decision mode requires a question');
    const skippedNames = skipped.map((id) => `${game.characters[id]?.name || id}（至 ${worldClockText(game.waits[id].until)}）`);
    return toolResult(true, skippedNames.length ? `skipped waiting characters: ${skippedNames.join('、')}` : '', {
      deferred: {
        type: 'ask_party',
        mode,
        ids,
        threadId: thread?.id || '',
        scene,
        question,
        options: uniqueStrings(args.options, 8, 200),
        private: !!args.private,
        skipped: skippedNames
      }
    });
  }
