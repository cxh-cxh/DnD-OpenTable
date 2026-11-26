  /* ------------------------------------------------------------------ */
  /* Scenario authoring workflow                                        */
  /* ------------------------------------------------------------------ */

  // The workflow state lives here instead of 00-base.js because that slice is
  // a WIP file. These fields survive a slice reload and are the only UI state
  // the staged builder adds to APP.
  APP.scenarioWorkflow = APP.scenarioWorkflow || null;
  APP.scenarioWorkflowJob = APP.scenarioWorkflowJob || null;
  APP.scenarioWorkflowStage = APP.scenarioWorkflowStage || 'outline';
  APP.scenarioWorkflowStore = APP.scenarioWorkflowStore || null;
  APP.scenarioWorkflowAutoRun = APP.scenarioWorkflowAutoRun === true;
  APP.scenarioWorkflowSummaryMode = APP.scenarioWorkflowSummaryMode || 'player';
  APP.scenarioWorkflowNotice = APP.scenarioWorkflowNotice || null;
  APP.scenarioWorkflowLastLog = APP.scenarioWorkflowLastLog || [];

  // Escape must close the workflow, not the scenario library behind it. Capture
  // phase runs before 20-actions.js, so stopPropagation prevents the hidden
  // library's Escape handler from firing as well. A modal still gets priority.
  document.addEventListener('keydown', workflowDocumentKeydown, true);

  const WORKFLOW_STAGES = DnD.ScenarioWorkflow.STAGES.slice();
  const WORKFLOW_STAGE_LABELS = DnD.ScenarioWorkflow.STAGE_LABELS;
  const WORKFLOW_CHAT_LIMIT = DnD.ScenarioWorkflow.MAX_CHAT_PER_STAGE || 40;
  const WORKFLOW_VERSION_LIMIT = DnD.ScenarioWorkflow.MAX_VERSIONS_PER_STAGE || 10;
  const WORKFLOW_LOG_LIMIT = 60;
  const WORKFLOW_STATUS_LABELS = {
    pending: '待生成',
    draft: '草稿',
    ready: '待确认',
    approved: '已确认',
    stale: '需重做',
    error: '失败'
  };
  const WORKFLOW_NEXT_STAGE = {
    outline: 'world',
    world: 'details',
    details: 'stats',
    stats: 'review',
    review: ''
  };
  const WORKFLOW_TOOL_LABELS = {
    scenario_read: '读取草稿',
    scenario_search: '搜索草稿',
    scenario_write_outline: '写入大纲',
    scenario_upsert_world: '写入世界',
    scenario_update_seed: '更新种子',
    scenario_upsert_events: '写入事件',
    scenario_write_file: '写入文件',
    scenario_update_detail: '更新细节',
    scenario_set_stats: '写入数值',
    scenario_delete: '删除记录',
    scenario_finish: '校验并完成'
  };
  const WORKFLOW_AUTO_FEEDBACK = '请按校验问题重做本阶段';

  function workflowStore() {
    if (!APP.scenarioWorkflowStore) {
      APP.scenarioWorkflowStore = DnD.ScenarioWorkflow.createDraftStore();
    }
    return APP.scenarioWorkflowStore;
  }

  // The workflow screen is created here, not in index.html, so the HTML shell
  // stays untouched. It is a sibling of the other fixed screens.
  function workflowScreen() {
    let screen = $('#scenarioWorkflowScreen');
    if (screen) return screen;
    screen = document.createElement('div');
    screen.id = 'scenarioWorkflowScreen';
    screen.className = 'scenario-screen hidden';
    screen.setAttribute('aria-label', '分阶段创作');
    screen.addEventListener('keydown', workflowScreenKeydown);
    document.body.appendChild(screen);
    return screen;
  }

  function workflowScreenKeydown(event) {
    if (!event || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
    if (event.target?.id !== 'scenarioWorkflowInput') return;
    event.preventDefault();
    reviseScenarioWorkflow();
  }

  function workflowDocumentKeydown(event) {
    if (!event || event.key !== 'Escape') return;
    const screen = $('#scenarioWorkflowScreen');
    if (!screen || screen.classList.contains('hidden')) return;
    if (APP.modals.length) return;
    event.preventDefault();
    event.stopPropagation();
    closeScenarioWorkflow();
  }

  function workflowStageIndex(stage) {
    return WORKFLOW_STAGES.indexOf(stage);
  }

  function workflowNormalizeStage(stage) {
    return WORKFLOW_STAGES.includes(stage) ? stage : WORKFLOW_STAGES[0];
  }

  function workflowCurrentStage(draft) {
    const candidate = APP.scenarioWorkflowStage || (draft && draft.currentStage);
    return workflowNormalizeStage(candidate);
  }

  function workflowNextStage(stage) {
    return WORKFLOW_NEXT_STAGE[workflowNormalizeStage(stage)] || '';
  }

  function workflowStageLabel(stage) {
    return WORKFLOW_STAGE_LABELS[stage] || stage;
  }

  function workflowStatusLabel(status) {
    return WORKFLOW_STATUS_LABELS[status] || '待生成';
  }

  function workflowStageEntry(draft, stage) {
    if (!draft.stages || typeof draft.stages !== 'object') draft.stages = {};
    if (!draft.stages[stage]) draft.stages[stage] = { status: 'pending', data: null, validation: null, updatedAt: '' };
    return draft.stages[stage];
  }

  function workflowChat(draft, stage) {
    if (!draft.chat || typeof draft.chat !== 'object') draft.chat = {};
    if (!Array.isArray(draft.chat[stage])) draft.chat[stage] = [];
    return draft.chat[stage];
  }

  function workflowVersions(draft, stage) {
    if (!draft.versions || typeof draft.versions !== 'object') draft.versions = {};
    if (!Array.isArray(draft.versions[stage])) draft.versions[stage] = [];
    return draft.versions[stage];
  }

  function trimWorkflowChat(draft, stage) {
    const chat = workflowChat(draft, stage);
    if (chat.length > WORKFLOW_CHAT_LIMIT) draft.chat[stage] = chat.slice(-WORKFLOW_CHAT_LIMIT);
  }

  function workflowDraftTitle(draft) {
    const outline = draft?.stages?.outline?.data;
    const raw = draft?.brief?.title || outline?.meta?.title || draft?.brief?.premise || '未命名剧本';
    return DnD.oneLine(raw, 80) || '未命名剧本';
  }

  function workflowTimeLabel(iso) {
    const d = new Date(iso || '');
    if (Number.isNaN(d.getTime())) return '';
    return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function workflowValidationFor(draft, stage) {
    const entry = workflowStageEntry(draft, stage);
    if (entry.validation && !entry.validation.local) return entry.validation;
    if (!entry.data && stage !== 'review') return null;
    try {
      return DnD.ScenarioWorkflow.validateStage(draft, stage);
    } catch {
      return null;
    }
  }

  function workflowCoverageHtml(coverage) {
    const labels = {
      sessions: 'Session',
      npcs: 'NPC',
      locations: '地点',
      events: '事件',
      quests: '任务',
      factions: '派系',
      arcs: '故事线',
      sessionPlan: 'Session 数值'
    };
    const items = [];
    for (const [key, value] of Object.entries(coverage || {})) {
      if (typeof value === 'number') items.push(`${labels[key] || key} ${value}`);
    }
    return items.length
      ? `<div class="scenario-workflow-coverage">${items.map((item) => `<span>${esc(item)}</span>`).join('')}</div>`
      : '';
  }

  function workflowValidationHtml(validation) {
    if (!validation) return '';
    const problems = Array.isArray(validation.problems) ? validation.problems : [];
    const warnings = Array.isArray(validation.warnings) ? validation.warnings : [];
    return `
      ${problems.length ? `<div class="notice bad"><b>校验问题</b>${problems.map((p) => `<div>· ${esc(p)}</div>`).join('')}</div>` : ''}
      ${warnings.length ? `<div class="notice"><b>提醒</b>${warnings.map((w) => `<div>· ${esc(w)}</div>`).join('')}</div>` : ''}
      ${workflowCoverageHtml(validation.coverage)}`;
  }

  function workflowBadgeHtml(status) {
    const kind = status === 'ready' ? 'badge-ai'
      : status === 'approved' ? 'badge-human'
        : status === 'error' ? 'badge-danger'
          : status === 'stale' ? 'badge-ai'
            : '';
    return `<span class="badge${kind ? ` ${kind}` : ''}">${esc(workflowStatusLabel(status))}</span>`;
  }

  function workflowMetaBadges(meta) {
    const level = meta.level || {};
    const items = [
      level.min > 0 && level.max > 0 ? `Lv ${level.min}–${level.max}` : '等级未标注',
      meta.players ? `${meta.players} 人` : '',
      meta.sessions ? `${meta.sessions} 场` : '',
      meta.language || ''
    ].filter(Boolean);
    return items.map((item) => `<span class="badge">${esc(item)}</span>`).join('');
  }

  function workflowSessionEvents(outline, sessionId) {
    return (outline.events || []).filter((event) => event.sessionId === sessionId);
  }

  function workflowSessionTimelineHtml(outline) {
    const sessions = outline.sessions || [];
    if (!sessions.length) return '<div class="empty">还没有 session。</div>';
    const questTitle = new Map((outline.quests || []).map((q) => [q.id, q.title]));
    return sessions.map((session) => {
      const events = workflowSessionEvents(outline, session.id);
      const quests = (session.questIds || []).map((id) => questTitle.get(id)).filter(Boolean);
      return `
        <div class="scenario-workflow-session">
          <div class="scenario-workflow-session-head">
            <b>${esc(session.number)}. ${esc(session.title)}</b>
            ${quests.length ? `<span class="tiny faint">${esc(quests.join(' · '))}</span>` : ''}
          </div>
          ${session.summary ? `<p>${esc(session.summary)}</p>` : ''}
          ${events.length
            ? `<div class="scenario-workflow-event-list">${events.map((event) => `<div class="scenario-workflow-event"><span class="badge">${esc(event.kind || '事件')}</span><span>${esc(event.label)}</span></div>`).join('')}</div>`
            : '<div class="tiny faint">本场还没有关键事件。</div>'}
        </div>`;
    }).join('');
  }

  function workflowCardListHtml(items, render) {
    if (!items.length) return '<div class="empty">还没有内容。</div>';
    return `<div class="scenario-workflow-grid">${items.map(render).join('')}</div>`;
  }

  function workflowNpcCardsHtml(outline) {
    const locationTitle = new Map((outline.locations || []).map((l) => [l.id, l.title]));
    return workflowCardListHtml(outline.npcs || [], (npc) => `
      <div class="scenario-workflow-card">
        <b>${esc(npc.name)}</b>
        <span class="tiny faint">${esc(npc.role || '角色未标注')}${npc.locationId ? ` · ${esc(locationTitle.get(npc.locationId) || npc.locationId)}` : ''}</span>
        ${npc.motivation ? `<p>${esc(npc.motivation)}</p>` : ''}
        ${npc.secretHint ? `<p class="scenario-workflow-secret">秘密提示：${esc(npc.secretHint)}</p>` : ''}
      </div>`);
  }

  function workflowLocationCardsHtml(outline) {
    return workflowCardListHtml(outline.locations || [], (location) => `
      <div class="scenario-workflow-card">
        <b>${esc(location.title)}</b>
        <span class="tiny faint">${esc(location.type || '地点')}${location.region ? ` · ${esc(location.region)}` : ''}</span>
        ${location.summary ? `<p>${esc(location.summary)}</p>` : ''}
      </div>`);
  }

  function workflowEventCardsHtml(outline) {
    const session = new Map((outline.sessions || []).map((s) => [s.id, s]));
    const quest = new Map((outline.quests || []).map((q) => [q.id, q.title]));
    return workflowCardListHtml(outline.events || [], (event) => {
      const sessionEntry = session.get(event.sessionId);
      return `
        <div class="scenario-workflow-card">
          <b>${esc(event.label)}</b>
          <span class="tiny faint">${esc(sessionEntry ? `${sessionEntry.number}. ${sessionEntry.title}` : '未绑定 session')}${event.kind ? ` · ${esc(event.kind)}` : ''}${event.questId && quest.get(event.questId) ? ` · ${esc(quest.get(event.questId))}` : ''}</span>
          ${event.description ? `<p>${esc(event.description)}</p>` : ''}
        </div>`;
    });
  }

  function workflowQuestCardsHtml(outline) {
    const sessions = new Map((outline.sessions || []).map((s) => [s.id, s.title]));
    return workflowCardListHtml(outline.quests || [], (quest) => `
      <div class="scenario-workflow-card">
        <b>${esc(quest.title)}</b>
        <span class="badge ${quest.category === 'side' ? 'quest-category-side' : 'quest-category-main'}">${esc(quest.category === 'side' ? '支线' : '主线')}</span>
        ${quest.objective ? `<p>${esc(quest.objective)}</p>` : ''}
        ${quest.reward ? `<p class="tiny faint">奖励：${esc(quest.reward)}</p>` : ''}
        ${(quest.sessionIds || []).length ? `<p class="tiny faint">${esc(quest.sessionIds.map((id) => sessions.get(id) || id).join(' · '))}</p>` : ''}
      </div>`);
  }

  function workflowFactionListHtml(outline) {
    const factions = outline.factions || [];
    const arcs = outline.arcs || [];
    const sessionTitle = new Map((outline.sessions || []).map((s) => [s.id, s.title]));
    if (!factions.length && !arcs.length) return '<div class="empty">还没有派系或故事线。</div>';
    return `
      ${factions.map((faction) => `
        <div class="scenario-workflow-line">
          <b>${esc(faction.title)}</b>
          <span class="tiny faint">${esc([faction.goal, faction.stance].filter(Boolean).join(' · ') || '还没有目标')}</span>
          ${faction.summary ? `<p>${esc(faction.summary)}</p>` : ''}
        </div>`).join('')}
      ${arcs.map((arc) => `
        <div class="scenario-workflow-line">
          <b>故事线 · ${esc(arc.title)}</b>
          <span class="tiny faint">${esc((arc.sessionIds || []).map((id) => sessionTitle.get(id) || id).join(' · ') || '未绑定 session')}</span>
          ${arc.summary ? `<p>${esc(arc.summary)}</p>` : ''}
        </div>`).join('')}`;
  }

  function workflowOutlinePreviewHtml(draft) {
    const entry = workflowStageEntry(draft, 'outline');
    const outline = entry.data;
    if (!outline) {
      const premise = draft.brief?.premise || '';
      return `
        <div class="scenario-workflow-empty">
          <h3>${esc(workflowDraftTitle(draft))}</h3>
          <p class="scenario-workflow-brief">${esc(premise || '还没有主题 / 前提。')}</p>
          <p>阶段 1 只写大纲：标题、前提、session、主要 NPC、地点、事件和任务。生成后先在这里预览和修改，确认后才进入世界阶段。</p>
        </div>`;
    }
    const meta = outline.meta || {};
    const validation = workflowValidationFor(draft, 'outline');
    const next = workflowNextStage('outline');
    const canNext = entry.status === 'ready';
    return `
      ${workflowValidationHtml(validation)}
      <div class="scenario-preview-head">
        <div>
          <div class="badge-row">${workflowMetaBadges(meta)}<span class="badge">${esc(workflowStatusLabel(entry.status))}</span></div>
          <h2 class="scenario-title">${esc(meta.title || workflowDraftTitle(draft))}</h2>
          ${meta.subtitle ? `<div class="scenario-subtitle">${esc(meta.subtitle)}</div>` : ''}
          ${(meta.tags || []).length ? `<div class="scenario-tags">${meta.tags.map((tag) => `<span class="tag">${esc(tag)}</span>`).join('')}</div>` : ''}
        </div>
        <div class="scenario-actions">
          <button class="btn btn-primary" type="button" data-action="scenario-workflow-next" ${canNext ? '' : 'disabled'}>确认并进入${esc(workflowStageLabel(next))}</button>
        </div>
      </div>
      <div class="scenario-premise">${DnD.renderMarkdown(meta.premise || draft.brief?.premise || '')}</div>
      <div class="scenario-draft-meta">
        <div><span>基调</span><b>${esc(meta.tone || draft.brief?.tone || '—')}</b></div>
        <div><span>等级 / 人数</span><b>${esc(`${meta.level?.min ?? 1}–${meta.level?.max ?? 3} · ${meta.players || draft.brief?.players || '—'} 人`)}</b></div>
        <div><span>Session 数</span><b>${esc(meta.sessions || draft.brief?.sessions || '—')}</b></div>
        <div><span>语言</span><b>${esc(meta.language || draft.brief?.language || '—')}</b></div>
      </div>
      ${(meta.contentWarnings || []).length ? `<div class="scenario-warnings"><b>内容提示</b>：${(meta.contentWarnings || []).map(esc).join(' · ')}</div>` : ''}
      <section class="scenario-workflow-section">
        <h3>Session 时间线</h3>
        ${workflowSessionTimelineHtml(outline)}
      </section>
      <section class="scenario-workflow-section">
        <h3>主要 NPC</h3>
        ${workflowNpcCardsHtml(outline)}
      </section>
      <section class="scenario-workflow-section">
        <h3>地点</h3>
        ${workflowLocationCardsHtml(outline)}
      </section>
      <section class="scenario-workflow-section">
        <h3>关键事件</h3>
        ${workflowEventCardsHtml(outline)}
      </section>
      <section class="scenario-workflow-section">
        <h3>任务</h3>
        ${workflowQuestCardsHtml(outline)}
      </section>
      <section class="scenario-workflow-section">
        <h3>派系与故事线</h3>
        ${workflowFactionListHtml(outline)}
      </section>`;
  }

  function workflowStagePreviewHtml(draft, stage) {
    const body = stage === 'outline' ? workflowOutlinePreviewHtml(draft)
      : stage === 'world' ? renderWorldStage(draft)
        : stage === 'details' ? renderDetailsStage(draft)
          : stage === 'stats' ? renderStatsStage(draft)
            : stage === 'review' ? renderReviewStage(draft)
              : workflowGenericPreviewHtml(draft, stage);
    return `${workflowStaleBannerHtml(draft, stage)}${body}`;
  }

  function workflowNoticeKind() {
    const notice = APP.scenarioWorkflowNotice;
    return notice && notice.kind ? notice.kind : '';
  }

  function workflowStatusText(draft, stage) {
    const job = APP.scenarioWorkflowJob;
    if (job && job.running) return `正在生成「${workflowStageLabel(stage)}」…${APP.scenarioWorkflowAutoRun ? '（自动推进）' : ''}`;
    if (APP.scenarioWorkflowNotice) return APP.scenarioWorkflowNotice.text;
    const auto = APP.scenarioWorkflowAutoRun ? ' 自动推进已开启。' : '';
    const entry = workflowStageEntry(draft, stage);
    if (entry.status === 'ready') return `本阶段已就绪，确认后可进入下一阶段。${auto}`;
    if (entry.status === 'approved') return `本阶段已确认。${auto}`;
    if (entry.status === 'stale') return `上游阶段已修改，本阶段需要重做。${auto}`;
    if (entry.status === 'error') return `上次生成失败，可以重试。${auto}`;
    if (entry.status === 'draft') return `已有部分草稿，可继续生成或修改。${auto}`;
    return `还没有生成。${auto}`;
  }

  function workflowToolLogLine(event) {
    if (!event || event.type !== 'tool') return '';
    const name = WORKFLOW_TOOL_LABELS[event.name] || event.name || '工具';
    const result = event.result || {};
    const detail = DnD.oneLine(
      result.summary || result.error || (Array.isArray(result.problems) ? result.problems[0] : '') || '',
      140
    );
    return `${event.ok ? '✓' : '✕'} ${name}${detail ? ` · ${detail}` : ''}`;
  }

  function appendWorkflowLogLine(line) {
    if (!line) return;
    const log = $('#scenarioWorkflowLog');
    if (!log) return;
    const row = document.createElement('div');
    row.className = 'scenario-log-line';
    row.textContent = line;
    log.appendChild(row);
    while (log.children.length > WORKFLOW_LOG_LIMIT) log.removeChild(log.firstChild);
    log.scrollTop = log.scrollHeight;
  }

  function setWorkflowRunningStatus(text) {
    const el = $('#scenarioWorkflowStatus');
    if (!el) return;
    el.className = 'scenario-job-status';
    el.textContent = text;
  }

  function handleWorkflowStageEvent(event, job) {
    // A discarded or replaced run must not write into the new screen.
    if (!job || APP.scenarioWorkflowJob !== job) return;
    const line = workflowToolLogLine(event);
    if (!line) return;
    if (Array.isArray(job.log)) {
      job.log.push(line);
      if (job.log.length > WORKFLOW_LOG_LIMIT) job.log.shift();
    }
    appendWorkflowLogLine(line);
    if (job) setWorkflowRunningStatus(`正在生成「${workflowStageLabel(job.stage)}」… · ${line}`);
  }

  function workflowLogHtml(job) {
    const source = job && Array.isArray(job.log)
      ? job.log
      : (Array.isArray(APP.scenarioWorkflowLastLog) ? APP.scenarioWorkflowLastLog : []);
    return source.slice(-WORKFLOW_LOG_LIMIT)
      .map((line) => `<div class="scenario-log-line">${esc(line)}</div>`)
      .join('');
  }

  function workflowChatHtml(draft, stage) {
    const job = APP.scenarioWorkflowJob;
    const running = !!(job && job.running);
    const entry = workflowStageEntry(draft, stage);
    const versions = workflowVersions(draft, stage);
    const next = workflowNextStage(stage);
    const canNext = entry.status === 'ready' && !!next && !running;
    const versionsLabel = stage === 'review' ? '个整稿快照' : '个可撤销版本';
    const reviseLabel = stage === 'review'
      ? (entry.status === 'pending' ? '开始汇总与修订' : '发送修改')
      : ((!entry.data && entry.status !== 'draft') ? `生成${workflowStageLabel(stage)}` : '发送修改');
    return `
      <div class="scenario-chat-head">
        <div>
          <div class="api-section-title">阶段对话</div>
          <div class="tiny faint">${esc(workflowStageLabel(stage))} · ${versions.length} ${esc(versionsLabel)}</div>
        </div>
        ${workflowBadgeHtml(entry.status)}
      </div>
      <div class="scenario-chat-log" id="scenarioWorkflowChatLog">${agentChatHtml(workflowChat(draft, stage), '剧本专家', '还没有对话。可以直接让 agent 开始生成，或先补充要求。', WORKFLOW_CHAT_LIMIT)}</div>
      <textarea class="textarea scenario-revision-input" id="scenarioWorkflowInput" rows="3" placeholder="例如：更黑暗；增加两条线索；把故事压缩到两场；给主要 NPC 更明确的动机。" ${running ? 'disabled' : ''}></textarea>
      <div class="form-actions">
        <button class="btn btn-primary" type="button" data-action="scenario-workflow-revise" ${running ? 'disabled' : ''}>${esc(reviseLabel)}</button>
        ${stage === 'review' ? '' : `<button class="btn btn-sm" type="button" data-action="scenario-workflow-revise" data-text="${attr(WORKFLOW_AUTO_FEEDBACK)}" ${running || !entry.data ? 'disabled' : ''}>重做本阶段</button>`}
        ${next ? `<button class="btn btn-sm" type="button" data-action="scenario-workflow-next" ${canNext ? '' : 'disabled'}>下一阶段：${esc(workflowStageLabel(next))}</button>` : ''}
        <button class="btn btn-sm btn-ghost" type="button" data-action="scenario-workflow-back" ${running || workflowStageIndex(stage) <= 0 ? 'disabled' : ''}>← 上一阶段</button>
        <button class="btn btn-sm btn-ghost" type="button" data-action="scenario-workflow-undo" ${versions.length && !running ? '' : 'disabled'}>撤销上一版</button>
        <button class="btn btn-sm btn-ghost" type="button" data-action="scenario-workflow-stop" ${running ? '' : 'disabled'}>停止</button>
      </div>
      <div class="scenario-job-status ${workflowNoticeKind()}" id="scenarioWorkflowStatus" aria-live="polite">${esc(workflowStatusText(draft, stage))}</div>
      <div class="scenario-log" id="scenarioWorkflowLog">${workflowLogHtml(job)}</div>
      <div class="hint">Ctrl+Enter 发送。阶段结果只在草稿里；关闭页面后可从“分阶段创作”继续。确认某一阶段后才会写入下一阶段的初始结构。</div>`;
  }

  function workflowStepperHtml(draft, stage) {
    return `<div class="scenario-stepper">${WORKFLOW_STAGES.map((s, index) => {
      const entry = workflowStageEntry(draft, s);
      const state = s === stage ? 'active'
        : entry.status === 'approved' ? 'done'
          : entry.status === 'ready' ? 'ready'
            : entry.status === 'stale' ? 'stale'
              : entry.status === 'error' ? 'error'
                : '';
      return `
        <div class="scenario-step ${state}">
          <span class="scenario-step-index">${index + 1}</span>
          <span class="scenario-step-body">
            <b>${esc(workflowStageLabel(s))}</b>
            <small>${esc(workflowStatusLabel(entry.status))}</small>
          </span>
        </div>`;
    }).join('<span class="scenario-step-line"></span>')}</div>`;
  }

  function renderScenarioWorkflow(options) {
    const screen = $('#scenarioWorkflowScreen');
    const draft = APP.scenarioWorkflow;
    if (!screen || !draft) return;
    const preserveInput = options?.preserveInput === true;
    const previousInput = preserveInput ? $('#scenarioWorkflowInput') : null;
    const inputValue = previousInput ? previousInput.value : '';
    const inputFocused = previousInput ? document.activeElement === previousInput : false;
    const stage = workflowCurrentStage(draft);
    APP.scenarioWorkflowStage = stage;
    draft.currentStage = stage;
    const entry = workflowStageEntry(draft, stage);
    const index = Math.max(0, workflowStageIndex(stage));
    screen.innerHTML = `
      <div class="scenario-shell scenario-workflow-shell">
        <header class="scenario-topbar">
          <button class="btn btn-ghost" type="button" data-action="scenario-workflow-close">← 剧本库</button>
          <div class="api-brand">
            <div class="brand-mark">🧭</div>
            <div>
              <h1>分阶段创作</h1>
              <div class="api-sub">${esc(workflowDraftTitle(draft))} · 第 ${index + 1} / ${WORKFLOW_STAGES.length} 阶段 · ${esc(workflowStageLabel(stage))}</div>
            </div>
          </div>
          <span class="spacer"></span>
          <button class="btn btn-sm ${APP.scenarioWorkflowAutoRun ? 'scenario-workflow-auto-on' : ''}" type="button" data-action="scenario-workflow-auto-run" aria-pressed="${APP.scenarioWorkflowAutoRun ? 'true' : 'false'}" title="${APP.scenarioWorkflowAutoRun ? '自动推进已开启：每阶段校验通过后确认并进入下一阶段，停在汇总与修订阶段。' : '开启后自动确认每个通过的阶段并继续生成下一阶段；不会自动运行汇总与修订阶段。'}">自动推进：${APP.scenarioWorkflowAutoRun ? '开启' : '关闭'}</button>
          ${stage === 'review'
            ? `<button class="btn btn-sm" type="button" data-action="scenario-workflow-save" ${scenarioWorkflowCanFinalize(draft) && !APP.scenarioWorkflowJob?.running ? '' : 'disabled'}>保存到剧本库</button>`
            : '<button class="btn btn-sm" type="button" data-action="scenario-workflow-save">保存草稿</button>'}
          <button class="btn btn-sm btn-ghost" type="button" data-action="scenario-workflow-discard">丢弃</button>
        </header>
        ${workflowStepperHtml(draft, stage)}
        <div class="scenario-stage-main">
          <section class="scenario-stage-preview">
            ${workflowStagePreviewHtml(draft, stage)}
          </section>
          <aside class="scenario-stage-chat">
            ${workflowChatHtml(draft, stage)}
          </aside>
        </div>
      </div>`;
    const log = $('#scenarioWorkflowChatLog');
    if (log) log.scrollTop = log.scrollHeight;
    if (entry.status === 'ready' || APP.scenarioWorkflowNotice) screen.scrollTop = 0;
    if (preserveInput) {
      const input = $('#scenarioWorkflowInput');
      if (input) {
        input.value = inputValue;
        if (inputFocused || inputValue) {
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
        }
      }
    }
  }

  function openScenarioWorkflow(draft) {
    if (!draft) return toast('没有可打开的剧本草稿', 'bad');
    // Detach any previous run before replacing the draft. Its finally block
    // checks identity and therefore cannot save or render over this one.
    const previousJob = APP.scenarioWorkflowJob;
    if (previousJob?.running) previousJob.controller?.abort();
    APP.scenarioWorkflowJob = null;
    closeAllModals();
    closeSidebar();
    const normalized = DnD.ScenarioWorkflow.normalizeDraft(draft);
    APP.scenarioWorkflow = normalized;
    APP.scenarioWorkflowStage = workflowNormalizeStage(normalized.currentStage);
    APP.scenarioWorkflowSummaryMode = 'player';
    APP.scenarioWorkflowNotice = null;
    APP.scenarioWorkflowLastLog = [];
    APP.scenarioScreenOpen = true;
    $('#scenarioScreen')?.classList.add('hidden');
    const screen = workflowScreen();
    screen.classList.remove('hidden');
    renderScenarioWorkflow();
    screen.scrollTop = 0;
  }

  function closeScenarioWorkflow() {
    if (APP.scenarioWorkflowJob?.running) {
      APP.scenarioWorkflowJob.controller?.abort();
      APP.scenarioWorkflowNotice = { kind: '', text: '已停止生成，当前写入的进度已保留。' };
    }
    $('#scenarioWorkflowScreen')?.classList.add('hidden');
    APP.scenarioScreenOpen = true;
    $('#scenarioScreen')?.classList.remove('hidden');
    renderScenarioScreen();
  }

  async function saveScenarioWorkflowDraft(notify) {
    const draft = APP.scenarioWorkflow;
    if (!draft) return null;
    try {
      const saved = await workflowStore().save(draft);
      APP.scenarioWorkflow = saved;
      if (notify) toast('分阶段草稿已保存');
      return saved;
    } catch (e) {
      toast(`保存分阶段草稿失败：${e.message}`, 'bad');
      return null;
    }
  }

  function markLaterWorkflowStagesStale(draft, stage) {
    const index = workflowStageIndex(stage);
    if (index < 0) return;
    for (const later of WORKFLOW_STAGES.slice(index + 1)) {
      const entry = workflowStageEntry(draft, later);
      if (entry.status === 'pending') continue;
      if (!entry.data && later !== 'review') continue;
      entry.status = 'stale';
      entry.updatedAt = DnD.nowIso();
    }
  }

  function workflowStageDataChanged(before, after) {
    return JSON.stringify(before?.data || null) !== JSON.stringify(after?.data || null)
      || before?.status !== after?.status;
  }

  function dropWorkflowVersionIfUnchanged(draft, stage, snapshot) {
    const versions = workflowVersions(draft, stage);
    const last = versions[versions.length - 1];
    if (!last) return;
    if (workflowStageDataChanged(last, workflowStageEntry(draft, stage))) return;
    versions.pop();
  }

  function workflowContextWindow(profile) {
    const assignment = APP.settings.assignments.scenario;
    return DnD.ScenarioWorkflow.resolveContextWindow({
      assignment,
      provider: DnD.ApiConfig.get(assignment.providerId),
      model: profile?.model || assignment.model,
      settings: APP.settings
    });
  }

  async function runWorkflowTurn(feedback) {
    const draft = APP.scenarioWorkflow;
    if (!draft) return toast('没有正在编辑的剧本草稿', 'bad');
    if (APP.scenarioWorkflowJob?.running) return toast('当前阶段正在运行，先停止或等它结束', 'bad');
    const stage = workflowCurrentStage(draft);
    const profile = DnD.ApiConfig.resolve(APP.settings.assignments.scenario);
    if (!profile) {
      toast('先配置剧本专家模型', 'bad');
      openApiScreen();
      return;
    }
    const text = String(feedback == null ? '' : feedback).trim();
    const history = DnD.deepClone(workflowChat(draft, stage));
    const snapshot = DnD.deepClone(stage === 'review' ? draft : workflowStageEntry(draft, stage));
    if (stage === 'review') {
      // versions.review stores flat whole-draft snapshots, so undo can restore
      // all stages without nesting every earlier snapshot inside the next one.
      snapshot.versions.review = [];
      pushBoundedVersion(workflowVersions(draft, 'review'), snapshot, WORKFLOW_VERSION_LIMIT);
    } else {
      pushBoundedVersion(workflowVersions(draft, stage), snapshot, WORKFLOW_VERSION_LIMIT);
    }
    if (text) {
      workflowChat(draft, stage).push({ role: 'user', text, at: DnD.nowIso() });
      trimWorkflowChat(draft, stage);
    }
    const job = {
      running: true,
      controller: new AbortController(),
      stage,
      startedAt: Date.now(),
      log: []
    };
    APP.scenarioWorkflowJob = job;
    APP.scenarioWorkflowNotice = null;
    APP.scenarioWorkflowLastLog = [];
    renderScenarioWorkflow();
    const label = workflowStageLabel(stage);
    setWorkflowRunningStatus(`正在生成「${label}」…`);
    let nextDraft = draft;
    let result = null;
    let outcome = null;
    let aborted = false;
    let dropSnapshot = false;
    let autoContinue = false;
    let notice = null;
    try {
      result = await DnD.ScenarioWorkflow.runStage({
        draft,
        stage,
        profile,
        feedback: text,
        history,
        signal: job.controller.signal,
        contextWindow: workflowContextWindow(profile),
        call: (messages, options) => DnD.API.chat(profile, messages, {
          ...(options || {}),
          signal: job.controller.signal,
          retries: 0
        }),
        onEvent: (event) => handleWorkflowStageEvent(event, job)
      });
      nextDraft = result?.draft || draft;
      outcome = result?.result || null;
      aborted = result?.aborted === true;
      const ok = !aborted && !!outcome && outcome.ok === true;
      if (aborted) {
        dropSnapshot = true;
        notice = { kind: '', text: '已停止，当前写入的进度已保留。' };
        workflowChat(nextDraft, stage).push({ role: 'assistant', text: '已停止生成；已经写入草稿的内容已保留。' });
      } else if (!ok) {
        dropSnapshot = true;
        const message = outcome?.error || outcome?.message || '阶段没有完成，请检查对话中的错误后重试。';
        notice = { kind: 'bad', text: String(message).split('\n')[0] };
        nextDraft.stages[stage] = nextDraft.stages[stage] || workflowStageEntry(nextDraft, stage);
        nextDraft.stages[stage].validation = outcome ? DnD.deepClone(outcome) : null;
        workflowChat(nextDraft, stage).push({ role: 'error', text: message });
      } else {
        const warnings = Array.isArray(outcome.warnings) ? outcome.warnings : [];
        notice = { kind: 'ok', text: `阶段「${label}」已就绪。` };
        workflowChat(nextDraft, stage).push({
          role: 'assistant',
          text: `阶段「${label}」已完成${warnings.length ? `，有 ${warnings.length} 条提醒` : ''}。检查预览后确认进入下一阶段，或继续告诉我怎么改。`
        });
        markLaterWorkflowStagesStale(nextDraft, stage);
        autoContinue = APP.scenarioWorkflowAutoRun && stage !== 'review';
      }
    } catch (e) {
      const wasAborted = job.controller.signal.aborted || e?.name === 'AbortError' || e?.kind === 'aborted';
      dropSnapshot = true;
      // runStage normally returns partial drafts instead of throwing. If it did
      // throw after a result was captured, keep that draft's writes; otherwise
      // there is no newer draft to adopt.
      nextDraft = result?.draft || draft;
      const message = wasAborted ? '已停止生成；已经写入草稿的内容已保留。' : DnD.API.friendlyError(e);
      notice = {
        kind: wasAborted ? '' : 'bad',
        text: String(message).split('\n')[0]
      };
      workflowChat(nextDraft, stage).push({ role: wasAborted ? 'assistant' : 'error', text: message });
    } finally {
      // The draft may have been discarded, or another draft opened, while the
      // model was running. In that case this run no longer owns APP state and
      // must not save or render over the replacement. Identity is the draft id,
      // not the object: a concurrent save swaps in a normalized clone.
      if (APP.scenarioWorkflowJob === job && APP.scenarioWorkflow?.id === draft.id) {
        if (dropSnapshot) {
          // A failed or stopped run may still have written partial data, so only
          // drop the snapshot when the stage entry is untouched.
          if (stage === 'review') dropWorkflowReviewVersionIfUnchanged(nextDraft);
          else dropWorkflowVersionIfUnchanged(nextDraft, stage, snapshot);
        }
        trimWorkflowChat(nextDraft, stage);
        APP.scenarioWorkflow = nextDraft;
        APP.scenarioWorkflowStage = stage;
        nextDraft.currentStage = stage;
        APP.scenarioWorkflowNotice = notice;
        APP.scenarioWorkflowLastLog = Array.isArray(job.log)
          ? job.log.slice(-WORKFLOW_LOG_LIMIT)
          : [];
        APP.scenarioWorkflowJob = null;
        await saveScenarioWorkflowDraft(false);
        renderScenarioWorkflow();
        if (autoContinue) await workflowAutoRunAdvance(stage);
      } else if (APP.scenarioWorkflowJob === job) {
        // The draft was replaced or discarded while this run was in flight but
        // the job still owns the screen: clear it and repaint so the new draft
        // cannot be left stuck in the running state. This run's writes are
        // intentionally dropped (the replacement is newer).
        APP.scenarioWorkflowJob = null;
        if (APP.scenarioWorkflow) renderScenarioWorkflow({ preserveInput: true });
      }
    }
  }

  function reviseScenarioWorkflow(el) {
    if (APP.scenarioWorkflowJob?.running) return;
    const draft = APP.scenarioWorkflow;
    if (!draft) return;
    const stage = workflowCurrentStage(draft);
    const input = $('#scenarioWorkflowInput');
    const typed = String(input?.value || '').trim();
    const suggested = String(el?.dataset?.text || '').trim();
    // An empty send on a stage that already has content means "regenerate";
    // repair the current validation problems instead of guessing.
    const feedback = typed || suggested
      || (workflowStageEntry(draft, stage).data ? WORKFLOW_AUTO_FEEDBACK : '');
    return runWorkflowTurn(feedback);
  }

  // The single stage-transition primitive shared by the confirm button and the
  // auto-run chain. Persists the transition and leaves rendering to the caller.
  // `approved` is accepted so auto-run can move past a stage the user revisited
  // without regenerating it or marking its downstream stale again.
  async function confirmWorkflowStage() {
    const draft = APP.scenarioWorkflow;
    if (!draft) return false;
    if (APP.scenarioWorkflowJob?.running) return false;
    const stage = workflowCurrentStage(draft);
    const entry = workflowStageEntry(draft, stage);
    if (entry.status !== 'ready' && entry.status !== 'approved') return false;
    const next = workflowNextStage(stage);
    if (!next) return false;
    const wasApproved = entry.status === 'approved';
    if (!wasApproved) {
      entry.status = 'approved';
      entry.updatedAt = DnD.nowIso();
      if (stage === 'outline') DnD.ScenarioWorkflow.seedStage2(draft);
    }
    draft.currentStage = next;
    APP.scenarioWorkflowStage = next;
    APP.scenarioWorkflowNotice = {
      kind: 'ok',
      text: wasApproved
        ? `「${workflowStageLabel(stage)}」已确认，继续${workflowStageLabel(next)}阶段。`
        : `已确认「${workflowStageLabel(stage)}」。`
    };
    await saveScenarioWorkflowDraft(false);
    return true;
  }

  async function nextScenarioWorkflowStage() {
    const draft = APP.scenarioWorkflow;
    if (!draft) return;
    if (APP.scenarioWorkflowJob?.running) return toast('先停止当前生成或等它结束', 'bad');
    const stage = workflowCurrentStage(draft);
    const entry = workflowStageEntry(draft, stage);
    if (entry.status !== 'ready') return toast('当前阶段还没有就绪；先生成并通过校验', 'bad');
    const next = workflowNextStage(stage);
    if (!next) return toast('已经到最后阶段', 'bad');
    const label = workflowStageLabel(stage);
    if (!(await confirmWorkflowStage())) return toast('当前阶段还没有就绪；先生成并通过校验', 'bad');
    renderScenarioWorkflow();
    const screen = $('#scenarioWorkflowScreen');
    if (screen) screen.scrollTop = 0;
    toast(`已确认「${label}」`);
  }

  async function backScenarioWorkflowStage(el) {
    const draft = APP.scenarioWorkflow;
    if (!draft) return;
    if (APP.scenarioWorkflowJob?.running) return toast('先停止当前生成或等它结束', 'bad');
    const stage = workflowCurrentStage(draft);
    const index = workflowStageIndex(stage);
    if (index <= 0) return toast('已经是第一阶段');
    // The stale banner can jump to any earlier stage; the regular back button
    // passes no stage and falls back to the previous one.
    const requested = String(el?.dataset?.stage || '');
    const requestedIndex = WORKFLOW_STAGES.indexOf(requested);
    const previous = requestedIndex >= 0 && requestedIndex < index
      ? requested
      : WORKFLOW_STAGES[index - 1];
    draft.currentStage = previous;
    APP.scenarioWorkflowStage = previous;
    APP.scenarioWorkflowNotice = null;
    await saveScenarioWorkflowDraft(false);
    renderScenarioWorkflow();
  }

  async function undoScenarioWorkflowStage() {
    const draft = APP.scenarioWorkflow;
    if (!draft) return;
    if (APP.scenarioWorkflowJob?.running) return toast('先停止当前生成或等它结束', 'bad');
    const stage = workflowCurrentStage(draft);
    if (stage === 'review') {
      await undoScenarioWorkflowReview(draft);
      return;
    }
    const versions = workflowVersions(draft, stage);
    const previous = versions.pop();
    if (!previous) return toast('没有可撤销的版本');
    draft.stages[stage] = DnD.deepClone(previous);
    draft.stages[stage].updatedAt = DnD.nowIso();
    markLaterWorkflowStagesStale(draft, stage);
    workflowChat(draft, stage).push({ role: 'assistant', text: `已撤销「${workflowStageLabel(stage)}」的上一版。`, at: DnD.nowIso() });
    trimWorkflowChat(draft, stage);
    APP.scenarioWorkflowNotice = { kind: '', text: '已撤销上一版。' };
    await saveScenarioWorkflowDraft(false);
    renderScenarioWorkflow();
    toast('已撤销上一版');
  }

  function stopScenarioWorkflowTurn() {
    const job = APP.scenarioWorkflowJob;
    if (!job?.running) return toast('没有正在运行的阶段任务');
    job.controller?.abort();
    APP.scenarioWorkflowNotice = { kind: '', text: '正在停止…' };
    setWorkflowRunningStatus('正在停止…');
    appendWorkflowLogLine('用户请求停止。');
  }

  async function discardScenarioWorkflow() {
    const draft = APP.scenarioWorkflow;
    if (!draft) return toast('没有可丢弃的草稿');
    if (!confirm(`丢弃草稿《${workflowDraftTitle(draft)}》？保存的草稿会被删除，不能恢复。`)) return;
    // Detach before the await: a run finishing mid-remove must not re-save the
    // draft that is about to be deleted.
    const job = APP.scenarioWorkflowJob;
    if (job?.running) job.controller?.abort();
    APP.scenarioWorkflowJob = null;
    try {
      await workflowStore().remove(draft.id);
    } catch (e) {
      // The abort and job detach above are not rolled back. Re-render so the
      // screen leaves the running state; writes still in flight may be lost.
      APP.scenarioWorkflowNotice = {
        kind: 'bad',
        text: `删除草稿失败：${e.message}。当前运行已停止，部分写入可能丢失。`
      };
      renderScenarioWorkflow({ preserveInput: true });
      toast(`删除草稿失败：${e.message}`, 'bad');
      return;
    }
    APP.scenarioWorkflow = null;
    APP.scenarioWorkflowStage = 'outline';
    APP.scenarioWorkflowNotice = null;
    APP.scenarioWorkflowLastLog = [];
    closeScenarioWorkflow();
    toast('草稿已丢弃');
  }

  async function resumeScenarioWorkflow(id) {
    let draft = null;
    try {
      draft = id ? await workflowStore().get(id) : (await workflowStore().list())[0];
    } catch (e) {
      toast(`读取草稿失败：${e.message}`, 'bad');
      return;
    }
    if (!draft) return toast('没有找到未完成的草稿', 'bad');
    closeAllModals();
    openScenarioWorkflow(draft);
    toast(`已继续《${workflowDraftTitle(draft)}》`);
  }

  function workflowAutoRunStop(text, kind) {
    APP.scenarioWorkflowNotice = { kind: kind || '', text };
    renderScenarioWorkflow({ preserveInput: true });
  }

  // Continue the chain after a successful run: confirm the ready (or already
  // approved) stage, then advance. Stage 5 is never auto-run: when the next
  // stage is review, the current one is confirmed first and the chain stops.
  // A stale next stage stops the chain so an upstream edit is inspected before
  // it is overwritten.
  async function workflowAutoRunAdvance(previousStage) {
    const autoRun = APP.scenarioWorkflowAutoRun;
    if (!autoRun) return;
    const draft = APP.scenarioWorkflow;
    if (!draft || APP.scenarioWorkflowJob?.running) return;
    if (workflowCurrentStage(draft) !== previousStage) return;
    const entry = workflowStageEntry(draft, previousStage);
    if (entry.status !== 'ready' && entry.status !== 'approved') {
      workflowAutoRunStop(`「${workflowStageLabel(previousStage)}」还没有就绪，自动推进已停止。`);
      return;
    }
    const next = workflowNextStage(previousStage);
    if (!next) {
      workflowAutoRunStop('已经到最后阶段，自动推进已停止。');
      return;
    }
    if (next === 'review') {
      if (!(await confirmWorkflowStage())) {
        workflowAutoRunStop('确认阶段失败，自动推进已停止。', 'bad');
        return;
      }
      workflowAutoRunStop('四个创作阶段已完成并确认；自动推进停在汇总与修订阶段。');
      return;
    }
    if (workflowStageEntry(draft, next).status === 'stale') {
      workflowAutoRunStop(`「${workflowStageLabel(next)}」被标记为需重做，自动推进已停止；请先检查上游修改。`);
      return;
    }
    if (!(await confirmWorkflowStage())) {
      workflowAutoRunStop('确认阶段失败，自动推进已停止。', 'bad');
      return;
    }
    renderScenarioWorkflow();
    // Re-enter the starter on the new current stage: it confirms further
    // ready/approved stages and only generates the first stage that needs work.
    await workflowAutoRunStart();
  }

  async function workflowAutoRunStart() {
    if (!APP.scenarioWorkflowAutoRun) return;
    const draft = APP.scenarioWorkflow;
    if (!draft || APP.scenarioWorkflowJob?.running) return;
    const stage = workflowCurrentStage(draft);
    if (stage === 'review') {
      workflowAutoRunStop('汇总与修订阶段不自动生成；请手动开始。');
      return;
    }
    const entry = workflowStageEntry(draft, stage);
    if (entry.status === 'ready' || entry.status === 'approved') {
      await workflowAutoRunAdvance(stage);
      return;
    }
    // Pending, partial, stale or failed: generate the current stage first.
    await runWorkflowTurn('');
  }

  function toggleScenarioWorkflowAutoRun() {
    const draft = APP.scenarioWorkflow;
    if (!APP.scenarioWorkflowAutoRun && draft) {
      const outlineApproved = workflowStageEntry(draft, 'outline').status === 'approved';
      if (!outlineApproved && !confirm('自动推进可能连续调用多次付费模型并生成多个阶段。确定开启？')) return;
    }
    APP.scenarioWorkflowAutoRun = !APP.scenarioWorkflowAutoRun;
    APP.scenarioWorkflowNotice = {
      kind: '',
      text: APP.scenarioWorkflowAutoRun
        ? '自动推进已开启：每个阶段校验通过后自动确认并生成下一阶段，停在汇总与修订阶段。'
        : '自动推进已关闭；当前生成不会被中断。'
    };
    renderScenarioWorkflow({ preserveInput: true });
    toast(`自动推进已${APP.scenarioWorkflowAutoRun ? '开启' : '关闭'}`);
    if (!APP.scenarioWorkflowAutoRun) return;
    workflowAutoRunStart().catch((e) => {
      APP.scenarioWorkflowNotice = {
        kind: 'bad',
        text: `自动推进失败：${e?.message || e}`
      };
      renderScenarioWorkflow({ preserveInput: true });
    });
  }

  async function openScenarioWorkflowCreateChoice() {
    let drafts = [];
    let warning = '';
    try {
      const info = workflowStore().info();
      warning = String(info.warning || '');
      drafts = (await workflowStore().list()).filter((draft) => draft.status === 'active').slice(0, 6);
    } catch (e) {
      warning = e.message;
    }
    const resumeHtml = drafts.length
      ? `<div class="scenario-workflow-resume">
          <div class="scenario-group-title">未完成的草稿</div>
          ${drafts.map((draft) => `
            <button class="scenario-workflow-resume-row" type="button" data-action="scenario-workflow-resume" data-id="${attr(draft.id)}">
              <span><b>${esc(workflowDraftTitle(draft))}</b><small>${esc(workflowStageLabel(workflowNormalizeStage(draft.currentStage)))} · ${esc(workflowTimeLabel(draft.updatedAt))}</small></span>
              <span class="badge">继续</span>
            </button>`).join('')}
        </div>`
      : '';
    openModal({
      title: '开始新剧本',
      subtitle: '分阶段创作先写大纲，再逐阶段扩展世界、细节和数值；也可以跳过步骤直接快速生成。',
      size: 'modal-lg',
      body: `
        <div class="scenario-workflow-choice-grid">
          <button class="scenario-workflow-choice" type="button" data-action="scenario-workflow-brief">
            <b>分阶段创作</b>
            <span>先写大纲并确认，再生成世界、细节和数值；每一步都可以预览、修改和撤销。</span>
          </button>
          <button class="scenario-workflow-choice" type="button" data-action="scenario-quick-create">
            <b>快速生成</b>
            <span>一次生成完整剧本包，适合短剧本或只想先看结果。</span>
          </button>
        </div>
        ${resumeHtml}
        ${warning ? `<div class="notice bad">${esc(warning)}</div>` : ''}`,
      footer: `
        <span class="spacer"></span>
        <span class="tiny faint">草稿只保存在本地，不会写入剧本库。</span>
        <button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>`
    });
  }

  function openScenarioWorkflowBriefModal() {
    APP.scenarioJobMode = 'create';
    const canRun = scenarioReady();
    openModal({
      title: '分阶段创作',
      subtitle: '先写阶段 1 大纲；确认后系统会为世界阶段准备初始结构。',
      size: 'modal-lg',
      body: scenarioAgentModalHtml('create'),
      footer: `
        <button class="btn btn-primary" type="button" data-action="scenario-workflow-start" ${canRun ? '' : 'disabled'}>开始分阶段创作</button>
        <span class="spacer"></span>
        <span class="tiny faint">${canRun ? '草稿只保存在本地，不会自动保存到剧本库。' : '先配置剧本专家模型。'}</span>
        <button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>`
    });
  }

  async function startScenarioWorkflow() {
    const input = readScenarioAgentForm();
    if (!input.premise) return toast('先写一个主题 / 前提', 'bad');
    const assignment = APP.settings.assignments.scenario;
    const profile = DnD.ApiConfig.resolve(assignment);
    if (!profile) {
      toast('先配置剧本专家模型', 'bad');
      openApiScreen();
      return;
    }
    const mode = input.mode || 'create';
    const brief = { ...input, mode };
    // A previous file/research adaptation must not leak source material into a
    // plain create draft.
    if (mode !== 'file' && mode !== 'research') {
      brief.fileName = '';
      brief.sourceText = '';
      brief.sourceKind = '';
    }
    const draft = DnD.ScenarioWorkflow.createDraft(
      brief,
      { origin: { kind: 'agent', model: profile.model, providerId: profile.providerId } }
    );
    let saved = draft;
    try {
      saved = await workflowStore().save(draft);
    } catch (e) {
      toast(`保存分阶段草稿失败：${e.message}`, 'bad');
      return;
    }
    closeAllModals();
    openScenarioWorkflow(saved);
    toast('已创建分阶段草稿');
  }

  async function handleScenarioWorkflowAction(action, el, event) {
    switch (action) {
      case 'scenario-workflow-create':
        await openScenarioWorkflowCreateChoice();
        return;
      case 'scenario-workflow-brief':
        openScenarioWorkflowBriefModal();
        return;
      case 'scenario-quick-create':
        openScenarioAgentModal('create');
        return;
      case 'scenario-workflow-start':
        await startScenarioWorkflow();
        return;
      case 'scenario-workflow-next':
        await nextScenarioWorkflowStage();
        return;
      case 'scenario-workflow-back':
        await backScenarioWorkflowStage(el);
        return;
      case 'scenario-workflow-revise':
        await reviseScenarioWorkflow(el);
        return;
      case 'scenario-workflow-undo':
        await undoScenarioWorkflowStage();
        return;
      case 'scenario-workflow-stop':
        stopScenarioWorkflowTurn();
        return;
      case 'scenario-workflow-save':
        if (APP.scenarioWorkflowJob?.running) {
          toast('当前阶段正在写入，先停止或等它结束', 'bad');
          return;
        }
        if (APP.scenarioWorkflow && workflowCurrentStage(APP.scenarioWorkflow) === 'review') {
          await saveScenarioWorkflowFinal();
          return;
        }
        await saveScenarioWorkflowDraft(true);
        return;
      case 'scenario-workflow-summary-player':
        setScenarioWorkflowSummaryMode('player');
        return;
      case 'scenario-workflow-summary-dm':
        setScenarioWorkflowSummaryMode('dm');
        return;
      case 'scenario-workflow-copy-summary':
        await copyScenarioWorkflowSummary();
        return;
      case 'scenario-workflow-export':
        exportScenarioWorkflowFinal();
        return;
      case 'scenario-workflow-discard':
        await discardScenarioWorkflow();
        return;
      case 'scenario-workflow-resume':
        await resumeScenarioWorkflow(el.dataset.id || '');
        return;
      case 'scenario-workflow-continue':
        await continueScenarioWorkflow(el);
        return;
      case 'scenario-workflow-close':
        closeScenarioWorkflow();
        return;
      case 'scenario-workflow-auto-run':
        toggleScenarioWorkflowAutoRun();
        return;
    }
  }
