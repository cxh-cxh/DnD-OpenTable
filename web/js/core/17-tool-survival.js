// Slice: toolSurvival（饱腹/精力补充、修正与速率）. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/survival.md
  function survivalSummaryText(summary) {
    if (!summary) return '';
    const duration = (minutes) => (minutes ? `，已持续 ${survivalDurationText(minutes)}` : '');
    const rates = summary.satietyRate !== SURVIVAL_RATE_PER_HOUR || summary.energyRate !== SURVIVAL_RATE_PER_HOUR
      ? ` · 速率 饱腹 ${summary.satietyRate}/h、精力 ${summary.energyRate}/h`
      : '';
    return `饱腹 ${summary.satiety}/${summary.satietyMax}（${summary.satietyLabel}${duration(summary.satietyZeroMinutes || summary.satietyLowMinutes)}） · 精力 ${summary.energy}/${summary.energyMax}（${summary.energyLabel}${duration(summary.energyZeroMinutes || summary.energyLowMinutes)}）${rates}`;
  }

  function toolSurvival(game, args) {
    if (!survivalEnabled(game)) throw new Error('survival mechanics are disabled in this campaign');
    const action = String(args.action || 'list');
    const thread = activeThread(game);
    if (action === 'list') {
      const ids = args.character_id
        ? [slugify(args.character_id)]
        : (thread ? thread.present : (game.state.party.length ? game.state.party : Object.keys(game.characters)));
      const lines = ids.map((id) => {
        const ch = game.characters[id];
        if (!ch) return `${id}: missing sheet`;
        settleCharacterSurvival(game, id, survivalClockFor(game, id));
        return `${ch.id} (${ch.name}) — ${survivalSummaryText(survivalEntrySummary(game, id))}`;
      });
      touchGame(game);
      return toolResult(true, lines.join('\n'));
    }

    if (!args.character_id) throw new Error(`${action} requires character_id`);
    const ch = characterById(game, args.character_id);
    const note = oneLine(args.note, 300);
    const noteText = note ? `（${note}）` : '';
    const clock = survivalClockFor(game, ch.id);
    settleCharacterSurvival(game, ch.id, clock);

    if (action === 'adjust') {
      const changes = {};
      if (args.satiety !== undefined) changes.satiety = intOr(args.satiety, 0);
      if (args.energy !== undefined) changes.energy = intOr(args.energy, 0);
      if (changes.satiety === undefined && changes.energy === undefined) {
        throw new Error('adjust requires satiety and/or energy');
      }
      const before = survivalEntrySummary(game, ch.id);
      const res = recoverSurvival(game, ch.id, changes, clock);
      refreshWaitInterruptAt(game, ch.id);
      const after = survivalEntrySummary(game, ch.id);
      const delta = `饱腹 ${before?.satiety ?? '?'}→${after.satiety} (${res.satiety >= 0 ? '+' : ''}${Math.round(res.satiety)}) · 精力 ${before?.energy ?? '?'}→${after.energy} (${res.energy >= 0 ? '+' : ''}${Math.round(res.energy)})`;
      return toolResult(true, `${ch.name} — ${delta}${noteText}\n${survivalSummaryText(after)}`);
    }

    if (action === 'set') {
      const entry = ensureSurvivalEntry(game, ch.id);
      const changes = {};
      if (args.satiety !== undefined) {
        changes.satiety = clamp(intOr(args.satiety, 0), 0, entry.satietyMax) - entry.satiety;
      }
      if (args.energy !== undefined) {
        changes.energy = clamp(intOr(args.energy, 0), 0, entry.energyMax) - entry.energy;
      }
      if (changes.satiety === undefined && changes.energy === undefined) {
        throw new Error('set requires satiety and/or energy');
      }
      const res = recoverSurvival(game, ch.id, changes, clock);
      refreshWaitInterruptAt(game, ch.id);
      const after = survivalEntrySummary(game, ch.id);
      return toolResult(true, `${ch.name} — 饱腹 ${after.satiety}/${after.satietyMax} · 精力 ${after.energy}/${after.energyMax}（${res.satiety >= 0 ? '+' : ''}${Math.round(res.satiety)}，${res.energy >= 0 ? '+' : ''}${Math.round(res.energy)}）${noteText}\n${survivalSummaryText(after)}`);
    }

    if (action === 'rate') {
      const entry = ensureSurvivalEntry(game, ch.id);
      if (args.satiety_rate === undefined && args.energy_rate === undefined) {
        throw new Error('rate requires satiety_rate and/or energy_rate');
      }
      if (args.satiety_rate !== undefined) entry.satietyRate = clamp(numberOr(args.satiety_rate, entry.satietyRate), 0, 24);
      if (args.energy_rate !== undefined) entry.energyRate = clamp(numberOr(args.energy_rate, entry.energyRate), 0, 24);
      entry.updatedAt = nowIso();
      refreshWaitInterruptAt(game, ch.id);
      touchGame(game);
      return toolResult(true, `${ch.name} — 速率 饱腹 ${entry.satietyRate}/h、精力 ${entry.energyRate}/h${noteText}`);
    }

    throw new Error(`unknown survival action: ${action}`);
  }
