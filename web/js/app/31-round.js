// Slice: app round manager. Part of the concatenated app IIFE; shared scope with 30-turn.js and 20-actions.js. Rules: docs/rules/players.md
  /* ------------------------------------------------------------------ */
  /* Round manager                                                      */
  /* ------------------------------------------------------------------ */

  function roundRuntime(threadId) {
    const game = APP.game;
    if (APP.roundJobsGameId !== (game?.id || '')) {
      APP.roundJobs = Object.create(null);
      APP.roundJobsGameId = game?.id || '';
    }
    if (!APP.roundJobs) APP.roundJobs = Object.create(null);
    const key = String(threadId || playerViewThreadId(game) || 'main');
    if (!APP.roundJobs[key]) {
      APP.roundJobs[key] = {
        threadId: key,
        active: false,
        running: false,
        runningSince: 0,
        runId: 0,
        lastStartError: '',
        editing: false,
        timer: null,
        pendingOpen: null,
        pendingReference: null,
        pendingConflict: null,
        pendingReject: false,
        pendingWarn: false,
        openingNext: false,
        reviewing: false,
        reviewPasses: 0,
        reviewFailures: 0,
        resolveFailures: 0,
        retryTimer: null,
        aiWatchdog: null
      };
    }
    return APP.roundJobs[key];
  }

  function resetRoundRuntimeForGame() {
    if (APP.roundJobs) {
      for (const runtime of Object.values(APP.roundJobs)) {
        if (runtime.timer) clearTimeout(runtime.timer);
        if (runtime.retryTimer) clearTimeout(runtime.retryTimer);
        clearBattleTimers(runtime);
        if (runtime.aiWatchdog) clearTimeout(runtime.aiWatchdog);
      }
    }
    APP.roundJobs = null;
    APP.roundJobsGameId = '';
    APP.tableTalkFollowUps = [];
    APP.resumedRounds = new Set();
    APP.playerCallLocks = new Set();
  }

  function scheduleRoundRetry(threadId) {
    const runtime = roundRuntime(threadId);
    if (runtime.retryTimer) clearTimeout(runtime.retryTimer);
    runtime.retryTimer = setTimeout(() => {
      runtime.retryTimer = null;
      maybeAutoResolveRound(threadId);
    }, 3000);
  }

  function activeRoundForUi() {
    const game = APP.game;
    if (!game) return null;
    const thread = DnD.threadById(game, playerViewThreadId(game)) || DnD.activeThread(game);
    const round = thread?.round;
    return round && round.phase !== 'closed' && round.phase !== 'resolved' ? round : null;
  }

  function roundHumanEntry(round) {
    const game = APP.game;
    if (!game || !round) return null;
    const id = game.activeCharacterId || activeHumanId();
    return round.participants?.find((entry) => entry.id === id) || null;
  }

  function recentRoundTalk(threadId, limit) {
    const game = APP.game;
    if (!game) return '';
    const n = Math.max(0, Math.min(12, Number(limit) || 6));
    return (game.chat || [])
      .filter((m) => (m.threadId || 'main') === threadId)
      .filter((m) => !m.meta?.ooc)
      .filter((m) => (m.role === 'player' && m.meta?.mode === 'talk') || (m.role === 'ai-player' && m.meta?.say))
      .slice(-n)
      .map((m) => {
        const name = game.characters?.[m.characterId]?.name || m.author || '?';
        const text = m.role === 'player' ? m.text : m.meta?.say;
        return `- ${name}：${DnD.truncate(String(text || ''), 400)}`;
      })
      .join('\n');
  }
  let roundReconcilerTimer = null;

  function reconcileStuckRounds() {
    const game = APP.game;
    if (!game || APP.busy) return;
    const playerThreadId = playerViewThreadId(game);
    const scheduled = DnD.scheduledLineThread(game);
    for (const thread of game.state.threads || []) {
      if (thread.status === 'closed') continue;
      if (scheduled && thread.id !== scheduled.id) continue;
      const round = thread.round;
      if (!round || !['declare', 'review'].includes(round.phase)) continue;
      const runtime = roundRuntime(thread.id);
      const age = runtime.runningSince ? Date.now() - runtime.runningSince : Infinity;
      const stale = (runtime.running || runtime.reviewing) && age > 60000;
      if (stale) {
        console.warn('round reconciler: resetting stale round runtime', thread.id, age);
        runtime.running = false;
        runtime.reviewing = false;
        runtime.runningSince = 0;
        runtime.runId = (runtime.runId || 0) + 1;
        runtime.lastStartError = '';
        toast('检测到 DM 审查卡住，正在重试');
      }
      if (round.mode === 'battle') { reconcileBattleRound(thread, runtime); continue; }
      if (round.phase === 'declare') {
        const thinking = round.participants.filter((entry) => entry.controller === 'ai' && entry.status === 'thinking');
        if (thinking.length) {
          if (runtime.running) continue;
          startRound({
            threadId: thread.id, roundId: round.id, scene: round.scene,
            question: round.question, mode: round.mode,
            ids: round.participants.map((entry) => entry.id)
          }).catch((err) => {
            console.error('round reconciler retry failed', err);
          });
          continue;
        }
        if (DnD.roundCanAutoResolve(game, thread.id) && !runtime.running && !runtime.reviewing && !runtime.timer) {
          maybeAutoResolveRound(thread.id);
        }
        continue;
      }
      if (round.phase === 'review'
        && DnD.roundCanAutoResolve(game, thread.id)
        && !runtime.running
        && !runtime.reviewing
        && !runtime.timer
        && !runtime.retryTimer) {
        maybeAutoResolveRound(thread.id);
      }
    }
    if (scheduled && scheduled.id !== playerThreadId && !APP.cycleRunning && !APP.busy) {
      runSideLineCycle().catch((err) => console.error('side-line scheduler failed', err));
    } else if (scheduled && scheduled.id === playerThreadId) {
      maybeOpenScheduledPlayerRound();
    }
  }
  function startRoundReconciler() {
    if (roundReconcilerTimer) return;
    roundReconcilerTimer = setInterval(reconcileStuckRounds, 15000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reconcileStuckRounds();
    });
    window.addEventListener('focus', () => reconcileStuckRounds());
  }
  function scheduleAiWatchdog(threadId) {
    const runtime = roundRuntime(threadId);
    if (runtime.aiWatchdog) clearTimeout(runtime.aiWatchdog);
    runtime.aiWatchdog = setTimeout(() => {
      runtime.aiWatchdog = null;
      const game = APP.game;
      if (!game) return;
      const round = DnD.roundForThread(game, threadId);
      if (!round || round.phase !== 'declare') return;
      const thinking = round.participants.filter((entry) => entry.controller === 'ai' && entry.status === 'thinking');
      if (!thinking.length) return;
      if (runtime.running) {
        scheduleAiWatchdog(threadId);
        return;
      }
      startRound({
        threadId,
        roundId: round.id,
        scene: round.scene,
        question: round.question,
        mode: round.mode,
        ids: round.participants.map((entry) => entry.id)
      });
    }, 45000);
  }

  const AI_DECLARE_TIMEOUT_MS = 45000;

  function playerCallLockKey(entry, threadId) {
    return `${APP.game?.id || 'game'}:${threadId || 'main'}:${entry?.id || ''}`;
  }
  function callPlayerWithTimeout(entry, scene, threadId, ask, isPrivate = false) {
    const key = playerCallLockKey(entry, threadId);
    if (!APP.playerCallLocks) APP.playerCallLocks = new Set();
    if (APP.playerCallLocks.has(key)) {
      return Promise.reject(new Error(`${entry?.name || entry?.id || 'AI 玩家'} 正在回应另一个请求`));
    }
    APP.playerCallLocks.add(key);
    const controller = new AbortController();
    const external = ask?.signal || APP.abort?.signal || null;
    const onAbort = () => controller.abort();
    if (external) {
      if (external.aborted) controller.abort();
      else external.addEventListener('abort', onAbort, { once: true });
    }
    let timer = null;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('AI 玩家响应超时'));
      }, AI_DECLARE_TIMEOUT_MS);
    });
    return Promise.race([
      callPlayerAgent(entry.id, scene, !!isPrivate, threadId, { ...ask, signal: controller.signal }),
      timeout
    ]).finally(() => {
      APP.playerCallLocks.delete(key);
      if (timer) clearTimeout(timer);
      if (external) external.removeEventListener('abort', onAbort);
    });
  }

  function fallbackThinkingAi(game, threadId, reason) {
    const round = DnD.roundForThread(game, threadId);
    if (!round || round.phase !== 'declare') return false;
    let changed = false;
    for (const entry of round.participants.filter((value) => value.controller === 'ai' && value.status === 'thinking')) {
      try {
        const plan = DnD.planFor(game, entry.id);
        DnD.roundDeclare(game, threadId, entry.id, {
          status: 'timeout',
          action: plan?.next || '跟随队伍，保持防御，观察局势。',
          intent: '',
          target: ''
        });
        changed = true;
      } catch {
        // The round may have changed while the fallback was applied.
      }
    }
    if (changed && reason) console.warn(`round ${round.number}: ${reason}`);
    return changed;
  }

  async function startRound(payload) {
    const game = APP.game;
    if (!game || !payload) return;
    const threadId = payload.threadId || game.state.activeThreadId || 'main';
    const runtime = roundRuntime(threadId);
    if (runtime.running) return;
    if (runtime.aiWatchdog) {
      clearTimeout(runtime.aiWatchdog);
      runtime.aiWatchdog = null;
    }
    const round = DnD.roundForThread(game, threadId);
    if (!round) return;
    if (payload.roundId && round.id !== payload.roundId) {
      // A stale payload can arrive after the round was legitimately re-opened.
      // Do not leave thinking AI participants behind: continue only when the
      // current round still needs their declarations.
      const needsAi = round.phase === 'declare'
        && round.participants.some((entry) => entry.controller === 'ai' && entry.status === 'thinking');
      if (!needsAi) return;
    }
    const scheduled = DnD.scheduledLineThread(game);
    if (scheduled && scheduled.id !== threadId) return;
    // Battle rounds are actor-by-actor, not a parallel declaration round. They
    // own their own runtime flags and hand control to exactly one actor.
    if (round.mode === 'battle') {
      await beginBattleRound(payload, round, threadId);
      return;
    }
    resetBattleIntroForLine(threadId);
    runtime.active = true;
    runtime.running = true;
    runtime.runningSince = Date.now();
    runtime.runId = (runtime.runId || 0) + 1;
    const runId = runtime.runId;
    runtime.reviewing = false;
    runtime.reviewPasses = 0;
    runtime.reviewFailures = 0;
    runtime.resolveFailures = 0;
    runtime.editing = false;
    runtime.pendingReference = null;
    runtime.pendingConflict = null;
    runtime.pendingReject = false;
    runtime.pendingWarn = false;
    try {
    if (threadId === playerViewThreadId(game)) {
      APP.composerMode = 'action';
      loadComposerDraft('action');
    }
    const lastDm = [...game.chat].reverse().find((m) => m.role === 'dm'
      && (m.threadId || 'main') === threadId && !m.meta?.roundScene && !m.meta?.handoff);
    const scene = DnD.roundOpeningText(round, !round.scene && payload.roundId === round.id ? payload.scene || '' : '', round.handoff ? '' : (lastDm?.text || ''));
    ensureRoundSceneNarration(game, threadId, round);
    renderLive({ forceScroll: true });
    const aiEntries = round.participants.filter((entry) => entry.controller === 'ai' && entry.status === 'thinking');
    const sceneHumanId = game.activeCharacterId || activeHumanId();
    const sceneHumanName = game.characters[sceneHumanId]?.name || '人类玩家';
    const results = await Promise.allSettled(aiEntries.map(async (entry) => {
      const parsed = await callPlayerWithTimeout(entry, scene, threadId, {
        mode: 'declare',
        question: payload.question || round.question || '',
        options: payload.options || round.options || [],
        roundId: round.id,
        sceneLabel: `DM 对 ${sceneHumanName} 的叙述；其中“你”指 ${sceneHumanName}，不是你`,
        returnParsed: true
      });
      return { id: entry.id, parsed };
    }));
    if (runtime.runId !== runId) return;
    for (let index = 0; index < results.length; index += 1) {
      const id = aiEntries[index].id;
      const result = results[index];
      const fresh = DnD.roundForThread(game, threadId);
      if (!fresh || fresh.phase === 'resolved' || fresh.phase === 'closed') continue;
      try {
        if (result.status === 'fulfilled' && result.value?.parsed?.reply && String(result.value.parsed.reply.do || '').trim()) {
          DnD.roundDeclare(game, threadId, id, roundDeclarationPayload(result.value.parsed.reply));
        } else {
          const plan = DnD.planFor(game, id);
          DnD.roundDeclare(game, threadId, id, {
            status: 'timeout',
            action: plan?.next || '跟随队伍，保持防御，观察局势。',
            intent: '',
            target: ''
          });
        }
      } catch {
        // The round may have closed while the AI was replying.
      }
    }
    fallbackThinkingAi(game, threadId);
    } catch (err) {
      if (runtime.runId !== runId) return;
      console.error('startRound failed', err);
      runtime.lastStartError = String(err?.message || err);
      try {
        DnD.pushChat(game, {
          role: 'error',
          threadId,
          text: `AI 宣言收集失败：${runtime.lastStartError}。系统会自动重试。`,
          meta: { includeInHistory: false, retry: false, roundId: round.id, roundAiError: true }
        });
      } catch {
        // Keep the original error; the chat may not be renderable yet.
      }
      fallbackThinkingAi(game, threadId, 'startRound exception');
    } finally {
      if (runtime.runId !== runId) return;
      runtime.running = false;
      runtime.runningSince = 0;
      try {
        renderLive({ forceScroll: true });
      } catch (renderErr) {
        console.error('render after startRound failed', renderErr);
      }
      try {
        scheduleSave();
      } catch {
        // Save errors are surfaced by the normal save path.
      }
      try {
        maybeAutoResolveRound(threadId);
      } catch (resolveErr) {
        console.error('maybeAutoResolveRound failed', resolveErr);
      }
    }
  }

  // Explore fallback: auto-open the next round from the last DM scene when no dedicated opening turn is available.
  async function maybeOpenNextRound(threadId, resolvedRound) {
    const game = APP.game;
    if (!game || !resolvedRound || resolvedRound.phase !== 'resolved') return false;
    if (threadId !== playerViewThreadId(game)) return false;
    const thread = DnD.threadById(game, threadId);
    if (!thread || thread.status === 'closed') return false;
    const live = DnD.roundForThread(game, threadId);
    if (!live || live.id !== resolvedRound.id || live.phase !== 'resolved') return false;
    if (live.mode === 'battle') return startBattleBoundaryTurn(threadId);
    const humanId = game.activeCharacterId || activeHumanId();
    if (!humanId || !DnD.roundCanAct(game, humanId)) return false;
    if (!DnD.roundParticipantIds(game, thread).length) return false;
    const lastDm = [...(game.chat || [])].reverse().find((message) => (
      message.role === 'dm'
      && (message.threadId || 'main') === threadId
      && !message.meta?.midTurn
      && !message.meta?.handoff
      && !message.meta?.roundRejectNotice
      && !message.meta?.roundWarnNotice
      && !message.meta?.roundReviewNotice
    ));
    const scene = String(lastDm?.text || '').trim();
    if (!scene) return false;
    const question = '接下来你们各自做什么？说清你要做什么、想做什么、想得到什么。';
    let opened = null;
    try {
      opened = DnD.roundOpen(game, threadId, { scene, question, mode: 'explore' });
    } catch {
      return false;
    }
    renderLive({ forceScroll: true });
    scheduleSave();
    scheduleAiWatchdog(threadId);
    await startRound({
      threadId,
      roundId: opened.id,
      scene,
      question,
      mode: 'explore',
      ids: opened.participants.map((entry) => entry.id)
    });
    return true;
  }
  async function startPendingOpen(threadId) {
    const runtime = roundRuntime(threadId);
    const pending = runtime.pendingOpen;
    if (!pending) return false;
    runtime.pendingOpen = null;
    const active = DnD.roundForThread(APP.game, threadId);
    if (active && active.id === pending.roundId) await startRound(pending);
    return true;
  }
  function submitRoundAction(text) {
    const game = APP.game;
    if (!game) return false;
    const threadId = playerViewThreadId(game);
    const runtime = roundRuntime(threadId);
    const round = DnD.roundForThread(game, threadId);
    if (!round || round.phase === 'resolved' || round.phase === 'closed') return false;
    const humanId = game.activeCharacterId || activeHumanId();
    // The action composer is disabled for other actors; enforce it here too.
    if (battleSubmissionBlocked(round, humanId)) return false;
    const entry = round.participants.find((value) => value.id === humanId);
    if (!entry) return false;
    const value = String(text || '').trim();
    if (!value) return false;
    const revision = entry.status === 'submitted' || entry.status === 'referenced' || entry.revisions > 0
      || (round.rejections || []).some((rejection) => rejection.target === humanId);
    DnD.roundDeclare(game, threadId, humanId, { status: 'submitted', action: value, revision });
    if (round.conflictTarget === humanId) DnD.roundClearConflict(game, threadId);
    DnD.pushChat(game, {
      role: 'player',
      author: game.characters[humanId]?.name || '玩家',
      characterId: humanId,
      threadId,
      text: value,
      meta: { mode: 'action', roundId: round.id }
    });
    runtime.editing = false;
    scheduleSave();
    renderLive({ forceScroll: true });
    if (round.mode === 'battle') {
      startBattleDmTurn({ threadId }).catch((err) => {
        console.error('battle DM turn failed', err);
        toast(`战斗结算失败：${DnD.API.friendlyError(err).split('\n')[0]}`, 'bad');
      });
      return true;
    }
    maybeAutoResolveRound(threadId);
    return true;
  }

  function submitTableTalk(text, ooc) {
    const game = APP.game;
    if (!game) return false;
    const value = String(text || '').trim();
    if (!value) return false;
    const humanId = game.activeCharacterId || activeHumanId();
    const threadId = playerViewThreadId(game);
    DnD.pushChat(game, {
      role: 'player',
      author: game.characters[humanId]?.name || '玩家',
      characterId: humanId,
      threadId,
      text: value,
      meta: { mode: 'talk', ooc: !!ooc }
    });
    scheduleSave();
    renderLive({ forceScroll: true });
    return true;
  }

  function cancelAutoResolveRound(threadId) {
    const runtime = roundRuntime(threadId);
    if (runtime.timer) {
      clearTimeout(runtime.timer);
      runtime.timer = null;
    }
  }

  function maybeAutoResolveRound(threadId) {
    const game = APP.game;
    if (!game) return;
    const id = threadId || playerViewThreadId(game);
    const runtime = roundRuntime(id);
    if (runtime.running || runtime.editing) return;
    const scheduled = DnD.scheduledLineThread(game);
    if (scheduled && scheduled.id !== id) {
      cancelAutoResolveRound(id);
      return;
    }
    if (!DnD.roundCanAutoResolve(game, id)) {
      cancelAutoResolveRound(id);
      return;
    }
    if (runtime.timer) return;
    const round = DnD.roundForThread(game, id) || {};
    if (round.mode === 'battle') return false;
    runtime.timer = setTimeout(() => {
      runtime.timer = null;
      const live = DnD.roundForThread(game, id);
      if (!live || live.mode === 'battle' || !DnD.roundCanAutoResolve(game, id)) return;
      startRoundReview(live);
    }, 1800);
  }

  function pushRoundResolveNotice(game, threadId, round) {
    if (!game || !round) return;
    const exists = (game.chat || []).some((message) => (
      message.role === 'error' && message.meta?.roundId === round.id && message.meta?.roundReviewNotice
    ));
    if (exists) return;
    DnD.pushChat(game, {
      role: 'error',
      threadId,
      text: 'DM 没有结算本轮。',
      meta: {
        includeInHistory: false,
        retry: true,
        roundId: round.id,
        roundReviewNotice: true,
        detail: 'DM 审查结束但没有调用 round resolve；本轮保持未结算。点“重试 DM”让 DM 重新审查/结算，或先处理当前轮的行动。'
      }
    });
    scheduleSave();
    renderLive({ forceScroll: true });
  }

  async function startRoundReview(round) {
    if (!round || round.phase === 'resolved' || round.phase === 'closed') return;
    if (round.mode === 'battle') return;
    const game = APP.game;
    const threadId = round.threadId;
    const live = DnD.roundForThread(game, threadId);
    if (!live || live.id !== round.id) return;
    const runtime = roundRuntime(threadId);
    const scheduled = DnD.scheduledLineThread(game);
    if (scheduled && scheduled.id !== threadId) {
      runtime.reviewing = false;
      runtime.running = false;
      return;
    }
    if (APP.busy) {
      runtime.reviewing = false;
      runtime.running = false;
      scheduleRoundRetry(threadId);
      return;
    }
    runtime.reviewing = true;
    runtime.running = true;
    runtime.runningSince = Date.now();
    runtime.editing = false;
    DnD.roundMarkReview(game, threadId);
    const summary = DnD.roundSummary(game, threadId);
    const equipment = DnD.roundEquipmentSummary(game, threadId);
    const talk = recentRoundTalk(threadId, 6);
    const message = `[审查回合 — 必须结算]\n这是审查回合，不是新的场景回合。读完下面的行动摘要后，必须调用 round resolve(duration_minutes) 结束本轮；不要问“你做什么？”，不要开新场景，不要只叙述。\n\n${summary}\n\n[装备核对]\n${equipment || '（无）'}\n\n[最近桌边交谈]\n${talk || '（无）'}\n\n请审查本轮行动。先核对每个角色的装备：行动中使用的武器、护甲或物品必须在对应角色的 Attacks/Inventory 里；没有就用 round reject 退回并说明具体理由（例如“Aelira 的角色卡没有弩”）。需要完整角色卡时用 character show。信息物品会全部列出；如果其他物品标注“另有 N 件”，而行动涉及其中某件，先 character show 查看完整背包，再决定 reject 或 inventory add，不要因为摘要没列出就判定角色没有该物品。如果本轮有查阅、阅读、观察、检查物品/文件/痕迹的行动，resolve 的叙述必须先写出角色实际看到、读到或没能看到的内容；不能只推进时间或只写别人的反应。看不到、读不懂、被遮挡或没有发现也要明确说明。短纸条、便条、短笔记、账单、名单直接写出内容，不要 book start 或挂 wait；只有需要持续阅读的书籍/长文档才走 book start + 阅读 wait。按玩家实际要读的范围判断：只读当前一页/几行是短内容；要通读整本、摘录多页长文才走书籍/长文档流程。若某个 TARGET 或桌边话指向另一名角色，先调用 round reference（from/to/text）触发定向 re-poll；若发现冲突，调用 round conflict（target/text）。最终审查必须调用 round resolve（duration_minutes），根据本轮所有行动决定一个统一耗时；不要直接 tick。结算时先检查空间连续性：如果角色已经不在同一地点（屋内/屋外、不同街道/建筑，或有人追出去、有人留下），resolve 后先叙述谁离开、谁留在原地点（不写离开后的新地点场景），再立刻用 thread split/move 分线，然后结束本回合；split 后不要再 narrate/set_scene/round open，系统调度到各线后再分别 round open；不要把相隔很远的角色塞进同一轮。resolve 的 note 也只写本线和离场，不要汇总各线行动。duration_minutes 按本轮行动的真实耗时决定，不要为了对齐另一条线的时钟而改时长。resolve 后先让系统重新调度：本回合只发布结算信息、推进时间和叙述，然后结束本回合；不要在同一回合 round open 下一轮。系统会在调度到本线时用下一轮开场回合写新场景并决定 mode；战斗轮先掷先攻再 round open。只有明确 downtime、旅行或场景结束才停在 resolved 或调用 round close。`;
    const headless = threadId !== playerViewThreadId(game);
    const previousHeadless = APP.headless;
    const previousThread = game.state.activeThreadId;
    if (headless) {
      APP.headless = threadId;
      game.state.activeThreadId = threadId;
    }
    let result = null;
    try {
      result = await runDMTurn({
        headless,
        threadId,
        roundResolve: true,
        roundReview: true,
        cycle: false,
        keepBusy: headless,
        extraUserMessage: message
      });
    } catch {
      result = { ok: false };
    } finally {
      if (headless) {
        APP.headless = previousHeadless;
        game.state.activeThreadId = previousThread;
      }
    }
    if (headless && !previousHeadless) setBusy(false);
    if (result?.busy) {
      runtime.reviewing = false;
      runtime.running = false;
      scheduleRoundRetry(threadId);
      return;
    }
    let pendingOpen = result?.ok ? runtime.pendingOpen : null;
    runtime.pendingOpen = null;
    if (pendingOpen) {
      const opened = DnD.roundForThread(game, threadId);
      if (!opened || opened.id === round.id) pendingOpen = null;
    }
    if (!result?.ok) {
      if (result?.aborted) {
        runtime.reviewing = false;
        runtime.running = false;
        return;
      }
      runtime.reviewing = false;
      runtime.running = false;
      runtime.reviewFailures += 1;
      if (runtime.reviewFailures <= 3) {
        scheduleRoundRetry(threadId);
      } else {
        toast('DM 审查失败；本轮保持未结算，可重试', 'bad');
      }
      renderLive({ forceScroll: true });
      return;
    }
    runtime.reviewFailures = 0;
    runtime.reviewPasses += 1;
    const pendingRef = runtime.pendingReference?.roundId === round.id ? runtime.pendingReference : null;
    const pendingConflict = runtime.pendingConflict?.roundId === round.id ? runtime.pendingConflict : null;
    runtime.pendingReference = null;
    runtime.pendingConflict = null;
    runtime.pendingReject = false;
    runtime.pendingWarn = false;
    runtime.reviewing = false;
    const current = DnD.roundForThread(game, threadId);
    if (!current || current.id !== round.id) {
      runtime.running = false;
      return;
    }
    if (current.phase === 'resolved') {
      runtime.resolveFailures = 0;
      clearRoundResolveNotice(game, round.id);
      if (threadId === playerViewThreadId(game)) {
        APP.composerMode = 'action';
        loadComposerDraft('action');
      }
      runtime.running = false;
      renderLive({ forceScroll: true });
      scheduleSave();
      if (APP.settings.sideLineCycles !== false) await runSideLineCycle();
      const scheduledNow = DnD.scheduledLineThread(game);
      const pendingAllowed = pendingOpen && (!scheduledNow || scheduledNow.id === (pendingOpen.threadId || threadId));
      if (pendingAllowed) {
        const live = DnD.roundForThread(game, pendingOpen.threadId || threadId);
        const pendingRuntime = roundRuntime(pendingOpen.threadId || threadId);
        if (live?.id === pendingOpen.roundId && live.phase === 'declare' && !pendingRuntime.running) {
          await startRound(pendingOpen);
        } else {
          maybeOpenNextRound(threadId, current).catch((err) => {
            console.error(err);
          });
        }
      } else if (!pendingOpen) {
        // If another line is scheduled, keep this line at the resolved
        // boundary. The scheduler opens its next round when it is selected.
        maybeOpenScheduledPlayerRound();
      }
      return;
    }
    if (current.phase === 'closed') {
      runtime.running = false;
      return;
    }
    const hadReference = !!current.reference;
    const hadConflict = !!(current.conflict && current.conflictTarget);
    const hadRejections = !!(current.rejections && current.rejections.length);
    const hadWarnings = !!(current.warnings && current.warnings.length);
    if (current.reference) {
      await handleRoundReference({
        threadId,
        roundId: current.id,
        from: current.reference.from,
        to: current.reference.to,
        text: current.reference.text
      });
    } else if (current.conflict && current.conflictTarget) {
      await handleRoundConflict({
        threadId,
        roundId: current.id,
        target: current.conflictTarget,
        text: current.conflict
      });
    }
    if (current.rejections?.length) await handleRoundRejections(threadId, current.rejections);
    if (current.warnings?.length) await handleRoundWarnings(threadId, current.warnings);
    if (hadReference || hadConflict || hadRejections || hadWarnings) {
      runtime.running = false;
      renderLive({ forceScroll: true });
      scheduleSave();
      return;
    }
    // The review turn ended without round resolve. Keep the round open and retry;
    // never advance time or close implicitly.
    if (runtime.reviewPasses < 3) {
      if (pendingRef) {
        await handleRoundReference(pendingRef);
      } else if (pendingConflict) {
        await handleRoundConflict(pendingConflict);
      } else {
        const liveRound = DnD.roundForThread(game, threadId);
        if (liveRound?.conflict && !liveRound.conflictTarget) DnD.roundClearConflict(game, threadId);
        if (liveRound?.reference) {
          await handleRoundReference({
            threadId,
            roundId: liveRound.id,
            from: liveRound.reference.from,
            to: liveRound.reference.to,
            text: liveRound.reference.text
          });
        } else if (liveRound?.conflict && liveRound.conflictTarget) {
          await handleRoundConflict({
            threadId,
            roundId: liveRound.id,
            target: liveRound.conflictTarget,
            text: liveRound.conflict
          });
        } else if (liveRound?.rejections?.length) {
          await handleRoundRejections(threadId, liveRound.rejections);
        } else if (liveRound?.warnings?.length) {
          await handleRoundWarnings(threadId, liveRound.warnings);
        } else {
          runtime.resolveFailures += 1;
          runtime.running = false;
          pushRoundResolveNotice(game, threadId, round);
          if (runtime.resolveFailures <= 3) {
            toast('DM 未调用 round resolve；等待重试', 'bad');
            scheduleRoundRetry(threadId);
          } else {
            toast('DM 未结算本轮；本轮保持未结算，可重试', 'bad');
          }
          renderLive({ forceScroll: true });
          return;
        }
      }
    } else {
      runtime.resolveFailures += 1;
      runtime.running = false;
      pushRoundResolveNotice(game, threadId, round);
      toast('DM 未结算本轮；本轮保持未结算，可重试', 'bad');
      renderLive({ forceScroll: true });
      return;
    }
    runtime.running = false;
    renderLive({ forceScroll: true });
    scheduleSave();
    maybeAutoResolveRound(threadId);
  }

  async function handleRoundReference(payload) {
    const game = APP.game;
    if (!game) return;
    const round = DnD.roundForThread(game, payload.threadId);
    if (!round) return;
    if (payload.roundId && round.id !== payload.roundId) return;
    const target = round.participants.find((entry) => entry.id === payload.to);
    if (!target) return;
    if (target.controller === 'dm') return;
    if (target.controller === 'human') {
      APP.composerMode = 'action';
      roundRuntime(payload.threadId).editing = false;
      renderLive({ forceScroll: true });
      return;
    }
    try {
      const parsed = await callPlayerWithTimeout(target, payload.text || 'DM 请你重新考虑行动。', payload.threadId, {
        mode: 'review',
        originalAction: target.action,
        returnParsed: true
      });
      if (parsed?.reply?.do) {
        DnD.roundDeclare(game, payload.threadId, target.id, {
          ...roundDeclarationPayload(parsed.reply),
          revision: true
        });
      } else {
        throw new Error('no action');
      }
    } catch {
      try {
        const plan = DnD.planFor(game, target.id);
        DnD.roundDeclare(game, payload.threadId, target.id, {
          status: 'timeout',
          action: target.action || plan?.next || '维持原行动',
          revision: true
        });
      } catch {
        // Keep the previous declaration if the round already closed.
      }
    }
    renderLive({ forceScroll: true });
    scheduleSave();
  }

  async function handleRoundConflict(payload) {
    const game = APP.game;
    if (!game) return;
    const round = DnD.roundForThread(game, payload.threadId);
    if (!round) return;
    if (payload.roundId && round.id !== payload.roundId) return;
    const targetId = payload.target || round.conflictTarget;
    const target = round.participants.find((entry) => entry.id === targetId);
    if (!target) return;
    if (target.controller === 'dm') return;
    if (target.controller === 'human') {
      APP.composerMode = 'action';
      roundRuntime(payload.threadId).editing = false;
      renderLive({ forceScroll: true });
      return;
    }
    try {
      const parsed = await callPlayerWithTimeout(target, payload.text || 'DM 发现你的行动与队友冲突，请调整。', payload.threadId, {
        mode: 'review',
        originalAction: target.action,
        returnParsed: true
      });
      if (parsed?.reply?.do) {
        DnD.roundDeclare(game, payload.threadId, target.id, {
          ...roundDeclarationPayload(parsed.reply),
          revision: true
        });
        DnD.roundClearConflict(game, payload.threadId);
      } else {
        throw new Error('no action');
      }
    } catch {
      try {
        const plan = DnD.planFor(game, target.id);
        DnD.roundDeclare(game, payload.threadId, target.id, {
          status: 'timeout',
          action: target.action || plan?.next || '维持原行动',
          revision: true
        });
        DnD.roundClearConflict(game, payload.threadId);
      } catch {
        // Keep the previous declaration if the round already closed.
      }
    }
    renderLive({ forceScroll: true });
    scheduleSave();
  }

  function asksForAction(text) {
    const raw = String(text || '').trim();
    return /[?？]\s*$/.test(raw)
      || /(?:你|你们)(?:这一轮|本轮)?(?:做|要|打算)什么[？?]?\s*$/.test(raw)
      || /(?:你|你们)(?:重新决定|怎么办|换一个行动)[？?]?\s*$/.test(raw);
  }

  function conversationalRejectionLine(name, action, text) {
    const raw = String(text || '').trim();
    if (!raw) return `${name}，${action ? `你准备「${action}」。` : ''}`;
    if (raw.startsWith(`${name}，你准备`) || raw.startsWith(`${name},你准备`) || raw.startsWith(`${name}：你准备`)) return raw;
    if (raw.startsWith('你准备')) return `${name}，${raw}`;
    return `${name}，${action ? `你准备「${action}」——` : ''}${raw}`;
  }

  async function handleRoundRejections(threadId, rejections) {
    const game = APP.game;
    if (!game || !Array.isArray(rejections) || !rejections.length) return;
    const round = DnD.roundForThread(game, threadId);
    if (!round) return;
    const liveTargets = new Set(round.participants.map((entry) => entry.id));
    const valid = rejections.filter((rejection) => liveTargets.has(rejection.target));
    if (!valid.length) return;

    const signature = valid.map((rejection) => `${rejection.target}@${rejection.at}`).sort().join('|');
    const already = (game.chat || []).some((message) => (
      message.meta?.roundRejectNotice && message.meta?.roundId === round.id && message.meta?.signature === signature
    ));
    if (!already) {
      const humanTargets = valid.filter((rejection) => (
        round.participants.find((entry) => entry.id === rejection.target)?.controller === 'human'
      ));
      const aiTargets = valid.filter((rejection) => (
        round.participants.find((entry) => entry.id === rejection.target)?.controller === 'ai'
      ));
      const rejectedIds = new Set(valid.map((rejection) => rejection.target));
      const others = round.participants.filter((entry) => !rejectedIds.has(entry.id) && entry.status !== 'excluded').length;
      const lines = valid.map((rejection) => {
        const name = game.characters?.[rejection.target]?.name || rejection.target;
        return conversationalRejectionLine(name, rejection.originalAction, rejection.text);
      });
      const humanYou = humanTargets.length > 1 ? '你们' : '你';
      const humanAsks = humanTargets.some((rejection) => asksForAction(rejection.text));
      const aiAsks = aiTargets.some((rejection) => asksForAction(rejection.text));
      const tail = [];
      if (humanTargets.length && !humanAsks) tail.push(`${humanYou}重新决定这一轮做什么。`);
      if (aiTargets.length && !aiAsks) {
        const aiNames = aiTargets.map((rejection) => game.characters?.[rejection.target]?.name || rejection.target).join('、');
        tail.push(`${aiNames}，${aiTargets.length > 1 ? '你们' : '你'}重新决定这一轮的行动。`);
      }
      if (others) tail.push('其他人的行动保留。');
      if (humanTargets.length && !humanAsks) tail.push(`${humanYou}做什么？`);
      DnD.pushChat(game, {
        role: 'dm',
        author: 'DM',
        threadId,
        text: `${lines.join('\n')}\n${tail.join('')}`,
        meta: { roundId: round.id, roundRejectNotice: true, signature, includeInHistory: true }
      });
    }

    const humanId = game.activeCharacterId || activeHumanId();
    if (threadId === playerViewThreadId(game) && valid.some((rejection) => rejection.target === humanId)) {
      const runtime = roundRuntime(threadId);
      runtime.editing = false;
      runtime.running = false;
      // Do not reset the composer every time the reconciler sees the same
      // rejection: that would wipe a table-talk draft and pull the player back
      // to action mode after they deliberately switched.
      if (!already) {
        APP.composerMode = 'action';
        const input = $('#input');
        if (input) {
          input.value = '';
          input.focus();
        }
        clearComposerDraft('action');
      }
    }

    const aiRejections = valid.filter((rejection) => {
      const entry = round.participants.find((value) => value.id === rejection.target);
      return entry?.controller === 'ai';
    });
    await Promise.allSettled(aiRejections.map(async (rejection) => {
      const target = round.participants.find((entry) => entry.id === rejection.target);
      if (!target) return;
      try {
        const parsed = await callPlayerWithTimeout(target, rejection.text || 'DM 认为你的行动无效，请重新决定。', threadId, {
          mode: 'review',
          originalAction: rejection.originalAction || target.action,
          returnParsed: true
        });
        if (parsed?.reply?.do) {
          DnD.roundDeclare(game, threadId, target.id, {
            ...roundDeclarationPayload(parsed.reply),
            revision: true
          });
        } else {
          throw new Error('no action');
        }
      } catch {
        try {
          const plan = DnD.planFor(game, target.id);
          DnD.roundDeclare(game, threadId, target.id, {
            status: 'timeout',
            action: plan?.next || '保持警戒，跟随队伍。',
            revision: true
          });
        } catch {
          // Keep the previous declaration if the round already closed.
        }
      }
    }));

    renderLive({ forceScroll: true });
    scheduleSave();
    maybeAutoResolveRound(threadId);
  }

  async function handleRoundWarnings(threadId, warnings) {
    const game = APP.game;
    if (!game || !Array.isArray(warnings) || !warnings.length) return;
    const round = DnD.roundForThread(game, threadId);
    if (!round) return;
    const liveTargets = new Set(round.participants.map((entry) => entry.id));
    const valid = warnings.filter((warning) => liveTargets.has(warning.target));
    if (!valid.length) return;

    const signature = valid.map((warning) => `${warning.target}@${warning.at}`).sort().join('|');
    const already = (game.chat || []).some((message) => (
      message.meta?.roundWarnNotice && message.meta?.roundId === round.id && message.meta?.signature === signature
    ));
    if (!already) {
      const humanTargets = valid.filter((warning) => (
        round.participants.find((entry) => entry.id === warning.target)?.controller === 'human'
      ));
      const aiTargets = valid.filter((warning) => (
        round.participants.find((entry) => entry.id === warning.target)?.controller === 'ai'
      ));
      const lines = valid.map((warning) => {
        const name = game.characters?.[warning.target]?.name || warning.target;
        return conversationalRejectionLine(name, warning.originalAction, warning.text);
      });
      const tail = [];
      if (humanTargets.length && !humanTargets.some((warning) => /[?？]|吗|要不要|还是/.test(String(warning.text || '')))) {
        tail.push(`${humanTargets.length > 1 ? '你们' : '你'}仍然要这么做，还是换一个行动？`);
      }
      if (aiTargets.length && !aiTargets.some((warning) => /[?？]|吗|要不要|还是/.test(String(warning.text || '')))) {
        const aiNames = aiTargets.map((warning) => game.characters?.[warning.target]?.name || warning.target).join('、');
        tail.push(`${aiNames}，${aiTargets.length > 1 ? '你们' : '你'}仍然要这么做吗？`);
      }
      DnD.pushChat(game, {
        role: 'dm',
        author: 'DM',
        threadId,
        text: `${lines.join('\n')}\n${tail.join('')}`,
        meta: { roundId: round.id, roundWarnNotice: true, signature, includeInHistory: true }
      });
    }

    const humanId = game.activeCharacterId || activeHumanId();
    if (threadId === playerViewThreadId(game) && valid.some((warning) => warning.target === humanId)) {
      const runtime = roundRuntime(threadId);
      runtime.editing = false;
      runtime.running = false;
      APP.composerMode = 'action';
      const input = $('#input');
      if (input) {
        input.value = '';
        input.focus();
      }
      clearComposerDraft('action');
    }

    const aiWarnings = valid.filter((warning) => {
      const entry = round.participants.find((value) => value.id === warning.target);
      return entry?.controller === 'ai';
    });
    await Promise.allSettled(aiWarnings.map(async (warning) => {
      const target = round.participants.find((entry) => entry.id === warning.target);
      if (!target) return;
      try {
        const parsed = await callPlayerWithTimeout(target, warning.text || '这个行动很危险，你仍然要这么做吗？', threadId, {
          mode: 'review',
          originalAction: warning.originalAction || target.action,
          returnParsed: true
        });
        if (parsed?.reply?.do) {
          const action = String(parsed.reply.do || '').trim();
          DnD.roundDeclare(game, threadId, target.id, {
            ...roundDeclarationPayload(parsed.reply),
            revision: true,
            confirmed: action === warning.originalAction
          });
        } else {
          throw new Error('no action');
        }
      } catch {
        try {
          const plan = DnD.planFor(game, target.id);
          DnD.roundDeclare(game, threadId, target.id, {
            status: 'timeout',
            action: plan?.next || '保持警戒，观察局势。',
            revision: true
          });
        } catch {
          // Keep the previous declaration if the round already closed.
        }
      }
    }));
    renderLive({ forceScroll: true });
    scheduleSave();
    maybeAutoResolveRound(threadId);
  }

  function confirmRoundWarning() {
    const game = APP.game;
    if (!game) return;
    const threadId = playerViewThreadId(game);
    const round = DnD.roundForThread(game, threadId);
    const humanId = game.activeCharacterId || activeHumanId();
    const warning = round?.warnings?.find((entry) => entry.target === humanId);
    if (!warning) return;
    DnD.roundDeclare(game, threadId, humanId, {
      status: 'submitted',
      action: warning.originalAction,
      confirmed: true
    });
    roundRuntime(threadId).editing = false;
    toast('已确认；本轮保持原行动');
    renderLive({ forceScroll: true });
    scheduleSave();
    maybeAutoResolveRound(threadId);
  }

  function roundBeginEdit() {
    const game = APP.game;
    if (!game) return;
    const threadId = playerViewThreadId(game);
    const runtime = roundRuntime(threadId);
    const round = DnD.roundForThread(game, threadId);
    const humanId = game.activeCharacterId || activeHumanId();
    const entry = round?.participants.find((value) => value.id === humanId);
    if (!entry) return;
    cancelAutoResolveRound(threadId);
    runtime.editing = true;
    APP.composerMode = 'action';
    const input = $('#input');
    if (input) {
      input.value = entry.action || '';
      input.focus();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    renderLive();
  }
  async function resumeOpenRounds() {
    const game = APP.game;
    if (!game) return;
    pruneStaleRoundResolveNotices(game);
    APP.resumedRounds = APP.resumedRounds || new Set();
    let recovered = false;
    for (const thread of game.state.threads || []) {
      const round = thread.round;
      if (!round || round.phase === 'closed') continue;
      if (round.phase === 'resolved') {
        if (thread.id === playerViewThreadId(game)) {
          maybeOpenScheduledPlayerRound();
        }
        continue;
      }
      const key = `${game.id}:${round.id}`;
      if (APP.resumedRounds.has(key)) continue;
      APP.resumedRounds.add(key);
      const runtime = roundRuntime(thread.id);
      runtime.active = true;
      ensureRoundSceneNarration(game, thread.id, round);
      if (thread.id === playerViewThreadId(game)) {
        APP.composerMode = 'action';
        loadComposerDraft('action');
      }
      if (round.mode === 'battle') { await resumeBattleRoundOnLoad(thread.id); continue; }
      const thinking = round.participants.filter((entry) => entry.controller === 'ai' && entry.status === 'thinking');
      const hasNotices = !!(round.reference || round.conflict
        || (round.rejections && round.rejections.length)
        || (round.warnings && round.warnings.length));
      const scheduledId = DnD.scheduledLineThread(game)?.id;
      if (thinking.length && !hasNotices && thread.id === scheduledId) {
        await startRound({
          threadId: thread.id,
          roundId: round.id,
          scene: round.scene,
          question: round.question,
          mode: round.mode,
          ids: round.participants.map((entry) => entry.id)
        });
        recovered = true;
        continue;
      }
      // A side round that is not scheduled stays dormant with its AI still
      // marked thinking. It must not be converted to a timeout just because
      // another line is currently open; the scheduler will poll it later.
      if (thread.id !== scheduledId) continue;
      for (const entry of thinking) {
        try {
          const plan = DnD.planFor(game, entry.id);
          DnD.roundDeclare(game, thread.id, entry.id, {
            status: 'timeout',
            action: plan?.next || '跟随队伍，保持防御，观察局势。',
            intent: '',
            target: ''
          });
          recovered = true;
        } catch {
          // leave the round for the DM/user to resolve
        }
      }
      if (round.phase === 'review' && round.reference) {
        await handleRoundReference({
          threadId: thread.id,
          roundId: round.id,
          from: round.reference.from,
          to: round.reference.to,
          text: round.reference.text
        });
      } else if (round.phase === 'review' && round.conflict && round.conflictTarget) {
        await handleRoundConflict({
          threadId: thread.id,
          roundId: round.id,
          target: round.conflictTarget,
          text: round.conflict
        });
      }
      if (round.phase === 'review' && round.rejections?.length) {
        await handleRoundRejections(thread.id, round.rejections);
      }
      if (round.phase === 'review' && round.warnings?.length) {
        await handleRoundWarnings(thread.id, round.warnings);
      }
      maybeAutoResolveRound(thread.id);
    }
    await ensureMergedLineRound();
    if (recovered) toast('恢复未完成回合；AI 会重新表态或按计划回退');
    scheduleSave();
    renderLive();
  }
