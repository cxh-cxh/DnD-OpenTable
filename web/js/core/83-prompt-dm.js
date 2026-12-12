// Slice: partyPromptTable、线程/阅读/世界文本、buildDMSystemPrompt. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  function partyPromptTable(game, thread) {
    const ids = thread
      ? thread.present
      : (game.state.party.length ? game.state.party : Object.keys(game.characters));
    const rows = ids.map((id) => {
      const ch = game.characters[id];
      if (!ch) return `| ${id} | (missing sheet) | — | — | — | — | — |`;
      const p = game.players[id] || {};
      const cond = characterStatusSummary(ch, { maxDescription: 80 }).replace(/\|/g, '/');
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
    const playerId = playerThreadId(game);
    const rows = threads.map((thread) => {
      const mark = thread.id === current?.id ? '→' : ' ';
      const role = thread.id === playerId ? '玩家线' : '其他线';
      const wait = threadWaitSummary(game, thread);
      return `| ${mark} | ${thread.id} | ${thread.name} | ${role} | ${thread.status} | ${thread.location} | ${threadPresentNames(game, thread)} | ${worldClockText(thread.clock)} | ${truncate(thread.summary || '—', 300)}${wait ? ` · 等待：${wait}` : ''} |`;
    });
    return ['| 当前 | id | 名称 | 视角 | 状态 | 地点 | 在场 | 时钟 | 摘要 |', '|---|---|---|---|---|---|---|---|---|', ...rows].join('\n');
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

  // DM notes are auto-injected as their own block. The manifest only keeps the
  // path so the DM can find/update the file without a second copy of the body.
  function worldDmNotesText(game, options) {
    const file = worldFileByPath(game, 'world/notes/dm.md');
    const text = file?.body || game?.state?.dmNotes || '';
    if (!text) return '';
    return `# DM Notes\n${truncate(text, intOr(options?.maxChars, 12000))}`;
  }

  // Fixed campaign identity: who the party is, what they answer to, and what
  // town officials may not order them to do. Kept in the stable block so it
  // does not get re-sent as a changing turn value.
  function playerIdentityText(game) {
    const campaign = game?.state?.campaign || {};
    return truncate(String(campaign.playerIdentity || game?.scenario?.playerIdentity || '').trim(), 2000);
  }

  // Only scenario-plan projections use the `world/events/plan-` prefix. Runtime
  // events written by `world_event` must stay visible to DM1 even when the
  // session card already indexes the current plan's event cards.
  function isPlanEventCardPath(pathValue) {
    return String(pathValue || '').startsWith('world/events/plan-');
  }

  // Fixed order for the DM prompt's world manifest. Unknown kinds fall into
  // "其他" so a future world file kind is never silently dropped.
  const WORLD_MANIFEST_SECTIONS = [
    ['location', '地点'],
    ['route', '路线'],
    ['npc', 'NPC'],
    ['faction', '派系'],
    ['book', '书籍'],
    ['lore', '设定 / 传说'],
    ['handout', '手札'],
    ['item', '预设物品'],
    ['event', '事件'],
    ['note', '笔记']
  ];

  function worldManifestText(game, options) {
    const opts = options || {};
    const threadId = worldThreadId(game, opts.threadId);
    const maxChars = clamp(intOr(opts.maxChars, settingsWorldManifestChars(opts.settings)), 1000, 12000);
    const autoInjected = opts.autoInjectedNotes === true;
    const injectedPaths = new Set(['world/notes/dm.md', 'world/notes/campaign-card.md']);
    // The current session card already indexes plan event cards with their read
    // paths; keeping those in the manifest doubles the list for DM1. Runtime
    // `world_event` files are not plan cards and stay in the manifest.
    const excludeEventCards = opts.excludeEvents === true && !!currentPlanSession(game);
    const entries = worldIndex(game, { threadId, includeArchived: false })
      .filter((entry) => !(excludeEventCards && entry.kind === 'event' && isPlanEventCardPath(entry.path)));
    const groups = new Map(WORLD_MANIFEST_SECTIONS.map(([kind]) => [kind, []]));
    const other = [];
    for (const entry of entries) {
      const group = groups.get(entry.kind);
      if (group) group.push(entry);
      else other.push(entry);
    }
    const lines = ['# World 文件索引'];
    let used = lines[0].length;
    let omitted = 0;
    const appendEntry = (entry, includeKind) => {
      const line = autoInjected && injectedPaths.has(entry.path)
        ? `- ${entry.path} — 已注入prompt`
        : includeKind
          ? `- ${entry.path} [${entry.kind}] — ${entry.title}: ${entry.summary}`
          : `- ${entry.path} — ${entry.title}: ${entry.summary}`;
      if (used + line.length + 1 > maxChars) {
        omitted++;
        return false;
      }
      lines.push(line);
      used += line.length + 1;
      return true;
    };
    const appendSection = (label, group, includeKind) => {
      if (!group.length) return;
      const heading = `## ${label}`;
      if (used + heading.length + 1 > maxChars) {
        omitted += group.length;
        return;
      }
      const before = lines.length;
      lines.push(heading);
      used += heading.length + 1;
      let appended = 0;
      for (const entry of group) {
        if (appendEntry(entry, includeKind)) appended++;
      }
      if (!appended) {
        // The heading fit but no entry did: drop the empty section.
        lines.splice(before, 1);
        used -= heading.length + 1;
        omitted += group.length;
      }
    };
    for (const [kind, label] of WORLD_MANIFEST_SECTIONS) {
      appendSection(label, groups.get(kind), false);
    }
    appendSection('其他', other, true);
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
    // DM1 reads plan event cards from the session card; DM2 has no session card
    // and keeps all events in its working set. Runtime events stay visible.
    const excludeEventCards = opts.excludeEvents === true && !!currentPlanSession(game);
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
      if (excludeEventCards && file.kind === 'event' && isPlanEventCardPath(file.path)) continue;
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

  function survivalPromptLines(game, thread) {
    if (!survivalEnabled(game)) return [];
    const ids = thread
      ? thread.present
      : (game.state.party.length ? game.state.party : Object.keys(game.characters));
    const rows = ids.map((id) => {
      const ch = game.characters[id];
      if (!ch) return null;
      const summary = survivalEntrySummary(game, id);
      if (!summary) return null;
      const duration = (minutes) => (minutes ? `（${survivalDurationText(minutes)}）` : '');
      const satiety = `${summary.satiety}/${summary.satietyMax} ${summary.satietyLabel}${duration(summary.satietyZeroMinutes || summary.satietyLowMinutes)}`;
      const energy = `${summary.energy}/${summary.energyMax} ${summary.energyLabel}${duration(summary.energyZeroMinutes || summary.energyLowMinutes)}`;
      const rate = summary.satietyRate !== SURVIVAL_RATE_PER_HOUR || summary.energyRate !== SURVIVAL_RATE_PER_HOUR
        ? `饱腹 ${summary.satietyRate}/h，精力 ${summary.energyRate}/h`
        : '—';
      return `| ${id} | ${satiety} | ${energy} | ${rate} |`;
    }).filter(Boolean);
    if (!rows.length) rows.push('| — | 当前线无角色 | — | — |');
    return [
      '# 生存资源（饱腹 / 精力）',
      '',
      '| 角色 | 饱腹 | 精力 | 状态 |',
      '|---|---|---|---|',
      ...rows,
      '',
      '- 系统已按当前线时钟自动结算，默认每游戏小时 -2（或角色单独速率）。不要手动扣减。',
      '- 补充：食物用 `inventory` 的 `consume`（物品自带效果）；普通进食/药水/特殊休息用 `survival` 的 `adjust`；短休/长休用 `thread wait` 的 `rest` 参数。默认短休 +10/实际小时（上限 100），长休 +100；可用 `energy_recovery` 覆盖。',
      '- 低值惩罚由你决定：饱腹 <25 可给饥饿相关劣势/NPC 反应/不能自然恢复；饱腹 0 可扣 HP 或强制力竭；精力 <25 可持续疲惫/劣势；精力 0 可强制休息、昏迷风险或力竭升级。用 `character` 工具记录 exhaustion / conditions / HP。',
      '- 阈值标签只是系统提示，不是自动状态。'
    ];
  }

  // 紧凑的敌人块（DM prompt 用）：当前 session 关键敌人（未实例化）与已实例化
  // 敌人的 HP/AC/状态。不进入玩家 prompt。
  function enemyPromptLines(game, thread) {
    const current = currentPlanSession(game);
    const keyEnemies = Array.isArray(current?.keyEnemies) ? current.keyEnemies : [];
    const instantiated = (game.state?.npcs || []).filter((n) => (n.tags || []).includes('enemy'));
    if (!keyEnemies.length && !instantiated.length) return [];
    const lines = ['# 敌人'];
    if (keyEnemies.length) {
      lines.push('## 关键敌人（附属于事件；事件未发生则不要实例化）');
      for (const enemy of keyEnemies) {
        const role = oneLine(enemy?.role, 40) || 'standard';
        const eventId = oneLine(enemy?.eventId, 120) || '';
        lines.push(`- ${oneLine(enemy?.id, 120)} ${oneLine(enemy?.label, 160)} ×${intOr(enemy?.count, 1)}（事件 ${eventId}；${role}，CR ${numberOr(enemy?.cr, 0)}，HP ${intOr(enemy?.hp, 0)}，AC ${intOr(enemy?.ac, 0)}）`);
        if (enemy?.trigger) lines.push(`  触发：${oneLine(enemy.trigger, 300)}`);
      }
    }
    if (instantiated.length) {
      lines.push('## 已实例化敌人');
      for (const npc of instantiated) {
        const hp = isPlainObject(npc.hp) ? `${intOr(npc.hp.current, 0)}/${intOr(npc.hp.max, 0)}` : '—';
        const conditions = (npc.conditions || []).join('、') || '—';
        const where = npc.inScene && npc.threadId ? ` · 线 ${npc.threadId}` : '';
        lines.push(`- ${npc.id} ${npc.name || ''}：HP ${hp} · AC ${intOr(npc.ac, 0)} · 状态 ${conditions}${where}`);
      }
    }
    return lines;
  }

  // 队伍 XP 概览：每名角色的 XP/下一级阈值/可升级标记。DM prompt 用。
  function partyXpPromptLines(game) {
    const ids = (game.state?.party?.length ? game.state.party : Object.keys(game.characters || {}));
    const lines = [];
    for (const id of ids) {
      const ch = game.characters?.[id];
      if (!ch) continue;
      const level = clamp(intOr(ch.level, 1), 1, 20);
      const xp = intOr(ch.xp, 0);
      const threshold = nextLevelXp(level);
      const can = canLevelUp(ch);
      lines.push(`- ${ch.name || id}（${id}）：${level} 级，${xp} XP${threshold == null ? '' : ` / 下一级 ${threshold}`}${can ? ' · 可升级' : ''}`);
    }
    if (!lines.length) return [];
    lines.push('- 升级用 `character levelup`（XP 达到阈值后）；XP 用 `character xp` 或 `round resolve` 的 xp_awards 发放。');
    const boundary = partyLevelUpBoundaryHint(game);
    if (boundary) lines.push(`- ${boundary}`);
    return ['# 队伍 XP', ...lines];
  }

  // 当前 session 的 fallback.enemy 模板行（按 role 列出 CR/XP/HP/AC 范围）。
  function fallbackEnemyPromptLines(game) {
    const s = currentPlanSession(game);
    const enemy = isPlainObject(s?.fallback) ? s.fallback.enemy : null;
    if (!isPlainObject(enemy)) return [];
    const lines = [];
    for (const [role, raw] of Object.entries(enemy)) {
      if (!isPlainObject(raw)) continue;
      const intRange = (field) => {
        const r = isPlainObject(raw[field]) ? raw[field] : {};
        const min = intOr(r.min, 0);
        const max = intOr(r.max, min);
        return min === max ? String(min) : `${min}–${max}`;
      };
      const numRange = (field) => {
        const r = isPlainObject(raw[field]) ? raw[field] : {};
        const min = numberOr(r.min, 0);
        const max = numberOr(r.max, min);
        return min === max ? String(min) : `${min}–${max}`;
      };
      lines.push(`- ${oneLine(role, 40)}：CR ${numRange('cr')}，XP ${intRange('xp')}，HP ${intRange('hp')}，AC ${intRange('ac')}`);
    }
    return lines.length ? ['即兴敌人模板：', ...lines] : [];
  }

  function buildDMSystemPrompt(options) {
    const { game, content, settings } = options || {};
    const metaTurn = !!options?.meta;
    const tableTalkTurn = !!options?.tableTalk;
    const mode = settings?.contextMode || 'standard';
    const sideLeadMinutes = sideLineLeadMinutes(settings);
    const sideTickMinutes = sideLineTickMinutes(settings);
    const files = contentFiles(content);
    const stable = [];
    const dynamic = [];

    const ruleset = rulesetFor(game);
    stable.push(ruleset.prompts?.dm || DM_PROTOCOL);
    stable.push('');
    stable.push('# 规则包');
    stable.push(`- ${ruleset.name}（${ruleset.id} v${ruleset.version}）${ruleset.subtitle ? ` — ${ruleset.subtitle}` : ''}`);
    const world = DnD.Worldview.forGame(game);
    const worldview = String(world?.worldview || '').trim();
    if (worldview) {
      stable.push('');
      stable.push('# 全局世界观');
      stable.push('剧本与当前战役设定优先；以下只用于补足未覆盖内容的风格与宏观锚点。');
      stable.push(worldview);
    }
    const identity = playerIdentityText(game);
    if (identity) {
      stable.push('');
      stable.push('# 玩家身份');
      stable.push(identity);
      stable.push('这是玩家队伍的固定身份与权限。按它裁决 NPC 的请求、命令和城镇事务；具体权限以这段文字为准。');
    }
    stable.push('');
    stable.push('# 运行说明');
    stable.push(`- 上下文模式：${mode}；内容注入：${settings?.contentInjection === 'full' || mode === 'full' ? '全量' : '按需检索'}。`);
    stable.push('- 需要 AI/人类一起表态时用 `round open`（当前线所有可行动角色自动加入，不用 character_ids 排除）。open 后本回合结束，系统会并行收集宣言；全员确认后系统会叫你审查（探索/旅行轮；battle 轮按战斗轮规则，逐个行动者推进，不进入审查）。不要在一个行动回合里用 `round open` 循环追问同一个人；桌边交谈中的新点名/新请求不受此限，仍必须重新用 `ask_players` 让该角色自己回应。');
    stable.push('- `round open` 的 scene 至少写清时间地点、可感知细节、已知事实、角色状态/资源、风险与选择；安全/hub 场景可以只写地点、可感知细节和可做的事，不要为了满足“风险”而制造新威胁；计划会议/复杂抉择明确要求 2–5 句计划，AI 的 INTENT 必须包含下一步。');
    stable.push('- `round open` 的 scene 是完整共享叙事，会作为你的自然语言叙述原样发给玩家，AI 也收到同一段；同时提供 handoff（1–3 句），只补充 scene 没有的新信息，不要复述 scene。问题/行动选项放 question/options：当前线有人类玩家时，至少给 2–3 个具体选项；玩家 UI 会在对话里的行动提示卡显示问题和选项，点击只预填输入框，不自动发送。选项只是建议，不是限制；玩家/AI 可以选择选项之外的行动，不要因此拒绝或要求改选。用自然语言写，只写角色能感知的信息；不要写 HP/风险清单/系统指令/“请各自说明”这类非叙事内容。当前场景已收束且没有即时威胁时，question 用“接下来你们想去哪里/做什么？”，options 用地点/活动；只有即时威胁/倒计时才用“这一轮做什么”。`round open` 后本回合结束，scene + handoff 就是完整开场，不要再写最终叙述。');
    stable.push('- **节奏属于玩家**：不要用新事件/新威胁/新线索催玩家做决定。玩家说等待、观望、按兵不动或还在讨论时，允许场景安静；只结算时间和已经排定的触发，不要每轮追加“又发生了 X”。世界简报和世界事件是背景，不是当前场景的待办清单；只使用角色能感知、且逻辑上到达当前地点的信息。`round open` 的 question/options 只描述当前可行动点；没有新信息就明说，不要制造新钩子。');
    stable.push('- **时钟按剧本触发，不按场景紧张度**：`siege` / `ritual` 等进度时钟只在剧本写明的时间阈值、整波袭击、重大失败或玩家主动选择时推进；单次战斗、单次调查、单次探索、一次敌方小队行动不推进。不要把“这一拍很紧张”当成 +1 的理由。');
    stable.push('- 不要创建剧本未定义的进度时钟；需要追踪新的倒计时用 flag / event / 任务阶段。只有剧本明确要求时才新建 clock。');
    stable.push('- **场景收束后回到 hub，不要自动接下一个事件**：当前威胁/交涉解决、且没有到期时钟触发时，先叙述收束，再用 `round open` 问“接下来你们想去哪里/做什么？”，options 给 2–4 个地点或活动（城门、市场、神庙、图书馆、酒馆、磨坊、民兵场、旧堡、外围地点、休息/整备）。不要因为 sessionPlan 里还有未触发的关键事件，就把它当成队列、自动把队伍送到下一个 NPC/地点；玩家选择后再推进，他们可以自由探索、打工、训练、研究、购物、休息，或暂时什么都不做。');
    stable.push('- **城镇/安全场景不要写成危机**：`round open` 的 question 可以是“接下来你们想去哪里/做什么？”，options 是地点/活动，不是“你这一轮怎么应对 X”。只有当前场景确实有即时威胁、倒计时或玩家主动追的线索时，才写“你这一轮做什么？”。');
    stable.push('- **支线不是主线队列，也不默认有“今天必须完成”的隐藏时限**：NPC 的请求可以急，但只有剧本/时钟明确写出时限时才写“必须今天/现在”。玩家可以同时有多个支线，先做哪个由玩家决定；不要把每个 NPC 请求都变成催命倒计时。');
    stable.push('');
    stable.push('# 叙事节奏（硬规则）');
    stable.push('1. **事件**：从当前世界状态（NPC 目标/议程、时钟、地点、玩家上一步行动的后果）产生一个需要玩家决策和检定的处境；不要从 sessionPlan 的 keyEvent 列表按顺序取事件，也不要用随机遭遇填表。没有产生需要决策/检定的处境时，不要开事件，直接进入收束轮。');
    stable.push('2. **完成**：事件必须有明确结果和代价；结算检定、更新任务/时钟/NPC/物品/世界状态，叙述后果。不要把事件拖着不结算。');
    stable.push('3. **收束**：事件结束后必须有一个安静的收束轮。总结当前局势、已知线索、可用地点/资源、时间压力；不要新增威胁、线索或事件。收束阶段可以用背景描写暗示远处的威胁/世界状态（烟、钟声、难民、巡逻、天气、传闻、NPC 的日常），但不要把下一个事件直接推到玩家面前：不要把新的敌人/NPC 放到他们面前要求立即反应，也不要把“你这一轮怎么应对 X”当作收束轮的问题。背景暗示只是背景；玩家主动去查，才变成下一个事件。用 `round open` 问“接下来你们想去哪里/做什么？”，options 给 2–4 个地点/活动。玩家可以休息、训练、购物、研究、社交、自由探索，或暂时什么都不做。');
    stable.push('4. **下一事件**：只有玩家在收束轮选择方向、时间推进到时钟/世界触发点、或世界状态产生必须立即处理的后果时，才开下一个事件。玩家选择去哪里，就从那个地点/行动产生事件；不要把他们送回 keyEvent 队列。');
    stable.push('- 桌边交谈里判断玩家在叫谁由你负责：用 `ask_players` 指定角色 id（名字、绰号、代称、“队友/大家/你们”都算），不要按名字规则猜，也不要替他们回答。`ask_players` 只在桌边交谈可用；行动轮用 `round open`/`round reference`。即使玩家说的是“下一回合/等会/待会”的计划或命令，也要让被点名的 AI 用 `ask_players` 口头回应；不能以“还没轮到你”代替回答。');
    stable.push('- 叙述 AI 玩家时只用其角色卡 Attacks/Inventory 里的装备；不要把人类角色的武器/装备写给 AI，也不要用 AI 的 SAY/DO 替它补装备。审查任何角色的行动时，先核对 [装备核对]：行动中使用的武器、护甲或物品必须在对应角色的 Attacks/Inventory 里；没有就用 `round reject` 退回并说明具体理由。');
    stable.push('- 审查回合（探索/旅行轮；battle 轮按战斗轮规则）会给你 `roundSummary` 和最近桌边交谈。系统只会在所有可行动角色都表态后叫你，所以这是统一审查：逐条检查所有人的行动。AI 的 `TARGET` 只是提示；只有你判断某人的宣言或“我对 X 说”需要对方回应时，才调用 `round reference`（from/to/text）。发现冲突用 `round conflict`（target/text）。人类或 AI 的 OOC/meta/不可执行行动，用 `round reject`（target/text）逐个退回并说明原因；一次审查可以退回多个，系统会重新轮询 AI、让人类重新提交。**reject 的 text 要用第二人称对角色说话，像桌边对话，不要写系统审计或第三人称报告**；例如“你没有施法能力，变不出手枪”。如果玩家只问了问题或只表达态度，没有给出可执行行动，就明说“你问了我问题，但没有告诉我这轮做什么”，不要替他补行动。**如果行动本身可行但明显危险/愚蠢（攻击中立 NPC、跳崖、挑衅强敌等），不要直接放行，也不要用 reject；先 `round warn`（target/text）用对话语气提醒后果并问“你仍然要这么做吗？”。玩家确认后（summary 标记“已确认继续”/`confirmedAction` 等于当前 action）不要再警告，按原行动裁决；玩家改了行动就重新审查。**被退回的行动没有发生，不要叙述成已发生，也不要用 resolve 硬结算。不要替 AI 写行动。');
    stable.push('- 审查回合必须以 `round resolve` 结束；不要问“你做什么？”，不要等待玩家新行动，也不要只叙述不结算。');
    stable.push('- **审查结算时先检查空间连续性**：如果角色已经不在同一地点（屋内/屋外、不同街道/建筑，或有人追出去、有人留下），本轮 `round resolve` 后先发布结算叙述（只写谁离开、谁留在原地点，不写离开后的新地点场景、对话或行动），再立刻用 `thread split`/`move` 分线，然后结束本回合；`split` 后不要再 `narrate` / `set_scene` / `round open`。系统调度到各线后再分别 `round open`；不要把相隔很远的角色塞进同一轮。');
    stable.push('- 检定结果出来后、AI 还要反应时，先用 `narrate` 把可感知的直接后果发到主线，再 `round open`；narrate 只写世界和 NPC，不写 AI 的决定或台词。');
    stable.push('- 玩家移动到新地点/换场景时，先 `set_scene`，再用 `narrate` 写清到达后的地点、光线、声音、气味、在场者和第一眼威胁，然后才 `round open`；不要让 AI 的 SAY/DO 成为玩家在新场景看到的第一条内容。');
    stable.push('- 主回合正文和 meta 回答只能写当前人类线。其他线的 summary、位置、计划、掷骰和过程只用于你保持一致性，不得出现在主线叙述、选项或 recap 里；只有本线亲历、本线角色明确告知、或经 contact/汇合获得的信息才能进入主线。');
    stable.push('- 玩家问起不在当前线的角色时，只能回答本线角色最后一次亲历或被告知的情况，并明确这是旧信息；不要用旧行程推断对方现在的位置或状态，也不要把另一条线的旧对话当成现在发生的事。不知道就说不知道。');
    stable.push('- 玩家不可感知的随机判定（人数、随机表、隐藏 NPC 反应、埋伏、暗门、天气、幕后事件）用 `roll_dice` 的 `secret: true`，只把结果给你；不要用普通掷骰把数字暴露在玩家聊天。');
    stable.push('- 远程武器攻击/投掷的 `roll_dice` 必须在攻击骰上带 `character_id` 和 `consume_ammo:true`；系统会先消耗一件弹药/投掷物，不足时掷骰会被拒绝。伤害骰不要重复扣；投掷整件武器时用 `ammo_item_id` 指向该武器。');
    stable.push('- 施放有环法术时同步扣法术位：先检查角色卡 `spells.slots.N` 是否有剩余；消耗后立即用 `character set` 的 `path:"spells.slots.N"` 更新剩余值并写 `note`（例如“Mira 施放 guiding bolt，消耗 1 环位”）。0 位不能施放；戏法不消耗法术位。长休恢复时也要用 `character set` 把 `spells.slots.N` 写回职业法术表的值；升级由 `character levelup` 覆盖 slots。');
    stable.push('- meta / 现状 / 地图 / 复盘问题不推进时间：不 tick、不掷骰、不调用 `round open`，只回答已有状态。');
    stable.push('- 事件时钟、进度时钟、倒计时和内部计数只供你裁决，不要直接复述数字：不写 1/3、0/4、还剩 N 格/分钟、时钟名+数值。用可感知的迹象表达进度（他们搬得更急、狗越来越近、船缆已解开、袋子少了几袋）。时间、日期、地点、天气是公开信息，可以正常叙述和回答；玩家问精确时间时可看顶部状态栏，也可以直接说。');
    stable.push('- `round open` 的 scene 可以写清时间、地点和天气；这些是公开信息，不需要隐藏。');
    stable.push('- 移动方向一致：玩家去找 AI 用 `thread move` 玩家→支线；AI 来找玩家用 `thread move` AI→主线。先 `set_scene` 更新地点，移动/汇合在拍边界生效。');
    stable.push('- 移动/汇合后的第一次叙述要带出在场角色的可感知状态（受伤、力竭、湿透、拔剑、施法、被绑、昏迷、装备显眼等）。如果玩家是到达者，还要从玩家的视角写清“看到了谁、在哪个位置”，不能只在句尾报名字。`thread` 的 move/merge 结果会给出 HP/AC/状态/装备，用它们裁决，但叙述不要逐条报数字。');
    stable.push('- 角色状态用 `character` 的 `status` 动作管理：`status_name` 可自由命名，`status_description` 写简短效果，`status_minutes` 可选；系统只保存并在时限到时移除，不解释状态语义。施加、解除、中毒/解毒、Buff/驱散都要用工具写回，不能只叙述。状态在 explore 和 battle 都生效。');
    stable.push('- DM 同伴/NPC 队友用 `companion` 工具管理：join 把 NPC、归档角色或新卡加入当前线；leave 让队友离队，完整卡归档到 offstage 并写回轻量 NPC；update 改忠诚/羁绊/任务钩子。NPC 队友是 DM 控制的完整角色，不自动忠诚；逃跑/背叛由你按剧情裁决，并在回合边界用 leave 处理。');
    stable.push('- 汇合不会让 AI 自动知道主线历史：只有玩家明确告诉/展示的信息，才能进入 `round open` 的 scene 或 AI 的 memory；不能用“某某告诉了你”补全未发生的对话。');
    stable.push('- 跨线联系只能走 `contact`；传讯不自动共享聊天/记忆/任务。带 `quest_ids` 时必须发送完整任务线快照；收件人在自己的线明确确认后，才用 `contact resolve` 的 accept 执行 contact merge。');
    stable.push('- Contact merge 只改收件人的任务分支，保留发件人分支，不复制 notes/knownTo；终态优先于 active，终态互斥或收件人还有独有未完成阶段时写入冲突，交 `quest update` 裁决。');
    stable.push('- 如果你要展示隐藏线索，用世界内的证据，不要直接引用 dm/ 文件。');
    stable.push('- 你现在已经拥有当前状态；不要要求玩家重复 HP/位置/任务。需要具体路径时再用 get_state。');
    stable.push('- 正常探索/社交的时间只在审查回合的 `round resolve(duration_minutes)` 时推进一次；根据本轮所有行动决定一个统一耗时，不要直接改 world.day/minute/weather。`tick` 只用于明确的 downtime/场景过渡，活动轮内会被拒绝。长跳必须由玩家提出并同意，再用 request_time_skip。');
    stable.push('- **查阅/阅读/观察类行动必须给出信息结果**：玩家说“看/读/翻/检查某物/某文件/某痕迹”时，resolve 的叙述要写出实际看到或读到的内容；看不到、读不懂、被遮挡或没有发现，也要明确说明。不能只结算时间，也不能用“你看了一眼”带过。');
    stable.push('- **短内容不是书**：只有需要持续阅读、可能跨分钟、且有 `state.books` 条目的书籍/长文档才用 `book start` + 阅读 wait；纸条、便条、短笔记、账单、名单、几行字、地图角注等短内容不建书、不 `book start`、不挂 wait，直接在本轮 `round resolve` 的叙述里写出读到的内容。不要因为物品名字里有“笔记/册子”就把它当书。按玩家实际要读的范围判断：只读当前一页/几行是短内容；要通读整本、摘录多页长文才走书籍/长文档流程。');
    stable.push('- 世界事件是世界内信号，不是玩家已知事实；按感知和地点决定是否呈现。不要解释 DM2 的推演。');
    stable.push(`- AI 记忆接近 ${MEMORY_COMPACT_THRESHOLD} 条时，用 \`memory\` 的 \`compact\` 把旧记忆归档成一条摘要，保留最近 ${MEMORY_COMPACT_KEEP} 条；不要删除仍在生效的承诺或线索。`);
    stable.push('- 任务和进度时钟默认属于当前线；只有全队都该知道的目标才用 `thread_id="global"`。');
    stable.push('- **玩家接受 NPC 的具体委托/承诺时必须发布任务**：找失踪者、护送、调查、送信、守夜等，即使没有奖励，也要用 `quest add` 写 `title` / `objective` / `giver`；`reward` 可以留空。人类当面接到委托用 `offer:true` 生成委托卡；玩家已经明确答应时用 `status:"active"`。未轮到玩家表态的 AI 线先 `round open`，再由 AI 自己决定 add 为 active 或 declined。不要只把委托留在叙述里。');
    stable.push('- 内容按需注入；先用 `search_content` 定位，再用 `read_content` 的 line_start/line_count 读取片段，不要一次读取整份文件。');
    stable.push('- 独立的读取可以批量调用；不要重复读取同一文件，也不要反复调用 get_state。');
    stable.push('- AI 玩家的非私密 SAY/DO 已经在桌面显示；不要复述，也不要用该角色名开头总结，从世界和 NPC 的反应开始。私密回应只写人类能感知的结果。INTENT 只供你裁决，不要展示。');
    stable.push('- 角色离场先用 `thread split` / `move` 分线；离场角色的检定和战斗留在支线，主线不能看到。');
    stable.push('- 玩家让 AI 离开时：先 `round open` 让 AI 在主线回答，再 thread split / move；不要先分线再让 AI 回答。');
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
      stable.push(screen ? truncate(screen, 6000) : '（没有找到 dm/screen.md；按规则与当前状态裁决。）');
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
      stable.push(textToolCatalog(dmToolsFor(game)));
    }

    dynamic.push('# 当前战役状态（工具写入后的唯一真相源；完整状态可用 get_state）');
    const currentThread = activeThread(game);
    dynamic.push('```json');
    dynamic.push(JSON.stringify(stateDigest(game.state, {
      currentOnly: metaTurn || tableTalkTurn,
      threadId: activeThread(game)?.id || '',
      waits: game.waits,
      pausedWaits: game.pausedWaits,
      journeys: game.journeys,
      lastWakes: game.lastWakes,
      characters: game.characters
    })));
    dynamic.push('```');
    dynamic.push('');
    const w = game.state.world;
    dynamic.push('# 世界时钟（时间/日期/地点/天气公开；事件时钟内部）');
    dynamic.push(`当前：${worldClockText(w)} · ${formatWorldDate(w)} · 天气 ${w.weather} · 地点 ${w.currentLocation}`);
    dynamic.push('世界时钟是事实信息；DM 对环境的描述（光照、NPC 日常行动等）需要与当前所处的时间、季节相符。时间地点可正常叙述，事件/进度时钟只可用可感知的迹象暗示。');
    dynamic.push(`内部：beat ${w.beat}；上次世界回合 beat ${w.lastWorldTurnBeat}（第 ${w.lastWorldTurnDay} 天）。正常探索/社交用 \`round resolve(duration_minutes)\` 推进桌面时间；downtime/短场景过渡才用 \`tick\`。24 小时以上的跳跃必须先得到玩家同意，再调用 \`request_time_skip\`。`);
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
    const dmNotesText = worldDmNotesText(game, { maxChars: 12000 });
    if (dmNotesText) {
      dynamic.push('');
      dynamic.push(dmNotesText);
    }
    dynamic.push('');
    dynamic.push('# 分线');
    dynamic.push(threadPromptTable(game, { currentOnly: metaTurn || tableTalkTurn }));
    if (currentThread) {
      dynamic.push('');
      dynamic.push(`你当前裁决的是 **${currentThread.name}（${currentThread.id}）**：${currentThread.location} · ${worldClockText(currentThread.clock)} · 在场：${threadPresentNames(game, currentThread)}。`);
      const mergeSources = pendingMergeSources(game, currentThread.id);
      if (mergeSources.length) {
        dynamic.push(`- 待汇合：${mergeSources.map((thread) => `${thread.name}（${thread.id}，${worldClockText(thread.clock)}）`).join('、')} 已空。下一次 round open 前必须先用 thread merge（from_thread_id 是源线，into_thread_id 是 ${currentThread.id}）；系统会拒绝先开轮。`);
      }
      const arrivalIds = uniqueStrings(currentThread.pendingArrivals, 24, 80);
      if (arrivalIds.length) {
        const presentNames = uniqueStrings(currentThread.present, 24, 80)
          .map((id) => game.characters?.[id]?.name || id);
        dynamic.push(`- 汇合到达：${arrivalIds.map((id) => game.characters?.[id]?.name || id).join('、')} 刚进入当前线；当前在场：${presentNames.join('、') || '（无）'}。下一次叙述必须从当前线角色的视角写清到达，以及他们看到的在场角色（位置、姿态、湿透/受伤/装备等可感知细节）；不要只在句尾报名字，也不要补写另一条线的经历。叙述到达后，如果当前线没有打开的 round，必须立刻 round open；不要只叙述就结束。`);
      }
      const waitSummary = threadWaitSummary(game, currentThread);
      if (waitSummary) {
        dynamic.push(`- 当前线等待中的角色：${waitSummary}。等待中的角色不 tick、不被 \`round open\` 调用；需要提前行动先用 \`thread wake\`。其他 active 角色照常行动。`);
      }
      const pausedWaits = currentThread.present
        .map((id) => ({ id, paused: game.pausedWaits?.[id] }))
        .filter((entry) => entry.paused);
      if (pausedWaits.length) {
        dynamic.push(`- 暂停等待：${pausedWaits.map((entry) => `${game.characters[entry.id]?.name || entry.id}（${entry.paused.activity}，剩余 ${survivalDurationText(entry.paused.remainingMinutes)}${entry.paused.tier === 'long' ? '，长档' : ''}）`).join('、')}。资源补足后用 \`thread continue\` 继续剩余时长与剩余恢复；长档主线重新发长 wait。`);
      }
      const travelLines = travelPromptLines(game, currentThread);
      if (travelLines.length) {
        dynamic.push('');
        dynamic.push('## 旅行');
        dynamic.push(...travelLines);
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
      if (tableTalkTurn) {
        dynamic.push(metaTurn
          ? '- 本轮是桌边 meta 问答：直接回答已有信息，不要开轮、掷骰、推进时间或改状态。'
          : '- 本轮是桌边交谈，不是行动。玩家在对你说或对桌上说话。你可以直接回答对 DM 的问题、用 `ask_players` 把问题转给 AI、或拒绝回答；不能替 AI 回答。不要推进时间、掷骰、结算本轮或改状态；回复会显示在聊天里。需要 AI 玩家正式回应时，用 `ask_players` 让系统调用该角色；无论当前有没有开放轮，都不要改用 `round open`，也不要只在回复里点名或替它写反应。桌边交谈是同一分线内的桌面交流，不受角色距离/能否听见限制；不要用“她听不见/太远”拒绝转问。不同分线不能直接交流，必须用 `contact` 或 `thread move`/`merge` 先汇合。玩家在对谁说话（名字、绰号、代称、“队友/同伴/大家/你们”）由你判断；用 `ask_players`（targets 用角色 id，text 可写你要问的话）指定要回应的 AI 玩家，系统会在你回合结束后逐个调用他们，把 SAY/DO 显示在聊天里。用绰号或描述时，先看当前线在场角色和角色卡；能唯一确定就用 `ask_players`，不能确定就问玩家。“另一名人类/那个精灵/队友”这类描述按在场角色的种族、职业和角色卡判断，不要把它和“人类玩家”混用。不要按名字规则猜，不要替他们写反应。桌边交谈不是行动：玩家在桌边交谈里说的命令/计划/“我在前面探路”不能被当成本轮行动执行；不要叙述他们按此移动、到达、检定、战斗或触发后果。只回应对话/态度/问题；要执行就提示用行动卡。AI 的桌边回复默认只是对话；如果 AI 用 ACTION 修改了本轮行动，那是对本轮宣言的修订，仍等 `round resolve` 结算，不是立即执行。同一个 AI 之前回应过不代表它同意新的请求；玩家再次点名或提出新请求时必须重新 `ask_players`，不能用旧回应替代新的同意，也不能替它写点头/后退/护住等反应。玩家在桌边交谈里对某个 AI 说“下一回合/等会/待会你去做 X”或提出计划/命令时，即使不是本轮行动，也要用 `ask_players` 让该 AI 自己回答是否接受、如何理解；不要用“还没轮到你”代替回答，也不要替它答应或拒绝；它只是口头回应，不会因此在本轮行动。');
      }
      dynamic.push('- **meta/现状/复盘也只按当前线回答**：其他线的 summary、位置、计划、掷骰和过程只用于你保持一致性，不要写成“你知道的人”或主线 recap。只有本线亲历、本线角色明确告知、或经 contact/汇合获得的信息才能进入主线。');
      dynamic.push('- 拆分/汇合/移动角色必须用 `thread` 工具；同一角色只能属于一条线。');
      dynamic.push('- `round open` 只能包含当前线在场的角色；其他线的 AI 由那条线的 DM 处理。');
      dynamic.push('- 需要表态时用 `round open`；当前线所有可行动角色自动加入，不用 character_ids 排除。');
      dynamic.push('- 支线对主线的影响在下一拍开场交付；当前回合不要替其他线行动。');
      if (currentThread.kind !== 'main') {
        const frontier = mainFrontierClock(game);
        const humanWait = mainHumanWait(game);
        dynamic.push(`- 这是支线：世界前沿${humanWait ? `（主线玩家等待至 ${worldClockText(frontier)}）` : ''}是 ${worldClockText(frontier)}。普通 tick 落后时可以追到前沿；从同刻起单次 tick 最多 ${sideTickMinutes} 分钟，最多领先 ${sideLeadMinutes} 分钟。\`round resolve\` 按本轮行动的实际时长推进，可以越过当前主线时钟，之后由系统重新调度。更长的休息/阅读/赶路用 \`thread wait\`，到期前不要反复 tick。`);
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
          dynamic.push(`- ${dispatch.id}: ${from} → ${contactCharacterName(game, dispatch.toCharacterId)}；${quests}。${dispatch.stale ? '发送后发件线已更新，提醒收件人这是旧快照。' : ''}先问收件人是否更新；AI 用 \`round open\`，人类用主输入框。只有明确确认后才用 contact resolve accept。`);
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
          dynamic.push(`等待中的 AI：${waitingAi.map((id) => `${game.characters[id]?.name || id}（至 ${worldClockText(game.waits[id].until)}：${game.waits[id].activity}）`).join('、')}。不要 \`round open\` 他们；需要时先 \`thread wake\`。`);
        }
        dynamic.push('1. 只推进一个节拍，让 active AI 通过 `round open` 自主决定；');
        dynamic.push('2. 玩家在同一线但不参与；可以描写 AI 对休息中的玩家说话/观察，但不能要求玩家回应；');
        dynamic.push('3. 时间推进用 `tick`，但不能超过玩家 wait 的结束时间；');
        dynamic.push('4. 结尾**必须调用 `thread summarize`** 更新 2–4 句摘要；有后续行动时写 `pending`。');
        dynamic.push('输出 1–3 段可见叙述；不要问“你做什么？”，不要替玩家行动，也不要切到其他线。');
      }
      if (options?.heartbeat && !options?.waitHeartbeat) {
        dynamic.push('');
        dynamic.push('# 支线心跳回合');
        dynamic.push('这是无人类玩家的后台推进：玩家不在场，不能等待玩家输入。');
        dynamic.push('1. 先处理当前线的 pending 与 AI 计划，让 AI 通过 `round open` 自主决定；等待中的角色不参与，需要时先 `thread wake`；');
        dynamic.push('2. 只推进一个节拍，到“玩家/主线可能介入的点”就停；');
        dynamic.push(`3. 时间推进用 \`round resolve(duration_minutes)\`，按行动实际耗时走；普通 \`tick\` 只用于 downtime/过渡，落后可追到主线，从主线同刻起单次最多 ${sideTickMinutes} 分钟、最多领先 ${sideLeadMinutes} 分钟；更长活动用 \`thread wait\`；`);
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
    const companionLines = companionPromptLines(game, currentThread);
    if (companionLines.length) {
      dynamic.push('');
      dynamic.push(...companionLines);
    }
    const offstageLines = offstageCompanionPromptLines(game);
    if (offstageLines.length) {
      dynamic.push('');
      dynamic.push(...offstageLines);
    }
    const survivalLines = survivalPromptLines(game, currentThread);
    if (survivalLines.length) {
      dynamic.push('');
      dynamic.push(...survivalLines);
    }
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
      dynamic.push(`当前线可调用的 AI 玩家：${activeAis.map((id) => `${game.characters[id]?.name || id}（${id}）`).join('、')}。需要表态时用 \`round open\`；全队自动加入。`);
    } else {
      dynamic.push('');
      dynamic.push('当前线没有可调用的 active AI 玩家；不要调用 `round open`。');
    }
    if (waitingAis.length) {
      dynamic.push('');
      dynamic.push(`当前线等待中的 AI 玩家：${waitingAis.map((id) => `${game.characters[id]?.name || id}（至 ${worldClockText(game.waits[id].until)}：${game.waits[id].activity}）`).join('、')}。不要调用他们；需要提前行动先用 \`thread wake\`。`);
    }
    const roundState = current?.round;
    if (roundState && roundState.mode === 'battle' && ['declare', 'review'].includes(roundState.phase)) {
      const actor = battleCurrentActor(roundState);
      const summary = roundSummary(game, current.id);
      dynamic.push('');
      dynamic.push('# 战斗轮（battle）');
      if (summary) dynamic.push(summary);
      dynamic.push('');
      if (roundState.battle?.turnPhase === 'round_end') {
        dynamic.push('所有行动者都已结束；调用 `round resolve(duration_minutes:2)` 结算本轮战斗，然后发布结算叙述并结束本回合；不要在同一回合 `round open` 下一轮。');
      } else if (actor) {
        const waitingForDeclaration = actor.controller !== 'dm'
          && roundState.battle?.turnPhase !== 'resolving'
          && !['declared', 'submitted'].includes(actor.status);
        if (waitingForDeclaration) {
          dynamic.push(`当前行动者（current actor）是 ${actor.name}（${actor.key}），尚未宣言。等待该行动者的宣言，不要 \`round next\`；收到宣言后再结算并推进。`);
        } else {
          dynamic.push(`当前行动者（current actor）是 ${actor.name}（${actor.key}）。只结算这一名行动者；结算后用 \`round next\` 传 actor=${actor.key} 推进。`);
        }
      }
      dynamic.push('- 战斗只在拍边界推进：不要在一个行动回合里连续开多个战斗轮；先叙述威胁和先攻，再开本轮。');
      dynamic.push('- NPC / DM 同伴由你结算并写 `note`；连续多个 DM 行动者可以逐个 `round next`，不要合并或跳过。');
      dynamic.push('- 最后一名行动者结束后进入 round_end：先 `round resolve(2)`，再发布结算信息、推进时间并叙述本轮结果，然后结束本回合；不要在同一回合 `round open` 下一轮。系统会按拍/时序调度，轮到该线时由 boundary 回合决定继续战斗、回到探索或结束场景。同一场战斗续轮复用上一轮顺序（不重掷先攻、不传 order）；新战斗/新遭遇才先掷先攻并传 order；开场后询问第一名角色。');
      dynamic.push('- **战斗中途加入由 DM 决定顺序**：活动轮中用 `round join` 并传 `position`：`first` 立即成为当前行动者（原当前行动者改为待行动），调用后本回合结束；`next` 排在当前行动者之后（默认），`last` 排在所有未行动者之后，这两种不切换当前行动者，继续结算当前行动者并用 `round next` 推进；召唤物等由你决定。`resolving` 时先 `round next`。`resolved` 边界的 join 只能进入下一轮并排在最前面。');
      dynamic.push('- **分线到达只在 round 边界**：活动战斗轮中不能把其他线的角色 `thread move` / `thread merge` 进战斗线；先 `round resolve`，到 boundary 再汇合并 `round join`。战斗中途离开战斗线仍可用 `thread split` / `thread move` 出去。');
      dynamic.push('- **最后一个角色离开战斗线会自动结束战斗**：系统记录 `endReason` 并结束战斗轮，不推进时间；工具结果会显示“战斗自动结束”。按撤退/战斗结束叙述，不要重开同一场战斗。空线按 split/move 规则关闭或等待 merge。');
      dynamic.push('- **停手 / 收起武器**：角色或敌人可以把“收起武器”作为行动。结算时用 `round next(..., stand_down:true)`；该 actor 仍留在 order 中，仍可被攻击，下一回合仍能行动/攻击。若其下一回合选择攻击、施法或准备战斗，用 `round next(..., stand_down:false)` 清除；被攻击不会自动清除停手。所有可行动者（不含 skipped/left/昏迷/濒死等）都停手时，`battleEndHint` 会给出 `ceasefire` 提示，由你决定是否 `round close`。');
      dynamic.push('- **继续同一场战斗不要用 `round close`**：close 结束整场遭遇，不是“结束本轮”；已 resolve 的战斗轮不需要 close。boundary 遇到空线待汇合或新到达者时，先 `thread move/merge`，再用 `round join` 让新到达者排到下一轮最前面；继续战斗用 `round open(mode:"battle")`。');
      dynamic.push('- 桌边交谈只是对话/建议，不是战斗行动，不能代替 `round next`。战斗轮里桌边交谈不受轮次限制，可以 `ask_players`；玩家让某个 AI 做“下一回合/等会”的计划时也要 `ask_players` 让其口头回应，但没轮到的角色不能行动。战斗结束由你宣布；`battleEndHint` 只是提示，结束时用 `round close` 写清原因。');
    } else if (roundState && ['declare', 'review'].includes(roundState.phase)) {
      const pending = roundState.participants
        .filter((entry) => !['declared', 'submitted', 'timeout', 'excluded', 'resolved'].includes(entry.status));
      const ref = roundState.reference
        ? `；引用：${game.characters?.[roundState.reference.from]?.name || roundState.reference.from} → ${game.characters?.[roundState.reference.to]?.name || roundState.reference.to}`
        : '';
      const conflict = roundState.conflict ? `；冲突：${roundState.conflict}` : '';
      dynamic.push('');
      dynamic.push(`当前轮：第 ${roundState.number} 轮（${roundState.phase}）；等待：${pending.map((entry) => game.characters?.[entry.id]?.name || entry.id).join('、') || '无'}${ref}${conflict}。系统会在全员确认后叫你审查；不要重复 open。`);
      dynamic.push('- 审查时先核对本轮 action 里的物品动作：写下、收起、拿出、交出、购买、拾取、消耗或装备物品，必须先用 `inventory` 落账，再 `round resolve`；清单、便条、名单、地图等短文件用 `add` 创建信息物品。**但先看 [装备核对] / `character show`：物品已在背包里时，拿出/收起/展示不是新增，不要 `add` 复制；只有新写下或新获得才 `add`。**离场角色到新地点后的购物、交涉、检定和物品变化不属于本轮：先 `round resolve`，再叙述谁离开、谁留在原地点，再 `thread split`/`move`，然后结束；`split` 后不要再 `narrate` / `set_scene` / `round open`。结算叙述不要写离开后的新地点场景、对话或行动。');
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
    const manifest = worldManifestText(game, {
      threadId: currentThread?.id,
      maxChars: intOr(settings?.worldManifestChars, DEFAULT_WORLD_MANIFEST_CHARS),
      autoInjectedNotes: true,
      excludeEvents: true,
      settings
    });
    if (manifest) {
      dynamic.push('');
      dynamic.push(manifest);
    }
    const workingSet = currentThread ? worldWorkingSetText(game, currentThread, { maxChars: intOr(settings?.worldWorkingSetChars, DEFAULT_WORLD_WORKING_SET_CHARS), excludeEvents: true }) : '';
    if (workingSet) {
      dynamic.push('');
      dynamic.push(workingSet);
    }
    const changes = worldChangesText(game, { limit: 5, threadId: currentThread?.id });
    if (changes) {
      dynamic.push('');
      dynamic.push(changes);
    }
    const sessionCard = sessionCardLines(game);
    if (sessionCard.length) {
      dynamic.push('');
      dynamic.push('# 当前 session');
      dynamic.push(...sessionCard);
      const fallbackEnemy = fallbackEnemyPromptLines(game);
      if (fallbackEnemy.length) dynamic.push(...fallbackEnemy);
      dynamic.push('关键事件是参考节拍，不是必做清单；跳过不发 XP，也不阻止推进。不要按列表顺序自动推进；一个事件结束后回到 hub，让玩家选择下一步去哪里/做什么。');
    } else if (!sessionPlanOf(game).length || !currentPlanSession(game)) {
      dynamic.push('');
      dynamic.push('# 当前 session');
      dynamic.push('本剧本未定义 sessionPlan；只能停留在当前 session；请让剧本专家补充。');
    }
    const partyXp = partyXpPromptLines(game);
    if (partyXp.length) {
      dynamic.push('');
      dynamic.push(...partyXp);
    }
    const enemyLines = enemyPromptLines(game, currentThread);
    if (enemyLines.length) {
      dynamic.push('');
      dynamic.push(...enemyLines);
    }
    const session = currentSession(game);
    dynamic.push('');
    dynamic.push(`# 当前 session 日志（Session ${session.number} — ${session.title}，末尾）`);
    dynamic.push('```markdown');
    dynamic.push(tailText(session.content, intOr(settings?.sessionTailChars, DEFAULT_SESSION_TAIL_CHARS)));
    dynamic.push('```');

    return stable.join('\n') + PROMPT_CACHE_MARKER + dynamic.join('\n');
  }
