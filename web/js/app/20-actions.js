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

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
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
    if (SETTINGS_ACTIONS.has(action)) return handleSettingsAction(action, el, event);
    if (CONTENT_ACTIONS.has(action)) return handleContentAction(action, el, event);
    if (PARTY_ACTIONS.has(action)) return handlePartyAction(action, el, event);
    if (ADD_CHARACTER_ACTIONS.has(action)) return handleAddCharacterAction(action, el, event);
    if (GENERIC_ACTIONS.has(action)) return handleGenericAction(action, el, event);
    console.warn('Unknown action', action);
  }

  const GENERIC_ACTIONS = new Set(['modal-close', 'open-settings', 'reveal-spoiler', 'tab', 'copy-message', 'retry-dm', 'kickoff']);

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
        toast('重试当前回合；已经执行过的工具不会回滚');
        await runDMTurn();
        return;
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
    $('#btnScenario')?.addEventListener('click', () => openScenarioScreen());
    $('#btnCharacter')?.addEventListener('click', () => openCharacterScreen());
    $('#btnSave').addEventListener('click', () => openSaveModal());
    $('#btnPlayers').addEventListener('click', () => openPlayersModal());
    $('#btnPlayers2').addEventListener('click', () => openPlayersModal());
    $('#btnBag')?.addEventListener('click', () => openInventoryModal(activeHumanId()));
    $('#btnSend').addEventListener('click', sendHumanMessage);
    $('#btnStop').addEventListener('click', stopGeneration);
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
    input.addEventListener('input', autoResize);
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendHumanMessage();
      }
    });
    document.addEventListener('visibilitychange', () => {
      // A recovery entry is an explicit-save flow: hiding the tab must not
      // silently materialize <id>.json or consume the browser copy.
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
    APP.game.activeCharacterId = charId;
    renderLive({ forceScroll: true });
    await saveGameNow().catch((e) => toast(`保存失败：${e.message}`, 'bad'));
    await runDMTurn();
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
  }

  function stopGeneration() {
    if (!APP.abort) return;
    APP.abort.abort();
    toast('正在停止…');
  }

