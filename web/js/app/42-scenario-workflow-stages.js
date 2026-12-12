  /* ------------------------------------------------------------------ */
  /* Scenario authoring workflow — stage previews                        */
  /* ------------------------------------------------------------------ */

  // Stage 2–4 previews share the outer IIFE with 41-scenario-workflow.js:
  // the dispatch and chat there call these functions, and the shared run
  // state drives the auto-run chain.

  const WORKFLOW_COVERAGE_LABELS = {
    sessions: 'Session',
    sessionPlan: 'Session 数值',
    npcs: 'NPC',
    locations: '地点',
    events: '事件',
    quests: '任务',
    factions: '派系',
    arcs: '故事线',
    files: '文件',
    adventureLength: '冒险正文',
    worldDetails: '世界细节',
    checks: '检定',
    enemies: '敌人',
    keyEvents: '关键事件',
    keyChecks: '关键检定',
    keyEnemies: '关键敌人',
    books: '书籍',
    routes: '路线'
  };
  const WORKFLOW_COVERAGE_SUBLABELS = {
    expected: '应有',
    found: '已有',
    detailed: '已细化',
    missing: '缺失',
    outline: '大纲',
    world: '世界',
    locations: '地点',
    npcs: 'NPC'
  };
  const WORKFLOW_WORLD_KINDS = [
    ['npcs', 'NPC'],
    ['locations', '地点'],
    ['factions', '派系'],
    ['books', '书籍'],
    ['lore', '设定 / 传说'],
    ['handouts', '手札'],
    ['items', '预设物品'],
    ['routes', '路线']
  ];
  const WORKFLOW_DC_LABELS = {
    very_easy: '极易',
    easy: '简单',
    medium: '中等',
    hard: '困难',
    very_hard: '极难'
  };
  const WORKFLOW_ENEMY_ROLE_LABELS = {
    minion: '杂兵',
    standard: '普通',
    elite: '精英',
    boss: '首领'
  };
  const WORKFLOW_XP_LABELS = {
    none: '无',
    flavor: '氛围',
    dialogue_minor: '次要对话',
    dialogue_key: '关键对话',
    investigation: '调查',
    confrontation: '对峙',
    combat_minor: '小战斗',
    combat_major: '大战斗',
    side_quest_event: '支线事件',
    main_quest_event: '主线事件'
  };

  function workflowPreviewCounts(draft, stage) {
    const entry = workflowStageEntry(draft, stage);
    const data = entry.data || {};
    if (stage === 'world') {
      const worldSeed = data.worldSeed || {};
      const seed = data.seed || {};
      return [
        ['地点', (worldSeed.locations || []).length],
        ['路线', (worldSeed.routes || []).length],
        ['人物', (worldSeed.npcs || []).length],
        ['派系', (worldSeed.factions || []).length],
        ['书籍', (worldSeed.books || []).length],
        ['习俗与设定', (worldSeed.lore || []).length],
        ['手札', (worldSeed.handouts || []).length],
        ['预设物品', (worldSeed.items || []).length],
        ['任务', (seed.quests || []).length],
        ['事件', (data.events || []).length]
      ];
    }
    if (stage === 'details') {
      return [
        ['文件', Object.keys(data.files || {}).length],
        ['世界细节', (data.worldDetails || []).length],
        ['事件细节', (data.eventDetails || []).length],
        ['检定细节', (data.checkDetails || []).length],
        ['敌人细节', (data.enemyDetails || []).length],
        ['书籍细节', (data.bookDetails || []).length]
      ];
    }
    if (stage === 'stats') {
      return [
        ['Session 数值', (data.sessionPlan || []).length],
        ['任务数值', (data.quests || []).length],
        ['书籍数值', (data.books || []).length],
        ['路线数值', (data.routes || []).length],
        ['地点难度', (data.locations || []).length]
      ];
    }
    return WORKFLOW_STAGES
      .filter((s) => s !== 'review')
      .map((s) => [`${workflowStageLabel(s)}状态`, workflowStatusLabel(workflowStageEntry(draft, s).status)]);
  }

  function workflowGenericPreviewHtml(draft, stage) {
    const entry = workflowStageEntry(draft, stage);
    const validation = workflowValidationFor(draft, stage);
    const counts = workflowPreviewCounts(draft, stage).filter(([, value]) => value !== 0);
    return `
      <div class="scenario-preview-head">
        <div>
          <div class="badge-row"><span class="badge">${esc(workflowStageLabel(stage))}</span>${workflowBadgeHtml(entry.status)}</div>
          <h2 class="scenario-title">${esc(workflowDraftTitle(draft))}</h2>
          <div class="scenario-subtitle">阶段 ${workflowStageIndex(stage) + 1} · ${esc(workflowStageLabel(stage))}</div>
        </div>
        <div class="scenario-actions">
          <button class="btn" type="button" data-action="scenario-workflow-back">← 上一阶段</button>
        </div>
      </div>
      ${validation ? workflowValidationHtml(validation) : ''}
      ${counts.length ? `<div class="scenario-workflow-coverage">${counts.map(([label, value]) => `<span>${esc(label)} ${esc(value)}</span>`).join('')}</div>` : ''}
      <div class="scenario-workflow-empty">
        <p>${entry.status === 'pending'
          ? '这个阶段还没有生成。在右侧对话里补充要求，然后开始生成。'
          : '内容已写入草稿。继续用右侧对话修改，校验通过后确认进入下一阶段。'}</p>
        ${entry.updatedAt ? `<p class="tiny faint">更新时间 ${esc(workflowTimeLabel(entry.updatedAt))}</p>` : ''}
      </div>`;
  }

  // Coverage shapes differ per stage (see docs/superpowers/specs/
  // 2026-11-26-scenario-workflow-design.md 9.2): stage 2 reports expected/found/
  // missing per kind, stage 3 sums files and detail records, stage 4 reports
  // per-collection counts. Flatten all three shapes into rows the header chips
  // and the matrix table can share.
  function workflowCoverageRows(coverage) {
    const rows = [];
    for (const [key, value] of Object.entries(coverage || {})) {
      const label = WORKFLOW_COVERAGE_LABELS[key] || key;
      if (typeof value === 'number') {
        rows.push({
          label,
          value: key === 'adventureLength' ? `${value} 字` : String(value),
          short: key === 'adventureLength' ? `${value} 字` : String(value),
          missing: 0,
          expected: false
        });
        continue;
      }
      if (!value || typeof value !== 'object') continue;
      const expected = Number.isFinite(value.expected) ? value.expected : null;
      const actual = Number.isFinite(value.found) ? value.found
        : Number.isFinite(value.detailed) ? value.detailed
          : null;
      const missing = Array.isArray(value.missing) ? value.missing : [];
      let text = '';
      if (expected != null) {
        text = actual == null ? `应有 ${expected}` : `已有 ${actual} / 应有 ${expected}`;
        if (missing.length) {
          text += `（缺 ${missing.slice(0, 6).join('、')}${missing.length > 6 ? '…' : ''}）`;
        }
      } else {
        text = Object.entries(value)
          .filter(([, item]) => typeof item === 'number')
          .map(([sub, item]) => `${WORKFLOW_COVERAGE_SUBLABELS[sub] || sub} ${item}`)
          .join(' · ');
      }
      rows.push({
        label,
        value: text,
        short: expected != null && actual != null ? `${actual}/${expected}` : text,
        missing: missing.length,
        expected: expected != null
      });
    }
    return rows;
  }

  function workflowCoverageChipsHtml(coverage) {
    const rows = workflowCoverageRows(coverage);
    if (!rows.length) return '';
    return `<div class="scenario-workflow-coverage">${rows
      .map((row) => `<span>${esc(row.label)} ${esc(row.short)}</span>`)
      .join('')}</div>`;
  }

  function workflowCoverageMatrixHtml(coverage) {
    const rows = workflowCoverageRows(coverage);
    if (!rows.length) return '';
    return `
      <table class="scenario-workflow-coverage-matrix">
        <tbody>${rows.map((row) => `
          <tr>
            <th>${esc(row.label)}</th>
            <td>${esc(row.value || '—')}</td>
            <td>${row.expected
              ? row.missing
                ? `<span class="badge badge-danger">缺 ${esc(row.missing)}</span>`
                : '<span class="badge">已覆盖</span>'
              : ''}</td>
          </tr>`).join('')}
        </tbody>
      </table>`;
  }

  function workflowClip(value, max) {
    const source = String(value == null ? '' : value);
    if (source.length <= max) return { text: source, clipped: false };
    return { text: source.slice(0, max), clipped: true };
  }

  function workflowMarkdownBlock(value, max) {
    const clip = workflowClip(value, max);
    if (!clip.text.trim()) return '';
    return `${DnD.renderMarkdown(clip.text)}${clip.clipped
      ? `<div class="tiny faint">…已截断，共 ${String(value).length} 字</div>`
      : ''}`;
  }

  function workflowTableHtml(headers, rows, emptyText) {
    if (!rows.length) return `<div class="empty">${esc(emptyText || '还没有内容。')}</div>`;
    return `
      <div class="scenario-workflow-table-wrap">
        <table class="scenario-workflow-table">
          <thead><tr>${headers.map((header) => `<th>${esc(header)}</th>`).join('')}</tr></thead>
          <tbody>${rows.map((cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>`;
  }

  function workflowVisibilityBadges(entity) {
    const badges = [];
    if (entity && entity.visibility === 'players') {
      badges.push('<span class="badge badge-human">玩家可见</span>');
    } else {
      badges.push('<span class="badge badge-ai">仅 DM 可见</span>');
    }
    if (entity && entity.secret === true) badges.push('<span class="badge badge-danger">秘密</span>');
    return badges.join('');
  }

  function workflowMetaSummary(meta) {
    const parts = [];
    for (const [key, value] of Object.entries(meta && typeof meta === 'object' ? meta : {})) {
      if (value == null || value === '') continue;
      if (Array.isArray(value)) {
        const items = value
          .map((item) => (item && typeof item === 'object' ? JSON.stringify(item) : String(item)))
          .slice(0, 6);
        if (items.length) parts.push(`${key}: ${items.join(' / ')}`);
      } else if (typeof value === 'object') {
        const flat = Object.entries(value)
          .filter(([, item]) => item != null && typeof item !== 'object')
          .map(([sub, item]) => `${sub} ${item}`)
          .join(' · ');
        if (flat) parts.push(`${key}: ${flat}`);
      } else {
        parts.push(`${key}: ${value}`);
      }
      if (parts.length >= 6) break;
    }
    return parts.join(' · ');
  }

  function workflowSessionTitleMap(outline) {
    return new Map((outline.sessions || []).map((session) => [
      session.id,
      `${session.number}. ${session.title}`
    ]));
  }

  function workflowEventLabelMap(outline, world) {
    const map = new Map();
    for (const event of [...(outline.events || []), ...(world.events || [])]) {
      if (event && event.id) map.set(event.id, event.label || event.id);
    }
    return map;
  }

  function workflowValidationOnlyHtml(validation) {
    if (!validation) return '';
    return workflowValidationHtml({ ...validation, coverage: null });
  }

  function workflowStageHeaderHtml(draft, stage, validation) {
    const entry = workflowStageEntry(draft, stage);
    const next = workflowNextStage(stage);
    const running = !!(APP.scenarioWorkflowJob && APP.scenarioWorkflowJob.running);
    const canNext = entry.status === 'ready' && !!next && !running;
    const index = workflowStageIndex(stage);
    return `
      <div class="scenario-preview-head">
        <div>
          <div class="badge-row">
            <span class="badge">阶段 ${index + 1} · ${esc(workflowStageLabel(stage))}</span>
            ${workflowBadgeHtml(entry.status)}
          </div>
          <h2 class="scenario-title">${esc(workflowDraftTitle(draft))}</h2>
          ${workflowCoverageChipsHtml(validation && validation.coverage)}
        </div>
        <div class="scenario-actions">
          <button class="btn btn-sm btn-ghost" type="button" data-action="scenario-workflow-back" ${running || index <= 0 ? 'disabled' : ''}>← 上一阶段</button>
          ${next
            ? `<button class="btn btn-primary" type="button" data-action="scenario-workflow-next" ${canNext ? '' : 'disabled'}>确认并进入${esc(workflowStageLabel(next))}</button>`
            : ''}
        </div>
      </div>
      ${entry.updatedAt ? `<div class="tiny faint">更新时间 ${esc(workflowTimeLabel(entry.updatedAt))}</div>` : ''}`;
  }

  // Jumping back reuses the registered "back" action: data-stage lets the
  // handler target any earlier stage without adding an action to the WIP
  // router slice.
  function workflowStaleBannerHtml(draft, stage) {
    const entry = workflowStageEntry(draft, stage);
    if (entry.status !== 'stale') return '';
    const index = workflowStageIndex(stage);
    const running = !!(APP.scenarioWorkflowJob && APP.scenarioWorkflowJob.running);
    const earlier = WORKFLOW_STAGES
      .slice(0, Math.max(0, index))
      .filter((candidate) => workflowStageEntry(draft, candidate).status !== 'pending');
    return `
      <div class="scenario-workflow-stale" role="status">
        <div>
          <b>本阶段需要重做</b>
          <span>上游阶段已修改，当前内容可能基于旧大纲；重新生成或跳回上游检查。</span>
        </div>
        <div class="scenario-workflow-stale-actions">
          ${earlier.map((candidate) => `<button class="btn btn-sm btn-ghost" type="button" data-action="scenario-workflow-back" data-stage="${attr(candidate)}" ${running ? 'disabled' : ''}>回到「${esc(workflowStageLabel(candidate))}」</button>`).join('')}
          <button class="btn btn-sm" type="button" data-action="scenario-workflow-revise" data-text="${attr(WORKFLOW_AUTO_FEEDBACK)}" ${running ? 'disabled' : ''}>重新生成本阶段</button>
        </div>
      </div>`;
  }

  function workflowEmptyStageHtml(draft, stage, validation) {
    const entry = workflowStageEntry(draft, stage);
    return `
      ${workflowValidationOnlyHtml(validation)}
      <div class="scenario-workflow-empty">
        <h3>${esc(workflowDraftTitle(draft))}</h3>
        <p>${entry.status === 'pending'
          ? `「${esc(workflowStageLabel(stage))}」阶段还没有生成。检查左侧草稿摘要后，在右侧对话里开始生成。`
          : `「${esc(workflowStageLabel(stage))}」阶段已有草稿但没有可预览的内容；继续用右侧对话补充。`}</p>
        ${entry.updatedAt ? `<p class="tiny faint">更新时间 ${esc(workflowTimeLabel(entry.updatedAt))}</p>` : ''}
      </div>`;
  }

  function workflowWorldEntityCardHtml(entity, kindLabel) {
    const meta = workflowMetaSummary(entity.meta);
    const clip = workflowClip(entity.body, 1200);
    return `
      <div class="scenario-workflow-card">
        <b>${esc(entity.title || entity.id || '未命名')}</b>
        <div class="badge-row">${workflowVisibilityBadges(entity)}<span class="badge">${esc(kindLabel)}</span></div>
        ${entity.summary ? `<p>${esc(entity.summary)}</p>` : ''}
        ${meta ? `<span class="scenario-workflow-entity-meta">${esc(meta)}</span>` : ''}
        ${clip.text.trim()
          ? `<details class="scenario-workflow-entity-body">
              <summary>正文${clip.clipped ? '（节选）' : ''}</summary>
              <div class="scenario-workflow-body">${DnD.renderMarkdown(clip.text)}</div>
            </details>`
          : ''}
      </div>`;
  }

  function workflowWorldEventCardHtml(event, sessionLabel, questLabel) {
    return `
      <div class="scenario-workflow-card">
        <b>${esc(event.label || event.id || '事件')}</b>
        <div class="badge-row">
          ${event.kind ? `<span class="badge">${esc(event.kind)}</span>` : ''}
          ${event.once === false ? '<span class="badge">可重复</span>' : ''}
        </div>
        <span class="tiny faint">${esc(sessionLabel || '未绑定 session')}${questLabel ? ` · ${esc(questLabel)}` : ''}</span>
        ${event.description ? `<p>${esc(event.description)}</p>` : ''}
      </div>`;
  }

  function workflowWorldTabHtml(title, list, render, hint) {
    if (!list.length) return '';
    return `
      <details class="scenario-workflow-tab" open>
        <summary>
          <b>${esc(title)}</b>
          <span class="badge">${list.length}</span>
          ${hint ? `<span class="tiny faint">${esc(hint)}</span>` : ''}
        </summary>
        <div class="scenario-workflow-entity-list">${list.map(render).join('')}</div>
      </details>`;
  }

  function workflowWorldSeedOverviewHtml(draft, data) {
    const outline = draft.stages?.outline?.data || {};
    const seed = data.seed || {};
    const worldSeed = data.worldSeed || {};
    const start = data.start || {};
    const sessions = outline.sessions || [];
    const quests = seed.quests || [];
    const clocks = Object.entries(seed.clocks || {});
    const books = seed.books || [];
    const startBits = [
      start.currentLocation && `地点 ${start.currentLocation}`,
      start.region && `区域 ${start.region}`,
      start.inWorldDate && `日期 ${start.inWorldDate}`,
      start.timeOfDay && `时段 ${start.timeOfDay}`,
      start.weather && `天气 ${start.weather}`
    ].filter(Boolean);
    return `
      <section class="scenario-workflow-section">
        <h3>世界概览</h3>
        <div class="scenario-workflow-coverage">
          <span>Session ${sessions.length}</span>
          <span>任务 ${quests.length}</span>
          <span>时钟 ${clocks.length}</span>
          <span>书籍 ${books.length}</span>
          <span>手札 ${(worldSeed.handouts || []).length}</span>
          <span>预设物品 ${(worldSeed.items || []).length}</span>
        </div>
        ${quests.length
          ? `<div class="scenario-workflow-line-list">${quests.map((quest) => `
              <div class="scenario-workflow-line">
                <b>${esc(quest.title || quest.id)}</b>
                <span class="badge ${quest.category === 'side' ? 'quest-category-side' : 'quest-category-main'}">${esc(quest.category === 'side' ? '支线' : '主线')}</span>
                <span class="tiny faint">${esc((quest.sessions || []).join(' · ') || '未绑定 session')}</span>
              </div>`).join('')}</div>`
          : '<div class="empty">还没有 seed.quests。</div>'}
        ${clocks.length
          ? `<div class="scenario-workflow-coverage">${clocks.map(([name, clock]) => `<span>${esc(clock.label || name)} ${esc(clock.value)} / ${esc(clock.max)}</span>`).join('')}</div>`
          : '<div class="tiny faint">没有世界时钟。</div>'}
        ${books.length
          ? `<div class="scenario-workflow-coverage">${books.map((book) => `<span>${esc(book.title || book.id)}${book.language ? ` · ${esc(book.language)}` : ''}</span>`).join('')}</div>`
          : '<div class="tiny faint">没有可阅读书籍。</div>'}
        <div class="scenario-workflow-line">
          <b>开始</b>
          <span class="tiny faint">${esc(startBits.join(' · ') || '还没有开始地点与时间')}</span>
        </div>
      </section>`;
  }

  function renderWorldStage(draft) {
    const entry = workflowStageEntry(draft, 'world');
    const validation = workflowValidationFor(draft, 'world');
    const header = workflowStageHeaderHtml(draft, 'world', validation);
    if (!entry.data) {
      return `${header}${workflowEmptyStageHtml(draft, 'world', validation)}`;
    }
    const data = entry.data;
    const worldSeed = data.worldSeed || {};
    const seed = data.seed || {};
    const events = Array.isArray(data.events) ? data.events : [];
    const start = data.start || {};
    const outline = draft.stages?.outline?.data || {};
    const sessionTitle = workflowSessionTitleMap(outline);
    const questTitle = new Map((seed.quests || []).map((quest) => [quest.id, quest.title]));
    const tabs = WORKFLOW_WORLD_KINDS
      .map(([plural, title, hint]) => workflowWorldTabHtml(
        title,
        Array.isArray(worldSeed[plural]) ? worldSeed[plural] : [],
        (entity) => workflowWorldEntityCardHtml(entity, title),
        hint
      ))
      .join('');
    const eventsTab = workflowWorldTabHtml(
      '事件',
      events,
      (event) => workflowWorldEventCardHtml(
        event,
        sessionTitle.get(event.sessionId),
        event.questId ? questTitle.get(event.questId) : ''
      ),
      '仅 DM 可见'
    );
    return `
      ${header}
      ${workflowValidationOnlyHtml(validation)}
      ${workflowCoverageMatrixHtml(validation && validation.coverage)}
      ${workflowWorldSeedOverviewHtml(draft, data)}
      <section class="scenario-workflow-section">
        <h3>世界实体</h3>
        ${tabs || eventsTab
          ? `<div class="scenario-workflow-tabs">${tabs}${eventsTab}</div>`
          : '<div class="empty">worldSeed 与事件都还是空的。</div>'}
      </section>
      ${start.opening
        ? `<section class="scenario-workflow-section">
            <h3>开场文本</h3>
            <div class="scenario-workflow-body">${workflowMarkdownBlock(start.opening, 4000)}</div>
          </section>`
        : ''}
      ${seed.dmNotes
        ? `<section class="scenario-workflow-section">
            <h3>DM 备注 <span class="badge badge-ai">仅 DM 可见</span></h3>
            <div class="scenario-workflow-body">${workflowMarkdownBlock(seed.dmNotes, 4000)}</div>
          </section>`
        : ''}`;
  }

  function workflowFileTreeHtml(files) {
    const paths = Object.keys(files || {}).sort();
    if (!paths.length) return '<div class="empty">还没有写入任何文件。</div>';
    const groups = [
      ['dm/', '仅 DM 可见', 'badge-ai', paths.filter((filePath) => filePath.startsWith('dm/'))],
      ['players/', '玩家可见', 'badge-human', paths.filter((filePath) => filePath.startsWith('players/'))],
      ['其他路径', '未归类', '', paths.filter((filePath) => !filePath.startsWith('dm/') && !filePath.startsWith('players/'))]
    ];
    return `
      <div class="scenario-workflow-file-tree">
        ${groups.filter(([, , , list]) => list.length).map(([group, label, kind, list]) => `
          <details class="scenario-workflow-file-group" open>
            <summary>
              <b>${esc(group)}</b>
              <span class="badge${kind ? ` ${kind}` : ''}">${esc(label)}</span>
              <span class="tiny faint">${list.length} 个文件</span>
            </summary>
            ${list.map((filePath) => {
              const body = String(files[filePath] || '');
              const preview = workflowClip(body, 6000);
              return `
                <details class="scenario-workflow-file">
                  <summary>
                    <span class="scenario-workflow-file-path">${esc(filePath)}</span>
                    <span class="tiny faint">${body.length} 字</span>
                  </summary>
                  <div class="scenario-workflow-file-preview">${DnD.renderMarkdown(preview.text)}${preview.clipped ? '<div class="tiny faint">…已截断</div>' : ''}</div>
                </details>`;
            }).join('')}
          </details>`).join('')}
      </div>`;
  }

  function workflowEventDetailCardHtml(detail, eventLabel) {
    return `
      <div class="scenario-workflow-card">
        <b>${esc(eventLabel || detail.eventId || '事件细节')}</b>
        <span class="tiny faint">${esc(detail.sessionId || '?')} · ${esc(detail.eventId || '?')}</span>
        ${detail.description ? `<p>${esc(detail.description)}</p>` : '<p class="tiny faint">缺少 description。</p>'}
        ${(detail.clues || []).length ? `<p class="tiny faint">线索：${esc(detail.clues.join('；'))}</p>` : ''}
        ${detail.alternatives ? `<p class="tiny faint">替代路径：${esc(detail.alternatives)}</p>` : ''}
        ${detail.failureForward ? `<p class="tiny faint">失败推进：${esc(detail.failureForward)}</p>` : ''}
      </div>`;
  }

  function workflowDetailCardsHtml(list, render, emptyText) {
    if (!list.length) return `<div class="empty">${esc(emptyText)}</div>`;
    return `<div class="scenario-workflow-grid">${list.map(render).join('')}</div>`;
  }

  function renderDetailsStage(draft) {
    const entry = workflowStageEntry(draft, 'details');
    const validation = workflowValidationFor(draft, 'details');
    const header = workflowStageHeaderHtml(draft, 'details', validation);
    if (!entry.data) {
      return `${header}${workflowEmptyStageHtml(draft, 'details', validation)}`;
    }
    const data = entry.data;
    const files = data.files || {};
    const worldDetails = data.worldDetails || [];
    const eventDetails = data.eventDetails || [];
    const checkDetails = data.checkDetails || [];
    const enemyDetails = data.enemyDetails || [];
    const bookDetails = data.bookDetails || [];
    const outline = draft.stages?.outline?.data || {};
    const world = draft.stages?.world?.data || {};
    const eventLabels = workflowEventLabelMap(outline, world);
    const worldDetailKinds = ['location', 'route', 'npc', 'faction', 'book', 'lore', 'handout'];
    return `
      ${header}
      ${workflowValidationOnlyHtml(validation)}
      ${workflowCoverageMatrixHtml(validation && validation.coverage)}
      <section class="scenario-workflow-section">
        <h3>细化数量</h3>
        <div class="scenario-workflow-coverage">
          <span>事件细化 ${eventDetails.length}</span>
          <span>检定细化 ${checkDetails.length}</span>
          <span>敌人细化 ${enemyDetails.length}</span>
          <span>书籍细化 ${bookDetails.length}</span>
          <span>世界细化 ${worldDetails.length}</span>
        </div>
      </section>
      <section class="scenario-workflow-section">
        <h3>文件树</h3>
        ${workflowFileTreeHtml(files)}
      </section>
      ${data.start?.opening
        ? `<section class="scenario-workflow-section">
            <h3>开场预览</h3>
            <div class="scenario-workflow-body">${workflowMarkdownBlock(data.start.opening, 4000)}</div>
          </section>`
        : ''}
      <section class="scenario-workflow-section">
        <h3>事件细节 <span class="badge badge-ai">仅 DM 可见</span></h3>
        ${workflowDetailCardsHtml(eventDetails, (detail) => workflowEventDetailCardHtml(detail, eventLabels.get(detail.eventId)), '还没有事件细节。')}
      </section>
      <section class="scenario-workflow-section">
        <h3>检定细节 <span class="badge badge-ai">仅 DM 可见</span></h3>
        ${workflowDetailCardsHtml(checkDetails, (check) => `
          <div class="scenario-workflow-card">
            <b>${esc(check.label || check.checkId || '检定')}</b>
            <span class="tiny faint">${esc(check.sessionId || '?')}${check.eventId ? ` · ${esc(eventLabels.get(check.eventId) || check.eventId)}` : ''}</span>
            ${check.success ? `<p>成功：${esc(check.success)}</p>` : ''}
            ${check.failure ? `<p>失败：${esc(check.failure)}</p>` : ''}
            ${check.note ? `<p class="tiny faint">${esc(check.note)}</p>` : ''}
          </div>`, '还没有检定细节。')}
      </section>
      <section class="scenario-workflow-section">
        <h3>敌人细节 <span class="badge badge-ai">仅 DM 可见</span></h3>
        ${workflowDetailCardsHtml(enemyDetails, (enemy) => `
          <div class="scenario-workflow-card">
            <b>${esc(enemy.label || enemy.enemyId || '敌人')}</b>
            <span class="tiny faint">${esc(enemy.sessionId || '?')}${enemy.eventId ? ` · ${esc(eventLabels.get(enemy.eventId) || enemy.eventId)}` : ''}</span>
            ${enemy.trigger ? `<p>触发：${esc(enemy.trigger)}</p>` : ''}
            ${enemy.notes ? `<p class="tiny faint">${esc(enemy.notes)}</p>` : ''}
          </div>`, '还没有敌人细节。')}
      </section>
      <section class="scenario-workflow-section">
        <h3>书籍细节</h3>
        ${workflowDetailCardsHtml(bookDetails, (book) => `
          <div class="scenario-workflow-card">
            <b>${esc(book.id)}</b>
            ${book.description ? `<p>${esc(book.description)}</p>` : '<p class="tiny faint">缺少描述。</p>'}
            ${book.possible_effects ? `<p class="tiny faint">可能效果：${esc(book.possible_effects)}</p>` : ''}
            <span class="tiny faint">${(book.discoveries || []).length} 条发现 · on_complete ${esc(workflowMetaSummary(book.onComplete) || '未设置')}</span>
          </div>`, '还没有书籍细节。')}
      </section>
      <section class="scenario-workflow-section">
        <h3>世界细化 <span class="badge badge-ai">仅 DM 可见</span></h3>
        ${worldDetailKinds.map((kind) => {
          const list = worldDetails.filter((detail) => detail.kind === kind);
          if (!list.length) return '';
          return `
            <details class="scenario-workflow-tab" open>
              <summary><b>${esc(kind)}</b><span class="badge">${list.length}</span></summary>
              <div class="scenario-workflow-entity-list">${list.map((detail) => `
                <div class="scenario-workflow-card">
                  <b>${esc(detail.id)}</b>
                  ${detail.body
                    ? `<div class="scenario-workflow-body">${workflowMarkdownBlock(detail.body, 1200)}</div>`
                    : '<p class="tiny faint">还没有正文。</p>'}
                </div>`).join('')}</div>
            </details>`;
        }).join('') || '<div class="empty">还没有世界细化。</div>'}
      </section>
      <section class="scenario-workflow-section">
        <h3>DM 备注 <span class="badge badge-ai">仅 DM 可见</span></h3>
        ${data.dmNotes
          ? `<div class="scenario-workflow-body">${workflowMarkdownBlock(data.dmNotes, 4000)}</div>`
          : '<div class="empty">还没有 DM 备注。</div>'}
      </section>`;
  }

  function workflowFallbackHtml(session, index) {
    const label = `Session ${session.id || index + 1}`;
    const fallback = session.fallback;
    if (!fallback) {
      return `
        <details class="scenario-workflow-fallback missing">
          <summary><b>${esc(label)}</b><span class="badge badge-danger">缺 fallback</span></summary>
          <div class="tiny faint">这个 session 没有 fallback 数值；系统会拒绝本阶段完成。</div>
        </details>`;
    }
    const xp = fallback.xp || {};
    const dc = fallback.dc || {};
    const enemies = fallback.enemy || {};
    const enemyRows = Object.entries(enemies).map(([role, template]) => {
      const range = (value) => `${value?.min ?? 0}–${value?.max ?? 0}`;
      const attacks = (template && Array.isArray(template.attacks) ? template.attacks : [])
        .map((attack) => `${attack.name} +${attack.bonus}（${(attack.damage || []).join('/')}）`)
        .join('；');
      return [
        esc(WORKFLOW_ENEMY_ROLE_LABELS[role] || role),
        esc(range(template?.cr)),
        esc(range(template?.xp)),
        esc(range(template?.hp)),
        esc(range(template?.ac)),
        `<span class="wrap">${esc(attacks || '—')}</span>`
      ];
    });
    return `
      <details class="scenario-workflow-fallback">
        <summary><b>${esc(label)}</b><span class="badge badge-human">fallback 完整</span><span class="tiny faint">XP ${Object.keys(xp).length} 档 · DC ${Object.keys(dc).length} 档</span></summary>
        <div class="scenario-workflow-fallback-body">
          <div class="scenario-workflow-fallback-chips">
            ${Object.entries(xp).map(([key, value]) => `<span class="badge">${esc(WORKFLOW_XP_LABELS[key] || key)} ${esc(value)}</span>`).join('')}
          </div>
          <div class="scenario-workflow-fallback-chips">
            ${Object.entries(dc).map(([key, value]) => `<span class="badge">${esc(WORKFLOW_DC_LABELS[key] || key)} DC ${esc(value)}</span>`).join('')}
          </div>
          ${workflowTableHtml(['角色', 'CR', 'XP', 'HP', 'AC', '攻击'], enemyRows, '没有敌人模板。')}
        </div>
      </details>`;
  }

  function renderStatsStage(draft) {
    const entry = workflowStageEntry(draft, 'stats');
    const validation = workflowValidationFor(draft, 'stats');
    const header = workflowStageHeaderHtml(draft, 'stats', validation);
    if (!entry.data) {
      return `${header}${workflowEmptyStageHtml(draft, 'stats', validation)}`;
    }
    const data = entry.data;
    const outline = draft.stages?.outline?.data || {};
    const world = draft.stages?.world?.data || {};
    const details = draft.stages?.details?.data || {};
    const worldSeed = world.worldSeed || {};
    const sessionTitle = workflowSessionTitleMap(outline);
    const eventLabel = workflowEventLabelMap(outline, world);
    const checkLabel = new Map((details.checkDetails || []).map((check) => [
      `${check.sessionId}:${check.checkId}`,
      check.label || check.checkId
    ]));
    const enemyLabel = new Map((details.enemyDetails || []).map((enemy) => [
      `${enemy.sessionId}:${enemy.enemyId}`,
      enemy.label || enemy.enemyId
    ]));
    const routeTitle = new Map((worldSeed.routes || []).map((route) => [route.id, route.title]));
    const locationTitle = new Map((worldSeed.locations || []).map((location) => [location.id, location.title]));
    const plan = Array.isArray(data.sessionPlan) ? data.sessionPlan : [];
    const warnings = Array.isArray(validation?.warnings) ? validation.warnings : [];
    const prominent = warnings.filter((warning) => /XP|DC|CR|预算|参考|数值|敌人|检定/i.test(warning));
    const rest = warnings.filter((warning) => !prominent.includes(warning));

    const sessionRows = plan.map((session) => {
      const keyEvents = session.keyEvents || [];
      const keyChecks = session.keyChecks || [];
      const keyEnemies = session.keyEnemies || [];
      const eventXp = keyEvents.reduce((sum, event) => sum + Math.max(0, Number(event.xp) || 0), 0);
      return [
        `<b>${esc(sessionTitle.get(session.id) || session.id || '?')}</b>`,
        esc(session.xpBudget || 0),
        `${esc(eventXp)} <span class="tiny faint">(${keyEvents.length} 事件)</span>`,
        esc(keyChecks.length),
        esc(keyEnemies.length),
        session.fallback ? '<span class="badge">完整</span>' : '<span class="badge badge-danger">缺失</span>'
      ];
    });

    const checkRows = plan.flatMap((session) => (session.keyChecks || []).map((check) => [
      esc(sessionTitle.get(session.id) || session.id || '?'),
      esc(checkLabel.get(`${session.id}:${check.id}`) || check.id || '?'),
      esc(check.type === 'save' ? '豁免' : '检定'),
      esc(DnD.ABILITY_ZH[check.ability] || check.ability || '—'),
      esc(check.skill || '—'),
      esc(check.dc)
    ]));

    const enemyRows = plan.flatMap((session) => (session.keyEnemies || []).map((enemy) => {
      const attacks = (enemy.attacks || [])
        .map((attack) => `${attack.name} +${attack.bonus} ${attack.damage}`)
        .join('；');
      return [
        esc(sessionTitle.get(session.id) || session.id || '?'),
        esc(enemyLabel.get(`${session.id}:${enemy.id}`) || enemy.id || '?'),
        esc(enemy.count),
        esc(WORKFLOW_ENEMY_ROLE_LABELS[enemy.role] || enemy.role),
        esc(enemy.cr),
        esc(enemy.xp),
        esc(enemy.hp),
        esc(enemy.ac),
        `<span class="wrap">${esc(attacks || '—')}</span>`
      ];
    }));

    const routeRows = (data.routes || []).map((route) => [
      esc(routeTitle.get(route.id) || route.id || '?'),
      esc(route.minutes),
      esc(route.danger === 'safe' ? '安全'
        : route.danger === 'unsafe' ? '危险'
          : route.danger || '—'),
      `${esc(route.encounterChance)}%`,
      esc((route.waypoints || []).length)
    ]);

    const locationRows = (data.locations || []).map((location) => [
      esc(locationTitle.get(location.id) || location.id || '?'),
      esc(location.threat || '—'),
      esc(location.level)
    ]);

    const questRows = (data.quests || []).map((quest) => [
      esc((seedQuestTitle(draft, quest.id)) || quest.id || '?'),
      esc(quest.xp),
      esc(quest.xpScope || 'party')
    ]);

    const bookRows = (data.books || []).map((book) => [
      esc(book.id),
      esc(book.minutes),
      esc(book.check?.dc ?? '—'),
      esc(book.save?.dc ?? '—'),
      esc(book.onComplete?.xp ?? '—')
    ]);

    return `
      ${header}
      ${prominent.length
        ? `<div class="notice bad scenario-workflow-prominent"><b>数值提醒</b>${prominent.map((warning) => `<div>· ${esc(warning)}</div>`).join('')}</div>`
        : ''}
      ${workflowValidationOnlyHtml(validation ? { ...validation, warnings: rest } : null)}
      ${workflowCoverageMatrixHtml(validation && validation.coverage)}
      <section class="scenario-workflow-section">
        <h3>Session 数值</h3>
        ${workflowTableHtml(['Session', 'XP 预算', '事件 XP', '检定', '敌人', 'Fallback'], sessionRows, '还没有 session 数值行。')}
      </section>
      <section class="scenario-workflow-section">
        <h3>关键检定</h3>
        ${workflowTableHtml(['Session', '检定', '类型', '属性', '技能', 'DC'], checkRows, '还没有关键检定。')}
      </section>
      <section class="scenario-workflow-section">
        <h3>关键敌人 <span class="badge badge-ai">仅 DM 可见</span></h3>
        ${workflowTableHtml(['Session', '敌人', '数量', '角色', 'CR', 'XP', 'HP', 'AC', '攻击'], enemyRows, '还没有关键敌人。')}
      </section>
      <section class="scenario-workflow-section">
        <h3>Fallback 数值</h3>
        ${plan.length ? plan.map((session, index) => workflowFallbackHtml(session, index)).join('') : '<div class="empty">还没有 fallback。</div>'}
      </section>
      <section class="scenario-workflow-section">
        <h3>路线</h3>
        ${workflowTableHtml(['路线', '分钟', '危险', '遭遇率', '路点'], routeRows, '还没有路线数值。')}
      </section>
      <section class="scenario-workflow-section">
        <h3>地点难度</h3>
        ${workflowTableHtml(['地点', '威胁', '等级'], locationRows, '还没有地点难度。')}
      </section>
      <section class="scenario-workflow-section">
        <h3>任务与书籍</h3>
        ${workflowTableHtml(['任务', 'XP', '范围'], questRows, '还没有任务数值。')}
        ${workflowTableHtml(['书籍', '分钟', '检定 DC', '豁免 DC', '完成 XP'], bookRows, '还没有书籍数值。')}
      </section>`;
  }

  function seedQuestTitle(draft, id) {
    const seed = draft.stages?.world?.data?.seed || {};
    const quest = (seed.quests || []).find((entry) => entry.id === id);
    return quest ? quest.title : '';
  }
