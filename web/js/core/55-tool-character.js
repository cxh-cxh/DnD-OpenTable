// Slice: toolCharacter. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/characters-and-adaptation.md
  // character xp 的发放目标：id/ids/all_present；all_present = 当前线在场且未等待。
  function characterXpTargetIds(game, args, thread) {
    if (args.all_present === true) {
      const ids = activeCharacterIds(game, thread);
      if (!ids.length) throw new Error('all_present XP target has no active characters on this line');
      return ids;
    }
    const raw = [];
    if (args.id) raw.push(args.id);
    if (Array.isArray(args.ids)) raw.push(...args.ids);
    else if (args.ids) raw.push(args.ids);
    const ids = uniqueStrings(raw.map((id) => slugify(id)), 80, 80);
    if (!ids.length) throw new Error('character xp requires a target: id, ids, or all_present');
    return ids;
  }

  // 单次 character xp 的解析与发放。事件/任务复用 44-xp-awards 的 claim/audit 格式；
  // 手动 XP 只写 audit 条目，不写 claim，也不写 state.session.xpAwarded。
  function characterXp(game, args) {
    const a = isPlainObject(args) ? args : {};
    const thread = activeThread(game);
    const threadId = thread?.id || game.state.activeThreadId || 'main';
    const planSession = currentPlanSession(game);
    const sessionNumber = intOr(game.state.session.number, intOr(planSession?.number, 0));
    const hasEvent = a.event_id !== undefined && a.event_id !== null && a.event_id !== '';
    const hasQuest = a.quest_id !== undefined && a.quest_id !== null && a.quest_id !== '';
    const hasAmount = a.amount !== undefined && a.amount !== null && a.amount !== '';
    if (hasEvent && hasQuest) {
      throw new Error('character xp must specify at most one of event_id or quest_id');
    }

    let award;
    let claimKey = '';
    if (hasEvent) {
      const eventId = oneLine(a.event_id, 120);
      const events = Array.isArray(planSession?.keyEvents) ? planSession.keyEvents : [];
      const event = events.find((entry) => oneLine(entry?.id, 120) === eventId);
      if (!event) throw new Error(`event not found in the current session plan: ${eventId}`);
      if (isSessionEventClaimed(game, sessionNumber, event)) {
        throw new Error(`event XP already claimed this session: ${eventId}`);
      }
      award = {
        source: 'event',
        eventId,
        kind: oneLine(event?.kind, 40),
        questId: '',
        scope: 'ids',
        xp: intOr(event?.xp, 0),
        recipientIds: characterXpTargetIds(game, a, thread),
        note: oneLine(a.note, 500)
      };
    } else if (hasQuest) {
      const questId = oneLine(a.quest_id, 80);
      const quest = resolveQuestForXp(game, threadId, questId);
      if (!quest) throw new Error(`quest not found: ${questId}`);
      if (quest.status !== 'completed') {
        throw new Error(`quest XP requires a completed quest: ${questId} (${quest.status})`);
      }
      const rootId = questRootId(quest);
      if (isPlainObject(game.questXpClaims?.[rootId])) {
        throw new Error(`quest XP already claimed: ${rootId}`);
      }
      const scope = XP_SCOPES.includes(a.scope) ? a.scope
        : (XP_SCOPES.includes(quest.xpScope) ? quest.xpScope : 'party');
      let recipientIds;
      if (scope === 'participants') {
        if (!roundForThread(game, threadId)) {
          throw new Error('quest XP participants scope requires an active round; use party or ids outside a round');
        }
        recipientIds = roundXpRecipients(roundForThread(game, threadId));
        if (!recipientIds.length) {
          throw new Error('quest XP participants scope requires at least one round participant');
        }
      } else {
        const ids = uniqueStrings(Array.isArray(a.ids) ? a.ids : (a.ids ? [a.ids] : []), 80, 80).map(slugify);
        recipientIds = questXpRecipients(game, scope, ids, []);
      }
      award = {
        source: 'quest',
        eventId: '',
        kind: '',
        questId,
        scope,
        xp: intOr(quest.xp, 0),
        recipientIds,
        note: oneLine(a.note, 500)
      };
      claimKey = rootId;
    } else {
      if (!hasAmount) throw new Error('character xp requires amount, event_id, or quest_id');
      award = {
        source: 'manual',
        eventId: '',
        kind: '',
        questId: '',
        scope: 'ids',
        xp: intOr(a.amount, 0),
        recipientIds: characterXpTargetIds(game, a, thread),
        note: oneLine(a.note, 500)
      };
    }

    if (hasAmount) award.xp = intOr(a.amount, 0);
    if (award.xp < 0) throw new Error('xp cannot be negative');
    assertKnownRecipients(game, award.recipientIds);

    const results = [];
    let claim = null;
    if (award.source === 'manual') {
      game.xpAwards = Array.isArray(game.xpAwards) ? game.xpAwards : [];
      const totals = {};
      for (const id of award.recipientIds) {
        const ch = game.characters[id];
        const res = addCharacterXp(ch, award.xp);
        totals[id] = award.xp;
        results.push({
          id,
          xp: res.xp,
          nextThreshold: nextLevelXp(ch.level),
          canLevelUp: canLevelUp(ch)
        });
      }
      game.xpAwards.push({
        id: uid('xp'),
        ts: nowIso(),
        sessionNumber,
        threadId,
        roundNumber: 0,
        awards: [{
          source: 'manual',
          eventId: '',
          kind: '',
          questId: '',
          scope: 'ids',
          xp: intOr(award.xp, 0),
          recipientIds: [...(award.recipientIds || [])],
          note: oneLine(award.note, 500)
        }],
        totals: deepClone(totals)
      });
      if (game.xpAwards.length > MAX_XP_AWARDS) {
        game.xpAwards.splice(0, game.xpAwards.length - MAX_XP_AWARDS);
      }
      touchGame(game);
    } else {
      const totals = {};
      for (const id of award.recipientIds) totals[id] = award.xp;
      applyXpAwards(game, { awards: [award], totals }, { threadId });
      for (const id of award.recipientIds) {
        const ch = game.characters[id];
        results.push({
          id,
          xp: intOr(ch.xp, 0),
          nextThreshold: nextLevelXp(ch.level),
          canLevelUp: canLevelUp(ch)
        });
      }
      claim = award.source === 'event'
        ? (game.sessionEventClaims?.[sessionNumber]?.[award.eventId] || null)
        : (game.questXpClaims?.[claimKey] || null);
    }
    return { results, claim };
  }

  function toolCharacter(game, args) {
    const action = String(args.action || 'list');
    const thread = activeThread(game);
    const targetId = args.id ? slugify(args.id) : '';
    if (thread && targetId && action !== 'xp' && action !== 'levelup' && !thread.present.includes(targetId) && !characterThread(game, targetId)) {
      thread.present.push(targetId);
    }
    if (thread && ['show', 'set', 'damage', 'heal', 'status', 'revive'].includes(action) && args.id && !thread.present.includes(slugify(args.id))) {
      throw new Error(`${args.id} is not in the current line (${thread.name}); character changes must happen in their scene`);
    }
    const reconcileBattle = () => {
      if (thread?.round?.mode === 'battle') reconcileBattleOrder(game, thread.id);
    };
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
        rulesetId: rulesetFor(game).id,
        race: args.race,
        class: args.class || args.klass,
        level: args.level,
        abilities: args.abilities,
        attributes: args.attributes,
        resources: args.resources,
        skills: args.skills,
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
    if (action === 'revive') {
      const ch = characterById(game, args.id);
      if (openRoundThread(game)) {
        throw new Error('revive can only be used outside an active round; resolve or close it first');
      }
      const method = ['scroll', 'temple', 'dark_ritual', 'other'].includes(args.method) ? args.method : '';
      if (!method) throw new Error('revive requires method: scroll / temple / dark_ritual / other');
      const cost = oneLine(args.cost, 500);
      if (!cost) throw new Error('revive requires cost (scroll, gold/diamond, ritual or promise)');
      const hp = ch.combat.hp;
      const at = thread?.clock || characterThread(game, ch.id)?.clock || worldClockSnapshot(game.state.world);
      const conditions = Array.isArray(ch.combat.conditions) ? ch.combat.conditions : [];
      const atZero = intOr(hp.current, 1) <= 0;
      const hasDead = conditions.some((name) => /dead|死亡/i.test(String(name)));
      if (!atZero && !hasDead) throw new Error(`${ch.name} is not dead or at 0 HP`);
      if (method === 'scroll' && !hasDead) {
        throw new Error('revive scroll requires the dead condition (failed death saves), not just 0 HP; use healing for unconscious targets');
      }
      if (method === 'scroll') {
        const itemId = oneLine(args.item_id, 80);
        const items = Array.isArray(ch.inventory) ? ch.inventory : [];
        const scroll = items.find((item) => {
          const tags = Array.isArray(item?.tags) ? item.tags : [];
          const isRevive = tags.some((tag) => /revive/i.test(String(tag)));
          return isRevive && (!itemId || item.id === itemId || item.name === itemId);
        });
        if (!scroll) throw new Error('revive scroll requires a carried item with the revive tag (item_id)');
        scroll.quantity = Math.max(0, intOr(scroll.quantity, 1) - 1);
        if (scroll.quantity <= 0) ch.inventory = items.filter((item) => item !== scroll);
      }
      const max = Math.max(1, intOr(hp.max, 1));
      const restored = clamp(intOr(args.hp, 1), 1, max);
      ch.combat.hp = { current: restored, max, temp: 0 };
      if (ch.resources?.hp) ch.resources.hp = { ...ch.combat.hp };
      ch.combat.conditions = (ch.combat.conditions || []).filter(
        (name) => !/dead|dying|unconscious|死亡|濒死|昏迷|stable|稳定/i.test(String(name))
      );
      ch.combat.statusDetails = normalizeCharacterStatusDetails(ch.combat.statusDetails, ch.combat.conditions);
      if (method === 'temple') {
        addCharacterStatus(game, ch, {
          name: '复生虚弱',
          description: '复生代价：直到长休，攻击/豁免/属性检定 -4（DM 裁决）',
          source: 'temple:raise-dead'
        }, at);
      }
      if (method === 'dark_ritual') {
        addCharacterStatus(game, ch, {
          name: '灰烬印记',
          description: 'Morkan Ash 能感知你；关键时刻可能被侵蚀（DM 裁决）',
          source: 'ritual:ash-choir'
        }, at);
        addCharacterStatus(game, ch, {
          name: '复生虚弱',
          description: '复生代价：直到长休，攻击/豁免/属性检定 -4（DM 裁决）',
          source: 'ritual:ash-choir'
        }, at);
        game.state.flags = {
          ...(game.state.flags || {}),
          morkanMarked: true,
          darkRitualUsed: true
        };
      }
      const note = oneLine(args.note, 500);
      ch.updatedAt = nowIso();
      appendWorldLog(game, {
        kind: 'other',
        summary: `${ch.name} 通过 ${method} 复活（代价：${cost}）${note ? `；${note}` : ''}`,
        actors: [ch.id]
      });
      touchGame(game);
      const hint = method === 'dark_ritual' ? '黑暗仪式已标记该角色；立即把 ritual 或 siege 推进 1 点。' : '';
      return toolResult(true, `${ch.name}: HP ${restored}/${max}，已复活（${method}；代价：${cost}）${hint ? `\n${hint}` : ''}`, {
        revived: ch.id,
        method,
        cost,
        hp: restored,
        hint
      });
    }
    if (action === 'status') {
      const ch = characterById(game, args.id);
      const op = String(args.status_action || 'list');
      const at = thread?.clock || characterThread(game, ch.id)?.clock || worldClockSnapshot(game.state.world);
      if (op === 'list') {
        const lines = (ch.combat?.conditions || []).map((name) => {
          const detail = characterStatusDetail(ch, name);
          const expires = detail?.expiresAt ? `（至 ${worldClockText(detail.expiresAt)}）` : '';
          return detail ? `${name} — ${detail.description || '（无描述）'}${expires}` : String(name);
        });
        return toolResult(true, lines.length ? lines.join('\n') : 'no statuses');
      }
      if (op === 'add') {
        const added = addCharacterStatus(game, ch, {
          name: args.status_name || args.name,
          description: args.status_description !== undefined ? args.status_description : args.description,
          duration_minutes: args.status_minutes !== undefined ? args.status_minutes : args.duration_minutes,
          source: args.status_source !== undefined ? args.status_source : args.source
        }, at);
        reconcileBattle();
        touchGame(game);
        const expires = added.expiresAt ? `，至 ${worldClockText(added.expiresAt)}` : '，直到手动移除';
        const statusThreadId = thread?.id || characterThread(game, ch.id)?.id || game.state.activeThreadId || 'main';
        pushChat(game, {
          role: 'system',
          threadId: statusThreadId,
          text: `${added.refreshed ? '状态更新' : '状态获得'}：${ch.name} — ${added.name}${added.description ? `（${added.description}）` : ''}${expires}`,
          meta: { includeInHistory: true, statusAdded: true }
        });
        return toolResult(true, `${ch.name}: 状态 ${added.name}${added.description ? ` — ${added.description}` : ''}${expires}`);
      }
      if (op === 'remove') {
        const removed = removeCharacterStatus(ch, args.status_name || args.name);
        if (!removed) throw new Error(`status not found: ${args.status_name || args.name || '(missing)'}`);
        reconcileBattle();
        touchGame(game);
        return toolResult(true, `${ch.name}: 移除状态 ${removed.name}`);
      }
      throw new Error(`unknown character status action: ${op}`);
    }
    if (action === 'set') {
      const ch = characterById(game, args.id);
      if (!args.path) throw new Error('path is required (example: combat.ac)');
      const first = parsePath(args.path)[0];
      if (first === 'level' || first === 'xp' || first === 'progression') {
        throw new Error(`${first} is managed by level-up; use character levelup (and character xp) instead of set`);
      }
      if (first === 'rulesetId') {
        throw new Error('rulesetId is fixed at character creation/attachment and cannot be changed with character set');
      }
      if (first === 'inventory' || first === 'equipment') {
        throw new Error('inventory and equipment changes must go through the inventory tool (add/update/equip/unequip), so slot, requirements and audit stay consistent');
      }
      const needsNote = ['features', 'spells', 'abilities', 'attributes', 'resources', 'skills'].includes(first)
        || String(args.path).startsWith('combat.hp');
      if (needsNote && !oneLine(args.note, 500)) {
        throw new Error(`changing ${args.path} requires a note explaining the in-world reason`);
      }
      const old = setCharacterPath(ch, args.path, deepClone(args.value));
      if (/^combat\.(conditions|statusDetails)(\.|$)/.test(String(args.path))) {
        ch.combat.statusDetails = normalizeCharacterStatusDetails(ch.combat.statusDetails, ch.combat.conditions);
      }
      if (needsNote) {
        appendWorldLog(game, {
          kind: 'other',
          summary: `${ch.id}.${args.path}: ${JSON.stringify(old)} → ${JSON.stringify(args.value)}（${oneLine(args.note, 500)}）`,
          actors: [ch.id]
        });
      }
      reconcileBattle();
      touchGame(game);
      return toolResult(true, `${ch.id}.${args.path}: ${JSON.stringify(old)} → ${JSON.stringify(args.value)}`);
    }
    if (action === 'damage' || action === 'heal') {
      const ch = characterById(game, args.id);
      const res = action === 'damage' ? applyDamage(ch, args.amount) : applyHeal(ch, args.amount);
      reconcileBattle();
      touchGame(game);
      const note = action === 'damage' && res.dropped ? ' ⚠ at 0 HP — unconscious; death saves at the start of each turn.' : '';
      return toolResult(true, `${ch.name}: HP ${res.current}/${res.max}${res.temp ? ` (temp ${res.temp})` : ''}${note}`);
    }
    if (action === 'xp') {
      const { results, claim } = characterXp(game, args);
      const lines = results.map((entry) => {
        const ch = game.characters[entry.id];
        const name = ch?.name || entry.id;
        let line = `${name}: ${entry.xp} XP total`;
        if (entry.nextThreshold != null) line += `；next threshold ${entry.nextThreshold} XP`;
        if (entry.canLevelUp) line += '；level-up pending DM approval';
        return line;
      });
      return toolResult(true, lines.join('\n'), { results, claim });
    }
    if (action === 'levelup') {
      const ch = characterById(game, args.id);
      const result = levelUpCharacter(game, ch.id);
      if (!result.applied) {
        return toolResult(true, result.summary, { deferred: { type: 'levelup', payload: { ...result.levelUp, levelUpId: result.levelUp.id } } });
      }
      return toolResult(true, result.summary, { levelUp: result.levelUp });
    }
    throw new Error(`unknown character action: ${action}`);
  }
