  /* ------------------------------------------------------------------ */
  /* Encyclopedia archivist                                             */
  /* ------------------------------------------------------------------ */

  // The archivist reads finished narration and proposes terms; the writer
  // turns those terms into public encyclopedia entries with a narrow toolset.
  // Both calls are best-effort background work: they never block or fail a turn.
  const ENCYCLOPEDIA_ARCHIVIST_DEBOUNCE_MS = 600;
  const ENCYCLOPEDIA_ARCHIVIST_MIN_TEXT = 80;
  const ENCYCLOPEDIA_ARCHIVIST_MAX_BUFFER = 6000;
  const ENCYCLOPEDIA_ARCHIVIST_MAX_BUSY_WAITS = 20;
  const ENCYCLOPEDIA_WRITER_MAX_ROUNDS = 5;

  const auditBuffers = new Map();

  function encyclopediaWriterToolSchema(name) {
    const tool = (DnD.DM_TOOLS || []).find((entry) => entry?.function?.name === name);
    return tool ? DnD.deepClone(tool) : null;
  }

  // The writer gets the read-only world tools plus encyclopedia access. The
  // research round is dropped on the final forced write so the model cannot
  // spend its last turn looking things up instead of recording an entry.
  function encyclopediaWriterTools(includeResearch = true) {
    const names = includeResearch
      ? ['world_lookup', 'world_read', 'world_search', 'get_state', 'encyclopedia']
      : ['encyclopedia'];
    const tools = names.map(encyclopediaWriterToolSchema).filter(Boolean);
    for (const tool of tools) {
      const fn = tool.function;
      const props = fn.parameters?.properties || {};
      if (fn.name === 'world_read') {
        if (props.mode?.enum) props.mode.enum = props.mode.enum.filter((mode) => mode !== 'full');
        if (props.line_count) props.line_count.maximum = 80;
      }
      if (fn.name === 'world_search' && props.limit) props.limit.maximum = 5;
      if (fn.name === 'get_state') {
        fn.description = '读取世界状态。只允许 world.*、flags.*、clocks.* 路径；其他路径会被拒绝。';
        if (props.path) props.path.description = '点号路径；只允许 world.*、flags.*、clocks.*';
      }
      if (fn.name === 'encyclopedia' && !includeResearch) {
        fn.description = '添加或修订公开百科条目。只允许 add/update，写公开静态知识。';
        if (props.action?.enum) props.action.enum = ['add', 'update'];
      }
    }
    return tools;
  }

  function parseEncyclopediaToolArguments(raw) {
    if (raw == null || raw === '') return { args: {}, error: null };
    if (typeof raw === 'object') return { args: raw, error: null };
    try {
      const parsed = JSON.parse(String(raw));
      return {
        args: parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {},
        error: null
      };
    } catch (error) {
      return { args: {}, error };
    }
  }

  async function runEncyclopediaArchivist({ game, text, profile, signal }) {
    const p = { ...profile, reasoningEffort: 'low', maxTokens: 800 };
    const result = await DnD.API.chat(p, [
      { role: 'system', content: DnD.ENCYCLOPEDIA_ARCHIVIST_PROMPT },
      { role: 'user', content: text }
    ], { signal, maxTokens: 800, retries: 0 });
    DnD.addApiUsage(game, 'archivist', result.usage);
    return DnD.parseEncyclopediaArchivistReply(result.content);
  }

  function encyclopediaWriterUserPrompt(game, narration, candidates) {
    const base = DnD.buildEncyclopediaWriterContext(game, {
      content: contentForGame(game),
      narration,
      candidates
    });
    return `${base}

## 写入规则
- 对每个候选先查已有条目，再决定 add 或 update；已有条目不要重复 add。
- 已有条目的明确别名或缩写用 update 追加 aliases。
- description 只写 1–3 句公开、静态、书面的解释；不写秘密、剧情走向、真凶、未发现线索或常识。
- 不确定时跳过；不要编造叙事和世界资料里没有的内容。
- 需要查资料时最多查询 3 次；只使用白名单工具。
- 完成 add/update 后停止，不要写叙述或回复玩家。`;
  }

  async function runEncyclopediaWriterText({ game, threadId, user, profile, signal }) {
    if (signal?.aborted) return false;
    const result = await DnD.API.chat(profile, [
      {
        role: 'system',
        content: `${DnD.ENCYCLOPEDIA_WRITER_PROMPT}

文本模式：不要调用工具。只输出 JSON 数组，例如 [{"term":"白蜡溪","category":"地点","description":"……"}]。没有需要写入的条目时输出 []。`
      },
      { role: 'user', content: user }
    ], { tools: null, maxTokens: 1200, signal, retries: 0 });
    DnD.addApiUsage(game, 'archivist', result.usage);
    const entries = DnD.parseEncyclopediaWriterReply(result.content);
    let wrote = false;
    for (const entry of entries) {
      if (signal?.aborted) break;
      const args = {
        action: 'add',
        term: entry.term,
        category: entry.category,
        description: entry.description
      };
      if (!DnD.encyclopediaWriterToolAllowed('encyclopedia', args)) continue;
      const res = DnD.executeTool(game, 'encyclopedia', args, {
        threadId,
        content: contentForGame(game),
        settings: APP.settings
      });
      if (res.ok && !res.duplicate) wrote = true;
    }
    return wrote;
  }

  async function runEncyclopediaWriter({ game, threadId, narration, candidates, profile, signal }) {
    if (!game || !profile || signal?.aborted) return { ok: false };
    const user = encyclopediaWriterUserPrompt(game, narration, candidates);
    const messages = [
      { role: 'system', content: DnD.ENCYCLOPEDIA_WRITER_PROMPT },
      { role: 'user', content: user }
    ];
    let wrote = false;
    let sawNativeToolCall = false;
    try {
      if (profile.toolMode !== 'text') {
        for (let round = 0; round < ENCYCLOPEDIA_WRITER_MAX_ROUNDS; round += 1) {
          if (signal?.aborted) return { ok: false, aborted: true, wrote };
          const finalRound = round === ENCYCLOPEDIA_WRITER_MAX_ROUNDS - 1;
          const result = await DnD.API.chat(profile, messages, {
            tools: encyclopediaWriterTools(!finalRound),
            toolChoice: finalRound ? 'required' : 'auto',
            maxTokens: 1200,
            signal,
            retries: 0
          });
          DnD.addApiUsage(game, 'archivist', result.usage);
          if (!result.toolCalls?.length) break;
          sawNativeToolCall = true;
          messages.push({ role: 'assistant', content: result.content || null, tool_calls: result.toolCalls });
          let wroteThisRound = false;
          for (const call of result.toolCalls) {
            if (signal?.aborted) return { ok: false, aborted: true, wrote };
            const name = call.function?.name || '';
            const parsed = parseEncyclopediaToolArguments(call.function?.arguments);
            let out;
            if (parsed.error) {
              out = `ERROR: invalid tool arguments: ${parsed.error.message}`;
            } else if (!DnD.encyclopediaWriterToolAllowed(name, parsed.args)
              || (finalRound && !(name === 'encyclopedia' && ['add', 'update'].includes(String(parsed.args.action || ''))))) {
              out = `ERROR: tool "${name}" is not allowed with these arguments`;
            } else {
              const res = DnD.executeTool(game, name, parsed.args, {
                threadId,
                content: contentForGame(game),
                settings: APP.settings
              });
              out = res.result;
              if (name === 'encyclopedia'
                && ['add', 'update'].includes(String(parsed.args.action || ''))
                && res.ok && !res.duplicate) {
                wroteThisRound = true;
                wrote = true;
              }
            }
            messages.push({ role: 'tool', tool_call_id: call.id, content: out });
          }
          if (wroteThisRound) break;
        }
      }
      if (!wrote && !signal?.aborted && (profile.toolMode === 'text' || !sawNativeToolCall)) {
        wrote = await runEncyclopediaWriterText({ game, threadId, user, profile, signal });
      }
      return { ok: true, wrote };
    } catch (err) {
      if (signal?.aborted || err?.kind === 'aborted' || err?.name === 'AbortError') {
        return { ok: false, aborted: true, wrote };
      }
      console.warn('encyclopedia writer failed', err);
      return { ok: false, error: err };
    }
  }

  async function runEncyclopediaAudit({ game, threadId, text, signal }) {
    if (!game || APP.settings?.encyclopediaArchivist === false) return { ok: false, skipped: true };
    const chunk = String(text == null ? '' : text).trim();
    if (!chunk || signal?.aborted) return { ok: false, skipped: true };
    try {
      const profile = DnD.ApiConfig.resolve(APP.settings.assignments.dm);
      if (!profile) return { ok: false, reason: 'no-profile' };
      const terms = await runEncyclopediaArchivist({ game, text: chunk, profile, signal });
      if (signal?.aborted || !terms.length) return { ok: true, terms: 0 };
      if (APP.game && APP.game !== game) return { ok: false, reason: 'stale-game' };
      const candidates = DnD.prepareEncyclopediaArchivistCandidates(terms, game);
      if (!candidates.length) return { ok: true, candidates: 0 };
      const writer = await runEncyclopediaWriter({
        game,
        threadId,
        narration: chunk,
        candidates,
        profile,
        signal
      });
      if (!APP.game || APP.game === game) {
        if (typeof renderLive === 'function') renderLive({ forceScroll: true });
        saveGameNow().catch((err) => console.warn('encyclopedia audit save failed', err));
      }
      return writer;
    } catch (err) {
      if (signal?.aborted || err?.kind === 'aborted' || err?.name === 'AbortError') {
        return { ok: false, aborted: true };
      }
      console.warn('encyclopedia audit failed', err);
      return { ok: false, error: err };
    }
  }

  // Debounce per thread so a burst of narration is audited once. If the table
  // is still generating when the timer fires, wait one more debounce window
  // instead of interleaving a second background request with the turn.
  function queueEncyclopediaAudit({ game, threadId, text, signal }) {
    const chunk = String(text == null ? '' : text).trim();
    if (!game || !chunk || chunk.length < ENCYCLOPEDIA_ARCHIVIST_MIN_TEXT) return;
    const id = String(threadId || 'main');
    let entry = auditBuffers.get(id);
    if (!entry) {
      entry = { text: '', timer: null, signal: null, busyWaits: 0 };
      auditBuffers.set(id, entry);
    }
    const merged = [entry.text, chunk].filter(Boolean).join('\n\n');
    entry.text = merged.length > ENCYCLOPEDIA_ARCHIVIST_MAX_BUFFER
      ? merged.slice(merged.length - ENCYCLOPEDIA_ARCHIVIST_MAX_BUFFER)
      : merged;
    if (signal) entry.signal = signal;
    entry.busyWaits = 0;
    clearTimeout(entry.timer);

    const tick = () => {
      entry.timer = null;
      if (entry.signal?.aborted) {
        auditBuffers.delete(id);
        return;
      }
      if (APP.busy) {
        if (entry.busyWaits >= ENCYCLOPEDIA_ARCHIVIST_MAX_BUSY_WAITS) {
          auditBuffers.delete(id);
          console.warn('encyclopedia audit postponed: the table stayed busy');
          return;
        }
        entry.busyWaits += 1;
        entry.timer = setTimeout(tick, ENCYCLOPEDIA_ARCHIVIST_DEBOUNCE_MS);
        return;
      }
      auditBuffers.delete(id);
      runEncyclopediaAudit({
        game,
        threadId: id,
        text: entry.text,
        signal: entry.signal
      }).catch((err) => console.warn('encyclopedia audit failed', err));
    };
    entry.timer = setTimeout(tick, ENCYCLOPEDIA_ARCHIVIST_DEBOUNCE_MS);
  }

  // Collect the DM narration appended since the turn began and hand it to the
  // per-thread debounce. Short turns are ignored; returns whether it queued.
  function queueEncyclopediaAuditForTurn({ game, threadId, chatStart, signal }) {
    const text = (game?.chat || []).slice(chatStart)
      .filter((m) => m.role === 'dm' && String(m.text || '').trim())
      .map((m) => String(m.text))
      .join('\n\n')
      .trim();
    if (text.length < ENCYCLOPEDIA_ARCHIVIST_MIN_TEXT) return false;
    queueEncyclopediaAudit({ game, threadId, text, signal });
    return true;
  }
