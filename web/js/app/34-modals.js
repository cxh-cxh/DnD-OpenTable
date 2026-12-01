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
    return `${head}${group.messages.map((message) => messageHtml(APP.game, message)).join('')}`;
  }

  function openHistoryModal() {
    const game = APP.game;
    if (!game) return;
    const groups = groupChatRounds(DnD.visibleChatMessages(game, game.activeCharacterId, playerViewThreadId(game)));
    if (!groups.length) {
      openModal({ title: '历史记录', body: '<p class="muted">还没有可查看的记录。</p>', footer: '<button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>' });
      return;
    }
    const defaultIndex = groups.length > CHAT_RECENT_ROUNDS ? groups.length - CHAT_RECENT_ROUNDS - 1 : groups.length - 1;
    const options = groups.map((group, index) => `<option value="${index}"${index === defaultIndex ? ' selected' : ''}>${esc(group.label)}</option>`).join('');
    openModal({
      title: '历史记录',
      subtitle: `聊天区显示最近 ${CHAT_RECENT_ROUNDS} 轮；这里可以查看全部轮次。`,
      size: 'modal-lg',
      flush: true,
      body: `<div class="history-shell"><div class="history-toolbar"><label for="historyRoundSelect">跳转到 <select id="historyRoundSelect" class="input">${options}</select></label><span class="tiny faint">共 ${groups.length} 段记录</span></div><div class="history-messages" id="historyMessages"></div></div>`,
      footer: '<button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>',
      onMount: (modal) => {
        const select = modal.querySelector('#historyRoundSelect');
        const target = modal.querySelector('#historyMessages');
        const render = (index) => {
          const group = groups[Number(index)] || groups[0];
          target.innerHTML = historyRoundHtml(group);
          target.scrollTop = 0;
        };
        select?.addEventListener('change', () => render(select.value));
        render(defaultIndex);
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

