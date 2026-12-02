  /* ------------------------------------------------------------------ */
  /* API configuration page                                             */
  /* ------------------------------------------------------------------ */

  function openApiScreen(providerId) {
    closeAllModals();
    closeSidebar();
    APP.apiScreenOpen = true;
    APP.apiAdding = false;
    APP.apiDraft = null;
    const providers = DnD.ApiConfig.list();
    const wanted = providerId || APP.apiSelectedId;
    APP.apiSelectedId = providers.some((p) => p.id === wanted) ? wanted : (providers[0]?.id || '');
    const screen = $('#apiScreen');
    if (!screen) return;
    screen.classList.remove('hidden');
    renderApiScreen();
    screen.scrollTop = 0;
  }

  function closeApiScreen() {
    APP.apiScreenOpen = false;
    $('#apiScreen')?.classList.add('hidden');
    if (APP.scenarioScreenOpen) renderScenarioScreen();
    else if (APP.characterScreenOpen) renderCharacterScreen();
    else if (APP.adaptScreenOpen) renderAdaptationScreen();
    else if (APP.game) renderAll();
    else renderStartScreen();
  }

  function apiModeBadge() {
    const info = DnD.ApiConfig.info();
    return info.mode === 'server'
      ? '<span class="badge badge-ai" title="密钥只保存在本机配置文件；浏览器只收到脱敏信息">本地服务 · 密钥只存磁盘</span>'
      : '<span class="badge" title="密钥保存在浏览器 localStorage">浏览器模式</span>';
  }

  function apiProviderListHtml(selectedId) {
    const providers = DnD.ApiConfig.list();
    if (!providers.length) {
      return '<div class="empty" style="padding:18px 0">还没有供应商。点击“添加供应商”从模板开始。</div>';
    }
    return providers.map((p) => `
      <button type="button" class="api-provider ${p.id === selectedId ? 'active' : ''}" data-action="api-select" data-id="${attr(p.id)}">
        <span class="api-provider-top">
          <span class="api-provider-name">${esc(p.name)}</span>
          <span class="badge ${p.kind === 'anthropic' ? 'badge-human' : ''}">${esc(p.kind === 'anthropic' ? 'Anthropic' : 'OpenAI')}</span>
        </span>
        <span class="api-provider-url mono">${esc(p.baseUrl || '未设置 Base URL')}</span>
        <span class="api-provider-meta">
          <span class="${p.hasKey ? 'good' : 'faint'}">${p.hasKey ? '🔑 已保存' : '无 key'}</span>
          <span class="faint">·</span>
          <span class="faint">${p.models.length} 个模型</span>
        </span>
      </button>`).join('');
  }

  function presetPickerHtml() {
    return `
      <div class="api-editor-head">
        <div>
          <div class="api-section-title">选择供应商模板</div>
          <div class="section-sub">模板只填充协议、Base URL 和常见模型名；你随时可以改。API Key 需要你自己填写。</div>
        </div>
        <span class="spacer"></span>
        <button class="btn btn-sm btn-ghost" type="button" data-action="api-cancel-add">取消</button>
      </div>
      <div class="preset-grid">
        ${DnD.ApiConfig.PRESETS.map((p) => `
          <button class="preset-card" type="button" data-action="api-use-preset" data-preset="${attr(p.id)}">
            <div class="preset-name">${esc(p.name)}</div>
            <div class="preset-meta">${esc(DnD.ApiConfig.kindLabel(p.kind))}</div>
            <div class="preset-url mono">${esc(p.baseUrl || '自定义 URL')}</div>
            <div class="preset-note">${esc(p.note || '')}</div>
          </button>`).join('')}
      </div>
    `;
  }

  function providerEditorHtml() {
    const draft = APP.apiDraft;
    const provider = draft || DnD.ApiConfig.get(APP.apiSelectedId);
    if (!provider) return '<div class="empty">选择左侧供应商，或添加一个新的。</div>';
    const isNew = !!draft;
    const p = { ...provider };
    const preset = DnD.ApiConfig.preset(p.presetId);
    const keyLink = preset?.keyUrl
      ? ` · <a href="${attr(preset.keyUrl)}" target="_blank" rel="noopener noreferrer">获取 key</a>`
      : '';
    const keyHint = isNew
      ? '粘贴 API Key。也可以留空，用于本地无鉴权服务。'
      : (p.hasKey
        ? '已保存；留空保持不变。密钥不会回显。'
        : '尚未保存密钥。需要鉴权的服务请填写。');
    const headerHint = p.hasExtraHeaders
      ? `已保存 ${p.extraHeaderNames?.length || 0} 个额外请求头：${(p.extraHeaderNames || []).map(esc).join('、')}。留空保持不变；填入 JSON 会整体替换。`
      : '可选。JSON 对象或每行 Key: Value。';
    const modelValue = (p.models || []).join('\n');
    return `
      <div class="api-editor-head">
        <div>
          <div class="api-section-title">${isNew ? '新供应商' : esc(p.name)}</div>
          <div class="section-sub">${isNew ? '填写连接信息后保存。' : `${esc(DnD.ApiConfig.kindLabel(p.kind))} · ${esc(p.baseUrl)}`}</div>
        </div>
        <span class="spacer"></span>
        ${!isNew ? `<button class="btn btn-xs" type="button" data-action="api-use-for-scenario" data-id="${attr(p.id)}">设为剧本专家</button>
        <button class="btn btn-xs" type="button" data-action="api-use-for-character" data-id="${attr(p.id)}">设为角色专家</button>
        <button class="btn btn-xs" type="button" data-action="api-use-for-adapt" data-id="${attr(p.id)}">设为适配专家</button>
        <button class="btn btn-xs" type="button" data-action="api-use-for-dm" data-id="${attr(p.id)}">设为 DM</button>
        <button class="btn btn-xs" type="button" data-action="api-use-for-player" data-id="${attr(p.id)}">设为玩家默认</button>
        <button class="btn btn-xs btn-danger" type="button" data-action="api-delete-provider" data-id="${attr(p.id)}">删除</button>` : ''}
      </div>
      <form id="apiProviderForm" data-provider-form data-provider-id="${attr(isNew ? '' : p.id)}">
        <input type="hidden" name="clearKey" value="0">
        <input type="hidden" name="clearHeaders" value="0">
        <div class="form-grid">
          <div class="field">
            <label>名称</label>
            <input class="input" name="name" value="${attr(p.name || '')}" placeholder="例如 DeepSeek 主账号" autocomplete="off">
          </div>
          <div class="field">
            <label>协议</label>
            <select class="select" name="kind">
              <option value="openai" ${p.kind !== 'anthropic' ? 'selected' : ''}>OpenAI 兼容 (/chat/completions)</option>
              <option value="anthropic" ${p.kind === 'anthropic' ? 'selected' : ''}>Anthropic Messages (/v1/messages)</option>
            </select>
          </div>
          <div class="field span-2">
            <label>Base URL</label>
            <input class="input" name="baseUrl" value="${attr(p.baseUrl || '')}" placeholder="https://api.example.com/v1" autocomplete="off" spellcheck="false">
            <div class="hint">只写 Base；程序会自动补 <span class="mono">/chat/completions</span> 或 <span class="mono">/v1/messages</span>。</div>
          </div>
          <div class="field span-2">
            <label>API Key</label>
            <div class="key-row">
              <input class="input" type="password" name="apiKey" value="" placeholder="${attr(p.hasKey ? '已保存（留空保持不变）' : 'sk-...')}" autocomplete="new-password" spellcheck="false">
              <button class="btn btn-sm" type="button" data-action="toggle-key">显示</button>
              ${p.hasKey ? `<button class="btn btn-sm" type="button" data-action="api-clear-key" data-flag-active="${p.clearKey ? '1' : '0'}">${p.clearKey ? '取消清除' : '清除密钥'}</button>` : ''}
            </div>
            <div class="hint">${esc(keyHint)}${keyLink}</div>
          </div>
          <div class="field span-2">
            <label>模型列表（每行一个）</label>
            <textarea class="textarea" name="models" rows="4" placeholder="deepseek-chat&#10;deepseek-reasoner">${esc(modelValue)}</textarea>
            <div class="hint">用于下拉建议，不是白名单；绑定模型时可以输入任意模型名。保存后可用“获取模型列表”自动填充。</div>
          </div>
          <div class="field">
            <label>超时（毫秒）</label>
            <input class="input" type="number" min="10000" max="600000" step="1000" name="timeoutMs" value="${attr(p.timeoutMs || 180000)}">
          </div>
          ${DnD.ApiConfig.info().mode === 'browser' ? `
          <div class="field">
            <label>网络</label>
            <label class="checkbox"><input type="checkbox" name="proxy" ${p.proxy ? 'checked' : ''}> 通过 /api/proxy 转发</label>
            <div class="hint">仅浏览器模式需要；接口不支持 CORS 时使用。</div>
          </div>` : '<div class="field"><label>网络</label><div class="hint" style="margin-top:6px">本地服务模式：请求由 server.mjs 转发，浏览器不接触密钥。</div></div>'}
          <div class="field span-2">
            <label>额外请求头（JSON，可选）</label>
            <textarea class="textarea" name="extraHeaders" rows="2" placeholder='{"HTTP-Referer":"https://your.site"}'></textarea>
            <div class="hint">${esc(headerHint)}</div>
          </div>
        </div>
        <div class="form-actions">
          <button class="btn btn-primary" type="submit">${isNew ? '保存供应商' : '保存修改'}</button>
          ${!isNew ? `<button class="btn" type="button" data-action="api-test-provider">保存并测试</button>
          <button class="btn" type="button" data-action="api-fetch-models">获取模型列表</button>` : ''}
          ${p.hasExtraHeaders ? `<button class="btn btn-sm btn-ghost" type="button" data-action="api-clear-headers">清除额外请求头</button>` : ''}
          <span class="api-status" id="api-provider-status"></span>
        </div>
      </form>
    `;
  }

  function assignmentFieldsHtml(prefix, binding, options) {
    const opts = options || {};
    const inheritLabel = opts.inheritLabel || '';
    return `
      <div class="form-grid">
        <div class="field">
          <label>供应商</label>
          <select class="select" id="assign-${prefix}-provider">
            ${providerOptionsHtml(binding.providerId, { placeholder: inheritLabel || '（未选择）' })}
          </select>
        </div>
        <div class="field">
          <label>模型</label>
          <input class="input" id="assign-${prefix}-model" value="${attr(binding.model || '')}" placeholder="${attr(inheritLabel || '模型名')}" list="api-model-list" autocomplete="off">
          <div class="hint">${esc(providerModelHint(binding.providerId))}</div>
        </div>
        <div class="field">
          <label>Temperature</label>
          <input class="input" type="number" step="0.05" min="0" max="2" id="assign-${prefix}-temperature" value="${attr(binding.temperature ?? 0.8)}">
        </div>
        <div class="field">
          <label>Max tokens</label>
          <input class="input" type="number" min="0" max="32000" id="assign-${prefix}-maxTokens" value="${attr(binding.maxTokens ?? 0)}">
          <div class="hint">0 或留空 = 不限制。Anthropic 必须发送 max_tokens，留空时使用 8192 兜底。</div>
          ${prefix === 'scenario' ? '<div class="hint">长剧本建议 24000；worldSeed 会增加输出体积，推理模型会额外消耗 reasoning token。</div>' : ''}
          ${prefix === 'character' ? '<div class="hint">角色卡建议 4096；交互问答每轮也使用同一预算。</div>' : ''}
          ${prefix === 'adapt' ? '<div class="hint">适配评估返回结构化 JSON；4096 通常足够。</div>' : ''}
        </div>
        <div class="field">
          <label>Reasoning effort</label>
          <select class="select" id="assign-${prefix}-reasoningEffort">
            <option value="" ${!binding.reasoningEffort ? 'selected' : ''}>默认（不发送）</option>
            <option value="minimal" ${binding.reasoningEffort === 'minimal' ? 'selected' : ''}>minimal</option>
            <option value="low" ${binding.reasoningEffort === 'low' ? 'selected' : ''}>low</option>
            <option value="medium" ${binding.reasoningEffort === 'medium' ? 'selected' : ''}>medium</option>
            <option value="high" ${binding.reasoningEffort === 'high' ? 'selected' : ''}>high</option>
          </select>
          <div class="hint">仅部分 OpenAI-compatible 模型支持 reasoning_effort；Anthropic 会忽略。</div>
        </div>
        ${prefix === 'scenario' || prefix === 'character' || prefix === 'adapt' ? `
        <div class="field">
          <label>超时（毫秒）</label>
          <input class="input" type="number" min="10000" max="600000" step="10000" id="assign-${prefix}-timeoutMs" value="${attr(binding.timeoutMs ?? (prefix === 'scenario' ? 600000 : 300000))}">
          <div class="hint">${prefix === 'scenario' ? '生成完整剧本可能需要几分钟；默认 10 分钟，不自动重试。' : prefix === 'character' ? '交互创建需要多轮请求；默认 5 分钟，每次请求不自动重试。' : '评估或适配通常很快；默认 5 分钟，不自动重试。'}</div>
        </div>` : ''}
        ${prefix === 'dm' || prefix === 'worldDm' ? `
        <div class="field">
          <label>工具模式</label>
          <select class="select" id="assign-${prefix}-toolMode">
            <option value="auto" ${binding.toolMode === 'auto' ? 'selected' : ''}>自动（原生，失败回退文本）</option>
            <option value="native" ${binding.toolMode === 'native' ? 'selected' : ''}>原生 function calling</option>
            <option value="text" ${binding.toolMode === 'text' ? 'selected' : ''}>文本工具协议</option>
          </select>
        </div>` : ''}
      </div>`;
  }

  function assignmentsHtml() {
    const providers = DnD.ApiConfig.list();
    const dm = APP.settings.assignments.dm;
    const worldDm = APP.settings.assignments.worldDm;
    const player = APP.settings.assignments.player;
    const scenarioAgent = APP.settings.assignments.scenario;
    const characterAgent = APP.settings.assignments.character;
    const adaptAgent = APP.settings.assignments.adapt;
    const chars = APP.game ? DnD.aiPlayers(APP.game) : [];
    return `
      ${modelDatalistHtml('api-model-list')}
      <div class="divider"></div>
      <div class="api-section-title">模型绑定</div>
      <div class="section-sub">供应商和模型解耦：同一供应商可以给剧本专家、角色专家、适配专家、DM、玩家默认和每个 AI 角色使用不同模型。</div>
      ${providers.length ? '' : '<div class="notice bad">先添加至少一个供应商，才能绑定模型。</div>'}
      <form data-assignment-form>
        <div class="profile-box">
          <div class="profile-title">
            <h3 style="margin:0">剧本专家（第一级）</h3>
            ${scenarioReady() ? `<span class="badge badge-ai">${esc(scenarioAgent.model || '默认模型')}</span>` : '<span class="badge">未配置</span>'}
          </div>
          <div class="section-sub">只负责创作、改编和研究剧本；不创建角色，不运行游戏。建议用长上下文、写作能力强的模型。</div>
          ${assignmentFieldsHtml('scenario', scenarioAgent)}
          <div class="field">
            <label>模型上下文窗口（tokens）</label>
            <input class="input" type="number" min="0" max="2000000" step="1000" id="setting-scenario-context-window" value="${attr(scenarioAgent.contextWindow || 0)}" placeholder="留空 = 自动">
            <div class="hint">留空/0 = 自动；供应商不返回时填模型文档最大值。范围 32,000–2,000,000。</div>
          </div>
        </div>
        <div class="profile-box">
          <div class="profile-title">
            <h3 style="margin:0">角色专家（第二级）</h3>
            ${characterReady() ? `<span class="badge badge-ai">${esc(characterAgent.model || '默认模型')}</span>` : '<span class="badge">未配置</span>'}
          </div>
          <div class="section-sub">负责创建、校验和修改独立角色卡；不写剧本、不运行游戏。建议用擅长角色构建和对话的模型。</div>
          ${assignmentFieldsHtml('character', characterAgent)}
        </div>
        <div class="profile-box">
          <div class="profile-title">
            <h3 style="margin:0">适配专家（第三级）</h3>
            ${adaptReady() ? `<span class="badge badge-ai">${esc(adaptAgent.model || '默认模型')}</span>` : '<span class="badge">未配置</span>'}
          </div>
          <div class="section-sub">评估剧本与角色/队伍是否适配，并可创建适配版角色；不运行游戏，不读取 DM 秘密。</div>
          ${assignmentFieldsHtml('adapt', adaptAgent)}
        </div>
        <div class="profile-box">
          <div class="profile-title">
            <h3 style="margin:0">DM</h3>
            ${dmReady() ? `<span class="badge badge-ai">${esc(dm.model || '默认模型')}</span>` : '<span class="badge">未配置</span>'}
          </div>
          <div class="section-sub">负责叙事、裁决、掷骰和存档。建议使用支持工具调用的模型。</div>
          ${assignmentFieldsHtml('dm', dm)}
        </div>
        <div class="profile-box">
          <div class="profile-title">
            <h3 style="margin:0">世界 DM（DM2）</h3>
            ${DnD.ApiConfig.isReady(worldDm) ? `<span class="badge badge-ai">${esc(worldDm.model || '默认模型')}</span>` : '<span class="badge">继承 DM1</span>'}
          </div>
          <div class="section-sub">负责时间、天气、NPC 远行动、世界事件和长时间跳跃裁决。留空则继承 DM1；它不面对玩家，不写对话。</div>
          ${assignmentFieldsHtml('worldDm', worldDm, { inheritLabel: '继承 DM1' })}
          <div class="hint">供应商留空即完全继承 DM1；只有单独绑定供应商后，下面的温度和 token 才会生效。</div>
        </div>
        <div class="profile-box">
          <div class="profile-title">
            <h3 style="margin:0">玩家默认（subagent）</h3>
            ${DnD.ApiConfig.isReady(player) ? `<span class="badge badge-ai">${esc(player.model || '默认模型')}</span>` : '<span class="badge">未配置</span>'}
          </div>
          <div class="section-sub">每个 AI 玩家默认使用这个模型；玩家只拿到自己的角色卡和 DM 给的 scene。</div>
          ${assignmentFieldsHtml('player', player)}
        </div>
        ${chars.length ? `
        <div class="profile-box">
          <div class="profile-title"><h3 style="margin:0">AI 角色覆盖</h3><span class="badge">${chars.length}</span></div>
          <div class="section-sub">留空则继承玩家默认。覆盖只保存供应商 ID 和模型名，不包含任何密钥。</div>
          ${chars.map((id) => {
            const ch = APP.game.characters[id];
            const ov = APP.game.players[id]?.api || {};
            return `
              <div class="char-assign" data-char-assign="${attr(id)}">
                <div class="char-assign-name">${esc(ch?.name || id)}</div>
                <div class="form-grid">
                  <div class="field">
                    <label>供应商</label>
                    <select class="select" data-char-provider>
                      ${providerOptionsHtml(ov.providerId || '', { inherit: '继承玩家默认' })}
                    </select>
                  </div>
                  <div class="field">
                    <label>模型</label>
                    <input class="input" data-char-model value="${attr(ov.model || '')}" placeholder="继承玩家默认" list="api-model-list" autocomplete="off">
                  </div>
                  <div class="field">
                    <label>Temperature</label>
                    <input class="input" type="number" step="0.05" min="0" max="2" data-char-temperature value="${attr(ov.temperature ?? '')}" placeholder="继承">
                  </div>
                  <div class="field">
                    <label>Max tokens</label>
                    <input class="input" type="number" min="1" max="16000" data-char-maxTokens value="${attr(ov.maxTokens ?? '')}" placeholder="继承">
                  </div>
                </div>
              </div>`;
          }).join('')}
        </div>` : ''}
        <div class="form-actions">
          <button class="btn btn-primary" type="submit">保存角色绑定</button>
          <span class="hint">绑定保存在界面设置里，不含密钥。</span>
        </div>
      </form>
    `;
  }

  function apiSecurityHtml() {
    const info = DnD.ApiConfig.info();
    const server = info.mode === 'server';
    return `
      <div class="api-security">
        <div class="api-section-title">密钥隔离</div>
        ${server
          ? `<p class="small">密钥只保存在本机 <span class="mono">${esc(info.configPath || 'config/providers.json')}</span>。浏览器只收到脱敏后的供应商列表（是否已保存 key），请求由 <span class="mono">server.mjs</span> 附加密钥后转发。</p>`
          : `<p class="small">当前是浏览器模式：没有检测到本地服务。密钥保存在独立的 localStorage 键里，不进入战役状态、提示词、聊天记录、诊断或导出。若要让密钥离开浏览器，请运行 <span class="mono">npm start</span> 后使用本地服务模式。</p>`}
        <ul class="api-security-list">
          <li>剧本专家 / 角色专家 / 适配专家 / DM / 玩家 agent 只收到消息和模型名，不收到供应商配置或密钥。</li>
          <li>内容工具只能读取嵌入的内容库，不能读取 <span class="mono">config/</span>。</li>
          <li>联网研究只走本地服务的公开 http(s) 搜索/读取接口；不接触密钥，也不允许内网地址。</li>
          <li>存档、角色、剧本、诊断和 Markdown 导出会剥离 key / authorization / extraHeaders 字段。</li>
        </ul>
        ${info.error ? `<div class="notice bad">${esc(info.error)}</div>` : ''}
        ${server && DnD.ApiConfig.secretValues().length
          ? `<div class="notice bad">浏览器 localStorage 里还留着旧版密钥。它们不会被使用，但建议清除。<button class="btn btn-xs" type="button" data-action="api-clear-vault">清除旧密钥</button></div>`
          : ''}
        <div class="form-actions">
          ${server
            ? `<button class="btn btn-sm" type="button" data-action="api-reload">重新加载配置文件</button>`
            : `<button class="btn btn-sm btn-danger" type="button" data-action="api-clear-vault">清除浏览器中的全部密钥</button>`}
        </div>
      </div>`;
  }

  function renderApiScreen() {
    const screen = $('#apiScreen');
    if (!screen || !APP.apiScreenOpen) return;
    const providers = DnD.ApiConfig.list();
    if (!APP.apiAdding && !APP.apiDraft && !providers.some((p) => p.id === APP.apiSelectedId)) {
      APP.apiSelectedId = providers[0]?.id || '';
    }
    const main = APP.apiAdding
      ? presetPickerHtml()
      : providerEditorHtml();
    const scrollTop = screen.scrollTop;
    screen.innerHTML = `
      <div class="api-shell">
        <header class="api-topbar">
          <button class="btn btn-ghost" type="button" data-action="api-back">← 返回</button>
          <div class="api-brand">
            <div class="brand-mark">🔌</div>
            <div>
              <h1>API 配置</h1>
              <div class="api-sub">供应商、密钥与角色模型绑定</div>
            </div>
          </div>
          <span class="spacer"></span>
          ${apiModeBadge()}
          <button class="btn btn-primary" type="button" data-action="api-add">＋ 添加供应商</button>
        </header>
        <div class="api-layout">
          <aside class="api-side">
            <div class="api-side-title">供应商 <span class="faint">${providers.length}</span></div>
            <div class="api-provider-list">${apiProviderListHtml(APP.apiSelectedId)}</div>
            <button class="btn btn-sm btn-block" type="button" data-action="api-add">＋ 添加供应商</button>
            ${apiSecurityHtml()}
          </aside>
          <main class="api-main">
            ${main}
            ${assignmentsHtml()}
          </main>
        </div>
      </div>`;
    screen.scrollTop = scrollTop;
  }

  function startProviderDraft(presetId) {
    const preset = DnD.ApiConfig.preset(presetId);
    if (!preset) return;
    APP.apiDraft = {
      id: '',
      name: preset.name,
      presetId: preset.id,
      kind: preset.kind,
      baseUrl: preset.baseUrl,
      models: (preset.models || []).slice(),
      timeoutMs: 180000,
      proxy: false,
      hasKey: false,
      hasExtraHeaders: false,
      extraHeaderNames: []
    };
    APP.apiAdding = false;
    APP.apiSelectedId = '';
    renderApiScreen();
    const screen = $('#apiScreen');
    if (screen) screen.scrollTop = 0;
  }

  function readProviderForm() {
    const form = $('#apiProviderForm');
    if (!form) return null;
    const fd = new FormData(form);
    const current = APP.apiDraft || DnD.ApiConfig.get(APP.apiSelectedId);
    const input = {
      id: form.dataset.providerId || '',
      name: String(fd.get('name') || '').trim(),
      presetId: current?.presetId || '',
      kind: fd.get('kind') === 'anthropic' ? 'anthropic' : 'openai',
      baseUrl: String(fd.get('baseUrl') || '').trim(),
      models: String(fd.get('models') || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
      timeoutMs: DnD.intOr(fd.get('timeoutMs'), 180000),
      proxy: !!form.elements.proxy?.checked,
      clearKey: String(fd.get('clearKey') || '') === '1',
      clearHeaders: String(fd.get('clearHeaders') || '') === '1'
    };
    const key = String(fd.get('apiKey') || '').trim();
    if (key) input.apiKey = key;
    const headers = String(fd.get('extraHeaders') || '').trim();
    if (headers) input.extraHeaders = headers;
    return input;
  }

  async function saveProviderFromForm(options) {
    if (APP.apiBusy) return null;
    const opts = options || {};
    const input = readProviderForm();
    if (!input) return null;
    if (!input.name) {
      toast('供应商名称不能为空', 'bad');
      return null;
    }
    if (!/^https?:\/\//i.test(input.baseUrl)) {
      toast('Base URL 必须是 http(s) 地址', 'bad');
      return null;
    }
    APP.apiBusy = true;
    try {
      const saved = await DnD.ApiConfig.saveProvider(input);
      APP.apiDraft = null;
      APP.apiAdding = false;
      APP.apiSelectedId = saved.id;
      let bindChanged = false;
      if (!APP.settings.assignments.dm.providerId) {
        APP.settings.assignments.dm.providerId = saved.id;
        if (!APP.settings.assignments.dm.model) APP.settings.assignments.dm.model = saved.models[0] || '';
        bindChanged = true;
      }
      if (!APP.settings.assignments.player.providerId) {
        APP.settings.assignments.player.providerId = saved.id;
        if (!APP.settings.assignments.player.model) APP.settings.assignments.player.model = saved.models[0] || '';
        bindChanged = true;
      }
      if (!APP.settings.assignments.scenario.providerId) {
        APP.settings.assignments.scenario.providerId = saved.id;
        if (!APP.settings.assignments.scenario.model) APP.settings.assignments.scenario.model = saved.models[0] || '';
        bindChanged = true;
      }
      if (bindChanged) persistSettings();
      if (!opts.silent) {
        if (APP.game) renderAll();
        renderApiScreen();
        toast(DnD.ApiConfig.info().mode === 'server' ? '供应商已保存到本地配置文件' : '供应商已保存到浏览器');
      }
      return saved;
    } catch (e) {
      toast(DnD.API.friendlyError(e), 'bad');
      return null;
    } finally {
      APP.apiBusy = false;
    }
  }

  function removeProviderRefs(id) {
    let changed = false;
    for (const role of ['dm', 'worldDm', 'player', 'scenario', 'character', 'adapt']) {
      const binding = APP.settings.assignments[role];
      if (binding.providerId === id) {
        binding.providerId = '';
        binding.model = '';
        changed = true;
      }
    }
    if (APP.game) {
      for (const p of Object.values(APP.game.players)) {
        if (p.api?.providerId === id) {
          p.api = null;
          changed = true;
        }
      }
    }
    if (changed) persistSettings();
    return changed;
  }

  async function deleteProviderFromUi(id) {
    const provider = DnD.ApiConfig.get(id);
    if (!provider) return;
    if (!confirm(`删除供应商「${provider.name}」？使用它的剧本专家 / 角色专家 / 适配专家 / DM / 玩家绑定会被清空。`)) return;
    try {
      await DnD.ApiConfig.deleteProvider(id);
      removeProviderRefs(id);
      APP.apiSelectedId = DnD.ApiConfig.list()[0]?.id || '';
      APP.apiDraft = null;
      APP.apiAdding = false;
      if (APP.game) {
        scheduleSave();
        renderAll();
      } else {
        renderStartScreen();
      }
      renderApiScreen();
      toast('供应商已删除');
    } catch (e) {
      toast(DnD.API.friendlyError(e), 'bad');
    }
  }

  function setProviderFormStatus(text, kind) {
    const status = $('#api-provider-status');
    if (!status) return;
    status.className = `api-status ${kind || ''}`;
    status.textContent = text;
  }

  async function testProviderFromUi() {
    const saved = await saveProviderFromForm({ silent: true });
    if (!saved) return;
    renderApiScreen();
    const dmBinding = APP.settings.assignments.dm;
    const model = (dmBinding.providerId === saved.id && dmBinding.model)
      ? dmBinding.model
      : (saved.models[0] || '');
    if (!model) {
      setProviderFormStatus('先在模型列表里填一个模型名', 'bad');
      return;
    }
    setProviderFormStatus('测试中…', '');
    try {
      const profile = DnD.ApiConfig.resolve({ providerId: saved.id, model, temperature: 0.5, maxTokens: DnD.API.TEST_MAX_TOKENS });
      const res = await DnD.API.testConnection(profile);
      const reply = DnD.ApiConfig.redact(res.content || '').slice(0, 40) || '（空）';
      setProviderFormStatus(`连接成功 · ${res.model} · 回复：${reply}`, 'ok');
      toast('供应商连接成功');
    } catch (e) {
      setProviderFormStatus(DnD.API.friendlyError(e).split('\n')[0], 'bad');
      toast(DnD.API.friendlyError(e), 'bad');
    }
  }

  async function fetchModelsForProvider() {
    const saved = await saveProviderFromForm({ silent: true });
    if (!saved) return;
    renderApiScreen();
    setProviderFormStatus('正在获取模型列表…', '');
    try {
      const models = await DnD.ApiConfig.fetchModels(saved.id);
      renderApiScreen();
      setProviderFormStatus(models.length ? `已获取 ${models.length} 个模型` : '接口返回了空列表', models.length ? 'ok' : 'bad');
      toast(models.length ? `已获取 ${models.length} 个模型` : '接口没有返回模型', models.length ? '' : 'bad');
    } catch (e) {
      setProviderFormStatus(DnD.API.friendlyError(e).split('\n')[0], 'bad');
      toast(DnD.API.friendlyError(e), 'bad');
    }
  }

  function toggleProviderFlag(flag) {
    const form = $('#apiProviderForm');
    if (!form) return;
    const input = form.elements[flag];
    if (!input) return;
    input.value = input.value === '1' ? '0' : '1';
    const btn = $(`[data-action="api-${flag === 'clearKey' ? 'clear-key' : 'clear-headers'}"]`);
    if (btn) {
      const active = input.value === '1';
      btn.textContent = active ? '取消清除' : (flag === 'clearKey' ? '清除密钥' : '清除额外请求头');
      btn.classList.toggle('btn-danger', active);
    }
    setProviderFormStatus(input.value === '1' ? '保存后将清除该项；点“取消清除”可撤销。' : '', '');
  }

  function saveAssignmentsFromPage() {
    const readAssign = (prefix, fallback, options) => {
      const opts = options || {};
      const providerId = $(`#assign-${prefix}-provider`)?.value || '';
      const provider = DnD.ApiConfig.get(providerId);
      let model = $(`#assign-${prefix}-model`)?.value.trim() || '';
      if (providerId && !model) model = provider?.models[0] || '';
      const binding = normalizeAssignment({
        providerId,
        model,
        temperature: DnD.numberOr($(`#assign-${prefix}-temperature`)?.value, fallback.temperature),
        maxTokens: DnD.intOr($(`#assign-${prefix}-maxTokens`)?.value, fallback.maxTokens),
        reasoningEffort: $(`#assign-${prefix}-reasoningEffort`)?.value || '',
        ...(opts.toolMode ? { toolMode: $(`#assign-${prefix}-toolMode`)?.value || 'auto' } : {}),
        ...(opts.timeout ? { timeoutMs: DnD.intOr($(`#assign-${prefix}-timeoutMs`)?.value, fallback.timeoutMs) } : {})
      }, fallback);
      return binding;
    };
    for (const role of ['dm', 'worldDm', 'player', 'scenario', 'character', 'adapt']) {
      APP.settings.assignments[role] = readAssign(role, DEFAULT_ASSIGNMENTS[role], {
        toolMode: role === 'dm' || role === 'worldDm',
        timeout: role === 'scenario' || role === 'character' || role === 'adapt'
      });
    }
    const scenarioWindowInput = $('#setting-scenario-context-window');
    if (scenarioWindowInput) {
      APP.settings.assignments.scenario.contextWindow = DnD.clamp(DnD.intOr(scenarioWindowInput.value, 0), 0, 2000000);
    }

    if (APP.game) {
      for (const box of $$('[data-char-assign]')) {
        const id = box.dataset.charAssign;
        const providerId = box.querySelector('[data-char-provider]')?.value || '';
        let model = box.querySelector('[data-char-model]')?.value.trim() || '';
        if (providerId && !model) model = DnD.ApiConfig.get(providerId)?.models[0] || '';
        const temperature = box.querySelector('[data-char-temperature]')?.value;
        const maxTokens = box.querySelector('[data-char-maxTokens]')?.value;
        const next = DnD.sanitizePlayerApiOverride({
          providerId,
          model,
          temperature,
          maxTokens
        });
        const p = APP.game.players[id] || { controller: 'ai', enabled: true, api: null };
        p.api = next;
        APP.game.players[id] = p;
      }
      scheduleSave();
      renderAll();
    } else {
      renderStartScreen();
    }
    persistSettings();
    renderApiScreen();
    toast('角色绑定已保存');
  }

  function useProviderFor(role, providerId) {
    const provider = DnD.ApiConfig.get(providerId);
    if (!provider) return;
    const binding = APP.settings.assignments[role] || APP.settings.assignments.player;
    binding.providerId = provider.id;
    binding.model = provider.models[0] || '';
    persistSettings();
    if (APP.game) renderAll();
    renderApiScreen();
    toast(`${AGENT_ROLE_LABELS[role] || '玩家默认'} 已绑定 ${provider.name}`);
  }

  function clearBrowserApiVault() {
    const info = DnD.ApiConfig.info();
    if (info.mode === 'server') {
      if (!DnD.ApiConfig.secretValues().length) return;
      if (!confirm('清除浏览器 localStorage 中遗留的旧供应商密钥？本地服务配置和角色绑定不受影响。')) return;
      DnD.ApiConfig.clearBrowserVault();
      renderApiScreen();
      toast('已清除浏览器中遗留的旧密钥');
      return;
    }
    if (!confirm('清除浏览器中保存的全部 API 密钥和供应商？DM / 世界 DM / 玩家 / 剧本专家 / 角色专家 / 适配专家绑定会被清空；存档和角色库不受影响。')) return;
    DnD.ApiConfig.clearBrowserVault();
    for (const role of ['dm', 'worldDm', 'player', 'scenario', 'character', 'adapt']) {
      APP.settings.assignments[role].providerId = '';
      APP.settings.assignments[role].model = '';
    }
    if (APP.game) {
      for (const p of Object.values(APP.game.players)) p.api = null;
      scheduleSave();
      renderAll();
    }
    persistSettings();
    APP.apiSelectedId = '';
    renderApiScreen();
    toast('浏览器 API 配置已清除');
  }

  async function reloadApiConfig() {
    try {
      await DnD.ApiConfig.refresh();
      APP.apiSelectedId = DnD.ApiConfig.list()[0]?.id || '';
      if (APP.game) renderAll();
      renderApiScreen();
      toast('已重新加载配置文件');
    } catch (e) {
      toast(DnD.API.friendlyError(e), 'bad');
    }
  }


  const API_ACTIONS = new Set(['open-api', 'api-back', 'api-add', 'api-cancel-add', 'api-select', 'api-use-preset', 'api-save-provider', 'api-delete-provider', 'api-test-provider', 'api-fetch-models', 'api-clear-key', 'api-clear-headers', 'api-save-assignments', 'api-use-for-scenario', 'api-use-for-character', 'api-use-for-adapt', 'api-use-for-dm', 'api-use-for-player', 'api-clear-vault', 'api-reload', 'toggle-key']);

  async function handleApiAction(action, el, event) {
    switch (action) {
      case 'open-api':
        openApiScreen(el.dataset.id || '');
        return;
      case 'api-back':
        closeApiScreen();
        return;
      case 'api-add':
        APP.apiAdding = true;
        APP.apiDraft = null;
        renderApiScreen();
        const screen = $('#apiScreen');
        if (screen) screen.scrollTop = 0;
        return;
      case 'api-cancel-add':
        APP.apiAdding = false;
        APP.apiDraft = null;
        renderApiScreen();
        return;
      case 'api-select':
        APP.apiAdding = false;
        APP.apiDraft = null;
        APP.apiSelectedId = el.dataset.id || '';
        renderApiScreen();
        {
          const screen = $('#apiScreen');
          if (screen) screen.scrollTop = 0;
        }
        return;
      case 'api-use-preset':
        startProviderDraft(el.dataset.preset || '');
        return;
      case 'api-save-provider':
        await saveProviderFromForm();
        return;
      case 'api-delete-provider':
        await deleteProviderFromUi(el.dataset.id || '');
        return;
      case 'api-test-provider':
        await testProviderFromUi();
        return;
      case 'api-fetch-models':
        await fetchModelsForProvider();
        return;
      case 'api-clear-key':
        toggleProviderFlag('clearKey');
        return;
      case 'api-clear-headers':
        toggleProviderFlag('clearHeaders');
        return;
      case 'api-save-assignments':
        saveAssignmentsFromPage();
        return;
      case 'api-use-for-scenario':
        useProviderFor('scenario', el.dataset.id || '');
        return;
      case 'api-use-for-character':
        useProviderFor('character', el.dataset.id || '');
        return;
      case 'api-use-for-adapt':
        useProviderFor('adapt', el.dataset.id || '');
        return;
      case 'api-use-for-dm':
        useProviderFor('dm', el.dataset.id || '');
        return;
      case 'api-use-for-player':
        useProviderFor('player', el.dataset.id || '');
        return;
      case 'api-clear-vault':
        clearBrowserApiVault();
        return;
      case 'api-reload':
        await reloadApiConfig();
        return;
      case 'toggle-key': {
        const input = el.closest('.key-row')?.querySelector('input');
        if (input) {
          input.type = input.type === 'password' ? 'text' : 'password';
          el.textContent = input.type === 'password' ? '显示' : '隐藏';
        }
        return;
      }
    }
  }
