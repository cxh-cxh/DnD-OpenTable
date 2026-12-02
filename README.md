# DnD Open Table

**一个自带 AI 的浏览器 D&D 5e 跑团桌。**  
规则、骰子、角色卡、背包、存档和 AI 队友全部在浏览器里运行；剧本专家、角色专家、适配专家、DM、玩家默认和每个 AI 角色都可以自由绑定不同供应商与模型。没有 coding harness，没有第三方依赖；核心是单文件 HTML，另带一个可选的零依赖本地服务，用来把 API 密钥留在磁盘上、并启用本地文件库与文件存档。

> 这是 `DnD/` 原版工程的**独立开源副本**。原版继续作为内容与规则的上游；本目录只读上游，通过同步脚本镜像规则、冒险与示例存档。

---

## 快速开始

### 方式 A：本地服务器（推荐）

需要 **Node.js 18+**（无 npm 依赖）。

```powershell
cd DnD-Open
npm start
```

打开 <http://127.0.0.1:8787/>。服务器会：

- 提供单文件应用 `dist/index.html`
- 提供 `/api/config`、`/api/chat`、`/api/models`：密钥只保存在本机 `config/providers.json`，浏览器只拿到脱敏信息
- 提供本地文件库与存档：`/api/library`、`/api/saves`（只接受本机请求）
- 保留 `/api/proxy`，用于浏览器模式下不支持 CORS 的 API
- 默认只绑定 `127.0.0.1`；配置和聊天接口只接受本机、同源请求

也可以用：

```powershell
node build.mjs      # 重新生成 dist/index.html
node server.mjs     # 只启动服务器
npm test            # 运行核心测试
```

### 方式 B：直接打开 HTML

```powershell
node build.mjs
start dist/index.html
```

`dist/index.html` 是自包含文件，可以放到任何静态网站。直接以 `file://` 打开时，应用进入**浏览器模式**：API 请求必须由服务商允许浏览器 CORS，密钥保存在浏览器独立的 localStorage 键里。

---

## 配置 API

API 配置是**独立页面**，从顶栏 🔌、开始页或「设置 → API 配置」进入。它和战役设置、角色设置分开，供应商与角色只通过 `providerId + model` 绑定。

### 两种模式

| 模式 | 何时使用 | 密钥位置 | 浏览器能看到密钥吗 |
|---|---|---|---|
| **本地服务模式**（推荐） | `npm start` 后从 `http://127.0.0.1:8787/` 打开 | 本机 `config/providers.json`（已 gitignore） | 不能。浏览器只收到 `hasKey` 等脱敏字段；请求由 server 附加密钥。 |
| **浏览器模式** | 直接打开 HTML，或放在普通静态主机 | 浏览器 localStorage `dnd-open.providers.v1` | 页面脚本能读取，但不会进入提示词、战役、日志或导出。 |

应用启动时会自动检测 `/api/health`。检测到本地服务就使用服务端配置；否则使用浏览器密钥库。本地服务模式第一次保存供应商时会创建 `config/providers.json`（权限 0600，已 gitignore）。

### 供应商与模板

在 API 配置页可以添加任意多个供应商。内置模板会填好协议、Base URL 和常见模型名（仍可修改）：

- 国际：OpenAI、Anthropic、Google Gemini、Groq、xAI、Mistral、Cerebras
- 中国：DeepSeek、Moonshot Kimi、智谱 GLM、通义千问、SiliconFlow
- 聚合：OpenRouter、Together AI、Fireworks
- 本地：Mock API（`npm run mock`，无需真实 key）、Ollama、LM Studio、vLLM
- 自定义：任意 OpenAI-compatible / Anthropic-compatible 端点

每个供应商支持：

- 名称、协议（OpenAI `/chat/completions` 或 Anthropic `/v1/messages`）
- Base URL、API Key、额外请求头、超时
- 模型列表（下拉建议，不是白名单）
- **保存并测试**、**获取模型列表**、**清除密钥**

### 角色绑定

同一个供应商可以给剧本专家、角色专家、适配专家、DM、玩家默认和每个 AI 角色使用不同模型：

| 绑定 | 用途 |
|---|---|
| **剧本专家（第一级）** | 创作 / 改编 / 联网研究剧本；不创建角色，不运行游戏；建议用长上下文、写作能力强的模型 |
| **角色专家（第二级）** | 互动创建、校验和修改独立角色卡；不写剧本秘密，不运行游戏；建议用擅长角色构建和对话的模型 |
| **适配专家（第三级）** | 评估剧本与角色/队伍是否适配、提供组队建议、创建适配版角色；不运行游戏，不读取 DM 秘密 |
| **DM** | 叙事、裁决、掷骰、状态、任务、NPC、时钟、备份；建议用支持工具调用的模型 |
| **玩家默认（subagent）** | 所有 AI 玩家的默认模型 |
| **单角色覆盖** | 在 API 配置页或「设置 → 角色 / AI 玩家」里单独指定供应商 / 模型 / 参数 |

### 工具模式

DM 需要调用掷骰、状态、角色、任务等工具。绑定里有三种：

| 模式 | 说明 |
|---|---|
| **自动**（默认） | 先尝试原生 function calling；API 明确不支持时自动回退到文本工具协议 |
| **原生** | 强制使用 `tools` / `tool_calls` |
| **文本** | 模型不支持 function calling 时，用 ```dnd-tool 代码块执行工具 |

设置 → 游戏 → **工具循环上限** 控制每回合最多几轮工具调用（默认 14）。轮次用尽时，DM 会自动做一次无工具收尾，只叙述当前结果；只有收尾调用也失败或为空时，才会停止回合并显示错误。

### 密钥隔离

- 本地服务模式下，密钥只在 `config/providers.json`；`GET /api/config` 不返回 key 或请求头的值。
- 剧本专家 / 角色专家 / DM / 玩家 agent 只收到消息和模型名，没有任何读取配置文件的工具。
- 存档、角色、诊断、Markdown、rolls 导出会剥离 `apiKey` / `authorization` / `extraHeaders`，并把当前密钥值从文本中擦除。
- 浏览器模式没有本地服务可隔离密钥，适合个人机器或临时使用；共享机器请用本地服务模式。

手动编辑配置文件、字段说明和安全边界见 [`config/README.md`](config/README.md)。

---

## 本地数据（server 模式）

`npm start` / `node server.mjs` 时，`library/` 和 `saves/` 是文件真相；直接打开 HTML 时仍使用 IndexedDB（localStorage 兜底）。

- 角色库：`library/characters/<id>.json`；剧本库：`library/scenarios/<id>/scenario.json` + `dm/` + `players/`。
- 存档：`saves/<path>/save.json` + `saves/<path>/scenario/`；相对 `saves/` 的路径就是存档身份。`saves/` 已 gitignore。
- 首次进入 server 模式会把浏览器里的角色/剧本/存档迁移到文件；成功后写 `.initialized`，部分失败会重试。外部改文件后点「刷新文件库」/「⟳ 刷新本地存档」或刷新页面。
- 文件 API 不可用时进入只读，不把旧 IndexedDB 数据伪装成文件库；修复后刷新恢复。
- `library/`、`saves/` 不被静态服务，也不进入 `dist/index.html`；`/api/library/*`、`/api/saves/*` 只接受本机同源请求，并有路径沙箱和大小/数量上限。

详见 [`docs/rules/library-files.md`](docs/rules/library-files.md)、[`docs/rules/save-files.md`](docs/rules/save-files.md)、[`library/README.md`](library/README.md)。

---

## 剧本、角色与规则

README 只保留使用入口和快速说明；规则细节按主题放在 [`docs/rules/`](docs/rules/)。

| 主题 | 详细规则 |
|---|---|
| 世界资料、World FS、世界资料可见性 | [`world-fs.md`](docs/rules/world-fs.md) |
| 书籍、阅读进度、阅读检定 | [`reading.md`](docs/rules/reading.md) |
| 背包、装备、信息物品、图标 | [`inventory.md`](docs/rules/inventory.md) |
| 生存资源、休息、饥饿/精力 | [`survival.md`](docs/rules/survival.md) |
| 工具 schema、DM prompt、内容检索、上下文预算 | [`tools-and-prompts.md`](docs/rules/tools-and-prompts.md) |
| 三级架构、角色卡、开局适配、开局锁定 | [`characters-and-adaptation.md`](docs/rules/characters-and-adaptation.md) |
| AI 玩家记忆、SAY/DO、重试、`round` 回合 | [`players.md`](docs/rules/players.md) |
| 战斗轮、先攻、`round next`、战斗结束 | [`battle-round.md`](docs/rules/battle-round.md) |
| meta 回合、世界时钟、时间跳跃、headless | [`turn-and-meta.md`](docs/rules/turn-and-meta.md) |
| 分线、移动、汇合、等待、调度 | [`threads.md`](docs/rules/threads.md) |
| 旅行、路线、决策点、扎营/守夜 | [`travel.md`](docs/rules/travel.md) |
| 任务、分类、共享、跨线传讯 | [`quests-contacts.md`](docs/rules/quests-contacts.md) |
| 角色/剧本文件库、迁移、只读回退 | [`library-files.md`](docs/rules/library-files.md) |
| 本地存档文件、path 身份、迁移、回退 | [`save-files.md`](docs/rules/save-files.md) |
| 剧本文件安全、SSRF、API key、导出擦除 | [`security-and-keys.md`](docs/rules/security-and-keys.md) |

### 剧本库

剧本是战役的第一层，定义世界、开场、秘密和 DM 材料，**不包含玩家角色**。入口：顶栏 📜、开始页「剧本库」、侧栏「剧本库」。

- **来源**：仓库自带示例剧本（`library/scenarios/`，server 模式直接读取）、让 agent 原创、从 `.md`/`.txt`/`.pdf` 改编、server 模式联网研究、导入 `dnd-open-scenario` JSON。
- **创作**：可选「快速生成」或「分阶段创作」。分阶段按「大纲 → 世界 → 细节 → 数值 → 汇总与修订」推进，每阶段可预览、对话修改、重做和撤销；草稿保存在浏览器，刷新后可继续。保存默认生成副本，覆盖原剧本会先确认。
- **使用**：开始新战役时把剧本包复制进存档；之后战役只依赖存档里的 `scenario/` 副本，不依赖剧本库。剧本包的存储、迁移和安全见 [`library-files.md`](docs/rules/library-files.md)。

### 角色库

角色卡是独立于剧本的第二层：一张卡不绑定战役或剧本，也不预设控制者；加入战役时会复制一份完整角色，之后升级、受伤和剧情经历只影响副本。

| 创建方式 | 做法 |
|---|---|
| **自由模式** | 从模糊概念开始，不绑定剧本；背景默认「通用」。 |
| **剧情模式** | 选择剧本，角色专家只读取玩家可见信息，不读取 `dm/` 秘密。 |
| **手填角色卡** | 直接填写完整角色卡；保存前可让角色专家校验和修正。 |

角色专家每轮给出选项，也可以自由输入或随机决定。背包、装备和信息物品的规则见 [`inventory.md`](docs/rules/inventory.md)；书籍与阅读见 [`reading.md`](docs/rules/reading.md)；角色卡和开局适配见 [`characters-and-adaptation.md`](docs/rules/characters-and-adaptation.md)。

### 书籍与阅读

书籍是全局作品 `state.books`，背包里的副本只保存 `bookId` 和备注；阅读进度按角色保存在 `game.readings`。阅读通过 `book start` 创建角色级 `thread wait`，语言、检定、共读、完成效果和发现揭示由系统与 DM 按规则结算。完整规则见 [`reading.md`](docs/rules/reading.md)。

### 开始新战役

「开始新战役」是唯一的新战役入口：选择剧本、从角色库组队、指定控制者，再由适配专家评估后创建战役。

- 必须有且仅有 **1 名玩家控制角色**；其他角色可以设为 **AI 玩家（subagent）** 或 **DM 同伴**。
- 适配专家检查时代/世界观、等级范围、队伍人数和职业/定位平衡，给出适配分和建议；可以生成适配版角色卡，原卡不会被覆盖。
- 进入游戏后控制者锁定；模型绑定仍可在 API 配置页调整。详细规则见 [`characters-and-adaptation.md`](docs/rules/characters-and-adaptation.md)。

### 战斗轮

战斗由 DM 用 `round open(mode:"battle", order)` 开启，按先攻一次只把行动权交给一名角色；一轮结束后固定推进 2 分钟，再由 DM 决定继续、回到探索或结束遭遇。中途加入、离场、停手和战斗结束的完整规则见 [`battle-round.md`](docs/rules/battle-round.md)。

### AI 记忆

记忆系统只服务于 AI 玩家：记忆绑定当前战役和 `characterId`，不跨局；AI 在回复中提交记忆，DM 用 `memory` 工具管理，玩家 UI 不显示。人类玩家由玩家自己记忆，DM 同伴由 DM 直接掌握。规则见 [`players.md`](docs/rules/players.md)。

### 世界时钟与 meta

- 主时钟是 `world.day` + `world.minute`；正常探索/社交在 `round resolve(duration_minutes)` 推进，downtime/场景过渡才用 `tick`。
- DM2 世界引擎维护天气、NPC 远行动、clocks、flags、世界事件和世界简报；世界回合是后台状态结算，不是时间跳跃。
- meta / 现状 / 复盘 / OOC 回合不推进时间、不掷骰、不询问 AI，只回答已有状态。
- 24 小时以上的时间跳跃必须由玩家提出并同意，再走 `request_time_skip`；完整规则见 [`turn-and-meta.md`](docs/rules/turn-and-meta.md)。

### 上下文与 token

DM prompt 分为稳定块（协议、规则、内容索引）和动态块（状态、时钟、分线、session），中间用 `PROMPT_CACHE_MARKER` 分隔。默认按需注入冒险内容；输入框上方显示当前上下文估算，超出预算时会自动精简历史/内容/模式。完整规则见 [`tools-and-prompts.md`](docs/rules/tools-and-prompts.md)。

### 分线、任务、传讯与循环

- 玩家角色所在线是主线，其他有可自主 AI 的线是支线；每条线有独立地点、在场角色、时钟、摘要和 pending。移动/汇合在拍边界生效。
- 支线心跳按时间和软前沿调度；`thread wait` 是角色级等待，等待中的角色不被 `round open` 调用。
- 任务分主线/支线，支持共享、分线推进和汇合合并；跨线联系只能通过 `contact`，不会自动共享聊天、记忆或角色卡。
- AI 计划在 `INTENT` / `<plan_json>` 中维护；支线未结算后果用 `thread pending` 记录。
- 完整规则见 [`threads.md`](docs/rules/threads.md)、[`quests-contacts.md`](docs/rules/quests-contacts.md)、[`players.md`](docs/rules/players.md)；旅行和生存分别见 [`travel.md`](docs/rules/travel.md)、[`survival.md`](docs/rules/survival.md)。

---

## 开始游戏

首次打开只有一条新战役路径，另可导入已有存档：

1. **开始新战役**：选择剧本、从角色库组队、指定唯一主控角色；适配专家检查契合度后创建战役。开始页、剧本预览、侧栏和存档弹窗都进入这个页面。
2. **导入存档**：
   - 本应用的完整存档 JSON
   - 原版兼容 JSON（`campaign.json` + 角色卡 + session 日志）
   - 多选原版文件夹里的 `campaign.json`、`characters/*.json`、`sessions/*.md`

进入游戏后：

- 在底部输入行动 / 台词；Ctrl+Enter 或 Enter 发送。
- **OOC** 勾选框用于场外规则/界面问题，不推进剧情。
- **主题**：设置 → 游戏 → 主题，可选「暗夜」「羊皮纸」「海雾灯塔（Greywater）」。海雾灯塔是冷海雾蓝绿 + 黄铜灯光的配色。
- **让 DM 开场 / 回顾**：让 DM 按协议复述上次停在哪、当前目标、危险和资源。
- **队友行动**：选择 AI 玩家，把当前 scene 发给他们；他们只拿到自己的角色卡和这段 scene。
- DM 在回合中也可以主动调用 `round` 询问某个 AI 玩家。出现新的直接威胁、可交涉对象、关键物品或道德抉择时，DM 应给相关 AI 一次反应机会；只有该角色的既有 `plan` 已明确覆盖当前情况时，才可以按计划裁决为被动延续。
- 检定结果出来后、AI 反应之前，DM 可以先用 `narrate` 把可感知的直接后果（水声、光、震动、NPC 动作）发到主线，再 `round open`。这样玩家会先看到失败/成功造成的结果，再看到 AI 的反应；`narrate` 只写世界和 NPC，不写 AI 的决定。
- AI 玩家的回复会拆成 **SAY** 和 **DO** 两个独立气泡，隐藏标签文本；`INTENT` 只给 DM 裁决，不显示在玩家 UI。DM 不再复述 AI 的台词或动作，只写世界、NPC、掷骰和后果。
- 如果 AI 玩家只返回 reasoning、记忆/计划标签或空正文，系统会自动重试最多 2 次；仍没有可读正文但有原文时，直接把原文作为 AI 气泡显示（不拆分 SAY/DO），不会丢掉这次回应。
- 英文人名、地名、组织名和物品专名保留原文，不音译、不翻译；角色名以角色卡原文为准。
- **掷骰**：所有检定和随机性由 DM 的 `roll_dice` 工具执行，并写入骰子审计记录；玩家不需要手动掷骰。掷骰卡会显示 `DC` 和系统计算的 `成功` / `失败` / `大成功` / `大失败`；自然 20/1 的自动效果仍按规则和 DM 裁决。掷骰前声明的失败后果必须在本回合叙述中兑现；失败时工具会给 DM 一条提醒，但玩家看不到这条提醒本身。人数、随机表、隐藏 NPC 反应等玩家不可感知的判定用 `secret: true`，只把结果给 DM，不进入聊天或公开骰子记录。玩家侧栏暂不显示“骰子记录”入口；在加入按线和目击者过滤前，避免它列出跨支线的公开掷骰。
- **背包**：点输入框上方的 🎒 查看当前角色物品；物品变化由 DM 裁决。
- 点击队伍卡查看角色卡；点击任务、NPC、日志查看详情。进度时钟只给 DM 使用，不在玩家侧栏或玩家界面显示。

### 谁控制谁

控制者在**开始新战役 / 建队阶段**确定，进入游戏后锁定，局内设置不再提供角色控制者修改：

- **人类玩家**：有且仅有 1 名，由主聊天直接控制。
- **AI 玩家（subagent）**：DM 通过 `round` 询问。玩家模型看不到 DM 秘密、其他角色卡或其他地点的过程。
- **DM 同伴**：由 DM 直接扮演，给建议和支援，不抢玩家决定。

第一条 DM/玩家/AI 消息出现后，角色名单、控制者、当前行动角色都会锁定。局内“设置”只保留**游戏**和**关于**；侧栏不再提供添加角色，角色库也不能把新卡加入已开始的战役。模型绑定仍可以在「API 配置」页调整，不会改变控制者。

---

## 存档与导出

存档在**浏览器模式**下保存在 IndexedDB（每场战役一个记录；API Key 不进入存档）；**本地服务模式**下直接写入 `saves/`（见「本地数据」）。也可以随时：

- **立即保存 / 创建备份**：最多 12 份快照。
- **导出完整存档 JSON**：包含世界、世界日志/事件/简报、长时间跳跃记录、角色、剧本包、骰子审计、session 日志、桌面记录；可重新导入。
- **导出原版兼容存档**：包含 `campaign / characters / rolls / sessions`。
- **导出 Markdown 日志**、**导出 rolls.jsonl**。

世界资料保存在 `game.worldFs`：DM 可以把自创的地点、地图、NPC 全文、书籍、派系和事件写入 `world/` 文件，prompt 只注入索引和当前场景摘要，正文按需读取。完整存档、备份和导入/导出都会带上这些文件。玩家在世界资料面板中只能看到战役笔记、campaign card 和 handouts。剧本包可以用可选的 `worldSeed` 在开局预填关键地点、NPC、派系、书籍、lore 和手札。

把原版兼容存档还原成原版目录结构：

```powershell
node tools/convert-save.mjs dnd-cli-....json --out ..\MyOrlaneSave
```

然后：

```powershell
# 在原版 DnD/ 里备份后，把文件复制进 saves/
Copy-Item ..\MyOrlaneSave\campaign.json .\saves\campaign.json -Force
Copy-Item ..\MyOrlaneSave\characters\* .\saves\characters\ -Force
Copy-Item ..\MyOrlaneSave\rolls.jsonl .\saves\rolls.jsonl -Force
node tools/save.mjs validate
```

`convert-save.mjs` 拒绝写入 web 工程内部，避免误覆盖。

把一个原版存档目录完整导入 DnD-Open，包括角色、世界状态、任务、NPC、flags、时钟、session 日志、rolls、AI 记忆和剧本包：

```powershell
node tools/import-original.mjs ..\DnD\saves --out saves\imports\orlane.json
```

生成的 `dnd-open-save` JSON 可以直接从应用的「导入存档」载入；导入后会出现在「所有战役 / 切换战役」列表里。`--scenario reptile-god-of-orlane` 可以显式绑定 `library/scenarios/` 里的剧本，`--no-scenario` 则不绑定。原版 `DnD/` 只读，工具不会写入该目录。

---

## 从原版同步内容

本项目的 `content/source/` 保存运行时规则、DM 屏风、表格和玩家规则；它们来自上游 `DnD/` 的逐字镜像。示例 seed 默认不再嵌入，需要时用 `--seed` 显式同步。同步脚本只读上游，不写上游：

```powershell
cd DnD-Open
node tools/sync.mjs --from ..\DnD
```

常用选项：

```powershell
node tools/sync.mjs --from ..\DnD --check   # 只检查漂移，不写入
node tools/sync.mjs --from ..\DnD --seed    # 可选：同步示例 seed 到 content/seed
node tools/sync.mjs --from ..\DnD --no-build
```

会同步：

- `rules/**`、`dm/screen.md`、`tables/**`、`players/**`（排除 `players/README.md`、`players/scene.md` 和示例记忆 `memory/aelira.md`、`memory/maro.md`）
- 传入 `--seed` 时：`saves/campaign.json`、`saves/characters/*.json`、`saves/rolls.jsonl`、`sessions/*.md`

不会同步：`AGENTS.md`、`README.md`、`players/README.md`、`players/scene.md`、`tools/*.mjs`（这些是上游 coding-agent / CLI 参考，移植时直接读 `../DnD/`）；`saves/archive/`、`saves/backups/`、`tmp/`、浏览器里的实际存档。

详细信息与「哪些 feature 能自动同步、哪些要手动移植」见 **[SYNCING.md](SYNCING.md)**。

---

## 架构

完整源码树、切片规则和“改什么 → 读哪里”见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)；core/app 切片表见 [`web/js/core/README.md`](web/js/core/README.md) 和 [`web/js/app/README.md`](web/js/app/README.md)。

```text
DnD-Open/
├─ web/            # index.html + css + js（core 引擎、API/配置、app UI）
├─ content/        # 上游同步的规则、DM 屏风、玩家规则和 manifest
├─ library/        # server 模式角色库与剧本库（用户数据）
├─ saves/          # server 模式存档（gitignore）
├─ config/         # providers.example.json；providers.json 本地密钥（gitignore）
├─ tools/          # 同步、文件存储、存档转换、mock API
├─ test/           # node:test
├─ build.mjs       # 内容 + UI → dist/index.html
├─ server.mjs      # 静态服务 + API 转发 + 文件库/存档
└─ dist/index.html # 单文件构建产物
```

### 设计原则

1. **文件/状态是真相**：所有持久变化通过工具写入；聊天不是记忆。
2. **随机性可审计**：每个骰子记录表达式、逐颗结果、用途、总数；格式与原版 `dice.mjs` 一致。
3. **玩家 agency**：DM 不能替玩家行动；AI 玩家之间信息隔离。
4. **可移植**：HTML + IndexedDB（或本地文件）+ 自定义 API；存档可导出，也可回灌原版。
5. **内容与引擎分离**：上游内容自动同步；引擎是独立的 MIT 代码。

---

## 开发

```powershell
npm test                          # 核心与结构测试
node build.mjs                    # 生成 dist/index.html
node tools/check-bundles.mjs      # 切片命名、行数、重复函数名、拼接语法
node tools/check-docs.mjs         # 文档旧路径、坏链接、core 切片表
node server.mjs --open            # 启动并打开浏览器
node tools/mock-server.mjs 8899   # 可选：端到端 mock API
```

无 npm 依赖。测试使用 Node 内置 `node:test`。浏览器端不加载任何 CDN、字体或第三方脚本。

代码入口（完整映射见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)）：

- `web/js/core/50-tool-dispatch.js` 的 `executeTool` 是 DM 工具的实际实现入口。
- `web/js/core/70-schema-core.js` … `76-schema-index.js` 是 function calling schema；`DM_TOOLS` 在 `76-schema-index.js` 合并。
- `web/js/core/83-prompt-dm.js` 的 `buildDMSystemPrompt` 是 DM 稳定块/动态块和按需内容注入的入口。
- `web/js/core/51-tool-state.js` / `54-tool-thread.js` / `35-scheduler.js` 分别负责时间推进、分线与多线循环。
- `web/js/app/` 是按组件拆分的 UI 源码；`build.mjs` 通过 `tools/bundles.mjs` 按文件名顺序把它们拼成一个 IIFE。`30-turn.js` 的 `runDMTurn` / `callPlayerAgent` 是回合编排。
- `web/js/config.js` 是供应商模板、脱敏配置、浏览器密钥库和角色绑定解析。
- `web/js/library-files.js` 是 server 模式的文件库适配器；`tools/library-store.mjs` / `tools/library-http.mjs` 负责磁盘存储和 `/api/library` 路由。
- `web/js/save-store.js` 是 `Store`（IndexedDB/file/迁移/回退/订阅）；`web/js/save-files.js` + `tools/save-store.mjs` / `tools/save-http.mjs` 负责 `saves/` 与 `/api/saves`。
- `web/js/scenario.js` 是剧本 schema、剧本库、专家 prompt、PDF 提取和战役落盘。
- `web/js/character.js` 是独立角色卡 schema、角色库、角色专家 prompt、校验与导入导出。
- `web/js/adapt.js` 是第三级开始新战役 / 适配：剧本、角色/控制者评估、队伍建议、适配版角色生成。
- `web/js/api.js` 的 `chat` 是统一 API 入口（直连或本地服务转发）。

---

## 安全与隐私

- **本地服务模式**：密钥只在 `config/providers.json`，`GET /api/config` 不返回 key 或请求头值；浏览器只拿 `hasKey`。请求由 `server.mjs` 附加密钥后转发。
- **浏览器模式**：密钥在独立的 `localStorage` 键 `dnd-open.providers.v1`，不写入设置、战役、提示词、聊天、日志、诊断或导出。
- **agent 隔离**：剧本专家 / 角色专家 / 适配专家 / DM / 玩家只收到消息和模型名；游戏内工具没有读取配置文件或任意 URL 的能力。
- 剧本文件只允许 `dm/`、`players/` 下的 `.md`/`.txt`；`config/`、路径穿越和 `javascript:` 等不安全 URL 会被拒绝。
- 存档、角色卡、角色库、剧本、Markdown、rolls、诊断导出会剥离 `apiKey` / `authorization` / `extraHeaders`，并用当前密钥值擦除文本中的意外副本。
- 页面所有模型输出按纯文本转义后再渲染 Markdown；不会执行模型生成的 HTML/JS。
- `server.mjs` 默认只监听 `127.0.0.1`；`/api/config`、`/api/chat`、`/api/models`、`/api/search`、`/api/fetch` 和 `/api/proxy` 只接受本机、同源请求。需要 LAN 共享时必须显式设置 `DND_ALLOW_REMOTE=1`，并自行承担风险。
- `/api/library/*` 和 `/api/saves/*` 始终只接受 loopback（`DND_ALLOW_REMOTE=1` 也不放宽），并经过同源检查；library id 经过白名单、限制在 `library/<kind>/` 内，存档路径限制在 `saves/` 内。`library/` 与 `saves/` 都不被静态服务，也不会进入 `dist/index.html`；`saves/` 已 gitignore。
- 内容里的 `dm/` 文件是剧透。玩家 subagent 只拿到 `buildPlayerSystemPrompt` 生成的角色卡 + DM 给的 scene，不读取 `dm/` 或完整 `campaign.json`。

---

## 开源许可

- **代码**：MIT，见 [LICENSE](LICENSE)。
- **规则/冒险文本与示例战役**：CC-BY-4.0，见 [NOTICE.md](NOTICE.md)。
- **D&D 5e SRD**：本工程使用/改编 SRD 5.1 内容，归 Wizards of the Coast，依 CC-BY-4.0 使用。不是 Wizards 官方产品，不包含官方 logo 或非 SRD 文本。
- 示例冒险《The Reptile God of Orlane》是上游工程的原创 5e 改编，灵感来自 N1 *Against the Cult of the Reptile God* 的结构；不包含原模组文本。

---

## FAQ

**Q：必须用 Node 吗？**  
只打开 `dist/index.html` 不需要；剧本库、原创/文件改编、游玩都能在静态 HTML 里运行。Node 只用于构建、可选的本地服务（密钥隔离 / CORS 转发 / 剧本联网研究）和同步上游内容。

**Q：能用本地模型吗？**  
可以。Ollama / LM Studio / vLLM 用 OpenAI-compatible endpoint，Base URL 填 `http://localhost:11434/v1` 之类，Key 留空。

**Q：DM 说它没有工具 / 不按格式调用？**  
在 API 配置页的 DM 绑定里把工具模式改成「自动」或「文本」；换一个支持工具调用的模型；降低 temperature；检查 Base URL 是否指向 `/v1`。

**Q：AI 玩家看到了不该看的秘密？**  
检查 `round` 的 `scene` 是否只包含该角色能感知的信息。玩家 prompt 本身不含 `dm/` 内容。

**Q：能多人真人同桌吗？**  
当前是单浏览器界面，可以把多个角色设为「人类玩家」并切换行动身份；真正的多浏览器同步不在 0.1 范围。

**Q：原版更新了，我要怎么同步？**  
内容用 `npm run sync -- --from ../DnD`。引擎/工具变更需要按 [SYNCING.md](SYNCING.md) 的清单移植；直接对照 `../DnD/tools/*.mjs`。

**Q：存档能回到原版吗？**  
可以。导出「原版兼容存档」，用 `tools/convert-save.mjs` 还原成 `campaign.json / characters / rolls.jsonl / sessions`，再复制进原版 `saves/` 并 `validate`。

---

## English summary

**DnD Open Table** is a standalone, dependency-free browser D&D 5e table. It uses a three-layer setup: a **scenario library** (character-free adventure packages, with an optional scenario-expert agent that can write, adapt files, or research public sources), a **character layer**, and the **DM**. Bring your own provider library — any number of OpenAI-compatible or Anthropic-compatible endpoints — and bind different providers/models to the scenario expert, the character expert, the adaptation expert, the DM, the player default, and each AI character. Character cards are standalone, stored locally, and usable in any scenario; the character expert can build them through option-driven conversation, free-form answers, random decisions, or validate a manually filled sheet. The third-level **party builder** combines a scenario and selected cards, enforces exactly one player-controlled character, lets the adaptation expert score setting/level/class fit, and can create a new adapted character card without overwriting the original. A local secret file mode keeps keys on disk; a browser vault mode works from a single HTML file. The DM gets auditable dice, campaign state, character/quest/NPC/clock tools, and handouts; AI players get isolated character packets and scene prompts. Campaign state lives in IndexedDB, with JSON backup/export and a converter back to the original file-based project; in local server mode the character and scenario libraries are backed by files under `library/`, and campaign saves live under `saves/` (browser mode keeps IndexedDB).

```powershell
npm start          # http://127.0.0.1:8787/
npm test
node tools/sync.mjs --from ..\DnD
```

Code: MIT. Content: CC-BY-4.0. D&D 5e SRD attribution in [NOTICE.md](NOTICE.md).
