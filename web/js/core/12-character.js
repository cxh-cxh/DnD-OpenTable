// Slice: 属性、角色卡、派生值、伤害/治疗/XP. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/characters-and-adaptation.md
  function normalizeAbilities(raw) {
    const ab = isPlainObject(raw) ? raw : {};
    const out = {};
    for (const key of ABILITY_KEYS) out[key] = intOr(ab[key], 10);
    return out;
  }

  function characterRuleset(ch) {
    return rulesetById(ch?.rulesetId) || defaultRuleset();
  }

  function normalizeCharacterAttributes(raw, ruleset) {
    const rs = ruleset || defaultRuleset();
    const source = rs.id === 'dnd5e' && isPlainObject(raw?.abilities)
      ? raw.abilities
      : isPlainObject(raw?.attributes)
        ? raw.attributes
        : isPlainObject(raw?.abilities)
          ? raw.abilities
          : {};
    const out = {};
    for (const [key, value] of Object.entries(source)) {
      const clean = String(key || '').trim().toLowerCase();
      const n = intOr(value, NaN);
      if (clean && Number.isFinite(n)) out[clean] = n;
    }
    for (const attr of rs.attributes || []) {
      const key = String(attr.key || '').trim().toLowerCase();
      if (!key) continue;
      const min = intOr(attr.min, 0);
      const max = Math.max(min, intOr(attr.max, 30));
      const def = intOr(attr.default, 10);
      const value = source[key] !== undefined ? source[key] : source[attr.key];
      out[key] = clamp(intOr(value, out[key] ?? def), min, max);
    }
    return out;
  }

  function normalizeCharacterSkills(raw) {
    if (!isPlainObject(raw)) return {};
    const out = {};
    for (const [key, value] of Object.entries(raw)) {
      const clean = String(key || '').trim().toLowerCase();
      const n = Number(value);
      if (!clean || !Number.isFinite(n)) continue;
      out[clean] = Math.max(0, Math.trunc(n));
      if (Object.keys(out).length >= 120) break;
    }
    return out;
  }

  function normalizeCharacterResources(raw, ruleset, hpFallback) {
    const rs = ruleset || defaultRuleset();
    const source = isPlainObject(raw?.resources) ? raw.resources : {};
    const out = {};
    for (const [key, value] of Object.entries(source)) {
      const clean = String(key || '').trim().toLowerCase();
      if (!clean) continue;
      const config = (rs.resources || []).find((res) => String(res.key || '').toLowerCase() === clean);
      const min = Math.max(0, intOr(config?.min, 0));
      const limit = config?.max == null ? null : Math.max(min, intOr(config.max, min));
      if (isPlainObject(value)) {
        let max = Math.max(min, intOr(value.max, intOr(value.current, min)));
        if (limit != null) max = Math.min(max, limit);
        out[clean] = {
          current: clamp(intOr(value.current, max), min, max),
          max,
          temp: Math.max(0, intOr(value.temp, 0))
        };
      } else {
        let n = Math.max(min, intOr(value, min));
        if (limit != null) n = Math.min(n, limit);
        out[clean] = { current: n, max: n, temp: 0 };
      }
    }
    const hp = isPlainObject(raw?.combat?.hp) ? raw.combat.hp : hpFallback;
    if (!out.hp && isPlainObject(hp)) {
      const max = Math.max(1, intOr(hp.max, 1));
      out.hp = {
        current: clamp(intOr(hp.current, max), 0, max),
        max,
        temp: Math.max(0, intOr(hp.temp, 0))
      };
    }
    for (const res of rs.resources || []) {
      const key = String(res.key || '').trim().toLowerCase();
      if (!key || out[key]) continue;
      const initial = Math.max(0, intOr(res.initial, 0));
      const max = Math.max(initial, intOr(res.max, initial));
      out[key] = { current: initial, max, temp: 0 };
    }
    return out;
  }

  function syncCharacterAttributes(ch) {
    const ruleset = characterRuleset(ch);
    ch.attributes = normalizeCharacterAttributes(ch, ruleset);
    if (ruleset.id === 'dnd5e') {
      ch.abilities = {};
      for (const attr of ruleset.attributes || []) {
        const key = String(attr.key || '').toLowerCase();
        ch.abilities[key] = ch.attributes[key];
      }
    } else {
      ch.abilities = normalizeAbilities(ch.abilities);
      for (const attr of ruleset.attributes || []) {
        const key = String(attr.key || '').toLowerCase();
        if (ABILITY_KEYS.includes(key)) ch.abilities[key] = ch.attributes[key];
      }
    }
    return ch;
  }

  function syncCharacterResources(ch) {
    const ruleset = characterRuleset(ch);
    ch.resources = normalizeCharacterResources(ch, ruleset, ch.combat?.hp);
    if (ruleset.id === 'dnd5e') {
      if (isPlainObject(ch.combat?.hp)) {
        const max = Math.max(1, intOr(ch.combat.hp.max, 1));
        ch.resources.hp = {
          current: clamp(intOr(ch.combat.hp.current, max), 0, max),
          max,
          temp: Math.max(0, intOr(ch.combat.hp.temp, 0))
        };
      }
    } else if (ch.resources.hp) {
      if (isPlainObject(ch.combat)) ch.combat.hp = { ...ch.resources.hp };
    } else if (isPlainObject(ch.combat?.hp)) {
      const max = Math.max(1, intOr(ch.combat.hp.max, 1));
      ch.resources.hp = {
        current: clamp(intOr(ch.combat.hp.current, max), 0, max),
        max,
        temp: Math.max(0, intOr(ch.combat.hp.temp, 0))
      };
    }
    return ch;
  }

  function newCharacter(id, options) {
    const opts = options || {};
    const ruleset = rulesetById(opts.rulesetId) || defaultRuleset();
    const level = clamp(intOr(opts.level, 1), 1, 20);
    const attributes = normalizeCharacterAttributes({
      attributes: opts.attributes,
      abilities: opts.abilities
    }, ruleset);
    const abilities = normalizeAbilities(
      opts.abilities || (ruleset.id === 'dnd5e' ? attributes : {})
    );
    const proficiencySkills = Array.isArray(opts.skills) ? opts.skills.slice() : [];
    const skillValues = normalizeCharacterSkills(
      isPlainObject(opts.skills) ? opts.skills : opts.skillValues
    );
    const className = String(opts.class || opts.klass || (ruleset.id === 'dnd5e' ? 'Adventurer' : '')).trim();
    const hitClass = className || 'Adventurer';
    const die = CLASS_HIT_DICE[hitClass.toLowerCase()] || 8;
    const conMod = abilityMod(abilities.con);
    const startHp = Math.max(1, die + conMod);
    const hp = level === 1 ? startHp : startHp + (level - 1) * (Math.floor(die / 2) + 1 + conMod);
    const resources = normalizeCharacterResources({
      resources: opts.resources,
      combat: { hp: { current: hp, max: hp, temp: 0 } }
    }, ruleset, { current: hp, max: hp, temp: 0 });
    const combatHp = ruleset.id !== 'dnd5e' && isPlainObject(opts.resources?.hp)
      ? { ...resources.hp }
      : { current: hp, max: hp, temp: 0 };
    resources.hp = { ...combatHp };
    const cleanId = slugify(opts.id || id || opts.name || 'adventurer');
    const char = {
      id: cleanId,
      name: opts.name || 'Unnamed Adventurer',
      rulesetId: normalizeRulesetId(opts.rulesetId),
      attributes,
      resources,
      skills: skillValues,
      race: opts.race || (ruleset.id === 'dnd5e' ? 'Human' : ''),
      class: className,
      subclass: '',
      level,
      background: opts.background || '',
      alignment: opts.alignment || '',
      player: opts.player || '',
      abilities,
      proficiency: {
        bonus: proficiencyBonus(level),
        saves: Array.isArray(opts.saves) ? opts.saves.slice() : [],
        skills: proficiencySkills,
        expertise: [],
        tools: [],
        languages: ['Common']
      },
      combat: {
        ac: intOr(opts.ac, 10),
        initiative: abilityMod(abilities.dex),
        speed: intOr(opts.speed, 30),
        hp: { ...combatHp },
        hitDice: { total: `${level}d${die}`, remaining: level },
        deathSaves: { successes: 0, failures: 0 },
        conditions: [],
        statusDetails: {},
        exhaustion: 0
      },
      attacks: [],
      inventory: [],
      equipment: [],
      features: [],
      spells: { ability: '', saveDC: 0, attackBonus: 0, cantrips: [], known: [], slots: {} },
      currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
      xp: 0,
      progression: normalizeProgression(opts.progression),
      inspiration: false,
      personality: { traits: '', ideals: '', bonds: '', flaws: '' },
      notes: '',
      senses: { passivePerception: 10, darkvision: 0 },
      createdAt: nowIso(),
      updatedAt: nowIso()
    };
    syncCharacterAttributes(char);
    syncCharacterResources(char);
    char.senses.passivePerception = 10 + characterSkillBonus(char, 'perception');
    return char;
  }

  const MAX_CHARACTER_STATUSES = 40;

  function normalizeStatusClock(raw) {
    if (!isPlainObject(raw)) return null;
    return {
      day: Math.max(1, intOr(raw.day, 1)),
      minute: normalizeMinute(raw.minute, 0)
    };
  }

  function normalizeCharacterStatusDetails(raw, conditions) {
    const names = uniqueStrings(Array.isArray(conditions) ? conditions : [], MAX_CHARACTER_STATUSES, 80);
    const out = {};
    for (const name of names) {
      const detail = isPlainObject(raw) && isPlainObject(raw[name]) ? raw[name] : null;
      if (!detail) continue;
      const description = truncate(oneLine(detail.description, 300), 300);
      const source = oneLine(detail.source, 120);
      const startedAt = normalizeStatusClock(detail.startedAt);
      const expiresAt = normalizeStatusClock(detail.expiresAt);
      if (!description && !source && !expiresAt) continue;
      out[name] = { description, source, startedAt, expiresAt };
    }
    return out;
  }

  function characterStatusDetail(ch, name) {
    const key = oneLine(name, 80);
    if (!key) return null;
    const detail = ch?.combat?.statusDetails?.[key];
    return isPlainObject(detail) ? detail : null;
  }

  function characterStatusLines(ch, options) {
    const max = clamp(intOr(options?.maxDescription, 120), 20, 300);
    return (ch?.combat?.conditions || []).map((name) => {
      const detail = characterStatusDetail(ch, name);
      return detail?.description ? `${name} — ${truncate(detail.description, max)}` : String(name);
    });
  }

  function characterStatusSummary(ch, options) {
    return characterStatusLines(ch, options).join('；') || '—';
  }

  function addCharacterStatus(game, ch, args, atClock) {
    if (!ch?.combat) throw new Error(`character has no combat block: ${ch?.id || '(missing)'}`);
    const rawName = oneLine(args?.name, 80);
    if (!rawName) throw new Error('status add requires name');
    const existing = (ch.combat.conditions || []).find((name) => String(name).toLowerCase() === rawName.toLowerCase());
    const name = existing || rawName;
    const prior = characterStatusDetail(ch, name);
    const description = truncate(String(args?.description || prior?.description || '').trim(), 300);
    const source = oneLine(args?.source, 120) || prior?.source || 'dm';
    const minutes = intOr(args?.duration_minutes, 0);
    if (minutes < 0) throw new Error('status duration_minutes cannot be negative');
    // A re-add without a duration means "until manually removed", so it must
    // clear any old expiry instead of inheriting a past timer.
    const startedAt = normalizeStatusClock(atClock);
    const expiresAt = minutes > 0 ? addWorldMinutes(atClock, minutes) : null;
    ch.combat.conditions = uniqueStrings([...(ch.combat.conditions || []), name], MAX_CHARACTER_STATUSES, 80);
    ch.combat.statusDetails = {
      ...(ch.combat.statusDetails || {}),
      [name]: {
        description,
        source,
        startedAt,
        expiresAt
      }
    };
    ch.updatedAt = nowIso();
    return { name, description, expiresAt, minutes, refreshed: !!prior || !!existing };
  }

  function removeCharacterStatus(ch, name) {
    const key = oneLine(name, 80);
    if (!key || !ch?.combat) return null;
    const existing = (ch.combat.conditions || []).find((value) => String(value).toLowerCase() === key.toLowerCase());
    if (!existing) return null;
    ch.combat.conditions = (ch.combat.conditions || []).filter((value) => value !== existing);
    if (ch.combat.statusDetails) delete ch.combat.statusDetails[existing];
    ch.updatedAt = nowIso();
    return { name: existing };
  }

  function settleCharacterStatuses(game, ch, atClock) {
    if (!ch?.combat?.statusDetails || !ch.combat.conditions?.length) return [];
    const expired = [];
    for (const [name, detail] of Object.entries(ch.combat.statusDetails)) {
      if (!detail?.expiresAt) continue;
      if (diffWorldClock(atClock, detail.expiresAt) > 0) continue;
      expired.push({ name, description: detail.description || '' });
      delete ch.combat.statusDetails[name];
    }
    if (expired.length) {
      ch.combat.conditions = (ch.combat.conditions || []).filter((name) => !expired.some((entry) => entry.name === name));
      ch.updatedAt = nowIso();
    }
    return expired;
  }

  function settleThreadStatuses(game, thread, toClock) {
    if (!thread) return [];
    const at = normalizeStatusClock(toClock || thread.clock);
    if (!at) return [];
    const expired = [];
    for (const id of uniqueStrings(thread.present, 80, 80)) {
      const ch = game.characters?.[id];
      if (!ch) continue;
      for (const entry of settleCharacterStatuses(game, ch, at)) {
        expired.push({ characterId: id, characterName: ch.name || id, ...entry });
      }
    }
    if (!expired.length) return [];
    if (thread.status !== 'closed') {
      const text = expired.map((entry) => `${entry.characterName} — ${entry.name}${entry.description ? `（${truncate(entry.description, 80)}）` : ''}`).join('；');
      pushChat(game, {
        role: 'system',
        threadId: thread.id,
        text: `状态结束：${text}`,
        meta: { includeInHistory: true, statusExpired: true }
      });
    }
    appendWorldLog(game, {
      kind: 'tick',
      summary: `状态到期：${expired.map((entry) => `${entry.characterName} — ${entry.name}`).join('、')}`,
      threadId: thread.id,
      at,
      location: thread.location,
      tags: ['status', 'expire'],
      secret: false
    });
    touchGame(game);
    return expired;
  }

  function settleAllStatuses(game) {
    for (const thread of game.state.threads || []) {
      if (thread.status === 'closed') continue;
      settleThreadStatuses(game, thread, thread.clock);
    }
  }

  function normalizeCharacter(raw) {
    const ch = isPlainObject(raw) ? deepClone(raw) : {};
    ch.id = slugify(ch.id || ch.name || 'adventurer');
    ch.name = ch.name || ch.id;
    ch.rulesetId = normalizeRulesetId(ch.rulesetId);
    const ruleset = characterRuleset(ch);
    ch.race = ch.race || (ruleset.id === 'dnd5e' ? 'Human' : '');
    ch.class = ch.class || (ruleset.id === 'dnd5e' ? 'Adventurer' : '');
    ch.subclass = ch.subclass || '';
    ch.level = clamp(intOr(ch.level, 1), 1, 20);
    ch.background = ch.background || '';
    ch.alignment = ch.alignment || '';
    ch.player = ch.player == null ? '' : String(ch.player);
    ch.attributes = normalizeCharacterAttributes(ch, ruleset);
    ch.skills = normalizeCharacterSkills(ch.skills);
    ch.abilities = ruleset.id === 'dnd5e'
      ? { ...ch.attributes }
      : normalizeAbilities(ch.abilities);
    const prof = isPlainObject(ch.proficiency) ? ch.proficiency : {};
    ch.proficiency = {
      bonus: intOr(prof.bonus, proficiencyBonus(ch.level)),
      saves: Array.isArray(prof.saves) ? prof.saves.slice() : [],
      skills: Array.isArray(prof.skills) ? prof.skills.slice() : [],
      expertise: Array.isArray(prof.expertise) ? prof.expertise.slice() : [],
      tools: Array.isArray(prof.tools) ? prof.tools.slice() : [],
      languages: Array.isArray(prof.languages) ? prof.languages.slice() : ['Common']
    };
    const c = isPlainObject(ch.combat) ? ch.combat : {};
    const rawHp = isPlainObject(c.hp) && (c.hp.max != null || c.hp.current != null) ? c.hp : null;
    const resourceHp = isPlainObject(ch.resources?.hp) ? ch.resources.hp : null;
    const hp = ruleset.id === 'dnd5e'
      ? (rawHp || resourceHp || {})
      : (resourceHp || rawHp || {});
    const maxHp = Math.max(1, intOr(hp.max, intOr(hp.current, 1)));
    const statusNames = uniqueStrings(Array.isArray(c.conditions) ? c.conditions.map(String) : [], MAX_CHARACTER_STATUSES, 80);
    ch.combat = {
      ac: intOr(c.ac, 10),
      initiative: intOr(c.initiative, abilityMod(ch.abilities.dex)),
      speed: intOr(c.speed, 30),
      hp: {
        current: clamp(intOr(hp.current, maxHp), 0, maxHp),
        max: maxHp,
        temp: Math.max(0, intOr(hp.temp, 0))
      },
      hitDice: isPlainObject(c.hitDice) ? { total: c.hitDice.total || `${ch.level}d8`, remaining: intOr(c.hitDice.remaining, ch.level) } : { total: `${ch.level}d8`, remaining: ch.level },
      deathSaves: isPlainObject(c.deathSaves)
        ? { successes: clamp(intOr(c.deathSaves.successes, 0), 0, 3), failures: clamp(intOr(c.deathSaves.failures, 0), 0, 3) }
        : { successes: 0, failures: 0 },
      conditions: statusNames,
      statusDetails: normalizeCharacterStatusDetails(c.statusDetails, statusNames),
      exhaustion: clamp(intOr(c.exhaustion, 0), 0, 6)
    };
    syncCharacterResources(ch);
    ch.attacks = Array.isArray(ch.attacks) ? ch.attacks : [];
    ch.inventory = normalizeInventory(ch.inventory, ch.equipment);
    syncEquipment(ch);
    ch.features = Array.isArray(ch.features) ? ch.features : [];
    ch.spells = isPlainObject(ch.spells)
      ? {
          ability: ch.spells.ability || '',
          saveDC: intOr(ch.spells.saveDC, 0),
          attackBonus: intOr(ch.spells.attackBonus, 0),
          cantrips: Array.isArray(ch.spells.cantrips) ? ch.spells.cantrips : [],
          known: Array.isArray(ch.spells.known) ? ch.spells.known : [],
          slots: isPlainObject(ch.spells.slots) ? ch.spells.slots : {}
        }
      : { ability: '', saveDC: 0, attackBonus: 0, cantrips: [], known: [], slots: {} };
    ch.currency = isPlainObject(ch.currency)
      ? { cp: intOr(ch.currency.cp, 0), sp: intOr(ch.currency.sp, 0), ep: intOr(ch.currency.ep, 0), gp: intOr(ch.currency.gp, 0), pp: intOr(ch.currency.pp, 0) }
      : { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
    ch.xp = Math.max(0, intOr(ch.xp, 0));
    ch.inspiration = !!ch.inspiration;
    ch.personality = isPlainObject(ch.personality)
      ? {
          traits: ch.personality.traits || '',
          ideals: ch.personality.ideals || '',
          bonds: ch.personality.bonds || '',
          flaws: ch.personality.flaws || ''
        }
      : { traits: '', ideals: '', bonds: '', flaws: '' };
    ch.notes = ch.notes || '';
    delete ch.survival;
    ch.senses = isPlainObject(ch.senses) ? { ...ch.senses } : {};
    if (!Number.isFinite(Number(ch.senses.passivePerception))) {
      ch.senses.passivePerception = 10 + characterSkillBonus(ch, 'perception');
    }
    if (!Number.isFinite(Number(ch.senses.passiveInsight))) {
      ch.senses.passiveInsight = 10 + characterSkillBonus(ch, 'insight');
    }
    ch.createdAt = ch.createdAt || nowIso();
    ch.updatedAt = ch.updatedAt || nowIso();
    ch.progression = normalizeProgression(ch.progression);
    if (ch.companion !== undefined) ch.companion = normalizeCompanionMeta(ch.companion);
    return ch;
  }

  function characterSkillBonus(ch, skill) {
    const key = String(skill).toLowerCase();
    const ability = SKILL_ABILITIES[key] || 'str';
    const prof = intOr(ch?.proficiency?.bonus, 2);
    let bonus = abilityMod(ch?.abilities?.[ability]);
    if ((ch?.proficiency?.skills || []).map((s) => String(s).toLowerCase()).includes(key)) bonus += prof;
    if ((ch?.proficiency?.expertise || []).map((s) => String(s).toLowerCase()).includes(key)) bonus += prof;
    return bonus;
  }

  function characterSaveBonus(ch, ability) {
    const key = String(ability).toLowerCase();
    const prof = intOr(ch?.proficiency?.bonus, 2);
    return abilityMod(ch?.abilities?.[key]) + ((ch?.proficiency?.saves || []).map((s) => String(s).toLowerCase()).includes(key) ? prof : 0);
  }

  function characterSpellSaveDC(ch) {
    const ability = String(ch?.spells?.ability || '').toLowerCase();
    if (!ABILITY_KEYS.includes(ability)) return intOr(ch?.spells?.saveDC, 0);
    return 8 + intOr(ch?.proficiency?.bonus, 2) + abilityMod(ch?.abilities?.[ability]);
  }

  function characterSummary(ch) {
    const ruleset = characterRuleset(ch);
    if (ruleset.id !== 'dnd5e') {
      const resources = Object.entries(ch.resources || {}).map(([key, value]) => {
        const label = (ruleset.resources || []).find((entry) => entry.key === key)?.label || key.toUpperCase();
        return `${label} ${intOr(value.current, 0)}/${intOr(value.max, 0)}`;
      });
      return `${ch.name} — ${ruleset.name}${resources.length ? ` · ${resources.join(' · ')}` : ''}`;
    }
    const hp = ch.combat?.hp || { current: 0, max: 0, temp: 0 };
    return `${ch.name} — ${ch.race} ${ch.class} ${ch.level} · HP ${hp.current}/${hp.max}${hp.temp ? ` (+${hp.temp})` : ''} · AC ${ch.combat?.ac ?? '?'} · 先攻 ${signed(ch.combat?.initiative ?? 0)}`;
  }

  function survivalPlayerLines(game, characterId) {
    const summary = survivalEntrySummary(game, characterId);
    if (!summary) return [];
    const duration = (minutes) => (minutes ? `，已持续 ${survivalDurationText(minutes)}` : '');
    return [
      `饱腹 ${summary.satiety}/${summary.satietyMax}（${summary.satietyLabel}${duration(summary.satietyZeroMinutes || summary.satietyLowMinutes)}） · 精力 ${summary.energy}/${summary.energyMax}（${summary.energyLabel}${duration(summary.energyZeroMinutes || summary.energyLowMinutes)}）`
    ];
  }

  function genericCharacterPacket(ch, ruleset, options) {
    const lines = [];
    lines.push(`# ${(ch.name || ch.id).toUpperCase()} — ${ruleset.name}`);
    const sub = [ch.class, ch.background, ch.alignment].filter(Boolean).join(' | ');
    if (sub) lines.push(sub);
    lines.push('');
    const attrs = (ruleset.attributes || [])
      .map((attr) => `${attr.label || String(attr.key).toUpperCase()} ${ch.attributes?.[attr.key] ?? '—'}`);
    lines.push(attrs.length ? attrs.join('  ') : '—');
    const resources = Object.entries(ch.resources || {}).map(([key, value]) => {
      const label = (ruleset.resources || []).find((entry) => entry.key === key)?.label || key.toUpperCase();
      return `${label} ${intOr(value.current, 0)}/${intOr(value.max, 0)}${value.temp ? ` (+${value.temp})` : ''}`;
    });
    if (resources.length) lines.push(resources.join('  '));
    const skills = Object.entries(ch.skills || {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${prettySkill(key)} ${intOr(value, 0)}`);
    lines.push(`Skills: ${skills.length ? skills.join(', ') : 'none'}`);
    lines.push('');
    lines.push('## Attacks');
    lines.push(characterAttackLines(ch, options));
    lines.push('');
    lines.push('## Features');
    lines.push((ch.features || []).length ? ch.features.map((f) => `- ${f}`).join('\n') : '- none');
    lines.push('');
    lines.push('## Inventory');
    lines.push((ch.inventory || []).map((item) => {
      const quantity = item.quantity > 1 ? ` ×${item.quantity}` : '';
      const equip = [];
      if (item.damage) equip.push(`${item.damage}${item.damageType ? ` ${item.damageType}` : ''}`);
      if (item.weaponProperties?.length) equip.push(item.weaponProperties.join(', '));
      if (item.range) equip.push(item.range);
      const req = item.requirements?.attributes;
      if (req && Object.keys(req).length) {
        equip.push(`需求 ${Object.entries(req).map(([key, value]) => `${String(key).toUpperCase()} ${value}`).join('、')}`);
      }
      const effects = (item.effects || []).slice(0, 3).map(equipmentEffectSummary);
      if (effects.length) {
        equip.push(`效果：${effects.join('，')}`);
        if ((item.effects || []).length > 3) equip.push(`另有 ${item.effects.length - 3} 条`);
      }
      const equipmentText = equip.length ? `（${equip.join('；')}）` : '';
      const description = item.description ? ` — ${truncate(item.description, isInfoItem(item) ? MAX_ITEM_DESCRIPTION : 300)}` : '';
      return `- ${item.name}${quantity}${equipmentText}${description}`;
    }).join('\n') || 'none');
    lines.push('');
    lines.push('## Conditions');
    lines.push((ch.combat?.conditions || []).length
      ? characterStatusLines(ch, { maxDescription: 200 }).join('；')
      : 'none');
    const survivalLines = survivalPlayerLines(options?.game, ch.id);
    if (survivalLines.length) {
      lines.push('');
      lines.push('## 生存状态');
      lines.push(...survivalLines);
    }
    lines.push('');
    lines.push('## Personality');
    const p = ch.personality || {};
    lines.push([p.traits, p.ideals, p.bonds, p.flaws].filter(Boolean).join(' / ') || '—');
    if (ch.notes) {
      lines.push('');
      lines.push('## Notes');
      lines.push(truncate(ch.notes, 600));
    }
    const game = options?.game;
    const readerId = options?.characterId || ch.id;
    if (game && readerId) {
      const bookIds = new Set();
      for (const item of ch.inventory || []) if (item.bookId) bookIds.add(item.bookId);
      for (const bookId of Object.keys(game.readings?.[readerId] || {})) bookIds.add(bookId);
      const readingLines = [];
      for (const bookId of bookIds) {
        const book = bookById(game, bookId);
        if (!book) continue;
        const record = readingRecordFor(game, readerId, bookId);
        const progress = record ? `已读 ${record.progressMinutes}/${book.minutes}` : '未读';
        const completed = record?.completedAt ? ' · 已读完' : '';
        const results = record?.results?.length ? ` · ${record.results.join('、')}` : '';
        const possible = book.possibleEffects ? ` · 可能作用：${truncate(book.possibleEffects, 400)}` : '';
        readingLines.push(`- 《${book.title}》${book.language ? ` · 语言：${book.language}` : ''} · ${formatReadingMinutes(book.minutes)} · ${progress}${completed}${results}${possible}`);
        if (record?.completedAt) {
          for (const discovery of book.discoveries || []) {
            if (!discovery.text) continue;
            readingLines.push(`  - [${UPDATE_KIND_LABELS[discovery.kind] || discovery.kind || '补充'}] ${discovery.label}：${truncate(discovery.text, 600)}`);
          }
        }
      }
      if (readingLines.length) {
        lines.push('');
        lines.push('## Reading');
        lines.push(...readingLines);
      }
    }
    return lines.join('\n');
  }

  function characterPacket(ch, options) {
    const ruleset = characterRuleset(ch);
    if (ruleset.id !== 'dnd5e') return genericCharacterPacket(ch, ruleset, options);
    const abil = ch.abilities || {};
    const hp = ch.combat?.hp || { current: 0, max: 0, temp: 0 };
    const prof = Number(ch.proficiency?.bonus ?? 2);
    const skills = ch.proficiency?.skills || [];
    const expertise = ch.proficiency?.expertise || [];
    const conditions = ch.combat?.conditions || [];
    const abilityLine = ABILITY_KEYS.map((key) => `${ABILITY_LABELS[key]} ${abil[key] ?? 10}(${signed(abilityMod(abil[key] ?? 10))})`).join('  ');
    const saveLine = (ch.proficiency?.saves || []).length
      ? ch.proficiency.saves.map((s) => `${String(s).toUpperCase()} ${signed(characterSaveBonus(ch, s))}`).join(', ')
      : 'none';
    const skillLine = skills.length
      ? skills.map((s) => `${prettySkill(s)} ${signed(characterSkillBonus(ch, s))}${expertise.includes(s) ? ' (expertise)' : ''}`).join(', ')
      : 'none';
    const attacks = characterAttackLines(ch, { showTier: options?.showTier === true });
    const s = ch.spells || {};
    const spellParts = [];
    if (s.saveDC) spellParts.push(`Spell save DC ${s.saveDC}`);
    if (s.attackBonus) spellParts.push(`spell attack ${signed(s.attackBonus)}`);
    if (s.cantrips?.length) spellParts.push(`Cantrips: ${s.cantrips.join(', ')}`);
    if (s.known?.length) spellParts.push(`Prepared/Known: ${s.known.join(', ')}`);
    if (s.slots && Object.keys(s.slots).length) spellParts.push(`Slots: ${Object.entries(s.slots).map(([lvl, n]) => `L${lvl}: ${n}`).join(', ')}`);
    const inventory = (ch.inventory || []).map((item) => {
      const slot = item.slot ? ` [${ITEM_SLOT_LABELS[item.slot] || item.slot}]` : '';
      const equipped = item.equipped ? ' [装备中]' : '';
      const quantity = item.quantity > 1 ? ` ×${item.quantity}` : '';
      const tags = item.tags?.length ? ` [${item.tags.join(', ')}]` : '';
      const equipment = [];
      if (item.damage) equipment.push(`${item.damage}${item.damageType ? ` ${item.damageType}` : ''}`);
      if (item.weaponProperties?.length) equipment.push(item.weaponProperties.join(', '));
      if (item.range) equipment.push(item.range);
      if (item.requirements?.attributes && Object.keys(item.requirements.attributes).length) {
        equipment.push(`需求 ${Object.entries(item.requirements.attributes).map(([key, value]) => `${String(key).toUpperCase()} ${value}`).join('、')}`);
      }
      const profileEffects = (item.effects || []).slice(0, 3).map(equipmentEffectSummary);
      if (profileEffects.length) {
        equipment.push(`效果：${profileEffects.join('，')}`);
        if ((item.effects || []).length > 3) equipment.push(`另有 ${item.effects.length - 3} 条`);
      }
      const equipmentText = equipment.length ? `（${equipment.join('；')}）` : '';
      const effects = [];
      if (item.heal) effects.push(`恢复 ${item.heal} HP`);
      if (survivalEnabled(options?.game)) {
        if (item.satiety) effects.push(`饱腹 +${item.satiety}`);
        if (item.energy) effects.push(`精力 +${item.energy}`);
      }
      const effectText = effects.length ? ` [${effects.join(', ')}]` : '';
      const description = item.description
        ? ` — ${truncate(item.description, isInfoItem(item) ? MAX_ITEM_DESCRIPTION : 300)}`
        : '';
      const updates = (item.updates || []).map((update) => {
        const label = UPDATE_KIND_LABELS[update.kind] || update.kind;
        return `\n  - [${label}] ${truncate(update.text, isInfoItem(item) ? MAX_UPDATE_TEXT : 200)}`;
      }).join('');
      return `- ${item.name}${quantity}${slot}${equipped}${tags}${equipmentText}${effectText}${description}${updates}`;
    }).join('\n');
    const lines = [];
    lines.push(`# ${(ch.name || ch.id).toUpperCase()} — ${ch.race || ''} ${ch.class || ''} ${ch.level || ''}`.trim());
    const sub = [ch.subclass, ch.background, ch.alignment].filter(Boolean).join(' | ');
    if (sub) lines.push(sub);
    lines.push('');
    lines.push(`HP ${hp.current}/${hp.max}${hp.temp ? ` (+${hp.temp} temp)` : ''}  AC ${ch.combat?.ac ?? '?'}  Init ${signed(ch.combat?.initiative ?? 0)}  Speed ${ch.combat?.speed ?? 30}  PP ${ch.senses?.passivePerception ?? 10 + abilityMod(abil.wis ?? 10)}  Prof ${signed(prof)}`);
    lines.push(abilityLine);
    lines.push(`Saves: ${saveLine}`);
    lines.push(`Skills: ${skillLine}`);
    lines.push('');
    lines.push('## Attacks');
    lines.push(attacks);
    lines.push('');
    lines.push('## Spells');
    lines.push(spellParts.length ? spellParts.join(' | ') : 'none');
    lines.push('');
    lines.push('## Features');
    lines.push((ch.features || []).length ? ch.features.map((f) => `- ${f}`).join('\n') : '- none');
    lines.push('');
    lines.push('## Inventory');
    lines.push(inventory || 'none');
    lines.push('');
    lines.push('## Conditions');
    lines.push(conditions.length ? characterStatusLines(ch, { maxDescription: 200 }).join('；') : 'none');
    const survivalLines = survivalPlayerLines(options?.game, ch.id);
    if (survivalLines.length) {
      lines.push('');
      lines.push('## 生存状态');
      lines.push(...survivalLines);
    }
    lines.push('');
    lines.push('## Personality');
    const p = ch.personality || {};
    lines.push([p.traits, p.ideals, p.bonds, p.flaws].filter(Boolean).join(' / ') || '—');
    if (ch.notes) {
      lines.push('');
      lines.push('## Notes');
      lines.push(truncate(ch.notes, 600));
    }
    const game = options?.game;
    const readerId = options?.characterId || ch.id;
    if (game && readerId) {
      const bookIds = new Set();
      for (const item of ch.inventory || []) if (item.bookId) bookIds.add(item.bookId);
      for (const bookId of Object.keys(game.readings?.[readerId] || {})) bookIds.add(bookId);
      const readingLines = [];
      for (const bookId of bookIds) {
        const book = bookById(game, bookId);
        if (!book) continue;
        const record = readingRecordFor(game, readerId, bookId);
        const progress = record ? `已读 ${record.progressMinutes}/${book.minutes}` : '未读';
        const completed = record?.completedAt ? ' · 已读完' : '';
        const results = record?.results?.length ? ` · ${record.results.join('、')}` : '';
        const possible = book.possibleEffects ? ` · 可能作用：${truncate(book.possibleEffects, 400)}` : '';
        readingLines.push(`- 《${book.title}》${book.language ? ` · 语言：${book.language}` : ''} · ${formatReadingMinutes(book.minutes)} · ${progress}${completed}${results}${possible}`);
        if (record?.completedAt) {
          for (const discovery of book.discoveries || []) {
            if (!discovery.text) continue;
            readingLines.push(`  - [${UPDATE_KIND_LABELS[discovery.kind] || discovery.kind || '补充'}] ${discovery.label}：${truncate(discovery.text, 600)}`);
          }
        }
      }
      if (readingLines.length) {
        lines.push('');
        lines.push('## Reading');
        lines.push(...readingLines);
      }
    }
    return lines.join('\n');
  }

  function applyDamage(ch, amount) {
    const n = Math.max(0, intOr(amount, 0));
    const hp = ch.combat.hp;
    let remaining = n;
    if (hp.temp > 0) {
      const absorbed = Math.min(hp.temp, remaining);
      hp.temp -= absorbed;
      remaining -= absorbed;
    }
    hp.current = Math.max(0, hp.current - remaining);
    if (ch.resources?.hp) ch.resources.hp = { ...hp };
    syncCharacterResources(ch);
    ch.updatedAt = nowIso();
    return { amount: n, current: hp.current, max: hp.max, temp: hp.temp, dropped: hp.current === 0 };
  }

  function applyHeal(ch, amount) {
    const n = Math.max(0, intOr(amount, 0));
    const hp = ch.combat.hp;
    const before = hp.current;
    hp.current = Math.min(hp.max, hp.current + n);
    if (ch.resources?.hp) ch.resources.hp = { ...hp };
    syncCharacterResources(ch);
    ch.updatedAt = nowIso();
    return { amount: n, current: hp.current, max: hp.max, healed: hp.current - before };
  }

  function addCharacterXp(ch, amount) {
    const n = Math.max(0, intOr(amount, 0));
    ch.xp = Number(ch.xp || 0) + n;
    ch.updatedAt = nowIso();
    const next = XP_THRESHOLDS.findIndex((t) => t > ch.xp);
    const pending = next > 0 ? next + 1 : null;
    return { xp: ch.xp, nextLevel: pending, nextThreshold: next > 0 ? XP_THRESHOLDS[next] : null };
  }

  function setCharacterPath(ch, path, value) {
    const parts = parsePath(path);
    if (parts[0] === 'survival') throw new Error('survival values are stored in game.survival and must use the survival tool');
    if (parts.length === 1 && parts[0] === 'id') throw new Error('cannot change character id with set; create a new character instead');
    if (parts[0] === 'level' || parts[0] === 'xp' || parts[0] === 'progression') {
      throw new Error(`${parts[0]} is managed by level-up; use character levelup (and character xp) instead of set`);
    }
    const ruleset = characterRuleset(ch);
    const old = setPath(ch, parts, value);
    if (parts[0] === 'abilities') {
      if (ruleset.id !== 'dnd5e') {
        if (parts.length === 2) ch.attributes[parts[1]] = ch.abilities[parts[1]];
        else for (const key of ABILITY_KEYS) ch.attributes[key] = ch.abilities[key];
      }
      syncCharacterAttributes(ch);
    } else if (parts[0] === 'attributes') {
      if (ruleset.id === 'dnd5e') {
        if (parts.length === 2) ch.abilities[parts[1]] = ch.attributes[parts[1]];
        else for (const key of ABILITY_KEYS) ch.abilities[key] = ch.attributes[key];
      }
      syncCharacterAttributes(ch);
    }
    if (parts[0] === 'abilities' || parts[0] === 'attributes') {
      ch.combat.initiative = abilityMod(ch.abilities.dex);
      ch.senses.passivePerception = 10 + characterSkillBonus(ch, 'perception');
      ch.senses.passiveInsight = 10 + characterSkillBonus(ch, 'insight');
    }
    if (parts[0] === 'resources') {
      ch.resources = normalizeCharacterResources(ch, ruleset, ch.combat?.hp);
      if (ruleset.id === 'dnd5e' && ch.resources.hp) ch.combat.hp = { ...ch.resources.hp };
      syncCharacterResources(ch);
    }
    if (parts[0] === 'combat' && parts[1] === 'hp') {
      const hp = isPlainObject(ch.combat?.hp) ? ch.combat.hp : {};
      const max = Math.max(1, intOr(hp.max, 1));
      ch.resources = ch.resources || {};
      ch.resources.hp = {
        current: clamp(intOr(hp.current, max), 0, max),
        max,
        temp: Math.max(0, intOr(hp.temp, 0))
      };
      syncCharacterResources(ch);
    }
    if (parts[0] === 'skills') {
      ch.skills = normalizeCharacterSkills(ch.skills);
    }
    ch.updatedAt = nowIso();
    return old;
  }
