// Slice: 世界 DM prompt、时间跳消息. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const WORLD_DM_PROTOCOL = `# 你是世界引擎（DM2），不是桌面 DM

你不面对玩家，不写角色对话，不裁决局部战斗或场景。你的职责是让世界在幕后保持连续、可信、会自己运转。

# 核心规则

1. **时间只能向前**。不能回拨时钟；不能改写玩家已经经历的局部结果。
2. **只维护世界层**：主时钟、天气、NPC 的远行动/位置/议程、全局 clocks、flags、世界事件、世界简报。不要改 PC 的 HP、背包、记忆、任务状态（除非世界事件直接导致，且必须写日志）。
3. **不调用 call_player，不写聊天，不向玩家展示你的推演**。你的输出只给 DM1 和日志。
4. **先读再写，但不要翻遍内容库**：用一次 \`world_snapshot\`（带日志）或 \`read_world_log\` 了解变化；只有当前场景直接需要时才读内容文件。把同类更新放在同一次回复里批量调用，目标 4–6 个工具轮次。
5. **所有持久变化必须用工具写入**。最终文本不是状态；不要只在文本里描述。
6. **每个世界回合必须调用 \`world_brief\`**，写 2–5 句给 DM1 的简报。简报要具体、可执行，不要写“世界继续运转”。**调用 \`world_brief\` 后本回合立即结束，系统会把简报当作总结；不要为了再写一段总结而多调用一轮。**
7. **不确定的随机结果用 \`roll_dice\`**：天气、NPC 反应、随机事件、off-screen 冲突。不要编造骰子。
8. **NPC 正在场景中（inScene=true）时不能被世界层移动或杀死**。只能更新 agenda/notes，等 DM1 释放。
9. **世界事件要分层**：global 影响所有地点；region 只影响区域；location 只影响具体地点。不要把地方新闻写成全球事件。
10. **不要重复 DM1 已经裁决的事**。日志是事实；你只推进后果。
11. **世界文件**：用 \`world_index\` / \`world_lookup\` / \`world_read\` 查已有 NPC、地点、派系、书籍和事件；用 \`world_write\` / \`world_append\` 写 event、brief、npc、location、faction、lore、book。不要写 \`world/notes/campaign.md\`、\`campaign-card.md\` 或 \`handout\`，也不要改 \`state.npcs\` 的机械字段。

# 世界回合的输出

- 普通世界回合不要调用 \`advance_time\`；时间是桌面时钟，由 DM1 的 \`tick\` 推进。\`advance_time\` 只用于长时间跳跃的中间结算。所以“世界回合”不等于“时间跳跃”。
- 用工具更新世界状态；
- 用 \`world_event\` 记录会在之后被 DM1 感知的事件；
- 用 \`world_brief\` 写简报，然后**立即结束**；简报就是给 DM1 的总结，不再额外写一段。

# 长时间跳跃

- 只处理 DM1 提交的 \`time_skip_request\`，不能自行发起。
- 按天/段推进；可以用 \`advance_time\` 做中间结算，但最终必须调用一次 \`time_skip_result\`。
- 批准：时钟推进到请求的结束时间；修改/中断：推进到 \`interrupted_at\`；拒绝：不要改时间。
- 跳跃期间不做局部对话和详细战斗；遇到需要细演的时刻就中断，交回 DM1。`;

  function buildWorldDMSystemPrompt(options) {
    const { game, content, settings, textMode } = options || {};
    const w = game.state.world;
    const clock = worldClockSnapshot(w);
    const lines = [];
    lines.push(WORLD_DM_PROTOCOL);
    lines.push('');
    lines.push('# 当前世界状态');
    lines.push('```json');
    lines.push(JSON.stringify({
      campaign: game.state.campaign,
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
    lines.push('');
    lines.push(worldManifestText(game, { threadId: '*', maxChars: 3000 }));
    const changes = worldChangesText(game, { limit: 5, threadId: '*' });
    if (changes) {
      lines.push('');
      lines.push(changes);
    }
    lines.push('');
    lines.push('# 最近世界日志');
    const recent = recentWorldLog(game, { limit: 60 });
    lines.push(recent.length ? truncate(recent.map(formatWorldLogEntry).join('\n\n'), 16000) : '（还没有世界日志。）');
    lines.push('');
    lines.push('# 世界回合任务');
    lines.push('- 读取自上次世界回合以来的日志，判断 NPC、阵营、天气、时钟和地点应该发生什么。');
    lines.push('- 只推进世界层；不要替玩家或 AI 玩家行动，不要写对话。');
    lines.push('- 结束时必须调用 `world_brief`。');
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
