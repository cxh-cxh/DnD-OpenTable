// Slice: XP 阈值、角色 progression 归一化与等级查询. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/characters-and-adaptation.md
  function levelForXp(xp) {
    const value = Math.max(0, intOr(xp, 0));
    let level = 1;
    for (let i = 1; i < XP_THRESHOLDS.length; i += 1) {
      if (value < XP_THRESHOLDS[i]) break;
      level = i + 1;
    }
    return clamp(level, 1, 20);
  }

  function xpForLevel(level) {
    return XP_THRESHOLDS[clamp(intOr(level, 1), 1, 20) - 1];
  }

  function nextLevelXp(level) {
    const current = clamp(intOr(level, 1), 1, 20);
    return current >= 20 ? null : XP_THRESHOLDS[current];
  }

  function canLevelUp(ch) {
    if (!ch) return false;
    const level = clamp(intOr(ch.level, 1), 1, 20);
    if (level >= 20) return false;
    return Math.max(0, intOr(ch.xp, 0)) >= nextLevelXp(level);
  }

  function pendingLevelUpRecords(game) {
    return (game?.levelUps || []).filter((record) => record?.status === 'pending');
  }

  function levelUpReadyCharacters(game) {
    const party = Array.isArray(game?.state?.party) && game.state.party.length
      ? game.state.party
      : Object.keys(game?.characters || {});
    const pending = new Set(pendingLevelUpRecords(game).map((record) => record.characterId));
    return party
      .map((id) => game?.characters?.[id])
      .filter((ch) => ch && canLevelUp(ch) && !pending.has(ch.id));
  }

  function partyLevelUpBoundaryHint(game) {
    const ready = levelUpReadyCharacters(game);
    const pending = pendingLevelUpRecords(game);
    const parts = [];
    if (ready.length) {
      parts.push(`升级边界：${ready.map((ch) => ch.name || ch.id).join('、')} 的 XP 已达标且没有待确认升级卡。先逐个调用 character levelup，再 round open；人类玩家会在升级卡上确认。`);
    }
    if (pending.length) {
      parts.push(`已有待确认升级卡：${pending.map((record) => game?.characters?.[record.characterId]?.name || record.characterId).join('、')}；不要重复创建，等确认后再开下一轮。`);
    }
    return parts.join(' ');
  }

  function characterHitDie(ch) {
    return CLASS_HIT_DICE[String(ch?.class || '').toLowerCase()] || 8;
  }

  function normalizeProgressionEntry(raw, level) {
    const target = intOr(level, 0);
    if (!isPlainObject(raw) || target < 2 || target > 20) return null;
    const entry = {};
    if (raw.hp !== undefined && raw.hp !== null && raw.hp !== '') {
      entry.hp = clamp(intOr(raw.hp, 0), 0, 100);
    }
    entry.features = uniqueStrings(raw.features, 40, 200);
    const spells = isPlainObject(raw.spells) ? raw.spells : {};
    entry.spells = {
      cantrips: uniqueStrings(spells.cantrips, 40, 120),
      known: uniqueStrings(spells.known, 80, 120),
      slots: {}
    };
    if (isPlainObject(spells.slots)) {
      for (const [rawLevel, count] of Object.entries(spells.slots)) {
        const slotLevel = intOr(String(rawLevel).replace(/[^0-9]/g, ''), 0);
        if (slotLevel < 1 || slotLevel > 9) continue;
        const n = clamp(intOr(count, 0), 0, 20);
        if (n > 0) entry.spells.slots[String(slotLevel)] = n;
      }
    }
    entry.asi = null;
    if (isPlainObject(raw.asi)) {
      const asi = {};
      for (const key of ABILITY_KEYS) {
        const n = clamp(intOr(raw.asi[key], 0), 0, 5);
        if (n > 0) asi[key] = n;
      }
      if (Object.keys(asi).length) entry.asi = asi;
    }
    entry.subclass = oneLine(raw.subclass, 80);
    entry.choices = [];
    const seenChoices = new Set();
    for (const rawChoice of Array.isArray(raw.choices) ? raw.choices : []) {
      if (entry.choices.length >= 8) break;
      if (!isPlainObject(rawChoice)) continue;
      const id = oneLine(rawChoice.id, 60);
      if (!id || seenChoices.has(id)) continue;
      const options = uniqueStrings(rawChoice.options, 8, 120);
      if (options.length < 2) continue;
      const preferred = oneLine(rawChoice.default, 120);
      seenChoices.add(id);
      entry.choices.push({
        id,
        label: oneLine(rawChoice.label, 120) || id,
        options,
        default: options.includes(preferred) ? preferred : options[0]
      });
    }
    return entry;
  }

  function normalizeProgression(raw) {
    const out = {};
    if (!isPlainObject(raw)) return out;
    for (const [key, value] of Object.entries(raw)) {
      const level = intOr(key, 0);
      if (level < 2 || level > 20) continue;
      const entry = normalizeProgressionEntry(value, level);
      if (entry) out[String(level)] = entry;
    }
    return out;
  }

  // Basic route for hand-filled / quick characters: one empty entry per level
  // so HP and proficiency can be applied at level-up. It intentionally invents
  // no features, spells, ASI or subclass; the character expert fills those in.
  function basicProgression(maxLevel = 20) {
    const cap = clamp(intOr(maxLevel, 20), 1, 20);
    const out = {};
    for (let level = 2; level <= cap; level += 1) out[String(level)] = {};
    return out;
  }

  function progressionEntryFor(ch, level) {
    const target = intOr(level, 0);
    if (target < 2 || target > 20) return null;
    return normalizeProgression(ch?.progression)[String(target)] || null;
  }

  // The boundary a level-up belongs to: the character's own line's latest
  // resolved/closed round, otherwise the current session. A resolved and a
  // closed round share one round id, so they never create a second boundary.
  function levelUpBoundaryKey(game, characterId) {
    const thread = characterThread(game, characterId);
    const round = thread?.round || null;
    if (round && (round.phase === 'resolved' || round.phase === 'closed')) {
      return `round:${round.id}`;
    }
    return `session:${Math.max(1, intOr(game?.state?.session?.number, 1))}`;
  }

  function levelUpSummaryText(ch, toLevel, entry) {
    const die = characterHitDie(ch);
    const conMod = abilityMod(ch?.abilities?.con);
    const hpGain = entry && entry.hp != null
      ? entry.hp
      : Math.max(1, Math.floor(die / 2) + 1 + conMod);
    const parts = [`HP +${hpGain}`, `熟练 +${proficiencyBonus(toLevel)}`];
    const asi = isPlainObject(entry?.asi) ? entry.asi : {};
    const asiParts = [];
    for (const key of ABILITY_KEYS) {
      const amount = intOr(asi[key], 0);
      if (amount <= 0) continue;
      const score = intOr(ch?.abilities?.[key], 0);
      asiParts.push(`${ABILITY_LABELS[key] || key.toUpperCase()} +${amount}${score ? `（现 ${score}）` : ''}`);
    }
    if (asiParts.length) parts.push(`属性 ${asiParts.join('、')}`);
    const feats = entry && Array.isArray(entry.features) ? entry.features : [];
    if (feats.length) parts.push(`获得 ${feats.join('、')}`);
    return `${ch?.name || ch?.id || ''} 升到 ${toLevel} 级：${parts.join('，')}。`;
  }

  function levelUpCharacter(game, characterId, options) {
    const id = oneLine(characterId, 80);
    const ch = game?.characters?.[id];
    if (!ch) throw new Error(`character not found: ${id || '(empty)'}`);
    const level = clamp(intOr(ch.level, 1), 1, 20);
    if (level >= 20) throw new Error('character is already at max level');
    if (intOr(ch.combat?.hp?.current, 1) <= 0) {
      throw new Error('cannot level up while unconscious or dead');
    }
    const threshold = nextLevelXp(level);
    if (threshold == null || Math.max(0, intOr(ch.xp, 0)) < threshold) {
      throw new Error('not enough XP to level up');
    }
    if (openRoundThread(game)) throw new Error('cannot level up while a round is open');
    const toLevel = level + 1;
    const entry = progressionEntryFor(ch, toLevel);
    if (!entry) {
      throw new Error('character card is missing the level-up route; ask the character expert to extend it');
    }

    const boundaryKey = levelUpBoundaryKey(game, id);
    // One level per boundary: an applied record for this character + boundary
    // blocks any further level-up until the next resolved round or session.
    const alreadyApplied = (game.levelUps || []).some((record) => (
      record.characterId === id && record.boundaryKey === boundaryKey && record.status === 'applied'
    ));
    if (alreadyApplied) {
      throw new Error(`character already levelled up in this boundary (${boundaryKey}); wait for the next resolved round or session`);
    }

    // Reuse an existing pending card for the same character + target level.
    const existing = (game.levelUps || []).find((record) => (
      record.characterId === id && record.toLevel === toLevel && record.status === 'pending'
    ));
    if (existing) return { levelUp: existing, applied: false, summary: existing.summary || '' };

    const thread = characterThread(game, id);
    const round = thread?.round || null;
    const record = {
      id: uid('lv'),
      characterId: id,
      threadId: thread?.id || '',
      fromLevel: level,
      toLevel,
      status: 'pending',
      boundaryKey,
      roundId: round && (round.phase === 'resolved' || round.phase === 'closed') ? round.id : '',
      sessionNumber: Math.max(1, intOr(game?.state?.session?.number, 1)),
      at: nowIso(),
      entry: deepClone(entry),
      choices: deepClone(entry.choices || []),
      summary: '',
      createdAt: nowIso(),
      appliedAt: null
    };
    (game.levelUps || (game.levelUps = [])).push(record);

    const controller = game.players?.[id]?.controller || 'ai';
    const isHuman = controller === 'human';
    const hasChoices = Array.isArray(entry.choices) && entry.choices.length > 0;

    // Humans always confirm, even without choices; unresolved choices also defer.
    if (isHuman || hasChoices) {
      record.summary = `${ch.name || ch.id} 升到 ${toLevel} 级（待确认）`;
      touchGame(game);
      return { levelUp: record, applied: false, summary: record.summary };
    }

    const applied = applyLevelUp(game, record.id);
    return { levelUp: applied.levelUp, applied: true, summary: applied.summary };
  }

  function applyLevelUp(game, levelUpId, resolvedEntry) {
    const record = (game.levelUps || []).find((entry) => entry.id === levelUpId);
    if (!record) throw new Error('level-up record not found');
    if (record.status !== 'pending') throw new Error('level-up record is not pending');

    const ch = game?.characters?.[record.characterId];
    if (!ch) {
      record.status = 'cancelled';
      touchGame(game);
      throw new Error('character not found; level-up record cancelled');
    }
    if (clamp(intOr(ch.level, 1), 1, 20) !== record.fromLevel) {
      record.status = 'cancelled';
      touchGame(game);
      throw new Error('character level changed; level-up record cancelled');
    }
    if (intOr(record.toLevel, 0) !== intOr(record.fromLevel, 0) + 1) {
      record.status = 'cancelled';
      touchGame(game);
      throw new Error('level-up target is not the next level; level-up record cancelled');
    }
    if (record.toLevel > 20) {
      record.status = 'cancelled';
      touchGame(game);
      throw new Error('target level exceeds the level cap; level-up record cancelled');
    }
    if (intOr(ch.combat?.hp?.current, 1) <= 0) {
      throw new Error('cannot apply level-up while unconscious or dead (HP <= 0)');
    }
    const threshold = nextLevelXp(record.fromLevel);
    if (threshold == null || Math.max(0, intOr(ch.xp, 0)) < threshold) {
      throw new Error('not enough XP to apply level-up; the card stays pending');
    }

    const pendingChoices = Array.isArray(record.choices) && record.choices.length
      ? record.choices
      : (Array.isArray(record.entry?.choices) ? record.entry.choices : []);
    const resolvedProvided = isPlainObject(resolvedEntry);
    if (pendingChoices.length && !resolvedProvided) {
      throw new Error('level-up entry still has unresolved choices; resolve them with the character expert before applying');
    }
    let entry = null;
    if (resolvedProvided) entry = normalizeProgressionEntry(resolvedEntry, record.toLevel);
    if (!entry) entry = progressionEntryFor(ch, record.toLevel);
    if (!entry) {
      throw new Error('character card is missing the level-up route; ask the character expert to extend it');
    }
    if (Array.isArray(entry.choices) && entry.choices.length) {
      throw new Error('level-up entry still has unresolved choices; resolve them with the character expert before applying');
    }
    const unresolved = [];
    for (const choice of pendingChoices) {
      const id = oneLine(choice?.id, 60);
      if (!id) continue;
      if (id === 'subclass') {
        if (!entry.subclass) unresolved.push(id);
      } else if (!Object.prototype.hasOwnProperty.call(resolvedEntry, 'choices')) {
        unresolved.push(id);
      }
    }
    if (unresolved.length) {
      throw new Error(`level-up entry still has unresolved choices (${unresolved.join(', ')}); resolve them with the character expert before applying`);
    }
    // Only a complete entry may clear the record's pending choices.
    if (resolvedProvided) record.choices = [];
    record.entry = deepClone(entry);

    const oldConMod = abilityMod(ch.abilities?.con);
    const ruleset = characterRuleset(ch);
    const asi = isPlainObject(entry.asi) ? entry.asi : {};
    const asiTarget = ruleset.id === 'dnd5e' ? ch.abilities : (ch.attributes || (ch.attributes = {}));
    for (const key of ABILITY_KEYS) {
      if (!asi[key]) continue;
      const attr = (ruleset.attributes || []).find((entryAttr) => entryAttr.key === key);
      const cap = ruleset.id === 'dnd5e' ? 20 : Math.max(1, intOr(attr?.max, 100));
      asiTarget[key] = Math.min(cap, intOr(asiTarget[key], 10) + intOr(asi[key], 0));
    }
    syncCharacterAttributes(ch);
    ch.combat.initiative = abilityMod(ch.abilities?.dex);
    ch.senses.passivePerception = 10 + characterSkillBonus(ch, 'perception');
    ch.senses.passiveInsight = 10 + characterSkillBonus(ch, 'insight');

    const newConMod = abilityMod(ch.abilities?.con);
    const die = characterHitDie(ch);
    const hpGain = entry.hp != null
      ? entry.hp
      : Math.max(1, Math.floor(die / 2) + 1 + newConMod);
    ch.level = record.toLevel;
    const newLevel = ch.level;
    const retroactiveHp = (newConMod - oldConMod) * newLevel;
    const hp = ch.combat.hp;
    hp.max += hpGain + retroactiveHp;
    hp.current = Math.min(hp.max, hp.current + hpGain + retroactiveHp);
    if (ch.resources?.hp) ch.resources.hp = { ...hp };
    syncCharacterResources(ch);

    ch.proficiency.bonus = proficiencyBonus(newLevel);
    const hitDice = ch.combat.hitDice;
    hitDice.total = `${newLevel}d${die}`;
    hitDice.remaining = Math.min(newLevel, intOr(hitDice.remaining, newLevel) + 1);

    ch.features = uniqueStrings([...(ch.features || []), ...(entry.features || [])], 200, 200);
    const spells = ch.spells || (ch.spells = { ability: '', saveDC: 0, attackBonus: 0, cantrips: [], known: [], slots: {} });
    if (Array.isArray(entry.spells?.cantrips)) {
      spells.cantrips = uniqueStrings([...(spells.cantrips || []), ...entry.spells.cantrips], 40, 120);
    }
    if (Array.isArray(entry.spells?.known)) {
      spells.known = uniqueStrings([...(spells.known || []), ...entry.spells.known], 80, 120);
    }
    if (isPlainObject(entry.spells?.slots) && Object.keys(entry.spells.slots).length) {
      spells.slots = deepClone(entry.spells.slots);
    }
    const spellAbility = String(spells.ability || '').toLowerCase();
    if (ABILITY_KEYS.includes(spellAbility)) {
      spells.saveDC = characterSpellSaveDC(ch);
      spells.attackBonus = intOr(ch.proficiency.bonus, 2) + abilityMod(ch.abilities[spellAbility]);
    }
    if (entry.subclass) ch.subclass = entry.subclass;

    ch.updatedAt = nowIso();
    record.status = 'applied';
    record.appliedAt = nowIso();
    record.summary = levelUpSummaryText(ch, record.toLevel, entry);
    trimLevelUps(game);
    appendWorldLog(game, { kind: 'other', summary: record.summary, actors: [record.characterId] });
    pushChat(game, {
      role: 'system',
      characterId: record.characterId,
      text: record.summary,
      meta: { levelUp: true, levelUpId: record.id }
    });
    touchGame(game);
    return { levelUp: record, character: ch, summary: record.summary };
  }

  function cancelLevelUp(game, levelUpId) {
    const record = (game.levelUps || []).find((entry) => entry.id === levelUpId);
    if (!record) throw new Error('level-up record not found');
    if (record.status !== 'pending') throw new Error('only a pending level-up can be cancelled');
    record.status = 'cancelled';
    trimLevelUps(game);
    touchGame(game);
    return record;
  }

  function trimLevelUps(game) {
    if (!Array.isArray(game.levelUps)) return;
    // Never trim pending cards; cap applied/cancelled history to 200.
    const pending = game.levelUps.filter((record) => record.status === 'pending');
    const rest = game.levelUps.filter((record) => record.status !== 'pending');
    if (rest.length <= 200) return;
    game.levelUps = [...pending, ...rest.slice(rest.length - 200)];
  }
