# 架构地图

> 面向 coding agent 的源码地图。先读这一页，再按“改什么读哪里”打开对应切片。
> 开发协议见 [AGENTS.md](../AGENTS.md)；切片细节见 [core/README.md](../web/js/core/README.md) 和 [app/README.md](../web/js/app/README.md)。

## 1. 三层架构

| 层 | 职责 | 主要源码 |
|---|---|---|
| **系统层** | 硬规则：骰子、状态转换、时间与进度、资源消耗、存档规范化、信息隔离、阅读/任务/传讯结算。系统不解析自然语言。 | `web/js/core/` |
| **DM 层** | 唯一桥梁：理解自由输入、判断可行性、决定谁参与、把决定翻译成工具调用并叙述后果。 | core 的 prompt/提示切片（含 `86-turn-hints.js`） + `web/js/app/30-turn.js`、`32-world-turn.js` |
| **玩家/AI 层** | 只表达意图（SAY / DO / INTENT），不接触系统工具。 | `web/js/app/33-party-turn.js`、core 的 `84-prompt-player.js` |

核心原则：**系统保证规则一致，DM 保证世界灵活，玩家只负责想做什么。**
UI 只展示和预填，不是状态入口；所有持久变更必须经过 DM 工具调用。

三级开局：剧本（`web/js/scenario.js`）→ 角色（`web/js/character.js`）→ 开始新战役 / 适配（`web/js/adapt.js`）。新战役只有这一条入口。
API 供应商/密钥/绑定在 `web/js/config.js`，请求适配器在 `web/js/api.js`。

### 角色/剧本库的存储模式

- **server 模式**（`DnD.ApiConfig.info().mode === 'server'` 且存在 `DnD.FileLibrary`）：`library/characters/<id>.json`、`library/scenarios/<id>/` 与 `saves/<path>/` 是唯一真相；剧本是目录包（`scenario.json` + `dm/`/`players/`），存档是 `save.json` + `scenario/`。保存/删除直接读写文件；外部改文件后由「刷新文件库」/「刷新本地存档」重新读取；首次运行把旧 IndexedDB 条目迁移进文件，成功后写 `.initialized`。
- **浏览器模式**（直接打开 `dist/index.html` 或普通静态托管）：继续用 IndexedDB（localStorage 兜底），文件库适配器不参与；构建不再嵌入样例剧本，剧本库初始为空。真实目录包只在 server 模式生效。
- 启动顺序：`99-boot.js` 先 `await DnD.ApiConfig.init()` 判断模式，再并行初始化 `Store`、`DnD.Scenario`、`DnD.Character`。`library-files.js` 必须在 `config.js` 之后、`scenario.js` / `character.js` 之前加载。
- 文件 API 不可用时库进入**只读文件模式**（`storage: 'files (unavailable)'`），不回退写 IndexedDB，避免用户误以为已保存；修复后 `reload()` 恢复。

```text
server:    库 UI → Scenario/Character.save → DnD.FileLibrary.put
           → PUT /api/library/:kind/:id → tools/library-http.mjs
           → tools/library-store.mjs → library/characters/<id>.json
                                      或 library/scenarios/<id>/ + dm/players

browser:   库 UI → Scenario/Character.save → IndexedDB (localStorage fallback)
```

文件格式、迁移标记、删除语义、安全边界和测试要求见 [`docs/rules/library-files.md`](rules/library-files.md)。

### 存档的存储模式

- **server 模式**：`saves/<path>/save.json` + `saves/<path>/scenario/` 是唯一真相，存档身份是相对目录路径（不是 `game.id`；同一 id 可存在于多个目录）。自动保存/手动保存走 `saveGameNow` → `Store.put` → `DnD.SaveFiles` → `/api/saves`；首次启动把旧 IndexedDB 战役按 `game.id` 迁移进文件，全部成功后写 `saves/.initialized`。
- **浏览器模式**：继续 IndexedDB（localStorage 兜底），`SaveFiles` 不参与。
- 文件 API 网络/`403`/`5xx` 失败时会话内回退 IndexedDB 并显示警告；`400`/`413`/`415`/`422` 是硬错误，不回退。回退记录会在下一次 file 模式列表里作为 `idb:<id>` 恢复条目出现，保存后转为新的顶层目录。刷新/删除、`meta.savePath` 和自动保存扩展点见 [`docs/rules/save-files.md`](rules/save-files.md)。

```text
server:   saveGameNow → Store.put → DnD.SaveFiles.put
          → PUT /api/saves/item?path=<相对目录> → tools/save-http.mjs
          → tools/save-store.mjs → saves/<相对目录>/save.json + scenario/

browser:  saveGameNow → Store.put → IndexedDB (localStorage fallback)
```

## 2. 源码树

```text
DnD-Open/
├─ web/
│  ├─ index.html                 # 模板；__APP_CSS__ / __CORE_JS__ 占位符由 build 替换
│  ├─ css/app.css                # 全部样式
│  └─ js/
│     ├─ core/                   # 67 个有序切片，共享一个 IIFE
│     │  ├─ 00-base.js           # IIFE 开头、VERSION、跨切片常量
│     │  ├─ 01-rulesets.js       # 内置规则包注册表
│     │  ├─ 02-checks.js         # 规则包检定解析
│     │  ├─ 03-worldviews.js     # 内置世界包注册表与 game.worldviewId 解析
│     │  ├─ 05-utils.js          # 文本/对象/任务工具、meta 问题检测
│     │  ├─ 06-time-utils.js     # 时钟/世界时间格式化与换算
│     │  ├─ 07-json-utils.js     # JSON 提取、修复、解析
│     │  ├─ 08-library-store.js  # IndexedDB/localStorage 库存储工厂
│     │  ├─ 09-library-engine.js # 文件库/浏览器库状态机、迁移、只读回退
│     │  ├─ 10-dice.js           # 骰子解析、随机、结果判定
│     │  ├─ 11-progression.js    # XP 阈值、等级、progression 归一化与基础升级路线
│     │  ├─ 12-character.js      # 属性、角色卡、派生值、伤害/治疗/XP
│     │  ├─ 13-inventory.js      # 物品、背包、装备同步
│     │  ├─ 14-reading.js        # 语言、书籍、阅读记录
│     │  ├─ 15-memory-plan.js    # AI 记忆、计划、玩家回复解析
│     │  ├─ 16-survival.js       # 饱腹/精力状态、衰减、补充、阈值与提示
│     │  ├─ 17-tool-survival.js  # survival 工具（list/adjust/set/rate）
│     │  ├─ 18-travel.js         # journey、路线进度、路点、到达、旧 wait 迁移
│     │  ├─ 19-tool-travel.js    # travel 工具
│     │  ├─ 20-campaign-state.js # 状态路径、campaign、game
│     │  ├─ 21-session.js        # sessionPlan 节点、advance_session、session 卡片
│     │  ├─ 30-worldfs-store.js  # World FS 存储与写入
│     │  ├─ 31-worldfs-query.js  # World FS 索引/搜索/读取
│     │  ├─ 32-world-log.js      # 聊天、session、世界日志、事件、简报
│     │  ├─ 33-round.js          # 回合状态、参与者、宣言/引用/冲突
│     │  ├─ 34-thread.js         # 分线/等待规范化、可见性、主线识别
│     │  ├─ 35-scheduler.js      # 多线循环与最早事件调度
│     │  ├─ 36-thread-ops.js     # 建线、移动、主线重命名
│     │  ├─ 37-contact-normalize.js
│     │  ├─ 38-quest-merge.js    # 任务分支与自动合并
│     │  ├─ 39-contact.js        # 传讯投递、快照、确认、合并
│     │  ├─ 40-tool-contact.js   # toolContact
│     │  ├─ 41-save.js           # 校验、备份/恢复、导出/导入
│     │  ├─ 42-content.js        # 内容索引/读取/搜索/路径校验
│     │  ├─ 43-round-battle.js   # 战斗 order、出场对账、round join
│     │  ├─ 44-xp-awards.js      # 回合结算 XP：事件/即兴/任务/手动与领取记录
│     │  ├─ 45-companion.js      # NPC 队友元数据、offstage 归档/恢复、轻量 NPC 镜像、`companion` 工具
│     │  ├─ 46-encyclopedia.js   # 战役百科词条、类别、检索、`encyclopedia` 工具与聊天卡片；档案员/写入器 prompt、回复解析、候选过滤与精简上下文
│     │  ├─ 50-tool-dispatch.js  # executeTool / executeWorldTool
│     │  ├─ 51-tool-state.js     # 掷骰、状态、tick、session、备份工具
│     │  ├─ 52-tool-quest.js     # toolQuest 与任务卡
│     │  ├─ 53-tool-npc.js       # toolNpc 与世界文件双写
│     │  ├─ 54-tool-thread.js    # toolThread（含 merge）、toolClock
│     │  ├─ 55-tool-character.js # toolCharacter
│     │  ├─ 56-tool-inventory.js # toolInventory 与背包提示
│     │  ├─ 57-book-reading.js   # 书籍状态、检定/豁免、阅读结算
│     │  ├─ 58-book-start.js     # bookStart
│     │  ├─ 59-tool-book.js      # toolBook
│     │  ├─ 60-tool-memory-plan.js
│     │  ├─ 61-tool-scene.js     # 场景、narrate、round
│     │  ├─ 62-tool-world.js     # DM2 世界工具
│     │  ├─ 63-tool-shop.js      # shop 商店目录卡与历史格式
│     │  ├─ 70-schema-core.js    # DM_TOOLS_CORE
│     │  ├─ 71-schema-social.js  # DM_TOOLS_SOCIAL
│     │  ├─ 72-schema-campaign.js
│     │  ├─ 73-schema-scene.js
│     │  ├─ 74-schema-world.js
│     │  ├─ 75-schema-world-dm2.js # WORLD_TOOLS
│     │  ├─ 76-schema-index.js   # DM_TOOLS 合并索引
│     │  ├─ 80-protocols.js      # DM / 文本协议、DM/世界工具目录
│     │  ├─ 81-content-brief.js  # 章节切分与按需内容简报
│     │  ├─ 82-prompt-world.js   # WORLD_DM_PROTOCOL、世界 DM prompt
│     │  ├─ 83-prompt-dm.js      # buildDMSystemPrompt
│     │  ├─ 84-prompt-player.js  # 玩家 prompt 与公开事件
│     │  ├─ 85-prompt-history.js # buildDMHistory
│     │  ├─ 86-turn-hints.js     # DM 回合隐藏提示与 buildTurnHints
│     │  ├─ 90-markdown.js       # 安全 Markdown
│     │  └─ 99-exports.js        # DnD 导出表与 IIFE 收尾
│     ├─ app/                    # 32 个 UI 切片，共享另一个 IIFE
│     │  ├─ 00-base.js … 99-boot.js
│     │  ├─ 41-scenario-workflow.js       # 分阶段创作的屏幕外壳、阶段 1 和运行循环
│     │  ├─ 42-scenario-workflow-stages.js # 阶段 2–4 预览、自动推进和需重做
│     │  ├─ 43-scenario-workflow-review.js # 阶段 5 摘要、全稿修订与保存/导出
│     │  ├─ 89-encyclopedia.js            # 百科弹窗、搜索/类别筛选、详情与添加卡片
│     │  └─ 90-encyclopedia-archivist.js  # 自动百科档案员：回合后去抖审计、候选过滤、写入器、用量
│     ├─ api.js                  # OpenAI-compatible / Anthropic 适配器
│     ├─ character.js            # 角色卡 schema、角色库、角色专家；server 模式走文件
│     ├─ config.js               # 供应商模板、密钥库、绑定解析
│     ├─ http-client.js          # 共享浏览器 JSON 请求客户端：超时/错误映射
│     ├─ library-files.js        # server 模式文件库适配器（/api/library/:kind）
│     ├─ save-files.js           # server 模式存档适配器（/api/saves）
│     ├─ save-store.js           # Store：IndexedDB/file/迁移/回退/订阅
│     ├─ scenario.js             # 剧本包 schema、剧本库、剧本专家；server 模式走文件
│     ├─ scenario/
│     │  └─ workflow.js          # 分阶段草稿、阶段校验/合并、摘要与 agent 工具
│     └─ adapt.js                # 开始新战役 / 适配专家
├─ prompts/                      # 构建期注入 core 的通用协议 prompt 文本
├─ library/rulesets/             # 内置规则包：ruleset.json + prompts/*.md
├─ library/worlds/               # 内置世界包：world.json + worldview.md（默认 duanji，可选 blackmarsh）
├─ test/
│  ├─ core/                      # 14 个按域拆分的 core 测试
│  ├─ helpers/                   # core harness、共享 fixture、action 归属
│  └─ *.test.mjs                 # bundles/structure/schema/action/API/剧本/角色…
├─ tools/
│  ├─ bundles.mjs                # 唯一切片拼接入口
│  ├─ prompts.mjs                # 读取 prompts/*.md，注入 core 的 __PROMPT_*__ 占位符
│  ├─ rulesets.mjs               # 读取 library/rulesets/*，注入 __BUILTIN_RULESETS__
│  ├─ worlds.mjs                 # 读取 library/worlds/*，注入 __BUILTIN_WORLDS__
│  ├─ web-modules.mjs            # 顶层模块 manifest：文件、占位符、契约、依赖
│  ├─ check-bundles.mjs          # 命名、行数、换行、重复函数名、语法检查
│  ├─ check-docs.mjs             # 文档路径、链接、core 切片表检查
│  ├─ sync.mjs                   # 上游内容镜像
│  ├─ library-store.mjs          # 文件库存储：id/路径/大小/标记
│  ├─ library-http.mjs           # /api/library 路由、body 上限、错误映射
│  ├─ save-store.mjs             # 存档存储：相对路径沙箱/原子写/上限/标记
│  ├─ save-http.mjs              # /api/saves 路由、body 上限、错误映射
│  ├─ convert-save.mjs           # web 存档 → 原版目录
│  ├─ import-original.mjs        # 原版目录 → 完整存档
│  └─ mock-server.mjs            # 端到端 Mock API
├─ library/                      # 内置规则包 + server 模式用户数据（characters/、scenarios/<id>/）
├─ saves/                        # server 模式用户存档（gitignored；<path>/save.json + <path>/scenario/）
├─ config/                       # providers.json（gitignored）
├─ build.mjs                     # → dist/index.html
└─ server.mjs                    # 静态服务 + /api/*
```

`web/js/*.js` 的加载顺序与 `DnD.*` 契约由 `tools/web-modules.mjs` 和 `test/web-modules.test.mjs` 守卫；新增顶层模块只改 manifest。

## 3. 切片与共享 IIFE 规则

### core

- `00-base.js` 打开 `(function (global) {`；`99-exports.js` 用 `})(typeof globalThis !== 'undefined' ? globalThis : this);` 收尾。
- 中间 64 个切片都**在同一个函数作用域里**，彼此直接引用顶层函数和常量。不要再包一层 IIFE，也不要加 `import` / `export`。
- 文件顺序由数字前缀决定，`tools/bundles.mjs` 用 `readSlices()` 排序后 `join('')` 拼接，不插分隔符。
- 每个切片必须以换行结尾，否则两个切片会粘连。
- 顶层 `const` / `let` 必须是字面量，或只依赖同一/更早切片已经初始化的常量。不要写依赖运行时状态的顶层初始化（例如读 `document`、读存档、调用工具）。
- 切片名必须匹配 `^\d{2}-[a-z0-9-]+\.js$`。单切片超过 600 行给出警告，超过 1,200 行检查失败。

### app

- `00-base.js` 打开 `(function () {`；`99-boot.js` 关闭 `})();`。
- 中间切片同样共享作用域；新增分片用数字前缀控制顺序，禁止自带 IIFE。
- `20-actions.js` 保留 action 路由 `handleAction`、`GENERIC_ACTIONS` / `handleGenericAction`、静态绑定 `bindStatic`、发送与开局（`sendHumanMessage` / `kickoff`）、composer 渲染/自动增高和 `stopGeneration`；每个功能文件导出自己的 `const <FEATURE>_ACTIONS = new Set([...]);` 与 `handle<Feature>Action`。

## 4. 改什么 → 读哪里

| 要改的东西 | 先读 | 测试 |
|---|---|---|
| 骰子表达式、优势/劣势、成功判定 | `web/js/core/10-dice.js`、`web/js/core/51-tool-state.js` | `test/core/dice.test.mjs`、`test/core/state-tools.test.mjs` |
| 角色属性、派生值、HP/治疗/XP | `web/js/core/12-character.js`、`web/js/core/55-tool-character.js` | `test/core/character-inventory.test.mjs` |
| NPC 队友、offstage 归档、轻量 NPC 镜像 | `web/js/core/45-companion.js`、`41-save.js`、`83-prompt-dm.js` | `test/companions.test.mjs` |
| 百科词条、`encyclopedia`、去重检索 | `web/js/core/46-encyclopedia.js`、`web/js/core/70-schema-core.js`、`web/js/app/89-encyclopedia.js` | `test/encyclopedia.test.mjs` |
| 自动百科档案员、候选过滤、写入器上下文 | `web/js/app/90-encyclopedia-archivist.js`、`web/js/core/46-encyclopedia.js` | `test/app-helpers.test.mjs`、`test/encyclopedia.test.mjs` |
| 背包、装备、物品提示、信息物品追加 | `web/js/core/13-inventory.js`、`web/js/core/56-tool-inventory.js` | `test/core/character-inventory.test.mjs` |
| 商店目录卡、`shop` 工具、AI/DM 历史格式 | `web/js/core/63-tool-shop.js`、`web/js/app/11-shop-render.js`、`web/js/core/84-prompt-player.js`、`web/js/core/85-prompt-history.js` | `test/core/state-tools.test.mjs`、`test/chat-history.test.mjs` |
| 阅读、语言门槛、阅读结算、书籍工具 | `web/js/core/14-reading.js`、`57-book-reading.js`、`58-book-start.js`、`59-tool-book.js` | `test/reading.test.mjs` |
| AI 记忆、计划、SAY/DO/INTENT 解析 | `web/js/core/15-memory-plan.js`、`60-tool-memory-plan.js` | `test/core/prompts.test.mjs` |
| campaign 结构、状态路径、旧存档迁移 | `web/js/core/20-campaign-state.js`、`41-save.js` | `test/core/state-tools.test.mjs`、`test/core/markdown-export.test.mjs` |
| World FS 文件、索引、种子、归档 | `web/js/core/30-worldfs-store.js`、`31-worldfs-query.js` | `test/worldfs.test.mjs` |
| 世界日志、事件、简报、时间跳跃 | `web/js/core/32-world-log.js`、`62-tool-world.js` | `test/core/world.test.mjs` |
| 分线、等待、主线识别、调度循环 | `web/js/core/34-thread.js`、`35-scheduler.js`、`36-thread-ops.js`、`54-tool-thread.js` | `test/core/threads.test.mjs`、`test/core/scheduler-wait.test.mjs` |
| 任务阶段、任务卡、分支合并 | `web/js/core/38-quest-merge.js`、`52-tool-quest.js` | `test/core/quests.test.mjs` |
| 跨线传讯、任务快照、传讯确认 | `web/js/core/37-contact-normalize.js`、`39-contact.js`、`40-tool-contact.js` | `test/core/contact.test.mjs` |
| 工具分派、工具结果封装 | `web/js/core/50-tool-dispatch.js` | `test/core/state-tools.test.mjs` |
| 场景、narrate、round、回合隐藏提示 | `web/js/core/61-tool-scene.js`、`web/js/core/86-turn-hints.js`、`web/js/app/30-turn.js`、`web/js/app/31-round.js`、`web/js/app/36-battle-round.js` | `test/core/prompts.test.mjs`、`test/core/turn-hints.test.mjs`、`test/app-helpers.test.mjs` |
| 新增/修改工具 schema | `web/js/core/70-schema-core.js` … `76-schema-index.js` | `test/schema.test.mjs` |
| DM 协议、工具目录、缓存标记 | `web/js/core/80-protocols.js`、`83-prompt-dm.js` | `test/core/prompts.test.mjs` |
| 按需内容检索、内容预算 | `web/js/core/81-content-brief.js`、`83-prompt-dm.js` | `test/core/prompts.test.mjs` |
| 世界 DM（DM2）prompt/行为 | `web/js/core/82-prompt-world.js`、`62-tool-world.js`、`web/js/app/32-world-turn.js` | `test/core/world.test.mjs` |
| 剧本玩家身份、AI 玩家 prompt 与信息隔离 | `web/js/core/83-prompt-dm.js`、`84-prompt-player.js`、`web/js/scenario.js`、`web/js/app/33-party-turn.js` | `test/core/prompts.test.mjs`、`test/scenario.test.mjs` |
| DM 历史裁剪 | `web/js/core/85-prompt-history.js` | `test/core/prompts.test.mjs` |
| Markdown 渲染/XSS | `web/js/core/90-markdown.js` | `test/core/markdown-export.test.mjs` |
| `DnD.*` 导出 API | `web/js/core/99-exports.js` | `test/structure.test.mjs` |
| UI action 路由与归属 | `web/js/app/20-actions.js`、对应 `web/js/app/*-actions.js` | `test/action-ownership.test.mjs` |
| DM 回合、AI 调用、上下文预算、隐藏提示组装 | `web/js/app/30-turn.js`、`web/js/core/86-turn-hints.js` | `test/core/prompts.test.mjs`、`test/core/turn-hints.test.mjs` |
| 剧本库/剧本专家 | `web/js/app/40-scenario.js`、`41-scenario-workflow.js`、`42-scenario-workflow-stages.js`、`43-scenario-workflow-review.js`、`web/js/scenario.js`、`web/js/scenario/workflow.js` | `test/scenario.test.mjs`、`test/scenario-workflow.test.mjs` |
| 角色库/角色表单/角色工坊 | `web/js/app/50-character-library.js`、`52-character-form.js`、`54-character-wizard.js`、`55-character-actions.js`、`web/js/character.js` | `test/character.test.mjs` |
| 文件库、迁移标记、只读回退、`/api/library` | `web/js/core/09-library-engine.js`、`web/js/library-files.js`、`web/js/scenario.js`、`web/js/character.js`、`tools/library-store.mjs`、`tools/library-http.mjs`、`server.mjs` | `test/core/library-engine.test.mjs`、`test/library-store.test.mjs`、`test/library-http.test.mjs`、`test/library-files.test.mjs` |
| 本地存档文件、path 身份、迁移、回退恢复、自动保存接口 | `web/js/save-store.js`、`web/js/save-files.js`、`tools/save-store.mjs`、`tools/save-http.mjs`、`web/js/app/00-base.js`、`web/js/app/35-save.js`、`web/js/core/41-save.js` | `test/save-store.test.mjs`、`test/save-http.test.mjs`、`test/save-files.test.mjs`、`test/save-store-client.test.mjs`、`test/core/save-files.test.mjs` |
| 开始新战役（开局适配） | `web/js/app/60-adapt.js`、`web/js/adapt.js` | `test/adapt.test.mjs` |
| API 配置与绑定 | `web/js/app/70-api.js`、`web/js/config.js`、`web/js/api.js` | `test/api.test.mjs`、`test/config.test.mjs` |
| 角色卡/背包界面 | `web/js/app/82-sheet.js`、`83-item-icons.js` | 手动冒烟 |
| 存档/备份/导出界面 | `web/js/app/35-save.js`、`86-new-game-import.js`、`web/js/core/41-save.js` | `test/core/markdown-export.test.mjs` |
| 内容、日志、任务、NPC、世界面板 | `web/js/app/88-content.js` | 手动冒烟 |

## 5. 新增代码放在哪

### 新增 core 切片

1. 选一个数字前缀，让它在依赖的常量/函数之后；文件名匹配 `^\d{2}-[a-z0-9-]+\.js$`。
2. 只写函数、常量或对象；不要包 IIFE，不要引入模块语法。
3. 在 `web/js/core/README.md` 的切片表里加一行。
4. 跑 `node tools/check-bundles.mjs`、`node tools/check-docs.mjs`、`node --test`。

### 新增 DM 工具

1. 在 `web/js/core/5x-tool-*.js` 实现 `toolXxx`，通过 `toolResult` / `toolError` 返回。
2. 在 `web/js/core/50-tool-dispatch.js` 的 `executeTool` 里加精确名字分支；World DM 工具加到 `executeWorldTool`。
3. 把 schema 加到对应域文件（`70`–`74`），保持 `DM_TOOLS` 现有顺序；需要改顺序时同步 `test/schema.test.mjs`。
4. 在 `test/core/*.test.mjs` 补行为测试，并跑 `node tools/check-bundles.mjs`。

### 新增 UI action

1. 在对应功能切片的 `const <FEATURE>_ACTIONS = new Set([...]);` 里登记 action。
2. 在同一个 `handle<Feature>Action` 里加 `case`，只做 UI 展示或 `prefillComposer`，不直接改游戏状态。
3. 更新 `test/helpers/action-names.mjs` 和 `test/action-ownership.test.mjs` 的归属断言。

## 6. 构建、测试、检查

```powershell
npm test                          # node --test：全部单元/结构测试
node --test test/prompt-externalization.test.mjs  # prompt 注入与稳定前缀 hash
node build.mjs                    # 生成 dist/index.html
node tools/check-bundles.mjs      # 切片命名、行数、换行、重复函数名、拼接语法
node tools/check-docs.mjs         # 文档旧路径、坏链接、core 切片表
node server.mjs --open            # 本地服务并打开浏览器
node tools/mock-server.mjs 8899   # 可选：端到端 Mock API
```

`tools/bundles.mjs` 是 build、测试 harness 和 `tools/import-original.mjs` 的唯一拼接入口；不要绕过它直接读单个切片来模拟 core/app。`readCore()` 会先调用 `tools/rulesets.mjs` 注入 `library/rulesets/*`，调用 `tools/worlds.mjs` 注入 `library/worlds/*`，再调用 `tools/prompts.mjs` 注入 `prompts/*.md`，因此 build 和 `loadCore()` 共享同一份规则包、世界包与 prompt 文本。

测试加载 core 用 `test/helpers/core-harness.mjs` 的 `loadCore()` / `createCoreSandbox()`；它们会把完整 bundle 放进 `node:vm`，因此顶层初始化错误会在测试时暴露。

文档检查覆盖所有当前开发者文档：仓库根目录的 `*.md`（`CHANGELOG.md` 除外）、`docs/*.md`、`docs/rules/*.md` 和两个切片 README；`CHANGELOG.md` 是历史记录，不参与旧路径检查。
