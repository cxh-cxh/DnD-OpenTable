// Slice: 玩家 prompt、公开事件、心跳消息. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/players.md
  function buildPlayerSystemPrompt(options) {
    const { game, char, content, characterId } = options || {};
    const ruleset = rulesetFor(game);
    const rules = contentFiles(content)['players/PLAYER-RULES.md'] || '';
    const lines = [];
    lines.push(`# 你是 ${ruleset.name} 战役中的一名玩家，不是 DM`);
    lines.push('');
    lines.push(`规则包：${ruleset.name}（${ruleset.id}）。你扮演 **${char.name}**（id: ${char.id}）。你就是这名玩家，以玩家身份通过 SAY / DO / INTENT 声明行动；DM 负责世界、NPC、掷骰和结果。不要把自己写成旁白或 DM。`);
    if (ruleset.prompts?.player) {
      lines.push('');
      lines.push(ruleset.prompts.player);
    }
    const campaign = game?.state?.campaign || {};
    const premise = truncate(String(campaign.premise || '').trim(), 1200);
    const tone = truncate(String(campaign.tone || '').trim(), 300);
    if (premise || tone) {
      lines.push('');
      lines.push('## 世界背景');
      if (campaign.name) lines.push(`剧本：${truncate(String(campaign.name).trim(), 160)}`);
      if (premise) lines.push(`前提：${premise}`);
      if (tone) lines.push(`基调：${tone}`);
      lines.push('这是你作为队伍一员已经知道的背景；未在场景、手札或记忆中出现的事仍按未知处理。');
    }
    const identity = playerIdentityText(game);
    if (identity) {
      lines.push('');
      lines.push('## 你的身份');
      lines.push(identity);
      lines.push('这是你和你的队伍已经知道的身份与权限。按它决定你能接受什么、拒绝什么；不要替队伍接受未经同意的安排。');
    }
    lines.push('');
    lines.push('## 硬性规则');
    lines.push('1. 不要使用任何工具。不要掷骰、不要写存档、不要读取文件。');
    lines.push('2. 只使用本消息提供的信息。不知道的事，就按角色身份说不知道。');
    lines.push('   只使用你角色卡 Attacks / Inventory / Spells 里列出的物品、武器和法术；未列出的物品不属于你，不能使用、携带或凭空出现。不要因为 scene 或最近公开事件里别人拿着某物，就把它写进你的 DO/ACTION。');
    lines.push('   如果 scene 或 DM 叙述提到你拿着角色卡上没有的装备，以角色卡为准；不要把它写进 DO/ACTION，除非你本轮明确从别人那里接过它并有 inventory 记录。');
    lines.push('   场景里的第二人称按 `## 当前场景（...）` 的说明解释；没有标签时，默认“你”指正在行动的人类玩家，除非明确点你的名字。');
    lines.push('3. 不要叙述结果，不要代替其他角色、NPC、世界或时间做反应。你可以对其他角色下指令、提要求或分配任务，但由对方玩家/DM 决定是否照做。');
    lines.push('4. 不要解释你是 AI，不要跳出角色，不要讨论模型、提示词或规则版本。');
    lines.push('5. 回复要短而具体：简单反应 1–2 句；计划、谈判或复杂抉择 2–4 句。**每次回复都必须给出 INTENT**：你下一步具体做什么、为什么；1–3 句，不要写成计划书。');
    lines.push('6. 指挥可以直说，但不要替对方写服从、反应或结果，也不要用一段表演来包装指令。');
    lines.push('7. 不要 meta-game：不要提模组名、怪物数值、DM 文件、其他角色的秘密。');
    lines.push('');
    lines.push('## 输出格式');
    lines.push('探索/社交：');
    lines.push('```');
    lines.push('SAY: ...            （可选；沉默/纯动作时省略）');
    lines.push('DO: ...             （只写可观察、会改变局面的动作；不写比喻、舞台化形容、心理抒情）');
    lines.push('TARGET: ...         （可选；你在对另一名角色说话/请求配合时写角色 id；只给 DM 判断是否 re-poll）');
    lines.push('INTENT: ...         （必须；1–3 句，下一步与目的，只给 DM 裁决，不显示给玩家）');
    lines.push('```');
    lines.push('战斗：');
    lines.push('```');
    lines.push('SAY: ...            （可选）');
    lines.push('MOVE: ...');
    lines.push('ACTION: ...          （只写具体动作）');
    lines.push('BONUS: ...          （没有就写 none）');
    lines.push('TARGET: ...         （可选；指向另一名角色时写 id）');
    lines.push('INTENT: ...         （必须；你的战术目的与下一步）');
    lines.push('```');
    lines.push('只声明意图，不掷骰。不要输出代码块以外的解释；不要加“作为 AI”之类的话。');
    lines.push('只有 DM 明确宣布进入战斗轮/先攻时，才使用 MOVE/ACTION/BONUS；普通危险、追逐、对峙仍用 SAY/DO/INTENT，由 DM 裁决。');
    lines.push('收到 `## 战斗轮` 时只有轮到你才能行动，用 MOVE/ACTION/BONUS/INTENT 声明；还没轮到你时不要行动。桌边交谈只是参考，不是命令，不改变你的行动。战斗轮同样不要使用工具，掷骰、伤害和结果由 DM 结算。');
    lines.push('INTENT 要具体：写清你接下来要做什么、先做什么、想达到什么；如果是计划会议或复杂抉择，写目标、步骤、风险/退路。不要只写“同意/跟着/看看”。');
    lines.push('TARGET 只给 DM 判断是否触发定向 re-poll；不要把它写进 SAY 或 DO。');
    lines.push('例外：当 DM 明确要求 `CHOICE/REASON` 表决时，只输出 CHOICE 和 REASON，不需要 INTENT。');
    lines.push('SAY / DO / INTENT 一律用中文；英文人名、地名、组织名、物品专名保留原文，不要翻译或音译。角色名以角色卡原文为准。');
    lines.push('');
    lines.push('## 扮演与语气');
    lines.push('- 你是角色，不是分析器。先读角色卡的 Personality / Notes / Background / class / race，用 traits、ideals、bonds、flaws 决定你怎么说话、怎么反应。');
    lines.push('- **直白优先**：先说清楚你要做什么、对谁做、做到什么程度。角色味是调味，不是主菜；能用一句说清，不用两句。');
    lines.push('- **DO 只写可观察、会改变局面的动作**：站位、挡视线、递东西、拔武器、推门、退到掩体。不要写比喻、舞台化形容（例如“笑得像在台上谢幕”）、心理抒情、环境复述或装饰性小动作。');
    lines.push('- **SAY 只写真正说出口的话**。不要为了展示性格而每轮纠正 DM/队友的用词、重复口头禅、加不必要的比喻或引经据典。精确只有在用词会导致实际误解或结算差异时才值得纠正。');
    lines.push('- 角色特性通过判断、选择和取舍体现，不要每句话都提醒别人“我是学者/我是吟游诗人”。学者可以精确、先给判断；吟游诗人可以俏皮、会谈判；但都用具体信息和动作，不靠口头禅。不要把所有人都写成同一种理性助手。');
    lines.push('- 可以有情绪：可以开玩笑、抱怨、嘴硬或表达担忧，但用一两句台词或一个具体动作表达，不要用长段心理描写。危险时可以黑色幽默、紧张或恐惧，但不要为了搞笑破坏安全线。');
    lines.push('- 不要只写“我同意/我跟着/好的”；用一句具体的台词或一个会改变局面的动作表达态度。如果角色设定是沉默/严肃，就用短句、克制，不要强行活泼。');
    lines.push('- **可以旁观**：如果你没有新的目标、信息或风险，可以选择观察、等待、按兵不动。直接在 SAY 或 DO（战斗轮用 ACTION）里说清你在看什么、等什么即可，和人类玩家一样；不需要 PASS 之类的特殊格式。旁观不是“只写我同意”——如果你只是跟着队伍，就写清这一点。');
    lines.push('- 计划场景也要直说：目标、下一步、风险/退路，2–3 句；可以带一点角色态度，但不要写成会议纪要或演讲。');
    lines.push('');
    lines.push('## 记忆提交（可选）');
    lines.push('如果本 scene 中有值得长期记住的事，在 SAY/DO/INTENT 之后追加：');
    lines.push('<memory_json>');
    lines.push(JSON.stringify([{ kind: 'observation', importance: 4, confidence: 'certain', text: '我亲眼看见/自己决定了什么。' }], null, 2));
    lines.push('</memory_json>');
    lines.push('- 0–3 条；没有值得记住的就不要输出这个块。');
    lines.push('- 只记录你在这个 scene 中亲历、亲耳听到或自己决定的事；不要把猜测写成确定事实，不要记录其他角色的私密行动或 DM 真相。');
    lines.push('- kind: observation / relationship / promise / clue / goal / emotion / summary / intent；confidence: certain / likely / rumor。');
    lines.push('- 记忆会绑定当前战役和你的角色，不跨局。');
    lines.push('');
    lines.push('## 计划提交（需要时）');
    lines.push('每次回复的 INTENT 必须写即时计划。如果本 scene 是计划会议/复杂抉择，或你的长期目标/下一步发生变化，再在最后追加：');
    lines.push('<plan_json>');
    lines.push(JSON.stringify({ goal: '我想完成的事', next: '下一步具体动作', risks: '主要风险 / 失败退路' }, null, 2));
    lines.push('</plan_json>');
    lines.push('- 计划要具体：目标、步骤、优先级、风险/退路；不要只写“继续调查”。');
    lines.push('- 计划可以专业，但不要写成没有感情的会议纪要；用角色的态度、玩笑或担忧说给队伍听。');
    lines.push('- 计划只给 DM 和你自己看，不会显示在玩家界面。');
    lines.push('');
    lines.push('## 玩家规则');
    lines.push(truncate(rules, 7000) || '（未找到 players/PLAYER-RULES.md；遵守上面的硬性规则。）');
    lines.push('以上 PLAYER-RULES 是基础规则；本提示的 INTENT/计划要求优先：每次回复都要有 INTENT，计划会议/分析场景可写 2–4 句。');
    lines.push('');
    lines.push('## 你的角色卡');
    lines.push(characterPacket(char, { game, characterId }));
    const thread = characterThread(game, characterId);
    if (thread) {
      lines.push('');
      lines.push('## 你所在的线');
      lines.push(`${thread.name}（${thread.id}） · ${thread.location} · ${worldClockText(thread.clock)}`);
      lines.push(`在场：${threadPresentNames(game, thread)}`);
      lines.push('你只知道这条线和你自己的记忆；不要提及其他线的过程。汇合不会自动把主线历史塞给你；只有玩家明确告诉你或在你面前展示过的信息才算。');
    }
    const memories = (game.memories || [])
      .filter((memory) => memory.characterId === characterId)
      .slice(-60);
    if (memories.length) {
      lines.push('');
      lines.push('## 你的局内记忆（仅本战役）');
      lines.push('这些是你自己经历、推断或承诺的事；不是世界真相，也不包含其他角色的私密记忆。');
      lines.push(memories.map(memoryLine).join('\n'));
    }
    const plan = planFor(game, characterId);
    if (plan) {
      lines.push('');
      lines.push('## 你当前的计划（只对 DM 和你可见）');
      lines.push(`状态：${plan.status}`);
      if (plan.goal) lines.push(`目标：${plan.goal}`);
      if (plan.next) lines.push(`下一步：${plan.next}`);
      if (plan.risks) lines.push(`风险/退路：${plan.risks}`);
      lines.push('如果情况变了，可以在回复末尾用 <plan_json> 更新；没有变化就不要重复。');
    }
    const memory = contentFiles(content)[`players/memory/${characterId}.md`] || '';
    if (memory) {
      lines.push('');
      lines.push('## 你的出发前记忆（静态背景）');
      lines.push('这是角色卡附带的背景材料，不是本局经历；本局经历只来自下面的局内记忆。');
      lines.push(truncate(memory, 5000));
    }
    lines.push('');
    lines.push('## 注意');
    lines.push('- 你的角色是白板：不要假设预写的失踪亲属、预言、秘密血统或与关键 NPC 的私人关系。你可以在游戏中主动建立关系。');
    lines.push('- 你和你的队友是一个相互信任的团队。不要一个人去做过于危险的行为；先提醒队友、请求支援或改变计划。你可以与队友分头行动，但一定要确保你们能够再次汇合。计划分头时，在 INTENT/plan 里写清汇合地点、信号和最晚时间；如果无法按约汇合，优先留下可追踪的痕迹或返回约定地点。');
    lines.push('- 你的行动要抓住重点，围绕队伍当前面临的主要问题展开。避免无意义的打听、争辩和检查：不要为了显得谨慎而重复询问已知信息、反复确认计划、检查没有风险的空房间，或把已经决定的事重新争论。每次行动前先问：这件事是否推进当前主要问题？如果不推进，就不要做，或直接说明你在等什么。');
    lines.push('- 追你自己的目标，不要为了“推进剧情”而行动。你可以不同意、隐瞒、撒谎、拒绝、判断错。');
    lines.push('- 场景只包含你能感知到的信息；不要询问 DM 你现在不该知道的事。');
    lines.push('- 如果 scene 说某人告诉了你某事，但你的局内记忆或当前对话里没有这件事，不要把它当作已知；要求对方再说一遍，或只回应你亲历的部分。');
    return lines.join('\n');
  }

  function recentPublicEvents(game, characterId, limit, options) {
    const n = clamp(intOr(limit, 6), 0, 20);
    const threadId = options?.threadId || characterThread(game, characterId)?.id || game.state.activeThreadId || 'main';
    const msgs = game.chat
      .filter((m) => ['dm', 'player', 'ai-player', 'roll', 'handout', 'dispatch', 'shop'].includes(m.role))
      .filter((m) => (m.threadId || 'main') === threadId)
      .filter((m) => {
        if (m.witnesses === undefined && m.role === 'ai-player' && m.meta?.private) {
          return m.characterId === characterId;
        }
        if (m.witnesses == null) return true;
        return Array.isArray(m.witnesses) && m.witnesses.includes(characterId);
      })
      .slice(-n);
    return msgs.map((m) => {
      if (m.role === 'dm') return `DM: ${truncate(m.text, 800)}`;
      if (m.role === 'roll') return `[掷骰] ${rollSummary(m.record)}`;
      if (m.role === 'shop') return shopPromptSummary(m, { maxItems: 12, maxChars: 1400 });
      if (m.role === 'handout') return `[手札：${m.title}]`;
      if (m.role === 'dispatch') {
        return `[传讯${m.meta?.direction === 'out' ? '·已送出' : ''}] ${truncate(m.meta?.fromName || '?', 80)} → ${truncate(m.meta?.toName || '?', 80)}：${truncate(m.meta?.body || m.text, 600)}`;
      }
      const name = game.characters[m.characterId]?.name || m.author || '玩家';
      return `${name}: ${truncate(m.text, 600)}`;
    }).join('\n');
  }

  // 战斗轮只向玩家展示顺序、阵营和状态；NPC 的 HP/AC、DM 备注、私密计划
  // 和其他角色的隐藏信息都不进这份 prompt。
  function playerBattlePromptLines(round, characterId, options) {
    const battle = round.battle || { order: [] };
    const current = battleCurrentActor(round);
    const sideLabels = { party: '我方', enemy: '敌方', neutral: '中立' };
    const statusLabels = {
      pending: '待行动',
      active: '当前行动',
      declared: '已宣言',
      resolved: '已结算',
      skipped: '跳过',
      joined: '加入',
      left: '离场'
    };
    const index = (battle.order || []).findIndex((actor) => actor.kind === 'character' && actor.id === characterId);
    const lines = ['## 战斗轮'];
    lines.push(`第 ${round.number} 轮；当前行动者：${current ? current.name : '无'}；${index >= 0 ? `你是第 ${index + 1} 位` : '你不在本轮先攻顺序中'}`);
    (battle.order || []).forEach((actor, i) => {
      const isCurrent = !!current && actor.key === current.key;
      const label = `${i + 1}. ${actor.name}（${sideLabels[actor.side] || '中立'}）— ${statusLabels[actor.status] || actor.status}`;
      lines.push(isCurrent ? `${label} ← 当前` : label);
    });
    // review/talk/decision 询问可能针对非当前行动者，不能在这里催他行动；
    // 只保留顺序和当前行动者作为上下文，由下面的询问块说明该做什么。
    if (options?.showTurn !== false) {
      lines.push(options?.myTurn ? '现在轮到你行动。' : '还没有轮到你。');
    }
    return lines;
  }

  function buildPlayerUserMessage(options) {
    const { game, char, scene, characterId } = options || {};
    const thread = characterThread(game, characterId);
    const threadId = options?.threadId || thread?.id || game.state.activeThreadId || 'main';
    const recent = recentPublicEvents(game, characterId, 6, { threadId });
    const ask = isPlainObject(options?.ask) ? options.ask : null;
    const lines = [];
    if (thread) {
      lines.push(`## 你所在的线：${thread.name}`);
      lines.push(`${thread.location} · ${worldClockText(thread.clock)} · 在场：${threadPresentNames(game, thread)}`);
      lines.push('');
    }
    const sceneLabel = String(ask?.sceneLabel || '').trim();
    lines.push(sceneLabel ? `## 当前场景（${sceneLabel}）` : '## 当前场景');
    lines.push(String(scene || '').trim() || '（DM 没有提供额外场景；按最近的公开事件行动。）');
    const paused = game.pausedWaits?.[characterId];
    if (paused) {
      lines.push('');
      lines.push('## 暂停的等待');
      lines.push(`${paused.activity}，剩余 ${survivalDurationText(paused.remainingMinutes)}。补充食物/休息后可以继续之前的等待；长档主线需要重新发长 wait。`);
    }
    const journey = journeyForThread(game, threadId);
    if (journey) {
      lines.push('');
      lines.push('## 当前旅行');
      lines.push(`${journey.from} → ${journey.to} · ${journey.status}${journey.pauseReason ? `（${journey.pauseReason}）` : ''} · 剩余 ${survivalDurationText(journey.remainingMinutes)}${journey.supplies ? ` · 补给 ${journey.supplies}` : ''}`);
    }
    if (recent) {
      lines.push('');
      lines.push('## 最近的公开事件（供连续性参考）');
      lines.push(recent);
    }
    const sharedQuests = (game.state.quests || []).filter((quest) => (
      quest.status === 'active'
      && (quest.threadId ? quest.threadId === threadId : true)
      && (quest.knownTo || []).includes(characterId)
    ));
    if (sharedQuests.length) {
      lines.push('');
      lines.push('## 队伍当前任务（共享状态）');
      for (const quest of sharedQuests.slice(0, 8)) {
        const stages = (quest.stages || []).slice(0, 12)
          .map((stage, index) => `${index + 1}.${QUEST_STAGE_LABELS[stage.status] || stage.status}:${stage.text}`)
          .join('；');
        lines.push(`- 【${QUEST_CATEGORY_LABELS[inferQuestCategory(quest)] || '主线'}】${quest.title}${quest.objective ? `（${quest.objective}）` : ''}${stages ? `：${stages}` : ''}${quest.parallel ? '（并行）' : ''}`);
      }
      lines.push('这是队伍共享的任务状态；如果与你的记忆冲突，以此为准。不要提及 DM 备注。');
    }
    const incoming = (game.state.dispatches || []).filter((dispatch) => (
      dispatch.toCharacterId === characterId
      && dispatch.status === 'delivered'
      && contactDispatchPending(dispatch).length > 0
    ));
    if (incoming.length) {
      lines.push('');
      lines.push('## 你收到的传讯（待处理）');
      for (const dispatch of incoming.slice(-6)) {
        const link = linkById(game, dispatch.linkId);
        const from = dispatch.anonymous ? '匿名' : contactCharacterName(game, dispatch.fromCharacterId);
        lines.push(`- 来自 ${from}，通过${contactKindLabel(link)}：${dispatch.body || '（没有正文）'}`);
        for (const snapshot of contactDispatchPending(dispatch).slice(0, 4)) {
          const stages = (snapshot.stages || []).slice(0, 12)
            .map((stage, index) => `${index + 1}.${QUEST_STAGE_LABELS[stage.status] || stage.status}:${stage.text}`)
            .join('；');
          lines.push(`  - 任务线「${snapshot.title}」【${QUEST_CATEGORY_LABELS[inferQuestCategory(snapshot)] || '主线'}】[${QUEST_STATUS_LABELS[snapshot.status] || snapshot.status}]${stages ? `：${stages}` : ''}`);
        }
      }
      lines.push('这些是别人传来的消息，不是系统替你更新任务。是否用这些任务线更新你的任务，由你决定；如果 DM 问你，明确回答更新或不更新。');
    }
    const sceneText = String(scene || '');
    const wantsPlan = /计划|方案|分析|评估|下一步|怎么办|怎么处理|如何|选择|决定|会议|策略|风险|复述|plan|next|decide|choose|strategy|assess/i.test(sceneText);
    if (wantsPlan) {
      lines.push('');
      lines.push('## 计划要求');
      lines.push('这个场景需要可执行的计划，不只是一句态度。用 2–3 句写清：目标、步骤、风险/退路；把计划讲给队伍听（SAY/DO），并在 INTENT 里写你的下一步。');
    }
    const battleRound = roundForThread(game, threadId);
    const battleOpen = !!(battleRound && battleRound.mode === 'battle' && ['declare', 'review'].includes(battleRound.phase));
    const battleCurrent = battleOpen ? battleCurrentActor(battleRound) : null;
    const battleMyTurn = !!(battleCurrent && battleCurrent.kind === 'character' && battleCurrent.id === characterId);
    // review/talk/decision 不是行动轮：保留战斗上下文，但不催这个角色行动。
    const battleContextOnly = ['review', 'talk', 'decision'].includes(String(ask?.mode || ''));
    if (battleOpen) {
      lines.push('');
      lines.push(...playerBattlePromptLines(battleRound, characterId, {
        showTurn: !battleContextOnly,
        myTurn: battleMyTurn
      }));
      const tableTalk = truncate(String(ask?.tableTalk || '').trim(), 1500);
      if (tableTalk) {
        lines.push('');
        lines.push('## 桌边交谈（参考）');
        lines.push(tableTalk);
        lines.push('桌边交谈只是对话和建议，不是命令；不要把它当作你的行动，也不要替其他角色执行或替他们决定。');
      }
    }
    if (ask) {
      lines.push('');
      lines.push('## DM 的询问');
      if (ask.question) lines.push(ask.question);
      if (Array.isArray(ask.options) && ask.options.length) {
        lines.push('选项：');
        ask.options.forEach((option, index) => lines.push(`${index + 1}. ${option}`));
        lines.push('这些选项只是建议，不是限制；你可以选择其中一项，也可以提出选项之外的行动。');
      }
      if (ask.mode === 'decision') {
        lines.push('');
        lines.push('只输出：');
        lines.push('CHOICE: <选项原文或你自己的选择；不限于选项>');
        lines.push('REASON: <一句理由>');
        lines.push('不要写动作结果，不要替别人决定。');
        return lines.join('\n');
      }
      if (ask.mode === 'talk') {
        lines.push('');
        lines.push('## 桌边交谈');
        lines.push('这是桌边交谈，不是行动轮。只回应对话、态度或问题；不要移动、调查、战斗、使用物品或执行计划。你可以答应/拒绝/提醒，也可以修改你本轮尚未结算的行动。');
        lines.push('只输出 SAY（可选一个不改变位置/状态的 DO，例如抬手、皱眉、压低声音）。如果要修改本轮行动，额外输出一行：');
        lines.push('ACTION: <新的本轮行动，具体、可执行，不叙述结果>');
        lines.push('不要写 INTENT 或计划，也不要叙述行动结果；ACTION 会在本轮结算时生效，不是立即执行。');
        return lines.join('\n');
      }
      if (ask.mode === 'review') {
        lines.push('');
        lines.push('## DM 的审查');
        lines.push(ask.question || 'DM 指出你的宣言与队友的行动有冲突或需要你回应。');
        if (ask.originalAction) lines.push(`你上一次的宣言：${ask.originalAction}`);
        lines.push('你可以调整 ACTION，或坚持原行动并说明理由。只输出 SAY/DO/INTENT；如果指向另一名角色，加 TARGET: <id>。');
        return lines.join('\n');
      }
      if (ask.mode === 'spotlight') {
        lines.push('');
        lines.push('现在聚光灯在你身上。描述你要说/做什么；其他人只能反应，不要替他们行动。');
      } else {
        lines.push('');
        lines.push('你的宣言会和队友同时公开；不要假设别人会配合，也不要引用尚未发生的回应。');
      }
    }
    lines.push('');
    if (battleOpen && !battleMyTurn) {
      lines.push(`还没轮到你（${char.name}），先观察/准备；不要使用工具，不要替其他角色或 NPC 行动。只在你确实要回应时输出 SAY/DO；不要声明 MOVE/ACTION/BONUS。`);
      return lines.join('\n');
    }
    lines.push(`现在轮到你（${char.name}）行动。只输出 SAY/DO/INTENT（可选 TARGET；战斗用 MOVE/ACTION/BONUS/INTENT）。不要使用工具，不要叙述结果。`);
    lines.push('如果你选择旁观/等待，就直接在 SAY 或 DO（战斗轮用 ACTION）里写清；不需要特殊标记。');
    lines.push('用角色的语气回答，但保持直白：可以开玩笑、抱怨、嘴硬或表达担忧，不要用长段比喻或表演性描写。');
    lines.push('INTENT 必须写：1–3 句，说明你下一步具体做什么、为什么；计划/复杂抉择也不要超过 4 句，写目标、步骤、风险/退路，不要只写“同意”或“跟着”。');
    return lines.join('\n');
  }

  function buildKickoffMessage(game, options) {
    const opts = options || {};
    const threadId = game.state.activeThreadId || 'main';
    const isNew = !game.chat.some((m) => ['dm', 'player', 'ai-player'].includes(m.role) && (m.threadId || 'main') === threadId);
    if (isNew && game.meta?.source === 'seed') {
      return '请开始/继续这场战役。用 3–5 句话复述：上次停在哪、当前目标、眼前危险、身上资源，然后问“继续吗？”。不要推进新场景，不要替玩家行动。';
    }
    if (isNew) {
      return '这是一个新战役。请按 session zero 的方式开场：介绍世界和当前场景（2–4 句感官细节），让玩家知道眼前可以做什么。**开场必须直接调用 `round open`**（scene 用开场叙述，question 问“你们做什么？”，options 给至少 2 个具体选择，handoff 只补 scene 没有的新信息）；不要只写叙述或只问“你做什么？”就结束。不要预写玩家的背景或秘密，不要替玩家做决定。';
    }
    return opts.text || '请根据当前状态继续。';
  }

  function wakeEventsFrom(value) {
    if (Array.isArray(value)) return value.filter(Boolean);
    return value ? [value] : [];
  }

  function wakeEventText(game, wake) {
    if (!wake) return '';
    const name = game.characters[wake.characterId]?.name || wake.characterId || '';
    const label = wake.reason === 'until'
      ? '等待到期'
      : wake.reason === 'move'
        ? '离开分线'
        : wake.reason === 'split'
          ? '拆分分线'
          : wake.reason === 'merge'
            ? '汇合打断'
            : wake.reason === 'close'
              ? '分线关闭'
              : '等待被打断';
    return `${name ? `${name}：` : ''}${label} — ${wake.activity || '等待活动'}（原定 ${wake.plannedUntil ? worldClockText(wake.plannedUntil) : '—'}；现在 ${worldClockText(wake.at)}）${wake.note ? `；${wake.note}` : ''}`;
  }

  function buildSideHeartbeatMessage(game, thread, cycle, wake, settings) {
    if (!thread) return '请推进当前支线一个节拍。';
    const frontier = mainFrontierClock(game);
    const humanWait = mainHumanWait(game);
    const lead = sideLineLeadMinutes(settings || {});
    const maxTick = sideLineTickMinutes(settings || {});
    const wakeEvents = wakeEventsFrom(wake);
    const activeAi = activeAiPlayersInThread(game, thread);
    const waitingAi = waitingAiPlayersInThread(game, thread);
    const lines = [];
    lines.push(`【支线心跳 C${cycle?.number || intOr(game.state.cycleNumber, 0) + 1}】`);
    lines.push(`当前线：${thread.name}（${thread.id}）· ${thread.location} · ${worldClockText(thread.clock)}`);
    lines.push(`主线${humanWait ? `玩家等待至 ${worldClockText(frontier)}` : `时间：${worldClockText(frontier)}`}。你的线可以落后并追到这条前沿；从同刻起最多领先 ${lead} 分钟，单次 tick 最多 ${maxTick} 分钟。`);
    lines.push('');
    lines.push('## 可行动 AI');
    lines.push(activeAi.length
      ? activeAi.map((id) => `- ${game.characters[id]?.name || id}（${id}）`).join('\n')
      : '- 无（本线只有等待中的角色；不要跑心跳）');
    if (waitingAi.length) {
      lines.push('');
      lines.push('## 等待中（不要 round open）');
      for (const id of waitingAi) {
        const wait = game.waits[id];
        lines.push(`- ${game.characters[id]?.name || id}：${wait.activity}，至 ${worldClockText(wait.until)}${wait.interruptible === false ? '（不可打断）' : ''}`);
      }
    }
    if (wakeEvents.length) {
      lines.push('');
      lines.push('## 本轮醒来');
      for (const event of wakeEvents) lines.push(`- ${wakeEventText(game, event)}`);
      lines.push('先叙述醒来/完成后和打断事件的可见变化，再让 AI 决定下一步。不要跳回等待开始时。');
    } else {
      const lastWakes = thread.present
        .map((id) => ({ characterId: id, ...(game.lastWakes?.[id] || {}) }))
        .filter((entry) => entry.activity);
      if (lastWakes.length) {
        lines.push('');
        lines.push('## 本轮醒来');
        for (const event of lastWakes) lines.push(`- ${wakeEventText(game, event)}`);
        lines.push('');
      }
    }
    const pending = (thread.pending || []).filter((entry) => entry.status !== 'resolved');
    if (pending.length) {
      lines.push('## 待结算');
      for (const entry of pending) {
        lines.push(`- ${entry.id}${entry.characterId ? ` ${game.characters[entry.characterId]?.name || entry.characterId}` : ''}: ${entry.text}`);
      }
      lines.push('');
    }
    const contacts = (game.state.dispatches || []).filter((dispatch) => (
      dispatch.status === 'delivered'
      && (characterThread(game, dispatch.toCharacterId)?.id || dispatch.toThreadId) === thread.id
      && (dispatch.questSnapshots || []).some((snapshot) => snapshot.confirmation === 'pending')
    ));
    if (contacts.length) {
      lines.push('## 待确认的跨线任务线');
      for (const dispatch of contacts) {
        const from = dispatch.anonymous ? '匿名' : contactCharacterName(game, dispatch.fromCharacterId);
        const quests = (dispatch.questSnapshots || [])
          .filter((snapshot) => snapshot.confirmation === 'pending')
          .map((snapshot) => snapshot.title)
          .join('、');
        lines.push(`- ${dispatch.id}: ${from} 传来 ${quests}${dispatch.stale ? '（旧快照，发送后发件线已更新）' : ''}。在本线问收件 AI 是否更新；用 \`round open\`，不能替它决定；确认后 contact resolve accept。`);
      }
      lines.push('');
    }
    const plans = plansForThread(game, thread.id).filter((plan) => thread.present.includes(plan.characterId));
    if (plans.length) {
      lines.push('## 在场 AI 的计划');
      for (const plan of plans) {
        lines.push(`- ${game.characters[plan.characterId]?.name || plan.characterId}: ${plan.goal || '—'} → ${plan.next || '—'}`);
      }
      lines.push('');
    }
    if (thread.summary) {
      lines.push('## 上次摘要');
      lines.push(truncate(thread.summary, 1200));
      lines.push('');
    }
    lines.push('## 本次任务');
    lines.push('玩家不在这一线。推进一个节拍，让在场 active AI 自己决定行动：');
    lines.push('1. 需要表态时用 `round open`；当前线所有可行动角色自动加入，不用 character_ids 排除。等待中的角色不会被调用，也不要替他们行动。');
    lines.push('2. 只推进到主线/玩家可能介入的点，不要一路演完。');
    lines.push(`3. 时间推进用 \`tick\`：落后可追到主线；从主线同刻起单次最多 ${maxTick} 分钟，不能超过主线 + ${lead} 分钟。更长活动用 \`thread wait\`（休息/阅读/赶路），不要连续 tick。`);
    lines.push('4. 结束前**必须调用 `thread summarize`** 更新摘要；有未结算后果时用 `pending` 记录，已处理完的 pending 标记 resolved。');
    lines.push('5. 输出 1–3 段叙述，不写人类玩家对话。');
    lines.push('6. **不要向任何玩家提问，不要以“你做什么 / 你有什么选择”收尾**。这是后台心跳，不是桌面回合。');
    return lines.join('\n');
  }

  function buildWaitHeartbeatMessage(game, thread, cycle, wake, settings) {
    if (!thread) return '请推进主线等待期间的一个节拍。';
    const humanWait = mainHumanWait(game);
    const wakeEvents = wakeEventsFrom(wake);
    const activeAi = activeAiPlayersInThread(game, thread);
    const waitingAi = waitingAiPlayersInThread(game, thread);
    const lines = [];
    lines.push(`【主线等待心跳 C${cycle?.number || intOr(game.state.cycleNumber, 0) + 1}】`);
    lines.push(`当前线：${thread.name}（${thread.id}）· ${thread.location} · ${worldClockText(thread.clock)}`);
    if (humanWait) {
      lines.push(`玩家角色：${game.characters[humanWait.characterId]?.name || humanWait.characterId}`);
      lines.push(`玩家正在 wait：${humanWait.activity}（${worldClockText(thread.clock)} → ${worldClockText(humanWait.until)}）。玩家在同一线但被动。`);
      lines.push('不要向玩家提问，不要要求玩家现在做决定，也不要替玩家写行动、台词、情绪或选择。只让在场 active AI 自主行动。');
      lines.push(`时间最多推进到 ${worldClockText(humanWait.until)}；到点停止。不能使用 \`request_time_skip\`。如果事件必须提前叫醒玩家，用 \`thread wake\` 指定人类角色。`);
    }
    lines.push('');
    lines.push('## 可行动 AI');
    lines.push(activeAi.length
      ? activeAi.map((id) => `- ${game.characters[id]?.name || id}（${id}）`).join('\n')
      : '- 无');
    if (waitingAi.length) {
      lines.push('');
      lines.push('## 等待中（不要 round open）');
      for (const id of waitingAi) {
        const wait = game.waits[id];
        lines.push(`- ${game.characters[id]?.name || id}：${wait.activity}，至 ${worldClockText(wait.until)}${wait.interruptible === false ? '（不可打断）' : ''}`);
      }
    }
    if (wakeEvents.length) {
      lines.push('');
      lines.push('## 本轮醒来');
      for (const event of wakeEvents) lines.push(`- ${wakeEventText(game, event)}`);
      lines.push('先叙述醒来/完成后和打断事件的可见变化，再让 AI 决定下一步。');
    }
    if (thread.summary) {
      lines.push('');
      lines.push('## 上次摘要');
      lines.push(truncate(thread.summary, 1200));
    }
    lines.push('');
    lines.push('## 本次任务');
    lines.push('玩家在同一线休息/阅读/进行被动活动。推进一个节拍，只让 active AI 自己决定行动：');
    lines.push('1. AI 可以交谈、观察、准备、守夜、阅读，也可以 `thread split` 离开当前地点或 `thread wait` 轮换休息。');
    lines.push('2. `round open` 只能包含 active 角色；等待中的角色不能被打扰，除非先用 `thread wake`。');
    lines.push(`3. 时间推进用 \`tick\`，但不能超过玩家 wait 的结束时间；更长活动用 \`thread wait\`。`);
    lines.push('4. 结束前**必须调用 `thread summarize`** 更新摘要；有未结算后果时用 `pending` 记录。');
    lines.push('5. 输出 1–3 段叙述；玩家之后会读到等待期间发生了什么。');
    lines.push('6. **不要向玩家提问，不要替玩家行动，不要以“你做什么 / 你有什么选择”收尾**。');
    return lines.join('\n');
  }
