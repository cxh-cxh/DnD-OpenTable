// Slice: app battle round routing. Part of the concatenated app IIFE; shared scope with 30-turn.js and 31-round.js. Rules: docs/rules/players.md

  // Battle routing: one actor at a time. The round runtime stays "running"
  // while the current actor's declaration/resolution chain is in flight so the
  // watchdog and reconciler cannot start a second actor in parallel.
  async function startBattleRound(payload) {
    const game = APP.game;
    if (!game || !payload) return false;
    const threadId = payload.threadId || game.state.activeThreadId || 'main';
    const runtime = roundRuntime(threadId);
    if (runtime.running) return false;
    runtime.active = true;
    runtime.running = true;
    runtime.runningSince = Date.now();
    runtime.runId = (runtime.runId || 0) + 1;
    const runId = runtime.runId;
    runtime.reviewing = false;
    runtime.editing = false;
    runtime.pendingReference = null;
    runtime.pendingConflict = null;
    runtime.pendingReject = false;
    runtime.pendingWarn = false;
    try {
      const round = DnD.roundForThread(game, threadId);
      if (!round || round.mode !== 'battle') return false;
      if (payload.roundId && round.id !== payload.roundId) return false;
      const scheduled = DnD.scheduledLineThread(game);
      if (scheduled && scheduled.id !== threadId) return false;
      ensureRoundSceneNarration(game, threadId, round);
      renderLive({ forceScroll: true });
      const actor = DnD.battleCurrentActor(round);
      if (!actor) return true;
      if (actor.controller === 'human') {
        if (threadId === playerViewThreadId(game)) {
          APP.composerMode = 'action';
          loadComposerDraft('action');
        }
        return true;
      }
      if (actor.controller === 'ai') {
        await startBattleAiTurn(actor, threadId);
        return true;
      }
      await startBattleDmTurn({ threadId, actorKey: actor.key });
      return true;
    } finally {
      // A handoff into a newly opened round starts its own run and bumps runId;
      // that run owns the flags now, so the stale run must not clear them.
      if (runtime.runId === runId) {
        runtime.active = false;
        runtime.running = false;
        runtime.runningSince = 0;
        try {
          renderLive({ forceScroll: true });
        } catch (renderErr) {
          console.error('render after battle round failed', renderErr);
        }
        try {
          scheduleSave();
        } catch {
          // Save errors surface through the normal save path.
        }
      }
    }
  }

  async function startBattleAiTurn(actor, threadIdArg) {
    const game = APP.game;
    if (!game || !actor) return false;
    const threadId = threadIdArg || actor.threadId || game.state.activeThreadId || 'main';
    const round = DnD.roundForThread(game, threadId);
    if (!round || round.mode !== 'battle') return false;
    if (round.battle?.turnPhase !== 'declaring') return false;
    const current = DnD.battleCurrentActor(round);
    if (!current || current.key !== actor.key) return false;
    const lastDm = [...(game.chat || [])].reverse()
      .find((m) => m.role === 'dm' && (m.threadId || 'main') === threadId && !m.meta?.roundScene);
    const scene = [round.scene || '', lastDm?.text || '']
      .filter(Boolean)
      .filter((value, index, all) => all.indexOf(value) === index)
      .join('\n\n') || '战斗继续，轮到你行动。';
    try {
      const parsed = await callPlayerWithTimeout(actor, scene, threadId, {
        mode: 'battle',
        question: round.question || '轮到你行动：按当前战况声明这一回合的动作。',
        options: round.options || [],
        roundId: round.id,
        tableTalk: recentRoundTalk(threadId, 6),
        sceneLabel: `DM 对 ${actor.name} 的战斗叙述；其中“你”指 ${actor.name}，不是你`,
        returnParsed: true
      });
      const live = DnD.roundForThread(game, threadId);
      if (!live || live.mode !== 'battle' || live.id !== round.id) return false;
      if (live.battle?.turnPhase !== 'declaring') return false;
      if (DnD.battleCurrentActor(live)?.key !== actor.key) return false;
      if (parsed?.reply && String(parsed.reply.do || '').trim()) {
        DnD.roundDeclare(game, threadId, actor.id, roundDeclarationPayload(parsed.reply));
      } else {
        throw new Error('no action');
      }
    } catch {
      try {
        const live = DnD.roundForThread(game, threadId);
        if (live?.mode === 'battle'
          && live.battle?.turnPhase === 'declaring'
          && DnD.battleCurrentActor(live)?.key === actor.key) {
          const plan = DnD.planFor(game, actor.id);
          DnD.roundDeclare(game, threadId, actor.id, {
            status: 'timeout',
            action: plan?.next || '维持原行动',
            intent: '',
            target: ''
          });
        }
      } catch {
        // Keep the previous declaration if the round already advanced.
      }
    }
    renderLive({ forceScroll: true });
    scheduleSave();
    await startBattleDmTurn({ threadId, actorKey: actor.key });
    return true;
  }

  function battleTurnPrompt({ threadId, actor, action }) {
    const game = APP.game;
    if (!game || !actor) return '';
    const round = DnD.roundForThread(game, threadId);
    const participant = round?.participants?.find((entry) => entry.id === actor.id) || null;
    const declared = String(action || participant?.action || actor.action || '').trim();
    const summary = DnD.roundSummary(game, threadId) || '（无）';
    const equipment = DnD.roundEquipmentSummary(game, threadId) || '（无）';
    const talk = recentRoundTalk(threadId, 6) || '（无）';
    return `[战斗结算 — 当前行动者]
这是战斗轮的单人结算回合，不是新的探索场景轮。

当前行动者：${actor.name}（${actor.key}；${actor.kind}/${actor.controller}${actor.side ? `/${actor.side}` : ''}）
行动/备注：${declared || '（无宣言；按当前战况结算该行动者）'}

[本轮战斗摘要]
${summary}

[装备核对]
${equipment}

[最近桌边交谈]
${talk}

要求：
1. 只结算当前行动者及其直接结果；不要替玩家/AI 决定下一步，也不要抢先描写其他人的行动。
2. 用 \`round next(actor="${actor.key}", note="...")\` 结束当前行动；DM/NPC 行动者必须写 note。连续多个 DM/NPC 行动者可以在本回合逐个 round next，不要合并或跳过；下一个行动者是玩家/AI 时立刻停止，把控制权交回系统。
3. 若所有行动者都已结束（round_end），调用 \`round resolve(1)\` 结算本轮战斗；结算后同一回合可用 \`round open\` 继续战斗（mode:"battle"）或回到探索（mode:"explore"），战斗结束也可用 \`round close\` 写清原因。
4. 不要 tick / request_time_skip，不要用 round reference/conflict/reject/warn，也不要用 thread wait/wake/continue；战斗的时间只由 round resolve(1) 推进。
5. 桌边交谈只是建议，不是战斗行动，不能代替 round next。`;
  }

  async function startBattleDmTurn(options) {
    const game = APP.game;
    if (!game) return false;
    const opts = options || {};
    const threadId = opts.threadId || playerViewThreadId(game);
    const runtime = roundRuntime(threadId);
    const round = DnD.roundForThread(game, threadId);
    if (!round || round.mode !== 'battle' || !['declare', 'review'].includes(round.phase)) return false;
    // actorKey is advisory: the battle cursor is authoritative, so a stale call
    // can never settle an actor that is not current (or a round at round_end).
    const actor = DnD.battleCurrentActor(round);
    if (!actor) {
      renderLive({ forceScroll: true });
      scheduleSave();
      return false;
    }
    const snapshot = {
      key: actor.key,
      status: actor.status,
      action: actor.action,
      note: actor.note
    };
    // A startBattleRound/startBattleAiTurn chain already owns the runtime flags;
    // a direct call from submitRoundAction owns them itself.
    const owned = !runtime.running;
    const runId = runtime.runId || 0;
    if (owned) {
      runtime.active = true;
      runtime.running = true;
      runtime.runningSince = Date.now();
      runtime.runId = runId + 1;
    }
    runtime.editing = false;
    const headless = threadId !== playerViewThreadId(game);
    const previousHeadless = APP.headless;
    const previousThread = game.state.activeThreadId;
    if (headless) {
      APP.headless = threadId;
      game.state.activeThreadId = threadId;
    }
    let result = null;
    try {
      const participant = round.participants.find((entry) => entry.id === actor.id) || null;
      result = await runDMTurn({
        headless,
        threadId,
        battleTurn: true,
        cycle: false,
        keepBusy: headless,
        extraUserMessage: battleTurnPrompt({
          threadId,
          actor,
          action: participant?.action || actor.action
        })
      });
    } catch (err) {
      console.error('startBattleDmTurn failed', err);
      result = { ok: false };
    } finally {
      if (headless) {
        APP.headless = previousHeadless;
        game.state.activeThreadId = previousThread;
      }
      if (headless && !previousHeadless) setBusy(false);
    }
    if (result?.busy || result?.aborted) {
      // A turn that opened a battle round can still be releasing APP.busy when
      // this settlement starts. Retry once after the previous turn's finally
      // has run instead of dropping the first DM/NPC actor.
      if (result?.busy && !opts.retryBusy && !APP.busy) {
        const retried = await startBattleDmTurn({ ...opts, retryBusy: true });
        if (owned && runtime.runId === runId + 1) {
          runtime.active = false;
          runtime.running = false;
          runtime.runningSince = 0;
          renderLive({ forceScroll: true });
          scheduleSave();
        }
        return retried;
      }
      if (owned && runtime.runId === runId + 1) {
        runtime.active = false;
        runtime.running = false;
        runtime.runningSince = 0;
      }
      renderLive({ forceScroll: true });
      scheduleSave();
      return false;
    }
    await battleAfterDmTurn(threadId, snapshot);
    if (owned && runtime.runId === runId + 1) {
      runtime.active = false;
      runtime.running = false;
      runtime.runningSince = 0;
      try {
        renderLive({ forceScroll: true });
      } catch (renderErr) {
        console.error('render after battle turn failed', renderErr);
      }
      try {
        scheduleSave();
      } catch {
        // Save errors surface through the normal save path.
      }
    }
    return !!result?.ok;
  }

  async function battleAfterDmTurn(threadId, previousActor) {
    const game = APP.game;
    if (!game) return;
    const runtime = roundRuntime(threadId);
    const pending = runtime.pendingOpen;
    if (pending) {
      runtime.pendingOpen = null;
      const opened = DnD.roundForThread(game, threadId);
      if (opened && opened.id === pending.roundId) {
        // The DM opened the next round inside this turn. Release this run so
        // the new round can take over the runtime flags and route its own actor.
        runtime.running = false;
        runtime.runningSince = 0;
        if (opened.mode === 'battle') await startBattleRound(pending);
        else await startRound(pending);
        return;
      }
    }
    const round = DnD.roundForThread(game, threadId);
    if (!round || round.mode !== 'battle' || !['declare', 'review'].includes(round.phase)) {
      renderLive({ forceScroll: true });
      scheduleSave();
      return;
    }
    if (round.battle?.turnPhase === 'round_end') {
      // The DM still has to resolve the battle round. Do not auto-resolve or
      // open anything on its behalf; recovery is handled elsewhere.
      renderLive({ forceScroll: true });
      scheduleSave();
      return;
    }
    const current = DnD.battleCurrentActor(round);
    if (!current) {
      renderLive({ forceScroll: true });
      scheduleSave();
      return;
    }
    if (current.controller === 'human') {
      if (threadId === playerViewThreadId(game)) {
        APP.composerMode = 'action';
        loadComposerDraft('action');
      }
      runtime.editing = false;
      renderLive({ forceScroll: true });
      scheduleSave();
      return;
    }
    if (current.controller === 'ai') {
      await startBattleAiTurn(current, threadId);
      return;
    }
    if (previousActor
      && previousActor.key === current.key
      && previousActor.status === current.status
      && previousActor.action === current.action
      && previousActor.note === current.note) {
      // This DM actor made no progress. Keep it open for the reconciler instead
      // of looping the same settlement request forever.
      renderLive({ forceScroll: true });
      scheduleSave();
      return;
    }
    await startBattleDmTurn({ threadId, actorKey: current.key });
  }
