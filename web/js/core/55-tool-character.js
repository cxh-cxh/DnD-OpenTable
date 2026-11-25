// Slice: toolCharacter. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/characters-and-adaptation.md
  function toolCharacter(game, args) {
    const action = String(args.action || 'list');
    const thread = activeThread(game);
    const targetId = args.id ? slugify(args.id) : '';
    if (thread && targetId && !thread.present.includes(targetId) && !characterThread(game, targetId)) {
      thread.present.push(targetId);
    }
    if (thread && ['show', 'set', 'damage', 'heal', 'xp'].includes(action) && args.id && !thread.present.includes(slugify(args.id))) {
      throw new Error(`${args.id} is not in the current line (${thread.name}); character changes must happen in their scene`);
    }
    if (action === 'list') {
      const ids = thread
        ? thread.present
        : (game.state.party.length ? game.state.party : Object.keys(game.characters));
      const lines = ids.map((id) => {
        const ch = game.characters[id];
        if (!ch) return `${id}: missing sheet`;
        const p = game.players[id] || {};
        settleCharacterSurvival(game, id, survivalClockFor(game, id));
        const survival = survivalEntrySummary(game, id);
        const survivalText = survival ? `\t饱腹 ${survival.satiety}\t精力 ${survival.energy}` : '';
        return `${id}\t${ch.name}\t${ch.race} ${ch.class} ${ch.level}\tHP ${ch.combat.hp.current}/${ch.combat.hp.max}\tAC ${ch.combat.ac}\t${CONTROLLER_LABELS[p.controller] || '?'}${survivalText}`;
      });
      touchGame(game);
      return toolResult(true, lines.join('\n'));
    }
    if (action === 'show') {
      const ch = characterById(game, args.id);
      settleCharacterSurvival(game, ch.id, survivalClockFor(game, ch.id));
      const payload = deepClone(ch);
      const survival = survivalEntrySummary(game, ch.id);
      if (survival) payload.survival = survival;
      touchGame(game);
      return toolResult(true, JSON.stringify(payload, null, 2));
    }
    if (action === 'create') {
      if (campaignHasStarted(game)) {
        throw new Error('campaign has already started; player/AI controllers and the roster are fixed at setup');
      }
      if (args.controller === 'human' && activeHumans(game).length) {
        throw new Error('this campaign already has a human character; additional characters must be AI or DM-controlled');
      }
      const id = slugify(args.id || args.name || '');
      if (!id) throw new Error('id or name is required');
      if (game.characters[id]) throw new Error(`character already exists: ${id}`);
      const ch = newCharacter(id, {
        name: args.name || id,
        race: args.race,
        class: args.class || args.klass,
        level: args.level,
        abilities: args.abilities,
        player: args.controller === 'ai' ? 'subagent' : args.controller === 'human' ? 'You' : ''
      });
      game.characters[ch.id] = ch;
      ensureSurvivalEntry(game, ch.id);
      if (!game.state.party.includes(ch.id)) game.state.party.push(ch.id);
      game.players[ch.id] = {
        controller: ['human', 'ai', 'dm'].includes(args.controller) ? args.controller : 'dm',
        enabled: args.controller === 'ai',
        api: null
      };
      if (thread) thread.present.push(ch.id);
      ensureThreads(game);
      touchGame(game);
      return toolResult(true, `created ${ch.id} — ${ch.name}, ${ch.race} ${ch.class} ${ch.level}, HP ${ch.combat.hp.max}, AC ${ch.combat.ac}`);
    }
    if (action === 'set') {
      const ch = characterById(game, args.id);
      if (!args.path) throw new Error('path is required (example: combat.ac)');
      const old = setCharacterPath(ch, args.path, deepClone(args.value));
      touchGame(game);
      return toolResult(true, `${ch.id}.${args.path}: ${JSON.stringify(old)} → ${JSON.stringify(args.value)}`);
    }
    if (action === 'damage' || action === 'heal') {
      const ch = characterById(game, args.id);
      const res = action === 'damage' ? applyDamage(ch, args.amount) : applyHeal(ch, args.amount);
      touchGame(game);
      const note = action === 'damage' && res.dropped ? ' ⚠ at 0 HP — unconscious; death saves at the start of each turn.' : '';
      return toolResult(true, `${ch.name}: HP ${res.current}/${res.max}${res.temp ? ` (temp ${res.temp})` : ''}${note}`);
    }
    if (action === 'xp') {
      const ch = characterById(game, args.id);
      const res = addCharacterXp(ch, args.amount);
      touchGame(game);
      let extra = '';
      if (res.nextLevel) extra = ` level ${res.nextLevel} threshold is ${res.nextThreshold} XP — level-up pending DM approval.`;
      return toolResult(true, `${ch.name}: +${args.amount} XP → ${res.xp} total.${extra}`);
    }
    throw new Error(`unknown character action: ${action}`);
  }
