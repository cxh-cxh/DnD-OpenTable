  /* ------------------------------------------------------------------ */
  /* Content browser / logs / notes                                     */
  /* ------------------------------------------------------------------ */

  function openContentModal(initialPath) {
    const entries = DnD.contentIndex(contentForGame(APP.game));
    if (!entries.length) {
      openModal({ title: '内容库', body: '<div class="empty">这个构建没有嵌入内容。运行 node tools/sync.mjs 同步规则与冒险。</div>' });
      return;
    }
    openModal({
      title: '内容库',
      subtitle: '规则、冒险、DM 秘密、随机表、玩家规则。DM 文件含剧透。',
      size: 'modal-xl',
      flush: true,
      body: `
        <div class="content-layout">
          <div class="content-list" id="contentList"></div>
          <div class="content-preview" id="contentPreview"></div>
        </div>`,
      footer: `<span class="tiny faint">内容同步自上游 DnD 工程；web 版不修改原版。</span><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>`,
      onMount: () => {
        renderContentList('');
        showContentPath(initialPath || entries[0].path);
      }
    });
  }

  function renderContentList(filter) {
    const list = $('#contentList');
    if (!list) return;
    const q = String(filter || '').toLowerCase();
    const entries = DnD.contentIndex(contentForGame(APP.game)).filter((e) => !q || e.path.toLowerCase().includes(q) || (e.heading || '').toLowerCase().includes(q));
    list.innerHTML = `
      <input class="input content-search" id="contentFilter" placeholder="过滤路径/标题…" value="${attr(filter || '')}">
      ${entries.map((e) => `<button class="content-item ${APP.contentSelected === e.path ? 'active' : ''}" data-action="content-open" data-path="${attr(e.path)}" title="${attr(e.path)}">${esc(e.path)}</button>`).join('')}
    `;
    const input = $('#contentFilter');
    if (input) {
      input.addEventListener('input', () => renderContentList(input.value));
      if (q) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
  }

  function showContentPath(path) {
    if (!path) return;
    APP.contentSelected = path;
    const body = contentForGame(APP.game).files[path];
    const preview = $('#contentPreview');
    if (!preview) return;
    if (body == null) {
      preview.innerHTML = '<div class="empty">文件不存在。</div>';
      return;
    }
    $$('.content-item').forEach((el) => el.classList.toggle('active', el.dataset.path === path));
    const spoiler = path.startsWith('dm/') || path.startsWith('players/memory/') || path === 'players/README.md';
    const ext = path.split('.').pop().toLowerCase();
    const content = ['.md', '.markdown'].includes(ext) ? DnD.renderMarkdown(body) : `<pre class="code"><code>${esc(body)}</code></pre>`;
    preview.innerHTML = `
      ${spoiler ? `<div class="spoiler-banner">⚠ 这是 DM / 剧透文件（${esc(path)}）。玩家不应在正常游戏中阅读。<button class="btn btn-xs" type="button" data-action="reveal-spoiler">显示剧透</button></div>` : ''}
      <div class="tiny faint mono" style="margin-bottom:10px">${esc(path)} · ${DnD.formatBytes(body.length)}</div>
      <div class="${spoiler ? 'spoiler-hidden' : ''}">${content}</div>
    `;
  }

  function openWorldModal(initialPath) {
    if (!APP.game) return;
    const entries = DnD.worldIndex(APP.game, { publicOnly: true, threadId: playerViewThreadId(APP.game) });
    if (!entries.length) {
      openModal({ title: '世界资料', body: '<div class="empty">还没有可查看的世界资料。</div>' });
      return;
    }
    openModal({
      title: '世界资料',
      subtitle: '战役笔记、世界卡片和手札。DM 私有世界文件不会在这里显示。',
      size: 'modal-xl',
      flush: true,
      body: `
        <div class="content-layout">
          <div class="content-list" id="worldList"></div>
          <div class="content-preview" id="worldPreview"></div>
        </div>`,
      footer: `<span class="tiny faint">只读；编辑由 DM 工具完成。</span><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>`,
      onMount: () => {
        renderWorldList('');
        showWorldPath(initialPath || entries[0].path);
      }
    });
  }

  function renderWorldList(filter) {
    const list = $('#worldList');
    if (!list) return;
    const q = String(filter || '').toLowerCase();
    const entries = DnD.worldIndex(APP.game, { publicOnly: true, threadId: playerViewThreadId(APP.game) }).filter((e) => !q
      || e.path.toLowerCase().includes(q)
      || String(e.title || '').toLowerCase().includes(q)
      || String(e.summary || '').toLowerCase().includes(q));
    list.innerHTML = `
      <input class="input content-search" id="worldFilter" placeholder="过滤路径/标题…" value="${attr(filter || '')}">
      ${entries.map((e) => `<button class="content-item ${APP.worldSelected === e.path ? 'active' : ''}" data-action="world-open" data-path="${attr(e.path)}" title="${attr(e.path)}">${esc(e.path)}${e.title ? `<span class="tiny faint"> — ${esc(e.title)}</span>` : ''}</button>`).join('')}
    `;
    const input = $('#worldFilter');
    if (input) {
      input.addEventListener('input', () => renderWorldList(input.value));
      if (q) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
  }

  function showWorldPath(path) {
    if (!path) return;
    APP.worldSelected = path;
    const preview = $('#worldPreview');
    if (!preview) return;
    let result;
    try {
      result = DnD.worldRead(APP.game, { path, mode: 'full', publicOnly: true, threadId: playerViewThreadId(APP.game) });
    } catch {
      preview.innerHTML = '<div class="empty">文件不存在或不可见。</div>';
      return;
    }
    $$('.content-item').forEach((el) => el.classList.toggle('active', el.dataset.path === path));
    preview.innerHTML = `
      <div class="tiny faint mono" style="margin-bottom:10px">${esc(path)} · rev ${result.rev}</div>
      <div>${DnD.renderMarkdown(result.text)}</div>
    `;
  }


  function openRollsModal() {
    const game = APP.game;
    if (!game) return;
    const visibleRolls = game.rolls.filter((record) => !record.secret);
    const rows = [...visibleRolls].reverse().slice(0, 300).map((r) => {
      const totals = r.results.map((x) => x.total).join(', ');
      const tags = r.results.some((x) => x.nat20) ? 'NAT20' : r.results.some((x) => x.nat1) ? 'NAT1' : '';
      return `<tr><td class="mono tiny">${esc(DnD.formatDate(r.ts))}</td><td>${esc(r.reason || '')}</td><td class="mono">${esc(r.expression)}${r.mode ? ` <span class="faint">${esc(r.mode)}</span>` : ''}</td><td class="mono">${esc(totals)} ${tags ? `<span class="roll-tag ${tags === 'NAT20' ? 'nat20' : 'nat1'}">${tags}</span>` : ''}</td></tr>`;
    }).join('');
    openModal({
      title: '骰子记录',
      subtitle: `${visibleRolls.length} 次公开掷骰 · 幕后判定不显示`,
      size: 'modal-xl',
      body: `
        <div class="table-wrap"><table class="content-table"><thead><tr><th>时间</th><th>用途</th><th>表达式</th><th>结果</th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="empty">还没有掷骰。</td></tr>'}</tbody></table></div>
        <div class="hint mt-12">公开掷骰可以导出为 rolls.jsonl，格式与原版 <span class="mono">tools/dice.mjs</span> 一致。只显示最近 300 条；幕后判定不会出现在这里或导出中。</div>
      `,
      footer: `<button class="btn" type="button" data-action="export-rolls">导出 rolls.jsonl</button><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>`
    });
  }

  function openSessionModal() {
    if (!APP.game) return;
    const sessions = APP.game.sessions.slice().sort((a, b) => b.number - a.number);
    const html = sessions.map((s) => `
      <details ${s.number === APP.game.state.session.number ? 'open' : ''}>
        <summary>Session ${s.number} — ${esc(s.title)}</summary>
        <div class="mt-12">${DnD.renderMarkdown(s.content)}</div>
      </details>`).join('');
    openModal({
      title: 'Session 日志',
      subtitle: `当前 S${APP.game.state.session.number} — ${APP.game.state.session.title}`,
      size: 'modal-lg',
      body: html || '<div class="empty">还没有日志。</div>',
      footer: `<button class="btn" type="button" data-action="export-md">导出 Markdown</button><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>`
    });
  }

  function openNotesModal() {
    if (!APP.game) return;
    const file = DnD.worldFileByPath(APP.game, 'world/notes/campaign.md');
    const publicFile = file && DnD.worldPublicFile(file)
      && (file.scope === 'global' || file.threadId === playerViewThreadId(APP.game));
    const notes = publicFile ? file.body : (file ? '' : APP.game.campaignNotes || '');
    openModal({
      title: '战役长期笔记',
      subtitle: '玩家可见的桌上约定、已确立事实、未解悬念。',
      size: 'modal-lg',
      body: notes ? `<div>${DnD.renderMarkdown(notes)}</div>` : '<div class="empty">这场战役还没有长期笔记。导入原版存档时，000-campaign-notes.md 会出现在这里。</div>'
    });
  }

  function openNpcsModal() {
    if (!APP.game) return;
    const npcs = APP.game.state.npcs || [];
    const thread = DnD.activeThread(APP.game);
    const html = npcs.length
      ? npcs.map((n) => {
          const away = n.inScene && n.threadId && thread && n.threadId !== thread.id;
          if (away) {
            return `<div class="backup-row npc away" aria-disabled="true"><span class="npc-name">${esc(n.name)}</span><span class="spacer"></span><span class="tiny faint">不在当前线</span></div>`;
          }
          return `<div class="backup-row"><span class="npc-name">${esc(n.name)}</span><span class="attitude ${attitudeClass(n.attitude)}">${esc(n.attitude || 'neutral')}</span><span class="spacer"></span><span class="tiny muted">${esc(n.location || '')}</span>${n.publicNotes ? `<div class="tiny faint" style="flex-basis:100%">${esc(n.publicNotes)}</div>` : ''}</div>`;
        }).join('')
      : '<div class="empty">还没有 NPC 记录。</div>';
    openModal({ title: 'NPC 记录', size: 'modal-lg', body: `<div class="backup-list">${html}</div>` });
  }

  function questStageListHtml(q) {
    const stages = q.stages || [];
    if (!stages.length) {
      return q.objective ? `<div class="section-sub">${esc(q.objective)}</div>` : '';
    }
    return `<div class="quest-stage-list">${stages.map((stage, index) => `
      <div class="quest-stage ${esc(stage.status)}">
        <span class="quest-mark">${questStageMark(stage.status)}</span>
        <span class="quest-stage-text"><strong>${index + 1}.</strong> ${esc(stage.text)}</span>
      </div>`).join('')}</div>`;
  }

  function questCardHtml(q, focusId) {
    const progress = DnD.questProgress(q);
    const stages = q.stages || [];
    const giver = q.giver ? `委托人：${esc(q.giver)}` : '';
    const reward = q.reward ? `奖励：${esc(q.reward)}` : '';
    const meta = [giver, reward].filter(Boolean).join(' · ');
    const showObjective = q.objective && stages.length > 0
      && !(stages.length === 1 && stages[0].text === q.objective);
    return `
      <div class="quest-card ${esc(q.status)} ${questCategoryClass(q.category)}${q.id === focusId ? ' focus' : ''}" data-quest-card="${attr(q.id)}">
        <div class="profile-title"><h3>${esc(q.title)}</h3>${questCategoryBadge(q.category)}${questStatusBadge(q.status)}${q.source === 'player' ? '<span class="badge">玩家记录</span>' : ''}</div>
        ${meta ? `<div class="quest-meta">${meta}</div>` : ''}
        ${showObjective ? `<div class="section-sub">${esc(q.objective)}</div>` : ''}
        ${questStageListHtml(q)}
        ${progress.total ? `<div class="quest-progress-line"><div class="quest-bar"><i style="width:${progress.percent}%"></i></div><span>${progress.done}/${progress.total}${progress.failed ? ` · 失败 ${progress.failed}` : ''}</span></div>` : ''}
        ${q.status === 'offered' ? `
          <div class="quest-event-hint">选择接受/拒绝只会填入回复，不会自动发送。</div>
          <div class="quest-actions">
            <button class="btn btn-primary btn-sm" data-action="quest-offer-fill" data-quest-id="${attr(q.id)}" data-accept="true" title="填入接受回复，不自动发送">接受</button>
            <button class="btn btn-ghost btn-sm" data-action="quest-offer-fill" data-quest-id="${attr(q.id)}" data-accept="false" title="填入拒绝回复，不自动发送">拒绝</button>
          </div>` : ''}
      </div>`;
  }

  function openQuestsModal(tab = 'active', focusId = '') {
    if (!APP.game) return;
    const log = DnD.playerQuestLog(APP.game, activeHumanId(), playerViewThreadId(APP.game));
    const current = ['active', 'offered', 'archive'].includes(tab) ? tab : 'active';
    const items = current === 'archive' ? log.archived : current === 'offered' ? log.offered : log.active;
    const tabs = `
      <div class="quest-tabs">
        <button class="btn btn-sm ${current === 'active' ? 'btn-primary' : 'btn-ghost'}" data-action="quest-tab" data-tab="active">进行中 ${log.active.length}</button>
        ${log.offered.length ? `<button class="btn btn-sm ${current === 'offered' ? 'btn-primary' : 'btn-ghost'}" data-action="quest-tab" data-tab="offered">待决定 ${log.offered.length}</button>` : ''}
        <button class="btn btn-sm ${current === 'archive' ? 'btn-primary' : 'btn-ghost'}" data-action="quest-tab" data-tab="archive">已归档 ${log.archived.length}</button>
      </div>`;
    const groups = [
      { key: 'main', label: '主线任务', items: items.filter((q) => (q.category || 'main') !== 'side') },
      { key: 'side', label: '支线任务', items: items.filter((q) => q.category === 'side') }
    ].filter((group) => group.items.length);
    const body = items.length
      ? groups.map((group) => `<div class="quest-group-label ${group.key}">${group.label} · ${group.items.length}</div><div class="quest-cards">${group.items.map((q) => questCardHtml(q, focusId)).join('')}</div>`).join('')
      : `<div class="empty">${current === 'archive' ? '还没有已归档的任务。' : current === 'offered' ? '没有等待决定的任务。' : '没有进行中的任务。'}</div>`;
    openModal({
      title: '任务',
      subtitle: current === 'archive' ? '已完成 / 已失败 / 已拒绝的主线与支线任务' : current === 'offered' ? '等待玩家决定接/不接的任务' : '主线目标、支线委托与阶段进度',
      size: 'modal-lg',
      body: tabs + body,
      footer: '<div class="tiny faint">主线任务推进剧本核心剧情；支线任务来自 NPC 委托。已归档任务不会出现在侧栏；DM 备注不会显示在这里。</div>',
      onMount: (backdrop) => {
        if (!focusId) return;
        const card = [...backdrop.querySelectorAll('[data-quest-card]')]
          .find((node) => node.dataset.questCard === focusId);
        card?.scrollIntoView({ block: 'center' });
      }
    });
  }

  function openAboutModal() {
    openSettingsModal('about');
  }


  const CONTENT_ACTIONS = new Set(['open-content', 'open-world', 'world-open', 'open-rolls', 'open-session', 'open-notes', 'open-npcs', 'open-quests', 'quest-tab', 'quest-offer-fill', 'contact-quest-fill', 'content-open']);

  async function handleContentAction(action, el, event) {
    switch (action) {
      case 'open-content':
        openContentModal(el.dataset.path || '');
        return;
      case 'open-world':
        openWorldModal(el.dataset.path || '');
        return;
      case 'world-open':
        showWorldPath(el.dataset.path || '');
        return;
      case 'open-rolls':
        openRollsModal();
        return;
      case 'open-session':
        openSessionModal();
        return;
      case 'open-notes':
        openNotesModal();
        return;
      case 'open-npcs':
        openNpcsModal();
        return;
      case 'open-quests':
        openQuestsModal(el.dataset.tab || 'active', el.dataset.questId || '');
        return;
      case 'quest-tab':
        openQuestsModal(el.dataset.tab || 'active', el.dataset.questId || '');
        return;
      case 'quest-offer-fill':
        fillQuestOfferResponse(el.dataset.questId || '', el.dataset.accept === 'true');
        return;
      case 'contact-quest-fill':
        fillContactQuestResponse(el.dataset.dispatchId || '', el.dataset.accept === 'true');
        return;
      case 'content-open':
        showContentPath(el.dataset.path || '');
        return;
    }
  }
