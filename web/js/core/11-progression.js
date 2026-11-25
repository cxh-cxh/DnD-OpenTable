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

  function progressionEntryFor(ch, level) {
    const target = intOr(level, 0);
    if (target < 2 || target > 20) return null;
    return normalizeProgression(ch?.progression)[String(target)] || null;
  }
