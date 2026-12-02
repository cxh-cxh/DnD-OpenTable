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

