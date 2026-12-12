// Slice: toolNpc 与世界文件双写. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/characters-and-adaptation.md
  function syncNpcWorldFile(game, npc, args, thread, actor = 'dm1') {
    const pathValue = `world/npcs/${slugify(npc.id)}.md`;
    let file = worldFileByPath(game, npc.file || pathValue);
    if (file?.archived) {
      file = worldRestore(game, { path: file.path, base_rev: file.rev }, { actor, threadId: thread?.id });
    }
    if (!file) {
      file = worldWrite(game, {
        path: pathValue,
        kind: 'npc',
        title: npc.name || npc.id,
        summary: oneLine(npc.notes || npc.attitude || 'NPC', 500),
        body: npc.notes || `# ${npc.name || npc.id}\n`,
        visibility: 'dm',
        scope: 'global',
        meta: { npcId: npc.id, autoBody: true }
      }, { actor, threadId: thread?.id, keepAutoBody: true });
      npc.file = file.path;
      return;
    }
    npc.file = file.path;
    if (args.name !== undefined && file.title !== npc.name) {
      file = worldWrite(game, { path: file.path, title: npc.name, base_rev: file.rev }, { actor, threadId: thread?.id });
    }
    if (args.notes === undefined) return;
    const summary = oneLine(npc.notes, 500);
    if (file.meta?.autoBody) {
      worldWrite(game, { path: file.path, summary, body: String(npc.notes || ''), base_rev: file.rev }, { actor, threadId: thread?.id, keepAutoBody: true });
    } else {
      worldAppend(game, { path: file.path, summary, text: `\n## 备注更新\n${String(npc.notes || '')}`, base_rev: file.rev }, { actor, threadId: thread?.id });
    }
  }

  // 攻击条目规范化（精确 statblock 形式）。
  function normalizeNpcAttack(raw) {
    if (!isPlainObject(raw)) return null;
    return {
      name: oneLine(raw.name, 80) || 'Weapon',
      bonus: intOr(raw.bonus, 0),
      damage: oneLine(raw.damage, 40) || '1d6'
    };
  }

  function normalizeNpcAttacks(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 12).map(normalizeNpcAttack).filter(Boolean);
  }

  // 规范化 statblock：hp 接受平铺数字或 {current,max}；返回 {hp:{current,max},ac,attacks}；
  // hp 非法（负数/非数）时返回 null。不自动随机取值。
  function normalizeNpcStatblock(raw) {
    if (!isPlainObject(raw)) return null;
    const hpObj = isPlainObject(raw.hp);
    const max = hpObj ? intOr(raw.hp.max, intOr(raw.hp.current, 0)) : intOr(raw.hp, 0);
    if (max < 0) return null;
    const current = hpObj ? clamp(intOr(raw.hp.current, max), 0, max) : max;
    return {
      hp: { current, max },
      ac: Math.max(0, intOr(raw.ac, 0)),
      attacks: normalizeNpcAttacks(raw.attacks)
    };
  }

  function normalizeNpcConditions(raw) {
    return Array.isArray(raw) ? uniqueStrings(raw, 24, 40) : [];
  }

  // 数值是否落在 {min,max} 范围（含端点）；范围缺失的一端视为开放。
  function inNpcRange(value, range) {
    const r = isPlainObject(range) ? range : {};
    const min = Number.isFinite(Number(r.min)) ? Number(r.min) : -Infinity;
    const max = Number.isFinite(Number(r.max)) ? Number(r.max) : Infinity;
    return value >= min && value <= max;
  }

  // fallback 攻击校验：每项 bonus 落范围、damage 命中选项；按名称或下标匹配模板。
  function validateFallbackAttacks(attacks, templates, role) {
    const list = Array.isArray(attacks) ? attacks : [];
    if (!list.length) throw new Error(`fallback_role ${role} 需要至少一条 attacks。`);
    if (list.length > 12) throw new Error('attacks 最多 12 条。');
    list.forEach((atk, index) => {
      if (!isPlainObject(atk)) throw new Error('attacks 每项必须是对象。');
      const name = oneLine(atk.name, 80);
      let tmpl = (templates || []).find((t) => oneLine(t?.name, 80) === name);
      if (!tmpl) tmpl = (templates || [])[index];
      if (!tmpl) throw new Error(`攻击 "${name || '(空)'}" 不在 fallback ${role} 模板中。`);
      const bonus = Number(atk.bonus);
      if (!Number.isFinite(bonus) || !inNpcRange(bonus, tmpl.bonus)) {
        throw new Error(`攻击 "${name}" 的 bonus ${atk.bonus} 超出范围（${tmpl.bonus?.min ?? '—'}–${tmpl.bonus?.max ?? '—'}）。`);
      }
      const damage = oneLine(atk.damage, 40);
      const options = Array.isArray(tmpl.damage) ? tmpl.damage : [];
      if (!options.includes(damage)) {
        throw new Error(`攻击 "${name}" 的 damage "${damage}" 不在选项 [${options.join(', ')}] 中。`);
      }
    });
  }

  function hasNpcArg(args, key) {
    return args[key] !== undefined && args[key] !== null;
  }

  // 生成要创建的实例列表：{ id, name, fields }。session_enemy_id 精确复制关键敌人；
  // fallback_role 用范围校验 DM 提供的实际值；普通 add 生成单个实例。
  function buildNpcAddSpecs(game, args, thread) {
    const sessionEnemyId = oneLine(args.session_enemy_id, 160);
    const fallbackRole = oneLine(args.fallback_role, 40);
    const persistent = args.persistent === true;
    if (sessionEnemyId && fallbackRole) throw new Error('session_enemy_id 与 fallback_role 只能二选一。');

    const makeInstances = (base, count, fields, baseName) => {
      const name = oneLine(baseName, 160) || base;
      const n = clamp(intOr(count, 1), 1, 24);
      if (n <= 1) return [{ id: base, name, fields }];
      return Array.from({ length: n }, (_, i) => ({ id: `${base}-${i + 1}`, name: `${name}-${i + 1}`, fields }));
    };

    if (sessionEnemyId) {
      const enemy = findSessionKeyEnemy(game, sessionEnemyId);
      if (!enemy) {
        if (!currentPlanSession(game)) throw new Error('本剧本未定义 sessionPlan；session_enemy_id 需要当前 session 的 keyEnemies。请用普通 npc add 提供 statblock。');
        throw new Error(`session_enemy_id 未找到：${sessionEnemyId}；当前 session 的 keyEnemies 里没有该敌人。`);
      }
      const block = normalizeNpcStatblock({ hp: enemy.hp, ac: enemy.ac, attacks: enemy.attacks }) || { hp: { current: 0, max: 0 }, ac: 0, attacks: [] };
      const fields = {
        hp: block.hp,
        ac: block.ac,
        attacks: block.attacks,
        conditions: args.conditions !== undefined ? normalizeNpcConditions(args.conditions) : [],
        role: oneLine(enemy.role, 40) || 'standard',
        cr: Math.max(0, numberOr(enemy.cr, 0)),
        xp: Math.max(0, intOr(enemy.xp, 0)),
        tags: ['enemy'],
        combatant: true,
        ...(persistent ? { persistent: true } : { removeOnDefeat: true }),
        sessionEnemyId,
        sessionEventId: oneLine(enemy.eventId, 120) || ''
      };
      const base = slugify(enemy.id || sessionEnemyId);
      const count = clamp(intOr(args.count, intOr(enemy.count, 1)), 1, 24);
      return makeInstances(base, count, fields, args.name || enemy.label || base);
    }

    if (fallbackRole) {
      const template = fallbackEnemyFor(game, fallbackRole);
      if (!template) {
        if (!currentPlanSession(game)) throw new Error('本剧本未定义 sessionPlan；fallback_role 需要当前 session 的 fallback.enemy。');
        throw new Error(`fallback_role 未找到：${fallbackRole}；当前 session 的 fallback.enemy 里没有该角色。`);
      }
      if (!hasNpcArg(args, 'hp')) throw new Error(`fallback_role ${fallbackRole} 需要 DM 提供实际 hp。`);
      if (!hasNpcArg(args, 'ac')) throw new Error(`fallback_role ${fallbackRole} 需要 DM 提供实际 ac。`);
      if (!Array.isArray(args.attacks) || !args.attacks.length) throw new Error(`fallback_role ${fallbackRole} 需要 DM 提供实际 attacks。`);
      const hp = intOr(args.hp, NaN);
      if (!Number.isFinite(hp)) throw new Error('hp 必须是数字。');
      const ac = intOr(args.ac, NaN);
      if (!Number.isFinite(ac)) throw new Error('ac 必须是数字。');
      if (!inNpcRange(hp, template.hp)) throw new Error(`hp ${hp} 超出 fallback ${fallbackRole} 范围（${template.hp?.min ?? '—'}–${template.hp?.max ?? '—'}）。`);
      if (!inNpcRange(ac, template.ac)) throw new Error(`ac ${ac} 超出 fallback ${fallbackRole} 范围（${template.ac?.min ?? '—'}–${template.ac?.max ?? '—'}）。`);
      validateFallbackAttacks(args.attacks, template.attacks, fallbackRole);
      const fields = {
        hp: { current: hp, max: hp },
        ac,
        attacks: normalizeNpcAttacks(args.attacks),
        conditions: args.conditions !== undefined ? normalizeNpcConditions(args.conditions) : [],
        role: fallbackRole,
        tags: ['enemy'],
        combatant: true,
        ...(persistent ? { persistent: true } : { removeOnDefeat: true, removeAfterBattle: true }),
        fallbackRole
      };
      if (hasNpcArg(args, 'cr')) {
        const cr = numberOr(args.cr, NaN);
        if (!Number.isFinite(cr) || !inNpcRange(cr, template.cr)) throw new Error(`cr ${args.cr} 超出 fallback ${fallbackRole} 范围（${template.cr?.min ?? '—'}–${template.cr?.max ?? '—'}）。`);
        fields.cr = cr;
      }
      if (hasNpcArg(args, 'xp')) {
        const xp = intOr(args.xp, NaN);
        if (!Number.isFinite(xp) || !inNpcRange(xp, template.xp)) throw new Error(`xp ${args.xp} 超出 fallback ${fallbackRole} 范围（${template.xp?.min ?? '—'}–${template.xp?.max ?? '—'}）。`);
        fields.xp = xp;
      }
      const base = slugify(args.id || args.name || fallbackRole);
      return makeInstances(base, intOr(args.count, 1), fields, args.name);
    }

    // 普通 add：单个实例，可选 statblock 字段。
    const id = slugify(args.id || args.name || '');
    if (!id) throw new Error('NPC id or name is required');
    const fields = {};
    if (hasNpcArg(args, 'hp')) {
      const block = normalizeNpcStatblock({ hp: args.hp });
      if (!block) throw new Error('hp 非法：必须是 0 或正数。');
      fields.hp = block.hp;
    }
    if (hasNpcArg(args, 'ac')) fields.ac = Math.max(0, intOr(args.ac, 0));
    if (args.attacks !== undefined) fields.attacks = normalizeNpcAttacks(args.attacks);
    if (hasNpcArg(args, 'cr')) fields.cr = Math.max(0, numberOr(args.cr, 0));
    if (hasNpcArg(args, 'xp')) fields.xp = Math.max(0, intOr(args.xp, 0));
    if (args.role !== undefined) fields.role = oneLine(args.role, 40);
    if (args.conditions !== undefined) fields.conditions = normalizeNpcConditions(args.conditions);
    const hasCombatFields = hasNpcArg(args, 'hp') || hasNpcArg(args, 'ac')
      || args.attacks !== undefined || args.role !== undefined
      || hasNpcArg(args, 'cr') || hasNpcArg(args, 'xp');
    if (hasCombatFields) {
      fields.combatant = true;
      if (persistent) fields.persistent = true;
      else fields.removeOnDefeat = true;
    }
    return [{ id, name: args.name || id, fields }];
  }

  function toolNpc(game, args, ctx) {
    const action = String(args.action || 'list');
    const npcs = game.state.npcs;
    const thread = (ctx?.headlessThreadId && threadById(game, ctx.headlessThreadId))
      || (ctx?.threadId && threadById(game, ctx.threadId))
      || activeThread(game);
    const reconcileBattle = () => {
      if (thread?.round?.mode === 'battle') reconcileBattleOrder(game, thread.id);
    };
    if (action === 'list') {
      if (!npcs.length) return toolResult(true, 'no NPCs tracked');
      return toolResult(true, npcs.map((n) => `${n.id}\t${n.name}\t${n.attitude || 'neutral'}\t${n.location || ''}${n.inScene ? `\t[在场:${n.threadId || '?'}]` : ''}${n.status ? `\t${n.status}` : ''}${n.companion?.characterId ? '\t[前队友]' : ''}${n.file ? `\t${n.file}` : ''}`).join('\n'));
    }
    if (action === 'add') {
      const guardId = slugify(args.id || args.name || '');
      if (guardId && game.characters[guardId]?.companion) {
        throw new Error(`character ${guardId} is an active companion; use companion update or companion leave`);
      }
      const specs = buildNpcAddSpecs(game, args, thread);
      const created = [];
      for (const spec of specs) {
        if (npcs.find((n) => n.id === spec.id)) throw new Error(`NPC already exists: ${spec.id}`);
        const existingFile = worldFileByPath(game, `world/npcs/${spec.id}.md`);
        if (existingFile?.archived) {
          worldRestore(game, { path: existingFile.path, base_rev: existingFile.rev }, { actor: 'dm1', threadId: thread?.id });
        }
        const npc = {
          id: spec.id,
          name: spec.name,
          attitude: 'neutral',
          location: thread?.location || '',
          notes: '',
          ...deepClone(spec.fields)
        };
        for (const key of ['name', 'attitude', 'location', 'notes', 'status', 'agenda', 'nextActionAt']) {
          if (args[key] !== undefined) npc[key] = args[key];
        }
        if (args.in_scene !== undefined) {
          npc.inScene = !!args.in_scene;
          npc.threadId = npc.inScene ? (thread?.id || '') : '';
        }
        if (args.in_scene === false || ['dead', 'missing'].includes(String(npc.status || '').toLowerCase())) {
          interruptReadingSessionsForNpc(game, npc, 'interrupt', thread?.clock, `${npc.name} left the scene`);
        }
        npcs.push(npc);
        try {
          syncNpcWorldFile(game, npc, args, thread);
        } catch (e) {
          game.state.npcs = npcs.filter((entry) => entry !== npc);
          throw e;
        }
        created.push(npc);
      }
      touchGame(game);
      const label = created.map((n) => `${n.id}${(n.tags || []).includes('enemy') ? '（敌人）' : ''}`).join('、');
      return toolResult(true, `NPC added: ${label}`);
    }
    if (action === 'set') {
      const id = slugify(args.id || args.name || '');
      if (!id) throw new Error('NPC id or name is required');
      const npc = npcs.find((n) => n.id === id);
      if (!npc) throw new Error(`NPC not found: ${id}`);
      if (npc.inScene && npc.threadId && thread && npc.threadId !== thread.id) {
        throw new Error(`${npc.name} is in another line (${npc.threadId}); move them with the thread tools first`);
      }
      const beforeNpc = deepClone(npc);
      for (const key of ['name', 'attitude', 'location', 'notes', 'status', 'agenda', 'nextActionAt', 'role']) {
        if (args[key] !== undefined) npc[key] = args[key];
      }
      if (args.conditions !== undefined) npc.conditions = normalizeNpcConditions(args.conditions);
      if (hasNpcArg(args, 'hp')) {
        const block = normalizeNpcStatblock({ hp: args.hp });
        if (!block) throw new Error('hp 非法：必须是 0 或正数。');
        npc.hp = block.hp;
      }
      if (hasNpcArg(args, 'ac')) npc.ac = Math.max(0, intOr(args.ac, 0));
      if (args.attacks !== undefined) npc.attacks = normalizeNpcAttacks(args.attacks);
      if (hasNpcArg(args, 'cr')) npc.cr = Math.max(0, numberOr(args.cr, 0));
      if (hasNpcArg(args, 'xp')) npc.xp = Math.max(0, intOr(args.xp, 0));
      if (args.persistent !== undefined) npc.persistent = !!args.persistent;
      if (args.in_scene !== undefined) {
        npc.inScene = !!args.in_scene;
        npc.threadId = npc.inScene ? (thread?.id || '') : '';
      }
      const npcHp = isPlainObject(npc.hp) ? intOr(npc.hp.current, NaN) : intOr(npc.hp, NaN);
      const deadStatus = /^(dead|死亡|slain|killed)$/i.test(String(npc.status || '').trim());
      if (isCombatNpc(npc) && npc.removeOnDefeat !== false && !npc.persistent && (deadStatus || (Number.isFinite(npcHp) && npcHp <= 0))) {
        const removed = cleanupCombatNpcs(game, thread?.id || npc.threadId, { battleEnd: false });
        const note = removed.includes(npc.id) ? '，已从 NPC 列表移除' : '';
        return toolResult(true, `NPC defeated: ${npc.id} — ${npc.name}${note}`);
      }
      if (args.in_scene === false || ['dead', 'missing'].includes(String(npc.status || '').toLowerCase())) {
        interruptReadingSessionsForNpc(game, npc, 'interrupt', thread?.clock, `${npc.name} left the scene`);
      }
      try {
        syncNpcWorldFile(game, npc, args, thread);
      } catch (e) {
        Object.assign(npc, beforeNpc);
        throw e;
      }
      reconcileBattle();
      touchGame(game);
      return toolResult(true, `NPC updated: ${npc.id} — ${npc.name} (${npc.attitude})${npc.inScene ? ` [在场:${npc.threadId || '?'}]` : ''}`);
    }
    if (action === 'damage' || action === 'heal') {
      const id = slugify(args.id || '');
      const npc = npcs.find((n) => n.id === id);
      if (!npc) throw new Error(`NPC not found: ${id}`);
      if (npc.inScene && npc.threadId && thread && npc.threadId !== thread.id) {
        const owner = threadById(game, npc.threadId);
        throw new Error(`${npc.name || npc.id} is in another line (${owner?.name || npc.threadId}); move them with the thread tools first`);
      }
      const amount = intOr(args.amount, NaN);
      if (!Number.isFinite(amount) || amount < 0) throw new Error('amount 必须是非负整数。');
      if (!isPlainObject(npc.hp)) npc.hp = { current: 0, max: 0 };
      const max = Math.max(0, intOr(npc.hp.max, 0));
      const current = clamp(
        action === 'damage' ? intOr(npc.hp.current, max) - amount : intOr(npc.hp.current, 0) + amount,
        0,
        max
      );
      npc.hp.current = current;
      if (current <= 0 && isCombatNpc(npc) && npc.removeOnDefeat !== false && !npc.persistent) {
        const removed = cleanupCombatNpcs(game, thread?.id || npc.threadId, { battleEnd: false });
        const note = removed.includes(npc.id)
          ? '\n[系统] 战斗敌人已从 NPC 列表移除（世界文件已归档）。'
          : '';
        return toolResult(true, `${npc.name || npc.id} ${action === 'damage' ? '受到' : '恢复'} ${amount} 点：HP ${current}/${max}${note}`);
      }
      reconcileBattle();
      touchGame(game);
      const note = current <= 0 ? '\n[提醒] HP 已降到 0；该 NPC 不是临时战斗敌人，保留在列表等你的处理。' : '';
      return toolResult(true, `${npc.name || npc.id} ${action === 'damage' ? '受到' : '恢复'} ${amount} 点：HP ${current}/${max}${note}`);
    }
    if (action === 'delete') {
      const id = slugify(args.id || '');
      const npc = npcs.find((n) => n.id === id);
      if (!npc) throw new Error(`NPC not found: ${id}`);
      removeNpcRecord(game, npc, thread?.id, 'npc deleted');
      reconcileBattle();
      touchGame(game);
      return toolResult(true, `NPC deleted: ${id}`);
    }
    throw new Error(`unknown npc action: ${action}`);
  }

  function removeNpcRecord(game, npc, threadId, reason) {
    if (!npc) return false;
    const thread = threadById(game, threadId) || activeThread(game);
    try {
      interruptReadingSessionsForNpc(game, npc, 'interrupt', thread?.clock, `${npc.name || npc.id} left the scene`);
    } catch {
      // Reading interruption is best-effort; removal still proceeds.
    }
    const file = worldFileByPath(game, npc.file || `world/npcs/${slugify(npc.id)}.md`);
    if (file && !file.archived) {
      try {
        worldArchive(game, { path: file.path, base_rev: file.rev, reason: reason || 'npc removed' }, { actor: 'dm1', threadId: thread?.id });
      } catch {
        // The state record must still leave the sidebar even if the world file
        // is already archived or was edited outside the NPC tool.
      }
    }
    const before = (game.state.npcs || []).length;
    game.state.npcs = (game.state.npcs || []).filter((entry) => entry.id !== npc.id);
    return game.state.npcs.length !== before;
  }

  // Old saves predate the `combatant` flag; tags:["enemy"] is the compatible
  // signal so existing combat enemies also stop cluttering the sidebar.
  function isCombatNpc(npc) {
    return !!npc && (npc.combatant === true || (Array.isArray(npc.tags) && npc.tags.includes('enemy')));
  }

  // Combat NPCs are ephemeral by default: defeated ones leave the sidebar
  // immediately, and fallback/random enemies are dropped when the encounter
  // closes. Named recurring villains can opt out with persistent:true.
  function cleanupCombatNpcs(game, threadId, options = {}) {
    const thread = threadById(game, threadId) || activeThread(game);
    if (!thread) return [];
    const removed = [];
    for (const npc of [...(game.state.npcs || [])]) {
      if (!isCombatNpc(npc) || npc.persistent) continue;
      if (npc.threadId && npc.threadId !== thread.id) continue;
      const hp = isPlainObject(npc.hp) ? intOr(npc.hp.current, NaN) : intOr(npc.hp, NaN);
      const defeated = Number.isFinite(hp) && hp <= 0;
      const removeAfterBattle = npc.removeAfterBattle === true || !!npc.fallbackRole;
      if (!defeated && !(options.battleEnd && removeAfterBattle)) continue;
      if (removeNpcRecord(game, npc, thread.id, options.battleEnd ? 'combat ended: transient enemy' : 'combatant defeated')) {
        removed.push(npc.id);
      }
    }
    if (removed.length) {
      if (thread.round?.mode === 'battle' && thread.round.phase !== 'closed') reconcileBattleOrder(game, thread.id);
      touchGame(game);
    }
    return removed;
  }
