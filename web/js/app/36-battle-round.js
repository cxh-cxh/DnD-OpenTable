// Slice: app battle round routing. Part of the concatenated app IIFE; shared scope with 30-turn.js and 31-round.js. Rules: docs/rules/players.md

  const BATTLE_INTRO_MS = 10000;
  const BATTLE_INTRO_FADE_MS = 220;

  function battleIntroLocation(round, thread) {
    const location = String(thread?.location || '').trim()
      || String(round?.scene || '').split('\n').map((line) => line.trim()).find(Boolean)
      || '未知地点';
    return location.length > 90 ? `${location.slice(0, 89)}…` : location;
  }

  function battleIntroEnemyLabel(order) {
    const enemies = (Array.isArray(order) ? order : [])
      .filter((actor) => actor?.side === 'enemy' && actor.status !== 'left');
    if (!enemies.length) return '未标明敌人';
    const names = enemies.map((actor) => String(actor.name || actor.id || '').trim()).filter(Boolean);
    if (!names.length) return `${enemies.length} 名敌人`;
    const shown = names.slice(0, 4);
    return `${shown.join('、')}${names.length > shown.length ? ` 等 ${names.length} 名` : ''}`;
  }

  function battleIntroActorChips(order) {
    return (Array.isArray(order) ? order : [])
      .filter((actor) => actor?.status !== 'left')
      .map((actor, index) => {
        const side = ['party', 'enemy', 'neutral'].includes(actor.side) ? actor.side : 'neutral';
        const initiative = Number.isFinite(Number(actor.initiative)) ? String(actor.initiative) : '';
        return `<span class="battle-intro-actor ${side}${actor.status === 'active' ? ' active' : ''}" style="--i:${index}">
          <span class="battle-intro-actor-name">${esc(actor.name || actor.id)}</span>${initiative ? `<span class="battle-intro-actor-init">${esc(initiative)}</span>` : ''}
        </span>`;
      }).join('');
  }

  function positionBattleIntro(overlay) {
    const main = document.querySelector('main.main');
    if (!main) return;
    const rect = main.getBoundingClientRect();
    overlay.style.inset = 'auto';
    overlay.style.left = `${Math.max(0, rect.left)}px`;
    overlay.style.top = `${Math.max(0, rect.top)}px`;
    overlay.style.width = `${Math.max(0, rect.width)}px`;
    overlay.style.height = `${Math.max(0, rect.height)}px`;
  }

  function restoreBattleIntroState(state) {
    if (!state) return;
    if (state.onResize) window.removeEventListener('resize', state.onResize);
    state.inertTargets.forEach((el, index) => {
      el.inert = !!state.previousInert[index];
    });
    document.body.classList.remove('battle-intro-open');
    document.body.style.overflow = state.previousOverflow || '';
    const focus = state.previousFocus;
    if (focus && document.contains(focus) && !focus.closest('[inert]')) {
      try { focus.focus({ preventScroll: true }); } catch { /* focus is best-effort */ }
    }
  }

  function clearBattleIntro() {
    const state = APP.battleIntro;
    if (!state) return;
    if (state.timer) clearTimeout(state.timer);
    if (state.removeTimer) clearTimeout(state.removeTimer);
    state.overlay?.remove();
    restoreBattleIntroState(state);
    APP.battleIntro = null;
  }

  function resetBattleIntroForLine(threadId) {
    const viewId = playerViewThreadId(APP.game);
    const id = threadId || viewId;
    if (id === viewId) clearBattleIntro();
  }

  function dismissBattleIntro() {
    const state = APP.battleIntro;
    if (!state || state.leaving) return;
    state.leaving = true;
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    state.overlay.classList.add('is-leaving');
    state.removeTimer = setTimeout(() => {
      if (APP.battleIntro !== state) return;
      state.overlay.remove();
      restoreBattleIntroState(state);
      APP.battleIntro = null;
    }, BATTLE_INTRO_FADE_MS);
  }

  function showBattleIntro(round, threadId) {
    const game = APP.game;
    const order = Array.isArray(round?.battle?.order) ? round.battle.order : [];
    if (!game || !order.length) return false;
    clearBattleIntro();
    const thread = DnD.threadById(game, threadId) || DnD.activeThread(game);
    const overlay = document.createElement('div');
    overlay.className = 'battle-intro';
    overlay.id = 'battleIntro';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'battleIntroTitle');
    overlay.setAttribute('aria-describedby', 'battleIntroDesc');
    overlay.innerHTML = `
      <div class="battle-intro-card">
        <div class="battle-intro-glow" aria-hidden="true"></div>
        <div class="battle-intro-sigil" aria-hidden="true">⚔</div>
        <div class="battle-intro-kicker">遭遇</div>
        <h2 class="battle-intro-title" id="battleIntroTitle">战斗开始</h2>
        <div class="battle-intro-location">${esc(battleIntroLocation(round, thread))}</div>
        <div class="battle-intro-enemies">敌方 · ${esc(battleIntroEnemyLabel(order))}</div>
        <div class="battle-intro-order" id="battleIntroDesc">${battleIntroActorChips(order)}</div>
        <div class="battle-intro-hint">先攻已定</div>
        <button type="button" class="btn btn-primary battle-intro-confirm" data-battle-intro-confirm>确定</button>
      </div>`;
    document.body.appendChild(overlay);
    positionBattleIntro(overlay);
    const onResize = () => positionBattleIntro(overlay);
    window.addEventListener('resize', onResize);

    const inertTargets = ['#app', '#startScreen', '#scenarioScreen', '#characterScreen', '#adaptScreen', '#apiScreen', '#modalRoot']
      .map((selector) => document.querySelector(selector))
      .filter(Boolean);
    const state = {
      overlay,
      onResize,
      inertTargets,
      previousInert: inertTargets.map((el) => el.inert),
      previousFocus: document.activeElement,
      previousOverflow: document.body.style.overflow,
      timer: null,
      removeTimer: null,
      leaving: false
    };
    inertTargets.forEach((el) => { el.inert = true; });
    document.body.classList.add('battle-intro-open');
    document.body.style.overflow = 'hidden';
    APP.battleIntro = state;
    overlay.querySelector('[data-battle-intro-confirm]')?.addEventListener('click', dismissBattleIntro);
    const focusConfirm = () => {
      try {
        overlay.querySelector('[data-battle-intro-confirm]')?.focus({ preventScroll: true });
      } catch { /* focus is best-effort */ }
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focusConfirm);
    else setTimeout(focusConfirm, 0);
    state.timer = setTimeout(dismissBattleIntro, BATTLE_INTRO_MS);
    return true;
  }

  function recordBattleStart(game, round, threadId) {
    if (!game || !round) return;
    if ((game.chat || []).some((m) => m.role === 'battle-start' && m.meta?.roundId === round.id)) return;
    const thread = DnD.threadById(game, threadId) || DnD.activeThread(game);
    const order = Array.isArray(round.battle?.order) ? round.battle.order : [];
    const location = battleIntroLocation(round, thread);
    const card = DnD.pushChat(game, {
      role: 'battle-start',
      threadId,
      text: `战斗开始 · ${location}`,
      meta: {
        includeInHistory: false,
        roundId: round.id,
        location,
        enemies: battleIntroEnemyLabel(order),
        order: order.map((actor) => ({
          name: actor.name,
          initiative: actor.initiative,
          side: actor.side,
          status: actor.status
        }))
      }
    });
    // The round scene is pushed inside `round open`; put the battle-start card
    // before it so the player sees the encounter header before the DM's scene.
    const sceneIndex = (game.chat || []).findIndex((message) => (
      message.meta?.roundScene && message.meta?.roundId === round.id
    ));
    const cardIndex = (game.chat || []).indexOf(card);
    if (sceneIndex >= 0 && cardIndex > sceneIndex) {
      game.chat.splice(cardIndex, 1);
      game.chat.splice(sceneIndex, 0, card);
    }
    scheduleSave();
  }

  function maybeShowBattleIntro(round, threadId) {
    if (!round || round.mode !== 'battle') return false;
    if (APP.headless || threadId !== playerViewThreadId(APP.game)) return false;
    const order = Array.isArray(round.battle?.order) ? round.battle.order : [];
    if (!order.length) return false;
    // Continuation rounds copy this marker from the previous battle round, so
    // the intro only appears on the first round of an encounter and survives
    // a page reload. Runtime-only flags used to re-fire after every reload.
    if (round.battle?.introShown) return false;
    const shown = showBattleIntro(round, threadId);
    if (!shown) return false;
    round.battle.introShown = true;
    DnD.touchGame(APP.game);
    recordBattleStart(APP.game, round, threadId);
    // Persist the marker even when the chat card already existed.
    scheduleSave();
    return true;
  }

  function battleTurnRoundError(action, limits, battleRound) {
    if (action === 'close' && battleRound?.phase === 'resolved') {
      return 'ERROR: 本轮已经结算；先发布结算叙述并结束本回合，下一拍 boundary 再决定是否结束场景。';
    }
    if (action === 'open') {
      if (limits?.battleAdvances > 0) {
        return 'ERROR: 本轮已经推进/结算；先完成当前轮的 resolve（如果需要）并结束本回合的结算叙述，下一拍由系统调度后再决定是否开下一轮。';
      }
      if (!battleRound || battleRound.mode !== 'battle' || !['resolved', 'closed'].includes(battleRound.phase)) {
        return 'ERROR: 战斗回合里只有当前战斗轮已经 resolve/close 后才能 round open；先结算当前行动者并用 round next 推进。';
      }
    }
    return '';
  }

  function maybeShowBattleIntroOnOpen(name, args, res) {
    if (!res?.ok || name !== 'round' || res.deferred?.type !== 'round'
      || res.deferred.action !== 'open' || String(args?.mode || '') !== 'battle') return false;
    const threadId = res.deferred.payload?.threadId || APP.game.state.activeThreadId;
    const round = DnD.roundForThread(APP.game, threadId);
    if (!round || round.mode !== 'battle') return false;
    return maybeShowBattleIntro(round, threadId);
  }

  async function beginBattleRound(payload, round, threadId) {
    maybeShowBattleIntro(round, threadId);
    return startBattleRound(payload);
  }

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
      await startBattleDmTurn({ threadId });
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

  // The composer is disabled for everyone except the current battle actor;
  // submitRoundAction enforces the same rule so a stale composer or a direct
  // shortcut cannot declare out of turn. Returns true when it refused.
  function battleSubmissionBlocked(round, humanId) {
    if (!round || round.mode !== 'battle') return false;
    const actor = DnD.battleCurrentActor(round);
    if (actor && actor.id === humanId && actor.controller === 'human'
      && round.battle?.turnPhase === 'declaring') return false;
    if (round.battle?.turnPhase === 'resolving') toast('你的行动已提交，等待 DM 结算');
    else if (actor) toast(`等待 ${actor.name || actor.id} 行动；现在不是你的战斗回合`, 'bad');
    else toast('战斗轮没有当前行动者；等待 DM 处理', 'bad');
    return true;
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
      .find((m) => m.role === 'dm'
        && (m.threadId || 'main') === threadId
        && !m.meta?.roundScene
        && !m.meta?.handoff);
    const scene = DnD.roundOpeningText(round, round.handoff ? '' : (lastDm?.text || '')) || '战斗继续，轮到你行动。';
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
    await startBattleDmTurn({ threadId });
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
2. 用 \`round next(actor="${actor.key}", note="...")\` 结束当前行动；DM/NPC 行动者必须写 note。连续多个 DM/NPC 行动者可以在本回合逐个 round next，不要合并或跳过；下一个行动者是玩家/AI 时立刻停止，把控制权交回系统。收起武器/停手时传 \`stand_down:true\`；选择攻击/施法/准备战斗时传 \`stand_down:false\`，被攻击不会自动解除停手。
3. 如果有新参战者在本回合加入（召唤物等），调用 \`round join\` 并传 \`position\`：first 立即切换当前行动者并结束本回合；next 排在当前行动者之后（默认），last 排最后，这两种不切换当前行动者，继续结算当前行动者后用 round next 推进。不要用 thread move/merge 把别处角色拉进战斗。
4. 若所有行动者都已结束（round_end），调用 \`round resolve(2)\` 结算本轮战斗，然后只发布结算信息和叙述并结束本回合；不要在同一回合 \`round open\` 下一轮或 \`round close\`。系统会按拍/时序调度，轮到该线时再由 boundary 回合决定继续战斗、回到探索或结束场景。
5. 不要 tick / request_time_skip，不要用 round reference/conflict/reject/warn，也不要用 thread wait/wake/continue；战斗的时间只由 round resolve(2) 推进。
6. 桌边交谈只是建议，不是战斗行动，不能代替 round next。
7. 本回合必须用工具结束：叙述里写“轮到 X / 下一位”不会推进战斗游标。最终文本之前必须成功调用 round next（或 round_end 的 round resolve(2) / round close）；如果还没推进，停止叙述并调用工具。closing 文本不要宣布下一个行动者。`;
  }

  // Reconciler hook for battle rounds. It resumes one actor at a time through
  // the battle cursor and never falls back to the explore declaration flow.
  function reconcileBattleRound(thread, runtime) {
    const round = thread?.round;
    if (!round || round.mode !== 'battle') return false;
    if (!dmReady() || runtime.battleRetryExhausted) return false;
    if (runtime.running || runtime.boundaryActive) return false;
    if (runtime.retryTimer || runtime.battleRetryTimer) return false;
    const turnPhase = round.battle?.turnPhase || 'declaring';
    const current = DnD.battleCurrentActor(round);
    // While the human owns the turn the composer is theirs; the reconciler must
    // not churn it every 15 seconds.
    if (turnPhase === 'declaring' && current?.controller === 'human') return false;
    if (turnPhase === 'declaring' && !current) {
      if (runtime.battleNoticeRoundId !== round.id) {
        runtime.battleNoticeRoundId = round.id;
        toast('战斗轮没有当前行动者；请让 DM 重新结算或重开战斗', 'bad');
      }
      return false;
    }
    if (turnPhase === 'round_end' || turnPhase === 'resolving'
      || (turnPhase === 'declaring' && current)) {
      resumeBattleTurn(thread.id).catch((err) => {
        console.error('battle reconciler resume failed', err);
      });
      return true;
    }
    return false;
  }

  function battleRoundEndPrompt(threadId) {
    const game = APP.game;
    const summary = DnD.roundSummary(game, threadId) || '（无）';
    const talk = recentRoundTalk(threadId, 4) || '（无）';
    return `[战斗结算 — 所有行动者已结束]
本轮所有行动者都已经用 round next 结束行动，战斗停在 round_end。
当前不能开新轮，也不能回到探索；必须先结算这一轮战斗。

[本轮战斗摘要]
${summary}

[最近桌边交谈]
${talk}

要求：
1. 如果有新参战者刚到（召唤物等），先用 \`round join\`（position 由你决定）让其在当前轮行动；随后本回合结束，不要继续结算原顺序。
2. 否则立即调用 \`round resolve(2)\` 结算本轮战斗；战斗耗时固定 2 分钟。
3. 不要 round next、round open、tick 或 request_time_skip，也不要改用 thread 工具。
4. 结算后只发布结算信息、时间推进和本轮叙述，然后结束本回合；不要在同一回合 \`round open\` 下一轮或 \`round close\`。系统会按拍/时序调度，轮到该线时由 boundary 回合决定继续战斗、回到探索或结束场景。
5. 只叙述本轮已经造成的结果，不要替玩家/AI 决定下一步。`;
  }

  async function startBattleDmTurn(options) {
    const game = APP.game;
    if (!game) return false;
    const opts = options || {};
    const threadId = opts.threadId || playerViewThreadId(game);
    const runtime = roundRuntime(threadId);
    if (runtime.battleRetryTimer) {
      // A direct settlement (user action or a new handoff) supersedes any
      // queued retry, so the DM cannot receive two prompts for the same actor.
      clearTimeout(runtime.battleRetryTimer);
      runtime.battleRetryTimer = null;
    }
    const round = DnD.roundForThread(game, threadId);
    if (!round || round.mode !== 'battle' || !['declare', 'review'].includes(round.phase)) return false;
    // The battle cursor is authoritative. At round_end there is no current
    // actor, but the DM still owes the round a resolve.
    const roundEnd = round.battle?.turnPhase === 'round_end';
    const actor = DnD.battleCurrentActor(round);
    if (!actor && !roundEnd) {
      renderLive({ forceScroll: true });
      scheduleSave();
      return false;
    }
    const snapshot = actor ? {
      key: actor.key,
      status: actor.status,
      action: actor.action,
      note: actor.note
    } : null;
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
    try {
      let result = null;
      try {
        const participant = actor
          ? round.participants.find((entry) => entry.id === actor.id) || null
          : null;
        result = await runDMTurn({
          headless,
          threadId,
          battleTurn: true,
          cycle: false,
          keepBusy: headless,
          extraUserMessage: actor
            ? battleTurnPrompt({
              threadId,
              actor,
              action: participant?.action || actor.action
            })
            : battleRoundEndPrompt(threadId)
        });
      } catch (err) {
        console.error('startBattleDmTurn failed', err);
        result = { ok: false, failed: true };
      }
      if (result?.busy) {
        // A turn that opened a battle round can still be releasing APP.busy when
        // this settlement starts. Retry once after the previous turn's finally
        // has run instead of dropping the first DM/NPC actor.
        if (!opts.retryBusy && !APP.busy) {
          return await startBattleDmTurn({ ...opts, retryBusy: true });
        }
        renderLive({ forceScroll: true });
        scheduleSave();
        scheduleBattleRetry(threadId, { failure: false });
        return false;
      }
      if (result?.aborted) {
        // The user stopped generation. Keep the fight recoverable, but do not
        // hammer the API immediately after an explicit abort.
        renderLive({ forceScroll: true });
        scheduleSave();
        scheduleBattleRetry(threadId, { failure: false, delay: 10000 });
        return false;
      }
      if (!result?.ok) {
        renderLive({ forceScroll: true });
        scheduleSave();
        toast('战斗结算失败；保持当前行动者，稍后自动重试', 'bad');
        scheduleBattleRetry(threadId);
        return false;
      }
      // Do not reset the failure budget here: a turn can return ok and still
      // make no progress. battleAfterDmTurn resets it only when the cursor
      // actually advanced.
      await battleAfterDmTurn(threadId, snapshot);
      return true;
    } finally {
      if (headless) {
        APP.headless = previousHeadless;
        game.state.activeThreadId = previousThread;
      }
      if (headless && !previousHeadless) setBusy(false);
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
    }
  }

  function clearBattleTimers(runtime) {
    if (runtime.battleRetryTimer) clearTimeout(runtime.battleRetryTimer);
    if (runtime.boundaryTimer) clearTimeout(runtime.boundaryTimer);
  }

  const BATTLE_RETRY_LIMIT = 3;

  function resetBattleRetry(runtime) {
    if (!runtime) return;
    runtime.battleFailures = 0;
    runtime.battleRetryExhausted = false;
    runtime.battleExhaustedNotified = false;
  }

  // Bounded recovery: a short retry burst, then a terminal hold. Once the
  // budget is exhausted only a user action or explicit retry may resume the
  // fight, so a model that keeps narrating cannot be called forever.
  function scheduleBattleRetry(threadId, options) {
    const game = APP.game;
    if (!game || !dmReady()) return false;
    const runtime = roundRuntime(threadId);
    if (runtime.battleRetryExhausted) return false;
    const opts = options || {};
    if (opts.failure !== false) {
      runtime.battleFailures = (Number(runtime.battleFailures) || 0) + 1;
      if (runtime.battleFailures > BATTLE_RETRY_LIMIT) {
        runtime.battleRetryExhausted = true;
        if (runtime.battleRetryTimer) {
          clearTimeout(runtime.battleRetryTimer);
          runtime.battleRetryTimer = null;
        }
        if (!runtime.battleExhaustedNotified) {
          runtime.battleExhaustedNotified = true;
          toast('战斗结算多次失败；已暂停自动重试，请手动重试或调整 DM 设置', 'bad');
        }
        return false;
      }
    }
    if (runtime.battleRetryTimer) clearTimeout(runtime.battleRetryTimer);
    const delay = Math.max(0, Number(opts.delay) || 3000);
    runtime.battleRetryTimer = setTimeout(() => {
      runtime.battleRetryTimer = null;
      if (runtime.battleRetryExhausted || !dmReady()) return;
      const live = DnD.roundForThread(APP.game, threadId);
      if (!live || live.mode !== 'battle' || live.phase === 'closed') return;
      resumeBattleTurn(threadId).then((handled) => {
        // If another run still owns the fight, try again once it lets go.
        if (!handled && runtime.running && !runtime.battleRetryExhausted) {
          scheduleBattleRetry(threadId, { failure: false, delay: 3000 });
        }
      }).catch((err) => console.error('battle retry failed', err));
    }, delay);
    return true;
  }

  function resumeBattleRoundOnLoad(threadId) {
    const game = APP.game;
    if (!game || DnD.scheduledLineThread(game)?.id !== threadId) return Promise.resolve(false);
    return resumeBattleTurn(threadId);
  }

  async function resumeBattleTurn(threadId, options) {
    const game = APP.game;
    if (!game) return false;
    const opts = options || {};
    const id = threadId || playerViewThreadId(game);
    const runtime = roundRuntime(id);
    if (opts.force) {
      resetBattleRetry(runtime);
      if (runtime.battleRetryTimer) {
        clearTimeout(runtime.battleRetryTimer);
        runtime.battleRetryTimer = null;
      }
      if (runtime.boundaryTimer) {
        clearTimeout(runtime.boundaryTimer);
        runtime.boundaryTimer = null;
      }
    }
    if (!dmReady()) return false;
    if (runtime.running || runtime.boundaryActive) return false;
    if (runtime.battleRetryExhausted) return false;
    if (runtime.retryTimer || runtime.battleRetryTimer) return false;
    const round = DnD.roundForThread(game, id);
    if (!round || round.mode !== 'battle') return false;
    if (round.phase === 'closed') return false;
    if (round.phase === 'resolved') return startBattleBoundaryTurn(id);
    if (!['declare', 'review'].includes(round.phase)) return false;
    const turnPhase = round.battle?.turnPhase || 'declaring';
    const current = DnD.battleCurrentActor(round);
    if (turnPhase === 'declaring' && current?.controller === 'human') {
      // The human owns the next move; deliberately leave the composer alone so
      // the reconciler cannot churn it every 15 seconds.
      if (id === playerViewThreadId(game)) {
        APP.composerMode = 'action';
        loadComposerDraft('action');
      }
      renderLive({ forceScroll: true });
      scheduleSave();
      return true;
    }
    if (turnPhase === 'declaring' && !current) {
      if (runtime.battleNoticeRoundId !== round.id) {
        runtime.battleNoticeRoundId = round.id;
        toast('战斗轮没有当前行动者；请让 DM 重新结算或重开战斗', 'bad');
      }
      renderLive({ forceScroll: true });
      scheduleSave();
      return false;
    }
    runtime.active = true;
    runtime.running = true;
    runtime.runningSince = Date.now();
    runtime.runId = (runtime.runId || 0) + 1;
    const runId = runtime.runId;
    try {
      if (turnPhase === 'resolving') {
        // The actor declared but its settlement failed or was interrupted;
        // re-run the DM turn for that same actor.
        await startBattleDmTurn({ threadId: id });
      } else if (turnPhase === 'declaring' && current?.controller === 'ai') {
        await startBattleAiTurn(current, id);
      } else {
        await startBattleDmTurn({ threadId: id });
      }
      return true;
    } finally {
      if (runtime.runId === runId) {
        runtime.active = false;
        runtime.running = false;
        runtime.runningSince = 0;
        try {
          renderLive({ forceScroll: true });
        } catch (renderErr) {
          console.error('render after battle resume failed', renderErr);
        }
        try {
          scheduleSave();
        } catch {
          // Save errors surface through the normal save path.
        }
      }
    }
  }

  function scheduleBattleBoundaryTurn(threadId, delay) {
    const game = APP.game;
    if (!game) return false;
    const runtime = roundRuntime(threadId);
    if (runtime.boundaryTimer) clearTimeout(runtime.boundaryTimer);
    runtime.boundaryTimer = setTimeout(() => {
      runtime.boundaryTimer = null;
      startBattleBoundaryTurn(threadId).catch((err) => console.error('battle boundary failed', err));
    }, Math.max(0, Number(delay) || 250));
    return true;
  }

  async function startBattleBoundaryTurn(threadId) {
    const game = APP.game;
    if (!game || !dmReady()) return false;
    const id = threadId || playerViewThreadId(game);
    const runtime = roundRuntime(id);
    if (runtime.battleRetryExhausted) return false;
    if (runtime.boundaryActive || runtime.running || APP.busy) {
      scheduleBattleBoundaryTurn(id, 500);
      return false;
    }
    // A settlement retry is already queued; it will reach the boundary when
    // the fight is ready instead of starting a second DM turn in parallel.
    if (runtime.retryTimer || runtime.battleRetryTimer) return false;
    const round = DnD.roundForThread(game, id);
    const thread = DnD.threadById(game, id);
    if (!round || round.mode !== 'battle' || round.phase !== 'resolved') return false;
    if (!thread || thread.status === 'closed') return false;
    const scheduled = DnD.scheduledLineThread(game);
    if (scheduled && scheduled.id !== id) {
      // Another line is earlier; keep this battle at its resolved boundary.
      return false;
    }
    runtime.boundaryActive = true;
    runtime.active = true;
    runtime.running = true;
    runtime.runningSince = Date.now();
    runtime.runId = (runtime.runId || 0) + 1;
    const runId = runtime.runId;
    runtime.editing = false;
    const headless = id !== playerViewThreadId(game);
    const previousHeadless = APP.headless;
    const previousThread = game.state.activeThreadId;
    if (headless) {
      APP.headless = id;
      game.state.activeThreadId = id;
    }
    let result = null;
    try {
      try {
        result = await runDMTurn({
          headless,
          threadId: id,
          battleBoundary: true,
          cycle: false,
          keepBusy: headless,
          extraUserMessage: '战斗轮已结算。现在只决定下一拍：继续同一场战斗时复用上一轮顺序，round open(mode:"battle")（不重掷先攻、不传 order）；如果有新到达者或空线待汇合，先用 thread move/merge 处理，再用 round join 把他排到下一轮最前面；round close 只用于结束整场遭遇，不要用它代替“本轮结束”。如果是新遭遇，先 roll_dice 掷先攻并传 order；回到探索用 round open(mode:"explore")；结束场景用 round close(reason:"…")。开场后按 mode 询问：战斗轮询问第一名角色，探索轮询问所有在场角色；不要替他们行动。'
        });
      } catch (err) {
        console.error('startBattleBoundaryTurn failed', err);
        result = { ok: false, failed: true };
      }
    } finally {
      if (headless) {
        APP.headless = previousHeadless;
        game.state.activeThreadId = previousThread;
      }
      if (headless && !previousHeadless) setBusy(false);
      if (runtime.runId === runId) {
        runtime.active = false;
        runtime.running = false;
        runtime.runningSince = 0;
      }
      runtime.boundaryActive = false;
      try {
        renderLive({ forceScroll: true });
      } catch (renderErr) {
        console.error('render after battle boundary failed', renderErr);
      }
      try {
        scheduleSave();
      } catch {
        // Save errors surface through the normal save path.
      }
    }
    const pending = runtime.pendingOpen;
    runtime.pendingOpen = null;
    const live = DnD.roundForThread(game, id);
    if (pending && live && live.id === pending.roundId) {
      resetBattleRetry(runtime);
      if (live.mode === 'battle') await beginBattleRound(pending, live, id);
      else await startRound(pending);
      return true;
    }
    if (!live || live.id !== round.id || live.phase === 'closed') {
      resetBattleRetry(runtime);
      return true;
    }
    if (live.phase !== 'resolved') {
      resetBattleRetry(runtime);
      return true;
    }
    // The DM neither opened nor closed anything. Hold at the resolved boundary;
    // never fall back to the generic explore auto-open.
    if (runtime.battleNoticeRoundId !== round.id) {
      runtime.battleNoticeRoundId = round.id;
      toast('战斗轮已结算；等待 DM 选择继续战斗或结束场景', 'bad');
    }
    if (!result?.ok && !result?.busy && !result?.aborted) {
      toast('战斗结束回合失败；保持已结算状态，稍后重试', 'bad');
    }
    if (result?.busy) scheduleBattleRetry(id, { failure: false, delay: 5000 });
    else if (result?.aborted) scheduleBattleRetry(id, { failure: false, delay: 10000 });
    else scheduleBattleRetry(id);
    return false;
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
        resetBattleRetry(runtime);
        runtime.running = false;
        runtime.runningSince = 0;
        if (opened.mode === 'battle') await beginBattleRound(pending, opened, threadId);
        else await startRound(pending);
        return;
      }
    }
    const round = DnD.roundForThread(game, threadId);
    if (!round || round.mode !== 'battle') {
      resetBattleRetry(runtime);
      renderLive({ forceScroll: true });
      scheduleSave();
      return;
    }
    if (round.phase === 'resolved') {
      // A resolved battle goes to the boundary turn, never to the generic
      // explore auto-open. The boundary is the only place that chooses
      // battle vs explore.
      renderLive({ forceScroll: true });
      scheduleSave();
      await startBattleBoundaryTurn(threadId);
      return;
    }
    if (!['declare', 'review'].includes(round.phase)) {
      resetBattleRetry(runtime);
      renderLive({ forceScroll: true });
      scheduleSave();
      return;
    }
    if (round.battle?.turnPhase === 'round_end') {
      // The DM still owes the round a resolve. Do not auto-resolve or open
      // anything on its behalf; retry the round-end settlement instead.
      if (runtime.battleNoticeRoundId !== round.id) {
        runtime.battleNoticeRoundId = round.id;
        toast('DM 还没有结算战斗轮；保持 round_end 等待重试', 'bad');
      }
      renderLive({ forceScroll: true });
      scheduleSave();
      scheduleBattleRetry(threadId);
      return;
    }
    const current = DnD.battleCurrentActor(round);
    if (!current) {
      renderLive({ forceScroll: true });
      scheduleSave();
      scheduleBattleRetry(threadId, { failure: false });
      return;
    }
    if (current.controller === 'human') {
      resetBattleRetry(runtime);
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
      resetBattleRetry(runtime);
      await startBattleAiTurn(current, threadId);
      return;
    }
    if (previousActor
      && previousActor.key === current.key
      && previousActor.status === current.status
      && previousActor.action === current.action
      && previousActor.note === current.note) {
      // This DM actor made no progress. Retry from the same battle cursor; the
      // bounded scheduler stops a hot loop if the model keeps stalling.
      if (runtime.battleNoticeRoundId !== round.id) {
        runtime.battleNoticeRoundId = round.id;
        toast('DM 没有推进当前战斗行动者；稍后自动重试', 'bad');
      }
      renderLive({ forceScroll: true });
      scheduleSave();
      scheduleBattleRetry(threadId);
      return;
    }
    runtime.battleNoticeRoundId = '';
    resetBattleRetry(runtime);
    await startBattleDmTurn({ threadId });
  }
