// Slice: executeTool / executeWorldTool 与公共结果封装. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  function characterById(game, id) {
    const clean = slugify(id || '');
    const ch = game.characters[clean];
    if (!ch) throw new Error(`character not found: ${clean}`);
    return ch;
  }

  function toolResult(ok, result, extra) {
    return { ok, result: String(result ?? ''), ...(extra || {}) };
  }

  function toolError(error) {
    return { ok: false, result: `ERROR: ${error?.message || error}` };
  }

  function executeTool(game, name, args, ctx) {
    const a = isPlainObject(args) ? args : {};
    try {
      switch (name) {
        case 'roll_dice': return toolRollDice(game, a, ctx);
        case 'roll_check': return toolRollCheck(game, a, ctx);
        case 'get_state': return toolGetState(game, a);
        case 'set_state': return toolSetState(game, a);
        case 'log_event': return toolLogEvent(game, a);
        case 'tick': {
          const result = toolTick(game, a, ctx);
          deliverDueDispatches(game);
          return result;
        }
        case 'request_time_skip': return toolRequestTimeSkip(game, a);
        case 'new_session': return toolNewSession(game, a);
        case 'advance_session': return toolAdvanceSession(game, a);
        case 'backup': return toolBackup(game, a);
        case 'encyclopedia': return toolEncyclopedia(game, a, ctx);
        case 'quest': return toolQuest(game, a);
        case 'npc': return toolNpc(game, a, ctx);
        case 'thread': {
          const result = toolThread(game, a, ctx);
          deliverDueDispatches(game);
          return result;
        }
        case 'travel': return toolTravel(game, a, ctx);
        case 'contact': return toolContact(game, a);
        case 'clock': return toolClock(game, a);
        case 'character': return toolCharacter(game, a);
        case 'companion': return toolCompanion(game, a, ctx);
        case 'survival': return toolSurvival(game, a);
        case 'book': return toolBook(game, a, ctx);
        case 'inventory': return toolInventory(game, a, ctx);
        case 'shop': return toolShop(game, a, ctx);
        case 'memory': return toolMemory(game, a);
        case 'plan': return toolPlan(game, a);
        case 'read_content': return toolReadContent(game, a, ctx);
        case 'search_content': return toolSearchContent(game, a, ctx);
        case 'list_content': return toolListContent(game, a, ctx);
        case 'world_index': {
          const all = worldIndex(game, { prefix: a.prefix, kind: a.kind, includeArchived: a.include_archived === true, threadId: ctx?.threadId });
          const limit = clamp(intOr(a.limit, 50), 1, 200);
          const entries = all.slice(0, limit);
          const extra = Math.max(0, all.length - entries.length);
          return toolResult(true, entries.length ? `${entries.map((entry) => `${entry.path} [${entry.kind}] — ${entry.title}: ${entry.summary}`).join('\n')}${extra ? `\n… 还有 ${extra} 个文件；用 prefix/kind/limit 缩小范围。` : ''}` : 'no world files');
        }
        case 'world_lookup': {
          const hits = worldLookup(game, { name: a.name, kind: a.kind, threadId: ctx?.threadId });
          return toolResult(true, hits.length ? hits.map((hit) => `${hit.path} [${hit.kind}] — ${hit.title}: ${hit.summary} (${hit.match})`).join('\n') : `no world matches for "${a.name}"`);
        }
        case 'world_read': {
          const result = worldRead(game, { path: a.path, mode: a.mode, line_start: a.line_start, line_count: a.line_count, threadId: ctx?.threadId });
          return toolResult(true, `[${result.path} · ${result.mode} · rev ${result.rev} · ${result.totalLines} lines]\n${result.text}`);
        }
        case 'world_search': {
          const results = worldSearch(game, { query: a.query, prefix: a.prefix, limit: a.limit, threadId: ctx?.threadId });
          return toolResult(true, results.length ? results.map((result) => [`## ${result.path}`, ...result.hits.map((hit) => `L${hit.line}: ${hit.text}`)].join('\n')).join('\n\n') : `no world matches for "${a.query}"`);
        }
        case 'world_write': {
          const file = worldWrite(game, a, { actor: 'dm1', threadId: ctx?.threadId });
          return toolResult(true, `world file ${a.base_rev === undefined ? 'created' : 'updated'}: ${file.path} (rev ${file.rev})`, { worldFile: file });
        }
        case 'world_append': {
          const file = worldAppend(game, a, { actor: 'dm1', threadId: ctx?.threadId });
          return toolResult(true, `world file appended: ${file.path} (rev ${file.rev})`, { worldFile: file });
        }
        case 'world_archive': {
          const file = worldArchive(game, a, { actor: 'dm1', threadId: ctx?.threadId });
          return toolResult(true, `world file archived: ${file.path} (rev ${file.rev})`, { worldFile: file });
        }
        case 'world_restore': {
          const file = worldRestore(game, a, { actor: 'dm1', threadId: ctx?.threadId });
          return toolResult(true, `world file restored: ${file.path} (rev ${file.rev})`, { worldFile: file });
        }
        case 'world_pin': {
          const file = worldPin(game, { ...a, thread_id: a.thread_id || ctx?.threadId });
          return toolResult(true, `world file pinned: ${file.path}`);
        }
        case 'world_unpin':
          worldUnpin(game, { ...a, thread_id: a.thread_id || ctx?.threadId });
          return toolResult(true, `world file unpinned: ${a.path}`);
        case 'set_scene': return toolSetScene(game, a);
        case 'show_handout': return toolShowHandout(game, a);
        case 'narrate': return toolNarrate(game, a, ctx);
        case 'round': return toolRound(game, a, ctx);
        case 'ask_players': return toolAskPlayers(game, a, ctx);
        default: throw new Error(`unknown tool: ${name}`);
      }
    } catch (e) {
      return toolError(e);
    }
  }

  function executeWorldTool(game, name, args, ctx) {
    const a = isPlainObject(args) ? args : {};
    try {
      switch (name) {
        case 'world_snapshot': return toolWorldSnapshot(game, a);
        case 'read_world_log': return toolWorldReadLog(game, a);
        case 'advance_time':
          if (ctx?.worldTurn && !ctx?.timeSkip) {
            throw new Error('advance_time is not allowed in a normal world turn; normal world turns must not move the table clock');
          }
          return toolWorldAdvanceTime(game, a);
        case 'time_skip_result': return toolWorldTimeSkipResult(game, a);
        case 'set_weather': return toolWorldSetWeather(game, a);
        case 'npc_update': return toolWorldNpcUpdate(game, a);
        case 'clock_update': return toolWorldClockUpdate(game, a, ctx);
        case 'flag_update': return toolWorldFlagUpdate(game, a);
        case 'world_event': return toolWorldEvent(game, a, ctx);
        case 'world_brief': return toolWorldBrief(game, a);
        case 'roll_dice': return toolWorldRoll(game, a);
        case 'read_content': return toolReadContent(game, a, ctx);
        case 'search_content': return toolSearchContent(game, a, ctx);
        case 'list_content': return toolListContent(game, a, ctx);
        case 'world_index': {
          const all = worldIndex(game, { prefix: a.prefix, kind: a.kind, threadId: '*' });
          const limit = clamp(intOr(a.limit, 50), 1, 200);
          const entries = all.slice(0, limit);
          const extra = Math.max(0, all.length - entries.length);
          return toolResult(true, entries.length ? `${entries.map((entry) => `${entry.path} [${entry.kind}] — ${entry.title}: ${entry.summary}`).join('\n')}${extra ? `\n… 还有 ${extra} 个文件；用 prefix/kind/limit 缩小范围。` : ''}` : 'no world files');
        }
        case 'world_lookup': {
          const hits = worldLookup(game, { name: a.name, kind: a.kind, threadId: '*' });
          return toolResult(true, hits.length ? hits.map((hit) => `${hit.path} [${hit.kind}] — ${hit.title}: ${hit.summary} (${hit.match})`).join('\n') : `no world matches for "${a.name}"`);
        }
        case 'world_read': {
          const result = worldRead(game, { path: a.path, mode: a.mode, line_start: a.line_start, line_count: a.line_count, threadId: '*' });
          return toolResult(true, `[${result.path} · ${result.mode} · rev ${result.rev} · ${result.totalLines} lines]\n${result.text}`);
        }
        case 'world_search': {
          const results = worldSearch(game, { query: a.query, prefix: a.prefix, limit: a.limit, threadId: '*' });
          return toolResult(true, results.length ? results.map((result) => [`## ${result.path}`, ...result.hits.map((hit) => `L${hit.line}: ${hit.text}`)].join('\n')).join('\n\n') : `no world matches for "${a.query}"`);
        }
        case 'world_write': {
          const allowed = ['event', 'brief', 'npc', 'location', 'faction', 'lore', 'book'];
          const targetKind = a.kind || worldFileByPath(game, a.path)?.kind;
          if (!allowed.includes(targetKind)) throw new Error(`DM2 is not allowed to write world kind: ${targetKind || '(missing)'}`);
          if (a.scope === 'thread' || worldFileByPath(game, a.path)?.scope === 'thread') throw new Error('DM2 cannot write thread-scoped world files');
          const file = worldWrite(game, a, { actor: 'dm2', threadId: '' });
          return toolResult(true, `world file written: ${file.path} (rev ${file.rev})`, { worldFile: file });
        }
        case 'world_append': {
          const allowed = ['event', 'brief', 'npc', 'location', 'faction', 'lore', 'book'];
          const existing = worldFileByPath(game, a.path);
          if (!existing || !allowed.includes(existing.kind)) throw new Error(`DM2 is not allowed to append to world kind: ${existing?.kind || '(missing)'}`);
          if (existing.scope === 'thread') throw new Error('DM2 cannot append to thread-scoped world files');
          const file = worldAppend(game, a, { actor: 'dm2', threadId: '' });
          return toolResult(true, `world file appended: ${file.path} (rev ${file.rev})`, { worldFile: file });
        }
        default: throw new Error(`unknown world tool: ${name}`);
      }
    } catch (e) {
      return toolError(e);
    }
  }
