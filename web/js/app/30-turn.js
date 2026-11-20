  /* ------------------------------------------------------------------ */
  /* DM turn orchestration                                              */
  /* ------------------------------------------------------------------ */

  function setBusy(busy, label) {
    APP.busy = !!busy;
    APP.busyLabel = label || '';
    syncBusyUi();
    renderChat();
  }

  function setBusyLabel(label) {
    APP.busyLabel = label || '';
    const status = $('#turnStatus');
    if (status) status.textContent = APP.busy ? APP.busyLabel || '处理中…' : '';
    const typing = document.querySelector('.typing-text');
    if (typing) typing.textContent = APP.busyLabel || 'DM 正在思考…';
  }

  function isToolsUnsupported(err) {
    const text = `${err?.status || ''} ${err?.message || ''} ${err?.details || ''}`.toLowerCase();
    if (![400, 404, 405, 422, 501].includes(Number(err?.status))) return false;
    return /tool|function|schema|unsupported|not support|does not support/.test(text);
  }

  async function runDMTurn(options) {
    if (!APP.game) return;
    const opts = options || {};
    if (APP.busy && !opts.headless) {
      toast('DM 正在说话，等这一回合结束');
      return;
    }
    if (!dmReady()) {
      openApiScreen();
      toast('先配置 DM 模型', 'bad');
      return;
    }
    const turnThreadId = opts.headless
      ? (opts.threadId || APP.game.state.activeThreadId || 'main')
      : playerViewThreadId(APP.game);
    if (!opts.headless) APP.game.state.activeThreadId = turnThreadId;
    const turnThread = DnD.threadById(APP.game, turnThreadId);
    if (turnThread && !opts.headless) {
      // A normal turn that starts after a wait expired must show the wake in
      // this prompt instead of leaving the character parked until the next cycle.
      if (turnThread.kind === 'main') {
        const humanWait = DnD.mainHumanWait(APP.game);
        if (humanWait && DnD.diffWorldClock(turnThread.clock, humanWait.until) <= 0) {
          DnD.finalizeMainWait(APP.game);
        }
      }
      DnD.wakeDueWaits(APP.game, turnThread);
    }
    const hintState = (!opts.headless && !opts.kickoff)
      ? DnD.buildTurnHintState(APP.game, turnThreadId)
      : { metaLock: false, metaHint: '' };
    const metaLock = hintState.metaLock;
    const metaHint = hintState.metaHint;
    // A meta / status question must not trigger new deliveries or world events.
    const delivered = metaHint ? [] : DnD.deliverDueDispatches(APP.game, { threadId: turnThreadId });
    if (delivered.length && !opts.headless) renderChat({ forceScroll: true });
    const turnHints = (!opts.headless && !opts.kickoff)
      ? DnD.buildTurnHints(APP.game, turnThreadId, {
        humanId: APP.game.activeCharacterId || activeHumanId(),
        offerHumanId: activeHumanId(),
        metaHint
      })
      : '';
    APP.lastTurnAborted = false;
    const profile = DnD.ApiConfig.resolve(APP.settings.assignments.dm);
    if (!profile) {
      openApiScreen();
      toast('DM 绑定的供应商不存在，请重新选择', 'bad');
      return;
    }
    let mode = profile.toolMode === 'text' ? 'text' : 'native';
    const limits = { playerCalls: opts.playerCalls || 0, worldTurns: 0, timeSkips: 0, narrations: 0, meta: metaLock };
    const controller = new AbortController();
    APP.abort = controller;
    APP.waitHeartbeat = !!opts.waitHeartbeat;
    setBusy(true, 'DM 正在思考…');

    const turnContent = contentForGame(APP.game);
    let budgetWarned = false;
    const makeTurnContext = (textMode) => {
      const base = { ...APP.settings };
      const limit = DnD.clamp(DnD.intOr(base.contextBudgetTokens, 32000), 8000, 200000);
      const tools = textMode ? null : DnD.DM_TOOLS;
      const toolTokens = tools ? DnD.API.estimateTokens(JSON.stringify(tools)) : 0;
      const extraTokens = (opts.extraUserMessage ? DnD.API.estimateTokens(opts.extraUserMessage) : 0)
        + (turnHints ? DnD.API.estimateTokens(turnHints) : 0);
      const settings = { ...base };
      let system = '';
      let history = [];
      let tokens = 0;
      let degraded = false;
      for (let attempt = 0; attempt < 8; attempt++) {
        system = DnD.buildDMSystemPrompt({
          game: APP.game,
          content: turnContent,
          settings,
          textMode,
          heartbeat: !!opts.headless && !opts.waitHeartbeat,
          waitHeartbeat: !!opts.waitHeartbeat,
          meta: !!metaHint
        });
        history = DnD.buildDMHistory(APP.game, settings, { threadId: turnThreadId });
        tokens = DnD.API.estimateTokens(system)
          + DnD.API.estimateTokens(history.map((m) => String(m.content || '')).join('\n'))
          + toolTokens
          + extraTokens;
        if (tokens <= limit || attempt === 7) break;
        degraded = true;
        if (settings.contentInjection === 'full') {
          settings.contentInjection = 'retrieval';
          if (settings.contextMode === 'full') settings.contextMode = 'standard';
        } else if (settings.worldManifestChars > 2000) {
          settings.worldManifestChars = 2000;
        } else if (settings.worldManifestChars > 1000) {
          settings.worldManifestChars = 1000;
        } else if (settings.worldWorkingSetChars > 2000) {
          settings.worldWorkingSetChars = 2000;
        } else if (settings.worldWorkingSetChars > 1000) {
          settings.worldWorkingSetChars = 1000;
        } else if (settings.sessionTailChars > 800) {
          settings.sessionTailChars = 800;
        } else if (settings.historyLimit > 20) {
          settings.historyLimit = Math.max(20, Math.floor(settings.historyLimit / 2));
        } else if (settings.contextMode !== 'compact') {
          settings.contextMode = 'compact';
        } else if (settings.historyLimit > 4) {
          settings.historyLimit = 4;
        } else {
          break;
        }
      }
      if (degraded) {
        system = DnD.buildDMSystemPrompt({
          game: APP.game,
          content: turnContent,
          settings,
          textMode,
          heartbeat: !!opts.headless && !opts.waitHeartbeat,
          waitHeartbeat: !!opts.waitHeartbeat,
          meta: !!metaHint
        });
        history = DnD.buildDMHistory(APP.game, settings, { threadId: turnThreadId });
        tokens = DnD.API.estimateTokens(system)
          + DnD.API.estimateTokens(history.map((m) => String(m.content || '')).join('\n'))
          + toolTokens
          + extraTokens;
      }
      const over = tokens > limit;
      if (!opts.headless) APP.lastContextUsage = { tokens, limit, degraded, over, mode: settings.contextMode, injection: settings.contentInjection };
      if (degraded && !budgetWarned && !opts.headless) {
        budgetWarned = true;
        toast(over
          ? `上下文仍超出预算：${formatTokenCount(tokens)} / ${formatTokenCount(limit)}，已尽量精简`
          : `上下文超出预算，已自动精简到 ${formatTokenCount(tokens)} / ${formatTokenCount(limit)}`);
      }
      return { system, history, settings, tokens, limit, degraded, over };
    };
    const buildMessages = (textMode) => {
      const ctx = makeTurnContext(textMode);
      const messages = [
        { role: 'system', content: ctx.system },
        ...ctx.history
      ];
      if (opts.extraUserMessage) messages.push({ role: 'user', content: opts.extraUserMessage });
      if (turnHints) {
        const last = messages[messages.length - 1];
        if (last && last.role === 'user') {
          messages[messages.length - 1] = { ...last, content: `${last.content}\n\n${turnHints}` };
        } else {
          messages.push({ role: 'user', content: turnHints });
        }
      }
      return messages;
    };

    let apiMessages = null;
    let finalText = null;
    let turnFailed = false;
    let iterations = 0;
    let fallbackNotified = false;

    try {
      apiMessages = buildMessages(mode === 'text');
      while (iterations < APP.settings.maxToolIterations) {
        if (controller.signal.aborted) {
          const err = new Error('aborted');
          err.kind = 'aborted';
          throw err;
        }
        let result;
        try {
          result = await DnD.API.chat(profile, apiMessages, {
            tools: mode === 'native' ? DnD.DM_TOOLS : null,
            signal: controller.signal
          });
        } catch (err) {
          if (mode === 'native' && profile.toolMode === 'auto' && isToolsUnsupported(err)) {
            mode = 'text';
            // Native tool messages are not valid for a no-tools request. Convert
            // them into plain transcript text so the fallback request is safe.
            apiMessages = apiMessages.map((m) => {
              if (m.role === 'tool') return { role: 'user', content: `[工具结果]\n${m.content}` };
              if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
                const calls = m.tool_calls.map((t) => `[工具调用] ${t.function?.name || '?'}(${t.function?.arguments || '{}'})`).join('\n');
                return { role: 'assistant', content: `${m.content || ''}\n${calls}`.trim() };
              }
              return m;
            });
            apiMessages[0] = { role: 'system', content: makeTurnContext(true).system };
            if (!fallbackNotified) {
              fallbackNotified = true;
              toast('该 API 不支持原生工具调用，已切换为文本工具协议');
            }
            continue;
          }
          throw err;
        }

        if (mode === 'native') {
          if (result.toolCalls?.length) {
            apiMessages.push({ role: 'assistant', content: result.content || null, tool_calls: result.toolCalls });
            for (const call of result.toolCalls) {
              const toolResult = await runToolCall(call, limits);
              apiMessages.push({ role: 'tool', tool_call_id: call.id, content: toolResult });
            }
            iterations++;
            continue;
          }
          finalText = DnD.stripReasoningText(result.content || '');
        } else {
          const parsed = extractTextToolCalls(result.content || '');
          if (parsed.calls.length) {
            apiMessages.push({ role: 'assistant', content: result.content || '' });
            const results = [];
            for (const call of parsed.calls) {
              results.push(await runToolCall(call, limits));
            }
            apiMessages.push({
              role: 'user',
              content: `[工具结果]\n${results.join('\n\n')}\n\n继续。不要重复已经成功的工具调用；不需要工具时直接叙述。`
            });
            iterations++;
            continue;
          }
          if (parsed.hadBlock) {
            apiMessages.push({ role: 'assistant', content: result.content || '' });
            apiMessages.push({ role: 'user', content: `[系统] 工具块解析失败：${parsed.error || 'JSON 格式错误'}。请只输出合法的 dnd-tool JSON，或直接叙述。` });
            iterations++;
            continue;
          }
          finalText = DnD.stripReasoningText(result.content || '');
        }

        if (finalText != null) break;
        throw new Error('模型返回了空内容');
      }

      if (finalText == null || !String(finalText).trim()) {
        // The model spent its entire tool budget without writing the final
        // narration. Give it one last no-tools call so the turn ends with a
        // scene instead of a dead error card.
        setBusyLabel('DM 正在收尾…');
        try {
          const closing = await DnD.API.chat(profile, [
            ...apiMessages,
            {
              role: 'user',
              content: opts.waitHeartbeat
                ? '[系统] 本回合工具轮次已经用完。请不要再调用任何工具，只用文字叙述当前已经发生的结果。不要向玩家提问，不要替玩家行动，也不要以“你做什么？”收尾。'
                : '[系统] 本回合工具轮次已经用完。请不要再调用任何工具，只用文字叙述当前已经发生的结果；如果需要玩家行动，把场景停在安全点并问“你做什么？”。'
            }
          ], { tools: null, signal: controller.signal });
          finalText = DnD.stripReasoningText(closing.content || '')
            .replace(/```(?:dnd-tool|tool)\s*\n[\s\S]*?```/gi, '')
            .replace(/<dnd-tool>[\s\S]*?<\/dnd-tool>/gi, '')
            .trim();
        } catch (err) {
          if (controller.signal.aborted || err?.kind === 'aborted' || err?.name === 'AbortError') throw err;
          // Keep the hard stop below; a failed closing call must not mask the turn.
        }
      }
      if (finalText != null && String(finalText).trim()) {
        DnD.pushChat(APP.game, {
          role: 'dm',
          author: 'DM',
          threadId: turnThreadId,
          text: String(finalText).trim(),
          meta: { model: profile.model, heartbeat: !!opts.headless, closing: true }
        });
      } else {
        DnD.pushChat(APP.game, {
          role: 'error',
          threadId: turnThreadId,
          text: '工具调用循环达到上限，已停止本回合。',
          meta: {
            includeInHistory: false,
            retry: true,
            detail: 'DM 用完了工具轮次，最后的无工具收尾也没有返回可用叙述。可以直接重试，或到设置 → 游戏提高“工具循环上限”。'
          }
        });
      }

      // Safety net: if a tick was scheduled but not resolved inside the tool loop,
      // run the world turn once before releasing the table. Headless side turns
      // never own the world turn; the main line does.
      if (!opts.headless && !metaHint && !controller.signal.aborted && APP.game.worldTurnDue?.due && limits.worldTurns === 0) {
        setBusyLabel('世界状态推进…');
        const world = await runWorldTurn({
          reason: APP.game.worldTurnDue.reasons.join('、'),
          signal: controller.signal,
          internal: true
        });
        if (!world.ok && world.error !== 'aborted') {
          DnD.pushChat(APP.game, {
            role: 'system',
            threadId: turnThreadId,
            text: `世界回合未能结算：${world.error}`,
            meta: { includeInHistory: false }
          });
        }
        setBusyLabel('DM 正在思考…');
      }
    } catch (err) {
      if (controller.signal.aborted || err?.kind === 'aborted' || err?.name === 'AbortError') {
        APP.lastTurnAborted = true;
        DnD.pushChat(APP.game, { role: 'system', threadId: turnThreadId, text: '已停止生成。', meta: { includeInHistory: false } });
      } else {
        turnFailed = true;
        const friendly = DnD.API.friendlyError(err);
        DnD.pushChat(APP.game, {
          role: 'error',
          author: 'system',
          threadId: turnThreadId,
          text: 'DM 调用失败',
          meta: {
            detail: `${friendly}${err?.details ? `\n\n${err.details}` : ''}`,
            retry: true
          }
        });
        toast('DM 调用失败，见聊天中的错误卡', 'bad');
      }
    } finally {
      APP.abort = null;
      APP.waitHeartbeat = false;
      if (!opts.headless && turnThread) {
        for (const id of turnThread.present) delete APP.game.lastWakes[id];
      }
      if (!opts.keepBusy) setBusy(false);
      renderLive({ forceScroll: true });
      await saveGameNow().catch((e) => toast(`保存失败：${e.message}`, 'bad'));
      if (!opts.headless) flushItemIconQueue();
    }

    // Meta / status / recap questions must not advance any clock or wake a
    // side line: the DM prompt already forbids tick/rolls/AI calls for them,
    // and the automatic side cycle has the same rule.
    if (!opts.headless && opts.cycle !== false && !turnFailed && !APP.lastTurnAborted && !metaHint) {
      await runSideLineCycle();
    }
  }

  async function runSideLineCycle() {
    if (!APP.game || APP.cycleRunning) return;

    const settleMainWait = () => {
      const result = DnD.finalizeMainWait(APP.game);
      if (!result) return false;
      scheduleSave();
      renderLive({ forceScroll: true });
      return true;
    };

    if (APP.settings.sideLineCycles === false) {
      settleMainWait();
      return;
    }
    if (!dmReady()) {
      settleMainWait();
      return;
    }

    // A newly created side line skips exactly one cycle attempt. Consume the
    // flag even when no cycle starts, otherwise a single new side line would
    // never become eligible. Sides created during this cycle keep skipPending
    // and are picked up next turn.
    let skipChanged = false;
    for (const thread of DnD.sideThreads(APP.game)) {
      if (!thread.skipPending) continue;
      thread.skipPending = false;
      thread.updatedAt = DnD.nowIso();
      skipChanged = true;
    }
    if (skipChanged) {
      DnD.touchGame(APP.game);
      scheduleSave();
    }

    const readyAiIds = () => DnD.aiPlayers(APP.game).filter((id) => (
      APP.game.players[id]?.enabled && playerReady(id)
    ));
    const cycleOptions = () => {
      const ready = readyAiIds();
      const readySet = new Set(ready);
      return {
        settings: APP.settings,
        readyAiIds: ready,
        eligibleIds: DnD.sideThreads(APP.game)
          .filter((thread) => thread.present.some((id) => readySet.has(id)))
          .map((thread) => thread.id)
      };
    };
    if (!DnD.nextLineEvent(APP.game, {
      ...cycleOptions(),
      seen: [],
      exclude: [],
      exhausted: []
    })) {
      settleMainWait();
      return;
    }

    const prevThread = APP.game.state.activeThreadId;
    const cycle = DnD.beginCycle(APP.game);
    const processed = [];
    const seen = new Set();
    const excluded = new Set();
    const exhausted = new Set();
    APP.cycleRunning = true;
    setBusy(true, '推进时间线…');
    try {
      for (let step = 0; step < DnD.MAX_SIDE_SCHEDULER_STEPS; step++) {
        if (APP.lastTurnAborted) break;
        const next = DnD.nextLineEvent(APP.game, {
          ...cycleOptions(),
          exclude: [...excluded],
          exhausted: [...exhausted],
          seen: [...seen]
        });
        if (!next) break;
        if (next.kind === 'main-end') {
          settleMainWait();
          seen.add(next.thread.id);
          continue;
        }
        const thread = DnD.threadById(APP.game, next.thread.id);
        if (!thread || thread.status === 'closed') {
          excluded.add(next.thread.id);
          continue;
        }
        const isMain = thread.kind === 'main';
        const beforeClock = { day: thread.clock.day, minute: thread.clock.minute };
        const beforeWaitIds = new Set(DnD.waitingCharacterIds(APP.game, thread));
        processed.push(thread.id);
        seen.add(thread.id);
        APP.game.state.activeThreadId = thread.id;
        APP.headless = thread.id;
        APP.waitHeartbeat = isMain;
        DnD.setCyclePhase(APP.game, 'side');

        if (next.kind === 'wake' || next.kind === 'main-wake') {
          const earliest = DnD.nextCharacterWake(APP.game, thread);
          if (earliest && DnD.diffWorldClock(thread.clock, earliest) > 0) {
            thread.clock = { day: earliest.day, minute: earliest.minute };
            thread.updatedAt = DnD.nowIso();
            if (isMain) DnD.syncWorldToMainThread(APP.game);
            DnD.appendWorldLog(APP.game, {
              kind: 'tick',
              summary: `等待到期推进 ${thread.name}：${DnD.worldClockText(beforeClock)} → ${DnD.worldClockText(thread.clock)}`,
              threadId: thread.id,
              at: thread.clock,
              location: thread.location,
              tags: ['thread', 'wait', 'wake'],
              secret: true
            });
            DnD.touchGame(APP.game);
          }
        }
        const wakeEvents = DnD.wakeDueWaits(APP.game, thread);
        DnD.deliverDueDispatches(APP.game, { threadId: thread.id });
        const beforeSummary = String(thread.summary || '');
        const message = isMain
          ? DnD.buildWaitHeartbeatMessage(APP.game, thread, cycle, wakeEvents, APP.settings)
          : DnD.buildSideHeartbeatMessage(APP.game, thread, cycle, wakeEvents, APP.settings);
        await runDMTurn({
          threadId: thread.id,
          headless: true,
          waitHeartbeat: isMain,
          heartbeat: !isMain,
          cycle: false,
          keepBusy: true,
          extraUserMessage: message
        });
        const afterThread = DnD.threadById(APP.game, thread.id);
        if (afterThread && String(afterThread.summary || '') === beforeSummary) {
          const lastDm = [...APP.game.chat].reverse().find((entry) => entry.role === 'dm' && (entry.threadId || '') === thread.id);
          if (lastDm?.text) {
            DnD.executeTool(APP.game, 'thread', {
              action: 'summarize',
              thread_id: thread.id,
              summary: DnD.truncate(String(lastDm.text).replace(/\s+/g, ' ').trim(), 500)
            }, { content: contentForGame(APP.game), settings: APP.settings });
          }
        }
        if (afterThread) {
          const progressed = DnD.diffWorldClock(beforeClock, afterThread.clock) > 0;
          const waitingNow = DnD.waitingCharacterIds(APP.game, afterThread);
          const gainedWait = waitingNow.some((id) => !beforeWaitIds.has(id));
          if (!progressed && !gainedWait) {
            if (isMain) exhausted.add(afterThread.id);
            else if (waitingNow.length) exhausted.add(afterThread.id);
            else excluded.add(afterThread.id);
          }
          for (const id of afterThread.present) delete APP.game.lastWakes[id];
        }
        APP.headless = null;
        APP.waitHeartbeat = false;
        APP.game.state.activeThreadId = prevThread;
        if (isMain && afterThread) {
          const humanWait = DnD.mainHumanWait(APP.game);
          if (humanWait && DnD.diffWorldClock(afterThread.clock, humanWait.until) <= 0) settleMainWait();
        }
        await saveGameNow().catch((e) => toast(`时间线保存失败：${e.message}`, 'bad'));
      }
    } catch (err) {
      const friendly = DnD.API.friendlyError(err);
      DnD.pushChat(APP.game, {
        role: 'error',
        threadId: prevThread,
        text: '时间线推进失败',
        meta: { detail: friendly, retry: false }
      });
    } finally {
      try {
        DnD.finishCycle(APP.game, cycle, processed);
      } catch {
        // Keep whatever clocks and lastCycleId were already written.
      }
      settleMainWait();
      DnD.deliverDueDispatches(APP.game, { threadId: prevThread });
      APP.headless = null;
      APP.waitHeartbeat = false;
      APP.game.state.activeThreadId = prevThread;
      APP.cycleRunning = false;
      setBusy(false);
      renderLive({ forceScroll: true });
      await saveGameNow().catch((e) => toast(`保存失败：${e.message}`, 'bad'));
      flushItemIconQueue();
    }
  }

  async function runToolCall(call, limits) {
    const name = call.function?.name || call.name || '';
    // A headless side heartbeat must never continue on the human line after
    // the side was merged/closed by one of its own tool calls. Stop instead of
    // letting later tick/narrate/call_player calls leak into the main line.
    if (APP.headless) {
      const headlessThread = DnD.threadById(APP.game, APP.headless);
      if (!headlessThread || headlessThread.status === 'closed') {
        return `ERROR: 当前支线（${APP.headless}）已经关闭或合并；本回合不能再调用工具。直接结束叙述，不要再推进这条线。`;
      }
    }
    const parsedArgs = parseToolArguments(call);
    if (parsedArgs.error) return `ERROR: ${name} 的参数不是合法 JSON：${parsedArgs.error.message}`;
    const args = parsedArgs.args;
    if (limits.meta) {
      const blocked = DnD.metaBlockedTool(name, args);
      if (blocked) {
        return `ERROR: 本轮是 meta / 现状问题，系统已锁定 ${blocked}。只回答已有状态；不要重试，不要推进时间、掷骰、调用 AI 或修改任何状态。`;
      }
    }
    if (name === 'narrate') {
      if (limits.narrations >= 3) {
        return 'ERROR: 本回合 narrate 已达上限（3 次）。把剩余内容留到最终叙述，不要再拆成更多中间段落。';
      }
      limits.narrations++;
    }

    const res = DnD.executeTool(APP.game, name, args, {
      content: contentForGame(APP.game),
      settings: APP.settings,
      threadId: APP.game.state.activeThreadId,
      headlessThreadId: APP.headless || '',
      waitHeartbeat: !!APP.waitHeartbeat
    });
    if (res.narrated || res.questEvent) renderLive({ forceScroll: true });

    if (res.deferred?.type === 'call_player') {
      const d = res.deferred;
      const ch = APP.game.characters[d.characterId];
      if (limits.playerCalls >= APP.settings.maxPlayerCallsPerTurn) {
        return `ERROR: 本回合 call_player 已达上限（${APP.settings.maxPlayerCallsPerTurn} 次）。不要再召唤玩家；把场景停在安全点，让玩家自己继续。`;
      }
      limits.playerCalls++;
      setBusyLabel(`${ch?.name || d.characterId} 正在考虑行动…`);
      try {
        const text = await callPlayerAgent(d.characterId, d.scene, d.private, d.threadId);
        const visibility = d.private
          ? '是私密的，玩家看不到这条回应'
          : '已经在桌面显示为 SAY/DO 两段';
        return `call_player ${d.characterId} 的回应${visibility}（INTENT 只给你裁决，不要展示给玩家）：\n${text}\n\n不要复述这段 SAY/DO，也不要用该角色名开头总结；${d.private ? '只写人类能感知的结果，' : ''}直接从环境、NPC 和掷骰结果继续。`;
      } catch (e) {
        const friendly = DnD.API.friendlyError(e);
        DnD.pushChat(APP.game, {
          role: 'error',
          author: 'system',
          text: `${ch?.name || d.characterId} 的玩家暂时无法回应`,
          meta: { detail: friendly, retry: false }
        });
        return `ERROR: ${ch?.name || d.characterId} 的玩家无法回应（${friendly.split('\n')[0]}）。不要替他/她行动；把场景停在安全点，等待玩家。`;
      } finally {
        setBusyLabel('DM 正在思考…');
      }
    }

    if (res.deferred?.type === 'ask_party') {
      const d = res.deferred;
      const max = APP.settings.maxPlayerCallsPerTurn;
      const remaining = Math.max(0, max - limits.playerCalls);
      if (!remaining) {
        return `ERROR: 本回合询问玩家的次数已达上限（${max}）。不要再召唤玩家；把场景停在安全点。`;
      }
      const ids = (d.ids || []).slice(0, remaining);
      limits.playerCalls += ids.length;
      const lines = [];
      for (const id of ids) {
        const ch = APP.game.characters[id];
        setBusyLabel(`${ch?.name || id} 正在考虑行动…`);
        try {
          const text = await callPlayerAgent(id, d.scene, d.private, d.threadId, {
            mode: d.mode,
            question: d.question,
            options: d.options
          });
          lines.push(`【${ch?.name || id}】\n${text}`);
        } catch (e) {
          const friendly = DnD.API.friendlyError(e);
          DnD.pushChat(APP.game, {
            role: 'error',
            author: 'system',
            threadId: d.threadId,
            text: `${ch?.name || id} 的玩家暂时无法回应`,
            meta: { detail: friendly, retry: false }
          });
          lines.push(`【${ch?.name || id}】无法回应（${friendly.split('\n')[0]}）`);
        }
      }
      setBusyLabel('DM 正在思考…');
      const dropped = (d.ids || []).length - ids.length;
      return `ask_party（${d.mode}）的回应${d.private ? '是私密的，玩家看不到' : '已经在桌面逐人显示'}（INTENT 只给你裁决，不要展示给玩家）：\n${lines.join('\n\n')}`
        + (d.skipped?.length ? `\n\n以下等待中的角色已被跳过：${d.skipped.join('、')}。不要叫醒他们或替他们行动；需要时先 thread wake。` : '')
        + (dropped > 0 ? `\n\n还有 ${dropped} 名 AI 因本回合询问上限未回应；不要替他们行动。` : '')
        + `\n\n不要复述这些 SAY/DO / CHOICE，也不要用角色名开头总结；${d.private ? '只写人类能感知的结果，' : ''}直接从环境、NPC 和掷骰结果继续。`;
    }

    if (res.deferred?.type === 'tick') {
      const d = res.deferred;
      if (limits.worldTurns >= 1) {
        return `${res.result}\n（本回合世界回合已达上限；世界引擎会在本回合结束后补结算。）`;
      }
      limits.worldTurns++;
      setBusyLabel('世界状态推进…');
      try {
        const world = await runWorldTurn({ reason: d.reason, signal: APP.abort?.signal, internal: true });
        if (!world.ok) {
          if (!world.aborted) {
            DnD.pushChat(APP.game, {
              role: 'system',
              threadId: d.threadId || APP.game.state.activeThreadId,
              text: '世界回合结算失败，世界状态保持上一次快照；下次触发时会重试。',
              meta: { includeInHistory: false, detail: world.error, retry: false }
            });
          }
          return `${res.result}\n世界回合结算失败：${world.error}。时间已经推进，世界状态保持上一次快照；不要编造世界变化。`;
        }
        return `${res.result}\n\n[世界引擎]\n${world.brief || '世界状态已更新，但没有额外简报。'}\n\n请根据这个世界简报继续叙述，只呈现角色能感知到的结果。`;
      } finally {
        setBusyLabel('DM 正在思考…');
      }
    }

    if (res.deferred?.type === 'time_skip') {
      const d = res.deferred;
      if (limits.timeSkips >= 1) {
        return 'ERROR: 本回合已经提交过一次时间跳跃；不要在一个回合里连续跳跃。';
      }
      limits.timeSkips++;
      if (typeof confirm === 'function') {
        const ok = confirm(
          `世界时间将跳过：${DnD.worldClockText(d.request.from)} → ${DnD.worldClockText(d.request.to)}\n\n`
          + `原因：${d.request.reason || '未说明'}\n\n`
          + '同意让世界推进这段时间吗？'
        );
        if (!ok) {
          const record = (APP.game.timeSkips || []).find((skip) => skip.id === d.timeSkipId);
          if (record && record.status === 'pending') {
            record.status = 'rejected';
            record.summary = '玩家取消了这次时间跳跃。';
            record.decisionReason = '玩家不同意';
            DnD.appendWorldLog(APP.game, {
              kind: 'time-skip',
              summary: '玩家拒绝了时间跳跃请求。',
              tags: ['time-skip', 'rejected']
            });
            DnD.touchGame(APP.game);
            scheduleSave();
          }
          return '玩家拒绝了这次时间跳跃。不要推进时间；继续当前场景，或询问玩家想怎么安排。';
        }
      }
      setBusyLabel('世界时间推进…');
      try {
        return await runTimeSkip(d.request, { signal: APP.abort?.signal });
      } finally {
        setBusyLabel('DM 正在思考…');
      }
    }

    if (!res.ok) return res.result;
    if (name === 'inventory') queueInventoryItemIcons(args);
    scheduleSave();
    renderLive();
    return res.result;
  }

  function extractTextToolCalls(text) {
    const calls = [];
    const raw = String(text || '');
    const blocks = [];
    const re = /```(?:dnd-tool|tool)\s*\n([\s\S]*?)```/gi;
    let m;
    while ((m = re.exec(raw))) blocks.push(m[1]);
    const re2 = /<dnd-tool>([\s\S]*?)<\/dnd-tool>/gi;
    while ((m = re2.exec(raw))) blocks.push(m[1]);
    if (!blocks.length) return { calls, hadBlock: false };
    let error = '';
    for (const block of blocks) {
      try {
        const data = JSON.parse(block.trim());
        const items = Array.isArray(data) ? data : data.tools && Array.isArray(data.tools) ? data.tools : data.tool ? [data] : [];
        for (const item of items) {
          const name = item.tool || item.name;
          if (!name) continue;
          calls.push({ id: DnD.uid('call'), type: 'function', function: { name, arguments: JSON.stringify(item.args || item.arguments || {}) } });
        }
      } catch (e) {
        error = e.message;
      }
    }
    return { calls, hadBlock: true, error };
  }

  async function callPlayerAgent(characterId, scene, isPrivate, threadId, ask) {
    const game = APP.game;
    const ch = game.characters[characterId];
    if (!ch) throw new Error(`角色不存在：${characterId}`);
    const p = game.players[characterId];
    if (!p || p.controller !== 'ai') throw new Error('该角色不是 AI 玩家');
    const thread = DnD.characterThread(game, characterId);
    const lineId = threadId || thread?.id || game.state.activeThreadId;
    if (thread && lineId && thread.id !== lineId) {
      throw new Error(`${ch.name} 不在当前线（${thread.id}），不能从这条线调用`);
    }
    const profile = DnD.ApiConfig.resolve(DnD.playerProfile(game, characterId, APP.settings));
    if (!profile) throw new Error('玩家模型未配置：请检查供应商绑定');
    const system = DnD.buildPlayerSystemPrompt({ game, char: ch, content: contentForGame(game), characterId, threadId: lineId });
    const user = DnD.buildPlayerUserMessage({ game, char: ch, scene, characterId, threadId: lineId, ask });
    const messages = [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ];
    // An AI player can occasionally return only reasoning / memory / plan
    // tags and no readable body. Retry up to twice, then fall back to the raw
    // result instead of showing "player unavailable".
    const maxAttempts = 3;
    let text = '';
    let lastRaw = '';
    let parsed = { entries: [] };
    let planParsed = { plan: null };
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const result = await DnD.API.chat(profile, messages, {
        tools: null,
        signal: APP.abort?.signal,
        maxTokens: profile.maxTokens || 420
      });
      lastRaw = String(result.content || '').trim();
      let candidate = DnD.stripReasoningText(lastRaw);
      candidate = candidate.replace(/^```(?:[a-zA-Z-]+)?\s*\n([\s\S]*?)```$/m, '$1').trim();
      const memoryParsed = DnD.parsePlayerMemory(candidate, { characterId, session: game.state.session.number });
      candidate = memoryParsed.text;
      const planCandidate = DnD.parsePlayerPlan(candidate, { characterId, threadId: lineId });
      candidate = planCandidate.text;
      if (candidate) {
        text = candidate;
        parsed = memoryParsed;
        planParsed = planCandidate;
        break;
      }
      console.warn(`player ${characterId}: no readable text (attempt ${attempt + 1}/${maxAttempts})`);
      if (attempt < maxAttempts - 1) {
        messages.push({ role: 'assistant', content: lastRaw.slice(0, 2000) || '（空回复）' });
        messages.push({
          role: 'user',
          content: '[系统] 上一次回复没有可读正文。请用 SAY/DO 两段重新回复；不要只输出记忆或计划标签，也不要只输出思考过程。'
        });
      }
    }
    if (!text) {
      const fallback = DnD.stripReasoningText(lastRaw).trim();
      if (!fallback) throw new Error('玩家模型没有返回可读的 SAY/DO');
      console.warn(`player ${characterId}: showing raw output after ${maxAttempts} attempts`);
      DnD.pushChat(game, {
        role: 'ai-player',
        author: ch.name,
        characterId,
        threadId: lineId,
        text: fallback,
        meta: {
          model: profile.model,
          private: !!isPrivate,
          askMode: ask?.mode || '',
          say: '',
          do: '',
          intent: '',
          choice: '',
          reason: '',
          raw: true,
          parseFailed: true
        }
      });
      scheduleSave();
      renderLive();
      return fallback;
    }
    const reply = DnD.parsePlayerReply(text, { mode: ask?.mode });
    const displayText = (reply.say || reply.do)
      ? [reply.say, reply.do].filter(Boolean).join('\n\n')
      : (reply.display || text);
    if (planParsed.plan) {
      game.plans = game.plans || {};
      game.plans[characterId] = planParsed.plan;
    }
    if (parsed.entries.length) {
      game.memories = DnD.normalizeMemories(game.memories);
      const seen = new Set(game.memories.filter((memory) => memory.characterId === characterId).map((memory) => memory.text.toLowerCase()));
      let count = game.memories.filter((memory) => memory.characterId === characterId).length;
      for (const memory of parsed.entries) {
        if (seen.has(memory.text.toLowerCase())) continue;
        if (count >= DnD.MAX_MEMORIES_PER_CHARACTER) break;
        game.memories.push(memory);
        seen.add(memory.text.toLowerCase());
        count++;
      }
    }
    DnD.pushChat(game, {
      role: 'ai-player',
      author: ch.name,
      characterId,
      threadId: lineId,
      text: displayText,
      meta: {
        model: profile.model,
        private: !!isPrivate,
        askMode: ask?.mode || '',
        say: reply.say || '',
        do: reply.do || '',
        intent: reply.intent || '',
        choice: reply.choice || '',
        reason: reply.reason || ''
      }
    });
    scheduleSave();
    renderLive();
    return text;
  }

