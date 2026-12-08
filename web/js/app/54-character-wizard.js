  /* ------------------------------------------------------------------ */
  /* Character wizard / workshop                                        */
  /* ------------------------------------------------------------------ */

  function characterPromptRulesetId(card) {
    return card?.rulesetId
      || APP.characterSession?.scenario?.rulesetId
      || APP.characterDraft?.rulesetId
      || APP.characterFormOriginal?.rulesetId
      || APP.characterFormRulesetId
      || APP.adaptSelectedScenario?.rulesetId
      || APP.game?.rulesetId
      || APP.game?.scenario?.rulesetId
      || '';
  }

  function openCharacterMode(mode, options) {
    const opts = options || {};
    if (!characterReady()) {
      toast('先配置角色专家模型', 'bad');
      openApiScreen();
      return;
    }
    if ((APP.characterDraft || APP.characterSession) && !confirm('当前还有未完成的角色草稿。开始新的创建会替换它，继续？')) return;
    APP.characterWizardAfter = opts.after || '';
    if (mode === 'scenario') {
      if (opts.scenario) {
        openCharacterBriefModal('scenario', opts.scenario, opts);
      } else {
        openCharacterScenarioPicker(opts);
      }
      return;
    }
    openCharacterBriefModal('free', null, opts);
  }

  function openCharacterScenarioPicker(options) {
    const opts = options || {};
    const list = DnD.Scenario.list();
    if (!list.length) {
      openModal({
        title: '剧情模式创建',
        body: `<div class="notice bad">剧本库还是空的。剧情模式需要先从剧本库导入或创作一个剧本。</div><p class="muted">也可以先用自由模式创建一个通用角色，之后任何剧本都能使用它。</p>`,
        footer: `<button class="btn btn-primary" type="button" data-action="open-scenario">去剧本库</button><button class="btn" type="button" data-action="character-free">自由模式创建</button><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="modal-close">取消</button>`
      });
      return;
    }
    const rows = list.map((s) => `
      <button class="character-pick-row" type="button" data-action="character-story-pick" data-id="${attr(s.id)}">
        <span class="avatar">${esc(initials(s.title))}</span>
        <span class="character-pick-main">
          <b>${esc(s.title)}</b>
          <span>${esc(s.premise || s.subtitle || '')}</span>
          <span class="faint">${esc(rulesetName(s.rulesetId))} · Lv ${s.level.min}–${s.level.max} · ${esc(s.players)} 人 · ${esc(scenarioOriginLabel(s.origin))}</span>
        </span>
        <span class="badge">选择</span>
      </button>`).join('');
    openModal({
      title: '剧情模式：选择剧本',
      subtitle: '角色专家只会读取该剧本的玩家可见信息，不会读取 DM 秘密。',
      size: 'modal-lg',
      body: `
        <div class="notice">角色卡创建后仍然独立；这里只影响角色的背景、动机和剧情钩子，不会把角色锁死在这个剧本。</div>
        <div class="character-pick-list">${rows}</div>
      `,
      footer: `<span class="tiny faint">想让角色适配当前战役？直接从战役的“添加角色”进入即可。</span><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="modal-close">取消</button>`
    });
    APP.characterWizardAfter = opts.after || '';
  }

  async function pickCharacterStoryScenario(id) {
    const scenario = await DnD.Scenario.get(id);
    if (!scenario) return toast('找不到这个剧本', 'bad');
    openCharacterBriefModal('scenario', scenario, { after: APP.characterWizardAfter || '' });
  }

  function openCharacterBriefModal(mode, scenario, options) {
    const opts = options || {};
    APP.characterWizardAfter = opts.after || APP.characterWizardAfter || '';
    const story = mode === 'scenario' && scenario;
    const levelDefault = story ? DnD.clamp(DnD.intOr(scenario.level?.min, 1), 1, 20) : 1;
    openModal({
      title: story ? `剧情模式：为《${scenario.title}》创建角色` : '自由模式：创建通用角色',
      subtitle: story
        ? '角色会与剧本世界契合，但创建后仍可用于任何剧本。'
        : '不绑定任何剧本；背景默认写“通用”。',
      size: 'modal-lg',
      body: `
        <div class="notice ${story ? '' : 'character-notice-free'}">${story
          ? `${esc(scenario.premise || '')}<br><span class="tiny faint">目标等级 Lv ${scenario.level?.min ?? 1}–${scenario.level?.max ?? 3} · 只使用玩家可见信息</span>`
          : '可以只写一个模糊想法，剩下的交给角色专家通过问题补全。'}</div>
        <div class="form-grid">
          <div class="field span-2"><label>角色概念 / 你想玩什么</label><textarea class="textarea" id="characterBriefConcept" rows="3" placeholder="例如：一个离开军队、想找份安静工作的老兵；或者：一个偷了神庙圣物的年轻盗贼。">${esc(opts.concept || '')}</textarea></div>
          <div class="field"><label>名字（可留空让 agent 决定）</label><input class="input" id="characterBriefName" autocomplete="off" placeholder="留空随机/由你决定"></div>
          <div class="field"><label>种族偏好（可留空）</label><input class="input" id="characterBriefRace" list="characterRaceList2" autocomplete="off"><datalist id="characterRaceList2"><option>Human</option><option>Elf</option><option>Dwarf</option><option>Halfling</option><option>Tiefling</option><option>Dragonborn</option><option>Gnome</option><option>Half-Orc</option></datalist></div>
          <div class="field"><label>职业偏好（可留空）</label><input class="input" id="characterBriefClass" list="characterClassList2" autocomplete="off"><datalist id="characterClassList2">${Object.keys(DnD.CLASS_HIT_DICE).map((c) => `<option>${c[0].toUpperCase() + c.slice(1)}</option>`).join('')}</datalist></div>
          <div class="field"><label>目标等级</label><input class="input" type="number" id="characterBriefLevel" min="1" max="20" value="${levelDefault}"></div>
          <div class="field span-2"><label>额外要求（可选）</label><textarea class="textarea" id="characterBriefNotes" rows="2" placeholder="例如：不要复杂的法术；希望有明确的剧情钩子；整体更黑暗。">${esc(opts.notes || '')}</textarea></div>
        </div>
        <div class="hint mt-12">进入工坊后，专家每轮会给出 3–5 个选项；你也可以自由输入、点“随机决定”，或直接让它生成。</div>
      `,
      footer: `
        <button class="btn btn-primary" type="button" data-action="character-start">开始对话</button>
        <button class="btn" type="button" data-action="character-start-random">全部随机生成</button>
        <span class="spacer"></span>
        <button class="btn btn-ghost" type="button" data-action="modal-close">取消</button>
      `,
      onMount: () => {
        APP.characterBrief = { mode, scenario, after: opts.after || '' };
        setTimeout(() => $('#characterBriefConcept')?.focus(), 60);
      }
    });
  }

  function readCharacterBrief() {
    return {
      concept: String($('#characterBriefConcept')?.value || '').trim(),
      name: String($('#characterBriefName')?.value || '').trim(),
      race: String($('#characterBriefRace')?.value || '').trim(),
      class: String($('#characterBriefClass')?.value || '').trim(),
      level: DnD.intOr($('#characterBriefLevel')?.value, 1),
      notes: String($('#characterBriefNotes')?.value || '').trim()
    };
  }

  async function startCharacterCreation(options) {
    const opts = options || {};
    const brief = APP.characterBrief;
    if (!brief) return;
    const prefs = readCharacterBrief();
    if (opts.randomAll) {
      prefs.notes = [prefs.notes, '完全随机生成角色；不要提问，直接给出完整角色卡。'].filter(Boolean).join('\n');
    }
    APP.characterAfterGenerate = ['campaign', 'adaptation'].includes(brief.after) ? brief.after : '';
    APP.characterEditingId = '';
    APP.characterSession = {
      mode: brief.mode,
      scenario: brief.scenario ? DnD.Character.playerContext(brief.scenario) : null,
      preferences: prefs,
      step: 0,
      draft: null,
      transcript: [],
      options: [],
      final: null
    };
    APP.characterDraft = null;
    APP.characterChat = [{
      role: 'assistant',
      text: brief.mode === 'scenario'
        ? `我们为《${brief.scenario.title}》创建一个角色。我会先问几个关键问题；你也可以直接说“随机”或“直接生成”。`
        : '我们从零开始。我会先问几个关键问题；你也可以直接说“随机”或“直接生成”。'
    }];
    APP.characterVersions = [];
    APP.characterPhase = 'interview';
    closeAllModals();
    openCharacterWorkshop();
    if (opts.randomAll) await runCharacterFinalize();
    else await runCharacterInterview({ initial: true });
  }

  function characterChatHtml() {
    return agentChatHtml(APP.characterChat, '角色专家', '还没有对话。回答右侧问题，或直接让专家生成。', 50);
  }

  function setCharacterJobStatus(text, kind) {
    setJobStatus('#characterJobStatus', text, kind);
  }

  function characterRefineSuggestions() {
    return [
      '让背景和当前剧本联系更紧，但不要绑死剧情',
      '增加一个可以被 DM 利用的旧敌或债主',
      '让战斗风格更有特色，数值保持可运行',
      '把性格写得更具体，减少套话',
      '降低复杂度，适合新手玩家',
      '提高角色与队伍配合的动机'
    ];
  }

  function characterDraftPreviewHtml(raw) {
    const draft = DnD.Character.draftPreview(raw);
    return `
      <div class="notice">草稿会根据对话实时更新；尚未提到的字段可能还是默认值，保存前会做完整校验。</div>
      <div class="scenario-preview-head">
        <div>
          <div class="badge-row">
            <span class="badge badge-ai">草稿</span>
            <span class="badge">${esc(rulesetName(draft.rulesetId))}</span>
            ${draft.rulesetId === 'dnd5e' ? `<span class="badge">Lv ${draft.level}</span>` : ''}
            ${draft.card?.scenarioTitle ? `<span class="badge">${esc(draft.card.scenarioTitle)}</span>` : '<span class="badge">通用</span>'}
          </div>
          <h2 class="scenario-title">${esc(draft.name)}</h2>
          <div class="scenario-subtitle">${esc(draft.race)} ${esc(draft.class)}${draft.subclass ? ` · ${esc(draft.subclass)}` : ''} · ${esc(draft.background || '通用')}</div>
        </div>
      </div>
      ${draft.card?.concept ? `<div class="scenario-premise">${DnD.renderMarkdown(draft.card.concept)}</div>` : ''}
      <div class="character-sheet">${characterSheetHtml(draft, { compact: true })}</div>`;
  }

  function openCharacterWorkshop() {
    const session = APP.characterSession;
    const finalCard = APP.characterDraft;
    if (!session && !finalCard) return;
    const previewRaw = finalCard || session?.draft;
    const running = !!APP.characterJob?.running;
    const readOnly = DnD.Character.info().readOnly;
    const interview = APP.characterPhase === 'interview' && !finalCard;
    const check = finalCard ? DnD.Character.validate(finalCard) : { ok: false, problems: [], warnings: [] };
    const options = interview ? (session?.options || []) : [];
    const optionButtons = options.map((o, index) => `
      <button class="character-option" type="button" data-action="character-option" data-index="${index}">
        <b>${esc(o.label)}</b>
        ${o.hint ? `<span>${esc(o.hint)}</span>` : ''}
      </button>`).join('');
    const suggestions = characterRefineSuggestions()
      .map((text) => `<button class="scenario-suggestion" type="button" data-action="character-suggest" data-text="${attr(text)}">${esc(text)}</button>`)
      .join('');
    const preview = previewRaw
      ? (finalCard ? characterPreviewHtml(finalCard, { actions: false }) : characterDraftPreviewHtml(previewRaw))
      : `<div class="scenario-empty"><div class="scenario-empty-mark">👤</div><h2>正在准备第一个问题</h2><p class="muted">角色专家会根据你的偏好提出下一步选择。</p></div>`;
    const title = finalCard ? `角色工坊 — ${finalCard.name}` : '角色工坊 — 互动创建';
    const subtitle = finalCard
      ? `${finalCard.race} ${finalCard.class} ${finalCard.level} · 可以继续提修改意见`
      : '选择右侧选项、自由回答，或让 agent 随机决定';
    openModal({
      title,
      subtitle,
      size: 'modal-xl',
      flush: true,
      body: `
        <div class="scenario-draft-layout">
          <section class="scenario-draft-preview">
            ${preview}
          </section>
          <aside class="scenario-draft-chat">
            <div class="scenario-chat-head">
              <div>
                <div class="api-section-title">${interview ? '创建对话' : '修改对话'}</div>
                <div class="tiny faint">${interview ? `第 ${Math.max(1, (session?.step || 0) + 1)} 步 · 可以选择、自由回答或随机` : `当前版本 · ${APP.characterVersions.length} 个可撤销版本`}</div>
              </div>
            </div>
            <div class="scenario-chat-log" id="characterChatLog">${characterChatHtml()}</div>
            ${interview && optionButtons ? `<div class="character-options">${optionButtons}</div>` : ''}
            <textarea class="textarea scenario-revision-input" id="characterChatInput" rows="3" placeholder="${interview ? '自由回答，或补充你的想法…' : '例如：把背景改得更黑暗；增加一个旧战友；让数值更稳。'}"></textarea>
            ${finalCard ? `<div class="scenario-suggestions">${suggestions}</div>` : ''}
            <div class="form-actions">
              <button class="btn btn-primary" type="button" data-action="character-send" ${running ? 'disabled' : ''}>${interview ? '发送回答' : '发送修改'}</button>
              ${interview ? `<button class="btn btn-sm" type="button" data-action="character-random" ${running ? 'disabled' : ''}>🎲 随机决定</button>
              <button class="btn btn-sm" type="button" data-action="character-finalize" ${running ? 'disabled' : ''}>直接生成</button>` : ''}
              ${finalCard ? `<button class="btn btn-sm btn-ghost" type="button" data-action="character-undo" ${APP.characterVersions.length && !running ? '' : 'disabled'}>撤销上一版</button>` : ''}
              <button class="btn btn-sm btn-ghost" type="button" data-action="character-cancel-job">停止</button>
              <span class="scenario-job-status" id="characterJobStatus">${running ? '角色专家正在思考…' : (finalCard ? '可以继续提意见' : '等待你的回答')}</span>
            </div>
            <div class="hint">每次修改返回完整角色卡；只有“保存到角色库”才会写入。关闭窗口后草稿仍会保留。Ctrl+Enter 发送。</div>
          </aside>
        </div>
      `,
      footer: `
        <button class="btn btn-primary" type="button" data-action="character-save-draft" ${finalCard && check.ok && !running && !readOnly ? '' : 'disabled'}>保存到角色库</button>
        <button class="btn btn-ghost" type="button" data-action="character-discard-draft">丢弃</button>
        <span class="spacer"></span>
        <span class="tiny faint">${readOnly ? '本地文件库不可用，暂时只读；修复后点“刷新文件库”。' : finalCard ? (check.ok ? '保存后可在角色库继续编辑或加入战役。' : '先修正校验问题才能保存。') : '回答几轮后，专家会生成完整角色卡。'}</span>
        <button class="btn btn-ghost" type="button" data-action="modal-close">稍后</button>
      `,
      onMount: (modal) => {
        const log = modal.querySelector('#characterChatLog');
        if (log) log.scrollTop = log.scrollHeight;
        const input = modal.querySelector('#characterChatInput');
        if (input) {
          input.addEventListener('keydown', (event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              runCharacterChatFromInput();
            }
          });
          if (!running) setTimeout(() => input.focus(), 60);
        }
      }
    });
  }

  const AGENT_ROLE_LABELS = {
    scenario: '剧本专家',
    character: '角色专家',
    adapt: '适配专家',
    dm: 'DM',
    worldDm: '世界 DM',
    player: '玩家默认'
  };

  async function callRoleAgent(role, messages, signal) {
    const profile = DnD.ApiConfig.resolve(APP.settings.assignments[role]);
    if (!profile) throw new Error(`${AGENT_ROLE_LABELS[role] || '专家'}模型未配置。`);
    return DnD.API.chat(profile, messages, {
      tools: null,
      maxTokens: profile.maxTokens || 4096,
      retries: 0,
      signal
    });
  }

  function callCharacterAgent(messages, signal) {
    return callRoleAgent('character', messages, signal);
  }

  // The level-up prompt only carries the progression entry and the target
  // level. The expert still needs the character's class, stats and current
  // spell list to choose a valid option, so append a compact, read-only block
  // instead of inventing a second character prompt.
  function levelUpCharacterBlock(ch) {
    return [
      '<character_json>',
      JSON.stringify({
        name: ch?.name || '',
        race: ch?.race || '',
        class: ch?.class || '',
        subclass: ch?.subclass || '',
        level: DnD.intOr(ch?.level, 1),
        abilities: ch?.abilities || {},
        features: ch?.features || [],
        spells: ch?.spells || {},
        hp: ch?.combat?.hp || {}
      }, null, 2),
      '</character_json>'
    ].join('\n');
  }

  function levelUpExpertMessages(record, ch) {
    return [
      {
        role: 'system',
        content: `${DnD.Character.levelUpPrompt(record)}\n\n${levelUpCharacterBlock(ch)}`
      },
      {
        role: 'user',
        content: '只输出一个 <levelup_json>...</levelup_json>，里面包含最终的 entry 和一句 reason。'
      }
    ];
  }

  async function resolveLevelUpEntryWithExpert(record, ch, signal) {
    const res = await callCharacterAgent(levelUpExpertMessages(record, ch), signal);
    const raw = String(res?.content || '');
    const body = DnD.extractTag(raw, 'levelup_json');
    if (!body) throw new Error('角色专家没有返回 <levelup_json>。');
    const data = DnD.parseJsonObject(body, '升级 JSON 无效。');
    const entry = DnD.isPlainObject(data?.entry) ? data.entry : data;
    if (!DnD.isPlainObject(entry)) throw new Error('升级 JSON 缺少 entry。');
    return entry;
  }

  async function repairCardWithAgent(card, call, systemPrompt, repairPrompt, label, problemsFor) {
    const checkCard = typeof problemsFor === 'function' ? problemsFor : (value) => DnD.Character.validate(value);
    let current = card;
    let check = checkCard(current);
    for (let i = 0; i < 2 && !check.ok; i++) {
      const res = await call([
        { role: 'system', content: systemPrompt },
        { role: 'user', content: repairPrompt(check.problems, current) }
      ]);
      current = DnD.Character.parseJson(res.content || '');
      check = checkCard(current);
    }
    if (!check.ok) throw new Error(`${label}：${check.problems.join(' ')}`);
    return check.character;
  }

  function preserveCardMeta(card, baseCard) {
    const base = DnD.Character.normalize(baseCard);
    const next = DnD.Character.normalize(card);
    next.id = base.id;
    next.card = {
      ...base.card,
      ...next.card,
      mode: base.card.mode,
      scenarioId: base.card.scenarioId,
      scenarioTitle: base.card.scenarioTitle,
      scenarioLevel: base.card.scenarioLevel,
      origin: base.card.origin,
      tags: next.card?.tags?.length ? next.card.tags : base.card.tags
    };
    return next;
  }

  function repairCharacterCard(card, signal) {
    return repairCardWithAgent(
      card,
      (messages) => callCharacterAgent(messages, signal),
      DnD.Character.systemPrompt({ rulesetId: characterPromptRulesetId() }),
      DnD.Character.repairPrompt,
      '角色卡校验失败'
    );
  }

  function decorateCharacterCard(card) {
    const session = APP.characterSession;
    const profile = characterProfile();
    const c = DnD.Character.normalize(card);
    const mode = session?.mode === 'scenario' ? 'scenario' : 'free';
    c.card.mode = mode;
    c.card.scenarioId = session?.scenario?.id || '';
    c.card.scenarioTitle = session?.scenario?.title || '';
    c.card.scenarioLevel = session?.scenario
      ? `${session.scenario.level?.min ?? 1}–${session.scenario.level?.max ?? 3}`
      : '';
    c.card.origin = {
      kind: 'agent',
      model: profile?.model || '',
      providerId: profile?.providerId || '',
      notes: session?.scenario
        ? `根据《${session.scenario.title}》的玩家可见信息创建；角色卡不绑定该剧本。`
        : '自由模式创建；背景为通用。',
      createdAt: DnD.nowIso()
    };
    return c;
  }

  async function runCharacterInterview(params) {
    const p = params || {};
    if (!APP.characterSession || APP.characterJob?.running) return;
    if (APP.characterPhase === 'final') {
      return runCharacterChatFromInput();
    }
    const session = APP.characterSession;
    const answer = String(p.answer || '').trim();
    if (answer) {
      session.transcript.push({ role: 'user', text: answer });
      APP.characterChat.push({ role: 'user', text: answer });
    }
    if (p.random) {
      const randomAnswer = '随机决定这一步（由你替我选，不要反问）。';
      session.transcript.push({ role: 'user', text: randomAnswer });
      APP.characterChat.push({ role: 'user', text: '🎲 随机决定' });
    }
    const job = { running: true, controller: new AbortController() };
    APP.characterJob = job;
    closeAllModals();
    openCharacterWorkshop();
    try {
      const messages = [
        { role: 'system', content: DnD.Character.systemPrompt({ rulesetId: characterPromptRulesetId() }) },
        { role: 'user', content: DnD.Character.interviewPrompt({ session, answer, random: !!p.random, rulesetId: characterPromptRulesetId() }) }
      ];
      const { value: turn } = await requestParsed(
        (msgs) => callCharacterAgent(msgs, job.controller.signal),
        messages,
        DnD.Character.parseTurn,
        '你的上一条回复无法解析。请只输出 <character_turn>...</character_turn> 或 <character_json>...</character_json>，不要解释。'
      );
      if (turn.final) {
        const fixed = await repairCharacterCard(turn.character, job.controller.signal);
        const card = decorateCharacterCard(fixed);
        APP.characterDraft = card;
        APP.characterSession.final = card;
        APP.characterPhase = 'final';
        APP.characterChat.push({ role: 'assistant', text: `已生成《${card.name}》。如果还要调整，继续告诉我；不满意可以撤销上一版。` });
        APP.characterJob = null;
        closeAllModals();
        openCharacterWorkshop();
        toast('角色卡已生成');
        return;
      }
      if (turn.draft) session.draft = { ...(session.draft || {}), ...turn.draft };
      session.options = turn.options || [];
      session.step = (session.step || 0) + 1;
      const message = turn.message || '继续告诉我你的选择。';
      session.transcript.push({ role: 'assistant', text: message });
      APP.characterChat.push({ role: 'assistant', text: message });
      if (APP.characterChat.length > 80) APP.characterChat = APP.characterChat.slice(-80);
      APP.characterJob = null;
      closeAllModals();
      openCharacterWorkshop();
    } catch (e) {
      const aborted = job.controller.signal.aborted || e?.kind === 'aborted' || e?.name === 'AbortError';
      const message = aborted ? '已停止本轮创建，保留当前草稿。' : DnD.API.friendlyError(e);
      APP.characterChat.push({ role: aborted ? 'assistant' : 'error', text: message });
      APP.characterJob = null;
      closeAllModals();
      openCharacterWorkshop();
      if (!aborted) toast('角色专家返回失败，见对话中的错误', 'bad');
    }
  }

  async function runCharacterFinalize() {
    if (!APP.characterSession || APP.characterJob?.running) return;
    const session = APP.characterSession;
    const job = { running: true, controller: new AbortController() };
    APP.characterJob = job;
    closeAllModals();
    openCharacterWorkshop();
    try {
      const messages = [
        { role: 'system', content: DnD.Character.systemPrompt({ rulesetId: characterPromptRulesetId() }) },
        { role: 'user', content: DnD.Character.interviewPrompt({ session, finalize: true, rulesetId: characterPromptRulesetId() }) }
      ];
      const { value: card } = await requestParsed(
        (msgs) => callCharacterAgent(msgs, job.controller.signal),
        messages,
        DnD.Character.parseJson,
        '请只输出完整的 <character_json>...</character_json>，不要解释。'
      );
      const fixed = await repairCharacterCard(card, job.controller.signal);
      const finalCard = decorateCharacterCard(fixed);
      APP.characterDraft = finalCard;
      APP.characterSession.final = finalCard;
      APP.characterPhase = 'final';
      APP.characterChat.push({ role: 'assistant', text: `已生成《${finalCard.name}》。如果还要调整，继续告诉我；不满意可以撤销上一版。` });
      APP.characterJob = null;
      closeAllModals();
      openCharacterWorkshop();
      toast('角色卡已生成');
    } catch (e) {
      const aborted = job.controller.signal.aborted || e?.kind === 'aborted' || e?.name === 'AbortError';
      const message = aborted ? '已停止生成，保留当前草稿。' : DnD.API.friendlyError(e);
      APP.characterChat.push({ role: aborted ? 'assistant' : 'error', text: message });
      APP.characterJob = null;
      closeAllModals();
      openCharacterWorkshop();
      if (!aborted) toast('生成角色卡失败，见对话中的错误', 'bad');
    }
  }

  async function runCharacterRevision(feedback) {
    if (APP.characterJob?.running) return;
    const draft = APP.characterDraft;
    if (!draft) return toast('还没有可修改的角色卡', 'bad');
    const text = String(feedback || '').trim();
    if (!text) return toast('先写修改意见', 'bad');
    const snapshot = DnD.deepClone(draft);
    pushBoundedVersion(APP.characterVersions, snapshot);
    APP.characterChat.push({ role: 'user', text });
    const job = { running: true, controller: new AbortController() };
    APP.characterJob = job;
    closeAllModals();
    openCharacterWorkshop();
    try {
      const messages = [
        { role: 'system', content: DnD.Character.systemPrompt({ rulesetId: characterPromptRulesetId() }) },
        { role: 'user', content: DnD.Character.revisionPrompt(draft, text) }
      ];
      const { value: revised } = await requestParsed(
        (msgs) => callCharacterAgent(msgs, job.controller.signal),
        messages,
        DnD.Character.parseJson,
        '请只输出完整的 <character_json>...</character_json>，不要解释。'
      );
      const fixed = await repairCharacterCard(revised, job.controller.signal);
      APP.characterDraft = preserveCardMeta(fixed, draft);
      APP.characterChat.push({ role: 'assistant', text: `已按意见修改《${APP.characterDraft.name}》。继续提意见，或保存到角色库。` });
      APP.characterJob = null;
      closeAllModals();
      openCharacterWorkshop();
      toast('角色卡已更新');
    } catch (e) {
      const aborted = job.controller.signal.aborted || e?.kind === 'aborted' || e?.name === 'AbortError';
      const message = aborted ? '已停止修改，保留当前版本。' : DnD.API.friendlyError(e);
      APP.characterChat.push({ role: aborted ? 'assistant' : 'error', text: message });
      if (APP.characterVersions.at(-1) === snapshot) APP.characterVersions.pop();
      APP.characterJob = null;
      closeAllModals();
      openCharacterWorkshop();
      if (!aborted) toast('修改失败，见对话中的错误', 'bad');
    }
  }

  function currentCharacterInput() {
    return String($('#characterChatInput')?.value || '').trim();
  }

  async function runCharacterChatFromInput() {
    const input = currentCharacterInput();
    if (!input) {
      if (APP.characterPhase === 'interview') return toast('选择一个选项，或写下你的回答', 'bad');
      return toast('先写修改意见', 'bad');
    }
    const field = $('#characterChatInput');
    if (field) field.value = '';
    if (APP.characterPhase === 'final') await runCharacterRevision(input);
    else await runCharacterInterview({ answer: input });
  }

  function undoCharacterRevision() {
    if (APP.characterJob?.running) return toast('先等当前修改结束');
    const previous = APP.characterVersions.pop();
    if (!previous) return toast('没有可撤销的版本');
    APP.characterDraft = previous;
    APP.characterChat.push({ role: 'assistant', text: '已撤销上一版修改。' });
    closeAllModals();
    openCharacterWorkshop();
    toast('已撤销上一版');
  }

  function cancelCharacterJob() {
    if (!APP.characterJob?.running) return toast('当前没有正在运行的角色专家任务');
    APP.characterJob.controller.abort();
    setCharacterJobStatus('正在停止…', '');
  }

  function resetCharacterDraft() {
    APP.characterDraft = null;
    APP.characterChat = [];
    APP.characterVersions = [];
    APP.characterSession = null;
    APP.characterPhase = '';
    APP.characterAfterGenerate = null;
    APP.characterEditingId = '';
    APP.characterBrief = null;
    APP.characterReview = null;
  }

  async function saveCharacterDraft() {
    if (!APP.characterDraft) return;
    if (APP.characterJob?.running) return toast('先等角色专家完成当前修改', 'bad');
    const check = DnD.Character.validate(APP.characterDraft);
    if (!check.ok) return toast(`角色卡还有问题：${check.problems.join(' ')}`, 'bad');
    try {
      const existing = await DnD.Character.get(check.character.id);
      const asNew = !APP.characterEditingId && !!existing;
      const saved = await DnD.Character.save(check.character, { asNew });
      const after = APP.characterAfterGenerate;
      resetCharacterDraft();
      closeAllModals();
      await finishCharacterSave(saved, after, '已保存');
    } catch (e) {
      toast(`保存角色卡失败：${e.message}`, 'bad');
    }
  }

  function discardCharacterDraft() {
    if (APP.characterJob?.running) {
      if (!confirm('角色专家正在工作。停止并丢弃当前草稿？')) return;
      APP.characterJob.controller.abort();
      APP.characterJob = null;
    }
    resetCharacterDraft();
    closeAllModals();
    if (APP.adaptScreenOpen) renderAdaptationScreen();
    else if (APP.characterScreenOpen) renderCharacterScreen();
    else if (APP.game) renderAll();
    else renderStartScreen();
    toast('角色草稿已丢弃');
  }

  async function openCharacterRefine(id) {
    if (!characterReady()) {
      toast('先配置角色专家模型', 'bad');
      openApiScreen();
      return;
    }
    const card = await DnD.Character.get(id);
    if (!card) return toast('找不到这张角色卡', 'bad');
    APP.characterDraft = card;
    APP.characterEditingId = card.id;
    APP.characterAfterGenerate = '';
    APP.characterSession = {
      mode: card.card.mode === 'scenario' ? 'scenario' : 'free',
      scenario: null,
      preferences: {},
      step: 0,
      draft: card,
      transcript: [],
      options: [],
      final: card
    };
    APP.characterVersions = [];
    APP.characterPhase = 'final';
    APP.characterChat = [{
      role: 'assistant',
      text: `当前角色是《${card.name}》。直接告诉我你想改什么，例如背景、性格、战斗风格或剧情钩子。`
    }];
    openCharacterWorkshop();
  }

  /* ------------------------------------------------------------------ */
  /* Character review                                                   */
  /* ------------------------------------------------------------------ */

  async function runCharacterReview(card, options) {
    const opts = options || {};
    if (!characterReady()) return toast('先配置角色专家模型', 'bad');
    let asNew = false;
    if (opts.source === 'form' && !APP.characterEditingId) {
      try {
        asNew = !!(await DnD.Character.get(card.id));
      } catch {
        asNew = false;
      }
    }
    const review = {
      source: opts.source || 'library',
      after: opts.after || '',
      asNew,
      original: card,
      revised: null,
      review: '',
      problems: opts.problems || [],
      warnings: opts.warnings || [],
      busy: true,
      error: '',
      controller: new AbortController()
    };
    APP.characterReview = review;
    renderCharacterReviewModal();
    try {
      const res = await callCharacterAgent([
        { role: 'system', content: DnD.Character.systemPrompt({ rulesetId: characterPromptRulesetId(card) }) },
        { role: 'user', content: DnD.Character.reviewPrompt(card, opts.problems) }
      ], review.controller.signal);
      if (review.controller.signal.aborted || APP.characterReview !== review) return;
      const revised = DnD.Character.parseJson(res.content || '');
      const fixed = await repairCharacterCard(revised, review.controller.signal);
      if (review.controller.signal.aborted || APP.characterReview !== review) return;
      const check = DnD.Character.validate(preserveCardMeta(fixed, card));
      review.revised = check.character;
      review.review = DnD.Character.parseReview(res.content) || '格式完整，无需修改。';
      review.warnings = check.warnings;
      review.problems = check.problems;
      review.busy = false;
    } catch (e) {
      if (review.controller.signal.aborted || APP.characterReview !== review) return;
      review.busy = false;
      review.error = DnD.API.friendlyError(e);
    }
    renderCharacterReviewModal();
  }

  function renderCharacterReviewModal() {
    const review = APP.characterReview;
    if (!review) return;
    closeAllModals();
    if (review.busy) {
      openModal({
        title: '角色专家校验',
        subtitle: '正在检查格式、数值和剧情钩子…',
        body: `<div class="notice">专家会保留你的核心概念，只修正可运行性与缺失字段。</div><div class="scenario-job"><div class="scenario-job-status">校验中…</div></div>`,
        footer: `<button class="btn btn-ghost" type="button" data-action="character-cancel-review">取消</button>`
      });
      return;
    }
    if (review.error) {
      openModal({
        title: '角色专家校验失败',
        body: `<div class="notice bad">${esc(review.error)}</div><p class="muted">原角色卡没有改变，可以稍后重试。</p>`,
        footer: `<button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>`
      });
      return;
    }
    const revised = review.revised;
    openModal({
      title: '角色专家校验结果',
      subtitle: revised ? `修正版：${revised.name} · ${revised.race} ${revised.class} ${revised.level}` : '',
      size: 'modal-xl',
      body: `
        <div class="character-review-box">
          <div class="api-section-title">专家说明</div>
          <div class="character-review-text">${esc(review.review || '格式完整，无需修改。')}</div>
          ${review.problems?.length ? `<div class="notice bad mt-12">${review.problems.map(esc).join('<br>')}</div>` : ''}
          ${review.warnings?.length ? `<div class="notice mt-12">${review.warnings.map(esc).join('<br>')}</div>` : ''}
        </div>
        ${revised ? `<details class="character-form-section mt-16" open><summary>修正版预览</summary><div class="character-sheet character-review-sheet">${characterSheetHtml(revised, { compact: true })}</div></details>` : ''}
        <div class="hint mt-12">应用后会写入角色库；如果原卡来自手填表单，也会同时完成保存。</div>
      `,
      footer: `
        <button class="btn btn-primary" type="button" data-action="character-apply-review" ${revised ? '' : 'disabled'}>应用修正版并保存</button>
        <span class="spacer"></span>
        <button class="btn btn-ghost" type="button" data-action="modal-close">取消</button>
      `
    });
  }

  async function applyCharacterReview() {
    const review = APP.characterReview;
    if (!review?.revised) return;
    try {
      const saved = await DnD.Character.save(review.revised, { asNew: !!review.asNew });
      const after = review.after || APP.characterFormAfter || APP.characterAfterGenerate;
      APP.characterReview = null;
      APP.characterEditingId = '';
      APP.characterFormOriginal = null;
      APP.characterFormAfter = '';
      APP.characterFormMeta = null;
      closeAllModals();
      await finishCharacterSave(saved, after, '已应用修正并保存');
    } catch (e) {
      toast(`保存修正版失败：${e.message}`, 'bad');
    }
  }

