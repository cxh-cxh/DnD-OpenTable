# `web/js/core` — 引擎切片

`web/js/core/` 是 DnD-Open 的 UI-free 引擎：骰子、campaign 状态、角色、背包、阅读、World FS、分线、任务、传讯、工具、prompt、Markdown 和存档。

67 个切片按文件名数字前缀排序，由 `tools/bundles.mjs` 的 `readSlices()` 直接 `join('')` 拼成一个完整 bundle。build、测试 harness 和 `tools/import-original.mjs` 都只通过这个入口读取 core，因此三者永远不会对切片顺序产生分歧。

架构总览和“改什么读哪里”见 [docs/ARCHITECTURE.md](../../../docs/ARCHITECTURE.md)。

## 切片表

| 切片 | 职责 |
|---|---|
| `00-base.js` | IIFE 开头、`VERSION`、跨切片常量（技能、语言、状态枚举等）；从内置规则包派生 5e 常量 |
| `01-rulesets.js` | `DnD.Ruleset` 注册表、默认规则包解析、兼容性判断与 prompt 钩子 |
| `02-checks.js` | 规则包检定内核：d20 vs DC、d100 roll-under、`resolveCheck`、`checkResultText` |
| `03-worldviews.js` | `DnD.Worldview` 世界包注册表、默认 `duanji`、`game.worldviewId` 解析与 prompt 钩子 |
| `05-utils.js` | 文本/对象/数组工具、任务/meta 工具、`isMetaQuestion` |
| `06-time-utils.js` | 时钟/世界时间格式化与换算 |
| `07-json-utils.js` | JSON 提取、修复、解析 |
| `08-library-store.js` | IndexedDB/localStorage 库存储工厂 |
| `09-library-engine.js` | 文件库/浏览器库状态机：初始化、迁移、只读回退、warning |
| `10-dice.js` | 骰子表达式解析、随机数、`rollOutcome` 成功/失败判定 |
| `11-progression.js` | XP 阈值/等级换算、`canLevelUp`、角色 `progression` 归一化、`basicProgression` 基础路线、生命骰查询 |
| `12-character.js` | 规则包属性/资源/技能规范化、5e 兼容同步、角色卡、派生值、伤害/治疗/XP |
| `13-inventory.js` | 物品规范化、背包增删改、装备字段/需求/效果、攻击档案、旧 `equipment` 迁移 |
| `14-reading.js` | 语言别名、书籍定义、阅读记录与进度规范化 |
| `15-memory-plan.js` | AI 记忆、计划、玩家 SAY/DO/INTENT 回复解析 |
| `16-survival.js` | 饱腹/精力状态、衰减、补充、阈值标签、wait 分段恢复/暂停、时间跳跃结算与 prompt/UI helper |
| `17-tool-survival.js` | `survival` 工具：list / adjust / set / rate |
| `18-travel.js` | journey 状态、路线进度、路点 notice、到达、时间跳跃结算与旧 travel wait 迁移 |
| `19-tool-travel.js` | `travel` 工具：start / status / stop / resume / cancel |
| `20-campaign-state.js` | 状态路径读写、campaign 创建/规范化、`game` 对象 |
| `21-session.js` | `sessionPlan` 节点查找、`advance_session`（归档当前 session 并推进到下一个预设节点）、新 session 紧凑卡片 |
| `30-worldfs-store.js` | World FS 规范化、建库、剧本种子、写入/归档/置顶/恢复 |
| `31-worldfs-query.js` | World FS 索引、lookup、search、read、可见性 |
| `32-world-log.js` | 聊天/roll 记录、session、世界日志、事件、简报、时间跳跃 |
| `33-round.js` | `thread.round` 回合状态、参与者过滤、宣言/引用/冲突、自动结算条件与摘要 |
| `34-thread.js` | 分线/等待规范化、目击过滤、主线识别与可见性 |
| `35-scheduler.js` | 多线循环、最早事件调度、唤醒、`finishCycle` |
| `36-thread-ops.js` | 主线重命名/校准、建线、移除、移动 |
| `37-contact-normalize.js` | 传讯通道与传讯记录的规范化 |
| `38-quest-merge.js` | 任务 `rootId` 分支、自动合并、跨线任务移动 |
| `39-contact.js` | 传讯投递、任务线快照、收件确认、非破坏性合并 |
| `40-tool-contact.js` | `toolContact` |
| `41-save.js` | 世界状态校验、备份/恢复、profile、导出/导入与密钥擦除 |
| `42-content.js` | 内容索引、读取、搜索、路径校验 |
| `43-round-battle.js` | 战斗 order 构建/复用、出场对账、`round join` 的位置与中途加入 |
| `44-xp-awards.js` | 回合结算时的 XP 校验/发放：事件、即兴、任务、手动奖励与领取记录 |
| `45-companion.js` | NPC 队友元数据、offstage 归档/恢复、轻量 NPC 镜像、`companion` 工具与 prompt 行 |
| `46-encyclopedia.js` | 战役百科词条、类别、检索、`encyclopedia` 工具与聊天卡片；档案员/写入器 prompt、回复解析、候选过滤与写入器精简上下文 |
| `50-tool-dispatch.js` | `executeTool` / `executeWorldTool`、角色查找、工具结果封装 |
| `51-tool-state.js` | 掷骰、状态、日志、`tick`、时间跳跃、session、备份工具 |
| `52-tool-quest.js` | 任务卡快照、阶段推进、`toolQuest` |
| `53-tool-npc.js` | `toolNpc` 与 NPC 世界文件双写 |
| `54-tool-thread.js` | `toolThread`（含 `thread merge`）、`toolClock` |
| `55-tool-character.js` | `toolCharacter` |
| `56-tool-inventory.js` | `toolInventory`、预设发放、背包变更提示气泡 |
| `57-book-reading.js` | 书籍状态、阅读检定/豁免、固定效果与发现结算 |
| `58-book-start.js` | `bookStart`：语言门槛、`thread wait`、共享进度 |
| `59-tool-book.js` | `toolBook` |
| `60-tool-memory-plan.js` | `toolMemory`、`toolPlan` |
| `61-tool-scene.js` | 内容工具、`set_scene`、`show_handout`、`narrate`、`round` |
| `62-tool-world.js` | DM2 世界工具：快照、时间、天气、NPC/clock/flag、事件、简报 |
| `63-tool-shop.js` | `shop` 工具、商店目录卡数据、AI/DM 历史压缩格式 |
| `70-schema-core.js` | `DM_TOOLS_CORE`：掷骰、状态、日志、tick、时间跳跃、session、备份 |
| `71-schema-social.js` | `DM_TOOLS_SOCIAL`：任务、NPC、分线、传讯、时钟、角色 |
| `72-schema-campaign.js` | `DM_TOOLS_CAMPAIGN`：背包、商店、书籍、记忆、计划 |
| `73-schema-scene.js` | `DM_TOOLS_SCENE`：内容检索、场景、手札、叙述、回合、AI 征询 |
| `74-schema-world.js` | `DM_TOOLS_WORLD`：World FS 索引、读取、写入、归档 |
| `75-schema-world-dm2.js` | `WORLD_TOOLS`：世界 DM 专用 schema（不拆分） |
| `76-schema-index.js` | `DM_TOOLS` 按 CORE → SOCIAL → CAMPAIGN → SCENE → WORLD 合并 |
| `80-protocols.js` | `DM_PROTOCOL`（内置规则包的 `prompts.dm`）、文本工具协议、DM/世界工具目录 |
| `81-content-brief.js` | Markdown 章节切分、场景关键词、按需内容简报 |
| `82-prompt-world.js` | `WORLD_DM_PROTOCOL`（`prompts/world-dm-protocol.md`）、世界 DM prompt、时间跳跃消息 |
| `83-prompt-dm.js` | `partyPromptTable`、分线/阅读/世界文本、`enemyPromptLines`、当前 session 卡片、`partyXpPromptLines`、`buildDMSystemPrompt` |
| `84-prompt-player.js` | `buildPlayerSystemPrompt`、公开事件、心跳消息 |
| `85-prompt-history.js` | `buildDMHistory` |
| `86-turn-hints.js` | DM 回合隐藏提示：AI 直接点名、知识隔离、meta 锁、分线隔离、传讯/任务确认与 `buildTurnHints` 组装 |
| `90-markdown.js` | 安全 Markdown：先转义，再渲染受支持语法 |
| `99-exports.js` | `DnD` 导出表与 IIFE 收尾 |

`80` 的 DM 协议正文在 `library/rulesets/<id>/prompts/dm.md`，由 `tools/rulesets.mjs` 注入 `__BUILTIN_RULESETS__`；`82` 的世界 DM 协议仍在 `prompts/world-dm-protocol.md`，由 `tools/prompts.mjs` 注入。不要直接改 slice 里的占位符。编辑规则见 `prompts/README.md`。

## 共享 IIFE 与顶层初始化规则

- `00-base.js` 第一行是 `(function (global) {`；`99-exports.js` 最后是 `})(typeof globalThis !== 'undefined' ? globalThis : this);`。
- 中间切片都在同一个函数作用域内，直接互相引用顶层函数和常量；**不要再包一层 IIFE**，也不要使用 `import` / `export`。
- 所有切片必须以换行结尾；`readSlices()` 不插入分隔符，缺换行会让相邻语句粘连。
- 顶层 `const` / `let` 必须是字面量，或只依赖同一/更早切片里已经初始化的常量。不要写依赖运行时状态的顶层初始化（读 `document`、读存档、调用工具、生成随机数）。
- 顶层声明名必须唯一。`test/structure.test.mjs` 和 `test/fixtures/core-declarations.json` 会检查声明集合没有丢失；`tools/check-bundles.mjs` 会检查重复顶层函数名和拼接语法（重复的顶层 `const` / `let` 由语法检查捕获；重复的顶层 `var` 是合法语法，**不做**重复检查，所以切片里不要用顶层 `var`）。
- 文件名必须匹配 `^\d{2}-[a-z0-9-]+\.js$`。单切片超过 **600 行**警告，超过 **1,200 行**失败。

## 如何新增切片

1. 选一个数字前缀，让它排在所有依赖之后（例如新的工具实现放在 `62` 之后、schema 之前）。
2. 创建 `NN-name.js`，只写函数/常量；缩进保持 2 空格，末尾留换行。
3. 在本文切片表加一行说明。
4. 跑：

```powershell
node tools/check-bundles.mjs
node tools/check-docs.mjs
node --test
```

## 如何新增工具

1. 在对应的 `5x-tool-*.js` 实现 `toolXxx(game, args, ctx)`，成功/失败统一用 `toolResult` / `toolError`。
2. 在 `50-tool-dispatch.js` 的 `executeTool`（桌面 DM）或 `executeWorldTool`（DM2）里加精确分支。工具名必须完全匹配 schema。
3. 在 `70`–`74` 中选正确的域加 schema；`76-schema-index.js` 负责保持 `DM_TOOLS` 顺序。
4. 补 `test/core/*.test.mjs` 行为测试；schema 顺序变化时同步 `test/schema.test.mjs`。
5. 跑 `node tools/check-bundles.mjs`、`node build.mjs`、`node --test`。

## 如何新增/修改 schema

- 只改 `70`–`75` 中对应的域数组，保持每个工具对象逐字稳定；不要把一个域的工具复制到另一个域。
- `76-schema-index.js` 的展开顺序是 `CORE, SOCIAL, CAMPAIGN, SCENE, WORLD`，改变顺序会改变模型看到的工具顺序。
- `WORLD_TOOLS` 始终留在 `75-schema-world-dm2.js`。
- `test/schema.test.mjs` 逐字断言工具名顺序；新增工具时更新该测试。

## 测试加载方式

测试不直接 `require` 单个切片：

```js
import { loadCore } from '../../test/helpers/core-harness.mjs';
const { DnD } = loadCore();
```

`loadCore()` 通过 `tools/bundles.mjs` 读取完整 core bundle，放进 `node:vm` 执行。因此任何顶层初始化错误、重复声明或顺序问题都会在测试启动时暴露。需要额外注入 `fetch` / storage mock 时用 `createCoreSandbox(extra)`。
