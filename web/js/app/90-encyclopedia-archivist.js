  /* ------------------------------------------------------------------ */
  /* Encyclopedia archivist                                             */
  /* ------------------------------------------------------------------ */

  // The archivist reads finished narration and proposes terms; the writer
  // turns those terms into public encyclopedia entries with a narrow toolset.
  // Both calls are best-effort background work: they never block or fail a turn.
  const ENCYCLOPEDIA_ARCHIVIST_DEBOUNCE_MS = 600;
  const ENCYCLOPEDIA_ARCHIVIST_MIN_TEXT = 80;
  // Hard input ceiling from the spec: the archivist never reads more than the
  // tail of a busy turn, and the per-thread buffer keeps exactly that window.
  const ENCYCLOPEDIA_ARCHIVIST_MAX_TEXT = 2000;
  const ENCYCLOPEDIA_ARCHIVIST_MAX_BUFFER = ENCYCLOPEDIA_ARCHIVIST_MAX_TEXT;
  const ENCYCLOPEDIA_ARCHIVIST_MAX_BUSY_WAITS = 20;
  const ENCYCLOPEDIA_ARCHIVIST_BUSY_RETRY_MS = 5000;
  const ENCYCLOPEDIA_WRITER_MAX_ROUNDS = 5;
  const ENCYCLOPEDIA_WRITER_MAX_RESEARCH_ROUNDS = 2;
  const ENCYCLOPEDIA_WRITER_MAX_WRITE_ROUNDS = 2;
  const ENCYCLOPEDIA_WRITER_MAX_ADDS = 10;
  const ENCYCLOPEDIA_WRITER_TEMPERATURE = 0.2;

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
        fn.description = '读取 World 文件摘要/大纲或行范围（单次最多 80 行），不要一次读整份长文。';
        if (props.mode?.enum) props.mode.enum = props.mode.enum.filter((mode) => mode !== 'full');
        if (props.line_count) props.line_count.maximum = 80;
      }
      if (fn.name === 'world_search' && props.limit) props.limit.maximum = 5;
      if (fn.name === 'get_state') {
        fn.description = '读取世界状态。只允许 world.*、flags.*、clocks.* 路径；其他路径会被拒绝。';
        if (props.path) props.path.description = '点号路径；只允许 world.*、flags.*、clocks.*';
      }
      if (fn.name === 'encyclopedia' && !includeResearch) {
        fn.description = '添加或修订公开百科条目。写入轮只允许 add/update；写公开静态知识，第三人称，3–5 句、约 100–200 字；资料不足可补充安全的公开背景细节，不编造关键事实，不与 worldSeed/世界文件冲突。';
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
- 研究轮先查世界文件，再查已有条目；写入轮只允许 encyclopedia 的 add/update；如果收到工具错误，立刻改用 add/update，不要停下。已有条目不要重复 add。
- 已有条目的明确别名或缩写用 update 追加 aliases。
- description 写 3–5 句、约 100–200 字，第三人称、书面、百科式；按系统 prompt 的类别角度选 3–4 个稳定方面，不要机械罗列。
- 先查资料再写；资料不足时可以补充安全的公开背景细节（地理、气候、街景、日常风俗、普通人的印象），但不要编造关键事实，不要与 worldSeed、世界文件、已有百科或叙事冲突。不写秘密、剧情走向、真凶、未发现线索或常识。
- 人物和组织条目最多 3 句；只写资料或叙事明确给出的信息；资料不足时保持 2–3 句，不要补年龄、外貌、习惯、动机或关系，不要写推测性的内心想法或内部议程。
- 不确定时跳过；不要编造关键事实，也不要与已生成的世界文件或已有百科冲突。
- 需要查资料时最多查询 2 次；研究结束后在同一轮批量写入所有通过判断的候选，不要一条一条分轮写。
- 写入轮没有写的候选视为主动跳过；确认应跳过的不要写。
- 完成 add/update 后停止，不要写叙述或回复玩家。`;
  }

  function encyclopediaWriterSystemPrompt(game) {
    const ruleset = DnD.Ruleset.forGame(game);
    const worldview = String(ruleset?.prompts?.worldview || '').trim();
    if (!worldview) return DnD.ENCYCLOPEDIA_WRITER_PROMPT;
    return `${DnD.ENCYCLOPEDIA_WRITER_PROMPT}

# 全局世界观
剧本 / 世界文件 / 已有百科 / 本回合叙事优先；以下只用于补足未覆盖内容的风格与宏观锚点。
${worldview}`;
  }

  async function runEncyclopediaWriterText({ game, threadId, user, profile, signal }) {
    if (signal?.aborted) return false;
    const system = encyclopediaWriterSystemPrompt(game);
    const result = await DnD.API.chat(profile, [
      {
        role: 'system',
        content: `${system}

文本模式：不要调用工具。只输出 JSON 数组，例如 [{"term":"白蜡溪","category":"地点","description":"……"}]。没有需要写入的条目时输出 []。`
      },
      { role: 'user', content: user }
    ], { tools: null, signal, retries: 0 });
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
    const writerProfile = { ...profile, temperature: ENCYCLOPEDIA_WRITER_TEMPERATURE, reasoningEffort: 'low' };
    const user = encyclopediaWriterUserPrompt(game, narration, candidates);
    const system = encyclopediaWriterSystemPrompt(game);
    const messages = [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ];
    let wrote = false;
    let added = 0;
    let writeRounds = 0;
    let sawNativeToolCall = false;
    try {
      if (profile.toolMode !== 'text') {
        for (let round = 0; round < ENCYCLOPEDIA_WRITER_MAX_ROUNDS; round += 1) {
          if (signal?.aborted) return { ok: false, aborted: true, wrote };
          const researchRound = !wrote && round < ENCYCLOPEDIA_WRITER_MAX_RESEARCH_ROUNDS;
          const result = await DnD.API.chat(writerProfile, messages, {
            tools: encyclopediaWriterTools(researchRound),
            toolChoice: researchRound ? 'auto' : 'required',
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
            const action = String(parsed.args.action || '');
            const isAdd = name === 'encyclopedia' && action === 'add';
            const isWrite = name === 'encyclopedia' && ['add', 'update'].includes(action);
            if (!parsed.error) {
              if (name === 'world_search' && (parsed.args.limit == null || parsed.args.limit === '')) {
                parsed.args.limit = 5;
              }
              if (name === 'world_read' && (parsed.args.line_count == null || parsed.args.line_count === '')) {
                parsed.args.line_count = 80;
              }
            }
            let out;
            if (parsed.error) {
              out = `ERROR: invalid tool arguments: ${parsed.error.message}`;
            } else if (isAdd && added >= ENCYCLOPEDIA_WRITER_MAX_ADDS) {
              out = `ERROR: automatic entry cap reached (${ENCYCLOPEDIA_WRITER_MAX_ADDS}); use update for aliases or skip`;
            } else if (!DnD.encyclopediaWriterToolAllowed(name, parsed.args)
              || (!researchRound && !isWrite)) {
              out = `ERROR: tool "${name}" is not allowed with these arguments`;
            } else {
              const res = DnD.executeTool(game, name, parsed.args, {
                threadId,
                content: contentForGame(game),
                settings: APP.settings
              });
              out = res.result;
              if (isWrite && res.ok && !res.duplicate) {
                if (isAdd) added += 1;
                wroteThisRound = true;
                wrote = true;
              }
            }
            messages.push({ role: 'tool', tool_call_id: call.id, content: out });
          }
          if (wroteThisRound) break;
          if (researchRound) continue;
          // A forced write round that only produced disallowed query calls gets
          // one more chance; the retry still receives only encyclopedia add/update.
          writeRounds += 1;
          if (writeRounds >= ENCYCLOPEDIA_WRITER_MAX_WRITE_ROUNDS) break;
        }
      }
      if (!wrote && !signal?.aborted && (profile.toolMode === 'text' || !sawNativeToolCall)) {
        wrote = await runEncyclopediaWriterText({ game, threadId, user, profile: writerProfile, signal });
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
    if (!APP.game || APP.game !== game) return { ok: false, reason: 'stale-game' };
    const raw = String(text == null ? '' : text).trim();
    const chunk = raw.length > ENCYCLOPEDIA_ARCHIVIST_MAX_TEXT
      ? raw.slice(raw.length - ENCYCLOPEDIA_ARCHIVIST_MAX_TEXT)
      : raw;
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
  // is still generating when the timer fires, retry shortly instead of
  // interleaving a background request with the turn; a persistently busy table
  // backs off to a longer retry and keeps the narration buffered.
  function queueEncyclopediaAudit({ game, threadId, text, signal }) {
    const chunk = String(text == null ? '' : text).trim();
    if (!game || !chunk || chunk.length < ENCYCLOPEDIA_ARCHIVIST_MIN_TEXT) return;
    const id = String(threadId || 'main');
    let entry = auditBuffers.get(id);
    if (!entry) {
      entry = { text: '', timer: null, signal: null, busyWaits: 0, busyWarned: false };
      auditBuffers.set(id, entry);
    }
    const merged = [entry.text, chunk].filter(Boolean).join('\n\n');
    entry.text = merged.length > ENCYCLOPEDIA_ARCHIVIST_MAX_BUFFER
      ? merged.slice(merged.length - ENCYCLOPEDIA_ARCHIVIST_MAX_BUFFER)
      : merged;
    if (signal) entry.signal = signal;
    entry.busyWaits = 0;
    entry.busyWarned = false;
    clearTimeout(entry.timer);

    const tick = () => {
      entry.timer = null;
      if (!APP.game || APP.game !== game) {
        auditBuffers.delete(id);
        return;
      }
      if (entry.signal?.aborted) {
        auditBuffers.delete(id);
        return;
      }
      if (APP.busy) {
        entry.busyWaits += 1;
        let delay = ENCYCLOPEDIA_ARCHIVIST_DEBOUNCE_MS;
        if (entry.busyWaits >= ENCYCLOPEDIA_ARCHIVIST_MAX_BUSY_WAITS) {
          if (!entry.busyWarned) {
            entry.busyWarned = true;
            console.warn('encyclopedia audit postponed: the table stayed busy; keeping narration buffered');
          }
          delay = ENCYCLOPEDIA_ARCHIVIST_BUSY_RETRY_MS;
        }
        entry.timer = setTimeout(tick, delay);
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
