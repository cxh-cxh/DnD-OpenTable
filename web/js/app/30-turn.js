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
    if (!APP.game) return { ok: false, reason: 'no-game' };
    const opts = options || {};
    if (APP.busy && !opts.headless && !opts.internal) {
      // A battle handoff can legitimately begin at the tail of the turn that
      // opened the round. Keep the busy result (the caller retries) without a
      // spurious "DM 正在说话" toast.
      if (!opts.battleTurn && !opts.battleBoundary) toast('DM 正在说话，等这一回合结束');
      return { ok: false, busy: true };
    }
    if (!dmReady()) {
      openApiScreen();
      toast('先配置 DM 模型', 'bad');
      return { ok: false, reason: 'no-dm' };
    }
    const turnThreadId = opts.headless
      ? (opts.threadId || APP.game.state.activeThreadId || 'main')
      : playerViewThreadId(APP.game);
    DnD.settleAllSurvival(APP.game);
    if (!opts.headless) APP.game.state.activeThreadId = turnThreadId;
    const turnThread = DnD.threadById(APP.game, turnThreadId);
    if (turnThread) DnD.settleTravelDue(APP.game, turnThread);
    // Only arrivals that were already visible when this turn's prompt was
    // built may be consumed at turn end. A merge/move that happens inside the
    // turn adds new arrivals that must survive to the next round.
    const arrivalIdsAtStart = Array.isArray(turnThread?.pendingArrivals)
      ? Array.from(new Set(turnThread.pendingArrivals)).slice(0, 24)
      : [];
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
    const hintState = (!opts.headless && !opts.kickoff && !opts.openNextRound && !opts.travelCheckpoint && !opts.travelArrival && !opts.battleTurn && !opts.battleBoundary)
      ? DnD.buildTurnHintState(APP.game, turnThreadId)
      : { metaLock: false, metaHint: '' };
    const metaLock = hintState.metaLock;
    const metaHint = hintState.metaHint;
    const tableTalkReply = !!opts.tableTalkReply;
    const tableTalk = !!opts.tableTalk || tableTalkReply;
    // Battle turns are system-scheduled settlements, not replies to the latest
    // player message; they also must not deliver new dispatches mid-fight.
    const battleMode = !!(opts.battleTurn || opts.battleBoundary);
    // A meta / status question must not trigger new deliveries or world events.
    // Table talk is also free: it is not an action and must not advance the world.
    const delivered = (metaHint || tableTalk || battleMode) ? [] : DnD.deliverDueDispatches(APP.game, { threadId: turnThreadId });
    if (delivered.length && !opts.headless) renderChat({ forceScroll: true });
    const fullTurnHints = !opts.headless && !opts.kickoff && !opts.openNextRound && !tableTalk && !battleMode;
    const turnHints = fullTurnHints
      ? DnD.buildTurnHints(APP.game, turnThreadId, { humanId: APP.game.activeCharacterId || activeHumanId(), offerHumanId: activeHumanId(), metaHint })
      : [
        tableTalk && !metaLock ? '[系统] 桌边交谈：如果玩家在向某个 AI 提出请求、计划或命令（包括“下一回合/等会”），必须调用 ask_players 让该 AI 口头回应；不要用“还没轮到你”代替回答，也不要替它答应或拒绝。它不会因此在本轮行动。' : '',
        !opts.headless && !opts.kickoff && !metaLock ? DnD.threadIsolationHint(APP.game, turnThreadId) : ''
      ].filter(Boolean).join('\n\n');
    APP.lastTurnAborted = false;
    const profile = DnD.ApiConfig.resolve(APP.settings.assignments.dm);
    if (!profile) {
      openApiScreen();
      toast('DM 绑定的供应商不存在，请重新选择', 'bad');
      return { ok: false, reason: 'no-profile' };
    }
    let mode = tableTalkReply || profile.toolMode === 'text' ? 'text' : 'native';
    const limits = {
      worldTurns: 0,
      timeSkips: 0,
      narrations: 0,
      meta: metaLock,
      tableTalk: tableTalk && !metaLock,
      tableTalkQueue: [],
      levelUpQueue: [],
      openNextRound: !!opts.openNextRound,
      battleTurn: !!opts.battleTurn,
      battleAdvances: 0,
      battleBoundary: !!opts.battleBoundary,
      roundResolved: false,
      roundReviewHandled: false,
      roundOpenedScene: false,
      openingError: false,
      splitTurn: false
    };
    const controller = new AbortController();
    APP.abort = controller;
    APP.waitHeartbeat = !!opts.waitHeartbeat;
    const busyLabel = tableTalkReply
      ? 'DM 正在回应桌边…'
      : opts.battleBoundary
      ? 'DM 正在选择下一轮…'
      : opts.battleTurn
        ? 'DM 正在结算战斗…'
        : opts.openNextRound
          ? 'DM 正在写下一轮开场…'
          : opts.roundReview
            ? 'DM 正在审查本轮…'
            : (opts.headless && turnThread)
              ? `DM 正在推进支线「${turnThread.name}」…`
              : 'DM 正在思考…';
    setBusy(true, busyLabel);

    const turnContent = contentForGame(APP.game);
    let budgetWarned = false;
    const makeTurnContext = (textMode) => {
      const base = { ...APP.settings };
      const limit = DnD.clamp(DnD.intOr(base.contextBudgetTokens, 32000), 8000, 200000);
      const tools = textMode ? null : DnD.dmToolsFor(APP.game);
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
          heartbeat: !!opts.headless && !opts.waitHeartbeat && !opts.roundReview && !battleMode,
          waitHeartbeat: !!opts.waitHeartbeat,
          meta: !!metaHint,
          tableTalk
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
          heartbeat: !!opts.headless && !opts.waitHeartbeat && !opts.roundReview && !battleMode,
          waitHeartbeat: !!opts.waitHeartbeat,
          meta: !!metaHint,
          tableTalk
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
            tools: mode === 'native' ? DnD.dmToolsFor(APP.game) : null,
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
        DnD.addApiUsage(APP.game, 'dm', result.usage);

        if (mode === 'native') {
          if (result.toolCalls?.length) {
            apiMessages.push({ role: 'assistant', content: result.content || null, tool_calls: result.toolCalls });            for (const call of result.toolCalls) {
              const toolResult = await runToolCall(call, limits);
              apiMessages.push({ role: 'tool', tool_call_id: call.id, content: toolResult });
              if (limits.roundOpenedScene) break;
            }
            if (limits.roundOpenedScene) { finalText = ''; break; }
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
              if (limits.roundOpenedScene) break;
            }
            if (limits.roundOpenedScene) { finalText = ''; break; }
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

      if (!limits.roundOpenedScene && (finalText == null || !String(finalText).trim())) {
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
          DnD.addApiUsage(APP.game, 'dm', closing.usage);
          finalText = DnD.stripReasoningText(closing.content || '')
            .replace(/```(?:dnd-tool|tool)\s*\n[\s\S]*?```/gi, '')
            .replace(/<dnd-tool>[\s\S]*?<\/dnd-tool>/gi, '')
            .trim();
        } catch (err) {
          if (controller.signal.aborted || err?.kind === 'aborted' || err?.name === 'AbortError') throw err;
          // Keep the hard stop below; a failed closing call must not mask the turn.
        }
      }
      turnFailed = pushDmTurnResult({ profile, finalText, turnFailed, threadId: turnThreadId, headless: !!opts.headless, limits });

      // A battle settlement turn that never advances the battle cursor and
      // never resolves/closes the round is a failed turn; the app retries from
      // the same actor instead of silently leaving the fight wedged.
      if (!turnFailed && !APP.lastTurnAborted && opts.battleTurn && !limits.battleAdvances) {
        turnFailed = true;
        DnD.pushChat(APP.game, {
          role: 'error',
          threadId: turnThreadId,
          text: 'DM 没有推进战斗回合',
          meta: {
            includeInHistory: false,
            retry: true,
            detail: '战斗结算回合必须用 round next 结束当前行动者；所有行动者结束后用 round resolve(2) 结算本轮。本轮保持未结算，系统会自动重试。'
          }
        });
      }

      if (!turnFailed && !APP.lastTurnAborted && limits.tableTalkQueue.length) {
        await runTableTalkRequests(turnThreadId, limits.tableTalkQueue, controller.signal);
      }
      if (!turnFailed && !APP.lastTurnAborted && limits.levelUpQueue.length) {
        await runLevelUpRequests(limits.levelUpQueue, controller.signal);
      }

      const liveRound = DnD.roundForThread(APP.game, turnThreadId);
      if (liveRound && (liveRound.mode !== 'battle' || liveRound.phase === 'closed')) {
        resetBattleIntroForLine(turnThreadId);
      }
      if (liveRound?.phase === 'resolved') {
        clearRoundResolveNotice(APP.game, liveRound.id);
      }
      pruneStaleRoundResolveNotices(APP.game);
      if (!metaHint && !tableTalk) DnD.clearThreadArrivals(APP.game, turnThreadId, arrivalIdsAtStart);

      if (!roundRuntime(turnThreadId).reviewing && !opts.battleTurn && !opts.battleBoundary && roundRuntime(turnThreadId).pendingOpen) {
        const roundJob = roundRuntime(turnThreadId);
        const pending = roundJob.pendingOpen;
        roundJob.pendingOpen = null;
        startRound(pending).catch((err) => {
          console.error(err);
          toast(`回合开启失败：${DnD.API.friendlyError(err).split('\n')[0]}`, 'bad');
        });
      } else {
        const roundJob = roundRuntime(turnThreadId);
        if (!roundJob.reviewing && roundJob.pendingReference) {
          const pending = roundJob.pendingReference;
          roundJob.pendingReference = null;
          handleRoundReference(pending)
            .then(() => maybeAutoResolveRound(turnThreadId))
            .catch((err) => toast(`定向回应失败：${DnD.API.friendlyError(err).split('\n')[0]}`, 'bad'));
        } else if (!roundJob.reviewing && roundJob.pendingConflict) {
          const pending = roundJob.pendingConflict;
          roundJob.pendingConflict = null;
          handleRoundConflict(pending)
            .then(() => maybeAutoResolveRound(turnThreadId))
            .catch((err) => toast(`冲突调整失败：${DnD.API.friendlyError(err).split('\n')[0]}`, 'bad'));
        }
      }

      // Safety net: if a tick was scheduled but not resolved inside the tool loop,
      // run the world turn once before releasing the table. Headless side turns
      // never own the world turn; the main line does.
      if (!opts.headless && !opts.openNextRound && !metaHint && !tableTalk && !controller.signal.aborted && APP.game.worldTurnDue?.due && limits.worldTurns === 0 && !battleMode) {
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
    if (!opts.headless && opts.cycle !== false && !turnFailed && !APP.lastTurnAborted && !metaHint && !tableTalk) {
      await runSideLineCycle();
    }
    return {
      ok: !turnFailed && !APP.lastTurnAborted,
      aborted: !!APP.lastTurnAborted,
      failed: turnFailed,
      openingFailed: !!limits.openingError && !limits.roundOpenedScene
    };
  }

  async function runTravelCheckpointTurn(threadId) {
    if (!APP.game || APP.travelCheckpointRunning) return;
    const thread = DnD.threadById(APP.game, threadId);
    const journey = thread ? DnD.journeyForThread(APP.game, thread.id) : null;
    if (!journey?.checkpoint) return;
    APP.travelCheckpointRunning = true;
    try {
      await runDMTurn({
        threadId: thread.id,
        internal: true,
        travelCheckpoint: true,
        cycle: false,
        extraUserMessage: DnD.buildTravelCheckpointMessage(APP.game, journey)
      });
    } finally {
      APP.travelCheckpointRunning = false;
    }
  }

  async function runTravelArrivalTurn(threadId) {
    if (!APP.game || APP.travelCheckpointRunning) return;
    const thread = DnD.threadById(APP.game, threadId);
    const journey = thread ? DnD.journeyForThread(APP.game, thread.id) : null;
    if (!journey || journey.status !== 'arrived') return;
    APP.travelCheckpointRunning = true;
    try {
      await runDMTurn({
        threadId: thread.id,
        internal: true,
        travelArrival: true,
        cycle: false,
        extraUserMessage: `【抵达】${journey.from} → ${journey.to}。请用 narrate 写到达场景，并询问玩家下一步。`
      });
    } finally {
      APP.travelCheckpointRunning = false;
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
    const scheduled = DnD.scheduledLineThread(APP.game);
    if (!scheduled || scheduled.id === playerViewThreadId(APP.game)) {
      settleMainWait();
      return;
    }
    // A side battle at its resolved boundary must choose battle vs explore in
    // the boundary turn, not through a generic side-line heartbeat.
    if (scheduled.round?.mode === 'battle' && scheduled.round.phase === 'resolved') {
      await startBattleBoundaryTurn(scheduled.id);
      return;
    }

    // A newly created side line skips exactly one cycle attempt. Consume the
    // flag even when no cycle starts, otherwise a single new side line would
    // never become eligible. Sides created during this cycle keep skipPending
    // and are picked up next turn.
    const skipScheduled = !!scheduled.skipPending;
    let skipChanged = false;
    for (const thread of DnD.schedulerThreads(APP.game)) {
      if (!thread.skipPending) continue;
      thread.skipPending = false;
      thread.updatedAt = DnD.nowIso();
      skipChanged = true;
    }
    if (skipChanged) {
      DnD.touchGame(APP.game);
      scheduleSave();
    }
    if (skipScheduled) {
      settleMainWait();
      return;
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
        eligibleIds: DnD.schedulerThreads(APP.game)
          .filter((thread) => thread.present.some((id) => readySet.has(id)))
          .map((thread) => thread.id)
      };
    };
    const hasOpenRound = scheduled.round && ['declare', 'review'].includes(scheduled.round.phase);
    if (!hasOpenRound && !DnD.nextLineEvent(APP.game, {
      ...cycleOptions(),
      sidesOnly: true,
      eligibleIds: [scheduled.id],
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
      const pendingRounds = [scheduled]
        .filter((thread) => thread.round && ['declare', 'review'].includes(thread.round.phase));
      for (const thread of pendingRounds) {
        if (APP.lastTurnAborted) break;
        const live = DnD.threadById(APP.game, thread.id);
        if (!live || live.status === 'closed') continue;
        const previousThread = APP.game.state.activeThreadId;
        APP.game.state.activeThreadId = live.id;
        APP.headless = live.id;
        APP.waitHeartbeat = false;
        setBusyLabel(`正在推进支线「${live.name}」…`);
        try {
          const roundResult = await advanceSideThreadRound(live);
          processed.push(live.id);
          seen.add(live.id);
          if (roundResult === 'busy') excluded.add(live.id);
        } finally {
          APP.headless = null;
          APP.waitHeartbeat = false;
          APP.game.state.activeThreadId = previousThread;
        }
        await saveGameNow().catch((e) => toast(`时间线保存失败：${e.message}`, 'bad'));
      }

      for (let step = 0; step < DnD.MAX_SIDE_SCHEDULER_STEPS; step++) {
        if (APP.lastTurnAborted) break;
        // Re-schedule after every resolve. Only the line that is currently
        // scheduled may advance; ties go to the player line, so a side line
        // that has caught up stops instead of opening another round.
        const scheduledNow = DnD.scheduledLineThread(APP.game);
        if (!scheduledNow || scheduledNow.id === playerViewThreadId(APP.game)) break;
        const next = DnD.nextLineEvent(APP.game, {
          ...cycleOptions(),
          sidesOnly: true,
          eligibleIds: [scheduledNow.id],
          exclude: [...excluded],
          exhausted: [...exhausted],
          seen: [...seen]
        });
        if (!next) break;
        if (next.kind === 'travel') {
          const travelThread = DnD.threadById(APP.game, next.thread.id);
          const journey = DnD.journeyForThread(APP.game, next.thread.id);
          if (!travelThread || !journey) {
            excluded.add(next.thread.id);
            continue;
          }
          const result = DnD.settleTravelCheckpoint(APP.game, travelThread, journey);
          processed.push(travelThread.id);
          seen.add(travelThread.id);
          if (result.mode === 'continue') continue;
          if (travelThread.id === playerViewThreadId(APP.game)) {
            await saveGameNow().catch(() => {});
            if (result.mode === 'arrive') await runTravelArrivalTurn(travelThread.id);
            else await runTravelCheckpointTurn(travelThread.id);
          } else {
            const previousThread = APP.game.state.activeThreadId;
            APP.game.state.activeThreadId = travelThread.id;
            APP.headless = travelThread.id;
            APP.waitHeartbeat = false;
            try {
              await runDMTurn({
                threadId: travelThread.id,
                headless: true,
                heartbeat: true,
                cycle: false,
                keepBusy: true,
                extraUserMessage: DnD.buildTravelCheckpointMessage(APP.game, journey)
              });
            } finally {
              APP.headless = null;
              APP.waitHeartbeat = false;
              APP.game.state.activeThreadId = previousThread;
            }
          }
          continue;
        }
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
        const isMain = thread.id === playerViewThreadId(APP.game);
        const beforeClock = { day: thread.clock.day, minute: thread.clock.minute };
        const beforeWaitIds = new Set(DnD.waitingCharacterIds(APP.game, thread));
        processed.push(thread.id);
        seen.add(thread.id);
        APP.game.state.activeThreadId = thread.id;
        APP.headless = thread.id;
        APP.waitHeartbeat = isMain;
        DnD.setCyclePhase(APP.game, 'side');

        if (!isMain) {
          const roundResult = await advanceSideThreadRound(thread);
          if (roundResult === 'handled' || roundResult === 'busy') {
            if (roundResult === 'busy') excluded.add(thread.id);
            APP.headless = null;
            APP.waitHeartbeat = false;
            APP.game.state.activeThreadId = prevThread;
            await saveGameNow().catch((e) => toast(`时间线保存失败：${e.message}`, 'bad'));
            continue;
          }
        }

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
          const lastDm = [...APP.game.chat].reverse().find((entry) => entry.role === 'dm' && (entry.threadId || '') === thread.id && !entry.meta?.handoff);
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
      // A side cycle may have ended with the player line scheduled and still
      // at a resolved boundary. That happens when the main review's own
      // runSideLineCycle call returned early because another cycle was already
      // running. Open the player's next round now that scheduling is stable.
      maybeOpenScheduledPlayerRound();
      renderLive({ forceScroll: true });
      await saveGameNow().catch((e) => toast(`保存失败：${e.message}`, 'bad'));
      flushItemIconQueue();
    }
  }

  async function runToolCall(call, limits) {
    const name = call.function?.name || call.name || '';
    // A headless side heartbeat must never continue on the human line after
    // the side was merged/closed by one of its own tool calls. Stop instead of
    // letting later tick/narrate/round calls leak into the main line.
    if (APP.headless) {
      const headlessThread = DnD.threadById(APP.game, APP.headless);
      if (!headlessThread || headlessThread.status === 'closed') {
        return `ERROR: 当前支线（${APP.headless}）已经关闭或合并；本回合不能再调用工具。直接结束叙述，不要再推进这条线。`;
      }
    }
    const parsedArgs = parseToolArguments(call);
    if (parsedArgs.error) return `ERROR: ${name} 的参数不是合法 JSON：${parsedArgs.error.message}`;
    const args = parsedArgs.args;
    if (limits.splitTurn && (name === 'narrate' || name === 'set_scene')) return 'ERROR: 分线已完成；本回合必须结束，不要再叙述或改场景。';
    if (limits.splitTurn && name === 'round' && String(args?.action || '') === 'open') return 'ERROR: 分线后本回合必须结束；不要开下一轮。';
    if (limits.openNextRound) {
      if (name === 'tick' || name === 'request_time_skip') {
        return 'ERROR: 本轮只写下一轮开场，不推进时间。直接调用 round open。';
      }
      if (name === 'advance_session' || name === 'new_session') {
        return 'ERROR: 本轮只写下一轮开场，不推进 session。先写开场，session 推进留给正常的 DM 回合。';
      }
      if (name === 'round') {
        const action = ['open', 'status', 'reference', 'conflict', 'reject', 'warn', 'close', 'resolve'].includes(args?.action)
          ? args.action
          : 'open';
        if (!['open', 'status', 'close'].includes(action)) {
          return 'ERROR: 本轮只允许 round open/status/close；上一轮已经结算，不要再 resolve/reference/conflict/reject/warn。';
        }
      }
    }
    if (limits.battleTurn) {
      const battleThreadId = APP.headless || APP.game.state.activeThreadId;
      const battleRound = DnD.roundForThread(APP.game, battleThreadId);
      if (name === 'round') {
        const action = ['open', 'status', 'join', 'next', 'reference', 'conflict', 'reject', 'warn', 'close', 'resolve'].includes(args?.action)
          ? args.action
          : 'open';
        if (action === 'open' || (action === 'close' && battleRound?.phase === 'resolved')) {
          const roundError = battleTurnRoundError(action, limits, battleRound);
          if (roundError) return roundError;
        } else if (action === 'join') {
          if (battleRound?.battle?.turnPhase === 'resolving') {
            return 'ERROR: 当前行动者正在结算，不能 round join；先用 round next 结束这一回合，再让新参战者加入本回合。';
          }
        } else if (!['next', 'resolve', 'close', 'status'].includes(action)) {
          return 'ERROR: 战斗回合只允许 round next/resolve/close/status（非结算阶段还可 round join）；不要 reference/conflict/reject/warn，也不要在同一轮重复 open。';
        }
      } else if (name === 'thread') {
        const threadAction = String(args?.action || 'list');
        if (['wait', 'wake', 'continue'].includes(threadAction)) return 'ERROR: 战斗回合不能使用 thread wait/wake/continue；战斗结束请用 round close 写清原因。';
        if (!['split', 'move', 'merge', 'close'].includes(threadAction)) return `ERROR: 战斗回合只允许 thread split/move/merge/close 调整参战者；不能使用 thread ${threadAction}。`;
        if (threadAction === 'move' && String(args?.thread_id || '') === battleThreadId) return 'ERROR: 活动战斗轮中不能从别处把角色 move 进当前战斗线；先 round resolve，到 boundary 再汇合。召唤物请用 npc/character + round join。';
        if (threadAction === 'merge' && String(args?.into_thread_id || args?.thread_id || '') === battleThreadId) return 'ERROR: 活动战斗轮中不能把其他线 merge 进当前战斗线；先 round resolve，到 boundary 再汇合。';
        if (battleRound?.battle?.turnPhase === 'resolving') {
          return 'ERROR: 当前行动者正在结算，不能改分线拓扑；先用 round next 结束这一回合。';
        }
      } else if (name === 'tick' || name === 'request_time_skip') {
        return 'ERROR: 战斗回合不推进时间；所有耗时由 round resolve(2) 结算。';
      } else if (!['narrate', 'roll_dice', 'character', 'npc', 'inventory', 'log_event'].includes(name)) {
        return `ERROR: 战斗结算回合不允许 ${name}；只结算当前行动者（round next/resolve/close），必要时用 narrate/roll_dice/character/npc/inventory/log_event。`;
      }
    }
    if (limits.battleBoundary) {
      if (name === 'round') {
        const action = ['open', 'status', 'join', 'next', 'reference', 'conflict', 'reject', 'warn', 'close', 'resolve'].includes(args?.action) ? args.action : 'open';
        if (!['open', 'close', 'status', 'join'].includes(action)) {
          return 'ERROR: 战斗结束回合只能选择 round open（下一轮战斗或探索）/join（新到达者加入下一轮）/close/status。';
        }
      } else if (name === 'thread') {
        const threadAction = String(args?.action || 'list');
        if (!['move', 'merge'].includes(threadAction)) return `ERROR: 战斗结束回合只允许 thread move/merge 处理新到达者和待汇合空线；不能使用 thread ${threadAction}。`;
      } else if (!['narrate', 'roll_dice'].includes(name)) {
        return `ERROR: 战斗结束回合不允许 ${name}；只选择下一轮（round open）、处理汇合（thread move/merge + round join）、掷先攻（roll_dice）、结束场景（round close）或简短叙述（narrate）。`;
      }
    }
    if (limits.meta) {
      const blocked = DnD.metaBlockedTool(name, args);
      if (blocked) {
        return `ERROR: 本轮是 meta / 现状问题，系统已锁定 ${blocked}。只回答已有状态；不要重试，不要推进时间、掷骰、调用 AI 或修改任何状态。`;
      }
    } else if (limits.tableTalk) {
      const blocked = DnD.tableTalkBlockedTool(name, args);
      if (blocked) {
        return `ERROR: 本轮是桌边交谈，不是行动；系统已锁定 ${blocked}。只回答/转问/拒绝回答，不要推进时间、掷骰、结算本轮或修改状态。`;
      }
    }
    if (name === 'ask_players' && !limits.tableTalk) {
      return 'ERROR: ask_players 只在桌边交谈回合可用；行动轮请用 round open / round reference。';
    }
    if (name === 'narrate') {
      if (limits.narrations >= 3) {
        return 'ERROR: 本回合 narrate 已达上限（3 次）。把剩余内容留到最终叙述，不要再拆成更多中间段落。';
      }
      limits.narrations++;
    }

    if (name === 'tick' || name === 'request_time_skip') {
      const roundThread = DnD.threadById(APP.game, APP.headless || APP.game.state.activeThreadId);
      if (roundThread?.round && ['declare', 'review'].includes(roundThread.round.phase)) {
        return 'ERROR: 时间只在 round 结算时推进；请用 round 的 resolve 动作（duration_minutes），不要直接 tick / request_time_skip。';
      }
    }
    const roundAction = name === 'round' ? DnD.roundToolAction(args) : '';
    if (limits.roundOpenedScene && (name === 'narrate' || name === 'set_scene')) return 'ERROR: round open ended this turn; do not add more narration.';
    if (limits.roundResolved && name === 'round' && roundAction === 'open') return 'ERROR: this round already resolved; end the turn and let the scheduler open the next round.';
    if (limits.openNextRound && roundAction === 'open') {
      const openingError = DnD.roundOpeningArgsError(args);
      if (openingError) { limits.openingError = true; return openingError; }
    }
    const res = DnD.executeTool(APP.game, name, args, {
      content: contentForGame(APP.game),
      settings: APP.settings,
      threadId: APP.game.state.activeThreadId,
      headlessThreadId: APP.headless || '',
      waitHeartbeat: !!APP.waitHeartbeat,
      requireHandoff: !!limits.openNextRound
    });
    maybeShowBattleIntroOnOpen(name, args, res); // battle intro before DM text
    if (!res.ok && limits.openNextRound && roundAction === 'open') limits.openingError = true;
    if (res.ok && roundAction === 'open' && String(args?.scene || '').trim()) limits.roundOpenedScene = true;
    if (res.ok && roundAction === 'resolve') limits.roundResolved = true;
    if (res.ok && DnD.roundReviewActionHandled(roundAction)) limits.roundReviewHandled = true;
    if (res.ok && name === 'thread' && String(args?.action || '') === 'split') limits.splitTurn = true;
    if (res.ok && roundAction && roundAction === 'close') {
      resetBattleIntroForLine(APP.headless || APP.game.state.activeThreadId);
    }
    if (limits.battleTurn && name === 'round' && res.ok) {
      const battleAction = String(args?.action || 'open');
      if ((battleAction === 'join' && res.joinedThisRound) || ['next', 'resolve', 'close'].includes(battleAction)) limits.battleAdvances++;
    }
    if (limits.battleTurn && name === 'thread' && res.ok && ['split', 'move', 'merge', 'close'].includes(String(args?.action || ''))) limits.battleAdvances++;
    if (res.deferred?.type === 'tableTalk') {
      limits.tableTalkQueue.push(res.deferred.payload);
      return `${res.result} 本回合结束后系统会逐个调用他们。`;
    }
    if (res.deferred?.type === 'levelup') {
      limits.levelUpQueue.push(res.deferred.payload || {});
      return levelUpDeferredMessage(res.result, res.deferred.payload || {});
    }
    if (res.narrated || res.questEvent) renderLive({ forceScroll: true });

    if (res.deferred?.type === 'round') {
      const d = res.deferred;
      const runtime = roundRuntime(d.payload?.threadId);
      if (d.action === 'open') {
        runtime.pendingOpen = d.payload;
        scheduleAiWatchdog(d.payload?.threadId);
        return '本轮已开启；系统会收集玩家/AI 宣言，等全员确认后再叫你审查/结算。本回合结束，不要再开启另一轮。';
      }
      if (d.action === 'reference') {
        runtime.pendingReference = d.payload;
        return '定向 re-poll 已排队；本回合结束，不要现在结算。';
      }
      if (d.action === 'conflict') {
        runtime.pendingConflict = d.payload;
        return '冲突已重开；本回合结束，等目标调整。';
      }
      if (d.action === 'reject') {
        runtime.pendingReject = true;
        return '行动已退回；系统会重新轮询被退回的 AI，人类玩家会重新提交。请在最终文本中列出被退回角色的原行动和原因。';
      }
      if (d.action === 'warn') {
        runtime.pendingWarn = true;
        return '危险警告已发出；人类会确认或调整，AI 会重新决定。请在最终文本中用对话语气说清后果并问“你仍然要这么做吗？”。';
      }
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
        const kind = d.request.kind || 'time-skip';
        const prefix = kind === 'travel'
          ? '队伍将在这段时间旅行'
          : kind === 'wait'
            ? '角色将在这段时间停留/休息（自给自足）'
            : '世界时间将跳过';
        const ok = confirm(
          `${prefix}：${DnD.worldClockText(d.request.from)} → ${DnD.worldClockText(d.request.to)}\n\n`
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
    DnD.settleAllSurvival(game);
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
        signal: ask?.signal || APP.abort?.signal,
        maxTokens: profile.maxTokens || 420
      });
      DnD.addApiUsage(game, 'player', result.usage);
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
      const fallbackReply = DnD.parsePlayerReply(fallback, { mode: ask?.mode });
      if (!fallbackReply.say && !fallbackReply.do && ask?.mode !== 'decision') {
        throw new Error('玩家模型只返回了 INTENT/TARGET，没有可显示的 SAY/DO');
      }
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
          say: fallbackReply.say || '',
          do: fallbackReply.do || '',
          intent: fallbackReply.intent || '',
          choice: fallbackReply.choice || '',
          reason: fallbackReply.reason || '',
          raw: true,
          parseFailed: true
        }
      });
      scheduleSave();
      renderLive();
      return ask?.returnParsed ? { text: fallback, reply: fallbackReply } : fallback;
    }
    const reply = DnD.parsePlayerReply(text, { mode: ask?.mode });
    if (!reply.say && !reply.do && ask?.mode !== 'decision') {
      throw new Error('玩家模型只返回了 INTENT/TARGET，没有可显示的 SAY/DO');
    }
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
    return ask?.returnParsed ? { text, reply } : text;
  }

