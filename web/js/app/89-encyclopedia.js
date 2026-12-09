  /* ------------------------------------------------------------------ */
  /* Encyclopedia browser                                              */
  /* ------------------------------------------------------------------ */

  APP.encyclopediaQuery = APP.encyclopediaQuery || '';
  APP.encyclopediaCategory = APP.encyclopediaCategory || '';
  APP.encyclopediaSelected = APP.encyclopediaSelected || '';

  function openEncyclopediaModal(focusId = '') {
    if (!APP.game) return;
    const entries = DnD.encyclopediaEntries(APP.game);
    if (!entries.length) {
      openModal({
        title: '百科全书',
        body: '<div class="empty">还没有百科条目。DM 在遇到新的地区、组织、宗教或习俗时会补充。</div>'
      });
      return;
    }
    if (focusId) {
      APP.encyclopediaQuery = '';
      APP.encyclopediaCategory = '';
      APP.encyclopediaSelected = focusId;
    }
    openModal({
      title: '百科全书',
      subtitle: '战役中已经解释过的地点、组织、宗教与习俗。',
      size: 'modal-xl',
      flush: true,
      body: `
        <div class="content-layout">
          <div class="content-list" id="encyclopediaList"></div>
          <div class="content-preview" id="encyclopediaPreview"></div>
        </div>`,
      footer: '<span class="tiny faint">百科只收录公开、静态的世界知识，不参与剧情推进；秘密与未揭示内容不会显示在这里。</span><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>',
      onMount: () => {
        renderEncyclopediaList(APP.encyclopediaQuery || '');
        showEncyclopediaEntry(focusId || APP.encyclopediaSelected || entries[0].id);
      }
    });
  }

  function renderEncyclopediaList(filter) {
    const list = $('#encyclopediaList');
    if (!list) return;
    const q = String(filter == null ? APP.encyclopediaQuery || '' : filter);
    APP.encyclopediaQuery = q;
    const all = DnD.encyclopediaEntries(APP.game);
    const counts = {};
    for (const entry of all) counts[entry.category] = (counts[entry.category] || 0) + 1;
    const chips = [
      `<button class="encyclopedia-filter${APP.encyclopediaCategory ? '' : ' active'}" type="button" data-action="encyclopedia-category" data-category="">全部 · ${all.length}</button>`,
      ...DnD.ENCYCLOPEDIA_CATEGORIES.filter((category) => counts[category]).map((category) => (
        `<button class="encyclopedia-filter${APP.encyclopediaCategory === category ? ' active' : ''}" type="button" data-action="encyclopedia-category" data-category="${attr(category)}">${esc(category)} · ${counts[category]}</button>`
      ))
    ].join('');
    const results = DnD.encyclopediaSearch(APP.game, {
      query: q,
      category: APP.encyclopediaCategory || '',
      limit: 500
    });
    list.innerHTML = `
      <input class="input content-search" id="encyclopediaFilter" placeholder="搜索概念、别名或描述…" value="${attr(q)}">
      <div class="encyclopedia-filters">${chips}</div>
      ${results.length
        ? results.map((entry) => `
          <button class="content-item${APP.encyclopediaSelected === entry.id ? ' active' : ''}" data-action="encyclopedia-open" data-entry-id="${attr(entry.id)}">
            <span class="encyclopedia-term">${esc(entry.term)}</span><span class="tiny faint">${esc(entry.category)}</span>
          </button>`).join('')
        : '<div class="empty">没有找到匹配的条目。</div>'}`;
    const input = $('#encyclopediaFilter');
    if (input) {
      input.addEventListener('input', (event) => {
        if (event.isComposing) return;
        APP.encyclopediaQuery = input.value;
        renderEncyclopediaList(input.value);
        const next = $('#encyclopediaFilter');
        if (next) {
          next.focus();
          next.setSelectionRange(next.value.length, next.value.length);
        }
      });
      if (q) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
    if (!results.some((entry) => entry.id === APP.encyclopediaSelected)) {
      APP.encyclopediaSelected = results[0]?.id || '';
    }
    if (APP.encyclopediaSelected) showEncyclopediaEntry(APP.encyclopediaSelected);
    else {
      const preview = $('#encyclopediaPreview');
      if (preview) preview.innerHTML = '<div class="empty">没有找到匹配的条目。</div>';
    }
  }

  function showEncyclopediaEntry(id) {
    const entries = DnD.encyclopediaEntries(APP.game);
    const entry = entries.find((candidate) => candidate.id === id) || entries[0];
    const preview = $('#encyclopediaPreview');
    if (!preview) return;
    if (!entry) {
      preview.innerHTML = '<div class="empty">没有找到匹配的条目。</div>';
      return;
    }
    APP.encyclopediaSelected = entry.id;
    $$('#encyclopediaList .content-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.entryId === entry.id);
    });
    const aliases = entry.aliases?.length
      ? `<div class="encyclopedia-aliases">又称：${entry.aliases.map((alias) => esc(alias)).join('、')}</div>`
      : '';
    preview.innerHTML = `
      <div class="profile-title"><h3>${esc(entry.term)}</h3><span class="badge">${esc(entry.category)}</span></div>
      ${aliases}
      <div class="encyclopedia-body">${DnD.renderMarkdown(entry.description)}</div>`;
  }

  function encyclopediaMessageHtml(m) {
    const term = m.meta?.term || m.text;
    const category = String(m.meta?.category || '').trim();
    return `
      <div class="msg msg-encyclopedia" data-msg-id="${attr(m.id)}">
        <div class="inv-notice encyclopedia-notice">
          <span class="inv-notice-icon" aria-hidden="true">📖</span>
          <span class="inv-notice-text">百科全书已添加条目：<button class="link-btn" type="button" data-action="encyclopedia-open" data-entry-id="${attr(m.meta?.entryId || '')}">${esc(term)}</button>${category ? `<span class="encyclopedia-badge">${esc(category)}</span>` : ''}</span>
        </div>
      </div>`;
  }

  const ENCYCLOPEDIA_ACTIONS = new Set(['open-encyclopedia', 'encyclopedia-open', 'encyclopedia-category']);

  async function handleEncyclopediaAction(action, el, event) {
    switch (action) {
      case 'open-encyclopedia':
        openEncyclopediaModal(el.dataset.entryId || '');
        return;
      case 'encyclopedia-open':
        if ($('#encyclopediaList')) showEncyclopediaEntry(el.dataset.entryId || '');
        else openEncyclopediaModal(el.dataset.entryId || '');
        return;
      case 'encyclopedia-category':
        APP.encyclopediaCategory = el.dataset.category || '';
        renderEncyclopediaList(APP.encyclopediaQuery || '');
        return;
    }
  }
