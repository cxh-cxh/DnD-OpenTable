// Slice: 可选生存资源（饱腹/精力）状态、衰减、补充与阈值提示. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/survival.md
  function survivalRules(game) {
    const rules = game?.state?.campaign?.rules?.survival;
    return isPlainObject(rules) && rules.enabled === true ? rules : null;
  }

  function survivalEnabled(game) {
    return !!survivalRules(game);
  }

  function normalizeSurvivalRules(raw) {
    if (!isPlainObject(raw) || raw.enabled !== true) return null;
    return {
      enabled: true,
      ratePerHour: clamp(numberOr(raw.ratePerHour, SURVIVAL_RATE_PER_HOUR), 0, 24),
      lowThreshold: clamp(intOr(raw.lowThreshold, SURVIVAL_LOW_THRESHOLD), 1, 99)
    };
  }

  function survivalClockFor(game, characterId) {
    const thread = characterThread(game, characterId);
    if (thread) return thread.clock;
    const main = mainThreadOf(game);
    if (main) return main.clock;
    return normalizeThreadClock(worldClockSnapshot(game?.state?.world), { day: 1, minute: 480 });
  }

  function normalizeSurvivalEntry(raw, game, characterId, rules) {
    const src = isPlainObject(raw) ? raw : {};
    const hasValue = (value) => value !== undefined && value !== null && value !== '';
    const fallbackClock = survivalClockFor(game, characterId);
    const defaultRate = clamp(numberOr(rules?.ratePerHour, SURVIVAL_RATE_PER_HOUR), 0, 24);
    const lowThreshold = clamp(intOr(rules?.lowThreshold, SURVIVAL_LOW_THRESHOLD), 1, 99);
    const satietyMax = clamp(hasValue(src.satietyMax) ? intOr(src.satietyMax, SURVIVAL_MAX) : SURVIVAL_MAX, 1, SURVIVAL_MAX);
    const energyMax = clamp(hasValue(src.energyMax) ? intOr(src.energyMax, SURVIVAL_MAX) : SURVIVAL_MAX, 1, SURVIVAL_MAX);
    const entry = {
      satiety: clamp(hasValue(src.satiety) ? numberOr(src.satiety, satietyMax) : satietyMax, 0, satietyMax),
      energy: clamp(hasValue(src.energy) ? numberOr(src.energy, energyMax) : energyMax, 0, energyMax),
      satietyMax,
      energyMax,
      satietyRate: clamp(hasValue(src.satietyRate) ? numberOr(src.satietyRate, defaultRate) : defaultRate, 0, 24),
      energyRate: clamp(hasValue(src.energyRate) ? numberOr(src.energyRate, defaultRate) : defaultRate, 0, 24),
      lastSettledAt: normalizeThreadClock(src.lastSettledAt, fallbackClock),
      satietyLowSince: isPlainObject(src.satietyLowSince) ? normalizeThreadClock(src.satietyLowSince, fallbackClock) : null,
      energyLowSince: isPlainObject(src.energyLowSince) ? normalizeThreadClock(src.energyLowSince, fallbackClock) : null,
      satietyZeroSince: isPlainObject(src.satietyZeroSince) ? normalizeThreadClock(src.satietyZeroSince, fallbackClock) : null,
      energyZeroSince: isPlainObject(src.energyZeroSince) ? normalizeThreadClock(src.energyZeroSince, fallbackClock) : null,
      updatedAt: oneLine(src.updatedAt, 40) || nowIso()
    };
    if (entry.satiety >= lowThreshold) entry.satietyLowSince = null;
    if (entry.energy >= lowThreshold) entry.energyLowSince = null;
    if (entry.satiety > 0) entry.satietyZeroSince = null;
    if (entry.energy > 0) entry.energyZeroSince = null;
    return entry;
  }

  function normalizeSurvivalState(raw, game) {
    if (!survivalEnabled(game)) return {};
    const rules = survivalRules(game);
    const out = {};
    for (const id of Object.keys(game.characters || {})) {
      out[id] = normalizeSurvivalEntry(isPlainObject(raw) ? raw[id] : null, game, id, rules);
    }
    return out;
  }

  function ensureSurvivalEntry(game, characterId) {
    if (!survivalEnabled(game) || !game.characters?.[characterId]) return null;
    if (!isPlainObject(game.survival)) game.survival = {};
    if (!isPlainObject(game.survival[characterId])) {
      game.survival[characterId] = normalizeSurvivalEntry(null, game, characterId, survivalRules(game));
    }
    return game.survival[characterId];
  }

  function syncSurvivalState(game) {
    if (!game) return {};
    game.survival = normalizeSurvivalState(game.survival, game);
    return game.survival;
  }

  function setSurvivalEnabled(game, enabled) {
    if (!game) return false;
    const want = !!enabled;
    const current = survivalEnabled(game);
    if (current === want) {
      if (want) syncSurvivalState(game);
      return current;
    }
    if (campaignHasStarted(game)) {
      throw new Error('campaign has already started; survival resources are locked at setup');
    }
    game.state.campaign = isPlainObject(game.state.campaign) ? game.state.campaign : {};
    game.state.campaign.rules = isPlainObject(game.state.campaign.rules) ? game.state.campaign.rules : {};
    if (want) {
      game.state.campaign.rules.survival = normalizeSurvivalRules({
        enabled: true,
        ratePerHour: SURVIVAL_RATE_PER_HOUR,
        lowThreshold: SURVIVAL_LOW_THRESHOLD
      });
      game.survival = {};
      for (const id of Object.keys(game.characters || {})) ensureSurvivalEntry(game, id);
    } else {
      delete game.state.campaign.rules.survival;
      game.survival = {};
    }
    touchGame(game);
    return want;
  }

  function survivalLowThreshold(game) {
    return clamp(intOr(survivalRules(game)?.lowThreshold, SURVIVAL_LOW_THRESHOLD), 1, 99);
  }

  function survivalLabel(key, value, max, lowThreshold) {
    const n = Math.max(0, numberOr(value, 0));
    const m = Math.max(1, intOr(max, SURVIVAL_MAX));
    const threshold = clamp(intOr(lowThreshold, SURVIVAL_LOW_THRESHOLD), 1, 99);
    if (n <= 0) return key === 'satiety' ? '断粮' : '崩溃';
    if (n < threshold) return key === 'satiety' ? '虚弱' : '力竭';
    if (n < m * 0.5) return key === 'satiety' ? '饥饿' : '疲惫';
    if (n < m * 0.75) return '正常';
    return key === 'satiety' ? '饱足' : '充沛';
  }

  function survivalTone(key, value, max, lowThreshold) {
    const n = Math.max(0, numberOr(value, 0));
    const m = Math.max(1, intOr(max, SURVIVAL_MAX));
    const threshold = clamp(intOr(lowThreshold, SURVIVAL_LOW_THRESHOLD), 1, 99);
    if (n <= 0 || n < threshold) return 'danger';
    if (n < m * 0.5) return 'warn';
    return 'ok';
  }

  function survivalDurationText(minutes) {
    const n = Math.max(0, intOr(minutes, 0));
    if (n < 60) return `${n} 分钟`;
    const hours = Math.floor(n / 60);
    const rest = n % 60;
    return rest ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
  }

  function settleSurvivalResource(entry, key, minutes, fromClock, lowThreshold, multiplier = 1) {
    const rate = clamp(numberOr(entry[key + 'Rate'], 0), 0, 24);
    const before = Math.max(0, numberOr(entry[key], 0));
    if (rate <= 0) return { loss: 0, before, after: before };
    const factor = clamp(numberOr(multiplier, 1), 1, 2);
    const loss = Math.max(0, minutes * rate / 60 * factor);
    const after = Math.max(0, before - loss);
    entry[key] = after;
    const perMinute = rate / 60 * factor;
    if (before >= lowThreshold && after < lowThreshold) {
      const cross = Math.min(minutes, Math.max(1, Math.ceil((before - lowThreshold) / perMinute)));
      entry[key + 'LowSince'] = addWorldMinutes(fromClock, cross);
    } else if (after >= lowThreshold) {
      entry[key + 'LowSince'] = null;
    } else if (!entry[key + 'LowSince']) {
      entry[key + 'LowSince'] = { day: fromClock.day, minute: fromClock.minute };
    }
    if (before > 0 && after <= 0) {
      const cross = Math.min(minutes, Math.max(1, Math.ceil(before / perMinute)));
      entry[key + 'ZeroSince'] = addWorldMinutes(fromClock, cross);
    } else if (after > 0) {
      entry[key + 'ZeroSince'] = null;
    } else if (!entry[key + 'ZeroSince']) {
      entry[key + 'ZeroSince'] = { day: fromClock.day, minute: fromClock.minute };
    }
    return { loss, before, after };
  }

  function settleCharacterSurvival(game, characterId, toClock, options) {
    if (!survivalEnabled(game) || !game.characters?.[characterId]) return null;
    const entry = ensureSurvivalEntry(game, characterId);
    if (!entry) return null;
    const from = normalizeThreadClock(entry.lastSettledAt, survivalClockFor(game, characterId));
    const target = normalizeThreadClock(toClock, from);
    const minutes = diffWorldClock(from, target);
    if (minutes <= 0) return null;
    const mode = options?.mode === 'paused' ? 'paused' : 'normal';
    if (mode === 'paused') {
      entry.lastSettledAt = target;
      entry.updatedAt = nowIso();
      return {
        characterId,
        minutes,
        satietyLoss: 0,
        energyLoss: 0,
        satietyBefore: entry.satiety,
        energyBefore: entry.energy
      };
    }
    const lowThreshold = survivalLowThreshold(game);
    const satiety = settleSurvivalResource(entry, 'satiety', minutes, from, lowThreshold, options?.multiplier);
    const energy = settleSurvivalResource(entry, 'energy', minutes, from, lowThreshold, options?.multiplier);
    entry.lastSettledAt = target;
    entry.updatedAt = nowIso();
    return {
      characterId,
      minutes,
      satietyLoss: satiety.loss,
      energyLoss: energy.loss,
      satietyBefore: satiety.before,
      energyBefore: energy.before
    };
  }

  function advanceSurvivalClock(game, characterId, toClock) {
    if (!survivalEnabled(game) || !game.characters?.[characterId]) return null;
    const entry = ensureSurvivalEntry(game, characterId);
    if (!entry) return null;
    const target = normalizeThreadClock(toClock, entry.lastSettledAt);
    if (diffWorldClock(entry.lastSettledAt, target) < 0) return null;
    entry.lastSettledAt = target;
    entry.updatedAt = nowIso();
    return entry;
  }

  function settleCharacterAt(game, characterId, toClock, options) {
    const wait = game.waits?.[characterId];
    if (!wait) return settleCharacterSurvival(game, characterId, toClock, options);
    const cap = waitEffectiveUntil(wait);
    const target = diffWorldClock(cap, toClock) > 0 ? cap : toClock;
    if (wait.survivalMode === 'paused') return advanceSurvivalClock(game, characterId, target);
    return settleCharacterSurvival(game, characterId, target, options);
  }

  function settleThreadSurvival(game, thread, toClock, options) {
    settleThreadStatuses(game, thread, toClock);
    if (!survivalEnabled(game) || !thread) return [];
    const out = uniqueStrings(thread.present, 24, 80)
      .map((id) => settleCharacterAt(game, id, toClock, options))
      .filter(Boolean);
    refreshAllWaitInterrupts(game);
    return out;
  }

  function settleAllSurvival(game) {
    settleAllStatuses(game);
    if (!survivalEnabled(game)) return [];
    const out = [];
    for (const id of Object.keys(game.characters || {})) {
      const thread = characterThread(game, id);
      const clock = thread?.clock || mainThreadOf(game)?.clock || worldClockSnapshot(game.state.world);
      const result = settleCharacterAt(game, id, clock);
      if (result) out.push(result);
    }
    refreshAllWaitInterrupts(game);
    return out;
  }

  function applySurvivalDelta(entry, key, delta, atClock, lowThreshold) {
    const max = clamp(intOr(entry[key + 'Max'], SURVIVAL_MAX), 1, SURVIVAL_MAX);
    const before = clamp(numberOr(entry[key], 0), 0, max);
    const after = clamp(before + numberOr(delta, 0), 0, max);
    const threshold = clamp(intOr(lowThreshold, SURVIVAL_LOW_THRESHOLD), 1, 99);
    entry[key] = after;
    if (before >= threshold && after < threshold) entry[key + 'LowSince'] = atClock;
    else if (after >= threshold) entry[key + 'LowSince'] = null;
    else if (!entry[key + 'LowSince']) entry[key + 'LowSince'] = atClock;
    if (before > 0 && after <= 0) entry[key + 'ZeroSince'] = atClock;
    else if (after > 0) entry[key + 'ZeroSince'] = null;
    else if (!entry[key + 'ZeroSince']) entry[key + 'ZeroSince'] = atClock;
    return after - before;
  }

  function recoverSurvival(game, characterId, changes, atClock) {
    if (!survivalEnabled(game)) return null;
    const entry = ensureSurvivalEntry(game, characterId);
    if (!entry) return null;
    const at = normalizeThreadClock(atClock, survivalClockFor(game, characterId));
    settleCharacterSurvival(game, characterId, at);
    const lowThreshold = survivalLowThreshold(game);
    const out = { satiety: 0, energy: 0, entry };
    if (changes?.satiety !== undefined) {
      out.satiety = applySurvivalDelta(entry, 'satiety', changes.satiety, at, lowThreshold);
    }
    if (changes?.energy !== undefined) {
      out.energy = applySurvivalDelta(entry, 'energy', changes.energy, at, lowThreshold);
    }
    entry.updatedAt = nowIso();
    touchGame(game);
    return out;
  }

  function survivalRestEnergy(rest, minutes) {
    if (rest === 'long') return SURVIVAL_LONG_REST_ENERGY;
    if (rest === 'short') {
      return clamp(SURVIVAL_SHORT_REST_PER_HOUR * Math.max(0, numberOr(minutes, 0)) / 60, 0, SURVIVAL_MAX);
    }
    return 0;
  }

  function survivalWaitRecovery(wait, atClock) {
    const total = diffWorldClock(wait.startedAt, wait.until);
    const elapsed = clamp(diffWorldClock(wait.startedAt, atClock), 0, total);
    const fraction = total > 0 ? elapsed / total : 0;
    const satietyBase = wait.satietyRecovery == null ? 0 : wait.satietyRecovery;
    const energyBase = wait.energyRecovery == null ? survivalRestEnergy(wait.rest, total) : wait.energyRecovery;
    return {
      satiety: satietyBase * fraction,
      energy: energyBase * fraction,
      fraction
    };
  }

  function waitSurvivalInterruptAt(game, characterId, wait, fromClock) {
    if (!survivalEnabled(game) || !wait || wait.travel || wait.reading) return null;
    if (wait.survivalMode === 'paused') return null;
    const entry = ensureSurvivalEntry(game, characterId);
    if (!entry) return null;
    const anchor = fromClock
      ? (diffWorldClock(wait.startedAt, fromClock) > 0 ? fromClock : wait.startedAt)
      : wait.startedAt;
    if (diffWorldClock(anchor, wait.until) <= 0) return null;
    settleCharacterSurvival(game, characterId, anchor);
    const threshold = survivalLowThreshold(game);
    const total = Math.max(1, diffWorldClock(anchor, wait.until));
    const remainingRecovery = {
      satiety: Math.max(0, numberOr(wait.recoveryTotal?.satiety, 0) - numberOr(wait.recoveryApplied?.satiety, 0)),
      energy: Math.max(0, numberOr(wait.recoveryTotal?.energy, 0) - numberOr(wait.recoveryApplied?.energy, 0))
    };
    let earliest = null;
    for (const key of ['satiety', 'energy']) {
      const decayRate = clamp(numberOr(entry[key + 'Rate'], 0), 0, 24) / 60;
      const recoveryRate = clamp(remainingRecovery[key], 0, SURVIVAL_MAX) / total;
      const netRate = decayRate - recoveryRate;
      if (netRate <= 0) continue;
      const value = Math.max(0, numberOr(entry[key], 0));
      const minutes = value > threshold ? Math.ceil((value - threshold) / netRate) : 0;
      const at = addWorldMinutes(anchor, Math.max(0, minutes));
      if (!earliest || diffWorldClock(at, earliest) > 0) earliest = at;
    }
    if (!earliest) return null;
    if (diffWorldClock(anchor, earliest) < WAIT_INTERRUPT_GRACE_MINUTES) {
      earliest = addWorldMinutes(anchor, WAIT_INTERRUPT_GRACE_MINUTES);
    }
    if (diffWorldClock(anchor, earliest) >= total) return null;
    return earliest;
  }

  function refreshWaitInterruptAt(game, characterId) {
    const id = oneLine(characterId, 80);
    const wait = id ? game?.waits?.[id] : null;
    if (!wait) return null;
    const clock = characterThread(game, id)?.clock || mainThreadOf(game)?.clock || worldClockSnapshot(game?.state?.world);
    wait.interruptAt = waitSurvivalInterruptAt(game, id, wait, clock);
    return wait.interruptAt;
  }

  function refreshAllWaitInterrupts(game) {
    for (const id of Object.keys(game?.waits || {})) refreshWaitInterruptAt(game, id);
  }

  function settleWaitSegment(game, characterId, wait, atClock) {
    if (!survivalEnabled(game) || !wait || !game.characters?.[characterId]) return null;
    const at = normalizeThreadClock(atClock, wait.until);
    const total = Math.max(1, intOr(wait.totalMinutes, diffWorldClock(wait.startedAt, wait.until)));
    const elapsed = clamp(diffWorldClock(wait.startedAt, at), 0, total);
    const fraction = total > 0 ? elapsed / total : 0;
    if (wait.survivalMode === 'paused') advanceSurvivalClock(game, characterId, at);
    else settleCharacterSurvival(game, characterId, at);
    const entry = ensureSurvivalEntry(game, characterId);
    if (!entry) return null;
    const lowThreshold = survivalLowThreshold(game);
    const out = { satiety: 0, energy: 0, entry };
    if (!isPlainObject(wait.recoveryApplied)) wait.recoveryApplied = { satiety: 0, energy: 0 };
    for (const key of ['satiety', 'energy']) {
      const target = clamp(numberOr(wait.recoveryTotal?.[key], 0) * fraction, 0, SURVIVAL_MAX);
      const applied = clamp(numberOr(wait.recoveryApplied[key], 0), 0, SURVIVAL_MAX);
      const delta = target - applied;
      if (Math.abs(delta) < 0.0001) continue;
      out[key] = applySurvivalDelta(entry, key, delta, at, lowThreshold);
      wait.recoveryApplied[key] = target;
    }
    entry.updatedAt = nowIso();
    return out;
  }

  function shrinkWaitRecovery(wait, atClock) {
    const total = Math.max(1, intOr(wait.totalMinutes, diffWorldClock(wait.startedAt, wait.until)));
    const elapsed = clamp(diffWorldClock(wait.startedAt, atClock), 0, total);
    const remaining = Math.max(0, total - elapsed);
    const applied = isPlainObject(wait.recoveryApplied) ? wait.recoveryApplied : { satiety: 0, energy: 0 };
    return {
      totalMinutes: remaining,
      remainingMinutes: remaining,
      recoveryTotal: {
        satiety: Math.max(0, numberOr(wait.recoveryTotal?.satiety, 0) - numberOr(applied.satiety, 0)),
        energy: Math.max(0, numberOr(wait.recoveryTotal?.energy, 0) - numberOr(applied.energy, 0))
      }
    };
  }

  function settleWaitSurvival(game, characterId, wait, atClock) {
    if (!survivalEnabled(game) || !wait || !game.characters?.[characterId]) return null;
    const at = normalizeThreadClock(atClock, wait.until);
    const hasRest = !!wait.rest || wait.satietyRecovery != null || wait.energyRecovery != null
      || numberOr(wait.recoveryTotal?.satiety, 0) > 0 || numberOr(wait.recoveryTotal?.energy, 0) > 0;
    if (!hasRest) {
      if (wait.survivalMode === 'paused') advanceSurvivalClock(game, characterId, at);
      else settleCharacterSurvival(game, characterId, at);
      return null;
    }
    const recoveryAt = diffWorldClock(wait.until, at) > 0 ? wait.until : at;
    const recovered = settleWaitSegment(game, characterId, wait, recoveryAt);
    if (diffWorldClock(recoveryAt, at) > 0) {
      if (wait.survivalMode === 'paused') advanceSurvivalClock(game, characterId, at);
      else settleCharacterSurvival(game, characterId, at);
    }
    return recovered;
  }

  function normalizeSurvivalUpkeep(raw) {
    const out = new Map();
    for (const entry of Array.isArray(raw) ? raw : []) {
      const characterId = slugify(entry?.characterId || entry?.character_id || entry?.id || '');
      if (!characterId) continue;
      const satiety = clamp(numberOr(entry?.satiety, 0), 0, SURVIVAL_MAX);
      const energy = clamp(numberOr(entry?.energy, 0), 0, SURVIVAL_MAX);
      if (!satiety && !energy) continue;
      out.set(characterId, { characterId, satiety, energy });
    }
    return [...out.values()].slice(0, 24);
  }

  function applyClassicTimeSkipSettlement(game, record, actual) {
    const main = mainThreadOf(game);
    if (!main) return { wakes: [], recoveries: [], fraction: 0 };
    const wakes = [];
    for (const id of waitingCharacterIds(game, main)) {
      const wait = game.waits?.[id];
      if (!wait) continue;
      const at = diffWorldClock(record.from, wait.until) > 0 ? record.from : wait.until;
      const wake = clearCharacterWait(game, id, { reason: 'until', at, note: 'time skip' });
      if (wake) wakes.push(wake);
    }
    settleThreadSurvival(game, main, actual);
    const requested = Math.max(1, diffWorldClock(record.from, record.to));
    const actualDuration = Math.max(0, diffWorldClock(record.from, actual));
    const fraction = clamp(actualDuration / requested, 0, 1);
    const recoveries = [];
    for (const upkeep of record.survivalUpkeep || []) {
      if (!main.present.includes(upkeep.characterId)) continue;
      const recovery = recoverSurvival(game, upkeep.characterId, {
        satiety: (upkeep.satiety || 0) * fraction,
        energy: (upkeep.energy || 0) * fraction
      }, actual);
      if (recovery) recoveries.push({ characterId: upkeep.characterId, ...recovery });
    }
    touchGame(game);
    return { wakes, recoveries, fraction, kind: 'time-skip' };
  }

  function applyTimeSkipOutcome(game, record, actual) {
    const kind = record?.kind || 'time-skip';
    if (kind === 'travel') return applyTravelTimeSkipOutcome(game, record, actual);
    if (!survivalEnabled(game)) return { wakes: [], recoveries: [], fraction: 0, kind };
    if (kind !== 'wait') return applyClassicTimeSkipSettlement(game, record, actual);
    const main = mainThreadOf(game);
    if (!main) return { wakes: [], recoveries: [], fraction: 0, kind };
    const wakes = [];
    for (const id of waitingCharacterIds(game, main)) {
      const wait = game.waits?.[id];
      if (!wait) continue;
      const at = diffWorldClock(record.from, wait.until) > 0 ? record.from : wait.until;
      const wake = clearCharacterWait(game, id, { reason: 'until', at, note: 'long wait skip' });
      if (wake) wakes.push(wake);
    }
    const requested = Math.max(1, diffWorldClock(record.from, record.to));
    const actualDuration = Math.max(0, diffWorldClock(record.from, actual));
    const fraction = clamp(actualDuration / requested, 0, 1);
    const participants = uniqueStrings(record.wait?.participants, 24, 80)
      .filter((id) => main.present.includes(id) && game.characters[id]);
    const targets = participants.length ? participants : main.present.slice();
    const template = normalizeCharacterWait({
      activity: record.wait?.activity || record.reason || 'long wait',
      startedAt: record.from,
      until: record.to,
      rest: record.wait?.rest,
      satietyRecovery: record.wait?.satietyRecovery,
      energyRecovery: record.wait?.energyRecovery,
      tier: 'long',
      selfSufficient: true,
      survivalMode: 'paused'
    }, record.from);
    const recoveries = [];
    for (const id of targets) {
      const wait = template ? normalizeCharacterWait(deepClone(template), record.from) : null;
      const result = wait
        ? settleWaitSegment(game, id, wait, actual)
        : advanceSurvivalClock(game, id, actual);
      if (result) recoveries.push({ characterId: id, satiety: result.satiety, energy: result.energy });
      delete game.pausedWaits?.[id];
      game.lastWakes[id] = {
        reason: diffWorldClock(actual, record.to) < 0 ? 'interrupt' : 'until',
        at: normalizeThreadClock(actual, record.to),
        activity: record.wait?.activity || record.reason || 'long wait',
        note: 'long wait'
      };
    }
    touchGame(game);
    return { wakes, recoveries, fraction, kind };
  }

  function applyTimeSkipSurvivalSettlement(game, record, actual) {
    return applyTimeSkipOutcome(game, record, actual);
  }

  function survivalDisplayValue(value) {
    return Math.max(0, Math.round(numberOr(value, 0)));
  }

  function survivalEntrySummary(game, characterId) {
    if (!survivalEnabled(game)) return null;
    const entry = ensureSurvivalEntry(game, characterId);
    if (!entry) return null;
    const clock = survivalClockFor(game, characterId);
    const lowThreshold = survivalLowThreshold(game);
    const lowMinutes = (since) => (since ? Math.max(0, diffWorldClock(since, clock)) : 0);
    return {
      satiety: survivalDisplayValue(entry.satiety),
      satietyMax: entry.satietyMax,
      satietyLabel: survivalLabel('satiety', entry.satiety, entry.satietyMax, lowThreshold),
      satietyTone: survivalTone('satiety', entry.satiety, entry.satietyMax, lowThreshold),
      satietyLowMinutes: lowMinutes(entry.satietyLowSince),
      satietyZeroMinutes: lowMinutes(entry.satietyZeroSince),
      satietyRate: entry.satietyRate,
      energy: survivalDisplayValue(entry.energy),
      energyMax: entry.energyMax,
      energyLabel: survivalLabel('energy', entry.energy, entry.energyMax, lowThreshold),
      energyTone: survivalTone('energy', entry.energy, entry.energyMax, lowThreshold),
      energyLowMinutes: lowMinutes(entry.energyLowSince),
      energyZeroMinutes: lowMinutes(entry.energyZeroSince),
      energyRate: entry.energyRate
    };
  }
