  /* ------------------------------------------------------------------ */
  /* Modals                                                             */
  /* ------------------------------------------------------------------ */

  function openModal(options) {
    closeModal(true);
    closeSidebar();
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal ${options.size || ''}" role="dialog" aria-modal="true" aria-label="${attr(options.title)}">
        <div class="modal-head">
          <div>
            <h2 class="modal-title">${esc(options.title)}</h2>
            ${options.subtitle ? `<div class="modal-sub">${esc(options.subtitle)}</div>` : ''}
          </div>
          <button class="icon-btn modal-close" data-action="modal-close" aria-label="关闭">✕</button>
        </div>
        <div class="modal-body ${options.flush ? 'flush' : ''}">${options.body || ''}</div>
        ${options.footer ? `<div class="modal-foot">${options.footer}</div>` : ''}
      </div>`;
    $('#modalRoot').appendChild(backdrop);
    APP.modals.push(backdrop);
    if (options.onMount) {
      try {
        options.onMount(backdrop);
      } catch (e) {
        console.error(e);
      }
    }
    setTimeout(() => {
      const first = backdrop.querySelector('input:not([type=hidden]), textarea, select');
      first?.focus();
    }, 40);
  }

  function closeModal(force) {
    if (APP.scenarioJob?.running) cancelScenarioJob();
    if (!APP.modals.length) return;
    if (force) {
      APP.modals.forEach((m) => m.remove());
      APP.modals = [];
      return;
    }
    const top = APP.modals.pop();
    top?.remove();
  }

  function closeAllModals() {
    closeModal(true);
  }

  function historyRoundDetail(group) {
    const line = String(group.scene?.text || '').split('\n').find((part) => part.trim()) || '';
    const clean = line.replace(/\*\*/g, '').trim().replace(/[。；;]+$/, '');
    return clean.length > 28 ? `${clean.slice(0, 28)}…` : clean;
  }

  function historyRoundHtml(group) {
    const detail = historyRoundDetail(group);
    const head = `<div class="history-round-title">${esc(group.label)}${detail ? `<span class="tiny faint"> · ${esc(detail)}</span>` : ''}</div>`;
    return `${head}${group.messages.map((message) => messageHtml(APP.game, message, { historical: true })).join('')}`;
  }

  function historyThreadLabel(thread, currentThreadId) {
    const name = String(thread?.name || thread?.id || '未命名线');
    const location = String(thread?.location || '').trim();
    const where = location ? ` · ${location}` : '';
    const suffix = thread?.id === currentThreadId
      ? '（当前）'
      : thread?.status === 'closed'
        ? (thread?.mergedInto ? '（已汇合）' : '（已结束）')
        : '';
    return `${name}${where}${suffix}`;
  }

  function historyModalModel(game, characterId, currentThreadId, recentRounds = CHAT_RECENT_ROUNDS) {
    const entries = DnD.playerHistoryThreads(game, characterId, currentThreadId);
    const threads = entries.map((entry) => {
      const groups = groupChatRounds(entry.messages);
      const current = entry.thread.id === currentThreadId;
      const defaultRound = current && groups.length > recentRounds
        ? groups.length - recentRounds - 1
        : Math.max(0, groups.length - 1);
      return {
        thread: entry.thread,
        messages: entry.messages,
        label: historyThreadLabel(entry.thread, currentThreadId),
        groups,
        defaultRound
      };
    });
    const current = threads.find((entry) => entry.thread.id === currentThreadId);
    return {
      currentThreadId,
      defaultThreadId: (current || threads[0])?.thread.id || '',
      threads
    };
  }

  function openHistoryModal() {
    const game = APP.game;
    if (!game) return;
    const currentThreadId = playerViewThreadId(game);
    const model = historyModalModel(game, game.activeCharacterId, currentThreadId);
    if (!model.threads.length) {
      openModal({ title: '历史记录', body: '<p class="muted">还没有可查看的记录。</p>', footer: '<button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>' });
      return;
    }
    const byId = new Map(model.threads.map((entry) => [entry.thread.id, entry]));
    const defaultEntry = byId.get(model.defaultThreadId) || model.threads[0];
    const threadOptions = model.threads
      .map((entry) => `<option value="${attr(entry.thread.id)}"${entry === defaultEntry ? ' selected' : ''}>${esc(entry.label)}</option>`)
      .join('');
    openModal({
      title: '历史记录',
      subtitle: '聊天区只显示当前线最近 3 轮；这里可以查看你亲历的各线记录。',
      size: 'modal-lg',
      flush: true,
      body: `<div class="history-shell">
        <div class="history-toolbar">
          <label for="historyThreadSelect">线 <select id="historyThreadSelect" class="input">${threadOptions}</select></label>
          <label for="historyRoundSelect">跳转到 <select id="historyRoundSelect" class="input"></select></label>
          <span class="tiny faint" id="historyCount"></span>
        </div>
        <div class="history-thread-title" id="historyThreadTitle"></div>
        <div class="history-messages" id="historyMessages"></div>
      </div>`,
      footer: '<button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>',
      onMount: (modal) => {
        const threadSelect = modal.querySelector('#historyThreadSelect');
        const roundSelect = modal.querySelector('#historyRoundSelect');
        const title = modal.querySelector('#historyThreadTitle');
        const count = modal.querySelector('#historyCount');
        const target = modal.querySelector('#historyMessages');

        const renderThread = (threadId) => {
          const entry = byId.get(threadId) || defaultEntry;
          title.textContent = entry.label;
          count.textContent = `共 ${entry.groups.length} 段记录`;
          roundSelect.innerHTML = entry.groups
            .map((group, index) => `<option value="${index}"${index === entry.defaultRound ? ' selected' : ''}>${esc(group.label)}</option>`)
            .join('');
          const renderRound = (index) => {
            const group = entry.groups[Number(index)] || entry.groups[0];
            target.innerHTML = group ? historyRoundHtml(group) : '';
            target.scrollTop = 0;
          };
          roundSelect.onchange = () => renderRound(roundSelect.value);
          renderRound(entry.defaultRound);
        };

        threadSelect.onchange = () => renderThread(threadSelect.value);
        renderThread(defaultEntry.thread.id);
      }
    });
  }

  function refreshScenarioAfterModalClose() {
    if (APP.modals.length) return;
    if (APP.scenarioScreenOpen) renderScenarioScreen();
    else if (APP.characterScreenOpen) renderCharacterScreen();
    else if (APP.adaptScreenOpen) renderAdaptationScreen();
    else if (APP.game) renderAll();
  }

  function switchTab(el) {
    const modal = el.closest('.modal');
    if (!modal) return;
    const tab = el.dataset.tab;
    modal.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
    modal.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === tab));
  }

