  /* ------------------------------------------------------------------ */
  /* Action dispatch                                                    */
  /* ------------------------------------------------------------------ */

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) {
      if (e.target.classList?.contains('modal-backdrop')) {
        closeModal();
        refreshScenarioAfterModalClose();
      }
      return;
    }
    e.preventDefault();
    Promise.resolve(handleAction(el.dataset.action, el, e)).catch((err) => {
      console.error(err);
      toast(err?.message || String(err), 'bad');
    });
  });

  document.addEventListener('click', (e) => {
    const mode = e.target.closest('[data-composer-mode]');
    if (mode) {
      const next = mode.dataset.composerMode === 'action' ? 'action' : 'talk';
      if (next === APP.composerMode) return;
      saveComposerDraft(APP.composerMode);
      APP.composerMode = next;
      const threadId = playerViewThreadId(APP.game);
      const runtime = roundRuntime(threadId);
      if (next === 'talk' && runtime.editing) {
        runtime.editing = false;
        maybeAutoResolveRound(threadId);
      }
      loadComposerDraft(next);
      renderLive();
      $('#input')?.focus();
      return;
    }
    if (e.target.closest('[data-round-edit]')) {
      roundBeginEdit();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (APP.battleIntro) { dismissBattleIntro(); return; }
      if (APP.busy) {
        stopGeneration();
      } else if (APP.modals.length) {
        closeModal();
        refreshScenarioAfterModalClose();
      } else if (APP.apiScreenOpen) {
        closeApiScreen();
      } else if (APP.scenarioScreenOpen) {
        closeScenarioScreen();
      } else if (APP.characterScreenOpen) {
        closeCharacterScreen();
      } else if (APP.adaptScreenOpen) {
        closeAdaptationScreen();
      } else {
        closeSidebar();
      }
    }
  });

  async function handleAction(action, el, event) {
    if (API_ACTIONS.has(action)) return handleApiAction(action, el, event);
    if (SCENARIO_ACTIONS.has(action)) return handleScenarioAction(action, el, event);
    if (CHARACTER_ACTIONS.has(action)) return handleCharacterAction(action, el, event);
    if (ADAPT_ACTIONS.has(action)) return handleAdaptAction(action, el, event);
    if (SAVE_ACTIONS.has(action)) return handleSaveAction(action, el, event);
    if (SHEET_ACTIONS.has(action)) return handleSheetAction(action, el, event);
    if (LEVELUP_ACTIONS.has(action)) return handleLevelUpAction(action, el, event);
    if (SETTINGS_ACTIONS.has(action)) return handleSettingsAction(action, el, event);
    if (CONTENT_ACTIONS.has(action)) return handleContentAction(action, el, event);
    if (ENCYCLOPEDIA_ACTIONS.has(action)) return handleEncyclopediaAction(action, el, event);
    if (PARTY_ACTIONS.has(action)) return handlePartyAction(action, el, event);
    if (ADD_CHARACTER_ACTIONS.has(action)) return handleAddCharacterAction(action, el, event);
    if (GENERIC_ACTIONS.has(action)) return handleGenericAction(action, el, event);
    console.warn('Unknown action', action);
  }

  const GENERIC_ACTIONS = new Set(['modal-close', 'open-settings', 'open-history', 'reveal-spoiler', 'tab', 'copy-message', 'retry-dm', 'round-confirm', 'round-adjust', 'round-retry-ai', 'round-option', 'kickoff', 'continue-wait', 'travel-fill']);

  async function handleGenericAction(action, el, event) {
    switch (action) {
      case 'modal-close':
        closeModal();
        refreshScenarioAfterModalClose();
        return;
      case 'open-settings':
        if (el.dataset.tab === 'api') openApiScreen();
        else openSettingsModal(el.dataset.tab || 'players');
        return;
      case 'open-history':
        openHistoryModal();
        return;
      case 'reveal-spoiler': {
        const preview = $('#contentPreview');
        if (preview) preview.querySelectorAll('.spoiler-hidden').forEach((n) => n.classList.remove('spoiler-hidden'));
        el.closest('.spoiler-banner')?.remove();
        return;
      }
      case 'tab':
        switchTab(el);
        return;
      case 'copy-message': {
        const msg = APP.game?.chat.find((m) => m.id === el.dataset.msgId);
        if (msg) {
          try {
            const copyText = msg.role === 'dispatch'
              ? [msg.meta?.body, ...(msg.meta?.questSnapshots || []).map((snapshot) => `任务线：${snapshot.title}（${DnD.QUEST_STATUS_LABELS?.[snapshot.status] || snapshot.status}）`)].filter(Boolean).join('\n\n')
              : msg.meta?.say || msg.meta?.do
                ? [msg.meta.say, msg.meta.do].filter(Boolean).join('\n\n')
                : msg.text;
            await navigator.clipboard.writeText(copyText);
            toast('已复制');
          } catch {
            toast('复制失败；浏览器可能拒绝了剪贴板权限', 'bad');
          }
        }
        return;
      }
      case 'retry-dm':
        if (APP.busy) return toast('DM 正在处理中');
        {
          const game = APP.game;
          const battleThread = game
            ? (DnD.threadById(game, playerViewThreadId(game)) || DnD.activeThread(game))
            : null;
          const battleRound = battleThread?.round;
          if (battleRound?.mode === 'battle' && battleRound.phase !== 'closed') {
            const runtime = roundRuntime(battleRound.threadId || battleThread.id);
            if (runtime.battleRetryExhausted) {
              runtime.battleRetryExhausted = false;
              runtime.battleFailures = 0;
              runtime.battleExhaustedNotified = false;
            }
            if (runtime.running || runtime.boundaryActive) return toast('战斗结算正在进行中');
            toast('重试战斗结算；保持当前行动者');
            await resumeBattleTurn(battleRound.threadId || battleThread.id, { force: true });
            return;
          }
          const round = activeRoundForUi();
          if (round && round.phase === 'review') {
            const runtime = roundRuntime(round.threadId);
            runtime.reviewFailures = 0;
            runtime.resolveFailures = 0;
            toast('重试 DM 审查');
            await startRoundReview(round);
            return;
          }
        }
        toast('重试当前回合；已经执行过的工具不会回滚');
        await runDMTurn();
        return;
      case 'round-confirm':
        confirmRoundWarning();
        return;
      case 'round-adjust':
        roundBeginEdit();
        return;
      case 'round-retry-ai': {
        const round = activeRoundForUi();
        if (!round) return;
        const runtime = roundRuntime(round.threadId);
        runtime.running = false;
        runtime.runningSince = 0;
        runtime.runId = (runtime.runId || 0) + 1;
        runtime.lastStartError = '';
        toast('重新询问 AI 玩家…');
        await startRound({
          threadId: round.threadId,
          roundId: round.id,
          scene: round.scene,
          question: round.question,
          mode: round.mode,
          ids: round.participants.map((entry) => entry.id)
        });
        return;
      }
      case 'round-option': {
        const threadId = el.dataset.threadId || playerViewThreadId(APP.game);
        const round = DnD.roundForThread(APP.game, threadId);
        const roundId = el.dataset.roundId || '';
        if (!round || (roundId && round.id !== roundId) || round.phase !== 'declare') {
          return toast('这轮已经结束，不能再选这个选项', 'bad');
        }
        const human = roundHumanEntry(round);
        if (!human || ['submitted', 'declared', 'timeout', 'resolved', 'excluded'].includes(human.status)) {
          return toast('你已经行动过了', 'bad');
        }
        if (round.mode === 'battle') {
          const current = DnD.battleCurrentActor(round);
          if (!current || current.controller !== 'human' || current.id !== human.id) {
            return toast('还没轮到你行动', 'bad');
          }
        }
        const index = DnD.intOr(el.dataset.index, -1);
        const option = Array.isArray(round.options) ? round.options[index] : '';
        if (!option) return;
        APP.composerMode = 'action';
        renderRoundUi();
        prefillComposer(option);
        toast('已填入行动提示；可以修改后再提交');
        return;
      }
      case 'continue-wait': {
        const input = $('#input');
        if (!input) return;
        input.value = '继续之前的等待';
        input.focus();
        return;
      }
      case 'travel-fill': {
        const input = $('#input');
        if (!input) return;
        input.value = el.dataset.text || '继续赶路';
        input.focus();
        return;
      }
      case 'kickoff':
        await kickoff();
        return;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Static bindings                                                    */
  /* ------------------------------------------------------------------ */

  function bindStatic() {
    $('#btnSettings').addEventListener('click', () => openSettingsModal('game'));
    $('#btnApi')?.addEventListener('click', () => openApiScreen());
    $('#btnSave').addEventListener('click', () => openSaveModal());
    $('#btnPlayers2').addEventListener('click', () => openPlayersModal());
    $('#btnBag')?.addEventListener('click', () => openInventoryModal(activeHumanId()));
    $('#btnSend').addEventListener('click', sendHumanMessage);
    $('#btnStop').addEventListener('click', stopGeneration);
    $('#btnJumpLatest')?.addEventListener('click', () => {
      scrollChatToLatest(true);
      updateChatJump();
    });
    $('#chatScroll')?.addEventListener('scroll', updateChatJump, { passive: true });
    window.addEventListener('resize', updateChatJump, { passive: true });
    $('#menuBtn').addEventListener('click', () => {
      $('#sidebar').classList.add('open');
      $('#sidebarScrim').classList.remove('hidden');
    });
    $('#sidebarScrim').addEventListener('click', closeSidebar);
    $('#apiScreen')?.addEventListener('submit', (e) => {
      if (!e.target.matches('form')) return;
      e.preventDefault();
      if (e.target.matches('[data-provider-form]')) {
        saveProviderFromForm();
      } else if (e.target.matches('[data-assignment-form]')) {
        saveAssignmentsFromPage();
      }
    });
    $('#scenarioScreen')?.addEventListener('input', (e) => {
      if (e.target?.id !== 'scenarioFilter') return;
      APP.scenarioFilter = e.target.value;
      renderScenarioListOnly();
    });
    $('#characterScreen')?.addEventListener('input', (e) => {
      if (e.target?.id !== 'characterFilter') return;
      APP.characterFilter = e.target.value;
      renderCharacterListOnly();
    });
    $('#adaptScreen')?.addEventListener('input', (e) => {
      if (e.target?.id !== 'adaptFilter') return;
      APP.adaptFilter = e.target.value;
      renderAdaptListOnly();
    });
    $('#adaptScreen')?.addEventListener('change', (e) => {
      if (e.target?.id === 'adaptSurvival') {
        APP.adaptSurvival = e.target.checked;
        return;
      }
      const id = e.target?.dataset?.adaptController;
      if (!id) return;
      setAdaptController(id, e.target.value);
    });
    $('#charSelect').addEventListener('change', () => {
      if (!APP.game) return;
      if (DnD.campaignHasStarted(APP.game)) {
        renderComposer();
        return toast('角色与控制器在开局时确定，不能中途切换', 'bad');
      }
      APP.game.activeCharacterId = $('#charSelect').value;
      scheduleSave();
    });
    const input = $('#input');
    input.addEventListener('input', () => {
      saveComposerDraft(APP.composerMode);
      autoResize();
    });
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter' && !e.shiftKey) {
        if (APP.composerMode === 'action' && !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        sendHumanMessage();
      }
    });
    document.addEventListener('visibilitychange', () => {
      // A recovery entry is an explicit-save flow: hiding the tab must not
      // silently materialize <id>/ or consume the browser copy.
      if (document.visibilityState === 'hidden' && APP.game && !APP.game.meta?.recoveryKey) {
        saveGameNow().catch(() => {});
      }
    });
    window.addEventListener('beforeunload', () => {
      if (APP.game && !APP.game.meta?.recoveryKey) {
        try {
          // Best effort; IndexedDB writes cannot be awaited here.
          APP.game.updatedAt = DnD.nowIso();
          Store.put(APP.game).catch(() => {});
        } catch {
          /* ignore */
        }
      }
    });
  }

  function autoResize() {
    const el = $('#input');
    el.style.height = 'auto';
    el.style.height = `${Math.min(220, el.scrollHeight)}px`;
  }

  function composerDrafts() {
    APP.composerDrafts = APP.composerDrafts || { talk: '', action: '' };
    return APP.composerDrafts;
  }

  function loadComposerDraft(mode) {
    const input = $('#input');
    if (!input) return;
    input.value = composerDrafts()[mode === 'action' ? 'action' : 'talk'] || '';
    autoResize();
  }

  function saveComposerDraft(mode) {
    const input = $('#input');
    if (!input) return;
    composerDrafts()[mode === 'action' ? 'action' : 'talk'] = input.value;
  }

  function clearComposerDraft(mode) {
    composerDrafts()[mode === 'action' ? 'action' : 'talk'] = '';
  }

  /* ------------------------------------------------------------------ */
  /* Sending / kickoff                                                  */
  /* ------------------------------------------------------------------ */

  function activeHumanId() {
    if (!APP.game) return '';
    const humans = DnD.activeHumans(APP.game);
    if (!humans.length) return '';
    const selected = $('#charSelect')?.value;
    if (selected && humans.includes(selected)) return selected;
    if (APP.game.activeCharacterId && humans.includes(APP.game.activeCharacterId)) return APP.game.activeCharacterId;
    return humans[0];
  }

  function playerViewThreadId(game) {
    const g = game || APP.game;
    if (!g) return 'main';
    const thread = g.activeCharacterId ? DnD.characterThread(g, g.activeCharacterId) : null;
    return thread?.id || g.state.activeThreadId || 'main';
  }

  async function resolveEarlierSideLines(threadId) {
    const game = APP.game;
    if (!game) return true;
    const scheduled = DnD.scheduledLineThread(game);
    const playerId = playerViewThreadId(game);
    if (!scheduled || scheduled.id === playerId) return true;
    toast(`当前调度的是分线「${scheduled.name}」；先等它跑完`);
    if (!APP.busy) {
      runSideLineCycle().catch((err) => console.error(err));
    }
    return false;
  }

  async function sendHumanMessage() {
    if (!APP.game || APP.busy) return;
    const input = $('#input');
    const text = input.value.trim();
    if (!text) return;
    if (!dmReady()) {
      openApiScreen();
      toast('先配置 DM 使用的供应商和模型；你的这句话还在输入框里', 'bad');
      return;
    }
    const charId = activeHumanId();
    if (!charId) {
      if (!rosterLocked()) openAddCharacterModal();
      toast(rosterLocked() ? '当前战役没有人类角色，且角色在开局时已经锁定' : '先添加并确认一个自己的角色', 'bad');
      return;
    }
    const ch = APP.game.characters[charId];
    const ooc = $('#oocToggle').checked;
    const lineId = playerViewThreadId(APP.game);
    APP.game.state.activeThreadId = lineId;
    const round = DnD.threadById(APP.game, lineId)?.round;
    const activeRound = round && round.phase !== 'closed' && round.phase !== 'resolved';
    const resolvedBattle = round?.mode === 'battle' && round.phase === 'resolved';
    APP.game.activeCharacterId = charId;
    if (!activeRound && APP.composerMode === 'action' && !ooc) {
      if (resolvedBattle) {
        // The resolved battle boundary is the only place that chooses battle vs
        // explore. Typing here must not replace it with a new explore round.
        toast('战斗轮已结算，等 DM 选择继续战斗或回到探索');
        resumeBattleTurn(lineId, { force: true }).catch((err) => {
          console.error('battle boundary retry failed', err);
        });
        return;
      }
      try { DnD.finalizeMainWait(APP.game); } catch { /* no main wait */ }
      const currentThread = DnD.threadById(APP.game, lineId);
      if (currentThread) DnD.wakeDueWaits(APP.game, currentThread);
      if (!DnD.roundCanAct(APP.game, charId)) {
        toast('你现在不能行动（等待/昏迷/休息中）；先处理当前状态，或切到「桌边交谈」', 'bad');
        return;
      }
      if (!(await resolveEarlierSideLines(lineId))) return;
      const lastDm = [...APP.game.chat].reverse()
        .find((m) => m.role === 'dm' && (m.threadId || 'main') === lineId && !m.meta?.handoff);
      let created;
      try {
        created = DnD.roundOpen(APP.game, lineId, {
          scene: lastDm?.text || APP.game.scenario?.start?.opening || '',
          mode: 'explore'
        });
      } catch (e) {
        toast(`开启行动轮失败：${e.message}`, 'bad');
        return;
      }
      if (!created.participants.some((entry) => entry.id === charId)) {
        DnD.roundClose(APP.game, lineId);
        toast('你现在不能进入本轮行动；先处理当前状态', 'bad');
        return;
      }
      if (!submitRoundAction(text)) {
        toast('当前不是你的行动轮；切到「桌边交谈」或等下一次询问', 'bad');
        return;
      }
      clearComposerDraft('action');
      input.value = '';
      input.style.height = '';
      $('#oocToggle').checked = false;
      startRound({
        threadId: lineId,
        roundId: created.id,
        scene: created.scene,
        question: created.question || '',
        options: created.options || [],
        mode: created.mode,
        ids: created.participants.map((entry) => entry.id)
      }).catch((err) => {
        console.error(err);
        toast(`开启行动轮失败：${DnD.API.friendlyError(err).split('\n')[0]}`, 'bad');
      });
      return;
    }
    if (activeRound) {
      let talkTurn = false;
      if (APP.composerMode === 'action' && !ooc) {
        const metaAction = DnD.isMetaQuestion(text, {}, { explicit: true });
        if (metaAction && roundRuntime(lineId).editing) {
          toast('这是 OOC/meta 问题，不是本轮行动；先提交一个实际行动，或切到「桌边交谈」再问。', 'bad');
          return;
        }
        if (metaAction) {
          submitTableTalk(text, true);
          clearComposerDraft('action');
          talkTurn = true;
          toast('这是 OOC/meta 问题，已按桌边提问处理；本轮行动尚未提交。');
        } else if (!(await resolveEarlierSideLines(lineId))) {
          return;
        } else if (!submitRoundAction(text)) {
          if (round?.mode !== 'battle') toast('当前不是你的行动轮；切到「桌边交谈」或等下一次询问', 'bad');
          return;
        } else {
          clearComposerDraft('action');
        }
      } else {
        submitTableTalk(text, ooc);
        clearComposerDraft('talk');
        talkTurn = true;
      }
      input.value = '';
      input.style.height = '';
      $('#oocToggle').checked = false;
      renderLive({ forceScroll: true });
      if (talkTurn) {
        const directAsked = await ensureDirectTableTalkReply(lineId);
        if (!directAsked) await runDMTurn({ tableTalk: true });
        await flushTableTalkFollowUps();
        await startPendingOpen(lineId);
      }
      return;
    }
    const tableTalk = APP.composerMode === 'talk' || ooc;
    clearComposerDraft(APP.composerMode);
    DnD.pushChat(APP.game, {
      role: 'player',
      author: ch.name,
      characterId: charId,
      threadId: lineId,
      text,
      meta: { ooc }
    });
    input.value = '';
    input.style.height = '';
    $('#oocToggle').checked = false;
    renderLive({ forceScroll: true });
    await saveGameNow().catch((e) => toast(`保存失败：${e.message}`, 'bad'));
    if (tableTalk) {
      const directAsked = await ensureDirectTableTalkReply(lineId);
      if (!directAsked) await runDMTurn({ tableTalk: true });
      await flushTableTalkFollowUps();
      await startPendingOpen(lineId);
    } else {
      await runDMTurn();
    }
  }

  async function kickoff() {
    if (!APP.game || APP.busy) return;
    if (!dmReady()) {
      openApiScreen();
      toast('先配置 DM 模型', 'bad');
      return;
    }
    if (!DnD.activeHumans(APP.game).length) {
      toast('先添加一个角色，再让 DM 开场', 'bad');
      return;
    }
    const extra = DnD.buildKickoffMessage(APP.game);
    await runDMTurn({ extraUserMessage: extra, kickoff: true });
    await ensureKickoffRound();
  }

  // Kickoff safety net: some models finish the opening narration without
  // calling `round open`. Open an explore round from that narration so the
  // human is never stranded after “让 DM 开场”.
  async function ensureKickoffRound() {
    const game = APP.game;
    if (!game) return false;
    const threadId = playerViewThreadId(game) || game.state.activeThreadId || 'main';
    const thread = DnD.threadById(game, threadId);
    if (!thread || thread.status === 'closed') return false;
    if (DnD.roundForThread(game, threadId)) return false;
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
    const question = '你们做什么？';
    const options = ['先观察周围', '和在场的角色交谈', '按自己的计划行动'];
    let opened = null;
    try {
      opened = DnD.roundOpen(game, threadId, { scene, question, options, mode: 'explore' });
    } catch (err) {
      console.error('kickoff round fallback failed', err);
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
      options,
      mode: 'explore',
      ids: opened.participants.map((entry) => entry.id)
    });
    return true;
  }

  // Merge/move fallback: a line can gain pendingArrivals without a round. If
  // the DM only narrates the arrival, open an explore round from that scene so
  // the table is not stranded without an action prompt.
  async function ensureMergedLineRound() {
    const game = APP.game;
    if (!game) return false;
    const threadId = playerViewThreadId(game) || game.state.activeThreadId;
    const thread = DnD.threadById(game, threadId);
    if (!thread || thread.status === 'closed') return false;
    if (DnD.roundForThread(game, threadId)) return false;
    if (thread.round?.battle) return false;
    const arrivals = Array.isArray(thread.pendingArrivals) ? thread.pendingArrivals.slice() : [];
    if (!arrivals.length) return false;
    const humanId = game.activeCharacterId || activeHumanId();
    if (!humanId || !DnD.roundCanAct(game, humanId)) return false;
    if (!DnD.roundParticipantIds(game, thread).length) return false;
    const dmMessages = (game.chat || []).filter((message) => (
      message.role === 'dm' && (message.threadId || 'main') === threadId
    ));
    const lastDm = [...dmMessages].reverse().find((message) => (
      !message.meta?.midTurn
      && !message.meta?.handoff
      && !message.meta?.roundRejectNotice
      && !message.meta?.roundWarnNotice
      && !message.meta?.roundReviewNotice
    )) || dmMessages.at(-1);
    const scene = String(lastDm?.text || '').trim() || `你们在${thread.location || '当前地点'}重新汇合。`;
    const question = '接下来你们各自做什么？说清你要做什么、想做什么、想得到什么。';
    const options = ['先观察周围', '和在场的人交谈', '按自己的计划行动'];
    let opened = null;
    try {
      opened = DnD.roundOpen(game, threadId, { scene, question, options, mode: 'explore' });
    } catch {
      return false;
    }
    DnD.clearThreadArrivals(game, threadId, arrivals);
    renderLive({ forceScroll: true });
    scheduleSave();
    scheduleAiWatchdog(threadId);
    await startRound({
      threadId,
      roundId: opened.id,
      scene,
      question,
      options,
      mode: 'explore',
      ids: opened.participants.map((entry) => entry.id)
    });
    return true;
  }

  function stopGeneration() {
    if (!APP.abort) return;
    APP.abort.abort();
    toast('正在停止…');
  }

  // End-of-turn result handling moved out of 30-turn.js to keep that slice under
  // its line budget. It also enforces the two hard boundaries: a non-battle
  // review must resolve, and a split must end the turn.
  function pushDmTurnResult({ profile, finalText, turnFailed, threadId, headless, limits }) {
    const round = DnD.roundForThread(APP.game, threadId);
    if (!turnFailed && !APP.lastTurnAborted && round?.mode !== 'battle' && round?.phase === 'review'
      && !limits.roundResolved && !limits.roundReviewHandled && !limits.tableTalk && !limits.meta) {
      DnD.pushChat(APP.game, {
        role: 'error',
        threadId,
        text: '审查回合没有结算',
        meta: { includeInHistory: false, retry: true, detail: '审查回合必须调用 round resolve(duration_minutes) 结束；本轮保持未结算，系统会自动重试。' }
      });
      return true;
    }
    if (!turnFailed && !APP.lastTurnAborted && limits.splitTurn) {
      DnD.pushChat(APP.game, { role: 'system', threadId, text: '分线完成；本回合结束，系统将按调度分别推进各线。', meta: { includeInHistory: false } });
      return false;
    }
    if (!turnFailed && !APP.lastTurnAborted && limits.roundOpenedScene) return false;
    if (finalText != null && String(finalText).trim()) {
      DnD.pushChat(APP.game, { role: 'dm', author: 'DM', threadId, text: String(finalText).trim(), meta: { model: profile.model, heartbeat: !!headless, closing: true } });
      return false;
    }
    DnD.pushChat(APP.game, {
      role: 'error',
      threadId,
      text: '工具调用循环达到上限，已停止本回合。',
      meta: { includeInHistory: false, retry: true, detail: 'DM 用完了工具轮次，最后的无工具收尾也没有返回可用叙述。可以直接重试，或到设置 → 游戏提高“工具循环上限”。' }
    });
    return true;
  }

