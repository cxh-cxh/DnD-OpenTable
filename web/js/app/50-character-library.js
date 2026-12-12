  /* ------------------------------------------------------------------ */
  /* Character library                                                  */
  /* ------------------------------------------------------------------ */

  const CHARACTER_MODE_CLASS = {
    free: 'badge-human',
    scenario: 'badge-ai',
    manual: 'badge',
    import: 'badge'
  };

  function characterModeLabel(mode) {
    return DnD.Character.MODE_LABELS[mode] || '角色卡';
  }

  function characterOriginLabel(character) {
    const kind = character?.card?.origin?.kind;
    if (kind === 'agent') return '专家创建';
    if (kind === 'import') return '导入';
    if (kind === 'duplicate') return '副本';
    if (kind === 'campaign') return '战役快照';
    return '手填';
  }

  function characterProfile() {
    return DnD.ApiConfig.resolve(APP.settings.assignments.character);
  }

  async function openCharacterScreen(id, options) {
    const opts = options || {};
    closeAllModals();
    closeSidebar();
    APP.scenarioScreenOpen = false;
    $('#scenarioScreen')?.classList.add('hidden');
    if (opts.fromAdaptation) {
      APP.adaptReturn = true;
      $('#adaptScreen')?.classList.add('hidden');
    } else {
      APP.adaptReturn = false;
      APP.adaptScreenOpen = false;
      $('#adaptScreen')?.classList.add('hidden');
    }
    APP.characterScreenOpen = true;
    if (!DnD.Character.info().initialized) await DnD.Character.init();
    const list = DnD.Character.list();
    const wanted = id || APP.characterSelectedId;
    APP.characterSelectedId = list.some((c) => c.id === wanted) ? wanted : (list[0]?.id || '');
    APP.characterCurrent = APP.characterSelectedId ? await DnD.Character.get(APP.characterSelectedId) : null;
    $('#characterScreen')?.classList.remove('hidden');
    renderCharacterScreen();
    const screen = $('#characterScreen');
    if (screen) screen.scrollTop = 0;
  }

  function closeCharacterScreen() {
    APP.characterScreenOpen = false;
    APP.characterCurrent = null;
    $('#characterScreen')?.classList.add('hidden');
    if (APP.adaptReturn) {
      APP.adaptReturn = false;
      openAdaptationScreen({ scenarioId: APP.adaptSelectedScenarioId, keepTeam: true });
      return;
    }
    if (APP.game) renderAll();
    else renderStartScreen();
  }

  async function selectCharacter(id) {
    APP.characterSelectedId = id;
    APP.characterCurrent = id ? await DnD.Character.get(id) : null;
    renderCharacterScreen();
  }

  async function reloadCharacterLibrary(selectId) {
    await DnD.Character.init();
    const list = DnD.Character.list();
    const wanted = selectId || APP.characterSelectedId || list[0]?.id || '';
    APP.characterSelectedId = list.some((c) => c.id === wanted) ? wanted : (list[0]?.id || '');
    APP.characterCurrent = APP.characterSelectedId ? await DnD.Character.get(APP.characterSelectedId) : null;
    renderCharacterScreen();
  }

  function characterListItemsHtml() {
    const all = DnD.Character.list();
    const q = String(APP.characterFilter || '').toLowerCase();
    const filtered = all.filter((c) => {
      if (!q) return true;
      return [
        c.name, c.race, c.class, c.subclass, c.background, c.concept,
        (c.tags || []).join(' '), c.scenarioTitle, c.mode
      ].join(' ').toLowerCase().includes(q);
    });
    if (!filtered.length) {
      return `<div class="empty">${all.length ? '没有匹配的角色卡。' : '角色库还是空的。手填一张，或让角色专家互动创建。'}</div>`;
    }
    const story = filtered.filter((c) => c.mode === 'scenario' || c.scenarioTitle);
    const general = filtered.filter((c) => !(c.mode === 'scenario' || c.scenarioTitle));
    const card = (c) => `
      <button type="button" class="scenario-card ${c.id === APP.characterSelectedId ? 'active' : ''}" data-action="character-select" data-id="${attr(c.id)}">
        <span class="scenario-card-top">
          <span class="scenario-card-title">${esc(c.name)}</span>
          <span class="scenario-card-level">${c.generic ? esc(c.rulesetName || '规则包') : `Lv ${c.level}`}</span>
        </span>
        <span class="scenario-card-sub">${c.generic ? esc(c.rulesetName || '规则包') : esc(`${c.race} ${c.class}${c.subclass ? ` · ${c.subclass}` : ''}`)}${c.concept ? ` · ${esc(c.concept)}` : ''}</span>
        <span class="scenario-card-meta">
          <span class="badge">${esc(c.rulesetName || rulesetName(c.rulesetId))}</span>
          <span class="badge ${CHARACTER_MODE_CLASS[c.mode] || 'badge'}">${esc(characterModeLabel(c.mode))}</span>
          <span class="faint">${esc(c.background || '通用')}</span>
          ${c.scenarioTitle ? `<span class="faint">· ${esc(c.scenarioTitle)}</span>` : ''}
        </span>
      </button>`;
    return `
      ${general.length ? `<div class="scenario-group-title">通用角色</div>${general.map(card).join('')}` : ''}
      ${story.length ? `<div class="scenario-group-title">剧情角色</div>${story.map(card).join('')}` : ''}`;
  }

  function renderCharacterListOnly() {
    const list = $('#characterList');
    if (list) list.innerHTML = characterListItemsHtml();
  }

  function characterSkillRowsHtml(ch) {
    const ruleset = DnD.Ruleset.get(ch.rulesetId) || DnD.Ruleset.default();
    if (ruleset.id !== 'dnd5e') {
      const entries = Object.entries(ch.skills || {}).sort(([a], [b]) => a.localeCompare(b));
      return entries.length
        ? entries.map(([skill, value]) => `<div class="skill-row"><span class="sk-name">${esc(DnD.prettySkill(skill))}</span><span class="sk-bonus">${DnD.intOr(value, 0)}</span></div>`).join('')
        : '<div class="empty">未填写技能数值</div>';
    }
    return DnD.SKILLS.map((skill) => {
      const proficient = (ch.proficiency?.skills || []).includes(skill);
      const expert = (ch.proficiency?.expertise || []).includes(skill);
      const ability = DnD.SKILL_ABILITIES[skill];
      return `<div class="skill-row ${proficient ? 'prof' : ''}"><span class="sk-name">${proficient ? '◆ ' : ''}${esc(DnD.prettySkill(skill))} <span class="faint">(${ability.toUpperCase()})</span>${expert ? ' <span class="tiny">expertise</span>' : ''}</span><span class="sk-bonus">${DnD.signed(DnD.characterSkillBonus(ch, skill))}</span></div>`;
    }).join('');
  }

  function inventoryItemsHtml(items, options) {
    const o = options || {};
    if (!items?.length) return '<li class="faint">背包是空的</li>';
    return items.map((item) => {
      const book = item.bookId
        ? (APP.game?.state?.books || []).find((entry) => entry.id === item.bookId)
        : null;
      const record = book && o.showReading
        ? DnD.readingRecordFor(APP.game, o.characterId, book.id)
        : null;
      const slot = item.slot ? `<span class="inventory-slot">${esc(DnD.ITEM_SLOT_LABELS[item.slot] || item.slot)}</span>` : '';
      const equipped = item.equipped ? '<span class="inventory-equipped">已装备</span>' : '';
      const quantity = (item.quantity || 1) > 1 ? `<span class="inventory-qty">×${item.quantity}</span>` : '';
      const tags = (item.tags || []).filter((tag) => tag !== (DnD.ITEM_SLOT_LABELS[item.slot] || ''));
      const effects = [];
      if (o.showSurvivalEffects) {
        if (item.satiety) effects.push(`饱腹 +${item.satiety}`);
        if (item.energy) effects.push(`精力 +${item.energy}`);
      }
      const updates = item.updates || [];
      const equipBits = [];
      if (item.damage) equipBits.push(`${item.damage}${item.damageType ? ` ${item.damageType}` : ''}`);
      if (item.weaponProperties?.length) equipBits.push(item.weaponProperties.join(', '));
      if (item.range) equipBits.push(item.range);
      const req = item.requirements?.attributes;
      if (req && Object.keys(req).length) {
        equipBits.push(`需求 ${Object.entries(req).map(([key, value]) => `${String(key).toUpperCase()} ${value}`).join('、')}`);
      }
      const itemEffects = (item.effects || []).slice(0, 3).map((effect) => DnD.equipmentEffectSummary(effect));
      if (itemEffects.length) {
        equipBits.push(`效果：${itemEffects.join('，')}`);
        if ((item.effects || []).length > 3) equipBits.push(`另有 ${item.effects.length - 3} 条`);
      }
      const equipment = equipBits.length ? `<div class="inventory-equipment faint">${esc(equipBits.join('；'))}</div>` : '';
      const unmet = item.slot && o.character && !DnD.checkEquipmentRequirements(o.character, item).ok
        ? '<span class="inventory-slot">需求未满足</span>'
        : '';
      const preview = item.description ? DnD.truncate(String(item.description).replace(/\s+/g, ' ').trim(), 90) : '';
      const multilineDescription = /\n/.test(item.description || '');
      const action = o.canRequest && o.characterId && item.slot
        ? `<button class="btn btn-xs ${item.equipped ? '' : 'btn-primary'}" type="button" title="填入输入框，不自动发送" data-action="inventory-request-equip" data-character="${attr(o.characterId)}" data-id="${attr(item.id)}" data-mode="${item.equipped ? 'unequip' : 'equip'}">${item.equipped ? '卸下' : '装备'}</button>`
        : '';
      const canRequestRead = o.canRequest && o.characterId && book && (!record?.completedAt || book.repeatable);
      const readAction = canRequestRead
        ? `<button class="btn btn-xs" type="button" title="只填入输入框，不自动发送" data-action="inventory-request-read" data-character="${attr(o.characterId)}" data-id="${attr(item.id)}">请求阅读</button>`
        : '';
      const bookMeta = book
        ? `<div class="reading-book-meta"><span class="reading-book-tag">书籍</span><span>${esc(book.language || '无语言门槛')}</span><span>${esc(DnD.formatReadingMinutes(book.minutes))}</span>${record?.completedAt ? '<span class="reading-done">已读完</span>' : ''}</div>`
        : '';
      const percent = book && record ? Math.max(0, Math.min(100, Math.round((record.progressMinutes / book.minutes) * 100))) : 0;
      const progress = book && record && (record.progressMinutes > 0 || record.completedAt)
        ? `<div class="reading-progress"><div class="reading-progress-fill" style="width:${percent}%"></div></div><div class="tiny faint">已读 ${esc(DnD.formatReadingMinutes(record.progressMinutes))} / ${esc(DnD.formatReadingMinutes(book.minutes))}${record.completedAt ? ' · 已读完' : ''}</div>`
        : '';
      const resultTags = record?.results?.length
        ? `<div class="reading-result-tags">${record.results.map((tag) => `<span class="reading-result-tag">${esc(tag)}</span>`).join('')}</div>`
        : '';
      const discoveries = record?.completedAt && book
        ? (book.discoveries || []).filter((entry) => entry.text).map((entry) => `
            <div class="inventory-update ${attr(entry.kind || 'other')}">
              <span class="inventory-update-kind">${esc(DnD.UPDATE_KIND_LABELS[entry.kind] || entry.kind || '补充')}</span>
              <span class="inventory-update-text">${esc(entry.label)}：${esc(entry.text)}</span>
            </div>`).join('')
        : '';
      const pending = record?.completedAt && book ? (book.discoveries || []).filter((entry) => !entry.text).length : 0;
      const pendingNote = pending ? `<div class="reading-pending">还有 ${pending} 条信息待整理</div>` : '';
      const possibleEffects = book?.possibleEffects
        ? `<div class="reading-possible"><span class="inventory-desc-label">可能的作用</span>${esc(book.possibleEffects)}</div>`
        : '';
      return `
      <li class="inventory-item ${item.equipped ? 'equipped' : ''} ${book ? 'inventory-book' : ''}">
        <details class="inventory-entry">
          <summary class="inventory-summary">
            <div class="inventory-item-head">
              <span class="inventory-item-icon" aria-hidden="true" data-item-icon="${attr(item.id)}" data-item-character="${attr(o.characterId || '')}">${esc(item.icon || '📦')}</span>
              <b class="inventory-item-name">${esc(item.name)}</b>
              ${quantity}
              ${slot}
              ${equipped}
              ${tags.length ? `<span class="inventory-tags">${tags.map((t) => `<span class="inventory-tag">${esc(t)}</span>`).join('')}</span>` : ''}
              ${unmet}
              ${effects.length ? effects.map((effect) => `<span class="item-effect">${esc(effect)}</span>`).join('') : ''}
              ${updates.length ? `<span class="inventory-updated">${updates.length} 条补充</span>` : ''}
              <span class="inventory-expand"><span class="inventory-chev">▸</span>详情</span>
            </div>
            ${preview ? `<div class="inventory-preview">${esc(preview)}</div>` : ''}
          </summary>
          <div class="inventory-item-body">
            ${bookMeta}
            ${possibleEffects}
            ${equipment}
            ${updates.length && item.description ? '<div class="inventory-desc-label">原始记录</div>' : ''}
            ${item.description ? `<div class="inventory-desc ${multilineDescription ? 'inventory-desc-pre' : ''}">${esc(item.description)}</div>` : '<div class="inventory-desc faint">没有额外描述。</div>'}
            ${progress}
            ${resultTags}
            ${discoveries}
            ${pendingNote}
            ${record?.notes ? `<div class="inventory-desc-label">阅读注记</div><div class="inventory-desc">${esc(record.notes)}</div>` : ''}
            ${updates.length ? `<div class="inventory-updates">
              <div class="inventory-updates-title">补充记录</div>
              ${updates.map((update) => `<div class="inventory-update ${attr(update.kind || 'other')}">
                <span class="inventory-update-kind">${esc(DnD.UPDATE_KIND_LABELS[update.kind] || update.kind || '补充')}</span>
                <span class="inventory-update-text ${/\n/.test(update.text || '') ? 'inventory-desc-pre' : ''}">${esc(update.text)}</span>
              </div>`).join('')}
            </div>` : ''}
            ${action || readAction ? `<div class="inventory-item-actions">${action}${readAction}<span class="tiny faint">由 DM 判断当前状态是否允许</span></div>` : ''}
          </div>
        </details>
      </li>`;
    }).join('');
  }

  function characterAttacksHtml(ch) {
    const profiles = DnD.characterAttackProfiles(ch);
    const hasWeapon = (ch.inventory || []).some((item) => item.slot === 'weapon' && item.equipped);
    const lines = profiles.map((profile) => {
      const bits = [];
      if (profile.damage) bits.push(`${esc(profile.damage)}${profile.damageType ? ` ${esc(profile.damageType)}` : ''}`);
      if (profile.properties?.length) bits.push(esc(profile.properties.join(', ')));
      if (profile.range) bits.push(esc(profile.range));
      const req = profile.requirements?.attributes;
      if (req && Object.keys(req).length) {
        bits.push(`需求 ${esc(Object.entries(req).map(([key, value]) => `${String(key).toUpperCase()} ${value}`).join('、'))}`);
      }
      const effects = (profile.effects || []).slice(0, 3).map((effect) => DnD.equipmentEffectSummary(effect));
      if (effects.length) bits.push(`效果：${esc(effects.join('，'))}`);
      if ((profile.effects || []).length > 3) bits.push(`另有 ${profile.effects.length - 3} 条效果`);
      return `<li><b>${esc(profile.name)}</b>${bits.length ? ` — ${bits.join(' ')}` : ''}</li>`;
    });
    const legacy = Array.isArray(ch.attacks) ? ch.attacks : [];
    if (!hasWeapon && legacy.length) {
      lines.push('<li class="faint">旧攻击 / 天生攻击（兼容）</li>');
      for (const attack of legacy.slice(0, 8)) {
        lines.push(`<li>${esc(attack.name)} — ${DnD.signed(attack.bonus)} to hit, ${esc(attack.damage)}${attack.notes ? ` <span class="faint">(${esc(attack.notes)})</span>` : ''}</li>`);
      }
    }
    return lines.join('') || '<li class="faint">无</li>';
  }

  function characterSheetData(ch, options) {
    const opts = options || {};
    const ruleset = DnD.Ruleset.get(ch.rulesetId) || DnD.Ruleset.default();
    const generic = ruleset.id !== 'dnd5e';
    const hp = generic
      ? (ch.resources?.hp || ch.combat?.hp || { current: 0, max: 0, temp: 0 })
      : ch.combat.hp;
    const pct = hp.max ? Math.max(0, Math.min(100, (hp.current / hp.max) * 100)) : 0;
    const attacks = characterAttacksHtml(ch);
    const spells = [];
    if (!generic) {
      if (ch.spells.ability) spells.push(`施法属性 ${ch.spells.ability.toUpperCase()}`);
      if (ch.spells.saveDC) spells.push(`Save DC ${ch.spells.saveDC}`);
      if (ch.spells.attackBonus) spells.push(`Attack ${DnD.signed(ch.spells.attackBonus)}`);
      if (ch.spells.cantrips?.length) spells.push(`Cantrips: ${ch.spells.cantrips.map(esc).join(', ')}`);
      if (ch.spells.known?.length) spells.push(`Known/Prepared: ${ch.spells.known.map(esc).join(', ')}`);
      if (ch.spells.slots && Object.keys(ch.spells.slots).length) spells.push(`Slots: ${Object.entries(ch.spells.slots).map(([l, n]) => `L${l} ${n}`).join(', ')}`);
    }
    return {
      hp,
      pct,
      attacks,
      spells,
      inventory: ch.inventory || [],
      inventoryHtml: inventoryItemsHtml(ch.inventory, {
        characterId: ch.id,
        character: ch,
        showReading: opts.showReading === true,
        showSurvivalEffects: DnD.survivalEnabled(opts.game)
      }),
      features: (ch.features || []).length ? ch.features.map((f) => `<li>${esc(f)}</li>`).join('') : '<li class="faint">无</li>',
      personality: [ch.personality?.traits, ch.personality?.ideals, ch.personality?.bonds, ch.personality?.flaws].filter(Boolean)
    };
  }

  function characterStatGridHtml(ch, hp) {
    const ruleset = DnD.Ruleset.get(ch.rulesetId) || DnD.Ruleset.default();
    if (ruleset.id !== 'dnd5e') {
      const resources = Object.entries(ch.resources || {}).map(([key, value]) => {
        const label = (ruleset.resources || []).find((entry) => entry.key === key)?.label || key.toUpperCase();
        return `<div class="stat"><div class="stat-label">${esc(label)}</div><div class="stat-value">${DnD.intOr(value.current, 0)}<span class="tiny faint">/${DnD.intOr(value.max, 0)}</span></div><div class="stat-sub">${value.temp ? `+${value.temp} temp` : '&nbsp;'}</div></div>`;
      }).join('');
      return `<div class="sheet-grid">${resources || '<div class="stat"><div class="stat-label">资源</div><div class="stat-value">—</div></div>'}</div>`;
    }
    return `
      <div class="sheet-grid">
        <div class="stat"><div class="stat-label">HP</div><div class="stat-value">${hp.current}<span class="tiny faint">/${hp.max}</span></div><div class="stat-sub">${hp.temp ? `+${hp.temp} temp` : 'no temp'}</div></div>
        <div class="stat"><div class="stat-label">AC</div><div class="stat-value">${ch.combat.ac}</div><div class="stat-sub">先攻 ${DnD.signed(ch.combat.initiative)} · 速度 ${ch.combat.speed}</div></div>
        <div class="stat"><div class="stat-label">被动察觉</div><div class="stat-value">${ch.senses?.passivePerception ?? 10}</div><div class="stat-sub">被动洞悉 ${ch.senses?.passiveInsight ?? 10}</div></div>
        <div class="stat"><div class="stat-label">熟练</div><div class="stat-value">${DnD.signed(ch.proficiency.bonus)}</div><div class="stat-sub">Level ${ch.level} · XP ${ch.xp}</div></div>
      </div>`;
  }

  function characterAbilityGridHtml(ch) {
    const ruleset = DnD.Ruleset.get(ch.rulesetId) || DnD.Ruleset.default();
    if (ruleset.id !== 'dnd5e') {
      return `
        <div class="ability-grid">
          ${(ruleset.attributes || []).map((attr) => `<div class="ability"><div class="ab-label">${esc(attr.label || String(attr.key).toUpperCase())}</div><div class="ab-score">${ch.attributes?.[attr.key] ?? '—'}</div></div>`).join('')}
        </div>`;
    }
    return `
      <div class="ability-grid">
        ${DnD.ABILITY_KEYS.map((k) => `<div class="ability"><div class="ab-label">${DnD.ABILITY_LABELS[k]}</div><div class="ab-score">${ch.abilities[k]}</div><div class="ab-mod">${DnD.signed(DnD.abilityMod(ch.abilities[k]))}</div></div>`).join('')}
      </div>`;
  }

  function characterSheetHtml(ch, options) {
    const opts = options || {};
    const ruleset = DnD.Ruleset.get(ch.rulesetId) || DnD.Ruleset.default();
    const generic = ruleset.id !== 'dnd5e';
    const { hp, pct, attacks, spells, inventoryHtml, features, personality } = characterSheetData(ch, { showReading: false });
    const saves = generic ? '' : DnD.ABILITY_KEYS.map((k) => {
      const proficient = (ch.proficiency.saves || []).includes(k);
      return `<div class="skill-row ${proficient ? 'prof' : ''}"><span class="sk-name">${proficient ? '◆ ' : ''}${DnD.ABILITY_LABELS[k]} 豁免</span><span class="sk-bonus">${DnD.signed(DnD.characterSaveBonus(ch, k))}</span></div>`;
    }).join('');
    return `
      ${characterStatGridHtml(ch, hp)}
      <div class="hpbar character-hpbar"><div class="hpbar-fill ${hpClass(hp.current, hp.max)}" style="width:${pct}%"></div></div>
      ${characterAbilityGridHtml(ch)}
      <div class="sheet-section">
        <h3>${generic ? '技能' : '豁免与技能'}</h3>
        <div class="character-two-col">
          ${generic ? '' : `<div class="skill-list">${saves}</div>`}
          <div class="skill-list">${generic ? characterSkillRowsHtml(ch) : (opts.compact ? DnD.SKILLS.filter((s) => (ch.proficiency.skills || []).includes(s)).map((s) => `<div class="skill-row prof"><span class="sk-name">◆ ${esc(DnD.prettySkill(s))}</span><span class="sk-bonus">${DnD.signed(DnD.characterSkillBonus(ch, s))}</span></div>`).join('') || '<div class="empty">未选择技能熟练</div>' : characterSkillRowsHtml(ch))}</div>
        </div>
      </div>
      <div class="sheet-section"><h3>攻击与常用动作</h3><ul class="sheet-list">${attacks}</ul></div>
      ${generic ? '' : `<div class="sheet-section"><h3>法术</h3><div class="sheet-notes">${spells.length ? spells.join(' · ') : '无'}</div></div>`}
      <div class="sheet-section"><h3>特性</h3><ul class="sheet-list">${features}</ul></div>
      <div class="sheet-section"><h3>背包</h3><ul class="sheet-list inventory-sheet-list">${inventoryHtml}</ul></div>
      <div class="sheet-section"><h3>性格</h3><div class="sheet-notes">${personality.length ? personality.map(esc).join('<br>') : '—'}</div></div>
      ${ch.notes ? `<div class="sheet-section"><h3>笔记</h3><div class="sheet-notes">${esc(ch.notes)}</div></div>` : ''}
    `;
  }

  function characterPreviewHtml(character, options) {
    const opts = options || {};
    const readOnly = opts.readOnly === true;
    if (!character) {
      return `
        <div class="scenario-empty">
          <div class="scenario-empty-mark">👤</div>
          <h2>还没有角色卡</h2>
          <p class="muted">角色卡独立于剧本，保存在本地；任何一张卡都可以加入任何剧本。先手填一张，或让角色专家通过对话创建。</p>
          <div class="form-actions">
            <button class="btn btn-primary" type="button" data-action="character-free">自由模式创建</button>
            <button class="btn" type="button" data-action="character-story">剧情模式创建</button>
            <button class="btn" type="button" data-action="character-manual">手填角色卡</button>
            <button class="btn btn-ghost" type="button" data-action="character-import">导入 JSON</button>
          </div>
        </div>`;
    }
    const c = DnD.Character.normalize(character);
    const meta = c.card;
    const ruleset = DnD.Ruleset.get(c.rulesetId) || DnD.Ruleset.default();
    const generic = ruleset.id !== 'dnd5e';
    const joinAction = rosterLocked()
      ? '<span class="hint">角色与控制器在开局时已经确定；局内不能把角色加入当前战役。</span>'
      : `<button class="btn btn-primary" type="button" data-action="character-use" data-id="${attr(c.id)}">加入战役</button>`;
    return `
      <div class="scenario-preview-head">
        <div>
          <div class="badge-row">
            <span class="badge">${esc(ruleset.name)}</span>
            <span class="badge ${CHARACTER_MODE_CLASS[meta.mode] || 'badge'}">${esc(characterModeLabel(meta.mode))}</span>
            ${generic ? '' : `<span class="badge">Lv ${c.level}</span>`}
            <span class="badge">${esc(characterOriginLabel(c))}</span>
            ${meta.scenarioTitle ? `<span class="badge">${esc(meta.scenarioTitle)}</span>` : ''}
          </div>
          <h2 class="scenario-title">${esc(c.name)}</h2>
          <div class="scenario-subtitle">${generic ? esc(ruleset.name) : `${esc(c.race)} ${esc(c.class)}`}${c.subclass ? ` · ${esc(c.subclass)}` : ''}${c.background ? ` · ${esc(c.background)}` : ''}${c.alignment ? ` · ${esc(c.alignment)}` : ''}</div>
          <div class="scenario-tags">${(meta.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
        </div>
        ${opts.actions === false ? '' : `<div class="scenario-actions">
          ${joinAction}
          <button class="btn" type="button" data-action="character-refine" data-id="${attr(c.id)}">让 agent 调整</button>
          <button class="btn" type="button" data-action="character-edit" data-id="${attr(c.id)}">编辑角色卡</button>
          <button class="btn" type="button" data-action="character-review" data-id="${attr(c.id)}">专家校验</button>
          <button class="btn" type="button" data-action="character-export" data-id="${attr(c.id)}">导出 JSON</button>
          <button class="btn" type="button" data-action="character-duplicate" data-id="${attr(c.id)}">复制</button>
          <button class="btn btn-danger" type="button" data-action="character-delete" data-id="${attr(c.id)}" ${readOnly ? 'disabled' : ''}>删除</button>
        </div>`}
      </div>
      ${meta.concept ? `<div class="scenario-premise">${DnD.renderMarkdown(meta.concept)}</div>` : ''}
      <div class="scenario-meta-grid">
        ${generic
          ? `<div><span>规则包 / 属性</span><b>${esc(ruleset.name)} · ${(ruleset.attributes || []).map((attr) => `${esc(attr.label || String(attr.key).toUpperCase())} ${c.attributes?.[attr.key] ?? '—'}`).join(' / ')}</b></div>
             <div><span>资源</span><b>${Object.entries(c.resources || {}).map(([key, value]) => `${esc((ruleset.resources || []).find((entry) => entry.key === key)?.label || key.toUpperCase())} ${DnD.intOr(value.current, 0)}/${DnD.intOr(value.max, 0)}`).join(' · ') || '—'}</b></div>
             <div><span>技能数值</span><b>${Object.entries(c.skills || {}).map(([key, value]) => `${esc(DnD.prettySkill(key))} ${DnD.intOr(value, 0)}`).join('、') || '—'}</b></div>`
          : `<div><span>种族 / 职业</span><b>${esc(c.race)} · ${esc(c.class)} ${c.level}</b></div>
             <div><span>背景 / 阵营</span><b>${esc(c.background || '通用')}${c.alignment ? ` · ${esc(c.alignment)}` : ''}</b></div>
             <div><span>HP / AC</span><b>${c.combat.hp.current}/${c.combat.hp.max} · AC ${c.combat.ac}</b></div>
             <div><span>技能熟练</span><b>${(c.proficiency.skills || []).map((s) => esc(DnD.prettySkill(s))).join('、') || '—'}</b></div>`}
        <div><span>剧情来源</span><b>${esc(meta.scenarioTitle || '通用 / 无剧本绑定')}</b></div>
        <div><span>更新时间</span><b>${esc(DnD.formatDate(c.updatedAt))}</b></div>
      </div>
      <div class="character-sheet">${characterSheetHtml(c)}</div>
      <div class="scenario-use-note">这张角色卡不绑定剧本或战役。加入战役时会复制一份完整角色；之后升级、受伤和剧情经历只影响战役里的副本，不会改坏角色库原卡。</div>`;
  }

  function characterAgentCardHtml() {
    return agentCardHtml({
      binding: APP.settings.assignments.character,
      ready: characterReady(),
      title: '角色专家 agent',
      apiAction: 'character-open-api',
      actions: `
        <button class="btn btn-sm" type="button" data-action="character-free">自由模式</button>
        <button class="btn btn-sm" type="button" data-action="character-story">剧情模式</button>
        <button class="btn btn-sm" type="button" data-action="character-manual">手填</button>`,
      hint: '专家只写角色卡，不写剧本秘密，也看不到 API 配置或密钥。'
    });
  }

  function characterDraftName() {
    return APP.characterDraft?.name || APP.characterSession?.draft?.name || APP.characterSession?.preferences?.name || '未命名角色';
  }

  function characterDraftBannerHtml() {
    if (!APP.characterDraft && !APP.characterSession) return '';
    const name = characterDraftName();
    const label = APP.characterDraft ? '未保存的角色草稿' : '未完成的角色创建';
    return `
      <div class="notice scenario-draft-banner">
        <b>${label}</b>《${esc(name)}》
        <span class="spacer"></span>
        <button class="btn btn-xs" type="button" data-action="character-resume-draft">继续修改</button>
        <button class="btn btn-xs btn-ghost" type="button" data-action="character-discard-draft">丢弃</button>
      </div>`;
  }

  function renderCharacterScreen() {
    const screen = $('#characterScreen');
    if (!screen || !APP.characterScreenOpen) return;
    const info = DnD.Character.info();
    const list = DnD.Character.list();
    if (!APP.characterCurrent || APP.characterCurrent.id !== APP.characterSelectedId) {
      APP.characterCurrent = null;
    }
    screen.innerHTML = `
      <div class="scenario-shell">
        <header class="scenario-topbar">
          <button class="btn btn-ghost" type="button" data-action="character-back">← 返回</button>
          <div class="api-brand">
            <div class="brand-mark">👤</div>
            <div>
              <h1>角色库</h1>
              <div class="api-sub">独立角色卡，可用于任何剧本；不绑定战役或控制者</div>
            </div>
          </div>
          <span class="spacer"></span>
          <span class="badge">${list.length} 张角色卡</span>
          <button class="btn" type="button" data-action="character-free">✦ 自由模式</button>
          <button class="btn" type="button" data-action="character-story">📜 剧情模式</button>
          <button class="btn btn-ghost" type="button" data-action="character-manual">📝 手填</button>
          <button class="btn btn-ghost" type="button" data-action="character-import">导入 JSON</button>
          <button class="btn btn-ghost" type="button" data-action="character-export-all">导出全部</button>
          ${info.fileMode ? `<button class="btn btn-ghost" type="button" data-action="character-refresh">⟳ 刷新文件库</button>` : ''}
        </header>
        <div class="scenario-layout">
          <aside class="scenario-side">
            ${characterAgentCardHtml()}
            <input class="input" id="characterFilter" placeholder="过滤角色…" value="${attr(APP.characterFilter || '')}" autocomplete="off">
            <div class="scenario-list" id="characterList">${characterListItemsHtml()}</div>
            ${libraryStorageHtml(info)}
          </aside>
          <main class="scenario-main">${characterDraftBannerHtml()}${characterPreviewHtml(APP.characterCurrent, { readOnly: info.readOnly })}</main>
        </div>
      </div>`;
  }

  /* ------------------------------------------------------------------ */
  /* Character library actions                                          */
  /* ------------------------------------------------------------------ */

  async function exportCharacterLibrary() {
    if (!DnD.Character.list().length) return toast('角色库是空的', 'bad');
    download(`dnd-open-characters-${dateStamp()}.json`, DnD.ApiConfig.redact(DnD.Character.exportLibrary()));
    toast('角色库已导出');
  }

  async function exportCharacterFileToLibrary(id) {
    const card = await DnD.Character.get(id || APP.characterSelectedId);
    if (!card) return toast('找不到这张角色卡', 'bad');
    download(`character-${safeFilename(card.id)}.json`, DnD.ApiConfig.redact(DnD.Character.exportJson(card)));
    toast('角色卡已导出');
  }

  function triggerCharacterLibraryImport() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.multiple = true;
    input.addEventListener('change', async () => {
      const files = Array.from(input.files || []);
      input.remove();
      if (!files.length) return;
      let added = 0;
      const errors = [];
      for (const file of files) {
        try {
          const items = DnD.Character.importJson(await file.text());
          for (const item of items) {
            await DnD.Character.save(item, { asNew: true });
            added++;
          }
        } catch (e) {
          errors.push(`${file.name}: ${e.message}`);
        }
      }
      if (added) {
        await reloadCharacterLibrary();
        toast(`已导入 ${added} 张角色卡`);
      }
      if (errors.length) toast(errors.join('\n'), 'bad');
    });
    document.body.appendChild(input);
    input.click();
  }

  async function duplicateCharacterLibrary(id) {
    try {
      const copy = await DnD.Character.duplicate(id);
      await reloadCharacterLibrary(copy.id);
      toast(`已复制《${copy.name}》`);
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  async function deleteCharacterLibrary(id) {
    const card = await DnD.Character.get(id);
    if (!card) return;
    if (!confirm(`从角色库删除《${card.name}》？已经加入战役的副本不受影响。`)) return;
    try {
      await DnD.Character.remove(id);
      await reloadCharacterLibrary();
      toast('角色卡已删除');
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  function characterPickRowHtml(c, options) {
    const o = options || {};
    return `
      <button class="character-pick-row" type="button" data-action="${attr(o.action)}" data-id="${attr(c.id)}" ${o.disabled ? 'disabled' : ''}>
        <span class="avatar">${esc(initials(c.name))}</span>
        <span class="character-pick-main">
          <b>${esc(c.name)}</b>
          <span>${c.generic ? `${esc(c.rulesetName || '规则包')} · ${esc(c.background || '通用')}${o.showHp ? ` · HP ${c.hp.max}` : ''}` : `${esc(c.rulesetName || rulesetName(c.rulesetId))} · ${esc(c.race)} ${esc(c.class)} ${c.level} · ${esc(c.background || '通用')}${o.showHp ? ` · HP ${c.hp.max}` : ''} · AC ${c.ac}`}</span>
          <span class="faint">${esc(characterModeLabel(c.mode))}${c.scenarioTitle ? ` · ${esc(c.scenarioTitle)}` : ''}${c.concept ? ` · ${esc(c.concept)}` : ''}</span>
        </span>
        <span class="badge">${esc(o.badge || '加入')}</span>
      </button>`;
  }

  function openCharacterPicker(options) {
    const opts = options || {};
    if (!APP.game) return toast('先打开一个战役', 'bad');
    if (!DnD.Character.list().length) {
      openModal({
        title: '从角色库选择',
        body: `<div class="empty">角色库还是空的。先用角色专家创建或手填一张。</div>`,
        footer: `<button class="btn btn-primary" type="button" data-action="character-add-expert">让专家创建</button><button class="btn" type="button" data-action="character-add-manual">手填</button><button class="btn btn-ghost" type="button" data-action="modal-close">关闭</button>`
      });
      return;
    }
    const rows = DnD.Character.list().map((c) => characterPickRowHtml(c, {
      action: 'character-pick',
      showHp: true
    })).join('');
    openModal({
      title: '从角色库加入',
      subtitle: '加入的是副本；之后在战役里的变化不会改坏角色库原卡。',
      size: 'modal-lg',
      body: `
        <div class="field">
          <label>控制者</label>
          <select class="select" id="characterPickController">
            <option value="human">人类玩家（你）</option>
            <option value="ai">AI 玩家（subagent）</option>
            <option value="dm">DM 同伴</option>
          </select>
        </div>
        <div class="character-pick-list">${rows}</div>
      `,
      footer: `<button class="btn btn-ghost" type="button" data-action="modal-close">取消</button>`
    });
  }

  async function addCharacterFromLibrary(id) {
    const controller = $('#characterPickController')?.value || 'human';
    const card = await DnD.Character.get(id);
    if (!card) return toast('找不到这张角色卡', 'bad');
    await addCardToCurrentCampaign(card, controller);
  }

  async function addCardToCurrentCampaign(card, controller) {
    if (!APP.game) return toast('先打开一个战役', 'bad');
    if (rosterLocked()) return toast('角色与控制器在开局时确定，不能在局内加入新角色', 'bad');
    const problem = DnD.Adapt.progressionProblem(card);
    if (problem) return toast(problem, 'bad');
    if (controller === 'human' && DnD.activeHumans(APP.game).length) {
      return toast('当前战役已经有玩家角色；新角色只能设为 AI 或 DM 同伴', 'bad');
    }
    if (APP.busy) return toast('先等当前回合结束', 'bad');
    const character = DnD.Character.attachToGame(APP.game, card, { controller });
    DnD.ensureThreads(APP.game);
    await saveGameNow();
    closeAllModals();
    renderAll();
    toast(`已把《${character.name}》加入当前战役`);
    openSheet(character.id);
  }

  function openCharacterJoinModal(id) {
    const card = APP.characterCurrent?.id === id ? APP.characterCurrent : null;
    if (!card) return;
    const currentKey = APP.game ? saveKeyFor(APP.game) : '';
    const games = APP.games.filter((g) => saveKeyFor(g) !== currentKey).slice(0, 6);
    const canJoinCurrent = !!APP.game && !rosterLocked();
    const hasTargets = canJoinCurrent || games.length > 0;
    const gameRows = games.map((g) => `
      <button class="character-pick-row" type="button" data-action="character-join-game" data-id="${attr(card.id)}" data-game-id="${attr(saveKeyFor(g))}">
        <span class="avatar">${esc(initials(g.title))}</span>
        <span class="character-pick-main"><b>${esc(g.title)}</b><span>${esc(g.state.world.currentLocation)} · ${g.state.party.length} 名角色</span></span>
        <span class="badge">载入并加入</span>
      </button>`).join('');
    openModal({
      title: `把《${card.name}》加入战役`,
      subtitle: '角色卡不绑定剧本；加入时会复制一份完整角色。',
      size: 'modal-lg',
      body: `
        <div class="field">
          <label>控制者</label>
          <select class="select" id="characterJoinController">
            <option value="human">人类玩家（你）</option>
            <option value="ai">AI 玩家（subagent）</option>
            <option value="dm">DM 同伴</option>
          </select>
        </div>
        ${canJoinCurrent ? `<button class="character-choice" type="button" data-action="character-join-current" data-id="${attr(card.id)}"><b>加入当前战役《${esc(APP.game.title)}》</b><span>${esc(APP.game.state.world.currentLocation)} · ${APP.game.state.party.length} 名角色</span></button>` : ''}
        ${gameRows ? `<div class="section-title mt-16">其他存档</div>${gameRows}` : ''}
        ${hasTargets ? '' : '<div class="empty">还没有可加入的战役。先用「开始新战役」创建一场。</div>'}
      `,
      footer: `<button class="btn" type="button" data-action="open-adapt">🧭 开始新战役</button><span class="spacer"></span><button class="btn btn-ghost" type="button" data-action="modal-close">取消</button>`
    });
  }

  async function joinCharacterToCurrentCampaign(id) {
    const controller = $('#characterJoinController')?.value || 'human';
    const card = await DnD.Character.get(id);
    if (!card) return toast('找不到这张角色卡', 'bad');
    await addCardToCurrentCampaign(card, controller);
  }

  async function joinCharacterToOtherGame(cardId, gameKey) {
    const controller = $('#characterJoinController')?.value || 'human';
    const card = await DnD.Character.get(cardId);
    if (!card) return toast('找不到这张角色卡', 'bad');
    if (APP.game) {
      try {
        await saveGameNow();
      } catch (e) {
        return toast(`当前战役保存失败：${e.message}`, 'bad');
      }
    }
    const ok = await loadGameByKey(gameKey);
    if (!ok) return;
    await addCardToCurrentCampaign(card, controller);
  }

  async function saveCampaignCharacterToLibrary(id) {
    const ch = APP.game?.characters[id];
    if (!ch) return;
    const scenario = APP.game.scenario;
    const card = DnD.Character.fromCharacter(ch, {
      mode: scenario ? 'scenario' : 'free',
      concept: scenario ? `为《${scenario.title}》创建的角色（角色卡仍可用于其他剧本）。` : '通用角色。',
      scenarioId: scenario?.id || '',
      scenarioTitle: scenario?.title || '',
      scenarioLevel: scenario?.level ? `${scenario.level.min}–${scenario.level.max}` : '',
      originKind: 'campaign',
      notes: '从战役角色卡保存到角色库。'
    });
    try {
      const existing = await DnD.Character.get(card.id);
      const saved = await DnD.Character.save(card, { asNew: false });
      if (!APP.characterScreenOpen) await openCharacterScreen(saved.id);
      else await reloadCharacterLibrary(saved.id);
      toast(existing ? `已更新角色库《${saved.name}》` : `已保存《${saved.name}》到角色库`);
    } catch (e) {
      toast(`保存到角色库失败：${e.message}`, 'bad');
    }
  }

