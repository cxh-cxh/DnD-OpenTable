  /* ------------------------------------------------------------------ */
  /* Party turn                                                         */
  /* ------------------------------------------------------------------ */

  function openPlayersModal() {
    if (!APP.game) return;
    const thread = DnD.activeThread(APP.game);
    const ais = DnD.aiPlayers(APP.game).filter((id) => !thread || thread.present.includes(id));
    if (!ais.length) {
      openModal({
        title: 'AI 队友',
        body: `<p class="muted">当前线没有可调用的 AI 玩家。角色和 AI/人类控制者在开局时已经确定，局内不能调整。</p>
          <div class="form-actions"><button class="btn btn-ghost" data-action="modal-close">关闭</button></div>`
      });
      return;
    }
    const lineId = APP.game.state.activeThreadId || 'main';
    const round = DnD.roundForThread(APP.game, lineId);
    const lastDm = [...APP.game.chat].reverse()
      .find((m) => m.role === 'dm' && (m.threadId || 'main') === lineId && !m.meta?.handoff);
    const scene = (round ? DnD.roundOpeningText(round) : '') || lastDm?.text || DnD.worldLine(APP.game.state);
    const rows = ais.map((id) => {
      const ch = APP.game.characters[id];
      const p = APP.game.players[id] || {};
      const ready = playerReady(id);
      return `
        <label class="character-row" style="cursor:pointer">
          <input type="checkbox" data-player-pick="${attr(id)}" ${p.enabled ? 'checked' : ''}>
          <div class="avatar avatar-sm">${esc(initials(ch.name))}</div>
          <div class="game-main">
            <div class="game-title">${esc(ch.name)}</div>
            <div class="game-sub">${esc(ch.class)} ${ch.level} · ${p.enabled ? '已启用' : '已暂停'} · ${ready ? esc(assignmentLabel(DnD.playerProfile(APP.game, id, APP.settings))) : '<span class="danger">模型未配置</span>'}</div>
          </div>
        </label>`;
    }).join('');
    openModal({
      title: '让 AI 队友行动',
      subtitle: '把当前场景发给选中的 subagent 玩家；他们只拿到自己的角色卡和这段 scene。',
      size: 'modal-lg',
      body: `
        <div class="form-grid">
          <label class="checkbox span-2"><input type="checkbox" id="playerPrivate"> 私密行动（桌面上折叠，只有 DM 读完整内容）</label>
          <div class="field span-2">
            <label>Scene（只写这些角色能感知到的信息）</label>
            <textarea class="textarea" id="playerScene" rows="8">${esc(scene.slice(0, 5000))}</textarea>
            <div class="hint">不要在这里写 DM 解释、秘密、其他地点的过程或选项菜单。留空会使用最近一段 DM 叙述。</div>
          </div>
        </div>
        <div class="section-title mt-18">选择玩家</div>
        <div class="character-list">${rows}</div>
      `,
      footer: `<button class="btn btn-primary" type="button" data-action="players-submit">让他们行动</button><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="modal-close">取消</button>`
    });
  }

  async function playersFromModal() {
    const ids = $$('[data-player-pick]').filter((el) => el.checked).map((el) => el.dataset.playerPick);
    const scene = $('#playerScene')?.value.trim();
    const isPrivate = !!$('#playerPrivate')?.checked;
    if (!ids.length) return toast('至少选一个 AI 玩家', 'bad');
    if (!scene) return toast('Scene 不能为空', 'bad');
    const waiting = ids.filter((id) => APP.game.waits?.[id]);
    const active = ids.filter((id) => !APP.game.waits?.[id]);
    if (waiting.length) {
      toast(`等待中的角色不会被调用：${waiting.map((id) => APP.game.characters[id]?.name || id).join('、')}`, 'bad');
    }
    if (!active.length) return;
    ids.length = 0;
    ids.push(...active);
    const notReady = ids.filter((id) => !playerReady(id));
    if (notReady.length) {
      openApiScreen();
      return toast(`这些玩家模型未配置：${notReady.map((id) => APP.game.characters[id]?.name || id).join('、')}`, 'bad');
    }
    closeModal();
    if (APP.busy) return toast('等当前回合结束');
    const controller = new AbortController();
    APP.abort = controller;
    setBusy(true, 'AI 队友正在行动…');
    let success = 0;
    try {
      for (const id of ids) {
        if (controller.signal.aborted) break;
        setBusyLabel(`${APP.game.characters[id]?.name || id} 正在考虑行动…`);
        try {
          await callPlayerWithTimeout({ id }, scene, APP.game.state.activeThreadId, {}, isPrivate);
          success++;
        } catch (e) {
          DnD.pushChat(APP.game, {
            role: 'error',
            author: 'system',
            text: `${APP.game.characters[id]?.name || id} 的玩家调用失败`,
            meta: { detail: DnD.API.friendlyError(e), retry: false }
          });
          renderLive();
        }
      }
    } finally {
      APP.abort = null;
      setBusy(false);
      scheduleSave();
    }
    if (!success) return;
    await runDMTurn({
      extraUserMessage: `[系统] 以下 AI 玩家已经根据上面的场景行动（见前面的玩家消息）。请按顺序结算并叙述结果，不要替他们追加行动，也不要重复询问同一个人。`
    });
  }


  function clearRoundResolveNotice(game, roundId) {
    if (!game || !roundId) return false;
    let changed = false;
    for (let i = (game.chat || []).length - 1; i >= 0; i -= 1) {
      const message = game.chat[i];
      if (message.role === 'error' && message.meta?.roundReviewNotice && message.meta?.roundId === roundId) {
        game.chat.splice(i, 1);
        changed = true;
      }
    }
    return changed;
  }

  function pruneStaleRoundResolveNotices(game) {
    if (!game) return false;
    const active = new Set((game.state.threads || [])
      .map((thread) => thread.round?.id)
      .filter(Boolean));
    let changed = false;
    for (let i = (game.chat || []).length - 1; i >= 0; i -= 1) {
      const message = game.chat[i];
      if (message.role === 'error' && message.meta?.roundReviewNotice && !active.has(message.meta.roundId)) {
        game.chat.splice(i, 1);
        changed = true;
      }
    }
    if (changed) {
      scheduleSave();
      renderLive({ forceScroll: true });
    }
    return changed;
  }

  function ensureRoundSceneNarration(game, threadId, round) {
    const scene = String(round?.scene || '').trim();
    const handoff = String(round?.handoff || '').trim();
    let changed = false;
    const messages = game.chat || [];
    if (scene && !messages.some((message) => (
      message.meta?.roundScene && message.meta?.roundId === round.id
    ))) {
      const lastDm = [...messages].reverse()
        .find((message) => message.role === 'dm'
          && (message.threadId || 'main') === threadId
          && !message.meta?.roundScene
          && !message.meta?.handoff);
      if (!lastDm || !String(lastDm.text || '').includes(scene)) {
        DnD.pushChat(game, {
          role: 'dm',
          author: 'DM',
          threadId,
          text: scene,
          meta: { roundId: round.id, roundScene: true }
        });
        changed = true;
      }
    }
    if (handoff && !messages.some((message) => (
      message.meta?.handoff && message.meta?.roundId === round.id
    ))) {
      DnD.pushChat(game, {
        role: 'dm',
        author: 'DM',
        threadId,
        text: handoff,
        meta: { roundId: round.id, handoff: true }
      });
      changed = true;
    }
    return changed;
  }

  function roundDeclarationPayload(reply) {
    return {
      status: 'declared',
      talk: reply?.say || '',
      action: reply?.do || reply?.display || '',
      intent: reply?.intent || '',
      target: reply?.target || ''
    };
  }

  function applyTableTalkAction(threadId, characterId, reply) {
    const game = APP.game;
    const round = DnD.roundForThread(game, threadId);
    if (!round || round.phase !== 'declare') return false;
    if (round.mode === 'battle') {
      const current = DnD.battleCurrentActor(round);
      if (!current || current.kind !== 'character' || current.id !== characterId) return false;
    }
    const entry = round.participants.find((value) => value.id === characterId && value.controller === 'ai');
    if (!entry || !['pending', 'thinking', 'declared'].includes(entry.status)) return false;
    const raw = typeof reply === 'string'
      ? reply
      : String(reply?.do || reply?.action || reply?.text || reply?.say || '');
    const match = raw.match(/(?:^|\n)\s*ACTION\s*[:：]\s*([\s\S]*?)(?=\n\s*(?:SAY|DO|INTENT|TARGET|PLAN|MOVE|BONUS|ACTION)\s*[:：]|$)/i);
    const action = match ? match[1].trim() : '';
    if (!action || action === entry.action) return false;
    DnD.roundDeclare(game, threadId, characterId, {
      status: 'declared',
      action,
      revision: entry.status === 'declared' || !!entry.action
    });
    scheduleSave();
    renderLive({ forceScroll: true });
    return true;
  }

  async function advanceSideThreadRound(thread) {
    const game = APP.game;
    const round = thread?.round;
    if (!game || !thread || !round || !['declare', 'review'].includes(round.phase)) return 'none';
    const scheduled = DnD.scheduledLineThread(game);
    if (!scheduled || scheduled.id !== thread.id) return 'none';
    const runtime = roundRuntime(thread.id);
    if (runtime.running) return 'busy';
    if (round.phase === 'review' || DnD.roundCanAutoResolve(game, thread.id)) {
      cancelAutoResolveRound(thread.id);
      await startRoundReview(round);
      return 'handled';
    }
    setBusyLabel(`正在收集支线「${thread.name}」的宣言…`);
    await startRound({
      threadId: thread.id,
      roundId: round.id,
      scene: round.scene,
      question: round.question,
      mode: round.mode,
      ids: round.participants.map((entry) => entry.id)
    });
    const live = DnD.roundForThread(game, thread.id);
    if (live && live.phase === 'declare' && DnD.roundCanAutoResolve(game, thread.id)) {
      cancelAutoResolveRound(thread.id);
      await startRoundReview(live);
    }
    return 'handled';
  }

  function maybeOpenScheduledPlayerRound() {
    const game = APP.game;
    if (!game || APP.busy || APP.cycleRunning) return false;
    const scheduled = DnD.scheduledLineThread(game);
    const playerId = playerViewThreadId(game);
    if (!scheduled || scheduled.id !== playerId) return false;
    if (DnD.openRoundThread(game)) return false;
    const round = DnD.roundForThread(game, scheduled.id);
    if (!round || round.phase !== 'resolved') return false;
    if (round.mode === 'battle') {
      // A resolved battle must choose battle vs explore in the boundary turn,
      // never through the generic "write the next opening" path.
      startBattleBoundaryTurn(scheduled.id).catch((err) => console.error('battle boundary opening failed', err));
      return true;
    }
    const runtime = roundRuntime(scheduled.id);
    if (runtime.openingNext) return false;
    runtime.openingNext = true;
    openScheduledPlayerRound(scheduled, round)
      .catch((err) => console.error('scheduled player round opening failed', err))
      .finally(() => {
        runtime.openingNext = false;
      });
    return true;
  }

  async function openScheduledPlayerRound(thread, resolvedRound) {
    const game = APP.game;
    if (!game || !thread || !resolvedRound) return false;
    if (resolvedRound.mode === 'battle') return startBattleBoundaryTurn(thread.id);
    if (!dmReady()) return maybeOpenNextRound(thread.id, resolvedRound);
    const travelHint = DnD.travelTurnHint(DnD.journeyForThread(game, thread.id), thread);
    const levelUpHint = DnD.partyLevelUpBoundaryHint(game);
    const message = `[下一轮开场 — 只开轮]
上一轮已经结算。当前调度到玩家线「${thread.name}」，时间 ${DnD.worldClockText(thread.clock)}，地点 ${thread.location || '未知'}。
${travelHint ? `- ${travelHint}\n` : ''}${levelUpHint ? `- ${levelUpHint}\n` : ''}请写下一轮的开场 scene + 1–3 句 handoff，并直接调用 round open（scene/question/options/mode/handoff）让玩家进入新场景。
要求：
- 本轮 scene 必须发生在当前地点「${thread.location || '未知'}」和当前时间 ${DnD.worldClockText(thread.clock)}；不要写队伍已经走了一段、到达下一地点、时间流逝或“走了半个时辰/大半个时辰/一个时辰”。旅行时间/路程只能在玩家宣言后的 round resolve 结算。
- scene 是完整开场：要有新的可感知画面，承接上一轮结算后的时间、地点和在场状态；不要只重复上一轮的 resolve 文本。
- handoff 只写 scene 没有的新信息、NPC 新动作/台词或时间压力；不要复述 scene，也不要写已经走过的时间或到达下一地点。
- question/options 写 2–3 个具体行动选项；玩家对话里会显示行动提示卡，点击只会预填输入框，不会自动发送。
- 只写角色能感知的信息，不写系统字段、HP 或进度数字。
- 不要推进时间（不要 tick / request_time_skip，也不要在 scene/handoff 里写已经走过的时间），不要调用 round resolve、round reject、round reference 或 round conflict。
- 直接调用 round open；调用后本回合结束，不要再写最终叙述，也不要用 narrate 重复同一段开场。
- 如果这条线已经结束，调用 round close。`;
    const result = await runDMTurn({
      threadId: thread.id,
      openNextRound: true,
      cycle: false,
      extraUserMessage: message
    });
    if (result?.busy || result?.aborted) return false;
    if (result?.openingFailed) {
      toast('DM 没有写出有效的开场 handoff；本轮未开启', 'bad');
      return false;
    }
    const live = DnD.roundForThread(game, thread.id);
    if (live && live.phase !== 'resolved') return true;
    return maybeOpenNextRound(thread.id, resolvedRound);
  }

  async function runTableTalkRequests(threadId, requests, signal) {
    const game = APP.game;
    if (!game) return [];
    const targets = new Map();
    for (const request of Array.isArray(requests) ? requests : []) {
      const text = String(request?.text || '').trim();
      for (const id of Array.isArray(request?.targets) ? request.targets : []) {
        if (!targets.has(id) || text) targets.set(id, text);
      }
    }
    if (!targets.size) return [];
    const lastPlayer = DnD.lastPlayerMessage(game, threadId);
    const fallback = String(lastPlayer?.text || '').trim();
    const humanId = game.activeCharacterId || activeHumanId();
    const humanName = game.characters[humanId]?.name || '人类玩家';
    const valid = [];
    for (const [id, text] of targets) {
      if (!DnD.roundCanAct(game, id)) continue;
      if (lastPlayer && tableTalkAiRepliedSince(game, threadId, lastPlayer.id, id)) continue;
      valid.push({ id, text: text || fallback });
    }
    if (!valid.length) return [];
    const manageBusy = !APP.busy;
    if (manageBusy) setBusy(true, `${valid.map((hit) => game.characters[hit.id]?.name || hit.id).join('、')} 正在回应…`);
    const replied = [];
    const dmTargets = [];
    try {
      for (const { id, text } of valid) {
        if (signal?.aborted) break;
        const name = game.characters[id]?.name || id;
        setBusyLabel(`${name} 正在回应…`);
        try {
          const result = await callPlayerWithTimeout({ id }, text, threadId, {
            mode: 'talk',
            returnParsed: true,
            sceneLabel: `${humanName} 对你们说；其中“我”指 ${humanName}，“你们”指你和队友`,
            signal
          });
          applyTableTalkAction(threadId, id, result?.reply);
          const target = String(result?.reply?.target || '').trim();
          if (target && game.players?.[target]?.controller === 'dm' && game.characters?.[target]) {
            dmTargets.push({
              name: game.characters[target].name || target,
              text: String(result?.reply?.say || '').trim() || text
            });
          }
          replied.push(id);
        } catch (err) {
          console.warn('table-talk AI reply failed', id, err);
        }
      }
    } finally {
      if (manageBusy) setBusy(false);
    }
    if (dmTargets.length) {
      const names = [...new Set(dmTargets.map((hit) => hit.name))].join('、');
      APP.tableTalkFollowUps.push({
        threadId,
        message: [
          '[桌边定向回应]',
          ...dmTargets.map((hit) => `${hit.name}：${hit.text}`),
          `只以 ${names} 的身份回应上面这句；不要重述对方原话，不要替其他 AI 玩家写反应，不要推进时间、掷骰、结算或改状态。只输出必要的台词和动作；没有必要时只写一句简短收束。`
        ].join('\n')
      });
    }
    if (replied.length) maybeAutoResolveRound(threadId);
    return replied;
  }

  async function flushTableTalkFollowUps() {
    const game = APP.game;
    if (!game || !APP.tableTalkFollowUps?.length) return;
    const queue = APP.tableTalkFollowUps.splice(0);
    for (const item of queue) {
      try {
        await runDMTurn({
          threadId: item.threadId,
          tableTalk: true,
          tableTalkReply: true,
          cycle: false,
          extraUserMessage: item.message
        });
      } catch (err) {
        console.warn('table-talk DM follow-up failed', item.threadId, err);
      }
    }
  }

  function directTableTalkTarget(game, threadId) {
    const message = DnD.lastPlayerMessage(game, threadId);
    if (!message || message.meta?.mode !== 'talk' || message.meta?.ooc) return '';
    const text = String(message.text || '').trim().replace(/^[@“"'「『]+/, '');
    if (!text) return '';
    const present = new Set(DnD.threadById(game, threadId)?.present || []);
    let best = null;
    for (const [id, ch] of Object.entries(game.characters || {})) {
      if (!present.has(id)) continue;
      const player = game.players?.[id];
      if (player?.controller !== 'ai' || !player.enabled) continue;
      const name = String(ch.name || '').trim();
      if (!name || text.length < name.length) continue;
      if (text.slice(0, name.length).toLowerCase() !== name.toLowerCase()) continue;
      const next = text.slice(name.length, name.length + 1);
      if (next && !/[\s，,。.!?！？:：]/.test(next)) continue;
      if (!best || name.length > best.name.length) best = { id, name };
    }
    return best?.id || '';
  }

  function tableTalkAiRepliedSince(game, threadId, messageId, targetId) {
    const index = (game.chat || []).findIndex((message) => message.id === messageId);
    if (index < 0) return false;
    return game.chat.slice(index + 1).some((message) => (
      message.role === 'ai-player'
      && message.characterId === targetId
      && (message.threadId || 'main') === threadId
      && message.meta?.askMode === 'talk'
    ));
  }

  async function ensureDirectTableTalkReply(threadId) {
    const game = APP.game;
    if (!game || APP.busy) return false;
    if (DnD.roundForThread(game, threadId)?.phase === 'review') return false;
    const message = DnD.lastPlayerMessage(game, threadId);
    if (!message) return false;
    const target = directTableTalkTarget(game, threadId);
    if (!target || tableTalkAiRepliedSince(game, threadId, message.id, target)) return false;
    const replied = await runTableTalkRequests(threadId, [{ targets: [target], text: String(message.text || '') }]);
    return replied.length > 0;
  }


  const PARTY_ACTIONS = new Set(['open-players', 'players-submit']);

  async function handlePartyAction(action, el, event) {
    switch (action) {
      case 'open-players':
        openPlayersModal();
        return;
      case 'players-submit':
        await playersFromModal();
        return;
    }
  }
