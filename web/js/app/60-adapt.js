  /* ------------------------------------------------------------------ */
  /* Adaptation / party builder                                         */
  /* ------------------------------------------------------------------ */

  const ADAPT_VERDICT_LABELS = {
    good: '适配良好',
    warning: '需要调整',
    blocked: '明显冲突'
  };
  const ADAPT_SEVERITY_LABELS = {
    blocker: '冲突',
    warning: '注意',
    info: '建议'
  };

  function adaptProfile() {
    return DnD.ApiConfig.resolve(APP.settings.assignments.adapt);
  }

  function adaptTeamKey() {
    return `${APP.adaptScenario?.id || ''}|${APP.adaptTeam.map((e) => `${e.card.id}:${e.controller}`).join(',')}`;
  }

  function adaptCardById(id) {
    return APP.adaptTeam.find((entry) => entry.card.id === id)?.card || null;
  }

  async function openAdaptationScreen(options) {
    const opts = options || {};
    closeAllModals();
    closeSidebar();
    APP.adaptScreenOpen = true;
    APP.adaptReturn = false;
    APP.characterScreenOpen = false;
    APP.scenarioScreenOpen = false;
    $('#characterScreen')?.classList.add('hidden');
    $('#scenarioScreen')?.classList.add('hidden');
    if (!DnD.Scenario.info().initialized) await DnD.Scenario.init();
    if (!DnD.Character.info().initialized) await DnD.Character.init();
    const scenarios = DnD.Scenario.list();
    const wanted = opts.scenarioId || APP.adaptSelectedScenarioId || APP.game?.scenario?.id || '';
    APP.adaptSelectedScenarioId = scenarios.some((s) => s.id === wanted) ? wanted : (scenarios[0]?.id || '');
    APP.adaptScenario = APP.adaptSelectedScenarioId ? await DnD.Scenario.get(APP.adaptSelectedScenarioId) : null;
    if (opts.keepTeam === false) APP.adaptTeam = [];
    if (APP.adaptScenario) {
      const scenarioRuleset = DnD.Ruleset.normalizeId(APP.adaptScenario.rulesetId);
      APP.adaptTeam = APP.adaptTeam.filter((entry) => DnD.Ruleset.normalizeId(entry.card?.rulesetId) === scenarioRuleset);
    }
    $('#adaptScreen')?.classList.remove('hidden');
    renderAdaptationScreen();
    const screen = $('#adaptScreen');
    if (screen) screen.scrollTop = 0;
  }

  function closeAdaptationScreen() {
    APP.adaptScreenOpen = false;
    APP.adaptReturn = false;
    $('#adaptScreen')?.classList.add('hidden');
    if (APP.game) renderAll();
    else renderStartScreen();
  }

  function adaptScenarioListItemsHtml() {
    const all = DnD.Scenario.list();
    const q = String(APP.adaptFilter || '').toLowerCase();
    const filtered = all.filter((s) => {
      if (!q) return true;
      return [s.title, s.subtitle, s.premise, s.tags.join(' ')].join(' ').toLowerCase().includes(q);
    });
    if (!filtered.length) {
      return `<div class="empty">${all.length ? '没有匹配的剧本。' : '剧本库还是空的。先导入或创作一个剧本。'}</div>`;
    }
    return filtered.map((s) => scenarioCardHtml(s, {
      action: 'adapt-select-scenario',
      selectedId: APP.adaptSelectedScenarioId,
      preferPremise: true
    })).join('');
  }

  function renderAdaptListOnly() {
    const list = $('#adaptScenarioList');
    if (list) list.innerHTML = adaptScenarioListItemsHtml();
  }

  async function selectAdaptScenario(id) {
    if (!id || id === APP.adaptSelectedScenarioId) return;
    APP.adaptSelectedScenarioId = id;
    APP.adaptScenario = await DnD.Scenario.get(id);
    const scenarioRuleset = DnD.Ruleset.normalizeId(APP.adaptScenario?.rulesetId);
    const before = APP.adaptTeam.length;
    APP.adaptTeam = APP.adaptTeam.filter((entry) => DnD.Ruleset.normalizeId(entry.card?.rulesetId) === scenarioRuleset);
    if (APP.adaptTeam.length !== before) {
      toast(`已移除 ${before - APP.adaptTeam.length} 张规则包与剧本不符的角色`, 'bad');
    }
    APP.adaptEvaluation = null;
    APP.adaptError = '';
    renderAdaptationScreen();
  }

  function adaptAgentCardHtml() {
    const ready = adaptReady();
    return agentCardHtml({
      binding: APP.settings.assignments.adapt,
      ready,
      title: '适配专家 agent',
      apiAction: 'adapt-open-api',
      actions: `
        <button class="btn btn-sm" type="button" data-action="adapt-evaluate" ${ready && APP.adaptScenario && APP.adaptTeam.length && !APP.adaptBusy ? '' : 'disabled'}>检查适配</button>
        <button class="btn btn-sm" type="button" data-action="adapt-open-library">角色库</button>`,
      hint: '只读取玩家可见的剧本信息和角色卡；不读取 dm/ 秘密或密钥。'
    });
  }

  function adaptIssuesFor(id) {
    const evaluation = (APP.adaptEvaluation?.issues || []).filter((i) => i.characterId === id);
    if (!APP.adaptScenario || !APP.adaptTeam.length) return evaluation;
    const local = DnD.Adapt.localAdvice(APP.adaptScenario, APP.adaptTeam)
      .issues.filter((i) => i.characterId === id);
    return [...evaluation, ...local];
  }

  function adaptTeamHtml() {
    const status = DnD.Adapt.controllerStatus(APP.adaptTeam);
    if (!APP.adaptTeam.length) {
      return `
        <div class="adapt-empty">
          <div class="adapt-empty-mark">👥</div>
          <b>还没有角色</b>
          <p class="muted">队伍必须有且仅有 1 名玩家控制的角色；AI 队友和 DM 同伴可以自由添加。</p>
          <div class="form-actions">
            <button class="btn btn-primary" type="button" data-action="adapt-add-character">＋ 添加角色</button>
            <button class="btn" type="button" data-action="adapt-open-library">打开角色库</button>
          </div>
        </div>`;
    }
    const rows = APP.adaptTeam.map((entry) => {
      const card = DnD.Character.normalize(entry.card);
      const issues = adaptIssuesFor(card.id);
      const blocking = issues.some((i) => i.severity === 'blocker');
      const warning = issues.some((i) => i.severity === 'warning');
      const adapting = APP.adaptAdaptingId === card.id;
      const pack = DnD.Ruleset.get(card.rulesetId) || DnD.Ruleset.default();
      const generic = pack.id !== 'dnd5e';
      return `
        <div class="adapt-row ${entry.controller === 'human' ? 'main' : ''} ${blocking ? 'bad' : warning ? 'warn' : ''}">
          <div class="avatar">${esc(initials(card.name))}</div>
          <div class="adapt-main">
            <div class="adapt-line">
              <b>${esc(card.name)}</b>
              ${entry.controller === 'human' ? '<span class="badge badge-human">主控玩家</span>' : ''}
              ${issues.length ? `<span class="badge ${blocking ? 'badge-danger' : 'badge-ai'}">${issues.length} 条适配提示</span>` : ''}
            </div>
            <div class="adapt-sub">${generic ? `${esc(pack.name)} · ${esc(card.background || '通用')} · HP ${DnD.intOr(card.resources?.hp?.max, card.combat.hp.max)}` : `${esc(pack.name)} · ${esc(card.race)} ${esc(card.class)} ${card.level} · ${esc(card.background || '通用')} · HP ${card.combat.hp.max} · AC ${card.combat.ac}`}</div>
            ${card.card.concept ? `<div class="adapt-concept">${esc(card.card.concept)}</div>` : ''}
            ${issues.length ? `<div class="adapt-row-issues">${issues.map((i) => `<div class="${i.severity}"><b>${esc(ADAPT_SEVERITY_LABELS[i.severity] || i.severity)}</b> ${esc(i.title)}</div>`).join('')}</div>` : ''}
          </div>
          <div class="adapt-controls">
            <select class="select adapt-controller" data-adapt-controller="${attr(card.id)}" aria-label="控制者" ${adapting ? 'disabled' : ''}>
              <option value="human" ${entry.controller === 'human' ? 'selected' : ''}>玩家控制（主控）</option>
              <option value="ai" ${entry.controller === 'ai' ? 'selected' : ''}>AI 玩家（subagent）</option>
              <option value="dm" ${entry.controller === 'dm' ? 'selected' : ''}>DM 同伴</option>
            </select>
            <button class="btn btn-xs" type="button" data-action="adapt-character" data-id="${attr(card.id)}" ${adapting || APP.adaptBusy ? 'disabled' : ''}>${adapting ? '适配中…' : '让 agent 适配'}</button>
            <button class="btn btn-xs btn-ghost" type="button" data-action="adapt-remove-character" data-id="${attr(card.id)}" ${adapting ? 'disabled' : ''}>移除</button>
          </div>
        </div>`;
    }).join('');
    return `
      <div class="adapt-team-head">
        <div>
          <div class="api-section-title">队伍 <span class="faint">${status.total} 人</span></div>
          <div class="tiny ${status.ok ? 'good' : 'bad'}">${status.ok ? '主控角色：1 人' : status.problems.join(' ')}</div>
        </div>
        <span class="spacer"></span>
        <button class="btn btn-sm" type="button" data-action="adapt-add-character">＋ 添加角色</button>
      </div>
      <div class="adapt-team">${rows}</div>`;
  }

  function adaptLocalAdviceHtml() {
    if (!APP.adaptScenario || !APP.adaptTeam.length) return '';
    const local = DnD.Adapt.localAdvice(APP.adaptScenario, APP.adaptTeam);
    if (!local.issues.length && !local.partyAdvice.length) {
      return '<div class="adapt-local ok">本地检查：没有发现等级、人数或基础定位问题。</div>';
    }
    const items = [
      ...local.issues.map((i) => ({ ...i, kind: 'character' })),
      ...local.partyAdvice
    ];
    return `
      <div class="adapt-local">
        <div class="adapt-local-title">本地快速检查</div>
        ${items.map((item) => `<div class="adapt-local-item ${item.severity || 'info'}"><b>${esc(item.title)}</b>${item.detail ? `<span>${esc(item.detail)}</span>` : ''}</div>`).join('')}
      </div>`;
  }

  function adaptEvaluationHtml() {
    if (APP.adaptBusy) {
      return `<div class="adapt-eval busy"><div class="scenario-job-status">适配专家正在评估剧本、角色和控制者…</div><div class="hint">只会使用玩家可见的剧本信息。</div><div class="form-actions"><button class="btn btn-sm btn-ghost" type="button" data-action="adapt-cancel-job">停止评估</button></div></div>`;
    }
    const ev = APP.adaptEvaluation;
    if (!ev) {
      return `
        ${APP.adaptError ? `<div class="notice bad">${esc(APP.adaptError)}</div>` : ''}
        <div class="adapt-eval empty">
          <div>
            <b>还没有适配评估</b>
            <p class="muted">适配专家会检查时代/世界观、等级范围、队伍人数、职业搭配、调查与治疗能力。</p>
          </div>
          <button class="btn btn-primary" type="button" data-action="adapt-evaluate" ${adaptReady() && APP.adaptScenario && APP.adaptTeam.length && !APP.adaptBusy ? '' : 'disabled'}>让适配专家评估</button>
        </div>`;
    }
    const issues = ev.issues || [];
    const advice = ev.partyAdvice || [];
    const issueHtml = issues.length
      ? issues.map((i) => {
          const card = i.characterId ? adaptCardById(i.characterId) : null;
          return `
            <div class="adapt-issue ${i.severity}">
              <div class="adapt-issue-head">
                <span class="badge ${i.severity === 'blocker' ? 'badge-danger' : 'badge-ai'}">${esc(ADAPT_SEVERITY_LABELS[i.severity] || i.severity)}</span>
                <b>${esc(i.title)}</b>
                ${card ? `<span class="faint">· ${esc(card.name)}</span>` : ''}
              </div>
              ${i.detail ? `<div class="adapt-issue-detail">${esc(i.detail)}</div>` : ''}
              ${i.fixHint ? `<div class="adapt-issue-fix">建议：${esc(i.fixHint)}</div>` : ''}
              ${card ? `<button class="btn btn-xs" type="button" data-action="adapt-character" data-id="${attr(card.id)}" ${APP.adaptAdaptingId === card.id ? 'disabled' : ''}>${APP.adaptAdaptingId === card.id ? '适配中…' : '创建适配版角色'}</button>` : ''}
            </div>`;
        }).join('')
      : '<div class="adapt-local ok">适配专家没有发现角色与剧本的明显冲突。</div>';
    const adviceHtml = advice.length
      ? advice.map((a) => `<div class="adapt-advice ${a.severity}"><b>${esc(a.title)}</b><span>${esc(a.detail)}</span></div>`).join('')
      : '<div class="tiny faint">没有额外的队伍建议。</div>';
    return `
      ${APP.adaptError ? `<div class="notice bad">${esc(APP.adaptError)}</div>` : ''}
      <div class="adapt-eval">
        <div class="adapt-eval-head">
          <div class="adapt-score ${ev.verdict}"><span>${ev.score}</span><small>/100</small></div>
          <div class="adapt-eval-main">
            <div class="adapt-verdict ${ev.verdict}">${esc(ADAPT_VERDICT_LABELS[ev.verdict] || ev.verdict)}</div>
            <div class="adapt-summary">${esc(ev.summary || '—')}</div>
          </div>
          <button class="btn btn-xs btn-ghost" type="button" data-action="adapt-evaluate" ${APP.adaptBusy ? 'disabled' : ''}>重新评估</button>
        </div>
        ${ev.forceStartRisk ? `<div class="notice bad adapt-risk"><b>强行开局风险</b>：${esc(ev.forceStartRisk)}</div>` : ''}
        <div class="adapt-block">
          <div class="adapt-block-title">角色适配问题</div>
          ${issueHtml}
        </div>
        <div class="adapt-block">
          <div class="adapt-block-title">队伍建议</div>
          ${adviceHtml}
        </div>
      </div>`;
  }

  function renderAdaptationScreen() {
    const screen = $('#adaptScreen');
    if (!screen || !APP.adaptScreenOpen) return;
    const scenario = APP.adaptScenario;
    const status = DnD.Adapt.controllerStatus(APP.adaptTeam);
    const canStart = !!scenario && status.ok && !APP.adaptBusy && !APP.adaptAdaptingId;
    const startLabel = !scenario ? '先选择剧本'
      : !status.ok ? '先指定主控角色'
      : APP.adaptEvaluation && (APP.adaptEvaluation.verdict !== 'good' || (APP.adaptEvaluation.issues || []).some((i) => i.severity === 'blocker' || i.severity === 'warning'))
        ? '强行开局'
        : APP.adaptEvaluation ? '开始冒险' : '直接开局';
    const scenarioMain = !scenario
      ? `<div class="scenario-empty"><div class="scenario-empty-mark">🧭</div><h2>先选择剧本</h2><p class="muted">从左侧选择剧本，或导入一个剧本 JSON。适配专家只会读取玩家可见信息。</p><div class="form-actions"><button class="btn btn-primary" type="button" data-action="adapt-import-scenario">导入剧本 JSON</button></div></div>`
      : `
        <div class="scenario-preview-head">
          <div>
            <div class="badge-row">
              <span class="badge">${esc(rulesetName(scenario.rulesetId))}</span>
              <span class="badge ${scenarioOriginBadge(scenario.origin)}">${esc(scenarioOriginLabel(scenario.origin))}</span>
              <span class="badge">${esc(scenarioLevelLabel(scenario.level))}</span>
              <span class="badge">${esc(scenario.players)} 人</span>
              <span class="badge">${esc(scenario.sessions || '—')} 场</span>
            </div>
            <h2 class="scenario-title">${esc(scenario.title)}</h2>
            ${scenario.subtitle ? `<div class="scenario-subtitle">${esc(scenario.subtitle)}</div>` : ''}
            <div class="scenario-tags">${(scenario.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
          </div>
          <div class="scenario-actions">
            <button class="btn" type="button" data-action="adapt-import-scenario">导入其他剧本</button>
          </div>
        </div>
        <div class="scenario-premise">${DnD.renderMarkdown(scenario.premise || '')}</div>
        <div class="scenario-meta-grid">
          <div><span>规则包</span><b>${esc(rulesetName(scenario.rulesetId))}</b></div>
          <div><span>战斗 / 调查</span><b>${esc(scenario.tone || '未标注')}</b></div>
          <div><span>开场地点</span><b>${esc(scenario.start?.currentLocation || '—')}</b></div>
          <div><span>等级范围</span><b>${esc(scenarioLevelLabel(scenario.level))}</b></div>
        </div>
        <div class="adapt-section">${adaptTeamHtml()}</div>
        <div class="adapt-section">
          <div class="adapt-section-head">
            <div>
              <div class="api-section-title">生存资源</div>
              <div class="tiny faint">可选规则；关闭时 DM 不会看到饱腹/精力相关规则。</div>
            </div>
          </div>
          <label class="checkbox">
            <input type="checkbox" id="adaptSurvival" ${APP.adaptSurvival ? 'checked' : ''}>
            启用生存资源（饱腹 / 精力）
          </label>
          <div class="hint">按游戏时间衰减；食物/休息补充；低值后果由 DM 裁决。</div>
        </div>
        <div class="adapt-section">
          <div class="adapt-section-head">
            <div>
              <div class="api-section-title">适配评估</div>
              <div class="tiny faint">剧本世界观、角色背景、等级、职业搭配与控制者构成</div>
            </div>
            <span class="spacer"></span>
            <button class="btn btn-sm" type="button" data-action="adapt-evaluate" ${adaptReady() && APP.adaptTeam.length && !APP.adaptBusy ? '' : 'disabled'}>${APP.adaptBusy ? '评估中…' : '重新评估'}</button>
          </div>
          ${adaptEvaluationHtml()}
          ${!APP.adaptEvaluation ? adaptLocalAdviceHtml() : ''}
        </div>
        <div class="adapt-footer">
          <div>
            <div class="tiny ${status.ok ? 'good' : 'bad'}">${status.ok ? `主控角色：${APP.adaptTeam.find((e) => e.controller === 'human')?.card.name || ''}` : status.problems.join(' ')}</div>
            <div class="hint">必须有且仅有 1 名玩家控制角色。AI 队友和 DM 同伴可以不限数量（最多 ${DnD.Adapt.MAX_TEAM} 人）。</div>
          </div>
          <span class="spacer"></span>
          <button class="btn btn-primary" type="button" data-action="adapt-start" ${canStart ? '' : 'disabled'}>${startLabel}</button>
        </div>`;
    screen.innerHTML = `
      <div class="scenario-shell adapt-shell">
        <header class="scenario-topbar">
          <button class="btn btn-ghost" type="button" data-action="adapt-back">← 返回</button>
          <div class="api-brand">
            <div class="brand-mark">🧭</div>
            <div>
              <h1>开始新战役</h1>
              <div class="api-sub">选择剧本、组建队伍、指定唯一主控角色，再让 DM 开局</div>
            </div>
          </div>
          <span class="spacer"></span>
          <button class="btn" type="button" data-action="adapt-add-character">＋ 添加角色</button>
          <button class="btn" type="button" data-action="adapt-evaluate" ${adaptReady() && scenario && APP.adaptTeam.length && !APP.adaptBusy ? '' : 'disabled'}>${APP.adaptBusy ? '评估中…' : '评估适配'}</button>
          <button class="btn btn-primary" type="button" data-action="adapt-start" ${canStart ? '' : 'disabled'}>${startLabel}</button>
        </header>
        <div class="scenario-layout">
          <aside class="scenario-side">
            ${adaptAgentCardHtml()}
            <input class="input" id="adaptFilter" placeholder="过滤剧本…" value="${attr(APP.adaptFilter || '')}" autocomplete="off">
            <div class="scenario-list" id="adaptScenarioList">${adaptScenarioListItemsHtml()}</div>
            <button class="btn btn-sm btn-ghost" type="button" data-action="adapt-import-scenario">导入剧本 JSON</button>
            <div class="tiny faint">剧本不会创建角色；队伍来自角色库。</div>
          </aside>
          <main class="scenario-main">${characterDraftBannerHtml()}${scenarioMain}</main>
        </div>
      </div>`;
  }

  function openAdaptationAddModal() {
    openModal({
      title: '添加角色到队伍',
      subtitle: '先加入角色，再在队伍里指定玩家控制、AI 玩家或 DM 同伴。',
      size: 'modal-lg',
      body: `
        <div class="character-choices">
          <button class="character-choice" type="button" data-action="adapt-add-library">
            <b>🗂 从角色库选择</b>
            <span>${DnD.Character.list().length} 张独立角色卡可用。</span>
          </button>
          <button class="character-choice" type="button" data-action="adapt-add-expert">
            <b>✦ 让角色专家创建</b>
            <span>${APP.adaptScenario ? `根据《${esc(APP.adaptScenario.title)}》的玩家可见背景创建。` : '先选择剧本后可用剧情模式。'}</span>
          </button>
          <button class="character-choice" type="button" data-action="adapt-add-manual">
            <b>📝 手填角色卡</b>
            <span>直接填写，保存后自动加入队伍。</span>
          </button>
          <button class="character-choice" type="button" data-action="adapt-import-character">
            <b>📥 导入角色 JSON</b>
            <span>导入后自动加入队伍，并保存到角色库。</span>
          </button>
        </div>
      `,
      footer: `<span class="tiny faint">队伍必须恰好有 1 名玩家控制角色；添加时会自动分配。</span><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="modal-close">取消</button>`
    });
  }

  function openAdaptationCharacterPicker() {
    const selected = new Set(APP.adaptTeam.map((e) => e.card.id));
    const cards = DnD.Character.list();
    if (!cards.length) {
      openModal({
        title: '从角色库选择',
        body: `<div class="empty">角色库还是空的。先创建一个角色，再回来组建队伍。</div>`,
        footer: `<button class="btn btn-primary" type="button" data-action="adapt-add-manual">手填角色</button><button class="btn" type="button" data-action="adapt-open-library">打开角色库</button><button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>`
      });
      return;
    }
    const scenarioRuleset = DnD.Ruleset.normalizeId(APP.adaptScenario?.rulesetId);
    const rows = cards.map((c) => {
      const taken = selected.has(c.id);
      const mismatch = DnD.Ruleset.normalizeId(c.rulesetId) !== scenarioRuleset;
      return characterPickRowHtml(c, {
        action: 'adapt-pick-character',
        disabled: taken || mismatch,
        badge: taken ? '已加入' : mismatch ? '规则包不符' : '加入'
      });
    }).join('');
    openModal({
      title: '从角色库加入队伍',
      subtitle: '没有主控角色时，第一个加入的角色默认为玩家控制；之后默认 AI 队友。规则包不符的角色会标记为阻塞，需先用适配专家转换。',
      size: 'modal-lg',
      body: `<div class="character-pick-list">${rows}</div>`,
      footer: `<button class="btn btn-ghost" type="button" data-action="modal-close">完成</button>`
    });
  }

  function addCardToAdaptation(card, controller) {
    const normalized = DnD.Character.normalize(card);
    if (APP.adaptTeam.some((entry) => entry.card.id === normalized.id)) {
      toast('这个角色已经在队伍里');
      return null;
    }
    if (APP.adaptTeam.length >= DnD.Adapt.MAX_TEAM) {
      toast(`队伍最多 ${DnD.Adapt.MAX_TEAM} 人`, 'bad');
      return null;
    }
    const scenarioRuleset = DnD.Ruleset.normalizeId(APP.adaptScenario?.rulesetId);
    if (APP.adaptScenario && DnD.Ruleset.normalizeId(normalized.rulesetId) !== scenarioRuleset) {
      toast(`《${normalized.name}》使用 ${rulesetName(normalized.rulesetId)}，剧本使用 ${rulesetName(scenarioRuleset)}；请先创建同规则包角色`, 'bad');
      return null;
    }
    const status = DnD.Adapt.controllerStatus(APP.adaptTeam);
    let ctrl = ['human', 'ai', 'dm'].includes(controller) ? controller : (status.humanCount === 0 ? 'human' : 'ai');
    if (ctrl === 'human' && status.humanCount > 0) {
      ctrl = 'ai';
      toast('已有主控角色；新角色默认为 AI 队友');
    }
    APP.adaptTeam.push({ card: normalized, controller: ctrl });
    APP.adaptEvaluation = null;
    APP.adaptError = '';
    return ctrl;
  }

  function removeAdaptCharacter(id) {
    APP.adaptTeam = APP.adaptTeam.filter((entry) => entry.card.id !== id);
    APP.adaptEvaluation = null;
    APP.adaptError = '';
    renderAdaptationScreen();
  }

  function setAdaptController(id, controller) {
    const entry = APP.adaptTeam.find((e) => e.card.id === id);
    if (!entry) return;
    if (!['human', 'ai', 'dm'].includes(controller)) return;
    if (controller === 'human') {
      for (const other of APP.adaptTeam) {
        if (other !== entry && other.controller === 'human') {
          other.controller = 'ai';
          toast(`已把《${other.card.name}》改为 AI 队友；主控角色只能有一个`);
        }
      }
    }
    entry.controller = controller;
    APP.adaptEvaluation = null;
    APP.adaptError = '';
    renderAdaptationScreen();
  }

  function callAdaptAgent(messages, signal) {
    return callRoleAgent('adapt', messages, signal);
  }

  function repairAdaptedCard(card, signal) {
    return repairCardWithAgent(
      card,
      (messages) => callAdaptAgent(messages, signal),
      DnD.Adapt.systemPrompt(),
      DnD.Adapt.repairPrompt,
      '适配角色卡校验失败',
      DnD.Adapt.adaptationProblems
    );
  }

  async function runAdaptationEvaluation() {
    if (APP.adaptBusy) return;
    if (!APP.adaptScenario) return toast('先选择一个剧本', 'bad');
    if (!APP.adaptTeam.length) return toast('先添加至少一个角色', 'bad');
    if (!adaptReady()) {
      toast('先配置适配专家模型', 'bad');
      openApiScreen();
      return;
    }
    const key = adaptTeamKey();
    const job = { running: true, controller: new AbortController() };
    APP.adaptJob = job;
    APP.adaptBusy = true;
    APP.adaptError = '';
    renderAdaptationScreen();
    try {
      const messages = [
        { role: 'system', content: DnD.Adapt.systemPrompt() },
        { role: 'user', content: DnD.Adapt.evaluationPrompt({ scenario: APP.adaptScenario, team: APP.adaptTeam }) }
      ];
      const { value: evaluation } = await requestParsed(
        (msgs) => callAdaptAgent(msgs, job.controller.signal),
        messages,
        DnD.Adapt.parseEvaluation,
        '上一条回复无法解析。请只输出一个合法的 <fitting_json>...</fitting_json>，不要解释。'
      );
      if (job.controller.signal.aborted) return;
      if (key !== adaptTeamKey()) {
        toast('评估期间队伍或剧本已变化；结果已丢弃，请重新评估', 'bad');
      } else {
        APP.adaptEvaluation = evaluation;
        toast(`适配评估完成：${ADAPT_VERDICT_LABELS[evaluation.verdict] || evaluation.verdict}`);
      }
    } catch (e) {
      if (job.controller.signal.aborted) return;
      APP.adaptError = DnD.API.friendlyError(e);
      toast('适配评估失败，见页面提示', 'bad');
    } finally {
      if (APP.adaptJob === job) {
        APP.adaptBusy = false;
        APP.adaptJob = null;
        renderAdaptationScreen();
      }
    }
  }

  async function adaptCharacterToScenario(id) {
    if (APP.adaptAdaptingId) return;
    const scenario = APP.adaptScenario;
    const entry = APP.adaptTeam.find((e) => e.card.id === id);
    if (!scenario || !entry) return;
    if (!adaptReady()) {
      toast('先配置适配专家模型', 'bad');
      openApiScreen();
      return;
    }
    const original = DnD.Character.normalize(entry.card);
    const issues = [
      ...adaptIssuesFor(id),
      ...DnD.Adapt.localAdvice(scenario, APP.adaptTeam).issues.filter((i) => i.characterId === id)
    ];
    APP.adaptAdaptingId = id;
    APP.adaptError = '';
    renderAdaptationScreen();
    try {
      const messages = [
        { role: 'system', content: DnD.Adapt.systemPrompt() },
        { role: 'user', content: DnD.Adapt.adaptationPrompt({ scenario, character: original, issues }) }
      ];
      const { value: parsed } = await requestParsed(
        (msgs) => callAdaptAgent(msgs),
        messages,
        DnD.Adapt.parseAdapted,
        '上一条回复无法解析。请只输出完整的 <character_json>...</character_json>，不要解释。'
      );
      const adapted = await repairAdaptedCard(parsed);
      const profile = adaptProfile();
      const clean = DnD.Character.normalize(adapted);
      if (clean.name === original.name) clean.name = `${original.name}（适配版）`;
      clean.card = {
        ...clean.card,
        mode: 'scenario',
        concept: clean.card.concept || original.card.concept,
        tags: [...new Set([...(original.card.tags || []), ...(clean.card.tags || [])])].slice(0, 12),
        scenarioId: scenario.id,
        scenarioTitle: scenario.title,
        scenarioLevel: `${scenario.level?.min ?? 1}–${scenario.level?.max ?? 3}`,
        origin: {
          kind: 'agent',
          model: profile?.model || '',
          providerId: profile?.providerId || '',
          notes: `适配自《${original.name}》；原角色卡保留在角色库。用于《${scenario.title}》。`,
          createdAt: DnD.nowIso()
        }
      };
      const saved = await DnD.Character.save(clean, { asNew: true });
      const idx = APP.adaptTeam.findIndex((e) => e.card.id === id);
      if (idx >= 0) APP.adaptTeam[idx] = { card: saved, controller: entry.controller };
      APP.adaptEvaluation = null;
      toast(`已创建适配版《${saved.name}》并替换队伍中的原角色；原卡仍在角色库`);
    } catch (e) {
      APP.adaptError = DnD.API.friendlyError(e);
      toast('角色适配失败，见页面提示', 'bad');
    } finally {
      APP.adaptAdaptingId = '';
      renderAdaptationScreen();
    }
  }

  async function startAdaptedGame() {
    if (APP.busy) return toast('先等当前回合结束', 'bad');
    const scenario = APP.adaptScenario;
    const status = DnD.Adapt.controllerStatus(APP.adaptTeam);
    if (!scenario) return toast('先选择一个剧本', 'bad');
    if (!status.ok) return toast(status.problems.join(' '), 'bad');
    const readiness = DnD.Adapt.readiness(scenario, APP.adaptTeam);
    if (!readiness.ok) {
      APP.adaptError = readiness.problems.join(' ');
      toast('剧本或角色还缺少开局所需的计划/升级路线，见页面提示', 'bad');
      renderAdaptationScreen();
      return;
    }
    const evaluation = APP.adaptEvaluation;
    let forced = false;
    if (evaluation) {
      const hard = evaluation.issues.filter((i) => i.severity === 'blocker' || i.severity === 'warning');
      if (evaluation.verdict !== 'good' || hard.length) {
        const risk = evaluation.forceStartRisk || hard.map((i) => `${i.title}：${i.detail}`).join('\n');
        if (!confirm(`适配专家评估为「${ADAPT_VERDICT_LABELS[evaluation.verdict] || evaluation.verdict}」。\n\n${risk || '仍然可能存在世界观或队伍平衡问题。'}\n\n仍然强行开局？`)) return;
        forced = true;
      }
    }
    if (APP.game) {
      try {
        await saveGameNow();
      } catch (e) {
        return toast(`当前战役保存失败，先不要切换：${e.message}`, 'bad');
      }
    }
    const game = DnD.Adapt.toGame(scenario, APP.adaptTeam, {
      score: evaluation?.score,
      verdict: evaluation?.verdict,
      forced,
      survival: APP.adaptSurvival,
      worldviewId: scenario.worldviewId || APP.settings.worldview
    });
    const humans = APP.adaptTeam.filter((e) => e.controller === 'human');
    DnD.pushChat(game, {
      role: 'system',
      text: `剧本《${scenario.title}》与队伍已就绪。主控：${humans[0]?.card.name || '—'}。${forced ? '本次为强行开局：适配专家标记过风险。' : ''}让 DM 开场吧。`,
      meta: { includeInHistory: false }
    });
    APP.game = game;
    APP.activeId = game.id;
    await saveGameNow();
    await refreshGames();
    APP.adaptScreenOpen = false;
    APP.adaptReturn = false;
    APP.adaptScenario = null;
    APP.adaptSelectedScenarioId = '';
    APP.adaptTeam = [];
    APP.adaptEvaluation = null;
    APP.adaptError = '';
    APP.adaptBusy = false;
    APP.adaptAdaptingId = '';
    APP.adaptSurvival = false;
    $('#adaptScreen')?.classList.add('hidden');
    closeAllModals();
    renderAll();
    toast(`已创建《${scenario.title}》并加入 ${Object.keys(game.characters).length} 名角色`);
    if (!dmReady()) setTimeout(() => openApiScreen(), 300);
  }

  function triggerAdaptCharacterImport() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.multiple = true;
    input.addEventListener('change', async () => {
      const files = Array.from(input.files || []);
      input.remove();
      if (!files.length) return;
      let added = 0;
      for (const file of files) {
        try {
          const items = DnD.Character.importJson(await file.text());
          for (const card of items) {
            const saved = await DnD.Character.save(card, { asNew: true });
            if (addCardToAdaptation(saved)) added++;
          }
        } catch (e) {
          toast(`${file.name}: ${e.message}`, 'bad');
        }
      }
      if (added) {
        APP.adaptEvaluation = null;
        closeAllModals();
        renderAdaptationScreen();
        toast(`已导入 ${added} 张角色卡并加入队伍`);
      }
    });
    document.body.appendChild(input);
    input.click();
  }


  const ADAPT_ACTIONS = new Set(['open-adapt', 'adapt-back', 'adapt-select-scenario', 'adapt-evaluate', 'adapt-cancel-job', 'adapt-add-character', 'adapt-add-library', 'adapt-add-expert', 'adapt-add-manual', 'adapt-import-character', 'adapt-import-scenario', 'adapt-pick-character', 'adapt-remove-character', 'adapt-character', 'adapt-start', 'adapt-open-api', 'adapt-open-library']);

  async function handleAdaptAction(action, el, event) {
    switch (action) {
      case 'open-adapt':
        await openAdaptationScreen({ scenarioId: el.dataset.scenarioId || '' });
        return;
      case 'adapt-back':
        closeAdaptationScreen();
        return;
      case 'adapt-select-scenario':
        await selectAdaptScenario(el.dataset.id || '');
        return;
      case 'adapt-evaluate':
        await runAdaptationEvaluation();
        return;
      case 'adapt-cancel-job':
        if (APP.adaptJob?.running) APP.adaptJob.controller.abort();
        APP.adaptBusy = false;
        APP.adaptJob = null;
        APP.adaptError = '已取消适配评估。';
        renderAdaptationScreen();
        return;
      case 'adapt-add-character':
        openAdaptationAddModal();
        return;
      case 'adapt-add-library':
        closeAllModals();
        openAdaptationCharacterPicker();
        return;
      case 'adapt-add-expert':
        closeAllModals();
        if (APP.adaptScenario) openCharacterMode('scenario', { scenario: APP.adaptScenario, after: 'adaptation' });
        else openCharacterMode('free', { after: 'adaptation' });
        return;
      case 'adapt-add-manual':
        closeAllModals();
        openCharacterForm(null, { after: 'adaptation', scenario: APP.adaptScenario });
        return;
      case 'adapt-import-character':
        closeAllModals();
        triggerAdaptCharacterImport();
        return;
      case 'adapt-import-scenario':
        triggerScenarioImport();
        return;
      case 'adapt-pick-character':
        {
          const card = await DnD.Character.get(el.dataset.id || '');
          if (card) {
            addCardToAdaptation(card);
            closeAllModals();
            renderAdaptationScreen();
            toast(`已加入《${card.name}》`);
          }
        }
        return;
      case 'adapt-remove-character':
        removeAdaptCharacter(el.dataset.id || '');
        return;
      case 'adapt-character':
        await adaptCharacterToScenario(el.dataset.id || '');
        return;
      case 'adapt-start':
        await startAdaptedGame();
        return;
      case 'adapt-open-api':
        openApiScreen();
        return;
      case 'adapt-open-library':
        closeAllModals();
        await openCharacterScreen('', { fromAdaptation: true });
        return;
    }
  }
