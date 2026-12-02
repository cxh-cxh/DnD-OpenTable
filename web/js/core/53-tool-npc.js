// Slice: toolNpc 与世界文件双写. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/characters-and-adaptation.md
  function syncNpcWorldFile(game, npc, args, thread, actor = 'dm1') {
    const pathValue = `world/npcs/${slugify(npc.id)}.md`;
    let file = worldFileByPath(game, npc.file || pathValue);
    if (file?.archived) {
      file = worldRestore(game, { path: file.path, base_rev: file.rev }, { actor, threadId: thread?.id });
    }
    if (!file) {
      file = worldWrite(game, {
        path: pathValue,
        kind: 'npc',
        title: npc.name || npc.id,
        summary: oneLine(npc.notes || npc.attitude || 'NPC', 500),
        body: npc.notes || `# ${npc.name || npc.id}\n`,
        visibility: 'dm',
        scope: 'global',
        meta: { npcId: npc.id, autoBody: true }
      }, { actor, threadId: thread?.id, keepAutoBody: true });
      npc.file = file.path;
      return;
    }
    npc.file = file.path;
    if (args.name !== undefined && file.title !== npc.name) {
      file = worldWrite(game, { path: file.path, title: npc.name, base_rev: file.rev }, { actor, threadId: thread?.id });
    }
    if (args.notes === undefined) return;
    const summary = oneLine(npc.notes, 500);
    if (file.meta?.autoBody) {
      worldWrite(game, { path: file.path, summary, body: String(npc.notes || ''), base_rev: file.rev }, { actor, threadId: thread?.id, keepAutoBody: true });
    } else {
      worldAppend(game, { path: file.path, summary, text: `\n## 备注更新\n${String(npc.notes || '')}`, base_rev: file.rev }, { actor, threadId: thread?.id });
    }
  }

  function toolNpc(game, args, ctx) {
    const action = String(args.action || 'list');
    const npcs = game.state.npcs;
    const thread = activeThread(game);
    if (action === 'list') {
      if (!npcs.length) return toolResult(true, 'no NPCs tracked');
      return toolResult(true, npcs.map((n) => `${n.id}\t${n.name}\t${n.attitude || 'neutral'}\t${n.location || ''}${n.inScene ? `\t[在场:${n.threadId || '?'}]` : ''}${n.status ? `\t${n.status}` : ''}${n.file ? `\t${n.file}` : ''}`).join('\n'));
    }
    if (action === 'add' || action === 'set') {
      const id = slugify(args.id || args.name || '');
      if (!id) throw new Error('NPC id or name is required');
      let npc = npcs.find((n) => n.id === id);
      if (action === 'add' && npc) throw new Error(`NPC already exists: ${id}`);
      if (npc?.inScene && npc.threadId && thread && npc.threadId !== thread.id) {
        throw new Error(`${npc.name} is in another line (${npc.threadId}); move them with the thread tools first`);
      }
      if (action === 'add') {
        const existingFile = worldFileByPath(game, `world/npcs/${id}.md`);
        if (existingFile?.archived) {
          worldRestore(game, { path: existingFile.path, base_rev: existingFile.rev }, { actor: 'dm1', threadId: thread?.id });
        }
      }
      const existed = !!npc;
      const beforeNpc = npc ? deepClone(npc) : null;
      if (!npc) {
        npc = { id, name: args.name || id, attitude: 'neutral', location: thread?.location || '', notes: '' };
        npcs.push(npc);
      }
      for (const key of ['name', 'attitude', 'location', 'notes', 'status', 'agenda', 'nextActionAt']) {
        if (args[key] !== undefined) npc[key] = args[key];
      }
      if (args.in_scene !== undefined) {
        npc.inScene = !!args.in_scene;
        npc.threadId = npc.inScene ? (thread?.id || '') : '';
      }
      if (args.in_scene === false || ['dead', 'missing'].includes(String(npc.status || '').toLowerCase())) {
        interruptReadingSessionsForNpc(game, npc, 'interrupt', thread?.clock, `${npc.name} left the scene`);
      }
      try {
        syncNpcWorldFile(game, npc, args, thread);
      } catch (e) {
        if (existed) Object.assign(npc, beforeNpc);
        else game.state.npcs = npcs.filter((entry) => entry !== npc);
        throw e;
      }
      touchGame(game);
      return toolResult(true, `NPC ${action === 'add' ? 'added' : 'updated'}: ${npc.id} — ${npc.name} (${npc.attitude})${npc.inScene ? ` [在场:${npc.threadId || '?'}]` : ''}`);
    }
    if (action === 'delete') {
      const id = slugify(args.id || '');
      const npc = npcs.find((n) => n.id === id);
      if (!npc) throw new Error(`NPC not found: ${id}`);
      interruptReadingSessionsForNpc(game, npc, 'interrupt', thread?.clock, `${npc.name} left the scene`);
      const file = worldFileByPath(game, npc.file || `world/npcs/${slugify(npc.id)}.md`);
      if (file && !file.archived) worldArchive(game, { path: file.path, base_rev: file.rev, reason: 'npc deleted' }, { actor: 'dm1', threadId: thread?.id });
      game.state.npcs = npcs.filter((n) => n.id !== id);
      touchGame(game);
      return toolResult(true, `NPC deleted: ${id}`);
    }
    throw new Error(`unknown npc action: ${action}`);
  }
