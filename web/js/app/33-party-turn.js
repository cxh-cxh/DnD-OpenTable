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
    const lastDm = [...APP.game.chat].reverse().find((m) => m.role === 'dm' && (m.threadId || 'main') === APP.game.state.activeThreadId);
    const scene = lastDm?.text || DnD.worldLine(APP.game.state);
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
          await callPlayerAgent(id, scene, isPrivate, APP.game.state.activeThreadId);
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
