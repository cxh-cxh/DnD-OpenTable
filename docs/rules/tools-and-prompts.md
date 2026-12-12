# 工具与提示词规则

> **何时读我**：新增/修改工具 schema 或 `executeTool`、DM prompt、内容检索、上下文预算、Markdown 渲染时。
> **关联源码切片**：`web/js/core/00-base.js`、`01-rulesets.js`、`02-checks.js`、`10-dice.js`、`20-campaign-state.js`、`42-content.js`、`50-tool-dispatch.js`、`51-tool-state.js`、`62-tool-world.js`、`63-tool-shop.js`、`70`–`76` schema 切片、`80-protocols.js`、`81-content-brief.js`、`82-prompt-world.js`、`83-prompt-dm.js`、`84-prompt-player.js`、`85-prompt-history.js`、`90-markdown.js`、`99-exports.js`（均在 `web/js/core/`）。
> **Prompt 源文件**：`DM_PROTOCOL` 的正文在 `library/rulesets/dnd5e/prompts/dm.md`，全局世界观在 `library/worlds/<id>/worldview.md`（由 `tools/worlds.mjs` 注入），`WORLD_DM_PROTOCOL` 的正文在 `prompts/world-dm-protocol.md`；编辑后跑 `node --test test/prompt-externalization.test.mjs`。
> 来源：原 `AGENTS.md` 第 4 节 工具/提示词改动检查；规则正文与迁出前的 bullet 一致，路径按 allowlist 更新。

- 新工具：`web/js/core/50-tool-dispatch.js` 的 `executeTool` + `web/js/core/70-schema-core.js`–`76-schema-index.js` 的 `DM_TOOLS` schema + test。物品/背包改动只走 `inventory` 工具；跨地点转移必须由 DM 拒绝。旅行走 `travel` 工具（schema 在 `71-schema-social.js` 的 `DM_TOOLS_TRAVEL`，18/19 切片实现）；不要用 `set_scene`/`tick` 代替旅程状态机。
- `inventory` 的装备字段：`tier`（0–5，DM-only，不进玩家 UI/物品描述/提示）、`weapon_type`、`damage`、`damage_type`、`weapon_properties`、`range`、`requirements`（仅 `attributes` 属性下限，无职业限定）、`effects`（结构化、最多 12 条、系统不自动求和）、`price`、`preset_id`（从 `world/items/<id>.md` 发放预设并写 `game.state.lootAwards`）。`equip` 失败时只有 `force:true` + `note` 可覆盖并审计。`character set` 不得写 `inventory` / `equipment` 路径。详见 [`inventory.md`](inventory.md)。
- 商店目录用 `shop` 工具展示：`vendor` / `store` / `location` / `kind`（sells/buys/services）/ `items:[{name,description,price}]` / `note`。它只在当前线推一张 `role:"shop"` 卡片，不扣钱、不增物、不改库存或价格；成交仍走 `inventory`。目录不持久化，常备货、缺货和涨价属于 NPC/地点世界文件。AI 玩家的 `recentPublicEvents` 和 DM 的 `buildDMHistory` 都会把卡片压缩成 `[商店目录·出售] 店名 · 商人` + `- 物品｜价格｜描述`，分别最多 12/20 项，避免把整张表塞进 prompt。
- `round open` 没有 `mode:"travel"`；旅行使用普通 explore 轮。`round resolve(duration_minutes, travel_minutes)` 中 `duration_minutes` 是时钟分钟（上限 60），`travel_minutes` 是路线参考分钟：`0`=非旅行场景，`=duration_minutes` 正常，`>duration_minutes` 急行（最多 2x），`<duration_minutes` 慢行；活跃 journey 缺少 `travel_minutes` 会被拒绝。遭遇由 DM 在下一轮开场用 `roll_dice(secret)` 安排，系统不掷；事件轮 `travel_minutes:0` 可以跨多轮，结束后下一轮恢复 60 分钟旅行轮。
- 规则检定优先走 `roll_check`：`02-checks.js` 的 `resolveCheck` 按当前规则包的 `check.kind` 计算 d20-vs-DC 或 d100 roll-under；技能/属性/豁免加值由 core 读取，DM 不手算。`roll_dice` 保留给伤害、随机表和原始骰，也可传 `dc` 做简单对比。自然 20/1 只是桌面提示，正式自动效果仍按规则和 DM 裁决。
- 掷骰前声明的失败后果必须在同一线叙述中兑现（水声、暴露、损坏、时间流逝、警报等）；`roll_check` / `roll_dice` 失败时会在工具结果里附加 DM-only 提醒，不能只写 NPC 的后续反应而跳过失败本身。该提醒不进入玩家 UI。
- `narrate` 是 DM1 的 mid-turn 可见叙述工具：检定结果出来后、AI 玩家反应之前，用它把可感知的直接后果发到当前线，再 `round open`。每回合最多 3 条，只写当前线、只写世界/NPC，不写 AI 的决定或台词；世界 DM 不使用此工具。
- 玩家不可感知的随机判定必须用 `roll_dice` 的 `secret: true`：人数、随机表、隐藏 NPC 的反应、埋伏、暗门、天气、幕后事件等。`secret` 不生成聊天 roll 卡，只写入审计数据并把结果返回给 DM；骰子弹窗、公开掷骰计数和 `rolls.jsonl` 导出都必须过滤 `secret`。公开的是角色主动做的检定，不是幕后生成的事实。**玩家侧栏暂不显示“骰子记录”入口**；恢复前必须按人类当前线和 witnesses 过滤，不能列出支线公开掷骰或全局计数。
- 保持骰子记录结构兼容（见 `SYNCING.md`）。
- 保持存档兼容 `campaign.json`；web 额外元数据放 game 对象。
- 玩家 prompt 绝不能包含 `dm/` 秘密、完整 campaign、其他角色卡。加测试。
- DM prompt 改动后检查：七条不可违反规则、`round` / `TARGET` 信息隔离、工具名/参数完整、上下文 token 可控。
- 规则 7 只保留“不替 AI 玩家说话/行动”和指针；审查/退回、突发危险、装备核对、桌边交谈、开轮/结算、移动与分线细节分别在「多人玩家」「背包与物品」「桌边规则」「每回合的回应」「分线移动与信息边界」「分线纪律」。改这些规则时只改单一来源，不要再复制回规则 7。
- DM prompt 必须保持“稳定块 → `PROMPT_CACHE_MARKER` → 动态块”的顺序。稳定块放 DM 协议（含固定的世界风格与一致性规则）、运行说明、内容索引、按需冒险材料、战役笔记和文本工具目录；动态块放状态摘要、时钟、分线、pending/计划、队伍和 session 日志。不要把每回合都变的时间戳或完整状态树放回稳定块。
- 冒险内容默认按需检索：`buildContentBrief` 只注入屏风、开场、分线记录、后台事件和当前地点/队伍/任务相关章节；其余内容必须留在内容索引里，由 `search_content` / `read_content` 读取。`contentInjection="full"` 只是显式的全量回退。
- 上下文预算由 app 的 `makeTurnContext` 执行：估算 system + 历史 + 工具 schema + 本轮消息，超出时按内容预算 → 历史 → 精简模式 → 历史 4 条的顺序降级；如果仍然超出，UI 必须显示“仍超出”。不要静默超预算。
- API 适配器改动后检查：OpenAI 工具调用、Anthropic tool_use/tool_result、代理、超时/重试、CORS 错误提示。
- 生存资源工具目录必须动态注入：`dmToolsFor(game)` 在关闭时返回原 `DM_TOOLS`，开启时才追加 `survival` 并给 `tick`/`thread`/`inventory`/`request_time_skip` 补字段；`textToolCatalog(tools)` 接收目录。DM 动态块只在开启时加入生存表，玩家 prompt 只给自己的值，World DM（DM2）序列化 `campaign` 时去掉 `rules`。`thread` 的 `wait` 描述必须说明中档/长档、`interruptAt`、`continue` 和 `self_sufficient`；`wait` 中断提示带 `continue-wait` 按钮。详见 [`survival.md`](survival.md) 与 [`threads.md`](threads.md)。
- DM1 的 retrieval 模式会注入 `dm/screen-compact.md` 或 `dm/screen.md` 的前 6000 字（旧为 1800），确保“玩家节奏/城镇设施”等速查不被截掉；安全/hub 场景的 `round open` 应问“接下来你们想去哪里/做什么？”，不要自动接下一个 keyEvent。DM2 prompt 会注入当前剧本的 `dm/world.md`（没有则 `dm/screen.md`，截断 4000 字）作为世界层速查；世界回合只结算已排定/到期的进程，没有到期进程时简报保持安静，不新增钩子。`clock_update` 不能新建、移动或删除 clock，只改 value/max/label，每个世界回合最多写 2 个 `world_event`。
- API 用量按角色累计在 `game.usage`：`dm`（DM1）、`worldDm`（DM2）、`player`（AI 玩家）以及专家角色；字段含 prompt/completion/total/cachedPromptTokens/calls。旧存档没有历史用量；不要把消息长度估算当精确值。
- `round open` 的 `question` / `options` 既用于 AI/轮次提示，也在对话里的行动提示卡显示；点击选项只预填输入框，不自动发送。行动提示卡在人类角色提交行动或本轮结束后隐藏选项。当前线有人类玩家时，DM 应至少给 2–3 个具体选项；系统不会自动追加通用菜单。`options` 只是建议，玩家和 AI 都可以选择选项之外的行动，DM 不能因此 reject 或要求改选。
- `round open` 的 `scene` 是本轮共享叙事的完整正文；`handoff` 是 scene 之后的短收束，只补 scene 没有的新信息，不能复述 scene；行动提示来自 `question` / `options`，不再要求写进 handoff。
- 角色状态用 `character` 的 `status` 动作维护：`status_name` 自由命名，`status_description` 写简短效果，`status_minutes` 可选；带时限的状态会在角色所在线的时钟推进时自动移除并提示“状态结束”。系统不解释状态语义，也不自动改 AC/攻击/豁免；数值变化仍用 `character set` 写回。状态在 explore 与 battle 中都生效。app 会把两条都作为 DM 自然语言消息发给玩家，并用同一个 `roundOpeningText` 把 `scene + handoff` 发给该线内的 AI（`meta.roundScene` / `meta.handoff` 仅用于去重；它们是正常 DM 消息，会进入 DM 历史）。DM 要用自然语言写，不写 HP/风险清单/系统指令/“请各自说明”；玩家与 AI 看到的信息必须一致。玩家聊天会剥掉开头的日期/时间/地点/天气状态行，这些由顶端状态面板显示；AI prompt 保留完整 scene + handoff 上下文。
- DM prompt 动态块在 session 日志前追加「# 当前 session」紧凑卡片（标题/摘要/XP 预算/已发 XP/关键事件索引/关键检定/关键敌人/fallback XP-DC-敌人模板/相关任务；事件每条约两行，事件索引单独限 30 条/4000 字符，整卡片 ≤80 行/6000 字符）、「# 队伍 XP」（每人 XP/下一级阈值/可升级）与「# 敌人」（关键敌人 + 已实例化敌人的 HP/AC/状态）。这些只进 DM prompt，不进玩家 prompt；关键事件是参考节拍，不是必做清单。玩家 prompt 绝不注入完整 sessionPlan、关键事件描述或敌人数值。
- XP 发放成功后，core 追加 `role:"system"` 的“Kael 获得 150 XP、…”玩家可见提示（`meta.xp:true`，`includeInHistory:false`），同时保留 `worldLog` 的 XP 审计条；不要把 XP 只写进世界日志。
- 关键事件的完整正文不进 session card：事件卡存放在 DM-only 的 `world/events/plan-<sessionId>--<eventId>.md`，session card 只列 id、label、kind、XP、发放状态、卡路径和 ≤120 字的触发摘要；卡缺失或已归档时省略路径。DM 用一次 `world_read` 即可读到触发、进展与结果，不需要再读 `adventure.md`。事件卡是 `sessionPlan` 的单向投影，编辑不回写计划或 `adventure.md`；DM1 的 World 索引/working set 在有当前计划时只排除 `world/events/plan-*` 计划事件卡，运行时 `world_event` 文件仍保留，DM2 保留全部事件。
- session card 的事件段与每张事件卡都必须保留“参考节拍，不是必做清单；按玩家行动决定是否发生；事件未发生不发放 XP”的警告，防止 DM 为了触发事件或发放 XP 强行推进剧情；事件跳过不阻塞 `advance_session`。
- 新写的 sessionPlan 中每个 session 必须有完整的 allback：xp 覆盖全部固定类别、dc 覆盖全部档位、enemy 覆盖 minion/standard/elite/boss；Scenario.validate 会拒绝缺项，不再依赖归一化默认值。无 sessionPlan 的旧存档仍可加载和游玩，但不能用于开始新战役。
- 关键检定与关键敌人只从当前 session 计划取数：`roll_check`（以及兼容旧调用的 `roll_dice`）的 `check_id`（`s1-insight` 或裸 id）/`dc_tier`/`dc` 三选一，前者查 `keyChecks` 并附带 DM-only 的成功/失败提示，后者查 `fallback.dc`，无 `sessionPlan` 时拒绝；预设 DC 不硬结算后果。`npc add` 的 `session_enemy_id` 精确复制 `keyEnemies` 的 statblock，`fallback_role` 要求 DM 提供实际 hp/ac/attacks（可选 cr/xp）并校验落在 `fallback.enemy[role]` 范围内；两者只创建实例，不自动开战也不发 XP，HP/AC/状态仍由 `npc` 工具追踪。

## 全局世界观（worldview）

- 来源：`library/worlds/<id>/worldview.md`，`world.json` 提供 id / name / license / attribution；默认 `duanji`（断脊大陆，原创），可选 `blackmarsh`（Blackmarsh 改编，CC BY 4.0）。
- 注入：DM1、DM2、剧本 agent（单次 + 多阶段）和百科 writer 的 system prompt，以 `# 全局世界观` 块出现。
- 选择：`DnD.Worldview` 解析 `game.worldviewId`；游戏设置页“全局世界观”下拉框会切换当前战役并作为新剧本/新战役的默认值。
- 优先级：剧本 / 当前战役设定 > worldSeed / 世界文件 / 已有百科 / 本回合叙事 > 世界观。世界观只补足未覆盖内容的风格与宏观锚点，不覆盖剧本事实。
- 许可：`duanji` 为原创；`blackmarsh` 改编自 Robert Conley 的 **Blackmarsh**（CC BY 4.0；已压缩、翻译并重组），不含 Forgotten Realms/Faerûn 等 WotC 非 SRD 设定。

## 百科全书（encyclopedia）

> **关联源码切片**：`web/js/core/46-encyclopedia.js`、`web/js/core/70-schema-core.js`、`web/js/app/89-encyclopedia.js`、`web/js/app/90-encyclopedia-archivist.js`；档案员/写入器 prompt 在 `prompts/encyclopedia-archivist.md` / `prompts/encyclopedia-writer.md`；测试见 `test/encyclopedia.test.mjs`、`test/app-helpers.test.mjs`。

- 数据在 `game.state.encyclopedia`：数组，每条含 `id`、`term`、`category`、`description`、`aliases`、`createdAt`、`updatedAt`、`threadId`（内部来源字段，可能为空）。类别固定为 地点 / 组织 / 宗教 / 习俗 / 历史 / 人物 / 事件 / 物品 / 其他；常见别名（如 城市→地点、公会→组织、npc→人物）在规范化时归一，未知值落到“其他”。上限 500 条，`term` 60 字符，`description` 1200 字符，最多 6 个别名、每个 60 字符；超限会截断或拒绝。
- 工具只有 `add` / `search` / `update` 三个动作。`add` 必须给 `term` 和 `description`，可选 `category`、`aliases`；`update` 用 `term`（也匹配别名）定位，至少改 `description` / `category` / `aliases` 之一，别名整体替换；`search` 用 `term` 作为关键词、`category` 过滤，省略关键词时列出最近词条。没有删除动作，内容变化用 `update`。
- 去重键是规范化后的概念名与别名：忽略大小写、空白和常见标点。`add` 命中已有词条时返回 `duplicate: true` 和现有条目，不重复写入；别名命中其他词条会拒绝。同一概念不要反复添加，优先复用已有条目。
- 只有 `add` 会在当前线发一张 `role:"encyclopedia"` 的“已添加条目”卡片（带 `entryId`、`term`、`category`，`includeInHistory:false`）；`update` 和 `search` 不发卡片。卡片通过 `threadId` 跟随当前分线，不是全桌广播。
- 百科只收公开、静态的世界知识：可以写公开传闻和玩家已能看到的异常，但不揭示秘密、幕后原因、真凶或未发现的线索；不记“剑、面包”这类常识。优先记录之后还会被提到的地区、组织、宗教、习俗、历史、人物、事件和物品。
- 条目 description 目标为 3–5 句、约 100–200 字，第三人称、书面、百科式；自动 writer 和手动 add 一致。地点等类别按系统 prompt 的角度选 3–4 个稳定方面（位置/自然/历史/人文/经济等）。资料不足时可以补充安全的公开背景细节（地理、气候、街景、日常风俗、普通人的印象），但不得编造关键事实，也不得与 worldSeed、已生成的世界文件、已有百科或本回合叙事冲突；人物和组织条目最多 3 句，只写资料明确给出的信息，资料不足时保持 2–3 句，不补年龄、外貌、习惯、动机或关系，不写推测性的内心想法或内部议程；1200 字符硬上限不变。
- 主 DM prompt 不再要求每回合自动 `encyclopedia add`，也不再为桌边/meta 的概念问题注入 lore hint；自动补条目由「百科档案员」在 DM 回合结束后异步完成。DM 仍可显式调用 `encyclopedia` 的 search/add/update（例如玩家直接要求补一条），meta / 桌边问答也保留这条知识写入例外；但正常叙事不依赖 DM 记忆或自觉。
- 词条不进入 DM/玩家 prompt，也不进入 `compactState` 或 `stateDigest` 状态摘要；DM 需要时用 `encyclopedia search` 检索。这样既控制上下文预算，也避免把未公开设定或秘密随 prompt 泄漏。数据随战役存档、备份和导入导出保存。
- 玩家入口是侧栏/输入区的“百科全书”按钮、添加卡片里的词条链接和词条弹窗；弹窗支持文本搜索、类别筛选和详情浏览，只读，不直接改状态。词条名、类别和别名必须转义；说明用 `DnD.renderMarkdown`（先转义再渲染）。UI action 只打开弹窗、切换筛选或显示详情，不自动发送消息。

### 百科档案员（archivist）

> 源码：`web/js/app/90-encyclopedia-archivist.js`；prompt 源文件 `prompts/encyclopedia-archivist.md`、`prompts/encyclopedia-writer.md`；core 契约、解析与过滤在 `web/js/core/46-encyclopedia.js`。修改 prompt 后跑 `node --test test/prompt-externalization.test.mjs`。

- **触发与去抖**：非 headless 的 DM 回合成功且未中止后，`30-turn.js` 读取本回合新增的 DM 叙事（`chatStart` 之后）交给 `queueEncyclopediaAuditForTurn`；少于 80 字不排队。每个分线（`threadId`，缺省 `main`）各自累计并 600ms 去抖，连续叙事合并为一次审计；缓冲最多 2000 字（保留末尾），档案员单次也最多读取 2000 字。触发时若桌面仍 `APP.busy`，先每 600ms 再等一次；超过 20 次后改为每 5 秒重试并继续保留缓冲，只记录一次警告，不丢弃叙事。切换战役会清掉该分线的缓冲。
- **档案员（term-only）**：用 DM 绑定配置（`reasoningEffort: low`、`maxTokens: 800`、`retries: 0`）调用 `ENCYCLOPEDIA_ARCHIVIST_PROMPT`，只读本回合叙事。它只输出概念名 JSON 数组（最多 10 个），不写类别、说明或剧情；坏 JSON 返回空数组。
- **系统过滤**：`prepareEncyclopediaArchivistCandidates` 去重、丢弃空名，并排除当前角色与 offstage 角色的 id/名字（已存在的人物不能变成百科概念）；每个候选先 `encyclopedia search` 取最多 3 条现有匹配，标记可能的重复/别名，最终最多保留 **10 个候选**。
- **写入器（writer）**：仍用 DM 绑定配置，最多 **5 轮**工具调用，其中最多 **2 轮**用于资料查询；查询结束后只写，要求同一轮批量调用 add/update，不要一条一条分轮写。上下文由 `buildEncyclopediaWriterContext` 精简组装：战役名/前提、剧本标题/摘要、DM 屏风（≤1200 字）与冒险（≤800 字）、世界状态/战役卡（≤1200 字）、世界简报（≤600 字）、候选与现有匹配、本回合叙事（≤2000 字）。
- **工具白名单**：只读世界工具 `world_lookup`、`world_read`（禁止 `mode:"full"`，`line_count` ≤80）、`world_search`（`limit` ≤5）、`get_state`（只允许 `world.*` / `flags.*` / `clocks.*`）和 `encyclopedia`（search/add/update）。研究结束后的写入强制 `toolChoice:"required"` 且只给 `encyclopedia` 的 add/update；写入轮不允许 search/world_*，同一轮可发多个 add/update。如果模型在写入轮只发了被拒绝的查询，系统会再给一次只写机会（最多 2 个写入轮，仍只允许 add/update）；仍然没有写的候选视为 writer 主动跳过。执行层最多成功新增 10 条，之后再 `add` 只返回工具错误，不落库（`update` 追加别名不计入）。
- **文本模式回退**：provider 为 text 模式或原生工具模式一次工具调用都没有时，回退到无工具的 JSON 写入（最多 10 条），逐条经 `encyclopediaWriterToolAllowed` 校验后调用 `encyclopedia add`；重复条目由 core 的 `duplicate` 处理拒绝。
- **失败处理**：整个审计是 best-effort 后台工作；任何异常只 `console.warn`，中止信号静默退出，不会让 DM 回合失败、不会自动重试，也不向玩家显示错误。审计完成后重绘并触发一次自动保存；没有写入时也可能触发一次保存（仅当游戏未切换）。
- **设置**：`encyclopediaArchivist` 默认开启（`00-base.js` 规范化为 `!== false`）；设置页“自动百科档案员（每回合一次小调用；有候选时加载精简剧本/世界上下文）”可关闭。关闭或 headless 回合不排队。
- **用量**：档案员与写入器的每次模型调用都记到 `game.usage.archivist`（`DnD.addApiUsage(game, 'archivist', ...)`），与 `dm` / `worldDm` / `player` 分开统计；旧存档没有该字段。
