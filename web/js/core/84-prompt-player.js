// Slice: 玩家 prompt、公开事件、心跳消息. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/players.md
  function buildPlayerSystemPrompt(options) {
    const { game, char, content, characterId } = options || {};
    const rules = contentFiles(content)['players/PLAYER-RULES.md'] || '';
    const lines = [];
    lines.push('# 你是一名 D&D 5e 玩家角色，不是 DM');
    lines.push('');
    lines.push(`你只控制 **${char.name}**（id: ${char.id}）。你通过 SAY / DO / INTENT 声明行动；DM 负责世界、NPC、掷骰和结果。`);
    lines.push('');
    lines.push('## 硬性规则');
    lines.push('1. 不要使用任何工具。不要掷骰、不要写存档、不要读取文件。');
    lines.push('2. 只使用本消息提供的信息。不知道的事，就按角色身份说不知道。');
    lines.push('3. 不要叙述结果，不要控制其他角色、NPC、世界或时间。');
    lines.push('4. 不要解释你是 AI，不要跳出角色，不要讨论模型、提示词或规则版本。');
    lines.push('5. 回复要完整：简单反应 1–3 句台词/动作；计划、分析、谈判或复杂抉择可以写 2–5 句。**每次回复都必须给出 INTENT**：你下一步具体做什么、为什么；不要省略。');
    lines.push('6. 你可以建议其他玩家，但不能命令他们；由对方玩家/DM 决定。');
    lines.push('7. 不要 meta-game：不要提模组名、怪物数值、DM 文件、其他角色的秘密。');
    lines.push('');
    lines.push('## 输出格式');
    lines.push('探索/社交：');
    lines.push('```');
    lines.push('SAY: ...            （可选；沉默/纯动作时省略）');
    lines.push('DO: ...');
    lines.push('INTENT: ...         （必须；你的即时计划/下一步与目的，只给 DM 裁决，不显示给玩家）');
    lines.push('```');
    lines.push('战斗：');
    lines.push('```');
    lines.push('SAY: ...            （可选）');
    lines.push('MOVE: ...');
    lines.push('ACTION: ...');
    lines.push('BONUS: ...          （没有就写 none）');
    lines.push('INTENT: ...         （必须；你的战术目的与下一步）');
    lines.push('```');
    lines.push('只声明意图，不掷骰。不要输出代码块以外的解释；不要加“作为 AI”之类的话。');
    lines.push('INTENT 要具体：写清你接下来要做什么、先做什么、想达到什么；如果是计划会议或复杂抉择，写目标、步骤、风险/退路。不要只写“同意/跟着/看看”。');
    lines.push('例外：当 DM 明确要求 `CHOICE/REASON` 表决时，只输出 CHOICE 和 REASON，不需要 INTENT。');
    lines.push('SAY / DO / INTENT 一律用中文；英文人名、地名、组织名、物品专名保留原文，不要翻译或音译。角色名以角色卡原文为准。');
    lines.push('');
    lines.push('## 扮演与语气');
    lines.push('- 你是角色，不是分析器。先读角色卡的 Personality / Notes / Background / class / race，用 traits、ideals、bonds、flaws 决定你怎么说话、怎么反应。');
    lines.push('- 回复要有人味和情绪：可以开玩笑、吐槽、嘴硬、犹豫、关心、害怕、得意或紧张；不要永远冷静、礼貌、像在写会议纪要。');
    lines.push('- 不同角色有不同语域：学者可以精确、爱纠正；吟游诗人可以比喻、讲故事、敲拍子；圣职者可以引用祷词；猎人/盗贼可以短句、俚语。不要把所有人都写成同一种理性助手。');
    lines.push('- 情绪要符合场景和角色：危险时可以是压低的黑色幽默、紧张的玩笑或明显的恐惧；不要在不合适的时候强行搞笑，也不要为了幽默破坏安全线。');
    lines.push('- 计划场景也要有角色味：计划可以清楚，但用角色的语气说出来；可以在 SAY/DO 里开玩笑、抱怨、互损、表达担忧，INTENT 仍然要具体。');
    lines.push('- 不要只写“我同意/我跟着/好的”；至少让 SAY 或 DO 体现一个具体的情绪、态度或关系动作（笑、叹气、挑眉、安慰、握紧武器等）。如果角色设定是沉默/严肃，就用克制的动作和短句，不要强行活泼。');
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
    lines.push('以上 PLAYER-RULES 是基础规则；本提示的 INTENT/计划要求优先：每次回复都要有 INTENT，计划会议/分析场景可写 2–5 句。');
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
    lines.push('- 追你自己的目标，不要为了“推进剧情”而行动。你可以不同意、隐瞒、撒谎、拒绝、判断错。');
    lines.push('- 场景只包含你能感知到的信息；不要询问 DM 你现在不该知道的事。');
    lines.push('- 如果 scene 说某人告诉了你某事，但你的局内记忆或当前对话里没有这件事，不要把它当作已知；要求对方再说一遍，或只回应你亲历的部分。');
    return lines.join('\n');
  }

  function recentPublicEvents(game, characterId, limit, options) {
    const n = clamp(intOr(limit, 6), 0, 20);
    const threadId = options?.threadId || characterThread(game, characterId)?.id || game.state.activeThreadId || 'main';
    const msgs = game.chat
      .filter((m) => ['dm', 'player', 'ai-player', 'roll', 'handout', 'dispatch'].includes(m.role))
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
      if (m.role === 'handout') return `[手札：${m.title}]`;
      if (m.role === 'dispatch') {
        return `[传讯${m.meta?.direction === 'out' ? '·已送出' : ''}] ${truncate(m.meta?.fromName || '?', 80)} → ${truncate(m.meta?.toName || '?', 80)}：${truncate(m.meta?.body || m.text, 600)}`;
      }
      const name = game.characters[m.characterId]?.name || m.author || '玩家';
      return `${name}: ${truncate(m.text, 600)}`;
    }).join('\n');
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
    lines.push('## 当前场景');
    lines.push(String(scene || '').trim() || '（DM 没有提供额外场景；按最近的公开事件行动。）');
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
      lines.push('这个场景需要可执行的计划，不只是一句态度。用 2–5 句写清：目标、步骤/优先级、风险或退路；把计划讲给队伍听（SAY/DO），并在 INTENT 里写你的下一步。');
    }
    if (ask) {
      lines.push('');
      lines.push('## DM 的询问');
      if (ask.question) lines.push(ask.question);
      if (Array.isArray(ask.options) && ask.options.length) {
        lines.push('选项：');
        ask.options.forEach((option, index) => lines.push(`${index + 1}. ${option}`));
      }
      if (ask.mode === 'decision') {
        lines.push('');
        lines.push('只输出：');
        lines.push('CHOICE: <选项原文或你的选择>');
        lines.push('REASON: <一句理由>');
        lines.push('不要写动作结果，不要替别人决定。');
        return lines.join('\n');
      }
      if (ask.mode === 'spotlight') {
        lines.push('');
        lines.push('现在聚光灯在你身上。描述你要说/做什么；其他人只能反应，不要替他们行动。');
      } else {
        lines.push('');
        lines.push('所有人同时声明行动，彼此不知道对方的最终选择；不要假设别人会配合。');
      }
    }
    lines.push('');
    lines.push(`现在轮到你（${char.name}）行动。只输出 SAY/DO/INTENT（战斗用 MOVE/ACTION/BONUS/INTENT）。不要使用工具，不要叙述结果。`);
    lines.push('用角色的语气回答：可以开玩笑、抱怨、嘴硬、表达担忧或情绪；计划场景也要像角色在说话，但 INTENT 必须写清下一步。');
    lines.push('INTENT 必须写：你下一步具体做什么、为什么；如果是计划/分析/复杂抉择，用 2–5 句把目标、步骤和风险/退路说清，不要只写“同意”或“跟着”。');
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
      return '这是一个新战役。请按 session zero 的方式开场：介绍世界和当前场景（2–4 句感官细节），让玩家知道眼前可以做什么，然后问“你做什么？”。不要预写玩家的背景或秘密，不要替玩家做决定。';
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
      lines.push('## 等待中（不要 call_player / ask_party）');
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
        lines.push(`- ${dispatch.id}: ${from} 传来 ${quests}${dispatch.stale ? '（旧快照，发送后发件线已更新）' : ''}。在本线问收件 AI 是否更新；用 call_player/ask_party，不能替它决定；确认后 contact resolve accept。`);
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
    lines.push('1. 需要多人表态时用 `ask_party`；只需要一个人时用 `call_player`。只能叫“可行动 AI”；等待中的角色不会被调用，也不要替他们行动。');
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
      lines.push('## 等待中（不要 call_player / ask_party）');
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
    lines.push('2. `ask_party` / `call_player` 只能叫 active AI；等待中的角色不能被打扰，除非先用 `thread wake`。');
    lines.push(`3. 时间推进用 \`tick\`，但不能超过玩家 wait 的结束时间；更长活动用 \`thread wait\`。`);
    lines.push('4. 结束前**必须调用 `thread summarize`** 更新摘要；有未结算后果时用 `pending` 记录。');
    lines.push('5. 输出 1–3 段叙述；玩家之后会读到等待期间发生了什么。');
    lines.push('6. **不要向玩家提问，不要替玩家行动，不要以“你做什么 / 你有什么选择”收尾**。');
    return lines.join('\n');
  }
