  /* ------------------------------------------------------------------ */
  /* Character form                                                     */
  /* ------------------------------------------------------------------ */

  function openCharacterForm(character, options) {
    if (!APP.game && options?.after === 'campaign') return toast('先打开一个战役', 'bad');
    const readOnly = DnD.Character.info().readOnly;
    APP.characterAfterGenerate = ['campaign', 'adaptation'].includes(options?.after) ? options.after : '';
    const original = character ? DnD.Character.normalize(character) : null;
    const formRulesetId = original?.rulesetId
      || options?.scenario?.rulesetId
      || APP.game?.rulesetId
      || APP.game?.scenario?.rulesetId
      || 'dnd5e';
    APP.characterFormRulesetId = formRulesetId;
    const c = original || DnD.Character.normalize({
      name: '',
      rulesetId: formRulesetId,
      race: formRulesetId === 'dnd5e' ? 'Human' : '',
      class: formRulesetId === 'dnd5e' ? 'Fighter' : '',
      level: 1,
      background: '通用',
      abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
      combat: { ac: 16, speed: 30 },
      card: { mode: 'manual' }
    });
    APP.characterEditingId = original?.id || '';
    APP.characterFormOriginal = original;
    APP.characterFormAfter = options?.after || '';
    APP.characterFormMeta = original?.card || {
      mode: options?.mode || 'manual',
      scenarioId: options?.scenario?.id || '',
      scenarioTitle: options?.scenario?.title || '',
      scenarioLevel: options?.scenario?.level ? `${options.scenario.level.min}–${options.scenario.level.max}` : '',
      origin: { kind: 'manual' }
    };
    APP.characterFormCreatedAt = original?.createdAt || '';
    const ruleset = DnD.Ruleset.get(c.rulesetId) || DnD.Ruleset.default();
    const generic = ruleset.id !== 'dnd5e';
    const attacks = (c.attacks || []).map((a) => [a.name, DnD.signed(a.bonus), a.damage, a.notes].filter(Boolean).join(' | ')).join('\n');
    const slots = Object.entries(c.spells?.slots || {}).map(([l, n]) => `${l}:${n}`).join(', ');
    const check = (list, value) => (Array.isArray(list) ? list : []).includes(value);
    const classOptions = Object.keys(DnD.CLASS_HIT_DICE).map((name) => `<option>${name[0].toUpperCase() + name.slice(1)}</option>`).join('');
    const skillChecks = DnD.SKILLS.map((skill) => `
      <label class="checkbox character-check"><input type="checkbox" name="skill_${attr(skill)}" ${check(c.proficiency.skills, skill) ? 'checked' : ''}> ${esc(DnD.prettySkill(skill))} <span class="faint">(${esc(DnD.SKILL_ABILITIES[skill].toUpperCase())})</span></label>`).join('');
    const saveChecks = DnD.ABILITY_KEYS.map((k) => `
      <label class="checkbox character-check"><input type="checkbox" name="save_${k}" ${check(c.proficiency.saves, k) ? 'checked' : ''}> ${DnD.ABILITY_LABELS[k]} 豁免</label>`).join('');
    openModal({
      title: original ? `编辑角色卡 — ${original.name}` : '手填角色卡',
      subtitle: '角色卡独立保存；加入战役时会复制一份，库里原卡不被战役改动。',
      size: 'modal-xl',
      body: `
        <form id="characterForm">
          <div class="notice">可以直接填完整张卡；保存前会做格式校验，也可以点“让角色专家校验”自动修正。自由模式背景建议填“通用”。保存时会为没有升级路线的角色生成基础路线（仅 HP/熟练）；特性、法术和子职请让角色专家补全。</div>
          <div id="characterFormProblems"></div>
          <div class="section-title">基本信息</div>
          <div class="form-grid">
            <div class="field"><label>名字 *</label><input class="input" name="name" value="${attr(c.name === '未命名角色' ? '' : c.name)}" required autocomplete="off"></div>
            <div class="field"><label>种族 *</label><input class="input" name="race" value="${attr(c.race === 'Human' && !original ? 'Human' : c.race)}" list="characterRaceList" autocomplete="off"><datalist id="characterRaceList"><option>Human</option><option>Elf</option><option>Dwarf</option><option>Halfling</option><option>Half-Elf</option><option>Half-Orc</option><option>Tiefling</option><option>Dragonborn</option><option>Gnome</option><option>Goliath</option><option>Aasimar</option></datalist></div>
            <div class="field"><label>职业 *</label><input class="input" name="class" value="${attr(c.class)}" list="characterClassList" autocomplete="off"><datalist id="characterClassList">${classOptions}</datalist></div>
            <div class="field"><label>子职业</label><input class="input" name="subclass" value="${attr(c.subclass)}" autocomplete="off"></div>
            <div class="field"><label>等级 *</label><input class="input" type="number" name="level" min="1" max="20" value="${attr(c.level)}"></div>
            <div class="field"><label>背景</label><input class="input" name="background" value="${attr(c.background || '通用')}" list="characterBackgroundList" autocomplete="off"><datalist id="characterBackgroundList"><option>通用</option><option>Acolyte</option><option>Criminal</option><option>Folk Hero</option><option>Noble</option><option>Sage</option><option>Soldier</option><option>Urchin</option><option>Outlander</option></datalist></div>
            <div class="field"><label>阵营</label><input class="input" name="alignment" value="${attr(c.alignment)}" placeholder="例如 Neutral Good" autocomplete="off"></div>
            <div class="field"><label>XP</label><input class="input" type="number" name="xp" min="0" value="${attr(c.xp || 0)}"></div>
            <div class="field span-2"><label>一句话概念</label><input class="input" name="concept" value="${attr(APP.characterFormMeta.concept || '')}" placeholder="例如：想找一份安静工作的老兵，但麻烦总会找上他。" autocomplete="off"></div>
            <div class="field span-2"><label>标签（逗号分隔）</label><input class="input" name="tags" value="${attr((APP.characterFormMeta.tags || []).join(', '))}" placeholder="frontline, veteran, noble" autocomplete="off"></div>
          </div>
          <div class="section-title">属性与战斗</div>
          <div class="form-grid">
            ${generic ? '' : DnD.ABILITY_KEYS.map((k) => `<div class="field"><label>${DnD.ABILITY_LABELS[k]} (${DnD.ABILITY_ZH[k]})</label><input class="input" type="number" name="ab_${k}" min="1" max="30" value="${attr(c.abilities[k])}"></div>`).join('')}
            <div class="field"><label>AC</label><input class="input" type="number" name="ac" min="1" max="40" value="${attr(c.combat.ac)}"></div>
            <div class="field"><label>速度</label><input class="input" type="number" name="speed" min="0" max="200" value="${attr(c.combat.speed)}"></div>
            ${generic ? '' : `<div class="field"><label>HP 上限（留空自动计算）</label><input class="input" type="number" name="hpMax" min="1" value="${attr(original ? c.combat.hp.max : '')}" placeholder="自动"></div>`}
          </div>
          ${generic ? `<details class="character-form-section" open>
            <summary>规则包数据 — ${esc(ruleset.name)}</summary>
            <div class="form-grid">
              <div class="field span-2"><label>属性 attributes（JSON）</label><textarea class="textarea mono" name="attributesJson" rows="4">${esc(JSON.stringify(c.attributes || {}, null, 2))}</textarea></div>
              <div class="field span-2"><label>资源 resources（JSON）</label><textarea class="textarea mono" name="resourcesJson" rows="4">${esc(JSON.stringify(c.resources || {}, null, 2))}</textarea></div>
              <div class="field span-2"><label>技能 skills（JSON）</label><textarea class="textarea mono" name="skillsJson" rows="4">${esc(JSON.stringify(c.skills || {}, null, 2))}</textarea></div>
            </div>
            <div class="hint">规则包使用上方 JSON；5e 的六项属性/豁免/法术字段只作为兼容层。</div>
          </details>` : ''}
          ${generic ? '' : `<details class="character-form-section">
            <summary>豁免熟练</summary>
            <div class="character-check-grid">${saveChecks}</div>
          </details>
          <details class="character-form-section" open>
            <summary>技能熟练</summary>
            <div class="character-check-grid">${skillChecks}</div>
          </details>`}
          <details class="character-form-section" open>
            <summary>攻击、装备与特性</summary>
            <div class="form-grid">
              <div class="field span-2"><label>攻击（每行：名称 | 命中加值 | 伤害 | 备注）</label><textarea class="textarea mono" name="attacks" rows="4" placeholder="Longsword | +5 | 1d8+3 slashing | 单手">${esc(attacks)}</textarea></div>
              <div class="field span-2"><label>背包（每行：数量× 名字 | 词条（逗号分隔，可留空） | 简短描述）</label><textarea class="textarea mono" name="inventory" rows="5" placeholder="Longsword | 武器, 近战 | 1d8+3 挥砍&#10;2× Potion of Healing | 消耗品, 治疗 | 恢复 2d4+2 HP&#10;20× 箭 | 弹药 | 一捆箭&#10;Elara 的便条 | 信息 | “地窖第三块砖后。”">${esc(inventoryToLines(c.inventory))}</textarea><div class="hint">数量前缀可写 <code>2× 药水</code> 或 <code>2x 药水</code>；不带数量默认 1。同名、同词条、同描述的消耗品/弹药会自动堆叠，装备和书籍不自动堆叠。描述保持 1–2 句；信息物品必须自包含。多行地图用 \n 表示换行。带「武器/护甲/盾牌/饰品」词条或明显装备名的物品会自动标记为可装备；游戏中装备/卸下需要 DM 确认。</div></div>
              <div class="field span-2"><label>特性（每行一条）</label><textarea class="textarea" name="features" rows="5" placeholder="Second Wind&#10;Action Surge">${esc((c.features || []).join('\n'))}</textarea></div>
            </div>
          </details>
          ${generic ? '' : `<details class="character-form-section">
            <summary>法术</summary>
            <div class="form-grid">
              <div class="field"><label>施法属性</label><select class="select" name="spellAbility"><option value="">无</option>${DnD.ABILITY_KEYS.map((k) => `<option value="${k}" ${c.spells.ability === k ? 'selected' : ''}>${DnD.ABILITY_LABELS[k]} ${DnD.ABILITY_ZH[k]}</option>`).join('')}</select></div>
              <div class="field"><label>法术位（例如 1:2, 2:1）</label><input class="input" name="spellSlots" value="${attr(slots)}" autocomplete="off"></div>
              <div class="field span-2"><label>戏法（逗号分隔）</label><input class="input" name="cantrips" value="${attr((c.spells.cantrips || []).join(', '))}" autocomplete="off"></div>
              <div class="field span-2"><label>已知/准备法术（逗号分隔）</label><input class="input" name="knownSpells" value="${attr((c.spells.known || []).join(', '))}" autocomplete="off"></div>
            </div>
          </details>`}
          <details class="character-form-section">
            <summary>性格与笔记</summary>
            <div class="form-grid">
              <div class="field"><label>特质</label><textarea class="textarea" name="traits" rows="2">${esc(c.personality.traits)}</textarea></div>
              <div class="field"><label>理想</label><textarea class="textarea" name="ideals" rows="2">${esc(c.personality.ideals)}</textarea></div>
              <div class="field"><label>羁绊</label><textarea class="textarea" name="bonds" rows="2">${esc(c.personality.bonds)}</textarea></div>
              <div class="field"><label>缺陷</label><textarea class="textarea" name="flaws" rows="2">${esc(c.personality.flaws)}</textarea></div>
              <div class="field span-2"><label>外观、习惯与剧情钩子</label><textarea class="textarea" name="notes" rows="4">${esc(c.notes)}</textarea></div>
            </div>
          </details>
        </form>
      `,
      footer: `
        <button class="btn btn-primary" type="button" data-action="character-save-form" ${readOnly ? 'disabled' : ''}>保存到角色库</button>
        <button class="btn" type="button" data-action="character-review-form">让角色专家校验</button>
        <span class="spacer"></span>
        <span class="tiny faint">${readOnly ? '本地文件库不可用，暂时只读；修复后点“刷新文件库”。' : '保存后仍可继续编辑；加入战役的是副本。'}</span>
        <button class="btn btn-ghost" type="button" data-action="modal-close">取消</button>
      `,
      onMount: (modal) => {
        modal.querySelector('#characterForm')?.addEventListener('submit', (event) => {
          event.preventDefault();
          saveCharacterForm();
        });
      }
    });
  }

  function characterLines(value) {
    return String(value || '')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function escapeInventoryField(value) {
    return String(value || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n');
  }

  function unescapeInventoryField(value) {
    return String(value || '')
      .replace(/\\\\/g, '\u0001')
      .replace(/\\n/g, '\n')
      .replace(/\u0001/g, '\\');
  }

  function inventoryToLines(inventory) {
    return (Array.isArray(inventory) ? inventory : [])
      .map((item) => {
        const quantity = (item.quantity || 1) > 1 ? `${item.quantity}× ` : '';
        return `${quantity}${item.name} | ${(item.tags || []).join(', ')} | ${escapeInventoryField(item.description || '')}`.trim();
      })
      .join('\n');
  }

  function mergeInventoryMeta(items, original) {
    return DnD.mergeInventoryMeta(items, original);
  }

  function parseInventoryLines(value) {
    return characterLines(value).map((line) => {
      const parts = line.split('|').map((s) => s.trim());
      let name = parts.shift() || '';
      if (!name) return null;
      let quantity;
      const match = /^(\d+)\s*[x×]\s+(.+)$/i.exec(name);
      if (match) {
        quantity = Math.max(1, DnD.intOr(match[1], 1));
        name = match[2].trim();
        if (!name) return null;
      }
      let tags = '';
      let description = '';
      if (parts.length === 1) {
        description = parts[0];
      } else if (parts.length >= 2) {
        tags = parts.shift();
        description = parts.join(' | ').trim();
      }
      return {
        name,
        ...(quantity !== undefined ? { quantity } : {}),
        tags: tags ? tags.split(/[,，;；]/).map((s) => s.trim()).filter(Boolean) : [],
        description: unescapeInventoryField(description)
      };
    }).filter(Boolean);
  }

  function parseCharacterAttacks(value) {
    return characterLines(value).map((line) => {
      const parts = line.split('|').map((s) => s.trim());
      const bonusText = parts[1] || '';
      const bonus = Number(String(bonusText).replace(/[^0-9+-]/g, '')) || 0;
      return {
        name: parts[0] || 'Attack',
        bonus,
        damage: parts[2] || '',
        notes: parts[3] || ''
      };
    });
  }

  function parseSpellSlots(value) {
    const out = {};
    for (const part of String(value || '').split(/[,;]/)) {
      const match = /^\s*(\d+)\s*[:=]\s*(\d+)\s*$/.exec(part);
      if (match && Number(match[1]) >= 1 && Number(match[1]) <= 9) out[match[1]] = Number(match[2]);
    }
    return out;
  }

  function readCharacterJsonField(fd, name, fallback) {
    const text = String(fd.get(name) || '').trim();
    if (!text) return fallback;
    return DnD.parseJsonObject(text, `${name} 不是合法 JSON 对象`);
  }

  function readCharacterForm() {
    const form = $('#characterForm');
    if (!form) return null;
    const fd = new FormData(form);
    const original = APP.characterFormOriginal || null;
    let attributes = original?.attributes || {};
    let resources = original?.resources || {};
    let skillValues = original?.skills || {};
    try {
      attributes = readCharacterJsonField(fd, 'attributesJson', attributes);
      resources = readCharacterJsonField(fd, 'resourcesJson', resources);
      skillValues = readCharacterJsonField(fd, 'skillsJson', skillValues);
    } catch (e) {
      showCharacterFormProblems([e.message]);
      return null;
    }
    const formRuleset = DnD.Ruleset.get(original?.rulesetId || APP.characterFormRulesetId) || DnD.Ruleset.default();
    const genericForm = formRuleset.id !== 'dnd5e';
    const abilities = genericForm && original?.abilities ? { ...original.abilities } : {};
    if (!genericForm) for (const k of DnD.ABILITY_KEYS) abilities[k] = DnD.intOr(fd.get(`ab_${k}`), 10);
    const saves = genericForm ? (original?.proficiency?.saves || []) : DnD.ABILITY_KEYS.filter((k) => fd.get(`save_${k}`));
    const skills = genericForm ? (original?.proficiency?.skills || []) : DnD.SKILLS.filter((skill) => fd.get(`skill_${skill}`));
    const tags = String(fd.get('tags') || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
    const hpMax = String(fd.get('hpMax') || '').trim();
    const baseMeta = APP.characterFormMeta || { mode: 'manual' };
    return {
      id: APP.characterEditingId || DnD.slugify(String(fd.get('name') || '')),
      format: 'dnd-open-character',
      version: 1,
      rulesetId: original?.rulesetId || APP.characterFormRulesetId || 'dnd5e',
      attributes,
      resources,
      skills: skillValues,
      name: String(fd.get('name') || '').trim(),
      race: String(fd.get('race') || '').trim(),
      class: String(fd.get('class') || '').trim(),
      subclass: String(fd.get('subclass') || '').trim(),
      level: genericForm ? DnD.intOr(original?.level, 1) : DnD.intOr(fd.get('level'), 1),
      background: String(fd.get('background') || '').trim() || '通用',
      alignment: String(fd.get('alignment') || '').trim(),
      abilities,
      proficiency: {
        saves,
        skills,
        expertise: (original?.proficiency?.expertise || []).filter((s) => skills.includes(s)),
        tools: original?.proficiency?.tools || [],
        languages: original?.proficiency?.languages?.length ? original.proficiency.languages : ['Common']
      },
      combat: {
        ac: DnD.intOr(fd.get('ac'), 10),
        speed: DnD.intOr(fd.get('speed'), 30),
        ...(!genericForm && hpMax ? { hp: { current: DnD.intOr(hpMax, 1), max: DnD.intOr(hpMax, 1), temp: 0 } } : {}),
        ...(original?.combat?.hitDice ? { hitDice: original.combat.hitDice } : {}),
        ...(original?.combat?.initiative !== undefined ? { initiative: original.combat.initiative } : {}),
        ...(original?.combat?.deathSaves ? { deathSaves: original.combat.deathSaves } : {}),
        ...(original?.combat?.conditions ? { conditions: original.combat.conditions } : {}),
        ...(original?.combat?.statusDetails ? { statusDetails: original.combat.statusDetails } : {}),
        ...(original?.combat?.exhaustion !== undefined ? { exhaustion: original.combat.exhaustion } : {})
      },
      attacks: parseCharacterAttacks(fd.get('attacks')),
      inventory: mergeInventoryMeta(parseInventoryLines(fd.get('inventory')), original?.inventory),
      features: characterLines(fd.get('features')),
      spells: genericForm
        ? (original?.spells || { ability: '', saveDC: 0, attackBonus: 0, cantrips: [], known: [], slots: {} })
        : {
            ability: String(fd.get('spellAbility') || ''),
            cantrips: String(fd.get('cantrips') || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean),
            known: String(fd.get('knownSpells') || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean),
            slots: parseSpellSlots(fd.get('spellSlots'))
          },
      currency: original?.currency || { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
      inspiration: !!original?.inspiration,
      senses: original?.senses || { passivePerception: 10, passiveInsight: 10, darkvision: 0 },
      xp: genericForm ? DnD.intOr(original?.xp, 0) : DnD.intOr(fd.get('xp'), 0),
      progression: genericForm
        ? (original?.progression || {})
        : (original?.progression && Object.keys(original.progression).length
          ? original.progression
          : DnD.basicProgression(20)),
      personality: {
        traits: String(fd.get('traits') || '').trim(),
        ideals: String(fd.get('ideals') || '').trim(),
        bonds: String(fd.get('bonds') || '').trim(),
        flaws: String(fd.get('flaws') || '').trim()
      },
      notes: String(fd.get('notes') || '').trim(),
      card: {
        mode: baseMeta.mode || 'manual',
        concept: String(fd.get('concept') || '').trim(),
        tags,
        scenarioId: baseMeta.scenarioId || '',
        scenarioTitle: baseMeta.scenarioTitle || '',
        scenarioLevel: baseMeta.scenarioLevel || '',
        origin: {
          ...(baseMeta.origin || {}),
          kind: baseMeta.origin?.kind || 'manual',
          createdAt: baseMeta.origin?.createdAt || DnD.nowIso()
        }
      },
      createdAt: APP.characterFormCreatedAt || undefined
    };
  }

  function showCharacterFormProblems(problems) {
    const box = $('#characterFormProblems');
    if (!box) return;
    box.innerHTML = problems?.length
      ? `<div class="notice bad">${problems.map(esc).join('<br>')}</div>`
      : '';
  }

  async function finishCharacterSave(saved, after, prefix) {
    APP.characterAfterGenerate = null;
    if (after === 'adaptation') {
      addCardToAdaptation(saved);
      await openAdaptationScreen({ scenarioId: APP.adaptSelectedScenarioId, keepTeam: true });
      toast(`${prefix || '已保存'}《${saved.name}》，并加入适配队伍`);
      return;
    }
    if (after === 'campaign' && APP.game) {
      await addCardToCurrentCampaign(saved, 'human');
      return;
    }
    if (APP.characterScreenOpen) await reloadCharacterLibrary(saved.id);
    else await openCharacterScreen(saved.id);
    toast(`${prefix || '已保存'}《${saved.name}》到角色库`);
  }

  async function saveCharacterForm() {
    const card = readCharacterForm();
    if (!card) return;
    const check = DnD.Character.validate(card);
    showCharacterFormProblems(check.problems);
    if (!check.ok) {
      toast('角色卡还有格式问题；可以点“让角色专家校验”自动修正', 'bad');
      return;
    }
    const after = APP.characterFormAfter || APP.characterAfterGenerate;
    try {
      const existing = await DnD.Character.get(check.character.id);
      const asNew = !APP.characterEditingId && !!existing;
      const saved = await DnD.Character.save(check.character, { asNew });
      APP.characterEditingId = '';
      APP.characterFormOriginal = null;
      APP.characterFormAfter = '';
      APP.characterFormMeta = null;
      APP.characterFormCreatedAt = '';
      APP.characterFormRulesetId = '';
      closeAllModals();
      await finishCharacterSave(saved, after, '已保存');
    } catch (e) {
      toast(`保存角色卡失败：${e.message}`, 'bad');
    }
  }

  async function reviewCharacterForm() {
    const card = readCharacterForm();
    if (!card) return;
    if (!characterReady()) {
      toast('先配置角色专家模型', 'bad');
      openApiScreen();
      return;
    }
    const check = DnD.Character.validate(card);
    closeAllModals();
    await runCharacterReview(check.character, {
      source: 'form',
      after: APP.characterFormAfter,
      problems: check.problems,
      warnings: check.warnings
    });
  }

