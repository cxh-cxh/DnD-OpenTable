  /* ------------------------------------------------------------------ */
  /* Character sheet                                                    */
  /* ------------------------------------------------------------------ */

  function openSheet(id) {
    const ch = APP.game?.characters[id];
    if (!ch) return;
    const thread = DnD.characterThread(APP.game, id);
    if (thread && thread.id !== APP.game.state.activeThreadId) {
      toast(`${ch.name} 不在当前线，无法查看其状态`, 'bad');
      return;
    }
    const p = APP.game.players[id] || { controller: 'dm' };
    const showReading = p.controller === 'human' && id === activeHumanId();
    const { hp, pct, attacks, spells, inventoryHtml, features, personality } = characterSheetData(ch, { showReading, game: APP.game });
    const pendingLevelUp = pendingLevelUpRecordFor(APP.game, id);

    openModal({
      title: ch.name,
      subtitle: `${ch.race} ${ch.class} ${ch.level}${ch.subclass ? ` · ${ch.subclass}` : ''} · ${DnD.CONTROLLER_LABELS[p.controller] || '?'}`,
      size: 'modal-lg',
      body: `
        <div class="sheet-head">
          <div class="avatar" style="width:54px;height:54px;font-size:22px">${esc(initials(ch.name))}</div>
          <div style="flex:1;min-width:200px">
            <h2 class="sheet-name">${esc(ch.name)}</h2>
            <div class="sheet-sub">${esc(ch.background || '')}${ch.alignment ? ` · ${esc(ch.alignment)}` : ''}${ch.player ? ` · ${esc(ch.player)}` : ''}</div>
          </div>
          <div class="hpbar" style="width:160px"><div class="hpbar-fill ${hpClass(hp.current, hp.max)}" style="width:${pct}%"></div></div>
        </div>
        ${characterStatGridHtml(ch, hp)}
        <div class="sheet-section levelup-section">
          <div class="sheet-levelup-head">
            <h3>等级与经验</h3>
            ${levelUpBadgeHtml(APP.game, ch)}
          </div>
          ${xpBarHtml(ch)}
          ${levelUpRouteHtml(ch)}
          ${pendingLevelUp
            ? `<div class="levelup-pending"><span>待确认升级：Lv ${DnD.intOr(pendingLevelUp.fromLevel, ch.level)} → ${DnD.intOr(pendingLevelUp.toLevel, ch.level + 1)}</span><button class="btn btn-sm btn-primary" type="button" data-action="open-levelup" data-id="${attr(pendingLevelUp.id)}">升级</button></div>`
            : (DnD.canLevelUp(ch)
              ? `<div class="levelup-waiting">等待 DM 在结算边界触发升级 <button class="btn btn-xs" type="button" data-action="levelup-request" data-id="${attr(id)}">提醒 DM</button></div>`
              : '')}
        </div>
        ${survivalBarsHtml(APP.game, id, { detailed: true })}
        ${characterAbilityGridHtml(ch)}
        <div class="sheet-section">
          <h3>技能</h3>
          <div class="skill-list">${characterSkillRowsHtml(ch)}</div>
        </div>
        <div class="sheet-section"><h3>攻击</h3><ul class="sheet-list">${attacks}</ul></div>
        <div class="sheet-section"><h3>法术</h3><div class="sheet-notes">${spells.length ? spells.join(' · ') : '无'}</div></div>
        <div class="sheet-section"><h3>特性</h3><ul class="sheet-list">${features}</ul></div>
        <div class="sheet-section"><h3>背包</h3><ul class="sheet-list inventory-sheet-list">${inventoryHtml}</ul></div>
        <div class="sheet-section"><h3>性格</h3><div class="sheet-notes">${personality.length ? personality.map(esc).join('<br>') : '—'}</div></div>
        ${ch.notes ? `<div class="sheet-section"><h3>笔记</h3><div class="sheet-notes">${esc(ch.notes)}</div></div>` : ''}
        <div class="sheet-section">
          <h3>快速 HP 调整</h3>
          <div class="hp-adjust">
            <input class="input" id="hpAmount" type="number" min="0" value="1" aria-label="HP 数值">
            <button class="btn btn-sm" type="button" data-action="sheet-hp" data-id="${attr(id)}" data-mode="damage">受伤</button>
            <button class="btn btn-sm" type="button" data-action="sheet-hp" data-id="${attr(id)}" data-mode="heal">治疗</button>
            <span class="tiny faint">也可以让 DM 用 character 工具结算。</span>
          </div>
        </div>
        ${hp.current === 0 ? `<div class="notice bad">0 HP：昏迷。玩家回合开始掷死亡豁免；3 成功稳定，3 失败死亡。</div>` : ''}
      `,
      footer: `
        <button class="btn" type="button" data-action="sheet-edit" data-id="${attr(id)}">编辑 JSON</button>
        <button class="btn" type="button" data-action="sheet-to-library" data-id="${attr(id)}">存入角色库</button>
        <button class="btn" type="button" data-action="sheet-export" data-id="${attr(id)}">导出角色</button>
        <span class="spacer"></span>
        <button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>
      `
    });
    queueItemIcons(id);
  }

  function openInventoryModal(id) {
    const characterId = id || activeHumanId();
    const ch = APP.game?.characters[characterId];
    if (!ch) {
      toast(APP.game ? '没有可查看的玩家角色' : '先打开一个战役', 'bad');
      return;
    }
    const thread = DnD.characterThread(APP.game, characterId);
    if (thread && thread.id !== APP.game.state.activeThreadId) {
      toast(`${ch.name} 不在当前线，无法查看其背包`, 'bad');
      return;
    }
    const p = APP.game.players[characterId] || { controller: 'dm' };
    const items = DnD.normalizeInventory(ch.inventory);
    ch.inventory = items;
    const canRequest = p.controller === 'human' && characterId === activeHumanId();
    const showReading = canRequest;
    const equipped = items.filter((item) => item.equipped);
    openModal({
      title: `背包 — ${ch.name}`,
      subtitle: `${ch.race} ${ch.class} ${ch.level} · ${controllerLabel(p.controller)} · ${APP.game.state.world.currentLocation}`,
      size: 'modal-lg',
      body: `
        <div class="inventory-modal-meta">
          <span class="badge">${items.length} 件物品</span>
          <span class="tiny faint">${canRequest ? '装备/卸下按钮会把动作填入输入框，发送后由 DM 判断是否允许。' : '该角色由 AI/DM 控制，装备变更由 DM 裁决。'}</span>
        </div>
        ${equipped.length ? `<div class="inventory-equipped-summary"><b>装备中</b><span>${equipped.map((item) => `${esc(item.icon || '📦')} ${esc(item.name)}`).join('、')}</span></div>` : ''}
        <ul class="inventory-list">${inventoryItemsHtml(items, { canRequest, characterId, showReading, showSurvivalEffects: DnD.survivalEnabled(APP.game) })}</ul>
        <div class="notice">信息物品（笔记、密码、暗号）的内容写在描述里。要把物品交给同一场景中的角色/NPC，直接在对话里告诉 DM；DM 会判断双方位置和可行性。</div>
      `,
      footer: `<span class="tiny faint">装备类物品的加值/减值写在各物品描述里；只有同一场景中的角色或 NPC 能交接物品，装备/卸下也必须由 DM 确认。</span><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>`
    });
    queueItemIcons(characterId);
  }

  function prefillComposer(text, options) {
    if (!APP.game) return;
    closeAllModals();
    const input = $('#input');
    if (!input) return;
    const existing = input.value.trim();
    input.value = (options?.replace || !existing) ? text : `${existing}\n${text}`;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    autoResize();
    const ooc = $('#oocToggle');
    if (ooc) ooc.checked = false;
  }

  function fillQuestOfferResponse(questId, accepted) {
    const quest = (APP.game?.state.quests || []).find((entry) => entry.id === questId);
    if (!quest) return toast('找不到这个任务', 'bad');
    if (quest.status !== 'offered') return toast('这个任务已经不在待决定状态', 'bad');
    const acceptText = `我接受任务「${quest.title}」。`;
    const declineText = `我拒绝任务「${quest.title}」。`;
    const existing = $('#input')?.value.trim() || '';
    const replace = !existing || existing === acceptText || existing === declineText;
    prefillComposer(accepted ? acceptText : declineText, { replace });
    toast(accepted ? '已填入接受回复；发送后由 DM 裁定' : '已填入拒绝回复；发送后由 DM 裁定');
  }

  function fillContactQuestResponse(dispatchId, accepted) {
    const dispatch = (APP.game?.state.dispatches || []).find((entry) => entry.id === dispatchId);
    if (!dispatch) return toast('找不到这条传讯', 'bad');
    const pending = (dispatch.questSnapshots || []).filter((snapshot) => snapshot.confirmation === 'pending');
    if (!pending.length) return toast('这条传讯没有待确认的任务线', 'bad');
    const titles = pending.map((snapshot) => `「${snapshot.title}」`).join('、');
    const acceptText = `我确认用这条传讯里的任务线更新我的任务：${titles}。`;
    const declineText = `我暂时不更新这些任务：${titles}。`;
    const existing = $('#input')?.value.trim() || '';
    const replace = !existing || existing === acceptText || existing === declineText;
    prefillComposer(accepted ? acceptText : declineText, { replace });
    toast(accepted ? '已填入确认回复；发送后由 DM 执行 contact merge' : '已填入暂不更新回复；发送后由 DM 处理');
  }

  function requestInventoryEquip(characterId, itemId, mode) {
    const ch = APP.game?.characters[characterId];
    const item = ch?.inventory?.find((entry) => entry.id === itemId);
    if (!ch || !item) return toast('找不到这件物品', 'bad');
    if (!item.slot) return toast('这件物品不是可装备物品', 'bad');
    const verb = mode === 'unequip' ? '卸下' : '装备';
    prefillComposer(`${verb}「${item.name}」`);
    toast('已填入行动；发送后由 DM 判断是否允许');
  }

  function requestInventoryRead(characterId, itemId) {
    const ch = APP.game?.characters[characterId];
    const item = ch?.inventory?.find((entry) => entry.id === itemId);
    const book = item?.bookId
      ? (APP.game?.state?.books || []).find((entry) => entry.id === item.bookId)
      : null;
    if (!ch || !item || !book) return toast('找不到这本书', 'bad');
    prefillComposer(`我找个安静的地方阅读《${book.title}》。`);
    toast('已填入阅读请求；发送后由 DM 判断是否可读');
  }

  function openSheetJson(id) {
    const ch = APP.game?.characters[id];
    if (!ch) return;
    const thread = DnD.characterThread(APP.game, id);
    if (thread && thread.id !== APP.game.state.activeThreadId) {
      toast(`${ch.name} 不在当前线，无法编辑其角色卡`, 'bad');
      return;
    }
    openModal({
      title: `编辑角色卡 — ${ch.name}`,
      subtitle: 'JSON 直接写入存档。id 不能在这里修改；保存时会补齐缺失字段。',
      size: 'modal-lg',
      body: `<textarea class="textarea mono" id="sheetJson" style="min-height:480px;font-size:12px">${esc(JSON.stringify(ch, null, 2))}</textarea>`,
      footer: `<button class="btn btn-primary" type="button" data-action="sheet-save-json" data-id="${attr(id)}">保存角色卡</button><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="sheet-edit" data-id="${attr(id)}">返回</button><button class="btn btn-ghost" type="button" data-action="modal-close">取消</button>`
    });
  }

  function saveSheetJson(id) {
    const ch = APP.game?.characters[id];
    if (!ch) return;
    const thread = DnD.characterThread(APP.game, id);
    if (thread && thread.id !== APP.game.state.activeThreadId) {
      return toast(`${ch.name} 不在当前线，无法修改其角色卡`, 'bad');
    }
    let parsed;
    try {
      parsed = JSON.parse($('#sheetJson').value);
    } catch (e) {
      return toast(`JSON 无效：${e.message}`, 'bad');
    }
    if (parsed.id && DnD.slugify(parsed.id) !== id) {
      return toast('不能在编辑器中修改角色 id', 'bad');
    }
    const next = DnD.normalizeCharacter({ ...parsed, id });
    APP.game.characters[id] = next;
    if (!APP.game.state.party.includes(id)) APP.game.state.party.push(id);
    if (!APP.game.players[id]) APP.game.players[id] = { controller: 'dm', enabled: false, api: null };
    renderAll();
    saveGameNow().catch((e) => toast(`保存失败：${e.message}`, 'bad'));
    toast('角色卡已保存');
    openSheet(id);
  }


  const SHEET_ACTIONS = new Set(['open-sheet', 'open-inventory', 'inventory-request-equip', 'inventory-request-read', 'sheet-close', 'sheet-edit', 'sheet-save-json', 'sheet-export', 'sheet-active', 'sheet-hp']);

  async function handleSheetAction(action, el, event) {
    switch (action) {
      case 'open-sheet':
        openSheet(el.dataset.id);
        return;
      case 'open-inventory':
        openInventoryModal(el.dataset.id || '');
        return;
      case 'inventory-request-equip':
        requestInventoryEquip(el.dataset.character || '', el.dataset.id || '', el.dataset.mode || 'equip');
        return;
      case 'inventory-request-read':
        requestInventoryRead(el.dataset.character || '', el.dataset.id || '');
        return;
      case 'sheet-close':
        closeModal();
        return;
      case 'sheet-edit':
        openSheetJson(el.dataset.id);
        return;
      case 'sheet-save-json':
        saveSheetJson(el.dataset.id);
        return;
      case 'sheet-export':
        exportCharacterFile(el.dataset.id);
        return;
      case 'sheet-active':
        return toast('角色与控制器在开局时确定，不能中途切换', 'bad');
      case 'sheet-hp': {
        const id = el.dataset.id;
        const amount = DnD.intOr($('#hpAmount')?.value, 0);
        if (!amount) return toast('输入一个数值', 'bad');
        const ch = APP.game?.characters[id];
        if (!ch) return;
        if (el.dataset.mode === 'heal') {
          const res = DnD.applyHeal(ch, Math.abs(amount));
          toast(`${ch.name}: HP ${res.current}/${res.max}`);
        } else {
          const res = DnD.applyDamage(ch, Math.abs(amount));
          toast(`${ch.name}: HP ${res.current}/${res.max}${res.dropped ? ' — 昏迷' : ''}`, res.dropped ? 'bad' : '');
        }
        scheduleSave();
        renderLive();
        openSheet(id);
        return;
      }
    }
  }
