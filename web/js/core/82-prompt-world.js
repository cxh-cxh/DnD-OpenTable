// Slice: 世界 DM prompt、时间跳消息. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const WORLD_DM_PROTOCOL = __PROMPT_WORLD_DM_PROTOCOL__;

  function buildWorldDMSystemPrompt(options) {
    const { game, content, settings, textMode } = options || {};
    const w = game.state.world;
    const clock = worldClockSnapshot(w);
    const campaignForWorld = deepClone(game.state.campaign);
    delete campaignForWorld.rules;
    const lines = [];
    lines.push(WORLD_DM_PROTOCOL);
    const world = DnD.Worldview.forGame(game);
    const worldview = String(world?.worldview || '').trim();
    if (worldview) {
      lines.push('');
      lines.push('# 全局世界观');
      lines.push('剧本与当前世界状态优先；以下只用于补足未覆盖内容的风格与宏观锚点。');
      lines.push(worldview);
    }
    lines.push('');
    lines.push('# 当前世界状态');
    lines.push('```json');
    lines.push(JSON.stringify({
      campaign: campaignForWorld,
      world: {
        ...clock,
        currentLocation: w.currentLocation,
        region: w.region,
        inWorldDate: formatWorldDate(w),
        weather: w.weather,
        beat: w.beat,
        lastWorldTurnBeat: w.lastWorldTurnBeat,
        lastWorldTurnDay: w.lastWorldTurnDay,
        lastWorldTurnAt: w.lastWorldTurnAt
      },
      npcs: (game.state.npcs || []).map((npc) => ({
        id: npc.id,
        name: npc.name,
        attitude: npc.attitude,
        location: npc.location,
        status: npc.status,
        inScene: !!npc.inScene,
        threadId: npc.threadId,
        nextActionAt: npc.nextActionAt
      })),
      quests: game.state.quests,
      clocks: game.state.clocks,
      flags: game.state.flags,
      worldBrief: game.worldBrief,
      pendingTimeSkips: (game.timeSkips || []).filter((skip) => skip.status === 'pending')
    }, null, 2));
    lines.push('```');
    lines.push('');
    lines.push('# 内容索引');
    lines.push(contentIndexText(content));
    const files = contentFiles(content);
    const scenarioRules = String(files['dm/world.md'] || files['dm/screen.md'] || '').trim();
    if (scenarioRules) {
      lines.push('');
      lines.push('# 剧本世界层规则（优先于通用习惯）');
      lines.push('以下内容来自当前剧本速查。只把它用于世界层；忽略其中面向 DM1/PC 的开场、战斗和场景指令。');
      lines.push(truncate(scenarioRules, 4000));
    }
    lines.push('');
    lines.push(worldManifestText(game, { threadId: '*', maxChars: 3000 }));
    const changes = worldChangesText(game, { limit: 5, threadId: '*' });
    if (changes) {
      lines.push('');
      lines.push(changes);
    }
    lines.push('');
    lines.push('# 最近世界日志');
    // Keep the automatic log window focused on recent continuity. DM2 can read
    // older entries with `read_world_log`; a large auto-injected novel makes it
    // continue the previous scene instead of settling only what is due.
    const recent = recentWorldLog(game, { limit: 30 });
    lines.push(recent.length ? truncate(recent.map(formatWorldLogEntry).join('\n\n'), 8000) : '（还没有世界日志。）');
    lines.push('');
    lines.push('# 世界回合任务');
    lines.push('- 读取自上次世界回合以来的日志，只结算已经排定/到期的进程；没有到期进程时保持现状，不要新增剧情钩子。');
    lines.push('- 只推进世界层；不要替玩家或 AI 玩家行动，不要写对话。');
    lines.push('- 结束时必须调用 `world_brief`；没有变化就写安静简报。');
    if (textMode) {
      lines.push('');
      lines.push(TEXT_TOOL_PROTOCOL);
      lines.push('');
      lines.push('## 世界工具目录');
      lines.push(worldToolCatalog());
    }
    return lines.join('\n');
  }

  function buildTimeSkipUserMessage(request) {
    const lines = [];
    lines.push('## 时间跳跃请求');
    lines.push(`<time_skip_request>${JSON.stringify(request)}</time_skip_request>`);
    lines.push('```json');
    lines.push(JSON.stringify(request, null, 2));
    lines.push('```');
    lines.push('');
    lines.push('请按世界层规则结算这次跳跃：');
    lines.push('1. 先读世界日志和当前状态；');
    lines.push('2. 按天/段推进天气、NPC 议程、clocks、flags 和世界事件；');
    lines.push('3. 如果中途发生必须由 DM1 细演的事件，提前中断；');
    lines.push('4. 最后**必须调用一次** `time_skip_result`，传入 time_skip_id、status、actual_day/actual_minute、summary；');
    lines.push('5. 如果拒绝，status=rejected，不要推进时钟，并在 reason 里写世界内理由；');
    lines.push('6. 如果批准或修改，把时钟推进到实际结束时间；如果世界使用虚构历法，在 actual_day/actual_minute 之外再传 in_world_date；');
    lines.push('7. 用 `world_brief` 写 2–5 句给 DM1 的可见结果摘要。');
    lines.push('');
    lines.push('不要写玩家对话，不要替 AI 玩家决定 downtime 行动，不要展示你的内部推演。');
    return lines.join('\n');
  }
