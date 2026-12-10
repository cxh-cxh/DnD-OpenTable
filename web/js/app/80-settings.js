  /* ------------------------------------------------------------------ */
  /* Settings modal                                                     */
  /* ------------------------------------------------------------------ */

  function providerOptionsHtml(selectedId, options) {
    const opts = options || {};
    const providers = DnD.ApiConfig.list();
    const head = opts.inherit
      ? `<option value="">${esc(opts.inherit)}</option>`
      : (opts.placeholder ? `<option value="">${esc(opts.placeholder)}</option>` : '');
    const body = providers.map((p) =>
      `<option value="${attr(p.id)}" ${p.id === selectedId ? 'selected' : ''}>${esc(p.name)} · ${esc(DnD.ApiConfig.kindLabel(p.kind))}</option>`
    ).join('');
    if (!body && !head) return '<option value="">（还没有供应商）</option>';
    return head + body;
  }

  function modelDatalistHtml(id) {
    const models = DnD.ApiConfig.modelSuggestions();
    return `<datalist id="${attr(id)}">${models.map((m) => `<option value="${attr(m)}"></option>`).join('')}</datalist>`;
  }

  function providerModelHint(providerId) {
    const p = DnD.ApiConfig.get(providerId);
    if (!p) return '';
    if (!p.models.length) return '这个供应商还没有模型列表；可以直接输入模型名。';
    return `已记录模型：${p.models.slice(0, 6).join('、')}${p.models.length > 6 ? '…' : ''}`;
  }

  function aiPlayersTabHtml() {
    if (!APP.game) return '<div class="empty">没有战役。</div>';
    const ids = APP.game.state.party.length ? APP.game.state.party : Object.keys(APP.game.characters);
    if (!ids.length) return '<div class="empty">还没有角色。</div>';
    const rows = ids.map((id) => {
      const ch = APP.game.characters[id];
      if (!ch) return '';
      const p = APP.game.players[id] || { controller: 'dm', enabled: false, api: null };
      const ov = p.api || {};
      const ready = p.controller === 'ai' ? playerReady(id) : false;
      return `
        <div class="profile-box" data-player-row="${attr(id)}">
          <div class="profile-title">
            <div class="avatar avatar-sm">${esc(initials(ch.name))}</div>
            <h3 style="margin:0">${esc(ch.name)}</h3>
            ${controllerBadge(p.controller)}
            <span class="spacer"></span>
            <button class="btn btn-xs" type="button" data-action="open-sheet" data-id="${attr(id)}">角色卡</button>
          </div>
          <div class="form-grid">
            <div class="field">
              <label>控制者</label>
              <select class="select controller-select" data-player-controller="${attr(id)}">
                <option value="human" ${p.controller === 'human' ? 'selected' : ''}>人类玩家</option>
                <option value="ai" ${p.controller === 'ai' ? 'selected' : ''}>AI 玩家（subagent）</option>
                <option value="dm" ${p.controller === 'dm' ? 'selected' : ''}>DM 同伴</option>
              </select>
            </div>
            <div class="field">
              <label>AI 启用</label>
              <label class="checkbox"><input type="checkbox" data-player-enabled="${attr(id)}" ${p.enabled ? 'checked' : ''}> 允许 DM 在回合中询问</label>
              <div class="hint">${p.controller === 'ai' ? (ready ? `使用：${esc(assignmentLabel(DnD.playerProfile(APP.game, id, APP.settings)))}` : '玩家默认模型未配置；可在“API 配置”页绑定供应商。') : '只有 AI 玩家会进入回合询问。'}</div>
            </div>
          </div>
          ${p.controller === 'ai' ? `
          <details class="mt-12" ${ov.providerId || ov.model ? 'open' : ''} data-player-override="${attr(id)}">
            <summary>独立模型（可选；留空则继承玩家默认）</summary>
            <div class="form-grid mt-6">
              <div class="field">
                <label>供应商</label>
                <select class="select" data-player-field="providerId">
                  ${providerOptionsHtml(ov.providerId || '', { inherit: '继承玩家默认' })}
                </select>
              </div>
              <div class="field">
                <label>模型</label>
                <input class="input" data-player-field="model" value="${attr(ov.model || '')}" placeholder="继承玩家默认" list="player-model-list" autocomplete="off">
                <div class="hint">${esc(providerModelHint(ov.providerId || APP.settings.assignments.player.providerId))}</div>
              </div>
              <div class="field">
                <label>Temperature</label>
                <input class="input" type="number" step="0.05" min="0" max="2" data-player-field="temperature" value="${attr(ov.temperature ?? '')}" placeholder="继承">
              </div>
              <div class="field">
                <label>Max tokens</label>
                <input class="input" type="number" min="1" max="16000" data-player-field="maxTokens" value="${attr(ov.maxTokens ?? '')}" placeholder="继承">
              </div>
            </div>
            <div class="form-actions"><button class="btn btn-sm" type="button" data-action="test-player" data-id="${attr(id)}">测试这个玩家</button><span class="api-status" id="status-player-${attr(id)}"></span></div>
          </details>` : ''}
        </div>`;
    }).join('');

    return `
      ${modelDatalistHtml('player-model-list')}
      <div class="section-sub">人类玩家由主聊天控制；AI 玩家由 DM 通过 <span class="mono">round</span> 回合询问；DM 同伴由 DM 直接扮演。AI 玩家默认继承“玩家默认模型”，也可以在这里单独指定。供应商和 DM/玩家默认绑定在 <button class="link-btn" type="button" data-action="open-api">API 配置</button> 页。</div>
      <div class="character-list">${rows}</div>
      <div class="form-actions"><button class="btn" type="button" data-action="add-character">＋ 添加角色</button><button class="btn" type="button" data-action="open-character">👤 角色库</button><button class="btn" type="button" data-action="import-character">导入角色 JSON</button><button class="btn btn-primary" type="button" data-action="save-settings">保存角色设置</button></div>
    `;
  }

  function openSettingsModal(tab) {
    if (tab === 'api') {
      openApiScreen();
      return;
    }
    if (APP.apiScreenOpen) closeApiScreen();
    const activeTab = tab === 'players' ? 'game' : (tab || 'game');
    const selectedWorldview = DnD.Worldview.normalizeId(APP.game?.worldviewId || APP.settings.worldview);
    const gameTab = APP.game ? `
      <div class="form-grid">
        <div class="field">
          <label>主题</label>
          <select class="select" id="setting-theme">
            <option value="dark" ${APP.settings.theme === 'dark' ? 'selected' : ''}>暗夜</option>
            <option value="parchment" ${APP.settings.theme === 'parchment' ? 'selected' : ''}>羊皮纸</option>
            <option value="greywater" ${APP.settings.theme === 'greywater' ? 'selected' : ''}>海雾灯塔（Greywater）</option>
          </select>
        </div>
        <div class="field">
          <label>全局世界观</label>
          <select class="select" id="setting-worldview" data-current="${attr(selectedWorldview)}">
            ${DnD.Worldview.list().map((world) => `<option value="${attr(world.id)}" ${selectedWorldview === world.id ? 'selected' : ''}>${esc(world.name)}${world.license === 'CC-BY-4.0' ? '（CC BY 4.0）' : ''}</option>`).join('')}
          </select>
          <div class="hint">影响 DM、剧本 agent 和百科 writer 的世界观锚点；切换后当前战役也会使用新世界观。</div>
        </div>
        <div class="field">
          <label>DM 上下文模式</label>
          <select class="select" id="setting-contextMode">
            <option value="compact" ${APP.settings.contextMode === 'compact' ? 'selected' : ''}>精简（冒险 + 屏风）</option>
            <option value="standard" ${APP.settings.contextMode === 'standard' ? 'selected' : ''}>标准（+ 秘密 / 地名志 / 世界事件）</option>
            <option value="full" ${APP.settings.contextMode === 'full' ? 'selected' : ''}>完整（全部 dm/ + 核心规则）</option>
          </select>
          <div class="hint">内容越大越一致，但每回合 token 越多。索引之外的文件 DM 可以按需读取。</div>
        </div>
        <div class="field">
          <label>历史消息条数</label>
          <input class="input" type="number" min="4" max="200" id="setting-historyLimit" value="${APP.settings.historyLimit}">
        </div>
        <div class="field">
          <label>工具循环上限</label>
          <input class="input" type="number" min="2" max="40" id="setting-maxIterations" value="${APP.settings.maxToolIterations}">
        </div>
        <div class="field">
          <label>世界回合间隔（beat）</label>
          <input class="input" type="number" min="1" max="20" id="setting-worldTurnBeats" value="${APP.settings.worldTurnEveryBeats}">
          <div class="hint">DM2 默认每 N 个 beat 推进一次；跨日、时钟填满和长时间跳跃也会触发。</div>
        </div>
        <div class="field">
          <label>支线最多领先主线（分钟）</label>
          <input class="input" type="number" min="0" max="1440" id="setting-sideLineMaxLead" value="${APP.settings.sideLineMaxLead}">
          <div class="hint">支线落后时可以追到主线；从主线同刻起最多领先这个值。0 表示不能领先。</div>
        </div>
        <div class="field">
          <label>支线单次 tick 上限（分钟）</label>
          <input class="input" type="number" min="1" max="1440" id="setting-sideLineMaxTick" value="${APP.settings.sideLineMaxTick}">
          <div class="hint">超过这个时长的休息/阅读/赶路用 thread wait 挂起，不要连续 tick。</div>
        </div>
        <div class="field">
          <label>冒险内容注入</label>
          <select class="select" id="setting-contentInjection">
            <option value="retrieval" ${APP.settings.contentInjection === 'retrieval' ? 'selected' : ''}>按需检索（推荐，省 token）</option>
            <option value="full" ${APP.settings.contentInjection === 'full' ? 'selected' : ''}>全量注入（最一致，最贵）</option>
          </select>
          <div class="hint">按需检索只注入屏风、开场、当前地点相关片段；其余内容由 DM 用 search_content / read_content 读取。</div>
        </div>
        <div class="field">
          <label>按需内容预算（字符）</label>
          <input class="input" type="number" min="2000" max="60000" id="setting-contentBriefChars" value="${APP.settings.contentBriefChars}">
          <div class="hint">每次 prompt 最多注入多少字符的冒险片段；超出部分留在内容索引里。</div>
        </div>
        <div class="field">
          <label>上下文预算（tokens）</label>
          <input class="input" type="number" min="8000" max="200000" id="setting-contextBudgetTokens" value="${APP.settings.contextBudgetTokens}">
          <div class="hint">system + 历史 + 工具 schema 的估算上限；超出时自动精简内容、历史或上下文模式。</div>
        </div>
        <div class="field span-2">
          <label class="checkbox"><input type="checkbox" id="setting-sideLineCycles" ${APP.settings.sideLineCycles ? 'checked' : ''}> 启用时间线循环（最早事件优先 → 支线/主线等待心跳）</label>
        </div>
        <div class="field span-2">
          <label class="checkbox"><input type="checkbox" id="setting-survival" ${DnD.survivalEnabled(APP.game) ? 'checked' : ''} ${DnD.campaignHasStarted(APP.game) ? 'disabled' : ''}> 启用生存资源（饱腹 / 精力）</label>
          <div class="hint">${DnD.campaignHasStarted(APP.game) ? '开局时已锁定。' : '按游戏时间衰减；食物/休息补充；低值后果由 DM 裁决。'}</div>
        </div>
        <div class="field span-2">
          <label class="checkbox"><input type="checkbox" id="setting-showDice" ${APP.settings.showDiceBreakdown ? 'checked' : ''}> 在骰子卡上显示逐颗骰子明细</label>
        </div>
        <div class="field span-2">
          <label class="checkbox"><input type="checkbox" id="setting-encyclopediaArchivist" ${APP.settings.encyclopediaArchivist !== false ? 'checked' : ''}> 自动百科档案员（每回合一次小调用；有候选时加载精简剧本/世界上下文）</label>
        </div>
      </div>
      <div class="form-actions"><button class="btn btn-primary" type="button" data-action="save-settings">保存游戏设置</button></div>
    ` : '<div class="empty">先载入一场战役。</div>';

    const about = `
      <div class="section-title">DnD Open Table <span class="tiny faint">v${esc(DnD.VERSION)}</span></div>
      <p class="muted">一个自包含的浏览器 D&D 5e 跑团桌。代码 MIT；规则与冒险内容 CC-BY-4.0（SRD 归属见 NOTICE）。没有第三方依赖；核心是单文件 HTML，可选的本地服务负责密钥隔离和 CORS 转发。</p>
      <div class="kv"><span>构建时间</span><span>${esc(APP.content.builtAt || '—')}</span></div>
      <div class="kv"><span>内容文件</span><span>${Object.keys(APP.content.files || {}).length}</span></div>
      <div class="kv"><span>内容同步</span><span>${esc(APP.content.manifest?.syncedAt || '—')}</span></div>
      <div class="kv"><span>上游</span><span>${esc(APP.content.manifest?.upstream || '—')}</span></div>
      <div class="kv"><span>API 模式</span><span>${DnD.ApiConfig.info().mode === 'server' ? '本地服务（密钥只存磁盘）' : '浏览器密钥库'}</span></div>
      <div class="kv"><span>供应商</span><span>${DnD.ApiConfig.list().length}</span></div>
      <div class="form-actions">
        <button class="btn" type="button" data-action="open-content" data-path="_meta/LICENSE">查看 MIT 许可证</button>
        <button class="btn" type="button" data-action="open-content" data-path="_meta/NOTICE">查看 NOTICE</button>
        <button class="btn" type="button" data-action="export-diagnostics">导出诊断</button>
      </div>
      <div class="divider"></div>
      <div class="section-sub">API 供应商与密钥在独立的 <b>API 配置</b> 页管理，不属于界面设置，也不会进入战役存档或诊断导出。</div>
      <div class="form-actions">
        <button class="btn" type="button" data-action="open-api">打开 API 配置</button>
        <button class="btn btn-danger" type="button" data-action="clear-settings">清除界面设置</button>
      </div>
    `;

    openModal({
      title: '设置',
      subtitle: '界面与游戏规则；角色和 AI/人类控制者已在开局时确定，局内不可更改。API 供应商在独立页面配置。',
      size: 'modal-xl',
      body: `
        <div class="tabs">
          <button class="tab ${activeTab === 'game' ? 'active' : ''}" data-action="tab" data-tab="game">游戏</button>
          <button class="tab ${activeTab === 'about' ? 'active' : ''}" data-action="tab" data-tab="about">关于</button>
          <span class="spacer"></span>
          <button class="btn btn-xs btn-ghost" type="button" data-action="open-api" style="align-self:center">🔌 API 配置</button>
        </div>
        <div style="padding-top:16px">
          <div class="tab-panel ${activeTab === 'game' ? 'active' : ''}" data-panel="game">
            ${gameTab}
          </div>
          <div class="tab-panel ${activeTab === 'about' ? 'active' : ''}" data-panel="about">
            ${about}
          </div>
        </div>
      `,
      footer: `<span class="tiny faint">界面设置保存在 localStorage；密钥由独立的 API 配置管理。</span><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>`
    });
  }

  function saveSettingsFromModals() {
    const theme = $('#setting-theme')?.value;
    if (theme) APP.settings.theme = theme;
    const worldviewSelect = $('#setting-worldview');
    const worldview = worldviewSelect?.value;
    if (worldview) {
      const nextWorldview = DnD.Worldview.normalizeId(worldview);
      const changed = nextWorldview !== String(worldviewSelect.dataset.current || '');
      if (APP.game) {
        APP.game.worldviewId = nextWorldview;
        if (APP.game.state?.campaign) APP.game.state.campaign.worldviewId = nextWorldview;
      }
      // The open game is authoritative for itself; the setting is the default
      // for new scenarios/games. Only change the default when the user changed
      // the selector (or when there is no game to inherit from).
      if (!APP.game || changed) APP.settings.worldview = nextWorldview;
    }
    const contextMode = $('#setting-contextMode')?.value;
    if (contextMode) APP.settings.contextMode = contextMode;
    const historyLimit = $('#setting-historyLimit')?.value;
    if (historyLimit) APP.settings.historyLimit = DnD.clamp(DnD.intOr(historyLimit, 40), 4, 200);
    const maxIter = $('#setting-maxIterations')?.value;
    if (maxIter) APP.settings.maxToolIterations = DnD.clamp(DnD.intOr(maxIter, 14), 2, 40);
    const worldBeats = $('#setting-worldTurnBeats')?.value;
    if (worldBeats !== undefined && worldBeats !== '') APP.settings.worldTurnEveryBeats = DnD.clamp(DnD.intOr(worldBeats, 4), 1, 20);
    const sideLead = $('#setting-sideLineMaxLead')?.value;
    if (sideLead !== undefined && sideLead !== '') APP.settings.sideLineMaxLead = DnD.clamp(DnD.intOr(sideLead, 60), 0, 1440);
    const sideTick = $('#setting-sideLineMaxTick')?.value;
    if (sideTick !== undefined && sideTick !== '') APP.settings.sideLineMaxTick = DnD.clamp(DnD.intOr(sideTick, 60), 1, 1440);
    const injection = $('#setting-contentInjection')?.value;
    if (injection === 'retrieval' || injection === 'full') APP.settings.contentInjection = injection;
    const briefChars = $('#setting-contentBriefChars')?.value;
    if (briefChars !== undefined && briefChars !== '') APP.settings.contentBriefChars = DnD.clamp(DnD.intOr(briefChars, 9000), 2000, 60000);
    const budgetTokens = $('#setting-contextBudgetTokens')?.value;
    if (budgetTokens !== undefined && budgetTokens !== '') APP.settings.contextBudgetTokens = DnD.clamp(DnD.intOr(budgetTokens, DnD.DEFAULT_CONTEXT_BUDGET_TOKENS), 8000, 200000);
    const sideCycles = $('#setting-sideLineCycles');
    if (sideCycles) APP.settings.sideLineCycles = sideCycles.checked;
    const showDice = $('#setting-showDice');
    if (showDice) APP.settings.showDiceBreakdown = showDice.checked;
    const archivistToggle = $('#setting-encyclopediaArchivist');
    if (archivistToggle) APP.settings.encyclopediaArchivist = !!archivistToggle.checked;
    const survivalToggle = $('#setting-survival');
    if (survivalToggle && !survivalToggle.disabled && APP.game) {
      DnD.setSurvivalEnabled(APP.game, survivalToggle.checked);
    }

    persistSettings();
    applyTheme();
    if (APP.game) {
      ensureActiveCharacter();
      DnD.ensureThreads(APP.game);
      scheduleSave();
    }
    if (APP.game) renderAll();
    else renderStartScreen();
    closeModal();
    toast('设置已保存');
  }

  async function testPlayerProfile(id) {
    const details = document.querySelector(`[data-player-override="${CSS.escape(id)}"]`);
    const binding = { ...APP.settings.assignments.player };
    if (details) {
      details.querySelectorAll('[data-player-field]').forEach((input) => {
        const key = input.dataset.playerField;
        if (input.type === 'checkbox') {
          if (input.checked) binding[key] = true;
        } else if (String(input.value || '').trim()) {
          binding[key] = ['temperature', 'maxTokens'].includes(key) ? DnD.numberOr(input.value, undefined) : input.value.trim();
        }
      });
    }
    const profile = DnD.ApiConfig.resolve(binding);
    const status = $(`#status-player-${id}`);
    if (!profile) {
      if (status) {
        status.className = 'api-status bad';
        status.textContent = '玩家默认模型还没配置';
      }
      return;
    }
    if (status) {
      status.className = 'api-status';
      status.textContent = '测试中…';
    }
    try {
      const res = await DnD.API.testConnection(profile);
      if (status) {
        status.className = 'api-status ok';
        status.innerHTML = `<span class="dot"></span> 连接成功 · ${esc(res.model)}`;
      }
      toast('玩家模型连接成功');
    } catch (e) {
      if (status) {
        status.className = 'api-status bad';
        status.textContent = DnD.API.friendlyError(e).split('\n')[0];
      }
      toast(DnD.API.friendlyError(e), 'bad');
    }
  }


  const SETTINGS_ACTIONS = new Set(['save-settings', 'test-player', 'clear-settings']);

  async function handleSettingsAction(action, el, event) {
    switch (action) {
      case 'save-settings':
        saveSettingsFromModals();
        return;
      case 'test-player':
        await testPlayerProfile(el.dataset.id);
        return;
      case 'clear-settings':
        if (confirm('清除界面设置（主题、上下文、角色绑定）？API 供应商和密钥不会受影响，存档也不会被删除。')) {
          try {
            localStorage.removeItem(SETTINGS_KEY);
            localStorage.removeItem(LEGACY_SETTINGS_KEY);
          } catch { /* ignore */ }
          APP.legacyApi = null;
          APP.settings = loadSettings();
          applyTheme();
          closeModal();
          toast('界面设置已清除');
        }
        return;
    }
  }
