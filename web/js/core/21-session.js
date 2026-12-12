// Slice: session 计划与推进（advance_session）. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  // Prompt-facing session cards are reference data, not a full dump. Keep the
  // card compact so a maximal plan cannot crowd out the actual turn context.
  const SESSION_CARD_MAX_CHARS = 6000;
  const SESSION_CARD_MAX_LINES = 80;
  const SESSION_EVENT_INDEX_MAX = 30;
  // Event pairs have their own budget so a plan with many verbose triggers
  // cannot consume the whole card and drop the fallback/checks/enemies.
  const SESSION_EVENT_INDEX_CHARS = 4000;
  const SESSION_CARD_TRUNCATED = '…（session 卡片已截断）';

  function capSessionCardLines(rawLines) {
    const lines = (Array.isArray(rawLines) ? rawLines : []).map((line) => String(line));
    const out = [];
    let used = 0;
    let truncated = false;
    for (const line of lines) {
      const separator = out.length ? 1 : 0;
      if (out.length >= SESSION_CARD_MAX_LINES || used + separator + line.length > SESSION_CARD_MAX_CHARS) {
        truncated = true;
        break;
      }
      out.push(line);
      used += separator + line.length;
    }
    if (!truncated) return out;
    // Reserve room for a clean marker instead of cutting a sentence mid-way.
    while (out.length && (
      out.length >= SESSION_CARD_MAX_LINES
      || out.join('\n').length + SESSION_CARD_TRUNCATED.length + 1 > SESSION_CARD_MAX_CHARS
    )) out.pop();
    out.push(SESSION_CARD_TRUNCATED);
    return out;
  }

  function sessionPlanOf(game) {
    const plan = game?.scenario?.sessionPlan;
    return Array.isArray(plan) ? plan : [];
  }

  // 当前计划节点：优先 state.session.planId，其次 number，最后 title；
  // 匹配成功后回写 planId（旧存档绑定），否则返回 null。
  function currentPlanSession(game) {
    const plan = sessionPlanOf(game);
    const s = game?.state?.session || {};
    if (!plan.length) return null;
    const planId = oneLine(s.planId, 120);
    let node = planId ? plan.find((entry) => oneLine(entry?.id, 120) === planId) : null;
    if (!node) node = plan.find((entry) => intOr(entry?.number, 0) === intOr(s.number, 0));
    if (!node) {
      const title = oneLine(s.title, 160);
      if (title) node = plan.find((entry) => oneLine(entry?.title, 160) === title);
    }
    if (node) s.planId = oneLine(node.id, 120) || s.planId;
    return node || null;
  }

  // 关键检定查找：checkId 形如 "<sessionId>-<checkId>"（也接受裸 checkId）。
  // 只在当前 session 的 keyChecks 里找；未绑定或未命中返回 null。
  function findSessionKeyCheck(game, checkId) {
    const current = currentPlanSession(game);
    const value = oneLine(checkId, 160);
    if (!current || !value) return null;
    const sid = oneLine(current.id, 120);
    for (const check of Array.isArray(current.keyChecks) ? current.keyChecks : []) {
      const cid = oneLine(check?.id, 120);
      if (cid && (value === cid || value === `${sid}-${cid}`)) return check;
    }
    return null;
  }

  // 关键敌人查找：enemyId 形如 "<sessionId>-<enemyId>"（也接受裸 enemyId）。
  function findSessionKeyEnemy(game, enemyId) {
    const current = currentPlanSession(game);
    const value = oneLine(enemyId, 160);
    if (!current || !value) return null;
    const sid = oneLine(current.id, 120);
    for (const enemy of Array.isArray(current.keyEnemies) ? current.keyEnemies : []) {
      const eid = oneLine(enemy?.id, 120);
      if (eid && (value === eid || value === `${sid}-${eid}`)) return enemy;
    }
    return null;
  }

  // 当前 session 的 fallback.enemy 模板（按 role）；未命中返回 null。
  function fallbackEnemyFor(game, role) {
    const current = currentPlanSession(game);
    const r = oneLine(role, 40);
    if (!current || !r) return null;
    const enemy = current?.fallback?.enemy?.[r];
    return isPlainObject(enemy) ? enemy : null;
  }

  // 下一个计划节点：优先 nextId，缺省取数组下一项；末尾返回 null。
  function nextPlanSession(game) {
    const plan = sessionPlanOf(game);
    const current = currentPlanSession(game);
    if (!current || !plan.length) return null;
    const nextId = oneLine(current.nextId, 120);
    if (nextId) {
      const byId = plan.find((entry) => oneLine(entry?.id, 120) === nextId);
      if (byId) return byId;
    }
    const index = plan.findIndex((entry) => entry === current);
    if (index < 0) return null;
    return plan[index + 1] || null;
  }

  function isSessionEventClaimed(game, sessionNumber, event) {
    const claims = game?.sessionEventClaims;
    if (!isPlainObject(claims)) return false;
    const bySession = claims[String(sessionNumber)] ?? claims[sessionNumber];
    if (!isPlainObject(bySession)) return false;
    return isPlainObject(bySession[oneLine(event?.id, 120)]);
  }

  function completedQuestWarnings(game) {
    const claims = isPlainObject(game?.questXpClaims) ? game.questXpClaims : {};
    return (game.state.quests || [])
      .filter((quest) => quest?.status === 'completed')
      .filter((quest) => {
        const root = questRootId(quest);
        return !root || !isPlainObject(claims[root]);
      })
      .map((quest) => oneLine(quest.title, 240) || questRootId(quest));
  }

  // 关键事件的 world 卡路径：按 session/event id 生成，plan- 前缀避免与
  // world_event 写入的事件卡冲突。旧 id 缺省由 slugify 归一。
  function scenarioEventFilePath(sessionId, eventId) {
    return `world/events/plan-${slugify(oneLine(sessionId, 120))}--${slugify(oneLine(eventId, 120))}.md`;
  }

  // 事件触发摘要：优先用剧本给出的 trigger；旧剧本缺失时用 session/标题兜底。
  // label 放在 session 标题前，长标题截断时仍能看出是哪个事件。
  function eventTriggerText(session, event) {
    const explicit = oneLine(event?.trigger, 120);
    if (explicit) return explicit;
    const number = intOr(session?.number, 0);
    const sessionTitle = oneLine(session?.title, 80);
    const label = oneLine(event?.label, 80) || oneLine(event?.id, 80);
    const head = `Session ${number || '?'}${label ? `；${label}` : ''}`;
    const tail = '；地点/人物/起因未注明';
    return oneLine(sessionTitle ? `${head}；${sessionTitle}${tail}` : `${head}${tail}`, 120);
  }

  // 新 session 的紧凑卡片：标题、XP 预算、关键事件索引（只给 id/触发/卡路径，
  // 完整事件用 world_read 读取）、keyChecks、keyEnemies、fallback 与相关任务。
  // Preset loot is DM-only. Index only files tied to this session (spawn.sessionId)
  // or one of its key events; the rest stay discoverable via world_index.
  function sessionLootIndexLines(game, planSession) {
    const s = planSession || {};
    const sessionId = oneLine(s.id, 120);
    const keyEvents = new Set((Array.isArray(s.keyEvents) ? s.keyEvents : [])
      .map((ev) => oneLine(ev?.id, 120))
      .filter(Boolean));
    const awards = isPlainObject(game.state?.lootAwards) ? game.state.lootAwards : {};
    const files = game.worldFs?.files || {};
    const levels = (game.state?.party || [])
      .map((id) => intOr(game.characters?.[id]?.level, 0))
      .filter((level) => level > 0);
    const band = equipmentTierBand(game, { level: levels.length ? Math.max(...levels) : 0 });
    const matched = [];
    for (const [pathValue, file] of Object.entries(files)) {
      if (!file || file.kind !== 'item' || file.archived === true) continue;
      const spawn = isPlainObject(file.meta?.spawn) ? file.meta.spawn : {};
      const fileSession = oneLine(spawn.sessionId, 120);
      const fileEvent = oneLine(spawn.eventId, 120);
      const matchesSession = sessionId && fileSession === sessionId;
      const matchesEvent = fileEvent && keyEvents.has(fileEvent);
      if (!matchesSession && !matchesEvent) continue;
      const id = oneLine(pathValue.split('/').pop().replace(/\.md$/i, ''), 120);
      if (spawn.once !== false && awards[id]) continue;
      const item = isPlainObject(file.meta?.item) ? file.meta.item : {};
      const tier = normalizeEquipmentTier(item.tier);
      const properties = normalizeWeaponProperties(item.weaponProperties);
      const kindText = [
        tier ? `tier ${tier}` : '',
        properties.length ? properties.join('/') : oneLine(item.slot, 40)
      ].filter(Boolean).join(' ');
      const label = oneLine(item.name || file.title, 120) || id;
      const trigger = oneLine(spawn.trigger, 200) || oneLine(file.summary, 160);
      const refs = [
        fileSession && !matchesSession ? `session ${fileSession}` : '',
        oneLine(spawn.questId, 120) ? `quest ${oneLine(spawn.questId, 120)}` : '',
        oneLine(spawn.location, 120) ? `location ${oneLine(spawn.location, 120)}` : '',
        trigger
      ].filter(Boolean);
      const warn = tier > band.max ? `；高于当前建议 tier ${band.min}–${band.max}` : '';
      matched.push(`- ${id} ${label}${kindText ? `（${kindText}）` : ''}${refs.length ? `；${refs.join('；')}` : ''}${warn}`);
    }
    if (!matched.length) return [];
    const out = [];
    let used = 0;
    for (const line of matched) {
      if (out.length >= SESSION_LOOT_INDEX_MAX) break;
      if (used + line.length + 1 > SESSION_LOOT_INDEX_CHARS) break;
      out.push(line);
      used += line.length + 1;
    }
    if (out.length < matched.length) {
      out.push(`- … 另有 ${matched.length - out.length} 件预设战利品；用 world_index kind=item 查看。`);
    }
    return out;
  }

  function sessionCardLines(game, planSession) {
    const s = planSession || currentPlanSession(game);
    const lines = [];
    if (!s) return lines;
    const number = intOr(s.number, 0);
    const title = oneLine(s.title, 160) || '';
    const id = oneLine(s.id, 120) || '';
    lines.push(`Session ${number} — ${title}（${id}）`);
    if (s.summary) lines.push(`摘要：${oneLine(s.summary, 1000)}`);
    const budget = intOr(s.xpBudget, 0);
    const awarded = isPlainObject(game.state.session.xpAwarded) ? game.state.session.xpAwarded : {};
    const awardedText = Object.entries(awarded)
      .map(([cid, xp]) => `${game.characters[cid]?.name || cid} ${intOr(xp, 0)}`)
      .join('、');
    lines.push(`XP 预算：${budget}/角色；本 session 已发：${awardedText || '无'}`);
    const events = Array.isArray(s.keyEvents) ? s.keyEvents : [];
    if (events.length) {
      const eventLines = [];
      let rendered = 0;
      let usedEventChars = 0;
      for (const ev of events) {
        if (rendered >= SESSION_EVENT_INDEX_MAX) break;
        const claimed = isSessionEventClaimed(game, number, ev);
        const label = oneLine(ev?.label, 160) || oneLine(ev?.id, 120) || '';
        const kind = oneLine(ev?.kind, 40) || 'other';
        const xp = intOr(ev?.xp, 0);
        const path = ev?.id ? scenarioEventFilePath(s.id, ev.id) : '';
        const file = path ? game.worldFs?.files?.[path] : null;
        const hasFile = file && file.archived !== true;
        const pair = [
          `- ${oneLine(ev?.id, 120)} ${label}（${kind}，${xp} XP，${claimed ? '已发放' : '未发放'}）${hasFile ? ` — ${path}` : ''}`,
          `  触发：${eventTriggerText(s, ev)}`
        ];
        const cost = pair.reduce((sum, line) => sum + line.length + 1, 0);
        if (usedEventChars + cost > SESSION_EVENT_INDEX_CHARS) break;
        eventLines.push(...pair);
        usedEventChars += cost;
        rendered += 1;
      }
      const truncated = rendered < events.length;
      lines.push(truncated
        ? `关键事件（参考节拍，不是必做清单；事件不是队列，不要按列表顺序自动推进；事件未发生不发放 XP；按玩家行动决定是否发生；完整事件用 world_read 读取对应路径；仅列前 ${rendered} 个，其余用 world_index kind=event 查看）：`
        : '关键事件（参考节拍，不是必做清单；事件不是队列，不要按列表顺序自动推进；事件未发生不发放 XP；按玩家行动决定是否发生；完整事件用 world_read 读取对应路径）：');
      lines.push(...eventLines);
      if (truncated) {
        lines.push(`- … 事件索引已截断（还有 ${events.length - rendered} 个）；用 world_index kind=event 查看。`);
      }
    }
    const currentJourney = activeThread(game) ? journeyForThread(game, activeThread(game).id) : null;
    if (currentJourney && ['traveling', 'paused'].includes(currentJourney.status) && currentJourney.remainingMinutes > 0) {
      lines.push(`- 当前旅程仍有 ${survivalDurationText(currentJourney.remainingMinutes)} 参考分钟；任何“抵达/到达/进城/进站”类关键事件都尚未触发，不要为了发放事件提前把队伍写进目的地。`);
    }
    const fallback = isPlainObject(s.fallback) ? s.fallback : {};
    if (isPlainObject(fallback.xp) && Object.keys(fallback.xp).length) {
      lines.push(`即兴事件 XP fallback：${Object.entries(fallback.xp).map(([key, value]) => `${key} ${intOr(value, 0)}`).join(' / ')}`);
    }
    const checks = Array.isArray(s.keyChecks) ? s.keyChecks : [];
    if (checks.length) {
      lines.push('关键检定：');
      for (const check of checks) {
        const ability = oneLine(check?.ability, 20);
        const skill = oneLine(check?.skill, 40);
        const tag = [ability ? ability.toUpperCase() : '', skill].filter(Boolean).join('/') || '—';
        lines.push(`- ${oneLine(check?.id, 120)} ${oneLine(check?.label, 160)}（${tag}）DC ${intOr(check?.dc, 0)}`);
      }
    }
    const enemies = Array.isArray(s.keyEnemies) ? s.keyEnemies : [];
    if (enemies.length) {
      lines.push('关键敌人（附属于事件；事件未发生则不要实例化）：');
      for (const enemy of enemies) {
        const eventId = oneLine(enemy?.eventId, 120) || '';
        const role = oneLine(enemy?.role, 40) || 'standard';
        lines.push(`- ${oneLine(enemy?.id, 120)} ${oneLine(enemy?.label, 160)} ×${intOr(enemy?.count, 1)}（事件 ${eventId}；${role}，CR ${numberOr(enemy?.cr, 0)}，HP ${intOr(enemy?.hp, 0)}，AC ${intOr(enemy?.ac, 0)}）`);
        if (enemy?.trigger) lines.push(`  触发：${oneLine(enemy.trigger, 300)}`);
      }
    }
    if (isPlainObject(fallback.dc) && Object.keys(fallback.dc).length) {
      lines.push(`DC fallback：${Object.entries(fallback.dc).map(([key, value]) => `${key} ${intOr(value, 0)}`).join(' / ')}`);
    }
    const loot = sessionLootIndexLines(game, s);
    if (loot.length) {
      lines.push('预设战利品（按触发使用；发放用 inventory add preset_id；完整内容用 world_read 读 world/items/<id>.md）：');
      lines.push(...loot);
    }
    const questIds = Array.isArray(s.questIds) ? s.questIds : [];
    if (questIds.length) lines.push(`相关任务：${questIds.join('、')}`);
    return capSessionCardLines(lines);
  }

  // 推进到下一个预设 session。归档当前条目、重置新 session 状态、
  // 创建新 game.sessions 条目并 touch。只警告“已完成但未领取 XP”的任务，
  // 关键事件不做完成检查、不警告、不阻止。
  function advanceSession(game, args) {
    const a = isPlainObject(args) ? args : {};
    const open = openRoundThread(game);
    if (open) {
      throw new Error(`还有未结算的 round（${open.name || open.id}）：先在 resolved/closed 边界结算或关闭，再推进 session。`);
    }
    const plan = sessionPlanOf(game);
    const current = currentPlanSession(game);
    if (!plan.length || !current) {
      throw new Error('本剧本未定义 sessionPlan，或当前 session 无法匹配计划节点；只能停留在当前 session，请让剧本专家补充计划（sessionPlan）。');
    }
    const next = nextPlanSession(game);
    if (!next) {
      throw new Error('已到剧本最后一个预设 session，无法继续推进。');
    }
    // 归档当前 session 条目（缺失时补建）。
    const previous = currentSession(game);
    previous.planId = oneLine(current.id, 120) || previous.planId;
    previous.summary = truncate(String(a.summary || ''), 1000);
    previous.xpAwarded = deepClone(game.state.session.xpAwarded || {});
    previous.endedAt = nowIso();
    // 切换到新 session。
    const number = intOr(next.number, intOr(game.state.session.number, 0) + 1);
    const title = oneLine(next.title, 160) || `Session ${number}`;
    const planId = oneLine(next.id, 120);
    const startedAt = nowIso();
    game.state.session.number = number;
    game.state.session.title = title;
    game.state.session.log = `sessions/${String(number).padStart(3, '0')}-${slugify(title)}.md`;
    game.state.session.planId = planId;
    game.state.session.summary = '';
    game.state.session.xpAwarded = {};
    game.state.session.startedAt = startedAt;
    game.sessions.push({
      number,
      title,
      file: '',
      content: `# Session ${number} — ${title}\n\n`,
      planId,
      summary: '',
      xpAwarded: {},
      startedAt,
      endedAt: ''
    });
    game.sessions.sort((a, b) => a.number - b.number);
    const warnings = completedQuestWarnings(game);
    touchGame(game);
    return { session: game.state.session, previous, card: sessionCardLines(game, next), warnings };
  }
