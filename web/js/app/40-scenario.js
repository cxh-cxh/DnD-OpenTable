  /* ------------------------------------------------------------------ */
  /* Scenario library                                                   */
  /* ------------------------------------------------------------------ */

  async function openScenarioScreen(id) {
    closeAllModals();
    closeSidebar();
    APP.characterScreenOpen = false;
    APP.adaptScreenOpen = false;
    APP.adaptReturn = false;
    $('#characterScreen')?.classList.add('hidden');
    $('#adaptScreen')?.classList.add('hidden');
    APP.scenarioScreenOpen = true;
    if (!DnD.Scenario.info().initialized) await DnD.Scenario.init();
    const list = DnD.Scenario.list();
    const wanted = id || APP.scenarioSelectedId;
    APP.scenarioSelectedId = list.some((s) => s.id === wanted) ? wanted : (list[0]?.id || '');
    APP.scenarioCurrent = APP.scenarioSelectedId ? await DnD.Scenario.get(APP.scenarioSelectedId) : null;
    $('#scenarioScreen')?.classList.remove('hidden');
    renderScenarioScreen();
    const screen = $('#scenarioScreen');
    if (screen) screen.scrollTop = 0;
  }

  function closeScenarioScreen() {
    APP.scenarioScreenOpen = false;
    APP.scenarioCurrent = null;
    $('#scenarioScreen')?.classList.add('hidden');
    if (APP.game) renderAll();
    else renderStartScreen();
  }

  function scenarioOriginLabel(origin) {
    if (!origin) return '未知来源';
    if (origin.kind === 'builtin') return '内置';
    if (origin.kind === 'research') return '联网研究';
    if (origin.kind === 'file') return '文件改编';
    if (origin.kind === 'import') return '导入';
    if (origin.kind === 'duplicate') return '副本';
    return 'AI 创作';
  }

  function scenarioLevelLabel(level) {
    if (!level) return '等级未标注';
    return level.min === level.max ? `Lv ${level.min}` : `Lv ${level.min}–${level.max}`;
  }

  function scenarioCardHtml(s, options) {
    const o = options || {};
    const builtin = !!s.builtin || s.origin?.kind === 'builtin';
    const subtitle = o.preferPremise ? (s.premise || s.subtitle || '') : (s.subtitle || s.premise || '');
    return `
      <button type="button" class="scenario-card ${s.id === o.selectedId ? 'active' : ''}" data-action="${attr(o.action)}" data-id="${attr(s.id)}">
        <span class="scenario-card-top">
          <span class="scenario-card-title">${esc(s.title)}</span>
          <span class="scenario-card-level">${esc(scenarioLevelLabel(s.level))}</span>
        </span>
        <span class="scenario-card-sub">${esc(subtitle)}</span>
        <span class="scenario-card-meta">
          <span class="badge ${builtin ? 'badge-human' : 'badge-ai'}">${esc(scenarioOriginLabel(s.origin))}</span>
          <span class="faint">${esc(s.players)} 人</span>
          <span class="faint">· ${esc(s.sessions || '—')} 场</span>
          ${o.showFiles ? `<span class="faint">· ${s.fileCount} 文件</span>` : ''}
        </span>
      </button>`;
  }

  function scenarioListItemsHtml() {
    const all = DnD.Scenario.list();
    const q = String(APP.scenarioFilter || '').toLowerCase();
    const filtered = all.filter((s) => {
      if (!q) return true;
      return [s.title, s.subtitle, s.premise, s.tags.join(' '), s.origin.kind].join(' ').toLowerCase().includes(q);
    });
    if (!filtered.length) {
      return `<div class="empty">${all.length ? '没有匹配的剧本。' : '剧本库还是空的。用上面的按钮让专家 agent 创作，或导入一个剧本 JSON。'}</div>`;
    }
    const builtins = filtered.filter((s) => s.builtin);
    const mine = filtered.filter((s) => !s.builtin);
    return `
      ${builtins.length ? `<div class="scenario-group-title">内置</div>${builtins.map((s) => scenarioCardHtml(s, {
        action: 'scenario-select',
        selectedId: APP.scenarioSelectedId,
        showFiles: true
      })).join('')}` : ''}
      ${mine.length ? `<div class="scenario-group-title">我的剧本</div>${mine.map((s) => scenarioCardHtml(s, {
        action: 'scenario-select',
        selectedId: APP.scenarioSelectedId,
        showFiles: true
      })).join('')}` : ''}`;
  }

  function scenarioFileListHtml(scenario) {
    if (!scenario?.files || !Object.keys(scenario.files).length) return '<div class="empty">还没有展开的文件。</div>';
    const rows = Object.entries(scenario.files)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, body]) => `<div class="scenario-file-row"><span class="mono">${esc(path)}</span><span class="faint">${esc(DnD.formatBytes(body.length))}</span></div>`)
      .join('');
    const adventure = scenario.files['dm/adventure.md'] || '';
    return `
      <div class="scenario-file-list">${rows}</div>
      <details class="mt-12">
        <summary>预览 dm/adventure.md</summary>
        <pre class="scenario-file-preview">${esc(adventure.slice(0, 12000))}</pre>
      </details>`;
  }

  function scenarioPreviewHtml(scenario, options) {
    const o = options || {};
    const readOnly = o.readOnly === true;
    if (!scenario) {
      return `
        <div class="scenario-empty">
          <div class="scenario-empty-mark">📜</div>
          <h2>还没有剧本</h2>
          <p class="muted">剧本是战役的第一层：它定义世界、开场、秘密和 DM 材料，但不包含任何玩家角色。</p>
          <div class="form-actions">
            <button class="btn btn-primary" type="button" data-action="scenario-workflow-create">让 agent 创作</button>
            <button class="btn" type="button" data-action="scenario-agent-file">从文件改编</button>
            <button class="btn btn-ghost" type="button" data-action="scenario-import">导入 JSON</button>
          </div>
        </div>`;
    }
    const origin = scenario.origin || {};
    const warnings = (scenario.contentWarnings || []).length
      ? `<div class="scenario-warnings"><b>内容提示</b>：${scenario.contentWarnings.map(esc).join(' · ')}</div>`
      : '';
    const sourceUrls = (origin.sourceUrls || []).filter((u) => /^https?:\/\//i.test(u));
    const sources = sourceUrls.length
      ? `<div class="scenario-sources"><b>研究来源</b>${sourceUrls.map((u) => `<div><a href="${attr(u)}" target="_blank" rel="noopener noreferrer">${esc(u)}</a></div>`).join('')}</div>`
      : '';
    const builtin = !!scenario.builtin;
    return `
      <div class="scenario-preview-head">
        <div>
          <div class="badge-row">
            <span class="badge ${builtin ? 'badge-human' : 'badge-ai'}">${esc(scenarioOriginLabel(origin))}</span>
            <span class="badge">${esc(scenarioLevelLabel(scenario.level))}</span>
            <span class="badge">${esc(scenario.players)} 人</span>
            <span class="badge">${esc(scenario.sessions || '—')} 场</span>
            ${scenario.license ? `<span class="badge">${esc(scenario.license)}</span>` : ''}
          </div>
          <h2 class="scenario-title">${esc(scenario.title)}</h2>
          ${scenario.subtitle ? `<div class="scenario-subtitle">${esc(scenario.subtitle)}</div>` : ''}
          <div class="scenario-tags">${(scenario.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
        </div>
        <div class="scenario-actions">
          <button class="btn btn-primary" type="button" data-action="scenario-adapt" data-id="${attr(scenario.id)}">用它组建队伍</button>
          <button class="btn" type="button" data-action="scenario-use" data-id="${attr(scenario.id)}">创建空战役</button>
          <button class="btn" type="button" data-action="scenario-export" data-id="${attr(scenario.id)}">导出 JSON</button>
          <button class="btn" type="button" data-action="scenario-workflow-continue" data-id="${attr(scenario.id)}">继续完善</button>
          <button class="btn" type="button" data-action="scenario-duplicate" data-id="${attr(scenario.id)}">复制</button>
          ${builtin ? '' : `<button class="btn btn-danger" type="button" data-action="scenario-delete" data-id="${attr(scenario.id)}" ${readOnly ? 'disabled' : ''}>删除</button>`}
        </div>
      </div>
      <div class="scenario-premise">${DnD.renderMarkdown(scenario.premise || '')}</div>
      <div class="scenario-meta-grid">
        <div><span>开场地点</span><b>${esc(scenario.start.currentLocation)}</b></div>
        <div><span>区域</span><b>${esc(scenario.start.region || '—')}</b></div>
        <div><span>世界日期</span><b>${esc(scenario.start.inWorldDate)}</b></div>
        <div><span>时段 / 天气</span><b>${esc(scenario.start.timeOfDay)} · ${esc(scenario.start.weather)}</b></div>
        <div><span>作者</span><b>${esc(scenario.author || '—')}</b></div>
        <div><span>模型 / 来源</span><b>${esc(origin.model || scenario.sourceUrl || '—')}</b></div>
      </div>
      ${warnings}
      ${sources}
      <details class="scenario-section" open>
        <summary>剧本文件 <span class="faint">(${Object.keys(scenario.files || {}).length})</span></summary>
        ${scenarioFileListHtml(scenario)}
      </details>
      <details class="scenario-section">
        <summary>开场镜头</summary>
        <div class="scenario-opening">${DnD.renderMarkdown(scenario.start.opening || '')}</div>
      </details>
      <div class="scenario-use-note">“用它组建队伍”会进入第三级<strong>开局适配</strong>：选择角色、指定主控/AI/DM 控制者，并让适配专家检查世界观、等级和队伍搭配。“创建空战役”仍然可用，适合稍后再从角色库添加。</div>`;
  }

  function agentCardHtml(options) {
    const o = options || {};
    return `
      <div class="scenario-agent-card">
        <div class="scenario-agent-head">
          <div>
            <div class="scenario-group-title">${esc(o.title)}</div>
            <div class="tiny ${o.ready ? 'good' : 'faint'}">${o.ready ? esc(assignmentLabel(o.binding)) : '尚未绑定供应商 / 模型'}</div>
          </div>
          <button class="btn btn-xs btn-ghost" type="button" data-action="${attr(o.apiAction)}">${o.ready ? '更换' : '配置'}</button>
        </div>
        <div class="scenario-agent-actions">${o.actions || ''}</div>
        <div class="hint mt-6">${esc(o.hint || '')}</div>
      </div>`;
  }

  function scenarioAgentCardHtml() {
    return agentCardHtml({
      binding: APP.settings.assignments.scenario,
      ready: scenarioReady(),
      title: '剧本专家 agent',
      apiAction: 'scenario-open-api',
      actions: `
        <button class="btn btn-sm" type="button" data-action="scenario-workflow-create">原创</button>
        <button class="btn btn-sm" type="button" data-action="scenario-agent-file">改编文件</button>
        <button class="btn btn-sm" type="button" data-action="scenario-agent-research">联网研究</button>`,
      hint: '专家只写剧本，不创建角色，也看不到 API 配置或密钥。'
    });
  }

  // Shared with the character library: the storage line and the skip /
  // truncation notes under it. `warning` carries the backend error when the
  // file library is unavailable or a browser storage fallback was used.
  function libraryStorageLabel(info) {
    if (info.storage === 'files') return `本地文件（${info.fileRoot || 'library'}）`;
    if (info.storage === 'files (unavailable)') return '本地文件库不可用，库暂时只读';
    return info.storage || '未知';
  }

  function libraryStorageHtml(info) {
    const notes = [];
    // The stem mismatch warning is a client-side note, not a skipped file.
    const skipped = Array.isArray(info.warnings)
      ? info.warnings.filter((w) => w && w.error !== 'internal id differs from filename').length
      : 0;
    if (skipped) notes.push(`${skipped} 个文件被跳过（见 server 日志）`);
    if (info.truncated) notes.push('只加载了前 500 项；请拆分 library/');
    if (info.warning) notes.push(info.warning);
    const notesHtml = notes.length
      ? `<div class="tiny danger library-storage-notes">${notes.map(esc).join('<br>')}</div>`
      : '';
    return `<div class="tiny faint library-storage">存储：${esc(libraryStorageLabel(info))}</div>${notesHtml}`;
  }

  function renderScenarioScreen() {
    const screen = $('#scenarioScreen');
    if (!screen || !APP.scenarioScreenOpen) return;
    const info = DnD.Scenario.info();
    const list = DnD.Scenario.list();
    if (!APP.scenarioCurrent || APP.scenarioCurrent.id !== APP.scenarioSelectedId) {
      APP.scenarioCurrent = null;
    }
    const scenario = APP.scenarioCurrent;
    screen.innerHTML = `
      <div class="scenario-shell">
        <header class="scenario-topbar">
          <button class="btn btn-ghost" type="button" data-action="scenario-back">← 返回</button>
          <div class="api-brand">
            <div class="brand-mark">📜</div>
            <div>
              <h1>剧本库</h1>
              <div class="api-sub">先选剧本，再创建角色；剧本不包含任何玩家角色</div>
            </div>
          </div>
          <span class="spacer"></span>
          <span class="badge">${list.length} 个剧本</span>
          <button class="btn" type="button" data-action="scenario-workflow-create">✦ 让 agent 创作</button>
          <button class="btn" type="button" data-action="scenario-agent-research">🌐 联网研究</button>
          <button class="btn btn-ghost" type="button" data-action="scenario-agent-file">📄 从文件改编</button>
          <button class="btn btn-ghost" type="button" data-action="scenario-import">导入 JSON</button>
          ${info.fileMode ? `<button class="btn btn-ghost" type="button" data-action="scenario-refresh">⟳ 刷新文件库</button>` : ''}
        </header>
        <div class="scenario-layout">
          <aside class="scenario-side">
            ${scenarioAgentCardHtml()}
            <input class="input" id="scenarioFilter" placeholder="过滤剧本…" value="${attr(APP.scenarioFilter || '')}" autocomplete="off">
            <div class="scenario-list" id="scenarioList">${scenarioListItemsHtml()}</div>
            ${libraryStorageHtml(info)}
          </aside>
          <main class="scenario-main">${scenarioDraftBannerHtml()}${scenarioPreviewHtml(scenario, { readOnly: info.readOnly })}</main>
        </div>
      </div>`;
  }

  function renderScenarioListOnly() {
    const list = $('#scenarioList');
    if (list) list.innerHTML = scenarioListItemsHtml();
  }

  async function reloadScenarioLibrary(selectId) {
    await DnD.Scenario.init();
    const list = DnD.Scenario.list();
    const wanted = selectId || APP.scenarioSelectedId || list[0]?.id || '';
    APP.scenarioSelectedId = list.some((s) => s.id === wanted) ? wanted : (list[0]?.id || '');
    APP.scenarioCurrent = APP.scenarioSelectedId ? await DnD.Scenario.get(APP.scenarioSelectedId) : null;
    renderScenarioScreen();
  }

  async function useScenario(id) {
    if (APP.busy) return toast('先等当前回合结束，再创建新战役', 'bad');
    const scenario = await DnD.Scenario.get(id);
    if (!scenario) return toast('找不到这个剧本', 'bad');
    const readiness = DnD.Adapt.readiness(scenario, []);
    if (!readiness.ok) return toast(readiness.problems.join(' '), 'bad');
    if (APP.games.length && !confirm(`用《${scenario.title}》创建一个新战役？已有存档不会被覆盖。`)) return;
    if (APP.game) {
      try {
        await saveGameNow();
      } catch (e) {
        return toast(`当前战役保存失败，先不要切换：${e.message}`, 'bad');
      }
    }
    const game = DnD.Scenario.toGame(scenario);
    DnD.pushChat(game, {
      role: 'system',
      text: `剧本《${scenario.title}》已就绪。这个战役还没有角色；先在侧栏添加角色，再让 DM 开场。`,
      meta: { includeInHistory: false }
    });
    APP.game = game;
    APP.activeId = game.id;
    await saveGameNow();
    await refreshGames();
    closeAllModals();
    APP.scenarioScreenOpen = false;
    $('#scenarioScreen')?.classList.add('hidden');
    APP.scenarioCurrent = null;
    renderAll();
    toast(`已创建《${scenario.title}》· 下一步：创建角色`);
    if (!dmReady()) setTimeout(() => openApiScreen(), 250);
  }

  async function exportScenarioFile(id) {
    const scenario = await DnD.Scenario.get(id);
    if (!scenario) return toast('找不到这个剧本', 'bad');
    download(`scenario-${safeFilename(scenario.id)}.json`, DnD.Scenario.exportJson(scenario));
    toast('剧本已导出');
  }

  async function duplicateScenario(id) {
    try {
      const copy = await DnD.Scenario.duplicate(id);
      await reloadScenarioLibrary(copy.id);
      toast(`已创建副本《${copy.title}》`);
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  async function deleteScenario(id) {
    const scenario = await DnD.Scenario.get(id);
    if (!scenario) return;
    if (!confirm(`删除剧本《${scenario.title}》？已创建的战役不受影响。`)) return;
    try {
      await DnD.Scenario.remove(id);
      await reloadScenarioLibrary();
      toast('剧本已删除');
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  function triggerScenarioImport() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      try {
        const text = await file.text();
        const scenario = DnD.Scenario.importJson(text);
        const saved = await DnD.Scenario.save(scenario);
        if (APP.adaptScreenOpen) await openAdaptationScreen({ scenarioId: saved.id, keepTeam: true });
        else await reloadScenarioLibrary(saved.id);
        toast(`已导入《${saved.title}》`);
      } catch (e) {
        toast(`导入剧本失败：${e.message}`, 'bad');
      }
    });
    document.body.appendChild(input);
    input.click();
  }

  function triggerScenarioFilePick() {
    if (!scenarioReady()) {
      toast('先绑定剧本专家模型', 'bad');
      openApiScreen();
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.txt,.md,.markdown,.pdf,text/plain,text/markdown,application/pdf';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      try {
        toast('正在读取文件…');
        const source = await DnD.Scenario.readUpload(file);
        APP.scenarioSource = source;
        toast(`已读取 ${source.name} · ${source.text.length} 字符${source.kind === 'pdf' ? '（PDF 尽力提取）' : ''}`);
        openScenarioAgentModal('file');
      } catch (e) {
        toast(e.message, 'bad');
      }
    });
    document.body.appendChild(input);
    input.click();
  }

  function scenarioFieldValue(id, fallback) {
    const value = $(`#${id}`)?.value;
    return value === undefined ? (fallback || '') : value;
  }

  function scenarioAgentModalHtml(mode) {
    const ready = scenarioReady();
    const binding = APP.settings.assignments.scenario;
    const source = APP.scenarioSource;
    const fileTitle = source ? String(source.name || '').replace(/\.[^.]+$/, '') : '';
    const modeHead = mode === 'create'
      ? `<div class="notice">原创：agent 会写一个完整的剧本包，不需要任何现成资料。</div>`
      : mode === 'file'
        ? `<div class="notice ${source ? '' : 'bad'}">${source ? `材料：<b>${esc(source.name)}</b> · ${source.text.length} 字符${source.truncated ? '（已截断）' : ''}` : '还没有读取文件。请先关闭这个窗口，用「从文件改编」选择 .md/.txt/.pdf。'}</div>`
        : `<div class="notice ${DnD.ApiConfig.info().mode === 'server' ? '' : 'bad'}">${DnD.ApiConfig.info().mode === 'server' ? '联网研究：agent 会调用本地服务的搜索与公开网页读取接口，并记录来源 URL。' : '联网研究需要本地服务模式（npm start）。浏览器模式无法绕过 CORS 搜索网页；请改用原创、文件改编，或粘贴资料。'}</div>`;
    const researchField = mode === 'research'
      ? `<div class="field span-2"><label>研究主题 / 搜索关键词</label><input class="input" id="scenarioResearchQuery" placeholder="例如：free one-page dungeon, public domain folklore adventure, 开放授权短模组" autocomplete="off"></div>`
      : '';
    const fileField = mode === 'file'
      ? `<div class="field"><label>改编方式</label><select class="select" id="scenarioAdaptMode"><option value="faithful">忠实改编（保留人物、地点、关键事件）</option><option value="rewrite">大幅改写（保留核心冲突与主题）</option></select></div>`
      : '';
    const titleDefault = mode === 'file' ? fileTitle : '';
    return `
      ${modeHead}
      <div class="scenario-bind-line">剧本专家：<b>${ready ? esc(assignmentLabel(binding)) : '未绑定'}</b>${ready ? '' : ' · <button class="link-btn" type="button" data-action="scenario-open-api">去 API 配置</button>'}</div>
      <div class="divider"></div>
      <div class="form-grid">
        ${researchField}
        <div class="field"><label>标题（可留空让 agent 决定）</label><input class="input" id="scenarioTitle" value="${attr(titleDefault)}" placeholder="剧本标题" autocomplete="off"></div>
        <div class="field"><label>语言</label><input class="input" id="scenarioLanguage" value="中文" autocomplete="off"></div>
        <div class="field span-2"><label>主题 / 前提</label><textarea class="textarea" id="scenarioPremise" rows="2" placeholder="例如：一座在夜里会移动的灯塔；村民用记忆换取丰收。">${esc(mode === 'file' && source ? `根据文件《${source.name}》改编。` : '')}</textarea></div>
        <div class="field"><label>基调</label><input class="input" id="scenarioTone" value="Heroic fantasy, real stakes, investigation matters." autocomplete="off"></div>
        <div class="field"><label>队伍人数</label><input class="input" id="scenarioPlayers" value="3–5" autocomplete="off"></div>
        <div class="field"><label>等级下限</label><input class="input" type="number" id="scenarioLevelMin" value="1" min="1" max="20"></div>
        <div class="field"><label>等级上限</label><input class="input" type="number" id="scenarioLevelMax" value="3" min="1" max="20"></div>
        <div class="field"><label>预计 session 数</label><input class="input" id="scenarioSessions" value="2–4" autocomplete="off"></div>
        ${fileField}
        <div class="field span-2"><label>额外要求（可选）</label><textarea class="textarea" id="scenarioNotes" rows="2" placeholder="例如：不要道德困境；必须有龙；控制在 2 场内；适合新手 DM。"></textarea></div>
      </div>
      <div class="divider"></div>
      <div class="scenario-job">
        <div class="scenario-job-status" id="scenarioJobStatus">${ready ? '准备就绪。' : '先配置剧本专家模型。'}</div>
        <div class="scenario-log" id="scenarioJobLog" aria-live="polite"></div>
      </div>
      <div class="hint">生成可能需要几分钟（推理模型会更慢）。剧本会先进入预览，不会自动保存或覆盖存档；等待时可点“停止 / 取消”。</div>`;
  }

  function openScenarioAgentModal(mode) {
    if (APP.scenarioJob?.running) return toast('剧本专家正在工作，先等它结束或点“停止 / 取消”', 'bad');
    if (APP.scenarioDraft && !confirm(`当前有未保存的剧本草稿《${APP.scenarioDraft.title}》。开始新的生成会替换它，继续？`)) return;
    if (mode === 'file' && !APP.scenarioSource) {
      triggerScenarioFilePick();
      return;
    }
    APP.scenarioJobMode = mode;
    const canRun = scenarioReady() && (mode !== 'research' || DnD.ApiConfig.info().mode === 'server');
    const titles = {
      create: '让剧本专家创作',
      file: '让剧本专家改编文件',
      research: '让剧本专家联网研究'
    };
    openModal({
      title: titles[mode] || '剧本专家',
      subtitle: '只生成剧本包，不创建角色，不接触 API 密钥。',
      size: 'modal-lg',
      body: scenarioAgentModalHtml(mode),
      footer: `
        <button class="btn btn-primary" type="button" data-action="scenario-generate" ${canRun ? '' : 'disabled'}>${mode === 'research' ? '开始研究并生成' : '生成剧本'}</button>
        <button class="btn btn-ghost" type="button" data-action="scenario-cancel-job">停止 / 取消</button>
        <span class="spacer"></span>
        <span class="tiny faint">结果先预览；确认后才进入剧本库。</span>
        <button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>
      `
    });
  }

  function setScenarioJobStatus(text, kind) {
    setJobStatus('#scenarioJobStatus', text, kind);
  }

  function appendScenarioLog(line, kind) {
    const el = $('#scenarioJobLog');
    if (!el) return;
    const row = document.createElement('div');
    row.className = `scenario-log-line ${kind || ''}`;
    row.textContent = line;
    el.appendChild(row);
    el.scrollTop = el.scrollHeight;
  }

  function cancelScenarioJob() {
    if (!APP.scenarioJob?.running) {
      toast('没有正在运行的生成任务');
      return;
    }
    APP.scenarioJob.controller?.abort();
    setScenarioJobStatus('正在停止…', '');
    appendScenarioLog('用户取消了生成。', 'faint');
  }

  function readScenarioAgentForm() {
    const mode = APP.scenarioJobMode;
    return {
      mode,
      title: String(scenarioFieldValue('scenarioTitle') || '').trim(),
      premise: String(scenarioFieldValue('scenarioPremise') || '').trim(),
      tone: String(scenarioFieldValue('scenarioTone') || '').trim(),
      players: String(scenarioFieldValue('scenarioPlayers') || '').trim(),
      sessions: String(scenarioFieldValue('scenarioSessions') || '').trim(),
      language: String(scenarioFieldValue('scenarioLanguage') || '中文').trim(),
      levelMin: DnD.intOr(scenarioFieldValue('scenarioLevelMin'), 1),
      levelMax: DnD.intOr(scenarioFieldValue('scenarioLevelMax'), 3),
      notes: String(scenarioFieldValue('scenarioNotes') || '').trim(),
      query: String(scenarioFieldValue('scenarioResearchQuery') || '').trim(),
      adaptMode: String(scenarioFieldValue('scenarioAdaptMode') || 'faithful'),
      fileName: APP.scenarioSource?.name || '',
      sourceText: APP.scenarioSource?.text || ''
    };
  }

  async function runScenarioAgentFromModal() {
    if (APP.scenarioJob?.running) return toast('剧本专家正在工作');
    const input = readScenarioAgentForm();
    if (input.mode === 'research' && !input.query) return toast('先填写研究主题', 'bad');
    if (input.mode === 'file' && !input.sourceText) return toast('还没有读取文件', 'bad');
    if (input.mode === 'create' && !input.premise) return toast('先写一个主题 / 前提', 'bad');
    const profile = DnD.ApiConfig.resolve(APP.settings.assignments.scenario);
    if (!profile) {
      toast('先配置剧本专家模型', 'bad');
      openApiScreen();
      return;
    }
    if (input.mode === 'research' && DnD.ApiConfig.info().mode !== 'server') {
      setScenarioJobStatus('联网研究需要本地服务模式。请运行 npm start 后重试。', 'bad');
      return;
    }
    const job = {
      running: true,
      controller: new AbortController(),
      sources: [],
      input
    };
    APP.scenarioJob = job;
    setScenarioJobStatus('正在生成剧本…', '');
    appendScenarioLog(`使用 ${profile.providerName || profile.providerId} · ${profile.model}`, 'faint');
    try {
      const scenario = await generateScenarioPackage(profile, input, job);
      APP.scenarioDraft = scenario;
      APP.scenarioVersions = [];
      APP.scenarioChat = [{
        role: 'assistant',
        text: `已生成《${scenario.title}》。你可以直接告诉我哪里不满意，例如「更黑暗」「增加调查线索」「缩短到一场」「加强 NPC 动机」。`
      }];
      APP.scenarioJob = null;
      setScenarioJobStatus('剧本已生成，正在打开预览…', 'ok');
      closeAllModals();
      openScenarioDraftModal(scenario);
    } catch (e) {
      if (job.controller.signal.aborted || e?.kind === 'aborted' || e?.name === 'AbortError') {
        setScenarioJobStatus('已停止。', '');
        appendScenarioLog('生成已取消。', 'faint');
      } else {
        const friendly = DnD.API.friendlyError(e);
        setScenarioJobStatus(friendly.split('\n')[0], 'bad');
        appendScenarioLog(friendly, 'bad');
        toast('剧本生成失败，见窗口中的日志', 'bad');
      }
      APP.scenarioJob = null;
    }
  }

  async function scenarioResearchCall(url, signal) {
    const res = await fetch(url, { cache: 'no-store', signal });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) throw new Error(data?.error || text.slice(0, 300) || `HTTP ${res.status}`);
    return data;
  }

  async function executeScenarioResearchTool(call, job, signal) {
    const name = call.function?.name || '';
    let args = call.function?.arguments ?? {};
    if (typeof args === 'string') {
      try {
        args = args.trim() ? JSON.parse(args) : {};
      } catch {
        return `ERROR: ${name} 的参数不是合法 JSON。`;
      }
    }
    if (name === 'web_search') {
      const query = String(args.query || '').trim().slice(0, 200);
      if (!query) return 'ERROR: query 不能为空。';
      appendScenarioLog(`搜索：${query}`);
      const data = await scenarioResearchCall(`/api/search?q=${encodeURIComponent(query)}`, signal);
      const results = Array.isArray(data?.results) ? data.results : [];
      for (const r of results) {
        if (r?.url && !job.sources.includes(r.url)) job.sources.push(r.url);
      }
      appendScenarioLog(`搜索：${query} · ${results.length} 条结果`, results.length ? 'ok' : 'faint');
      if (!results.length) return `搜索 "${query}" 没有结果。${data?.note || ''}\n可以换关键词，或直接基于公开知识创作。`;
      return results.map((r, i) => `${i + 1}. ${r.title}\nURL: ${r.url}\n${r.snippet || ''}`).join('\n\n');
    }
    if (name === 'fetch_page') {
      const url = String(args.url || '').trim();
      if (!url) return 'ERROR: url 不能为空。';
      appendScenarioLog(`读取：${url}`);
      const data = await scenarioResearchCall(`/api/fetch?url=${encodeURIComponent(url)}`, signal);
      if (data?.url && !job.sources.includes(data.url)) job.sources.push(data.url);
      const text = String(data?.text || '').slice(0, 24000);
      appendScenarioLog(`读取：${data?.title || data?.url || url} · ${text.length} 字符`, 'ok');
      return `标题：${data?.title || ''}\nURL：${data?.url || url}\n\n${text}${data?.truncated ? '\n\n[正文已截断]' : ''}`;
    }
    return `ERROR: 未知工具 ${name}。可用工具：web_search、fetch_page。`;
  }

  async function generateScenarioPackage(profile, input, job) {
    const maxTokens = DnD.clamp(DnD.intOr(profile.maxTokens, 24000), 4096, 32000);
    const contextBudget = DnD.ScenarioWorkflow.resolveContextWindow({
      assignment: APP.settings.assignments.scenario,
      provider: DnD.ApiConfig.get(APP.settings.assignments.scenario.providerId),
      model: profile.model,
      settings: APP.settings
    });
    const sourceBudget = Math.max(20000, Math.min(
      DnD.Scenario.MAX_SOURCE_CHARS,
      Math.floor((contextBudget - maxTokens) * 3.5)
    ));
    const promptInput = { ...input, sourceText: DnD.str(input.sourceText || '', sourceBudget) };
    let messages = [
      { role: 'system', content: DnD.Scenario.systemPrompt() },
      { role: 'user', content: DnD.Scenario.generationPrompt(promptInput) }
    ];
    const signal = job.controller.signal;
    let finalText = '';
    let researchChars = 0;
    for (let round = 0; round < 10; round++) {
      if (signal.aborted) throw new Error('aborted');
      setScenarioJobStatus(round === 0 ? '正在生成…' : `正在继续（第 ${round + 1} 轮）…`, '');
      const result = await DnD.API.chat(profile, messages, {
        tools: input.mode === 'research' && researchChars < 100000 ? DnD.Scenario.RESEARCH_TOOLS : null,
        maxTokens: input.mode === 'research' && researchChars < 100000 ? Math.min(maxTokens, 2048) : maxTokens,
        retries: 0,
        signal
      });
      if (result.toolCalls?.length) {
        if (input.mode !== 'research') throw new Error('该模型尝试调用工具，但当前模式不允许联网。');
        messages.push({ role: 'assistant', content: result.content || null, tool_calls: result.toolCalls });
        for (const call of result.toolCalls) {
          let toolText;
          try {
            toolText = await executeScenarioResearchTool(call, job, signal);
          } catch (e) {
            toolText = `ERROR: ${e?.message || e}`;
          }
          researchChars += String(toolText).length;
          messages.push({ role: 'tool', tool_call_id: call.id, content: toolText });
        }
        continue;
      }
      finalText = result.content || '';
      if (!finalText.trim()) throw new Error('模型返回了空内容。');
      break;
    }
    if (!finalText.trim()) throw new Error('模型没有返回剧本内容（可能达到了工具轮数上限）。');
    setScenarioJobStatus('正在校验剧本结构…', '');
    const parsed = await requestParsed(
      (msgs) => DnD.API.chat(profile, msgs, { tools: null, maxTokens: DnD.clamp(DnD.intOr(profile.maxTokens, 24000), 4096, 32000), retries: 0, signal }),
      messages,
      DnD.Scenario.parseJson,
      '你没有输出可解析的剧本 JSON。请只输出一个完整的 <scenario_json>...</scenario_json>，不要解释。'
    );
    messages = parsed.messages;
    finalText = parsed.text;
    let scenario = parsed.value;
    let check = DnD.Scenario.validate(scenario);
    for (let repair = 0; repair < 2 && !check.ok; repair++) {
      appendScenarioLog(`校验未通过：${check.problems.join(' ')}`, 'bad');
      messages.push({ role: 'assistant', content: finalText });
      messages.push({ role: 'user', content: DnD.Scenario.repairPrompt(check.problems) });
      const fixed = await DnD.API.chat(profile, messages, { tools: null, maxTokens: DnD.clamp(DnD.intOr(profile.maxTokens, 24000), 4096, 32000), retries: 0, signal });
      finalText = fixed.content || '';
      scenario = DnD.Scenario.parseJson(finalText);
      check = DnD.Scenario.validate(scenario);
    }
    if (!check.ok) throw new Error(`剧本校验失败：${check.problems.join(' ')}`);
    const now = DnD.nowIso();
    scenario = DnD.Scenario.normalize({
      ...check.scenario,
      origin: {
        kind: input.mode === 'research' ? 'research' : input.mode === 'file' ? 'file' : 'agent',
        model: profile.model,
        providerId: profile.providerId,
        fileName: input.fileName,
        sourceUrls: job.sources,
        createdAt: now
      },
      createdAt: now,
      updatedAt: now
    });
    return scenario;
  }

  function scenarioChatHtml() {
    return agentChatHtml(APP.scenarioChat, '剧本专家', '还没有修改记录。直接告诉剧本专家你想改什么。', 40);
  }

  function appendScenarioChatMessage(role, text, extraClass) {
    return appendAgentChatMessage('#scenarioChatLog', '剧本专家', role, text, extraClass);
  }

  function scenarioRevisionSuggestions() {
    return [
      '增加 2 条可被调查出来的线索，并让它们互相印证',
      '加强反派与关键 NPC 的动机和弱点',
      '缩短成一场 session，删掉重复的遭遇',
      '提高难度，但保留非战斗解决路径',
      '增加一个中期反转，并提前埋下伏笔',
      '整体更黑暗、更压抑，但不要失去希望'
    ];
  }

  function scenarioDraftBannerHtml() {
    if (!APP.scenarioDraft) return '';
    return `
      <div class="notice scenario-draft-banner">
        <b>未保存的剧本草稿</b>《${esc(APP.scenarioDraft.title)}》
        <span class="spacer"></span>
        <button class="btn btn-xs" type="button" data-action="scenario-resume-draft">继续修改</button>
        <button class="btn btn-xs btn-ghost" type="button" data-action="scenario-discard-draft">丢弃</button>
      </div>`;
  }

  function openScenarioDraftModal(scenario) {
    const check = DnD.Scenario.validate(scenario);
    const revisionRunning = !!APP.scenarioJob?.running;
    const readOnly = DnD.Scenario.info().readOnly;
    if (!APP.scenarioChat.length) {
      APP.scenarioChat = [{ role: 'assistant', text: `当前剧本是《${scenario.title}》。直接告诉我哪里不满意。` }];
    }
    const fileRows = Object.entries(scenario.files || {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, body]) => `<div class="scenario-file-row"><span class="mono">${esc(path)}</span><span class="faint">${esc(DnD.formatBytes(body.length))}</span></div>`)
      .join('');
    const suggestions = scenarioRevisionSuggestions()
      .map((text) => `<button class="scenario-suggestion" type="button" data-action="scenario-suggest" data-text="${attr(text)}">${esc(text)}</button>`)
      .join('');
    const sources = (() => {
      const urls = (scenario.origin?.sourceUrls || []).filter((u) => /^https?:\/\//i.test(u));
      return urls.length ? `<div class="scenario-sources"><b>研究来源</b>${urls.map((u) => `<div><a href="${attr(u)}" target="_blank" rel="noopener noreferrer">${esc(u)}</a></div>`).join('')}</div>` : '';
    })();
    openModal({
      title: '剧本工坊',
      subtitle: `${scenario.title} · ${scenarioLevelLabel(scenario.level)} · ${scenario.players} 人`,
      size: 'modal-xl',
      flush: true,
      body: `
        <div class="scenario-draft-layout">
          <section class="scenario-draft-preview">
            ${check.ok ? '' : `<div class="notice bad">${check.problems.map(esc).join('<br>')}</div>`}
            <div class="scenario-draft-meta">
              <div><span>副标题</span><b>${esc(scenario.subtitle || '—')}</b></div>
              <div><span>作者</span><b>${esc(scenario.author || '—')}</b></div>
              <div><span>来源</span><b>${esc(scenarioOriginLabel(scenario.origin))}${scenario.origin?.model ? ` · ${esc(scenario.origin.model)}` : ''}</b></div>
              <div><span>文件</span><b>${Object.keys(scenario.files || {}).length} 个</b></div>
            </div>
            <div class="scenario-premise">${DnD.renderMarkdown(scenario.premise || '')}</div>
            <div class="scenario-file-list">${fileRows || '<div class="empty">没有文件。</div>'}</div>
            <details class="mt-12"><summary>预览 dm/adventure.md</summary><pre class="scenario-file-preview">${esc((scenario.files?.['dm/adventure.md'] || '').slice(0, 16000))}</pre></details>
            ${sources}
          </section>
          <aside class="scenario-draft-chat">
            <div class="scenario-chat-head">
              <div>
                <div class="api-section-title">修改对话</div>
                <div class="tiny faint">当前版本 · ${APP.scenarioVersions.length} 个可撤销版本</div>
              </div>
            </div>
            <div class="scenario-chat-log" id="scenarioChatLog">${scenarioChatHtml()}</div>
            <textarea class="textarea scenario-revision-input" id="scenarioRevisionInput" rows="3" placeholder="例如：把反派改成被迫的；增加 2 条线索；缩短到一场；让结尾更黑暗。"></textarea>
            <div class="scenario-suggestions">${suggestions}</div>
            <div class="form-actions">
              <button class="btn btn-primary" type="button" data-action="scenario-revise" ${revisionRunning ? 'disabled' : ''}>发送修改</button>
              <button class="btn btn-sm btn-ghost" type="button" data-action="scenario-undo" ${APP.scenarioVersions.length && !revisionRunning ? '' : 'disabled'}>撤销上一版</button>
              <button class="btn btn-sm btn-ghost" type="button" data-action="scenario-cancel-job">停止</button>
              <span class="scenario-job-status" id="scenarioJobStatus">${revisionRunning ? '正在修改…' : '可以继续提意见'}</span>
            </div>
            <div class="hint">每次修改返回完整新版；Ctrl+Enter 发送。只有“保存到剧本库”才会写入；关闭窗口后草稿仍会保留。</div>
          </aside>
        </div>
      `,
      footer: `
        <button class="btn btn-primary" type="button" data-action="scenario-save-draft" ${check.ok && !revisionRunning && !readOnly ? '' : 'disabled'}>保存到剧本库</button>
        <button class="btn btn-ghost" type="button" data-action="scenario-discard-draft">丢弃</button>
        <span class="spacer"></span>
        <span class="tiny faint">${readOnly ? '本地文件库不可用，暂时只读；修复后点“刷新文件库”。' : check.ok ? '保存后可在剧本库继续复制或导出。' : '先修正校验问题才能保存。'}</span>
        <button class="btn btn-ghost" type="button" data-action="modal-close">稍后</button>
      `,
      onMount: (modal) => {
        const log = modal.querySelector('#scenarioChatLog');
        if (log) log.scrollTop = log.scrollHeight;
        const input = modal.querySelector('#scenarioRevisionInput');
        if (input) {
          input.addEventListener('keydown', (event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              runScenarioRevision();
            }
          });
          if (!revisionRunning) setTimeout(() => input.focus(), 60);
        }
      }
    });
  }

  async function reviseScenarioPackage(profile, current, feedback, job) {
    let messages = [
      { role: 'system', content: DnD.Scenario.systemPrompt() },
      { role: 'user', content: DnD.Scenario.revisionPrompt(current, feedback) }
    ];
    const signal = job.controller.signal;
    setScenarioJobStatus('正在修改剧本…', '');
    const parsed = await requestParsed(
      (msgs) => DnD.API.chat(profile, msgs, { tools: null, maxTokens: DnD.clamp(DnD.intOr(profile.maxTokens, 24000), 4096, 32000), retries: 0, signal }),
      messages,
      DnD.Scenario.parseJson,
      '你没有输出可解析的剧本 JSON。请只输出修改后的完整 <scenario_json>...</scenario_json>，不要解释。'
    );
    messages = parsed.messages;
    let finalText = parsed.text;
    let scenario = parsed.value;
    let check = DnD.Scenario.validate(scenario);
    for (let repair = 0; repair < 2 && !check.ok; repair++) {
      messages.push({ role: 'assistant', content: finalText });
      messages.push({ role: 'user', content: DnD.Scenario.repairPrompt(check.problems) });
      const fixed = await DnD.API.chat(profile, messages, { tools: null, maxTokens: DnD.clamp(DnD.intOr(profile.maxTokens, 24000), 4096, 32000), retries: 0, signal });
      finalText = fixed.content || '';
      scenario = DnD.Scenario.parseJson(finalText);
      check = DnD.Scenario.validate(scenario);
    }
    if (!check.ok) throw new Error(`修改后的剧本校验失败：${check.problems.join(' ')}`);
    const now = DnD.nowIso();
    return DnD.Scenario.normalize({
      ...check.scenario,
      id: current.id,
      origin: {
        ...(current.origin || {}),
        notes: [`${current.origin?.notes || ''}`, `修订：${feedback.slice(0, 200)}`].filter(Boolean).join('\n').slice(0, 1000)
      },
      createdAt: current.createdAt || now,
      updatedAt: now
    });
  }

  async function runScenarioRevision() {
    if (APP.scenarioJob?.running) return toast('剧本专家正在修改，先等它结束');
    const draft = APP.scenarioDraft;
    if (!draft) return toast('没有可修改的剧本草稿', 'bad');
    const input = $('#scenarioRevisionInput');
    const feedback = String(input?.value || '').trim();
    if (!feedback) return toast('先写修改意见', 'bad');
    const profile = DnD.ApiConfig.resolve(APP.settings.assignments.scenario);
    if (!profile) {
      toast('先配置剧本专家模型', 'bad');
      openApiScreen();
      return;
    }
    const snapshot = DnD.deepClone(draft);
    pushBoundedVersion(APP.scenarioVersions, snapshot);
    APP.scenarioChat.push({ role: 'user', text: feedback });
    if (APP.scenarioChat.length > 60) APP.scenarioChat = APP.scenarioChat.slice(-60);
    appendScenarioChatMessage('user', feedback);
    if (input) input.value = '';
    const pending = appendScenarioChatMessage('assistant', '正在按你的意见修改…', 'pending');
    const job = { running: true, controller: new AbortController(), revision: true };
    APP.scenarioJob = job;
    setScenarioJobStatus('正在修改…', '');
    try {
      const revised = await reviseScenarioPackage(profile, draft, feedback, job);
      APP.scenarioDraft = revised;
      APP.scenarioChat.push({
        role: 'assistant',
        text: `已按意见修改：《${revised.title}》。如果还要调整，继续告诉我；不满意可以撤销上一版。`
      });
      if (APP.scenarioChat.length > 60) APP.scenarioChat = APP.scenarioChat.slice(-60);
      APP.scenarioJob = null;
      closeAllModals();
      openScenarioDraftModal(revised);
      toast('剧本已更新');
    } catch (e) {
      pending?.root?.remove();
      const aborted = job.controller.signal.aborted || e?.kind === 'aborted' || e?.name === 'AbortError';
      const message = aborted ? '已停止修改，保留当前版本。' : DnD.API.friendlyError(e);
      APP.scenarioChat.push({ role: aborted ? 'assistant' : 'error', text: message });
      appendScenarioChatMessage(aborted ? 'assistant' : 'error', message);
      if (APP.scenarioVersions.at(-1) === snapshot) APP.scenarioVersions.pop();
      if (input) {
        input.value = feedback;
        input.focus();
      }
      setScenarioJobStatus(aborted ? '已停止' : '修改失败，可以重试', aborted ? '' : 'bad');
      APP.scenarioJob = null;
      if (!aborted) toast('剧本修改失败，见对话中的错误', 'bad');
    }
  }

  async function undoScenarioRevision() {
    if (APP.scenarioJob?.running) return toast('先在当前修改结束后再撤销');
    const previous = APP.scenarioVersions.pop();
    if (!previous) return toast('没有可撤销的版本');
    APP.scenarioDraft = previous;
    APP.scenarioChat.push({ role: 'assistant', text: '已撤销上一版修改。' });
    closeAllModals();
    openScenarioDraftModal(previous);
    toast('已撤销上一版');
  }

  async function saveScenarioDraft() {
    if (!APP.scenarioDraft) return;
    if (APP.scenarioBusy) return;
    if (APP.scenarioJob?.running) return toast('先等剧本专家完成当前修改', 'bad');
    APP.scenarioBusy = true;
    try {
      const saved = await DnD.Scenario.save(APP.scenarioDraft);
      APP.scenarioDraft = null;
      APP.scenarioChat = [];
      APP.scenarioVersions = [];
      closeAllModals();
      if (!APP.scenarioScreenOpen) await openScenarioScreen(saved.id);
      else await reloadScenarioLibrary(saved.id);
      toast(`已保存《${saved.title}》`);
    } catch (e) {
      toast(`保存剧本失败：${e.message}`, 'bad');
    } finally {
      APP.scenarioBusy = false;
    }
  }


  const SCENARIO_ACTIONS = new Set(['open-scenario', 'scenario-back', 'scenario-select', 'scenario-adapt', 'scenario-use', 'scenario-export', 'scenario-duplicate', 'scenario-delete', 'scenario-import', 'scenario-refresh', 'scenario-agent-create', 'scenario-agent-file', 'scenario-agent-research', 'scenario-generate', 'scenario-cancel-job', 'scenario-save-draft', 'scenario-resume-draft', 'scenario-revise', 'scenario-suggest', 'scenario-undo', 'scenario-discard-draft', 'scenario-open-api', 'scenario-workflow-create', 'scenario-workflow-brief', 'scenario-quick-create', 'scenario-workflow-start', 'scenario-workflow-next', 'scenario-workflow-back', 'scenario-workflow-revise', 'scenario-workflow-undo', 'scenario-workflow-stop', 'scenario-workflow-save', 'scenario-workflow-discard', 'scenario-workflow-resume', 'scenario-workflow-continue', 'scenario-workflow-close', 'scenario-workflow-auto-run', 'scenario-workflow-summary-player', 'scenario-workflow-summary-dm', 'scenario-workflow-copy-summary', 'scenario-workflow-export']);

  async function handleScenarioAction(action, el, event) {
    switch (action) {
      case 'open-scenario':
        openScenarioScreen(el.dataset.id || '');
        return;
      case 'scenario-back':
        closeScenarioScreen();
        return;
      case 'scenario-select':
        APP.scenarioSelectedId = el.dataset.id || '';
        renderScenarioScreen();
        return;
      case 'scenario-adapt':
        await openAdaptationScreen({ scenarioId: el.dataset.id || APP.scenarioSelectedId });
        return;
      case 'scenario-use':
        await useScenario(el.dataset.id || APP.scenarioSelectedId);
        return;
      case 'scenario-export':
        await exportScenarioFile(el.dataset.id || APP.scenarioSelectedId);
        return;
      case 'scenario-duplicate':
        await duplicateScenario(el.dataset.id || APP.scenarioSelectedId);
        return;
      case 'scenario-delete':
        await deleteScenario(el.dataset.id || APP.scenarioSelectedId);
        return;
      case 'scenario-import':
        triggerScenarioImport();
        return;
      case 'scenario-refresh': {
        const info = await DnD.Scenario.reload();
        await reloadScenarioLibrary();
        if (info.readOnly) toast(`刷新失败：${info.warning}`, 'bad');
        else toast('已刷新文件库');
        return;
      }
      case 'scenario-agent-create':
        openScenarioAgentModal('create');
        return;
      case 'scenario-agent-file':
        triggerScenarioFilePick();
        return;
      case 'scenario-agent-research':
        openScenarioAgentModal('research');
        return;
      case 'scenario-generate':
        await runScenarioAgentFromModal();
        return;
      case 'scenario-cancel-job':
        cancelScenarioJob();
        return;
      case 'scenario-save-draft':
        await saveScenarioDraft();
        return;
      case 'scenario-resume-draft':
        if (APP.scenarioDraft) openScenarioDraftModal(APP.scenarioDraft);
        return;
      case 'scenario-revise':
        await runScenarioRevision();
        return;
      case 'scenario-suggest':
        {
          const input = $('#scenarioRevisionInput');
          if (input) {
            input.value = el.dataset.text || '';
            input.focus();
            input.setSelectionRange(input.value.length, input.value.length);
          }
        }
        return;
      case 'scenario-undo':
        await undoScenarioRevision();
        return;
      case 'scenario-discard-draft':
        APP.scenarioDraft = null;
        APP.scenarioChat = [];
        APP.scenarioVersions = [];
        closeAllModals();
        renderScenarioScreen();
        return;
      case 'scenario-open-api':
        openApiScreen();
        return;
      case 'scenario-workflow-create':
      case 'scenario-workflow-brief':
      case 'scenario-quick-create':
      case 'scenario-workflow-start':
      case 'scenario-workflow-next':
      case 'scenario-workflow-back':
      case 'scenario-workflow-revise':
      case 'scenario-workflow-undo':
      case 'scenario-workflow-stop':
      case 'scenario-workflow-save':
      case 'scenario-workflow-discard':
      case 'scenario-workflow-resume':
      case 'scenario-workflow-continue':
      case 'scenario-workflow-close':
      case 'scenario-workflow-auto-run':
      case 'scenario-workflow-summary-player':
      case 'scenario-workflow-summary-dm':
      case 'scenario-workflow-copy-summary':
      case 'scenario-workflow-export':
        await handleScenarioWorkflowAction(action, el, event);
        return;
    }
  }
