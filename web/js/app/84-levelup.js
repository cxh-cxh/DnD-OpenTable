  /* ------------------------------------------------------------------ */
  /* XP bars, level-up cards and the AI upgrade workshop                */
  /* ------------------------------------------------------------------ */

  APP.pendingLevelUp = APP.pendingLevelUp || null;

  function levelUpRecordById(game, levelUpId) {
    const id = String(levelUpId || '').trim();
    if (!id) return null;
    return (game?.levelUps || []).find((record) => record.id === id && record.status === 'pending') || null;
  }

  function pendingLevelUpRecordFor(game, characterId) {
    const id = String(characterId || '').trim();
    if (!id) return null;
    return (game?.levelUps || [])
      .filter((record) => record.characterId === id && record.status === 'pending')
      .sort((a, b) => DnD.intOr(a.toLevel, 0) - DnD.intOr(b.toLevel, 0))[0] || null;
  }

  function levelUpHpGain(ch, entry) {
    if (entry && entry.hp != null) return DnD.clamp(DnD.intOr(entry.hp, 0), 0, 100);
    const die = DnD.characterHitDie(ch);
    const conMod = DnD.abilityMod(ch?.abilities?.con);
    return Math.max(1, Math.floor(die / 2) + 1 + conMod);
  }

  function levelUpRecordChoices(record) {
    if (Array.isArray(record?.choices) && record.choices.length) return record.choices;
    return Array.isArray(record?.entry?.choices) ? record.entry.choices : [];
  }

  function levelUpChoiceSummary(choice) {
    const label = choice?.label || choice?.id || '选择';
    const options = Array.isArray(choice?.options) ? choice.options.map(String).join(' / ') : '';
    const fallback = choice?.default ? `，默认 ${choice.default}` : '';
    return options ? `${label} — ${options}${fallback}` : label;
  }

  // The DM only receives the tool result string. Include the pending choices
  // and who confirms them so the narration matches the upgrade card.
  function levelUpDeferredMessage(summary, payload, controller) {
    const controlled = controller || APP.game?.players?.[payload?.characterId]?.controller || '';
    const choices = levelUpRecordChoices(payload || {});
    const choiceText = choices.length
      ? `需要选择：${choices.map(levelUpChoiceSummary).join('；')}`
      : '无需选择';
    const needsExpert = choices.some((choice) => choice?.id !== 'subclass');
    const owner = controlled === 'human'
      ? '等待玩家确认'
      : (needsExpert ? '等待角色专家处理' : '等待系统处理');
    return `${summary || '升级卡已创建'} 升级卡已排队（${choiceText}；${owner}）；本回合结束后系统会处理。`;
  }

  // Only the subclass choice maps directly onto a top-level field. If the
  // expert omitted it, fall back to the entry/choice default so an AI upgrade
  // does not silently lose the subclass selected at this level.
  function applyLevelUpChoiceDefaults(entry, choices) {
    if (entry.subclass) return entry;
    const subclassChoice = choices.find((choice) => choice.id === 'subclass');
    if (!subclassChoice) return entry;
    const options = Array.isArray(subclassChoice.options) ? subclassChoice.options : [];
    const fallback = options.includes(subclassChoice.default) ? subclassChoice.default : (options[0] || '');
    if (fallback) entry.subclass = fallback;
    return entry;
  }

  function choiceDefaultValue(choice) {
    const options = Array.isArray(choice?.options) ? choice.options.map((option) => String(option)) : [];
    const preferred = choice?.default == null ? '' : String(choice.default);
    return preferred && options.includes(preferred) ? preferred : '';
  }

  // Resolve every pending choice to its authored default without the character
  // expert. v1 only knows the subclass mapping, so any non-subclass choice must
  // stay pending instead of applying an incomplete (feature/spell-less) entry.
  function resolveLevelUpDefaults(entry, choices) {
    const list = Array.isArray(choices) ? choices : [];
    if (!list.length) return { entry, selected: {} };
    const selected = {};
    for (const choice of list) {
      if (choice?.id !== 'subclass') return null;
      const value = choiceDefaultValue(choice);
      if (!value) return null;
      selected.subclass = value;
    }
    if (selected.subclass) entry.subclass = selected.subclass;
    entry.choices = [];
    return { entry, selected };
  }

  function xpBarHtml(ch, options) {
    const opts = options || {};
    const level = DnD.clamp(DnD.intOr(ch?.level, 1), 1, 20);
    const xp = Math.max(0, DnD.intOr(ch?.xp, 0));
    const next = DnD.nextLevelXp(level);
    const floor = DnD.xpForLevel(level);
    const span = next != null ? Math.max(1, next - floor) : 1;
    const gained = next != null ? Math.max(0, Math.min(span, xp - floor)) : span;
    const pct = next != null ? Math.max(0, Math.min(100, (gained / span) * 100)) : 100;
    const can = DnD.canLevelUp(ch);
    const label = next != null ? `XP ${xp} / ${next}` : `XP ${xp} / MAX`;
    const hint = next != null ? `距 ${level + 1} 级还需 ${Math.max(0, next - xp)} XP` : '已达到等级上限';
    return `
      <div class="xpbar${opts.compact ? ' compact' : ''}${can ? ' can-level' : ''}" title="${attr(label)}">
        <div class="xpbar-track"><div class="xpbar-fill" style="width:${pct.toFixed(1)}%"></div></div>
        <div class="xpbar-meta"><span>${esc(label)}</span>${opts.compact ? '' : `<span>${esc(hint)}</span>`}</div>
      </div>`;
  }

  function levelUpBadgeHtml(game, ch, options) {
    const opts = options || {};
    const extra = opts.compact ? ' compact' : '';
    const pending = pendingLevelUpRecordFor(game, ch?.id);
    if (pending) {
      return `<button class="levelup-badge${extra}" type="button" data-action="open-levelup" data-id="${attr(pending.id)}" title="打开升级卡">可升级 · Lv ${DnD.intOr(pending.toLevel, ch.level + 1)}</button>`;
    }
    if (DnD.canLevelUp(ch)) {
      return `<button class="levelup-badge${extra} waiting" type="button" data-action="levelup-request" data-id="${attr(ch.id)}" title="不会直接创建升级卡；点击填入一条请求给 DM">可升级 · 等待 DM</button>`;
    }
    return '';
  }

  function levelUpRouteHtml(ch) {
    const level = DnD.clamp(DnD.intOr(ch?.level, 1), 1, 20);
    if (level >= 20) return '<div class="levelup-route">已达到 20 级上限。</div>';
    const entry = DnD.progressionEntryFor(ch, level + 1);
    if (!entry) {
      return '<div class="levelup-route missing">角色卡缺少下一级升级路线；请让角色专家补全 progression。</div>';
    }
    const parts = [`HP +${levelUpHpGain(ch, entry)}`];
    if (entry.features?.length) parts.push(`特性 ${entry.features.map((name) => esc(name)).join('、')}`);
    if (entry.asi) {
      const asi = Object.entries(entry.asi)
        .map(([key, value]) => `${esc(DnD.ABILITY_LABELS[key] || key.toUpperCase())} +${DnD.intOr(value, 0)}`)
        .join('、');
      if (asi) parts.push(`属性 ${asi}`);
    }
    if (entry.subclass) parts.push(`子职 ${esc(entry.subclass)}`);
    if (entry.choices?.length) parts.push(`选择 ${entry.choices.map((choice) => esc(choice.label || choice.id)).join('、')}`);
    return `<div class="levelup-route"><span class="levelup-route-label">下一级预览</span>${parts.map((part) => `<span>${part}</span>`).join('')}</div>`;
  }

  function levelUpSpellsLines(entry) {
    const spells = DnD.isPlainObject(entry?.spells) ? entry.spells : {};
    const lines = [];
    if (Array.isArray(spells.cantrips) && spells.cantrips.length) {
      lines.push(`戏法：${spells.cantrips.map((name) => esc(name)).join('、')}`);
    }
    if (Array.isArray(spells.known) && spells.known.length) {
      lines.push(`法术：${spells.known.map((name) => esc(name)).join('、')}`);
    }
    if (DnD.isPlainObject(spells.slots) && Object.keys(spells.slots).length) {
      lines.push(`法术位：${Object.entries(spells.slots).map(([slot, count]) => `${esc(slot)} 环 × ${DnD.intOr(count, 0)}`).join('、')}`);
    }
    return lines.length ? lines.map((line) => `<div>${line}</div>`).join('') : '<div class="faint">无新增法术</div>';
  }

  function levelUpEntryCardHtml(ch, record) {
    const entry = record?.entry || {};
    const choices = levelUpRecordChoices(record);
    const hasSubclassChoice = choices.some((choice) => choice.id === 'subclass');
    const features = Array.isArray(entry.features) ? entry.features : [];
    const asi = DnD.isPlainObject(entry.asi) ? entry.asi : {};
    const asiText = Object.entries(asi).length
      ? Object.entries(asi).map(([key, value]) => `${esc(DnD.ABILITY_LABELS[key] || key.toUpperCase())} +${DnD.intOr(value, 0)}`).join('、')
      : '<span class="faint">无</span>';
    const subclass = entry.subclass
      ? esc(entry.subclass)
      : (hasSubclassChoice ? '<span class="faint">由下方选择决定</span>' : '<span class="faint">无</span>');
    return `
      <div class="levelup-card">
        <div class="levelup-head">
          <div>
            <div class="levelup-name">${esc(ch.name)}</div>
            <div class="levelup-sub">${esc(ch.race)} ${esc(ch.class)} · Lv ${DnD.intOr(record?.fromLevel, ch.level)} → ${DnD.intOr(record?.toLevel, ch.level + 1)}</div>
          </div>
          <div class="levelup-hp">HP +${levelUpHpGain(ch, entry)}</div>
        </div>
        <div class="levelup-grid">
          <section><h4>特性</h4><ul>${features.length ? features.map((name) => `<li>${esc(name)}</li>`).join('') : '<li class="faint">无新增特性</li>'}</ul></section>
          <section><h4>法术</h4>${levelUpSpellsLines(entry)}</section>
          <section><h4>属性提升</h4><div>${asiText}</div></section>
          <section><h4>子职</h4><div>${subclass}</div></section>
        </div>
      </div>`;
  }

  function levelUpChoiceFieldHtml(record, choice) {
    const options = Array.isArray(choice.options) ? choice.options : [];
    const selected = options.includes(choice.default) ? choice.default : (options[0] || '');
    return `
      <fieldset class="levelup-choice" data-choice-id="${attr(choice.id)}">
        <legend>${esc(choice.label || choice.id)}</legend>
        ${options.map((option) => `
          <label class="levelup-option">
            <input type="radio" name="levelup-choice-${attr(record.id)}-${attr(choice.id)}" value="${attr(option)}" ${option === selected ? 'checked' : ''}>
            <span>${esc(option)}</span>
          </label>`).join('')}
      </fieldset>`;
  }

  function openLevelUpModal(levelUpId) {
    const id = String(levelUpId || APP.pendingLevelUp?.levelUpId || '').trim();
    const record = levelUpRecordById(APP.game, id);
    if (!record) {
      openModal({
        title: '角色升级',
        body: `<div class="notice">没有待确认的升级卡。升级必须由 DM 在结算边界调用 <code>character levelup</code> 触发；达到 XP 阈值后，请等待 DM 处理。</div>`,
        footer: `<button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>`
      });
      return;
    }
    const ch = APP.game?.characters?.[record.characterId];
    if (!ch) return toast('找不到升级角色', 'bad');
    const choices = levelUpRecordChoices(record);
    openModal({
      title: `升级 — ${ch.name}`,
      subtitle: `${ch.race} ${ch.class} · Lv ${DnD.intOr(record.fromLevel, ch.level)} → ${DnD.intOr(record.toLevel, ch.level + 1)}`,
      size: 'modal-lg',
      body: `
        ${levelUpEntryCardHtml(ch, record)}
        ${choices.length
          ? `<div class="levelup-choices">${choices.map((choice) => levelUpChoiceFieldHtml(record, choice)).join('')}</div>`
          : '<div class="notice">本次升级没有需要选择的内容；人类角色仍需确认后才会生效。</div>'}
        ${levelUpRouteHtml(ch)}
        <div class="hint">确认后由系统应用升级；取消会把这张升级卡作废。AI 玩家若没有需要选择的内容，会由系统直接结算。</div>
      `,
      footer: `
        <button class="btn btn-primary" type="button" data-action="levelup-confirm" data-id="${attr(record.id)}">确认升级</button>
        <button class="btn" type="button" data-action="levelup-later">稍后</button>
        <span class="spacer"></span>
        <button class="btn btn-ghost" type="button" data-action="levelup-cancel" data-id="${attr(record.id)}">取消</button>
      `
    });
  }

  function readLevelUpChoices(record) {
    const out = {};
    const modal = APP.modals[APP.modals.length - 1];
    if (!modal) return out;
    for (const field of modal.querySelectorAll('.levelup-choice')) {
      const id = field.dataset.choiceId || '';
      const checked = field.querySelector('input[type="radio"]:checked');
      if (id) out[id] = checked?.value || '';
    }
    return out;
  }

  async function resolveSelectedLevelUpEntry(record, ch, selections) {
    const entry = DnD.deepClone(record.entry || {});
    const choices = levelUpRecordChoices(record);
    const subclassChoice = choices.find((choice) => choice.id === 'subclass');
    if (subclassChoice && selections.subclass) entry.subclass = selections.subclass;
    const needsExpert = choices.some((choice) => choice.id !== 'subclass');
    if (needsExpert) {
      // Feed the radio selections into the expert prompt as choice defaults so
      // the expert resolves the remaining options consistently with the UI.
      const promptChoices = choices.map((choice) => ({
        ...choice,
        default: selections[choice.id] && choice.options?.includes(selections[choice.id])
          ? selections[choice.id]
          : choice.default
      }));
      const promptRecord = { ...record, entry: { ...entry, choices: promptChoices } };
      const expertEntry = await resolveLevelUpEntryWithExpert(promptRecord, ch);
      Object.assign(entry, expertEntry);
      if (subclassChoice && selections.subclass) entry.subclass = selections.subclass;
    }
    applyLevelUpChoiceDefaults(entry, choices);
    entry.choices = [];
    return entry;
  }

  async function confirmLevelUp(levelUpId) {
    const record = levelUpRecordById(APP.game, levelUpId);
    if (!record) return toast('这个升级已经处理过了', 'bad');
    const ch = APP.game?.characters?.[record.characterId];
    if (!ch) return toast('找不到升级角色', 'bad');
    const selections = readLevelUpChoices(record);
    let result;
    try {
      const entry = await resolveSelectedLevelUpEntry(record, ch, selections);
      result = DnD.applyLevelUp(APP.game, record.id, entry);
    } catch (e) {
      toast(`升级失败：${DnD.API.friendlyError(e).split('\n')[0]}`, 'bad');
      return;
    }
    if (APP.pendingLevelUp?.levelUpId === record.id) APP.pendingLevelUp = null;
    closeModal();
    renderLive({ forceScroll: true });
    await saveGameNow().catch((e) => toast(`保存失败：${e.message}`, 'bad'));
    toast(result.summary || `${ch.name} 已升级`);
  }

  function cancelLevelUpFromUi(levelUpId) {
    try {
      DnD.cancelLevelUp(APP.game, levelUpId);
    } catch (e) {
      toast(`取消升级失败：${DnD.API.friendlyError(e).split('\n')[0]}`, 'bad');
      return;
    }
    if (APP.pendingLevelUp?.levelUpId === levelUpId) APP.pendingLevelUp = null;
    closeModal();
    renderLive();
    saveGameNow().catch((e) => toast(`保存失败：${e.message}`, 'bad'));
    toast('已取消本次升级');
  }

  function requestLevelUpFromDm(characterId) {
    const ch = APP.game?.characters?.[characterId];
    if (!ch) return toast('找不到这个角色', 'bad');
    prefillComposer(`我达到升级条件了，请在下一个结算边界为 ${ch.name} 处理升级。`);
    toast('已填入升级请求；只有 DM 的 character levelup 会创建升级卡');
  }

  function levelUpToast(record, ch) {
    const root = $('#toastRoot');
    if (!root) return;
    const el = document.createElement('div');
    el.className = 'toast levelup-toast';
    const text = document.createElement('span');
    text.textContent = `${ch?.name || record.characterId} 可以升到 ${DnD.intOr(record.toLevel, 2)} 级`;
    const button = document.createElement('button');
    button.className = 'btn btn-xs btn-primary';
    button.type = 'button';
    button.dataset.action = 'open-levelup';
    button.dataset.id = record.id;
    button.textContent = '查看升级';
    el.append(text, button);
    root.appendChild(el);
    while (root.children.length > 4) root.removeChild(root.firstChild);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(4px)';
      setTimeout(() => el.remove(), 200);
    }, 8000);
  }

  async function runLevelUpRequests(payloads, signal) {
    const game = APP.game;
    if (!game) return [];
    const results = [];
    for (const payload of Array.isArray(payloads) ? payloads : []) {
      if (signal?.aborted) break;
      const id = String(payload?.levelUpId || payload?.id || '').trim();
      const record = levelUpRecordById(game, id);
      if (!record) continue;
      const ch = game.characters?.[record.characterId];
      if (!ch) continue;
      const controller = game.players?.[record.characterId]?.controller || 'dm';

      // Humans always confirm, even when the entry has no choices.
      if (controller === 'human') {
        APP.pendingLevelUp = { ...payload, levelUpId: record.id };
        levelUpToast(record, ch);
        results.push({ levelUpId: record.id, status: 'pending' });
        continue;
      }

      try {
        const choices = levelUpRecordChoices(record);
        const needsExpert = choices.some((choice) => choice.id !== 'subclass');
        let entry = { ...DnD.deepClone(record.entry || {}), choices: [] };
        let expertError = null;
        if (needsExpert) {
          try {
            const expertEntry = await resolveLevelUpEntryWithExpert(record, ch, signal);
            entry = { ...entry, ...expertEntry, choices: [] };
          } catch (err) {
            expertError = err;
          }
        }
        let fallbackNote = '';
        if (expertError) {
          const aborted = signal?.aborted || expertError?.kind === 'aborted' || expertError?.name === 'AbortError';
          if (aborted) throw expertError;
          const fallback = resolveLevelUpDefaults(entry, choices);
          if (!fallback) {
            const friendly = DnD.API.friendlyError(expertError).split('\n')[0];
            throw new Error(`角色专家暂时不可用（${friendly}）；这次升级包含非子职选择，需要角色专家或玩家确认。`);
          }
          entry = fallback.entry;
          fallbackNote = `${ch.name} 的角色专家暂时不可用（${DnD.API.friendlyError(expertError).split('\n')[0]}）；已按默认子职结算本次升级：subclass → ${fallback.selected.subclass}。`;
        }
        applyLevelUpChoiceDefaults(entry, choices);
        entry.choices = [];
        DnD.applyLevelUp(game, record.id, entry);
        if (fallbackNote) {
          DnD.pushChat(game, {
            role: 'system',
            threadId: record.threadId || game.state.activeThreadId || 'main',
            text: fallbackNote,
            meta: { includeInHistory: false, levelUp: true, levelUpId: record.id, retry: false }
          });
        }
        if (APP.pendingLevelUp?.levelUpId === record.id) APP.pendingLevelUp = null;
        results.push({ levelUpId: record.id, status: 'applied' });
      } catch (err) {
        const aborted = signal?.aborted || err?.kind === 'aborted' || err?.name === 'AbortError';
        if (!aborted) {
          const friendly = DnD.API.friendlyError(err);
          DnD.pushChat(game, {
            role: 'system',
            threadId: record.threadId || game.state.activeThreadId || 'main',
            text: `${ch.name} 的升级还需要确认：${friendly}`,
            meta: { includeInHistory: false, levelUp: true, levelUpId: record.id, retry: false }
          });
          results.push({ levelUpId: record.id, status: 'pending', error: friendly });
        } else {
          results.push({ levelUpId: record.id, status: 'pending', error: 'aborted' });
        }
        APP.pendingLevelUp = { levelUpId: record.id, characterId: record.characterId, toLevel: record.toLevel };
      }
    }
    if (results.length) {
      renderLive({ forceScroll: true });
      await saveGameNow().catch((e) => toast(`保存失败：${e.message}`, 'bad'));
    }
    return results;
  }

  const LEVELUP_ACTIONS = new Set(['open-levelup', 'levelup-confirm', 'levelup-cancel', 'levelup-later', 'levelup-request']);

  async function handleLevelupAction(action, el, event) {
    switch (action) {
      case 'open-levelup':
        openLevelUpModal(el.dataset.id || '');
        return;
      case 'levelup-confirm':
        if (el) el.disabled = true;
        try {
          await confirmLevelUp(el.dataset.id || '');
        } finally {
          if (el?.isConnected) el.disabled = false;
        }
        return;
      case 'levelup-cancel':
        cancelLevelUpFromUi(el.dataset.id || '');
        return;
      case 'levelup-later':
        closeModal();
        return;
      case 'levelup-request':
        requestLevelUpFromDm(el.dataset.id || '');
        return;
    }
  }

  // Public name documented in the app interfaces; the dispatcher and the
  // action-ownership test use the LEVELUP -> Levelup convention.
  function handleLevelUpAction(action, el, event) {
    return handleLevelupAction(action, el, event);
  }
