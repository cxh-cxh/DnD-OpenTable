// Slice: partyPromptTable、线程/阅读/世界文本、buildDMSystemPrompt. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  function partyPromptTable(game, thread) {
    const ids = thread
      ? thread.present
      : (game.state.party.length ? game.state.party : Object.keys(game.characters));
    const rows = ids.map((id) => {
      const ch = game.characters[id];
      if (!ch) return `| ${id} | (missing sheet) | — | — | — | — | — |`;
      const p = game.players[id] || {};
      const cond = (ch.combat?.conditions || []).join(', ') || '—';
      const wait = game.waits?.[id];
      const state = `${cond}${wait ? `${cond !== '—' ? '；' : ''}等待至 ${worldClockText(wait.until)}（${wait.activity}）` : ''}`;
      const thread = characterThread(game, id);
      return `| ${id} | ${ch.name} | ${CONTROLLER_LABELS[p.controller] || '?'} | ${thread?.name || '—'} | ${ch.combat.hp.current}/${ch.combat.hp.max} | ${ch.combat.ac} | ${state} |`;
    });
    return ['| id | 角色 | 控制者 | 线 | HP | AC | 状态 |', '|---|---|---|---|---|---|---|', ...rows].join('\n');
  }

  function threadPromptTable(game, options) {
    const current = activeThread(game);
    const threads = options?.currentOnly && current
      ? [current]
      : (game.state.threads || []);
    const rows = threads.map((thread) => {
      const mark = thread.id === current?.id ? '→' : ' ';
      const wait = threadWaitSummary(game, thread);
      return `| ${mark} | ${thread.id} | ${thread.name} | ${thread.kind} | ${thread.status} | ${thread.location} | ${threadPresentNames(game, thread)} | ${worldClockText(thread.clock)} | ${truncate(thread.summary || '—', 300)}${wait ? ` · 等待：${wait}` : ''} |`;
    });
    return ['| 当前 | id | 名称 | 类型 | 状态 | 地点 | 在场 | 时钟 | 摘要 |', '|---|---|---|---|---|---|---|---|---|', ...rows].join('\n');
  }

  function readingPromptLines(game, thread) {
    if (!thread) return [];
    const present = new Set(thread.present || []);
    const ids = new Set();
    for (const id of present) {
      const ch = game.characters[id];
      for (const item of ch?.inventory || []) if (item.bookId) ids.add(item.bookId);
      for (const bookId of Object.keys(game.readings?.[id] || {})) ids.add(bookId);
    }
    const location = normalizeLanguageKey(thread.location || '');
    for (const book of game.state.books || []) {
      if (location && (book.locations || []).some((entry) => normalizeLanguageKey(entry) === location)) ids.add(book.id);
    }
    for (const [id, wait] of Object.entries(game.waits || {})) {
      if (present.has(id) && wait.reading?.bookId) ids.add(wait.reading.bookId);
    }
    const books = [...ids].map((id) => bookById(game, id)).filter(Boolean).slice(0, 40);
    if (!books.length) return [];
    const lines = ['# 书籍与阅读'];
    for (const book of books) {
      const copies = Object.values(game.characters || {}).reduce(
        (n, ch) => n + (ch.inventory || []).filter((item) => item.bookId === book.id).length,
        0
      );
      lines.push(`- 《${book.title}》 [${book.id}] · ${book.language || '无语言门槛'} · ${formatReadingMinutes(book.minutes)} · ${book.repeatable ? '可重读' : '一次性'}${copies ? ` · 副本 ${copies}` : ''}`);
      for (const id of present) {
        const record = readingRecordFor(game, id, book.id);
        if (!record || (!record.completedAt && record.progressMinutes <= 0 && !record.results.length)) continue;
        const name = game.characters[id]?.name || id;
        lines.push(`  - ${name}: ${record.progressMinutes}/${book.minutes}${record.completedAt ? ' 已读完' : ''}${record.results.length ? ` · ${record.results.join('、')}` : ''}`);
      }
      for (const [id, wait] of Object.entries(game.waits || {})) {
        if (!present.has(id) || wait.reading?.bookId !== book.id) continue;
        lines.push(`  - 阅读中 ${game.characters[id]?.name || id}: 至 ${worldClockText(wait.until)} · ${wait.reading.progressMode}${wait.reading.failed ? ' · 失败等待' : ''}${wait.reading.reRead ? ' · 重读' : ''}`);
      }
      const completedReaders = [...present].filter((id) => readingRecordFor(game, id, book.id)?.completedAt);
      if (completedReaders.length) {
        for (const discovery of book.discoveries || []) {
          if (discovery.text) continue;
          lines.push(`  - 待揭示：${discovery.label}${discovery.prompt ? ` — ${discovery.prompt}` : ' — 由你补全'}`);
        }
      }
    }
    lines.push('- 全局书单可用 `book list all:true` 查看；阅读完成/中断用 `book status` 或 `thread`。');
    return lines;
  }

  function tailText(text, maxChars) {
    const s = String(text == null ? '' : text);
    if (s.length <= maxChars) return s;
    return `…${s.slice(-Math.max(0, maxChars - 1))}`;
  }

  function worldCampaignCardText(game, options) {
    const card = worldCampaignCard(game);
    const text = card?.body || game?.state?.campaign?.premise || '';
    if (!text) return '';
    return `# Campaign Card\n${truncate(text, intOr(options?.maxChars, 600))}`;
  }

  function worldManifestText(game, options) {
    const opts = options || {};
    const threadId = worldThreadId(game, opts.threadId);
    const maxChars = clamp(intOr(opts.maxChars, settingsWorldManifestChars(opts.settings)), 1000, 12000);
    const entries = worldIndex(game, { threadId, includeArchived: false });
    const lines = ['# World 文件索引'];
    let used = lines[0].length;
    let omitted = 0;
    for (const entry of entries) {
      const line = `- ${entry.path} [${entry.kind}] — ${entry.title}: ${entry.summary}`;
      if (used + line.length + 1 > maxChars) {
        omitted++;
        continue;
      }
      lines.push(line);
      used += line.length + 1;
    }
    if (omitted) lines.push(`- … 还有 ${omitted} 个文件；用 world_index / world_lookup 查看。`);
    return lines.join('\n');
  }

  function settingsWorldManifestChars(settings) {
    return intOr(settings?.worldManifestChars, DEFAULT_WORLD_MANIFEST_CHARS);
  }

  function worldWorkingSetText(game, thread, options) {
    const opts = options || {};
    const threadId = thread?.id || worldThreadId(game, opts.threadId);
    const maxChars = clamp(intOr(opts.maxChars, DEFAULT_WORLD_WORKING_SET_CHARS), 1000, 8000);
    const paths = new Set();
    const add = (pathValue) => {
      const file = worldFileByPath(game, pathValue);
      if (file && worldVisibleToThread(file, threadId)) paths.add(file.path);
    };
    const location = thread?.location || game.state?.world?.currentLocation || '';
    const locationFile = worldFindLocation(game, location, threadId);
    if (locationFile) paths.add(locationFile.path);
    for (const npc of game.state?.npcs || []) {
      if (!npc.inScene || npc.threadId !== threadId) continue;
      if (npc.file) paths.add(npc.file);
      else add(`world/npcs/${slugify(npc.id)}.md`);
    }
    for (const quest of game.state?.quests || []) {
      if (!['active', 'offered'].includes(quest.status)) continue;
      if (quest.threadId && quest.threadId !== threadId) continue;
      if (quest.file) paths.add(quest.file);
    }
    const eventFiles = Object.values(game.worldFs?.files || {})
      .filter((file) => file.kind === 'event' && worldVisibleToThread(file, threadId))
      .filter((file) => {
        const loc = String(file.meta?.location || '').toLowerCase();
        const region = String(file.meta?.region || '').toLowerCase();
        return (loc && loc === String(location).toLowerCase())
          || (region && region === String(thread?.region || game.state?.world?.region || '').toLowerCase());
      })
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, 3);
    for (const file of eventFiles) paths.add(file.path);
    for (const pathValue of game.worldFs?.pins?.[threadId] || []) add(pathValue);
    const lines = ['# 当前场景 World 资料'];
    let used = lines[0].length;
    for (const pathValue of paths) {
      const file = worldFileByPath(game, pathValue);
      if (!file || !worldVisibleToThread(file, threadId)) continue;
      const line = `- ${file.path} [${file.kind}] — ${file.title}: ${file.summary}`;
      if (used + line.length + 1 > maxChars) {
        lines.push('- … working set 已截断；用 world_read 查看其余文件。');
        break;
      }
      lines.push(line);
      used += line.length + 1;
    }
    return lines.length > 1 ? lines.join('\n') : '';
  }

  function worldChangesText(game, options) {
    const limit = clamp(intOr(options?.limit, 5), 1, 10);
    const threadId = worldThreadId(game, options?.threadId);
    const recent = (game.worldFs?.recent || [])
      .filter((entry) => {
        const file = worldFileByPath(game, entry.path);
        return file && worldVisibleToThread(file, threadId, true);
      })
      .slice(-limit);
    if (!recent.length) return '';
    return `# 最近世界文件变化\n${recent.map((entry) => `- ${entry.at} ${entry.path} — ${entry.summary || entry.action}`).join('\n')}`;
  }

  function buildDMSystemPrompt(options) {
    const { game, content, settings } = options || {};
    const metaTurn = !!options?.meta;
    const mode = settings?.contextMode || 'standard';
    const sideLeadMinutes = sideLineLeadMinutes(settings);
    const sideTickMinutes = sideLineTickMinutes(settings);
    const files = contentFiles(content);
    const stable = [];
    const dynamic = [];

    stable.push(DM_PROTOCOL);
    stable.push('');
    stable.push('# 运行说明');
    stable.push(`- 上下文模式：${mode}；内容注入：${settings?.contentInjection === 'full' || mode === 'full' ? '全量' : '按需检索'}。`);
    stable.push(`- 每次人类玩家行动最多调用 ${settings?.maxPlayerCallsPerTurn || 4} 次 call_player；不要循环追问。`);
    stable.push('- 出现新的直接威胁、可交涉对象、关键物品或道德抉择时，给在场相关 AI 玩家一次 `call_player` / `ask_party` 机会；若其既有计划已明确覆盖（例如继续躲藏、不暴露），可以按计划裁决为被动延续，但不能替 AI 写新的决定。');
    stable.push('- call_player / ask_party 的 scene 至少写清时间地点、可感知细节、已知事实、角色状态/资源、风险与选择；计划会议/复杂抉择明确要求 2–5 句计划，AI 的 INTENT 必须包含下一步。');
    stable.push('- 检定结果出来后、AI 还要反应时，先用 `narrate` 把可感知的直接后果发到主线，再 call_player / ask_party；narrate 只写世界和 NPC，不写 AI 的决定或台词。');
    stable.push('- 玩家移动到新地点/换场景时，先 `set_scene`，再用 `narrate` 写清到达后的地点、光线、声音、气味、在场者和第一眼威胁，然后才 call_player / ask_party；不要让 AI 的 SAY/DO 成为玩家在新场景看到的第一条内容。');
    stable.push('- 主回合正文和 meta 回答只能写当前人类线。其他线的 summary、位置、计划、掷骰和过程只用于你保持一致性，不得出现在主线叙述、选项或 recap 里；只有本线亲历、本线角色明确告知、或经 contact/汇合获得的信息才能进入主线。');
    stable.push('- 玩家不可感知的随机判定（人数、随机表、隐藏 NPC 反应、埋伏、暗门、天气、幕后事件）用 `roll_dice` 的 `secret: true`，只把结果给你；不要用普通掷骰把数字暴露在玩家聊天。');
    stable.push('- meta / 现状 / 地图 / 复盘问题不推进时间：不 tick、不掷骰、不调用 call_player / ask_party，只回答已有状态。');
    stable.push('- 移动方向一致：玩家去找 AI 用 `thread move` 玩家→支线；AI 来找玩家用 `thread move` AI→主线。先 `set_scene` 更新地点，移动/汇合在拍边界生效。');
    stable.push('- 移动/汇合后的第一次叙述要带出在场角色的可感知状态（受伤、力竭、湿透、拔剑、施法、被绑、昏迷、装备显眼等）。`thread` 的 move/merge 结果会给出 HP/AC/状态/装备，用它们裁决，但叙述不要逐条报数字。');
    stable.push('- 汇合不会让 AI 自动知道主线历史：只有玩家明确告诉/展示的信息，才能进入 `call_player` 的 scene 或 AI 的 memory；不能用“某某告诉了你”补全未发生的对话。');
    stable.push('- 跨线联系只能走 `contact`；传讯不自动共享聊天/记忆/任务。带 `quest_ids` 时必须发送完整任务线快照；收件人在自己的线明确确认后，才用 `contact resolve` 的 accept 执行 contact merge。');
    stable.push('- Contact merge 只改收件人的任务分支，保留发件人分支，不复制 notes/knownTo；终态优先于 active，终态互斥或收件人还有独有未完成阶段时写入冲突，交 `quest update` 裁决。');
    stable.push('- 如果你要展示隐藏线索，用世界内的证据，不要直接引用 dm/ 文件。');
    stable.push('- 你现在已经拥有当前状态；不要要求玩家重复 HP/位置/任务。需要具体路径时再用 get_state。');
    stable.push('- 时间推进用 tick；不要直接改 world.day/minute/weather。长跳必须由玩家提出并同意，再用 request_time_skip。');
    stable.push('- 世界事件是世界内信号，不是玩家已知事实；按感知和地点决定是否呈现。不要解释 DM2 的推演。');
    stable.push(`- AI 记忆接近 ${MEMORY_COMPACT_THRESHOLD} 条时，用 \`memory\` 的 \`compact\` 把旧记忆归档成一条摘要，保留最近 ${MEMORY_COMPACT_KEEP} 条；不要删除仍在生效的承诺或线索。`);
    stable.push('- 任务和进度时钟默认属于当前线；只有全队都该知道的目标才用 `thread_id="global"`。');
    stable.push('- 内容按需注入；先用 `search_content` 定位，再用 `read_content` 的 line_start/line_count 读取片段，不要一次读取整份文件。');
    stable.push('- 独立的读取可以批量调用；不要重复读取同一文件，也不要反复调用 get_state。');
    stable.push('- AI 玩家的非私密 SAY/DO 已经在桌面显示；不要复述，也不要用该角色名开头总结，从世界和 NPC 的反应开始。私密回应只写人类能感知的结果。INTENT 只供你裁决，不要展示。');
    stable.push('- 角色离场先用 `thread split` / `move` 分线；离场角色的检定和战斗留在支线，主线不能看到。');
    stable.push('- 玩家让 AI 离开时：先 call_player / ask_party 让 AI 在主线回答，再 thread split / move；不要先分线再让 AI 回答。');
    stable.push('- 英文人名、地名、组织名和物品专名保留原文；角色名以角色卡原文为准，不要音译或另起中文译名。');
    stable.push('');
    stable.push('# 内容索引');
    stable.push(contentIndexText(content));
    stable.push('');
    const injection = settings?.contentInjection === 'full' || mode === 'full' ? 'full' : 'retrieval';
    if (injection === 'full') {
      stable.push('# 冒险与裁定材料');
      const selected = selectAdventureFiles(content, mode, { scenario: !!game?.scenario });
      if (!selected.length) {
        stable.push('（没有找到 dm/adventure.md；这是沙盒/新战役，请根据 campaign.tone 和世界状态即兴，并用 set_state / quest / npc / clock 工具记录设定。）');
      }
      for (const p of selected) {
        stable.push('');
        stable.push(`## ${p}`);
        stable.push(truncate(files[p], 36000));
      }
    } else {
      stable.push('# DM 速查');
      const screen = files['dm/screen-compact.md'] || files['dm/screen.md'] || '';
      stable.push(screen ? truncate(screen, 1800) : '（没有找到 dm/screen.md；按规则与当前状态裁决。）');
      if (!game.scenario && ['seed', 'import'].includes(game.meta?.source) && files['dm/adventure.md']) {
        stable.push('');
        stable.push('# 冒险摘要');
        stable.push(truncate(files['dm/adventure.md'], 600));
      }
      stable.push('');
      stable.push('（冒险材料按需读取：先用 world_lookup / world_search，再用 read_content / world_read 获取；不要假设未读取的内容。）');
    }
    if (options?.textMode) {
      stable.push('');
      stable.push(TEXT_TOOL_PROTOCOL);
      stable.push('');
      stable.push('## 工具目录');
      stable.push(textToolCatalog());
    }

    dynamic.push('# 当前战役状态（工具写入后的唯一真相源；完整状态可用 get_state）');
    const currentThread = activeThread(game);
    dynamic.push('```json');
    dynamic.push(JSON.stringify(stateDigest(game.state, {
      currentOnly: metaTurn,
      threadId: activeThread(game)?.id || '',
      waits: game.waits,
      lastWakes: game.lastWakes,
      characters: game.characters
    })));
    dynamic.push('```');
    dynamic.push('');
    const w = game.state.world;
    dynamic.push('# 世界时钟');
    dynamic.push(`当前：${worldClockText(w)} · ${formatWorldDate(w)} · 天气 ${w.weather} · 地点 ${w.currentLocation}`);
    dynamic.push(`beat ${w.beat}；上次世界回合 beat ${w.lastWorldTurnBeat}（第 ${w.lastWorldTurnDay} 天）。短时间推进用 \`tick\`；24 小时以上的跳跃必须先得到玩家同意，再调用 \`request_time_skip\`。`);
    if (game.worldTurnDue?.due) {
      dynamic.push(`世界回合已到期：${game.worldTurnDue.reasons.join('、') || '阈值到达'}。本回合结束后世界引擎会推进。`);
    }
    if (game.worldBrief?.text) {
      dynamic.push('');
      dynamic.push('## 世界简报（DM2 写给 DM1）');
      dynamic.push(truncate(game.worldBrief.text, 600));
    }
    const events = activeWorldEvents(game, { limit: 5 });
    if (events.length) {
      dynamic.push('');
      dynamic.push('## 最近世界事件（可能是传闻、远处事件或全局变化）');
      for (const event of events) {
        dynamic.push(`- [${event.scope}${event.location ? `:${event.location}` : event.region ? `:${event.region}` : ''}] ${truncate(event.text, 200)}`);
      }
    }
    const cardText = worldCampaignCardText(game, { maxChars: 600 });
    if (cardText) {
      dynamic.push('');
      dynamic.push(cardText);
    }
    dynamic.push('');
    dynamic.push('# 分线');
    dynamic.push(threadPromptTable(game, { currentOnly: metaTurn }));
    if (currentThread) {
      dynamic.push('');
      dynamic.push(`你当前裁决的是 **${currentThread.name}（${currentThread.id}）**：${currentThread.location} · ${worldClockText(currentThread.clock)} · 在场：${threadPresentNames(game, currentThread)}。`);
      const waitSummary = threadWaitSummary(game, currentThread);
      if (waitSummary) {
        dynamic.push(`- 当前线等待中的角色：${waitSummary}。等待中的角色不 tick、不被 call_player / ask_party 调用；需要提前行动先用 \`thread wake\`。其他 active 角色照常行动。`);
      }
      const recentWakes = options?.heartbeat || options?.waitHeartbeat ? [] : currentThread.present
        .map((id) => ({ id, wake: game.lastWakes?.[id] }))
        .filter((entry) => entry.wake);
      if (recentWakes.length) {
        dynamic.push(`- 最近醒来：${recentWakes.map((entry) => `${game.characters[entry.id]?.name || entry.id}（${entry.wake.reason === 'until' ? '等待到期' : entry.wake.reason}：${entry.wake.activity || '—'} @ ${worldClockText(entry.wake.at)}${entry.wake.note ? `；${entry.wake.note}` : ''}）`).join('、')}。`);
      }
      const readingLines = readingPromptLines(game, currentThread);
      if (readingLines.length) {
        dynamic.push('');
        dynamic.push(...readingLines);
      }
      if (metaTurn) {
        dynamic.push('- 本轮是 meta / 现状问答：分线表只列出当前线。不要读取、推断或提及任何其他线的摘要、位置、计划、掷骰或过程。');
      } else {
        dynamic.push('- 只叙述当前线。其他线只用于你保持世界一致性，不要把它们的聊天、过程或秘密直接展示给当前线玩家。');
      }
      dynamic.push('- **meta/现状/复盘也只按当前线回答**：其他线的 summary、位置、计划、掷骰和过程只用于你保持一致性，不要写成“你知道的人”或主线 recap。只有本线亲历、本线角色明确告知、或经 contact/汇合获得的信息才能进入主线。');
      dynamic.push('- 拆分/汇合/移动角色必须用 `thread` 工具；同一角色只能属于一条线。');
      dynamic.push('- `call_player` 只能叫当前线在场的 AI；其他线的 AI 由那条线的 DM 处理。');
      dynamic.push('- 需要多人同时表态时用 `ask_party`；只有一个人行动时用 `call_player`。');
      dynamic.push('- 支线对主线的影响在下一拍开场交付；当前回合不要替其他线行动。');
      if (currentThread.kind !== 'main') {
        const frontier = mainFrontierClock(game);
        const humanWait = mainHumanWait(game);
        dynamic.push(`- 这是支线：世界前沿${humanWait ? `（主线玩家等待至 ${worldClockText(frontier)}）` : ''}是 ${worldClockText(frontier)}。落后时可以追到前沿；从同刻起单次 tick 最多 ${sideTickMinutes} 分钟，最多领先 ${sideLeadMinutes} 分钟。更长的休息/阅读/赶路用 \`thread wait\`，到期前不要反复 tick。`);
      }
      const pending = (currentThread.pending || []).filter((entry) => entry.status !== 'resolved');
      if (pending.length) {
        dynamic.push('');
        dynamic.push('## 当前线待结算行动');
        for (const entry of pending) {
          dynamic.push(`- ${entry.id}${entry.characterId ? ` ${game.characters[entry.characterId]?.name || entry.characterId}` : ''}: ${entry.text}`);
        }
        dynamic.push('处理完用 `thread` 的 `pending` 动作标记 resolved，或追加新的待办。');
      }
      const pendingContacts = (game.state.dispatches || []).filter((dispatch) => (
        dispatch.status === 'delivered'
        && (characterThread(game, dispatch.toCharacterId)?.id || dispatch.toThreadId) === currentThread.id
        && (dispatch.questSnapshots || []).some((snapshot) => snapshot.confirmation === 'pending')
      ));
      if (pendingContacts.length) {
        dynamic.push('');
        dynamic.push('## 当前线待确认的跨线任务线');
        for (const dispatch of pendingContacts) {
          const from = dispatch.anonymous ? '匿名' : contactCharacterName(game, dispatch.fromCharacterId);
          const quests = (dispatch.questSnapshots || [])
            .filter((snapshot) => snapshot.confirmation === 'pending')
            .map((snapshot) => `${snapshot.title}【${QUEST_CATEGORY_LABELS[inferQuestCategory(snapshot)] || '主线'}】（${QUEST_STATUS_LABELS[snapshot.status] || snapshot.status}）`)
            .join('、');
          dynamic.push(`- ${dispatch.id}: ${from} → ${contactCharacterName(game, dispatch.toCharacterId)}；${quests}。${dispatch.stale ? '发送后发件线已更新，提醒收件人这是旧快照。' : ''}先问收件人是否更新；AI 用 call_player/ask_party，人类用主输入框。只有明确确认后才用 contact resolve accept。`);
        }
      }
      const plans = plansForThread(game, currentThread.id).filter((plan) => currentThread.present.includes(plan.characterId));
      if (plans.length) {
        dynamic.push('');
        dynamic.push('## AI 玩家当前计划（只给 DM 和该玩家看）');
        for (const plan of plans) {
          dynamic.push(`- ${game.characters[plan.characterId]?.name || plan.characterId} [${plan.status}] 目标：${plan.goal || '—'}；下一步：${plan.next || '—'}`);
        }
      }
      if (options?.waitHeartbeat) {
        const humanWait = mainHumanWait(game);
        const activeAi = activeAiPlayersInThread(game, currentThread);
        const waitingAi = waitingAiPlayersInThread(game, currentThread);
        dynamic.push('');
        dynamic.push('# 主线等待心跳');
        if (humanWait) {
          dynamic.push(`人类玩家 ${game.characters[humanWait.characterId]?.name || humanWait.characterId} 正在 wait：${humanWait.activity}（${worldClockText(currentThread.clock)} → ${worldClockText(humanWait.until)}）。他/她在场但被动。`);
          dynamic.push('不要向玩家提问，不要要求玩家现在做决定，也不要替玩家写行动、台词、情绪或选择。只让在场 active AI 自主行动。');
          dynamic.push(`主线 \`tick\` 最多推进到 ${worldClockText(humanWait.until)}；到点停止。不能使用 \`request_time_skip\`。如果事件必须提前叫醒玩家，用 \`thread wake\` 指定人类角色。`);
        }
        dynamic.push(`可行动 AI：${activeAi.length ? activeAi.map((id) => `${game.characters[id]?.name || id}（${id}）`).join('、') : '无'}。`);
        if (waitingAi.length) {
          dynamic.push(`等待中的 AI：${waitingAi.map((id) => `${game.characters[id]?.name || id}（至 ${worldClockText(game.waits[id].until)}：${game.waits[id].activity}）`).join('、')}。不要 call_player / ask_party 他们；需要时先 \`thread wake\`。`);
        }
        dynamic.push('1. 只推进一个节拍，让 active AI 通过 `ask_party` / `call_player` 自主决定；');
        dynamic.push('2. 玩家在同一线但不参与；可以描写 AI 对休息中的玩家说话/观察，但不能要求玩家回应；');
        dynamic.push('3. 时间推进用 `tick`，但不能超过玩家 wait 的结束时间；');
        dynamic.push('4. 结尾**必须调用 `thread summarize`** 更新 2–4 句摘要；有后续行动时写 `pending`。');
        dynamic.push('输出 1–3 段可见叙述；不要问“你做什么？”，不要替玩家行动，也不要切到其他线。');
      }
      if (options?.heartbeat && !options?.waitHeartbeat) {
        dynamic.push('');
        dynamic.push('# 支线心跳回合');
        dynamic.push('这是无人类玩家的后台推进：玩家不在场，不能等待玩家输入。');
        dynamic.push('1. 先处理当前线的 pending 与 AI 计划，让 AI 通过 `ask_party` / `call_player` 自主决定；等待中的角色不参与，需要时先 `thread wake`；');
        dynamic.push('2. 只推进一个节拍，到“玩家/主线可能介入的点”就停；');
        dynamic.push(`3. 时间推进用 \`tick\`：落后可追到主线；从主线同刻起单次最多 ${sideTickMinutes} 分钟，最多领先 ${sideLeadMinutes} 分钟；更长活动用 \`thread wait\`；`);
        dynamic.push('4. 结尾**必须调用 `thread summarize`** 更新 2–4 句摘要；有后续行动时写 `pending`，已处理的 pending 标记 resolved。');
        dynamic.push('输出 1–3 段可见叙述；不要写玩家对话，不要切到其他线，不要向任何玩家提问，也不要以“你做什么？”收尾。');
      }
    }
    if (game.state.cycle) {
      dynamic.push('');
      dynamic.push(`循环 C${game.state.cycle.number} 进行中（阶段 ${game.state.cycle.phase}）。`);
    } else if (intOr(game.state.cycleNumber, 0) > 0) {
      dynamic.push('');
      dynamic.push(`已完成循环 C${game.state.cycleNumber}；本轮处理过的支线已更新 lastCycleId，未处理线保持原时钟。`);
    }
    dynamic.push('');
    dynamic.push('# 队伍与控制者');
    dynamic.push(partyPromptTable(game, currentThread));
    const active = game.characters[game.activeCharacterId];
    if (active && currentThread && currentThread.present.includes(game.activeCharacterId)) {
      dynamic.push('');
      dynamic.push(`当前人类玩家正在以 **${active.name}（${game.activeCharacterId}）** 的身份行动。`);
    }
    const current = activeThread(game);
    const presentAis = aiPlayers(game).filter((id) => game.players[id]?.enabled && (!current || current.present.includes(id)));
    const activeAis = presentAis.filter((id) => !game.waits?.[id]);
    const waitingAis = presentAis.filter((id) => !!game.waits?.[id]);
    if (activeAis.length) {
      dynamic.push('');
      dynamic.push(`当前线可调用的 AI 玩家：${activeAis.map((id) => `${game.characters[id]?.name || id}（${id}）`).join('、')}。单人要表态用 \`call_player\`；多人表决/同时声明用 \`ask_party\`。`);
    } else {
      dynamic.push('');
      dynamic.push('当前线没有可调用的 active AI 玩家；不要调用 call_player 或 ask_party。');
    }
    if (waitingAis.length) {
      dynamic.push('');
      dynamic.push(`当前线等待中的 AI 玩家：${waitingAis.map((id) => `${game.characters[id]?.name || id}（至 ${worldClockText(game.waits[id].until)}：${game.waits[id].activity}）`).join('、')}。不要调用他们；需要提前行动先用 \`thread wake\`。`);
    }
    const memoryCounts = aiPlayers(game)
      .filter((id) => !current || current.present.includes(id))
      .map((id) => ({ id, count: (game.memories || []).filter((memory) => memory.characterId === id).length }))
      .filter((entry) => entry.count >= Math.floor(MEMORY_COMPACT_THRESHOLD * 0.75));
    if (memoryCounts.length) {
      dynamic.push('');
      dynamic.push('## 记忆归档提醒');
      for (const entry of memoryCounts) {
        dynamic.push(`- ${game.characters[entry.id]?.name || entry.id}: ${entry.count} 条（阈值 ${MEMORY_COMPACT_THRESHOLD}）— 用 \`memory\` 的 \`compact\` 归档旧记忆。`);
      }
    }
    const manifest = worldManifestText(game, { threadId: currentThread?.id, maxChars: intOr(settings?.worldManifestChars, DEFAULT_WORLD_MANIFEST_CHARS), settings });
    if (manifest) {
      dynamic.push('');
      dynamic.push(manifest);
    }
    const workingSet = currentThread ? worldWorkingSetText(game, currentThread, { maxChars: intOr(settings?.worldWorkingSetChars, DEFAULT_WORLD_WORKING_SET_CHARS) }) : '';
    if (workingSet) {
      dynamic.push('');
      dynamic.push(workingSet);
    }
    const changes = worldChangesText(game, { limit: 5, threadId: currentThread?.id });
    if (changes) {
      dynamic.push('');
      dynamic.push(changes);
    }
    const session = currentSession(game);
    dynamic.push('');
    dynamic.push(`# 当前 session 日志（Session ${session.number} — ${session.title}，末尾）`);
    dynamic.push('```markdown');
    dynamic.push(tailText(session.content, intOr(settings?.sessionTailChars, DEFAULT_SESSION_TAIL_CHARS)));
    dynamic.push('```');

    return stable.join('\n') + PROMPT_CACHE_MARKER + dynamic.join('\n');
  }
