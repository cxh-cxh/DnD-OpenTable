  /* ------------------------------------------------------------------ */
  /* Rendering — top bar, sidebar, composer                             */
  /* ------------------------------------------------------------------ */

  const CHAT_RECENT_ROUNDS = 3;

  function renderTopbar() {
    const game = APP.game;
    if (!game) return;
    $('#topbarMeta').innerHTML = `
      <span class="pill"><strong>${esc(game.title)}</strong></span>
      <span class="pill pill-location"><span class="pill-dot"></span><strong>${esc(game.state.world.currentLocation)}</strong><span class="sep">·</span>${esc(DnD.formatWorldDate(game.state.world))}<span class="sep">·</span>${esc(DnD.formatWorldClock(game.state.world))}<span class="sep">·</span>${esc(game.state.world.weather)}</span>
      <span id="saveStatus" class="faint tiny">${APP.savedAt ? '已保存' : ''}</span>
    `;
  }

  function survivalBarsHtml(game, characterId, options) {
    if (!DnD.survivalEnabled(game)) return '';
    const summary = DnD.survivalEntrySummary(game, characterId);
    if (!summary) return '';
    const detailed = options?.detailed === true;
    const row = (key, label) => {
      const value = summary[key];
      const max = summary[key + 'Max'] || 100;
      const pct = max ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
      const tone = summary[key + 'Tone'] || 'ok';
      const duration = summary[key + 'ZeroMinutes'] || summary[key + 'LowMinutes'];
      const valueText = detailed
        ? `${value}/${max} ${summary[key + 'Label'] || ''}${duration ? ` · ${DnD.survivalDurationText(duration)}` : ''}`
        : String(value);
      return `<div class="survival-row"><span class="survival-row-label">${esc(label)}</span><div class="survival-bar"><div class="survival-fill ${attr(tone)}" style="width:${pct}%"></div></div><span class="survival-value">${esc(valueText)}</span></div>`;
    };
    return `<div class="survival-bars${detailed ? ' detailed' : ''}">${row('satiety', '饱腹')}${row('energy', '精力')}</div>`;
  }

  function travelCardHtml(game, thread) {
    const journey = thread ? DnD.journeyForThread(game, thread.id) : null;
    if (!journey) return '';
    const jp = DnD.journeyProgress(journey);
    const active = ['traveling', 'paused'].includes(journey.status);
    const status = journey.status === 'traveling'
      ? '赶路中'
      : journey.status === 'paused'
        ? `暂停${journey.pauseReason ? `：${journey.pauseReason}` : ''}`
        : journey.status === 'cancelled'
          ? `已取消 ${journey.from} → ${journey.to}`
          : `已到达 ${journey.to}`;
    const danger = journey.danger === 'safe' ? '安全路线' : '危险路线';
    return `
      <div class="side-section travel-card">
        <div class="side-head"><h2 class="side-title">旅行</h2><span class="party-sub">${esc(journey.from)} → ${esc(journey.to)}</span></div>
        <div class="side-body">
          <div class="party-sub">${esc(status)} · ${esc(danger)}</div>
          <div class="journey-row">
            <div class="journey-meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${jp.percent}"><span style="width:${jp.percent}%"></span></div>
            <span class="journey-pct">${jp.percent}%</span>
          </div>
          <div class="party-sub">已走 ${esc(DnD.survivalDurationText(jp.elapsed))} / 总 ${esc(DnD.survivalDurationText(jp.total))}</div>
          ${active ? `<div class="party-sub">剩余 ${esc(DnD.survivalDurationText(jp.remaining))} 参考分钟</div>` : ''}
          <div class="msg-actions">
            <button class="btn btn-xs btn-ghost" data-action="travel-fill" data-text="继续赶路">继续赶路</button>
            <button class="btn btn-xs btn-ghost" data-action="travel-fill" data-text="在路边扎营">停下扎营</button>
          </div>
        </div>
      </div>`;
  }

  function renderSidebar() {
    const game = APP.game;
    if (!game) return;
    const ids = game.state.party.length ? game.state.party : Object.keys(game.characters);
    const encyclopediaCount = (game.state.encyclopedia || []).length;
    const thread = DnD.threadById(game, playerViewThreadId(game)) || DnD.activeThread(game);
    const present = new Set(thread?.present || []);
    const party = ids.map((id) => {
      const ch = game.characters[id];
      if (!ch) return '';
      const p = game.players[id] || { controller: 'dm' };
      const inLine = !thread || present.has(id);
      if (!inLine) {
        return `
          <div class="party-card away" aria-disabled="true" title="不在当前线，无法查看状态">
            <div class="avatar">${esc(initials(ch.name))}</div>
            <div class="party-main">
              <div class="party-line">
                <span class="party-name">${esc(ch.name)}</span>
                ${controllerBadge(p.controller)}
              </div>
              <div class="party-sub">不在当前线</div>
            </div>
          </div>`;
      }
      const ruleset = DnD.Ruleset.get(ch.rulesetId) || DnD.Ruleset.default();
      const generic = ruleset.id !== 'dnd5e';
      const hp = generic
        ? (ch.resources?.hp || ch.combat?.hp || { current: 0, max: 0, temp: 0 })
        : ch.combat.hp;
      const pct = hp.max ? Math.max(0, Math.min(100, (hp.current / hp.max) * 100)) : 0;
      const conditions = ch.combat.conditions || [];
      const active = id === game.activeCharacterId ? ' active' : '';
      const genericSub = Object.entries(ch.resources || {})
        .map(([key, value]) => `${esc((ruleset.resources || []).find((entry) => entry.key === key)?.label || key.toUpperCase())} ${DnD.intOr(value.current, 0)}/${DnD.intOr(value.max, 0)}`)
        .join(' · ');
      return `
        <div class="party-card${active}" data-action="open-sheet" data-id="${attr(id)}" title="打开角色卡">
          <div class="avatar">${esc(initials(ch.name))}</div>
          <div class="party-main">
            <div class="party-line">
              <span class="party-name">${esc(ch.name)}</span>
              ${controllerBadge(p.controller)}
            </div>
            <div class="party-sub">${generic ? `${esc(ruleset.name)}${genericSub ? ` · ${genericSub}` : ''}` : `${esc(ruleset.name)} · ${esc(ch.race)} ${esc(ch.class)} ${ch.level} · AC ${ch.combat.ac}`}</div>
            <div class="hpbar"><div class="hpbar-fill ${hpClass(hp.current, hp.max)}" style="width:${pct}%"></div></div>
            <div class="hp-meta"><span>HP ${hp.current}/${hp.max}${hp.temp ? ` (+${hp.temp})` : ''}</span><span>${p.controller === 'ai' ? (p.enabled ? 'AI 开启' : 'AI 暂停') : controllerLabel(p.controller)}</span></div>
            ${generic ? '' : xpBarHtml(ch, { compact: true })}
            ${generic ? '' : levelUpBadgeHtml(game, ch, { compact: true })}
            ${survivalBarsHtml(game, id)}
            ${conditions.length ? `<div class="cond">${conditions.map((c) => {
              const detail = ch.combat?.statusDetails?.[c];
              const title = detail?.description ? ` title="${attr(detail.description)}"` : '';
              return `<span class="cond-tag"${title}>${esc(c)}${detail?.expiresAt ? ' ⏳' : ''}</span>`;
            }).join('')}</div>` : ''}
          </div>
        </div>`;
    }).join('');

    const questLog = DnD.playerQuestLog(game, activeHumanId(), thread?.id);
    const sidebarQuestCard = (q) => {
      const progress = DnD.questProgress(q);
      const shown = (q.stages || []).slice(0, 5);
      const stageHtml = shown.length
        ? `<div class="quest-stages">${shown.map((stage) => `<div class="quest-stage ${esc(stage.status)}"><span class="quest-mark">${questStageMark(stage.status)}</span><span>${esc(stage.text)}</span></div>`).join('')}${(q.stages || []).length > shown.length ? `<div class="quest-more">还有 ${q.stages.length - shown.length} 段</div>` : ''}</div>`
        : (q.objective ? `<div class="quest-obj">${esc(q.objective)}</div>` : '');
      return `
        <div class="quest active ${questCategoryClass(q.category)}" data-action="open-quests" data-quest-id="${attr(q.id)}" title="打开任务详情">
          <div class="quest-head"><span class="quest-title">${esc(q.title)}</span>${progress.total ? `<span class="quest-count">${progress.done}/${progress.total}</span>` : ''}</div>
          ${q.giver ? `<div class="quest-giver">委托人：${esc(q.giver)}</div>` : ''}
          ${stageHtml}
          ${progress.total ? `<div class="quest-bar"><i style="width:${progress.percent}%"></i></div>` : ''}
        </div>`;
    };
    const mainQuests = questLog.active.filter((q) => (q.category || 'main') !== 'side');
    const sideQuests = questLog.active.filter((q) => q.category === 'side');
    const quests = (mainQuests.length || sideQuests.length)
      ? [
          mainQuests.length ? `<div class="quest-group-label main">主线任务 · ${mainQuests.length}</div>${mainQuests.map(sidebarQuestCard).join('')}` : '',
          sideQuests.length ? `<div class="quest-group-label side">支线任务 · ${sideQuests.length}</div>${sideQuests.map(sidebarQuestCard).join('')}` : ''
        ].filter(Boolean).join('')
      : '<div class="empty">暂无任务</div>';

    const allNpcs = game.state.npcs || [];
    const npcs = allNpcs.slice(0, 9);
    const npcHtml = npcs.length
      ? npcs.map((n) => {
          const away = n.inScene && n.threadId && thread && n.threadId !== thread.id;
          if (away) {
            return `<div class="npc away" aria-disabled="true" title="不在当前线"><span class="npc-name">${esc(n.name)}</span><span class="npc-note">不在当前线</span></div>`;
          }
          return `<div class="npc"><span class="npc-name">${esc(n.name)}</span><span class="attitude ${attitudeClass(n.attitude)}">${esc(n.attitude || 'neutral')}</span><span class="npc-note">${esc(n.location || '')}</span></div>`;
        }).join('')
      : '<div class="empty">暂无 NPC 记录</div>';

    const session = DnD.currentSession(game);
    const entries = String(session.content || '').split(/\r?\n/).filter((l) => /^- \*\*\d{2}:\d{2}\*\*/.test(l)).slice(-8).reverse();
    const logHtml = entries.length
      ? entries.map((l) => {
          const m = /^- \*\*(\d{2}:\d{2})\*\* (.*)$/.exec(l);
          return `<div class="log-entry"><strong>${esc(m ? m[1] : '')}</strong>${esc(m ? m[2] : l)}</div>`;
        }).join('')
      : '<div class="empty">本场还没有记录</div>';

    $('#sidebar').innerHTML = `
      <div class="side-section">
        <div class="side-head"><h2 class="side-title">队伍 · ${ids.length}</h2>${DnD.campaignHasStarted(game) ? '' : '<button class="icon-btn" data-action="add-character" title="添加角色" aria-label="添加角色">＋</button>'}</div>
        <div class="side-body">${party || '<div class="empty">还没有角色</div>'}</div>
      </div>
      ${travelCardHtml(game, thread)}
      <div class="side-section">
        <div class="side-head"><h2 class="side-title">任务${questLog.active.length ? ` · ${questLog.active.length}` : ''}</h2><button class="icon-btn" data-action="open-quests" title="任务详情" aria-label="任务详情">≡</button></div>
        <div class="side-body">${quests}${questLog.offered.length ? `<button class="btn btn-xs btn-ghost" data-action="open-quests" data-tab="offered">待决定 ${questLog.offered.length}</button>` : ''}${questLog.archived.length ? `<button class="btn btn-xs btn-ghost" data-action="open-quests" data-tab="archive">已归档 ${questLog.archived.length}</button>` : ''}</div>
      </div>
      <div class="side-section">
        <div class="side-head"><h2 class="side-title">线索与人物</h2><button class="icon-btn" data-action="open-npcs" title="全部 NPC" aria-label="全部 NPC">≡</button></div>
        <div class="side-body">${npcHtml}${allNpcs.length > npcs.length ? `<button class="btn btn-xs btn-ghost" data-action="open-npcs">查看全部 ${allNpcs.length} 位</button>` : ''}</div>
      </div>
      <div class="side-section">
        <div class="side-head"><h2 class="side-title">本场记录</h2><button class="icon-btn" data-action="open-session" title="完整日志" aria-label="完整日志">≡</button></div>
        <div class="side-body"><div class="log-list">${logHtml}</div></div>
      </div>
      <div class="side-section">
        <div class="side-head"><h2 class="side-title">工具</h2></div>
        <div class="side-body">
          <button class="btn btn-sm btn-ghost" data-action="open-scenario">📜 剧本库</button>
          <button class="btn btn-sm btn-ghost" data-action="open-character">👤 角色库</button>
          <button class="btn btn-sm btn-ghost" data-action="open-adapt">🧭 开始新战役</button>
          <button class="btn btn-sm btn-ghost" data-action="open-content">📚 内容库</button>
          <button class="btn btn-sm btn-ghost" data-action="open-world">🌍 世界资料</button>
          <button class="btn btn-sm btn-ghost" data-action="open-encyclopedia">📖 百科全书${encyclopediaCount ? ` · ${encyclopediaCount}` : ''}</button>
          <button class="btn btn-sm btn-ghost" data-action="open-api">🔌 API 配置</button>
          <button class="btn btn-sm btn-ghost" data-action="open-notes">📜 战役笔记</button>
          <button class="btn btn-sm btn-ghost" data-action="open-about">ℹ 关于 / 许可</button>
        </div>
      </div>
    `;
  }

  function controllerLabel(c) {
    return c === 'ai' ? 'AI' : c === 'dm' ? 'DM' : '你';
  }

  function renderComposer() {
    const game = APP.game;
    if (!game) return;
    const humans = DnD.activeHumans(game);
    const select = $('#charSelect');
    select.disabled = true;
    select.title = '角色与控制器在开局时确定';
    if (!humans.length) {
      select.innerHTML = '<option value="">（没有人类角色）</option>';
    } else {
      const current = game.activeCharacterId && humans.includes(game.activeCharacterId) ? game.activeCharacterId : humans[0];
      select.innerHTML = humans.map((id) => {
        const ch = game.characters[id];
        return `<option value="${attr(id)}" ${id === current ? 'selected' : ''}>${esc(ch.name)}${ch.class ? ` · ${esc(ch.class)}` : ''}</option>`;
      }).join('');
    }

    const banner = $('#apiBanner');
    const aiEnabled = DnD.aiPlayers(game).some((id) => game.players[id]?.enabled);
    if (APP.characterSession || APP.characterDraft) {
      banner.classList.remove('hidden');
      banner.innerHTML = `👤 未完成的角色创建《${esc(characterDraftName())}》 <button class="btn btn-sm" data-action="character-resume-draft">继续</button> <button class="btn btn-sm btn-ghost" data-action="character-discard-draft">丢弃</button>`;
    } else if (game.scenario && !humans.length && !rosterLocked()) {
      banner.classList.remove('hidden');
      banner.innerHTML = `📜 剧本《${esc(game.scenario.title)}》已就绪。先添加一个角色，再让 DM 开场。 <button class="btn btn-sm" data-action="add-character">＋ 添加角色</button> <button class="btn btn-sm btn-ghost" data-action="open-scenario">剧本库</button>`;
    } else if (game.scenario && !humans.length && rosterLocked()) {
      banner.classList.remove('hidden');
      banner.innerHTML = `📜 剧本《${esc(game.scenario.title)}》已开始，但没有人类角色。角色与控制器在开局时已经锁定。`;
    } else if (!dmReady()) {
      banner.classList.remove('hidden');
      banner.innerHTML = `⚠ 尚未配置 DM 模型。添加供应商并绑定模型后即可开始。 <button class="btn btn-sm" data-action="open-api">打开 API 配置</button>`;
    } else if (aiEnabled && !DnD.aiPlayers(game).filter((id) => game.players[id]?.enabled).some(playerReady)) {
      banner.classList.remove('hidden');
      banner.innerHTML = `⚠ AI 队友已启用，但没有可用的玩家模型。 <button class="btn btn-sm" data-action="open-api">配置玩家模型</button>`;
    } else {
      banner.classList.add('hidden');
      banner.innerHTML = '';
    }
    syncBusyUi();
  }

  function formatTokenCount(value) {
    const n = Math.max(0, Number(value) || 0);
    return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n));
  }

  function syncBusyUi() {
    const busy = APP.busy;
    $('#btnSend').disabled = busy;
    $('#btnStop').classList.toggle('hidden', !busy);
    $('#composer').classList.toggle('busy', busy);
    $('#turnStatus').textContent = busy ? APP.busyLabel || '处理中…' : '';
    const usage = APP.lastContextUsage;
    const meter = $('#contextMeter');
    if (meter) {
      meter.textContent = usage
        ? `上下文 ${formatTokenCount(usage.tokens)} / ${formatTokenCount(usage.limit)}${usage.over ? ' · 仍超出' : usage.degraded ? ' · 已精简' : ''}`
        : '';
      meter.title = usage
        ? `system + 历史 + 工具 schema 的估算值；模式 ${usage.mode}，内容 ${usage.injection}${usage.over ? '；即使精简后仍超出预算' : ''}`
        : '';
    }
    for (const id of ['#btnPlayers', '#btnPlayers2']) {
      const el = $(id);
      if (el) el.disabled = busy;
    }
  }

  function roundStatusLabel(entry) {
    switch (entry.status) {
      case 'pending': return '未行动';
      case 'thinking': return '思考中';
      case 'active': return '当前行动';
      case 'joined': return '待下一轮';
      case 'declared': return '已宣言';
      case 'submitted': return '已提交';
      case 'referenced': return '待回应';
      case 'timeout': return '超时回退';
      case 'excluded': return '不参与';
      case 'resolved': return '已结算';
      case 'skipped': return '跳过';
      case 'left': return '已离场';
      default: return entry.status || '';
    }
  }

  function battleSideLabel(side) {
    switch (side) {
      case 'party': return '我方';
      case 'enemy': return '敌方';
      case 'neutral': return '中立';
      default: return '';
    }
  }

  function roundStripHtml(round, thread) {
    const game = APP.game;
    const battle = round.mode === 'battle';
    const order = battle && Array.isArray(round.battle?.order) ? round.battle.order : [];
    const current = battle ? DnD.battleCurrentActor(round) : null;
    const title = battle
      ? `战斗 · 第 ${round.number} 轮`
      : `第 ${round.number} 轮 · 探索 / 社交`;
    const sub = battle
      ? round.phase === 'resolved'
        ? '战斗轮已结算'
        : '按先攻顺序逐个行动 · 桌边交谈可随时进行'
      : '';
    const journey = DnD.journeyForThread(game, thread.id);
    const jp = journey && ['traveling', 'paused'].includes(journey.status) ? DnD.journeyProgress(journey) : null;
    const journeyText = jp
      ? `<div class="round-strip-journey" title="${attr(jp.label)} · ${jp.percent}% · 剩余 ${DnD.survivalDurationText(jp.remaining)} 参考分钟${journey.status === 'paused' ? ` · 暂停：${attr(journey.pauseReason || 'manual')}` : ''}">
          <span class="round-strip-journey-state">${journey.status === 'paused' ? '旅行暂停' : '旅行中'}</span>
          <span class="round-strip-journey-endpoint from">${esc(journey.from || '')}</span>
          <span class="round-strip-journey-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${jp.percent}">
            <span class="round-strip-journey-fill" style="width:${jp.percent}%"></span>
            <span class="round-strip-journey-marker" style="left:${jp.percent}%"></span>
          </span>
          <span class="round-strip-journey-endpoint to">${esc(journey.to || '')}</span>
          <span class="journey-pct">${jp.percent}%</span>
        </div>`
      : '';
    const participants = round.participants.filter((entry) => entry.status !== 'excluded');
    const pending = round.participants.filter((entry) => !['declared', 'submitted', 'timeout', 'resolved', 'excluded'].includes(entry.status));
    const chips = battle && order.length
      ? order.map((actor) => {
        const active = !!current && actor.key === current.key;
        const side = battleSideLabel(actor.side);
        const stance = actor.standDown ? ' · 停手' : '';
        return `<span class="round-chip ${esc(actor.status)}${active ? ' current' : ''}${actor.standDown ? ' standdown' : ''}"><span class="round-dot"></span>${esc(actor.name || actor.id)}${side ? ` · ${esc(side)}` : ''} · ${esc(roundStatusLabel(actor))}${stance}</span>`;
      }).join('')
      : round.participants.map((entry) => {
        const name = game.characters?.[entry.id]?.name || entry.id;
        return `<span class="round-chip ${entry.status}"><span class="round-dot"></span>${esc(name)} · ${esc(roundStatusLabel(entry))}</span>`;
      }).join('');
    const pendingText = battle
      ? round.phase === 'resolved'
        ? '战斗轮已结算'
        : round.battle?.turnPhase === 'round_end'
          ? '所有行动者已结束，等待 DM 结算战斗'
          : current
            ? `当前行动者：${current.name || current.id}${current.controller === 'human' ? '（人类）' : current.controller === 'ai' ? '（AI）' : '（DM）'}`
            : '等待战斗推进…'
      : round.phase === 'resolved'
        ? '本轮已结算'
        : pending.length
          ? `等待：${pending.map((entry) => game.characters?.[entry.id]?.name || entry.id).join('、')}`
          : '行动已齐，DM 正在审查…';
    const sideLines = DnD.schedulerThreads(game).filter((entry) => entry.status !== 'closed' && (entry.present || []).length);
    const sideText = sideLines.length
      ? `其他线：${sideLines.map((entry) => `${entry.name}（${DnD.worldClockText(entry.clock)}${APP.headless === entry.id ? '，推进中' : ''}）`).join('、')}`
      : '';
    return `
      <div class="round-strip-head">
        <div>
          <div class="round-strip-kicker">本轮状态</div>
          <div class="round-strip-title">${esc(title)}</div>
          ${sub ? `<div class="round-strip-sub">${esc(sub)}</div>` : ''}
        </div>
        <div class="round-strip-clock">${esc(DnD.worldClockText(thread.clock))}</div>
      </div>
      ${journeyText}
      <div class="round-chips">${chips}</div>
      <div class="round-pending">${esc(pendingText)}</div>
      ${sideText ? `<div class="round-pending round-side">${esc(sideText)}</div>` : ''}`;
  }

  function setComposerModeUi(round) {
    const input = $('#input');
    const send = $('#btnSend');
    const modes = $('#composerModes');
    if (!input || !send || !modes) return;
    const actionMode = APP.composerMode === 'action';
    modes.querySelectorAll('[data-composer-mode]').forEach((button) => {
      button.classList.toggle('active', button.dataset.composerMode === (actionMode ? 'action' : 'talk'));
    });
    if (actionMode) {
      input.placeholder = round ? '本轮行动：写清你要做什么…' : '写你要做的事；发送后开启一轮…';
      send.textContent = round ? '提交行动' : '开始行动';
    } else {
      input.placeholder = '桌边交谈、台词，或勾 OOC 问 DM 一个场外问题…';
      send.textContent = '发送';
    }
    const human = round ? roundHumanEntry(round) : null;
    const editing = round ? roundRuntime(round.threadId).editing : false;
    const humanId = APP.game?.activeCharacterId || activeHumanId();
    const battle = round?.mode === 'battle';
    const battleCurrent = battle ? DnD.battleCurrentActor(round) : null;
    let battleGate = '';
    if (actionMode && battle) {
      const turnPhase = round.battle?.turnPhase || 'declaring';
      if (round.phase === 'resolved' || turnPhase === 'round_end') {
        battleGate = '本轮战斗行动已结束；等待 DM 结算';
      } else if (turnPhase === 'resolving') {
        battleGate = '等待 DM 结算你的行动';
      } else if (!battleCurrent) {
        battleGate = '等待战斗推进；可切换到桌边交谈';
      } else if (!humanId || battleCurrent.id !== humanId || battleCurrent.controller !== 'human') {
        battleGate = `等待 ${battleCurrent.name || battleCurrent.id} 行动；可切换到桌边交谈`;
      }
    }
    if (battleGate) {
      input.disabled = true;
      input.placeholder = battleGate;
      send.textContent = '等待行动';
      send.disabled = true;
    } else if (actionMode && round && human && human.status === 'submitted' && !editing) {
      input.disabled = true;
      send.textContent = '已提交';
      send.disabled = true;
    } else {
      input.disabled = false;
      send.disabled = !!APP.busy;
      if (actionMode && battle) input.placeholder = '你的战斗回合：写清 MOVE/ACTION/BONUS';
    }
    const existingEdit = modes.querySelector('[data-round-edit]');
    if (round && human && human.status === 'submitted' && !editing && !battleGate) {
      if (!existingEdit) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'composer-mode';
        button.dataset.roundEdit = '1';
        button.textContent = '调整行动';
        modes.appendChild(button);
      }
    } else if (existingEdit) {
      existingEdit.remove();
    }
  }

  function renderRoundUi() {
    const game = APP.game;
    if (!game) return;
    const thread = DnD.threadById(game, playerViewThreadId(game)) || DnD.activeThread(game);
    const round = thread?.round;
    const strip = $('#roundStrip');
    const modes = $('#composerModes');
    const notice = $('#roundNotice');
    if (!strip || !modes || !notice) return;
    const active = round && round.phase !== 'closed' && round.phase !== 'resolved';
    const resolvedBattle = !!(round && round.mode === 'battle' && round.phase === 'resolved');
    const showStrip = active || resolvedBattle;
    strip.classList.toggle('hidden', !showStrip);
    if (!showStrip) {
      strip.innerHTML = '';
      modes.classList.remove('hidden');
      notice.classList.add('hidden');
      notice.innerHTML = '';
      setComposerModeUi(null);
      return;
    }
    strip.innerHTML = roundStripHtml(round, thread);
    const human = roundHumanEntry(round);
    const canActRound = round.phase === 'declare' || round.phase === 'review';
    modes.classList.toggle('hidden', !human || !canActRound);
    if (!human || !canActRound) APP.composerMode = 'talk';
    const ref = round.reference;
    const conflict = round.conflict;
    const rejections = Array.isArray(round.rejections) ? round.rejections : [];
    const warnings = Array.isArray(round.warnings) ? round.warnings : [];
    const myRejection = human ? rejections.find((entry) => entry.target === human.id) : null;
    const myWarning = human ? warnings.find((entry) => entry.target === human.id) : null;
    const needsHuman = canActRound && human && (
      human.status === 'referenced'
      || (ref && ref.to === human.id)
      || (conflict && round.conflictTarget === human.id)
      || myRejection
      || myWarning
    );
    // Force the action composer only once per new request. A rejected action
    // still needs a replacement, but the player must be able to switch to
    // table talk without the next render pulling them back into action mode.
    const forceKey = needsHuman ? [
      round.id,
      human?.id || '',
      myRejection ? `${myRejection.at || ''}:${myRejection.text || ''}` : '',
      ref && ref.to === human?.id ? `${ref.from}:${ref.text || ''}` : '',
      conflict && round.conflictTarget === human?.id ? conflict : '',
      myWarning ? `${myWarning.at || ''}:${myWarning.text || ''}` : ''
    ].join('|') : '';
    if (needsHuman && APP.forcedActionKey !== forceKey) {
      APP.composerMode = 'action';
      APP.forcedActionKey = forceKey;
    } else if (!needsHuman) {
      APP.forcedActionKey = '';
    }
    setComposerModeUi(round);
    if (canActRound && ref && human && ref.to === human.id) {
      notice.className = 'round-notice';
      const from = game.characters?.[ref.from]?.name || ref.from;
      notice.innerHTML = `<div class="round-notice-title">${esc(from)} 请求你回应</div><div>${esc(ref.text)}</div>`;
    } else if (canActRound && conflict && human && round.conflictTarget === human.id) {
      notice.className = 'round-notice conflict';
      notice.innerHTML = `<div class="round-notice-title">DM 发现冲突</div><div>${esc(conflict)}</div>`;
    } else if (canActRound && myWarning) {
      notice.className = 'round-notice warning';
      const actionLine = myWarning.originalAction
        ? `<div class="tiny">你准备「${esc(myWarning.originalAction)}」。</div>`
        : '';
      notice.innerHTML = `<div class="round-notice-title">DM 提醒</div><div>${esc(myWarning.text)}</div>${actionLine}<div class="round-notice-actions"><button class="btn btn-xs" type="button" data-action="round-confirm">仍然执行</button><button class="btn btn-ghost btn-xs" type="button" data-action="round-adjust">调整行动</button></div>`;
    } else if (canActRound && myRejection) {
      notice.className = 'round-notice conflict';
      const otherCount = rejections.length - 1;
      notice.innerHTML = `<div class="round-notice-title">DM 退回了你的行动</div><div>${esc(myRejection.text)}</div><div class="tiny">本轮仍未行动；请提交一个有效行动。${otherCount > 0 ? `另有 ${otherCount} 个行动被退回，详见 DM 审查。` : ''}</div>`;
    } else if (canActRound && human && round.mode !== 'battle' && round.participants.some((entry) => entry.controller === 'ai' && entry.status === 'thinking')) {
      const runtime = roundRuntime(round.threadId);
      const stale = !runtime.running || !runtime.runningSince || (Date.now() - runtime.runningSince > 30000);
      if (stale) {
        notice.className = 'round-notice';
        notice.innerHTML = `<div class="round-notice-title">AI 还没有表态</div><div>${runtime.lastStartError ? esc(runtime.lastStartError) : '没有检测到进行中的 AI 请求。'}</div><div class="round-notice-actions"><button class="btn btn-xs" type="button" data-action="round-retry-ai">重试 AI</button></div>`;
      } else {
        notice.className = 'round-notice hidden';
        notice.innerHTML = '';
      }
    } else {
      notice.className = 'round-notice hidden';
      notice.innerHTML = '';
    }
    const status = $('#turnStatus');
    if (status && !APP.busy) {
      const battleCurrent = round.mode === 'battle' ? DnD.battleCurrentActor(round) : null;
      if (round.phase === 'resolved') status.textContent = '本轮已结算';
      else if (human?.status === 'submitted') status.textContent = '已提交';
      else if (human?.status === 'referenced') status.textContent = '待回应';
      else if (myWarning) status.textContent = '待确认';
      else if (round.mode === 'battle') {
        if (!battleCurrent) status.textContent = '等待 DM 结算战斗';
        else if (human && battleCurrent.controller === 'human' && battleCurrent.id === human.id) status.textContent = '你的战斗回合';
        else status.textContent = `等待 ${battleCurrent.name || battleCurrent.id} 行动`;
      } else if (human) status.textContent = '等待你的行动';
      else status.textContent = '';
    }
  }

  function chatViewKey(game) {
    return `${game?.id || ''}|${playerViewThreadId(game) || ''}`;
  }

  function scrollChatToLatest(smooth) {
    const scroller = $('#chatScroll');
    if (!scroller) return;
    if (smooth) {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
      return;
    }
    // The scroller uses CSS smooth scrolling; suppress it for navigation jumps.
    const previous = scroller.style.scrollBehavior;
    scroller.style.scrollBehavior = 'auto';
    scroller.scrollTop = scroller.scrollHeight;
    scroller.style.scrollBehavior = previous;
  }

  function updateChatJump() {
    const scroller = $('#chatScroll');
    const button = $('#btnJumpLatest');
    if (!scroller || !button) return;
    const hasOverflow = scroller.scrollHeight - scroller.clientHeight > 8;
    button.classList.toggle('hidden', !hasOverflow || isNearBottom(scroller, 80));
  }

  function groupChatRounds(messages) {
    const groups = [];
    let current = null;
    for (const message of messages || []) {
      const roundId = String(message?.meta?.roundId || '');
      if (message?.meta?.roundScene || (roundId && current?.roundId && roundId !== current.roundId)) {
        current = { roundId, scene: message?.meta?.roundScene ? message : null, messages: [] };
        groups.push(current);
      }
      if (!current) {
        current = { roundId: '', scene: null, messages: [] };
        groups.push(current);
      }
      if (roundId && !current.roundId) current.roundId = roundId;
      current.messages.push(message);
    }
    let roundNumber = 0;
    for (const group of groups) {
      if (group.scene) {
        roundNumber += 1;
        group.number = roundNumber;
        group.label = `第 ${roundNumber} 轮`;
      } else {
        group.number = 0;
        group.label = '开场';
      }
    }
    return groups;
  }

  function recentChatRounds(messages, limit) {
    const groups = groupChatRounds(messages);
    const count = Math.max(1, Number(limit) || CHAT_RECENT_ROUNDS);
    const visible = groups.length > count ? groups.slice(-count) : groups;
    return { groups, visible, hidden: groups.length - visible.length };
  }

  function chatHistoryHintHtml(hidden) {
    return `<div class="chat-history-hint"><span>更早的 ${hidden} 段记录已收进历史</span><button class="btn btn-xs btn-ghost" type="button" data-action="open-history">查看历史</button></div>`;
  }

  function renderChat(options) {
    const game = APP.game;
    if (!game) return;
    renderRoundUi();
    const scroller = $('#chatScroll');
    if (!scroller) return;
    const oldTop = scroller.scrollTop;
    const chat = $('#chat');
    const viewKey = chatViewKey(game);
    const viewChanged = APP.chatViewKey !== viewKey;
    APP.chatViewKey = viewKey;

    const allMessages = DnD.visibleChatMessages(game, game.activeCharacterId, playerViewThreadId(game));
    const rounds = recentChatRounds(allMessages, CHAT_RECENT_ROUNDS);
    const messages = rounds.visible.flatMap((group) => group.messages);
    const historyHint = rounds.hidden > 0 ? chatHistoryHintHtml(rounds.hidden) : '';
    const hasPlayable = messages.some((m) => ['dm', 'player', 'ai-player', 'round-question'].includes(m.role));
    if (!hasPlayable) {
      let empty = historyHint + emptyChatHtml();
      for (const m of messages) {
        if (m.role === 'system' || m.role === 'error' || m.role === 'quest' || m.role === 'dispatch' || m.role === 'inventory' || m.role === 'reading' || m.role === 'encyclopedia' || m.role === 'battle-start' || m.role === 'round-question') empty += messageHtml(game, m);
      }
      if (APP.busy) {
        empty += `<div class="msg msg-dm"><div class="msg-avatar">DM</div><div class="msg-main"><div class="typing"><span class="typing-text">${esc(APP.busyLabel || 'DM 正在思考…')}</span> <span class="loading-dots"><span></span><span></span><span></span></span></div></div></div>`;
      }
      chat.innerHTML = empty;
      if (viewChanged || options?.jumpToLatest) scrollChatToLatest(false);
      else scroller.scrollTop = oldTop;
      updateChatJump();
      return;
    }

    let html = historyHint;
    for (const m of messages) html += messageHtml(game, m);
    if (APP.busy) {
      html += `<div class="msg msg-dm"><div class="msg-avatar">DM</div><div class="msg-main"><div class="typing"><span class="typing-text">${esc(APP.busyLabel || 'DM 正在思考…')}</span> <span class="loading-dots"><span></span><span></span><span></span></span></div></div></div>`;
    }
    chat.innerHTML = html;
    if (viewChanged || options?.jumpToLatest) scrollChatToLatest(false);
    else scroller.scrollTop = oldTop;
    updateChatJump();
  }

  function emptyChatHtml() {
    const game = APP.game;
    const seed = APP.content.seed;
    const scenario = game.scenario;
    const title = scenario?.title || (game.meta?.source === 'seed' && seed?.campaign?.campaign?.name ? seed.campaign.campaign.name : game.title);
    const humans = DnD.activeHumans(game);
    const thread = DnD.activeThread(game);
    const present = new Set(thread?.present || []);
    const partyLabel = game.state.party
      .map((id) => `${game.characters[id]?.name || id}${thread && !present.has(id) ? '（支线）' : ''}`)
      .join('、') || '尚无角色';
    const aiLabel = DnD.aiPlayers(game)
      .filter((id) => game.players[id]?.enabled)
      .map((id) => `${game.characters[id]?.name || id}${thread && !present.has(id) ? '（支线）' : ''}`)
      .join('、') || '未启用';
    return `
      <div class="chat-empty">
        <div class="empty-card">
          <h3>${esc(title)}</h3>
          <p>${esc(DnD.worldLine(game.state))}</p>
          ${scenario?.premise ? `<p class="muted">${esc(scenario.premise)}</p>` : ''}
          <ul>
            <li>当前 session：S${game.state.session.number} — ${esc(game.state.session.title)}</li>
            <li>剧本：${scenario ? esc(scenario.title) : '自由战役（未绑定剧本）'}</li>
            <li>队伍：${esc(partyLabel)}</li>
            <li>AI 队友：${esc(aiLabel)}</li>
          </ul>
          <p>${humans.length ? '让 DM 开场并回顾当前状态，或者直接在下方输入你的行动。' : rosterLocked() ? '角色与控制器在开局时已经锁定，但当前战役没有人类角色。' : scenario ? '剧本已经就位，但这个战役还没有角色。先在侧栏「＋」添加角色，再让 DM 开场。' : '先添加一个自己的角色，然后让 DM 开场。'}</p>
          <div class="form-actions">
            ${humans.length
              ? '<button class="btn btn-primary" data-action="kickoff">让 DM 开场 / 回顾</button>'
              : rosterLocked()
                ? ''
                : '<button class="btn btn-primary" data-action="add-character">＋ 添加角色</button>'}
            <button class="btn" data-action="open-scenario">剧本库</button>
            <button class="btn btn-ghost" data-action="open-content">翻看内容</button>
            <button class="btn btn-ghost" data-action="open-world">世界资料</button>
          </div>
        </div>
      </div>`;
  }

  function battleStartMessageHtml(m) {
    const meta = m.meta || {};
    const order = Array.isArray(meta.order) ? meta.order : [];
    const chips = order.length ? battleIntroActorChips(order) : '';
    return `
      <div class="msg msg-battle-start" data-msg-id="${attr(m.id)}">
        <div class="battle-start-card">
          <div class="battle-start-kicker">⚔ 战斗开始</div>
          <div class="battle-start-location">${esc(meta.location || m.text || '战斗开始')}</div>
          ${meta.enemies ? `<div class="battle-start-enemies">敌方 · ${esc(meta.enemies)}</div>` : ''}
          ${chips ? `<div class="battle-start-order">${chips}</div>` : ''}
        </div>
      </div>`;
  }

  function roundQuestionMessageHtml(game, m, options) {
    const threadId = m.threadId || 'main';
    const historical = !!options?.historical;
    const round = historical ? null : DnD.roundForThread(game, threadId);
    const sameRound = !!round && round.id === m.meta?.roundId;
    const human = sameRound ? roundHumanEntry(round) : null;
    const editing = sameRound ? !!roundRuntime(round.threadId)?.editing : false;
    const humanPending = !!human && (!['submitted', 'declared', 'timeout', 'resolved', 'excluded'].includes(human.status) || editing);
    const battle = !!sameRound && round.mode === 'battle';
    const current = battle ? DnD.battleCurrentActor(round) : null;
    const humanTurn = !battle || (!!current && current.controller === 'human' && (!human || current.id === human.id));
    const canChoose = sameRound && round.phase === 'declare' && humanTurn && humanPending;
    const question = String(m.meta?.question || m.text || '').trim() || '你做什么？';
    const roundOptions = Array.isArray(m.meta?.options) ? m.meta.options.filter(Boolean) : [];
    const state = !sameRound
      ? '这轮已经结束'
      : round.phase !== 'declare'
        ? '本轮已结束'
        : !human
          ? ''
          : !humanPending
            ? '你已行动，等待其他角色'
            : !humanTurn
              ? '等待你的回合'
              : '';
    const optionButtons = canChoose && roundOptions.length
      ? `<div class="round-options">${roundOptions.map((option, index) => `<button type="button" class="round-option" data-action="round-option" data-index="${index}" data-round-id="${attr(round.id)}" data-thread-id="${attr(threadId)}"><span class="round-option-key">${String.fromCharCode(65 + index)}</span>${esc(option)}</button>`).join('')}</div>
        <div class="round-question-hint">点选项只填入输入框，不会自动发送；也可以直接写选项之外的行动。</div>`
      : '';
    return `
      <div class="msg msg-dm msg-round-question" data-msg-id="${attr(m.id)}">
        <div class="msg-avatar">?</div>
        <div class="msg-main">
          <div class="msg-head"><span class="msg-author">行动提示</span><span class="msg-time">${formatMsgTime(m.ts)}</span></div>
          <div class="round-question-card">
            <div class="round-question-text">${esc(question)}</div>
            ${optionButtons}
            ${state ? `<div class="round-question-state">${esc(state)}</div>` : ''}
          </div>
        </div>
      </div>`;
  }

  function messageHtml(game, m, options) {
    if (m.role === 'battle-start') return battleStartMessageHtml(m);
    if (m.role === 'round-question') return roundQuestionMessageHtml(game, m, options);
    if (m.role === 'system') {
      const waitAction = m.meta?.waitInterrupted
        ? `<div class="msg-actions"><button class="btn btn-xs btn-ghost" data-action="continue-wait" data-character-id="${attr(m.meta.characterId || '')}">继续等待</button></div>`
        : '';
      return `<div class="msg msg-system" data-msg-id="${attr(m.id)}"><div class="sys">${esc(m.text)}</div>${waitAction}</div>`;
    }
    if (m.role === 'inventory') return inventoryMessageHtml(m);
    if (m.role === 'reading') return readingMessageHtml(m);
    if (m.role === 'encyclopedia') return encyclopediaMessageHtml(m);
    if (m.role === 'roll') return rollMessageHtml(m);
    if (m.role === 'quest') return questMessageHtml(m, options);
    if (m.role === 'dispatch') return dispatchMessageHtml(m, options);
    if (m.role === 'handout') {
      return `
        <div class="msg msg-dm" data-msg-id="${attr(m.id)}">
          <div class="msg-avatar">✉</div>
          <div class="msg-main">
            <div class="msg-head"><span class="msg-author">手札</span><span class="msg-time">${formatMsgTime(m.ts)}</span></div>
            <div class="handout-card">
              <h3 class="handout-title">${esc(m.title)}</h3>
              <div>${DnD.renderMarkdown(m.text)}</div>
              <div class="handout-seal">Handout</div>
            </div>
          </div>
        </div>`;
    }
    if (m.role === 'error') {
      const detail = m.meta?.detail || '';
      return `
        <div class="msg msg-error" data-msg-id="${attr(m.id)}">
          <div class="msg-avatar">!</div>
          <div class="msg-main">
            <div class="msg-head"><span class="msg-author">系统</span><span class="msg-time">${formatMsgTime(m.ts)}</span></div>
            <div class="msg-body">
              <div class="error-title">${esc(m.text)}</div>
              ${detail ? `<div class="error-detail">${esc(detail)}</div>` : ''}
              <div class="msg-actions">
                ${m.meta?.retry ? `<button class="btn btn-xs" data-action="retry-dm">重试 DM</button>` : ''}
                <button class="btn btn-xs" data-action="open-api">检查 API 配置</button>
              </div>
            </div>
          </div>
        </div>`;
    }

    const isPlayer = m.role === 'player';
    const isAi = m.role === 'ai-player';
    const isAction = isPlayer && m.meta?.mode === 'action';
    const ch = game.characters[m.characterId];
    const name = ch?.name || m.author || (isAi ? 'AI 玩家' : isPlayer ? '玩家' : 'DM');
    const avatar = isPlayer || isAi ? initials(name) : 'DM';
    const actionBadge = isAction ? '<span class="badge badge-action">ACTION</span>' : '';
    const badge = isAi ? '<span class="badge badge-ai">AI</span>' : isPlayer && m.meta?.ooc ? '<span class="ooc-badge">OOC</span>' : '';
    const privateBadge = isAi && m.meta?.private ? '<span class="private-badge">私密</span>' : '';
    const say = isAi ? String(m.meta?.say || '').trim() : '';
    const doText = isAi ? String(m.meta?.do || '').trim() : '';
    const body = say || doText
      ? `<div class="ai-bubbles">${say ? `<div class="msg-body">${DnD.renderMarkdown(say)}</div>` : ''}${doText ? `<div class="msg-body">${DnD.renderMarkdown(doText)}</div>` : ''}</div>`
      : `<div class="msg-body">${DnD.renderMarkdown(m.text)}</div>`;
    const safeBody = isAi && m.meta?.private
      ? `<details class="private-details"><summary>私密内容（点击展开）</summary>${body}</details>`
      : body;
    if (isPlayer || isAi) {
      return `
        <div class="msg ${isPlayer ? 'msg-player' : 'msg-ai'}${isAction ? ' msg-player-action' : ''}" data-msg-id="${attr(m.id)}">
          <div class="msg-avatar">${esc(avatar)}</div>
          <div class="msg-main">
            <div class="msg-head">${badge}${actionBadge}${privateBadge}<span class="msg-author">${esc(name)}</span><span class="msg-time">${formatMsgTime(m.ts)}</span>${isAi && m.meta?.model ? `<span class="tiny faint">· ${esc(m.meta.model)}</span>` : ''}</div>
            ${safeBody}
            <div class="msg-actions"><button class="btn btn-xs btn-ghost" data-action="copy-message" data-msg-id="${attr(m.id)}">复制</button></div>
          </div>
        </div>`;
    }
    return `
      <div class="msg msg-dm" data-msg-id="${attr(m.id)}">
        <div class="msg-avatar">DM</div>
        <div class="msg-main">
          <div class="msg-head"><span class="msg-author">DM</span><span class="msg-time">${formatMsgTime(m.ts)}</span></div>
          ${body}
          <div class="msg-actions"><button class="btn btn-xs btn-ghost" data-action="copy-message" data-msg-id="${attr(m.id)}">复制</button></div>
        </div>
      </div>`;
  }

  function inventoryMessageHtml(m) {
    const allowed = ['add', 'remove', 'consume', 'update', 'annotate', 'equip', 'unequip', 'transfer', 'handover'];
    const event = allowed.includes(m.meta?.event) ? m.meta.event : 'update';
    const icons = { add: '＋', remove: '−', consume: '−', update: '✎', annotate: '✎', equip: '◆', unequip: '◇', transfer: '⇄', handover: '⇄' };
    return `
      <div class="msg msg-inventory" data-msg-id="${attr(m.id)}">
        <div class="inv-notice inv-${event}">
          <span class="inv-notice-icon" aria-hidden="true">${icons[event] || '•'}</span>
          <span class="inv-notice-text">${esc(m.text)}</span>
        </div>
      </div>`;
  }

  function readingMessageHtml(m) {
    const tags = (m.meta?.resultTags || []).slice(0, 6);
    return `
      <div class="msg msg-reading" data-msg-id="${attr(m.id)}">
        <div class="inv-notice reading-notice">
          <span class="inv-notice-icon" aria-hidden="true">📖</span>
          <span class="inv-notice-text">${esc(m.text)}</span>
        </div>
        ${tags.length ? `<div class="reading-result-tags">${tags.map((tag) => `<span class="reading-result-tag">${esc(tag)}</span>`).join('')}</div>` : ''}
        ${m.meta?.pending ? `<div class="reading-pending">还有 ${m.meta.pending} 条信息待整理</div>` : ''}
      </div>`;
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

  function rollMessageHtml(m) {
    const r = m.record;
    if (!r) return '';
    const totalClass = (res) => (res.nat20 ? 'nat20' : res.nat1 ? 'nat1' : '');
    const dc = DnD.rollDC(r);
    const resultHtml = r.results.map((res) => {
      const outcome = DnD.rollOutcome(r, res);
      const tags = [
        res.nat20 ? '<span class="roll-tag nat20">NAT 20</span>' : '',
        res.nat1 ? '<span class="roll-tag nat1">NAT 1</span>' : '',
        outcome.label ? `<span class="roll-outcome ${outcome.key}">${esc(outcome.label)}</span>` : ''
      ].filter(Boolean).join(' ');
      const detail = APP.settings.showDiceBreakdown ? res.parts.map(DnD.formatDicePart).join(' ') : '';
      return `<div class="roll-result"><div class="roll-total ${totalClass(res)}">${res.total}</div><div class="roll-detail">${esc(detail)}</div>${tags}</div>`;
    }).join('');
    return `
      <div class="msg" data-msg-id="${attr(m.id)}">
        <div class="msg-avatar">🎲</div>
        <div class="msg-main">
          <div class="msg-head"><span class="msg-author">骰子</span><span class="msg-time">${formatMsgTime(m.ts)}</span>${r.mode ? `<span class="tiny faint">· ${esc(r.mode)}</span>` : ''}</div>
          <div class="roll-card">
            <div class="roll-head">
              <span class="roll-icon">🎲</span>
              <span class="roll-reason">${esc(r.reason || '未命名掷骰')}</span>
              ${dc != null ? `<span class="roll-dc">DC ${dc}</span>` : ''}
              <span class="roll-expr">${esc(r.expression)}${r.count > 1 ? ` ×${r.count}` : ''}</span>
            </div>
            <div class="roll-results">${resultHtml}</div>
          </div>
        </div>
      </div>`;
  }

  function questMessageHtml(m, options) {
    const historical = !!options?.historical;
    const meta = m.meta || {};
    const snapshot = meta.quest || {};
    const current = historical ? null : (APP.game?.state.quests || []).find((quest) => quest.id === meta.questId);
    const event = meta.event || 'created';
    const isOffer = event === 'offered';
    const display = isOffer ? (current || snapshot) : snapshot;
    const status = historical
      ? (snapshot.status || 'active')
      : isOffer
        ? (current?.status || snapshot.status || 'active')
        : (snapshot.status || current?.status || 'active');
    const progress = DnD.questProgress(display);
    const giver = display.giver ? `委托人：${esc(display.giver)}` : '';
    const reward = display.reward ? `奖励：${esc(display.reward)}` : '';
    const metaLine = [giver, reward].filter(Boolean).join(' · ');
    const title = display.title || m.title || '未命名任务';
    const stage = meta.stage;
    const added = Array.isArray(meta.added) ? meta.added : [];
    const canRespond = !historical && isOffer && !!current && status === 'offered' && !!meta.questId;
    const objective = display.objective && (display.stages || []).length
      ? `<div class="quest-event-objective">${esc(display.objective)}</div>`
      : '';
    const note = !historical && event === 'offered' && !canRespond
      ? `<div class="quest-event-note">${status === 'declined' ? '已拒绝' : status === 'active' ? '已接受' : '已处理'}</div>`
      : '';
    const merge = meta.merge;
    const mergeSource = merge?.sourceThreadName || merge?.sourceThreadId || '其他线';
    const mergeHtml = merge
      ? merge.contact
        ? `<div class="quest-event-hint">已确认「${esc(merge.fromCharacterName || '传讯')}」通过${esc(merge.channelLabel || '传讯')}传来的完整任务线，并合并到本线任务。</div>`
        : `<div class="quest-event-hint">${merge.newQuest ? `系统已将来自「${esc(mergeSource)}」的新任务加入共享任务列表。` : `系统已自动同步来自「${esc(mergeSource)}」的任务分支。`}</div>`
      : '';
    return `
      <div class="msg msg-quest" data-msg-id="${attr(m.id)}">
        <div class="msg-avatar">${questEventIcon(event)}</div>
        <div class="msg-main">
          <div class="msg-head"><span class="msg-author">任务</span><span class="msg-time">${formatMsgTime(m.ts)}</span></div>
          <div class="quest-card quest-event-card ${esc(status)} ${questCategoryClass(display.category || current?.category)}">
            <div class="quest-event-head">
              <div class="quest-event-heading">
                <div class="quest-event-label">${esc(questEventLabel(event))}</div>
                <div class="quest-event-title">${esc(title)}</div>
              </div>
              <div class="quest-event-badges">${questCategoryBadge(display.category || current?.category)}${questStatusBadge(status)}</div>
            </div>
            ${metaLine ? `<div class="quest-meta">${metaLine}</div>` : ''}
            ${mergeHtml}
            ${objective}
            ${stage ? `<div class="quest-event-stage ${esc(stage.status)}"><span class="quest-mark">${questStageMark(stage.status)}</span><span>${esc(stage.text)}</span></div>` : ''}
            ${added.length ? `<div class="quest-event-added">新增：${added.map((text) => esc(text)).join('、')}</div>` : ''}
            ${questEventStagesHtml(display, 6)}
            ${progress.total ? `<div class="quest-progress-line"><div class="quest-bar"><i style="width:${progress.percent}%"></i></div><span>${progress.done}/${progress.total}${progress.failed ? ` · 失败 ${progress.failed}` : ''}</span></div>` : ''}
            ${canRespond ? `
              <div class="quest-event-hint">选择接受/拒绝只会填入回复，不会自动发送。</div>
              <div class="quest-actions">
                <button class="btn btn-primary btn-sm" data-action="quest-offer-fill" data-quest-id="${attr(meta.questId)}" data-accept="true" title="填入接受回复，不自动发送">接受</button>
                <button class="btn btn-ghost btn-sm" data-action="quest-offer-fill" data-quest-id="${attr(meta.questId)}" data-accept="false" title="填入拒绝回复，不自动发送">拒绝</button>
              </div>` : ''}
            ${note}
          </div>
        </div>
      </div>`;
  }

  function dispatchConfirmationLabel(state, direction) {
    if (direction === 'out') return '已附上';
    if (state === 'accepted') return '已更新';
    if (state === 'declined') return '未更新';
    if (state === 'unmatched') return '无本线任务';
    if (state === 'superseded') return '已过期';
    return '待确认';
  }

  function dispatchMessageHtml(m, options) {
    const historical = !!options?.historical;
    const meta = m.meta || {};
    const live = historical ? null : (APP.game?.state.dispatches || []).find((dispatch) => dispatch.id === meta.dispatchId);
    const direction = meta.direction || 'in';
    const snapshots = direction === 'in'
      ? (historical ? (meta.questSnapshots || []) : (live?.questSnapshots || meta.questSnapshots || []))
      : (meta.questSnapshots || []);
    const fromName = direction === 'in' && meta.anonymous ? '匿名' : (meta.fromName || '未知');
    const toName = meta.toName || '未知';
    const channel = meta.kindLabel || '传讯';
    const sentAt = meta.sentAt || '';
    const deliveredAt = direction === 'in'
      ? (historical ? (meta.deliveredAt || '') : (live?.deliveredClock?.label || meta.deliveredAt || ''))
      : '';
    const body = String(historical ? (meta.body ?? '') : (live?.body ?? meta.body ?? '')).trim();
    const pending = snapshots.filter((snapshot) => snapshot.confirmation === 'pending');
    const activeHuman = APP.game?.activeCharacterId || '';
    const canRespond = !historical
      && !!live
      && direction === 'in'
      && activeHuman === meta.toCharacterId
      && pending.length > 0;
    const questHtml = snapshots.map((snapshot) => {
      const progress = DnD.questProgress(snapshot);
      const metaLine = [
        snapshot.giver ? `委托人：${esc(snapshot.giver)}` : '',
        snapshot.reward ? `奖励：${esc(snapshot.reward)}` : ''
      ].filter(Boolean).join(' · ');
      return `
        <div class="dispatch-quest ${questCategoryClass(snapshot.category)}">
          <div class="dispatch-quest-head">
            <div class="dispatch-quest-title">${esc(snapshot.title || '未命名任务')}</div>
            ${questCategoryBadge(snapshot.category)}
            ${questStatusBadge(snapshot.status)}
            <span class="badge dispatch-confirm ${esc(direction === 'out' ? 'out' : snapshot.confirmation)}">${esc(dispatchConfirmationLabel(snapshot.confirmation, direction))}</span>
          </div>
          ${metaLine ? `<div class="quest-meta">${metaLine}</div>` : ''}
          ${snapshot.objective ? `<div class="quest-event-objective">${esc(snapshot.objective)}</div>` : ''}
          ${questEventStagesHtml(snapshot)}
          ${progress.total ? `<div class="quest-progress-line"><div class="quest-bar"><i style="width:${progress.percent}%"></i></div><span>${progress.done}/${progress.total}${progress.failed ? ` · 失败 ${progress.failed}` : ''}</span></div>` : ''}
        </div>`;
    }).join('');
    const resultHint = direction === 'out'
      ? (snapshots.length
        ? '<div class="dispatch-hint">对方确认后会更新对方的任务分支；发件线不会自动收到回执。要询问结果，另发一条传讯。</div>'
        : '<div class="dispatch-hint">已送出。除非对方回信，发件线不会自动收到送达或阅读回执。</div>')
      : (snapshots.length
        ? (pending.length
          ? '<div class="dispatch-hint">任务线需要收件人明确确认后才会更新；不会自动合并。</div>'
          : snapshots.every((snapshot) => snapshot.confirmation === 'unmatched')
            ? '<div class="dispatch-hint">本线没有对应任务分支；不会自动创建任务。</div>'
            : '<div class="dispatch-hint">这条传讯里的任务线已处理。</div>')
        : '');
    return `
      <div class="msg msg-dispatch" data-msg-id="${attr(m.id)}">
        <div class="msg-avatar">✉</div>
        <div class="msg-main">
          <div class="msg-head">
            <span class="msg-author">${direction === 'out' ? '传讯' : '收到传讯'}</span>
            <span class="msg-time">${formatMsgTime(m.ts)}</span>
          </div>
          <div class="dispatch-card">
            <div class="dispatch-head">
              <span class="dispatch-route">${esc(fromName)} → ${esc(toName)}</span>
              <span class="dispatch-channel">${esc(channel)}</span>
            </div>
            ${sentAt || deliveredAt ? `<div class="dispatch-meta">${sentAt ? `发出：${esc(sentAt)}` : ''}${deliveredAt ? `${sentAt ? ' · ' : ''}送达：${esc(deliveredAt)}` : ''}</div>` : ''}
            ${body ? `<div class="dispatch-body">${DnD.renderMarkdown(body)}</div>` : ''}
            ${questHtml ? `<div class="dispatch-quests">${questHtml}</div>` : ''}
            ${canRespond ? `
              <div class="dispatch-actions">
                <button class="btn btn-primary btn-sm" data-action="contact-quest-fill" data-dispatch-id="${attr(meta.dispatchId)}" data-accept="true" title="只填入回复，不自动发送">更新这些任务</button>
                <button class="btn btn-ghost btn-sm" data-action="contact-quest-fill" data-dispatch-id="${attr(meta.dispatchId)}" data-accept="false" title="只填入回复，不自动发送">暂不更新</button>
              </div>
              <div class="dispatch-hint">按钮只会填入主输入框，不会直接改任务。</div>` : ''}
            ${resultHint}
          </div>
        </div>
      </div>`;
  }

  function renderAll(options) {
    if (!APP.game) return;
    $('#app').classList.remove('hidden');
    $('#startScreen').classList.add('hidden');
    renderTopbar();
    renderSidebar();
    renderChat({ jumpToLatest: options?.jumpToLatest });
    renderComposer();
  }

  function renderLive(options) {
    if (!APP.game || APP.headless) return;
    renderTopbar();
    renderSidebar();
    renderChat(options);
    syncBusyUi();
    renderRoundUi();
  }

  /* ------------------------------------------------------------------ */
  /* Start screen                                                       */
  /* ------------------------------------------------------------------ */

  function renderStartScreen() {
    closeSidebar();
    // Saving updates `updatedAt` in place, so APP.games keeps its old order.
    // The start screen must always offer the most recently saved game first.
    const games = [...APP.games].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    const saveInfo = Store.info();
    const saveStorage = saveStorageLabel(saveInfo);
    const currentSavePath = APP.game?.meta?.savePath || '';
    const currentKey = APP.game ? saveKeyFor(APP.game) : '';
    $('#app').classList.add('hidden');
    const screen = $('#startScreen');
    screen.classList.remove('hidden');

    const gameCards = games.length
      ? games.map((g) => {
          const ch = g.state.party.map((id) => g.characters[id]?.name).filter(Boolean).slice(0, 3).join('、');
          const key = saveKeyFor(g);
          const active = currentKey && key === currentKey ? ' active' : '';
          return `
            <div class="game-card${active}" data-action="open-game" data-path="${attr(key)}" data-id="${attr(g.id)}">
              <div class="avatar">${esc(initials(g.title))}</div>
              <div class="game-main">
                <div class="game-title">${esc(g.title)}</div>
                <div class="game-sub">S${g.state.session.number} · ${esc(g.state.world.currentLocation)} · ${ch || '无角色'} · ${esc(DnD.formatDate(g.updatedAt))}</div>
              </div>
              <button class="icon-btn" data-action="delete-game" data-path="${attr(key)}" data-id="${attr(g.id)}" title="删除存档" aria-label="删除存档">✕</button>
            </div>`;
        }).join('')
      : '<div class="empty">还没有保存的战役。用「开始新战役」创建第一场。</div>';

    const apiReady = dmReady();
    const apiInfo = DnD.ApiConfig.info();
    const scenarioInfo = DnD.Scenario.info();
    const characterInfo = DnD.Character.info();
    const modeLabel = apiInfo.mode === 'server' ? '本地服务模式' : '浏览器模式';
    const apiLine = apiReady
      ? `DM 使用：${esc(assignmentLabel(APP.settings.assignments.dm))} · ${esc(modeLabel)} · 已配置 ${apiInfo.count} 个供应商${apiInfo.error ? ` · 配置错误：${esc(apiInfo.error)}` : ''}`
      : `尚未配置 DM 模型。先添加供应商并选择模型（当前：${esc(modeLabel)}，${apiInfo.count} 个供应商）${apiInfo.error ? ` · 配置错误：${esc(apiInfo.error)}` : ''}。`;
    const scenarioLine = scenarioInfo.count
      ? `剧本库：${scenarioInfo.count} 个剧本；「开始新战役」从这里选择剧本。`
      : '剧本库还是空的：先让剧本专家创作或导入一个剧本，才能开始新战役。';
    const characterLine = characterInfo.count
      ? `角色库：${characterInfo.count} 张独立角色卡；组队时从这里添加。`
      : '角色库还是空的：开始新战役前，先创建或导入至少一张角色卡。';

    screen.innerHTML = `
      <div class="start-inner">
        <div class="hero">
          <div>
            <div class="hero-kicker">Open source · browser D&D 5e · bring your own API</div>
            <h1>把跑团桌<br>装进一个 <em>HTML</em></h1>
            <p>剧本、角色、骰子、存档和 AI 队友都在浏览器里。剧本专家、角色专家、DM 和每个 subagent 玩家可以接不同的供应商与模型。</p>
            <div class="hero-actions">
              ${games.length ? `<button class="btn btn-primary" data-action="open-game" data-path="${attr(saveKeyFor(games[0]))}" data-id="${attr(games[0].id)}">继续《${esc(games[0].title)}》</button>` : ''}
              <button class="btn ${games.length ? '' : 'btn-primary'}" data-action="open-adapt">🧭 开始新战役</button>
              <button class="btn" data-action="open-scenario">📜 剧本库 <span class="faint">${scenarioInfo.count}</span></button>
              <button class="btn" data-action="open-character">👤 角色库 <span class="faint">${characterInfo.count}</span></button>
              <button class="btn" data-action="import-save">导入存档</button>
            </div>
            <div class="hero-note">开局只有一条路径：开始新战役 → 选剧本、组队、指定唯一主控角色，再让 DM 开场；存档位置：${esc(saveStorage)}。</div>
          </div>
          <div class="hero-scroll">
            <h3>这套系统能做什么</h3>
            <ul>
              <li><b>DM 有工具</b>：掷骰审计、角色 HP/法术位、任务、NPC、时钟、flags、场景、备份。</li>
              <li><b>AI 玩家是隔离的</b>：只拿到自己的角色卡 + DM 给的 scene，不读秘密。</li>
              <li><b>独立 API 配置</b>：多供应商、主流模板、DM / 玩家 / 剧本专家 / 角色专家自由换模型。</li>
              <li><b>剧本与角色解耦</b>：剧本不预设角色；角色卡独立保存在本地，可用于任何剧本。</li>
              <li><b>互动角色创建</b>：角色专家给出选项，玩家可选择、自由回答或让其随机决定。</li>
              <li><b>开始新战役</b>：选择剧本、组队、指定唯一主控角色；适配专家检查时代、等级和职业搭配。</li>
            </ul>
          </div>
        </div>
        <div class="start-grid">
          <section class="start-card">
            <h2>你的战役</h2>
            <div class="game-list">${gameCards}</div>
            <div class="notice mt-12 tiny">存档位置：<strong>${esc(saveStorage)}</strong>${currentSavePath ? ` · 当前文件 <span class="mono">${esc(saveFileLabel(currentSavePath))}</span>` : ''}</div>
            ${saveInfo.warning ? `<div class="notice bad mt-12 tiny">${esc(saveInfo.warning)}</div>` : ''}
            <div class="form-actions">
              ${games.length ? '<button class="btn btn-sm btn-ghost" data-action="import-save">导入存档</button>' : ''}
              ${saveInfo.fileMode ? '<button class="btn btn-sm btn-ghost" data-action="save-refresh">⟳ 刷新本地存档</button>' : ''}
            </div>
          </section>
          <section class="start-card">
            <h2>开始之前</h2>
            <div class="${apiReady ? 'notice' : 'notice bad'}">${apiLine}</div>
            <div class="notice mt-12">${esc(scenarioLine)}</div>
            <div class="notice mt-12">${esc(characterLine)}</div>
            <div class="form-actions">
              <button class="btn btn-primary" data-action="open-adapt">🧭 开始新战役</button>
              <button class="btn" data-action="open-scenario">剧本库</button>
              <button class="btn" data-action="open-character">角色库</button>
              <button class="btn" data-action="open-api">API 配置</button>
              <button class="btn btn-ghost" data-action="open-content">浏览内容</button>
              <button class="btn btn-ghost" data-action="open-world">世界资料</button>
            </div>
            <div class="divider"></div>
            <div class="start-feature"><div class="start-feature-icon">🎲</div><div><b>可审计的骰子</b><span>每次掷骰都记录表达式、逐颗骰子、总数和用途。</span></div></div>
            <div class="start-feature"><div class="start-feature-icon">🛡</div><div><b>状态不是聊天记忆</b><span>HP、任务、NPC、时钟、flags 都写进存档，DM 每回合看到的是工具写入后的状态。</span></div></div>
            <div class="start-feature"><div class="start-feature-icon">🔌</div><div><b>换模型不换档</b><span>导出存档即可带走角色、日志和骰子审计；原版 CLI 也能读。</span></div></div>
          </section>
        </div>
      </div>`;
  }

