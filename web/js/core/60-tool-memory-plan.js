// Slice: toolMemory、toolPlan. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/players.md
  function toolMemory(game, args) {
    const action = String(args.action || 'list');
    game.memories = normalizeMemories(game.memories);
    const characterId = String(args.character_id || '').trim();
    const thread = activeThread(game);
    if (action === 'list') {
      const ids = characterId
        ? [slugify(characterId)]
        : aiPlayers(game).filter((id) => !thread || thread.present.includes(id));
      return toolResult(true, ids.map((id) => {
        const ch = game.characters[id];
        if (!ch) return `${id}: missing character`;
        const memories = (game.memories || []).filter((memory) => memory.characterId === id);
        const hint = memories.length >= MEMORY_COMPACT_THRESHOLD
          ? `\n  ⚠ 已超过 ${MEMORY_COMPACT_THRESHOLD} 条，请用 memory compact 归档旧记忆（保留最近 ${MEMORY_COMPACT_KEEP} 条左右）。`
          : '';
        return `${ch.id} (${ch.name}) — ${memories.length} memories${hint}\n${memories.length ? memories.map((memory) => `${memory.id} ${memoryLine(memory)}`).join('\n') : '  (empty)'}`;
      }).join('\n\n'));
    }

    const ch = characterById(game, characterId);
    if (thread && !thread.present.includes(ch.id)) {
      throw new Error(`${ch.name} is not in the current line (${thread.name}); memory changes must happen in their scene`);
    }
    const p = game.players[ch.id] || {};
    if (p.controller !== 'ai') throw new Error(`${ch.name} is not AI-controlled; human characters use their own memory and inventory notes`);

    if (action === 'compact') {
      const all = (game.memories || []).filter((entry) => entry.characterId === ch.id);
      const keep = clamp(intOr(args.keep, MEMORY_COMPACT_KEEP), 1, 60);
      if (all.length <= keep) {
        return toolResult(true, `${ch.name} has ${all.length} memories; nothing to compact (keep ${keep})`);
      }
      const text = normalizeItemDescription(args.summary || args.text, MAX_MEMORY_TEXT);
      if (!text) throw new Error('compact requires a summary of the older memories');
      const keepIds = new Set(all.slice(-keep).map((entry) => entry.id));
      game.memories = (game.memories || []).filter((entry) => entry.characterId !== ch.id || keepIds.has(entry.id));
      const summary = normalizeMemoryEntry({
        characterId: ch.id,
        kind: 'summary',
        text,
        importance: 5,
        confidence: 'certain',
        source: 'compact',
        session: game.state.session.number,
        createdAt: nowIso()
      }, ch.id);
      if (!summary) throw new Error('compact summary is invalid');
      game.memories.unshift(summary);
      touchGame(game);
      return toolResult(true, `compacted ${all.length - keep} memories on ${ch.name} into ${summary.id}; kept the newest ${keep}`);
    }

    if (action === 'add') {
      const memory = normalizeMemoryEntry({
        characterId: ch.id,
        kind: args.kind,
        text: args.text || args.memory,
        importance: args.importance,
        confidence: args.confidence,
        source: 'dm',
        session: game.state.session.number,
        createdAt: nowIso()
      }, ch.id);
      if (!memory) throw new Error('memory text is required');
      const count = (game.memories || []).filter((entry) => entry.characterId === ch.id).length;
      if (count >= MAX_MEMORIES_PER_CHARACTER) throw new Error(`${ch.name} already has ${MAX_MEMORIES_PER_CHARACTER} memories`);
      game.memories.push(memory);
      touchGame(game);
      return toolResult(true, `added memory ${memory.id} to ${ch.name}: ${memoryLine(memory)}`);
    }

    const memory = (game.memories || []).find((entry) => entry.id === args.memory_id && entry.characterId === ch.id);
    if (!memory) throw new Error(`memory not found on ${ch.name}: ${args.memory_id || '(none)'}`);

    if (action === 'update') {
      if (args.kind !== undefined) memory.kind = normalizeMemoryKind(args.kind);
      if (args.text !== undefined) {
        const text = normalizeItemDescription(args.text, MAX_MEMORY_TEXT);
        if (!text) throw new Error('memory text cannot be empty');
        memory.text = text;
      }
      if (args.importance !== undefined) memory.importance = clamp(intOr(args.importance, memory.importance), 1, 5);
      if (args.confidence !== undefined) memory.confidence = normalizeMemoryConfidence(args.confidence);
      touchGame(game);
      return toolResult(true, `updated memory ${memory.id} on ${ch.name}: ${memoryLine(memory)}`);
    }

    if (action === 'delete') {
      game.memories = (game.memories || []).filter((entry) => entry.id !== memory.id);
      touchGame(game);
      return toolResult(true, `deleted memory ${memory.id} from ${ch.name}`);
    }

    throw new Error(`unknown memory action: ${action}`);
  }

  function toolPlan(game, args) {
    const action = String(args.action || 'list');
    const thread = activeThread(game);
    game.plans = normalizePlans(game.plans);

    if (action === 'list') {
      const plans = plansForThread(game, thread?.id).filter((plan) => !thread || thread.present.includes(plan.characterId));
      if (!plans.length) return toolResult(true, 'no plans for this line');
      return toolResult(true, plans.map((plan) => {
        const name = game.characters[plan.characterId]?.name || plan.characterId;
        return `${plan.characterId} (${name}) [${plan.status}] 目标：${plan.goal || '—'}；下一步：${plan.next || '—'}${plan.risks ? `；风险/退路：${plan.risks}` : ''}${plan.threadId ? ` @ ${plan.threadId}` : ''}`;
      }).join('\n'));
    }

    if (action === 'clear') {
      const id = slugify(args.character_id || args.id || '');
      if (!id) throw new Error('clear requires character_id');
      if (!game.plans[id]) throw new Error(`no plan for ${id}`);
      delete game.plans[id];
      touchGame(game);
      return toolResult(true, `plan cleared for ${id}`);
    }

    if (action === 'set') {
      const id = slugify(args.character_id || args.id || '');
      const ch = game.characters[id];
      if (!ch) throw new Error(`character not found: ${id}`);
      const p = game.players[id] || {};
      if (p.controller !== 'ai') throw new Error(`${ch.name} is not AI-controlled; plans are for AI players`);
      if (thread && !thread.present.includes(id)) {
        throw new Error(`${ch.name} is not in the current line (${thread.name}); plans must be set in their scene`);
      }
      const plan = normalizePlan({
        characterId: id,
        threadId: args.thread_id !== undefined ? args.thread_id : (thread?.id || ''),
        goal: args.goal !== undefined ? args.goal : game.plans[id]?.goal,
        next: args.next !== undefined ? args.next : (args.next_action !== undefined ? args.next_action : game.plans[id]?.next),
        risks: args.risks !== undefined ? args.risks : game.plans[id]?.risks,
        status: args.status || game.plans[id]?.status || 'active',
        updatedAt: nowIso()
      });
      if (!plan) throw new Error('plan needs goal or next');
      game.plans[id] = plan;
      touchGame(game);
      return toolResult(true, `plan for ${ch.name}: [${plan.status}] ${plan.goal || '—'} → ${plan.next || '—'}${plan.risks ? ` (risk: ${plan.risks})` : ''}`);
    }

    throw new Error(`unknown plan action: ${action}`);
  }
