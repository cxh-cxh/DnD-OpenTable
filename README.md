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

## 本地文件库（server 模式）

用 `npm start` / `node server.mjs` 打开时，角色库和剧本库以文件为唯一真相：

- 目录：`library/characters/<id>.json`、`library/scenarios/<id>/scenario.json` + `dm/`/`players/`；角色文件名 stem、剧本目录名就是条目 id。
- 新建、修改、复制、导入、专家生成和删除都直接读写文件；应用内删除角色会删除 JSON，删除剧本会删除整个目录（并清理同 id 旧 `.json`）。
- 首次进入 server 模式时，浏览器 IndexedDB 里已有的角色/剧本会一次性迁移到 `library/`；全部写入成功后分别在 `library/characters/`、`library/scenarios/` 创建 `.initialized` 标记，之后文件是唯一真相。部分失败会保留旧数据并在下次重试。
- 迁移完成后，外部删除文件并刷新不会让条目从 IndexedDB 复活；空目录就是空库。
- 角色是规范化后的 JSON；剧本是目录包：`scenario.json` 只存大纲/元数据，`dm/`、`players/` 下是真实 Markdown。旧版 `library/scenarios/<id>.json` 继续可读，保存时迁移为目录包。
- 外部改文件后，在角色库/剧本库点「刷新文件库」，或刷新页面；没有实时文件监听。剧本的 `.md` 可以直接编辑。
- 库页面存储行会显示 `存储：本地文件（library/characters）` / `library/scenarios`；损坏文件、超过 500 项或列表被截断会有提示。
- 文件 API 不可用（权限、服务未启动等）时库进入只读：不把旧 IndexedDB 数据伪装成文件库，也不允许保存/删除；修复后点「刷新文件库」恢复。
- 浏览器模式（直接打开 `dist/index.html` 或普通静态托管）仍用 IndexedDB（localStorage 兜底）+ 导入/导出，`library/` 不参与；构建不再嵌入样例剧本，所以剧本库初始为空。
- `library/` 是用户数据，不是构建产物，不会被静态服务，也不进入 `dist/index.html`；默认可以提交到 git。**不要提交 API key、`config/providers.json`、`.env` 或真实玩家隐私数据**；不想提交个人角色时把 `library/` 加进 `.gitignore` 即可。
- 安全：`/api/library/*` 只接受本机 loopback 同源请求，经过 id 白名单和 `library/<kind>/` 路径沙箱；单条 8MB、列表最多 500 条 / 64MB。详见 [`docs/rules/library-files.md`](docs/rules/library-files.md) 和 [`library/README.md`](library/README.md)。

---

## 本地文件存档（server 模式）

用 `npm start` / `node server.mjs` 打开时，游戏存档也以文件为唯一真相：

- 目录：`saves/<path>/save.json` + `saves/<path>/scenario/`；相对 `saves/` 的目录路径就是存档身份。新战役和自动保存写 `saves/<id>/`，`saves/imports/<id>/` 这类已有目录直接出现在存档列表。旧版 `saves/**/*.json` 继续可读。
- `save.json` 是完整的 `dnd-open-save` 包装，包含世界、`worldFs`、角色、聊天、rolls、sessions 和 backups；`game.scenario.files` 不写进 `save.json`，剧本正文在 `scenario/` 下。写入时只剥离 credential 字段。手动「导出完整存档」仍是会清空 backups、做文本擦除的分享用导出，两者不是同一格式。
- 开局时把剧本包的 `scenario.json` + `dm/` + `players/` 复制进存档；之后战役只依赖存档里的副本。外部改 `scenario/` 文件后，点存档弹窗的「重新读取剧本文件」生效，不影响战役状态。
- 首次进入 server 模式时，IndexedDB 里的旧战役会迁移到 `saves/`：按 `game.id` 在所有存档中匹配，优先顶层 `<id>/`，其次 `<id>.json`；全部写入成功后由 `POST /api/saves/init` 创建 `.initialized`，失败会在下次启动幂等重试。
- 旧单文件存档在第一次保存时迁移为目录包，旧 JSON 会移到 `saves/.backups/<timestamp>/`；同 stem 的 `foo.json` 只作为 `foo/` 的兼容别名，不会写回旧文件。
- 外部增删改目录后，在存档弹窗点「⟳ 刷新本地存档」，或刷新页面；没有实时文件监听。外部删除非当前目录后条目会消失：纯 file 模式创建、没有 IndexedDB 副本的存档会彻底消失；迁移或回退留下的 IndexedDB 副本如果同 id 目录全部不存在，会以 `idb:<id>` 恢复条目重新出现。应用内删除会清掉目录和同 id 的恢复记录，但如果浏览器恢复副本比被删目录更新，会保留该副本；如果目录已经被外部删除，`DELETE` 不会清理恢复记录，刷新后仍可能出现恢复条目。删除当前目录后再保存会重新创建它。
- 本地服务断开时，自动保存回退到 IndexedDB 并明确警告“只写浏览器，未写 `saves/`”；恢复后刷新，浏览器里的恢复条目可以保存为目录。路径非法、存档过大等 400/413/415/422 不回退，会直接报错。删除不是保存：服务断开时删除目录会直接报错，不会只删除浏览器副本。
- 浏览器模式（直接打开 `dist/index.html` 或普通静态托管）不参与：仍是 IndexedDB（localStorage 兜底）+ 导入/导出。
- `saves/` 是用户数据，已 gitignore，不会被静态服务，也不进入 `dist/index.html`；**不要提交个人存档**。
- 安全：`/api/saves/*` 只接受本机 loopback 同源请求（`DND_ALLOW_REMOTE=1` 也不放宽），路径限制在 `saves/` 内；`save.json` / PUT body（含剧本文件）32MB，列表最多 200 个存档 / 256MB。详见 [`docs/rules/save-files.md`](docs/rules/save-files.md)。

---

## 剧本库（第一级）

剧本是战役的第一层，定义世界、开场、秘密和 DM 材料，**不包含任何玩家角色**。入口：顶栏 📜、开始页「剧本库」、侧栏「剧本库」。

### 从哪来

| 来源 | 做法 |
|---|---|
| **仓库样例** | 三个示例剧本随仓库放在 `library/scenarios/<id>/`（`scenario.json` + `dm/`/`players/` 真实文件），server 模式直接读取；当前有 *The Reptile God of Orlane*、测试短团 *The Thieves of Thornbury*（3 名 1 级角色，单场）和旅行测试剧本《五日驿路》（三段驿路 + 交付后调查，通用队伍），可直接使用、复制或修改。浏览器模式不读取这些文件。 |
| **让 agent 原创** | 填写标题 / 前提 / 基调 / 等级 / session 数，剧本专家写出完整剧本包。 |
| **从文件改编** | 上传 `.md` / `.txt` / `.pdf`；选择忠实改编或大幅改写。PDF 为尽力提取，扫描件/复杂 CJK 字体建议先转 Markdown。 |
| **联网研究** | 需要本地服务模式。agent 通过 `/api/search` 和 `/api/fetch` 搜索公开资料、读取网页，并记录来源 URL；不会复制商业模组长段原文。 |
| **导入 JSON** | 导入另一个 `dnd-open-scenario` 剧本包。 |

### 分阶段创作

在剧本空页点「让 agent 创作」后，会先选「分阶段创作」或「快速生成」。分阶段创作把剧本拆成四个创作阶段和一个汇总阶段：

1. **大纲**：标题、前提、session 结构、主要 NPC、地点、事件和任务骨架。
2. **世界**：worldSeed、区域与路线、开局地点和世界事件。
3. **细节**：`dm/`、`players/` 文件，以及事件、检定、敌人、书籍和交接细节。
4. **数值**：session XP 预算、任务与事件奖励、DC、敌人模板和路线数值。
5. **汇总与修订**：默认显示玩家安全摘要，并保留对全部阶段的修改权限。

每个阶段都有预览和独立的阶段对话，可以提修改；阶段 1–4 可以点「重做本阶段」，任何阶段都可以「撤销上一版」。当前阶段校验就绪后，点「下一阶段」把它标记为已确认并进入下一阶段；大纲确认时会预置世界阶段的初始结构。回头修改上游阶段会把下游阶段标成「需重做」。「自动推进」会连续确认并生成阶段 1–4，停在汇总与修订等待人工核对。

草稿只保存在浏览器本地（IndexedDB，localStorage 兜底），关闭页面或刷新后可从「分阶段创作」的「未完成的草稿」继续。已保存的剧本可以用预览里的「继续完善」重新映射成五个阶段的草稿；保存时默认生成副本，要覆盖原剧本会先确认。

汇总与修订默认显示玩家安全摘要；切到 DM 摘要需要确认，并标记「含剧透」。复制按钮始终只复制玩家摘要。存在硬性校验问题或玩家摘要可能暴露 DM 秘密时，保存和导出会被禁用；秘密问题同时禁用复制。每个阶段有独立的输出预算和工具白名单，模型上下文窗口在 API 配置页填写（0 = 自动）。整个流程不引入新的运行时依赖，也不额外联网（研究模式仍走已有的 `/api/search` / `/api/fetch`）；模型输出经转义后渲染，不会作为 HTML 执行。

### 库与保存

- 仓库样例带 `origin.kind = "sample"`，库页面显示“示例”；你复制或导入的版本按对应来源显示。
- 仓库样例和用户剧本一样是普通目录包；server 模式下可编辑、复制、删除，没有“内置”只读保护。
- 浏览器模式下剧本保存在 IndexedDB（`dnd-open-scenarios`），初始为空；server 模式直接读写 `library/scenarios/<id>/`（见上一节）。可导出/导入 JSON，导出包含全部 `dm/` 与 `players/` 内容，换机器可带走。
- 剧本包结构：`scenario.json` 存大纲/元数据；`dm/*.md`、`players/*.md` 是真实文件。开局时整个包会复制进 `saves/<path>/scenario/`，之后战役不依赖剧本库。
- 剧本页支持过滤、预览、导出、复制、删除；不会出现角色列表或角色创建。

### 专家模型设置

在 API 配置页的「剧本专家（第一级）」里绑定供应商和模型。默认 `max tokens` 为 8192、超时为 600000 ms（10 分钟），并且生成请求不自动重试；推理模型可能把预算花在 reasoning 上，必要时调高 max tokens 或换更快的模型。

### 交互式修改

生成结果先进入**剧本工坊**：左侧是预览，右侧是修改对话，不会自动保存或覆盖存档。

可以直接给 agent 提修改意见，例如：

- 「增加两条可调查出来的线索，并让它们互相印证」
- 「加强反派和关键 NPC 的动机与弱点」
- 「缩短成一场 session，删掉重复遭遇」
- 「整体更黑暗，但保留希望」
- 「把某个 NPC 改成被迫合作」

每次修改都会返回完整新版，左侧预览立即更新；可以连续提意见，也可以「撤销上一版」（保留最近 10 个版本）。关闭工坊后草稿仍留在剧本库页面，点「继续修改」可以接着聊。保存或丢弃后才结束这次草稿。

### 使用剧本

「开始新战役」会进入第三级组队与适配页：选择角色、指定控制者、让适配专家评估，再创建战役。所有新战役都必须经过这里：

- 写入剧本的开场地点、区域、日期、时段、天气、session 标题和开场镜头；
- 写入初始任务、NPC、时钟、flags、DM 备注；
- 把剧本包挂到 `game.scenario`；
- DM 的 `dm/` 内容只来自当前剧本，规则仍来自 `rules/`，玩家规则仍来自 `players/PLAYER-RULES.md`。

之后在侧栏添加角色；角色是独立的第二层，见下一节。

### 联网研究的边界

- 只在**本地服务模式**可用；浏览器模式无法绕过 CORS 搜索网页。
- `/api/search` 先尝试 DuckDuckGo HTML；不可用时回退 Wikipedia / GitHub 公开搜索。
- `/api/fetch` 只允许公开 http(s)、80/443 端口；拒绝 localhost、内网/保留地址和重定向到这些地址。
- 搜索/读取不涉及 API 密钥；结果只作为 agent 的参考，最终剧本先进入剧本工坊，不自动保存。

## 角色库（第二级）

角色卡是独立于剧本的第二层：一张卡不绑定战役、不绑定剧本，也不预设控制者。入口：顶栏 👤、开始页「角色库」、侧栏「角色库」。

### 角色卡与剧本解耦

- 浏览器模式下角色卡保存在 IndexedDB（`dnd-open-characters`）；server 模式直接写入 `library/characters/<id>.json`。角色卡可以在任何剧本、任何战役中使用。
- 「加入战役」会复制一份完整角色；战役里的升级、受伤和剧情经历只影响副本，不会改坏角色库原卡。
- 已经在战役里的角色可以通过角色卡底部的「存入角色库」保存快照。
- 角色卡可以导出/导入 JSON；「导出全部」会导出整个角色库，方便换机器。

### 三种创建方式

| 方式 | 做法 |
|---|---|
| **自由模式** | 从模糊概念开始，不绑定任何剧本；背景默认「通用」。角色专家每轮给出选项。 |
| **剧情模式** | 先从剧本库选择一个剧本，角色专家只读取该剧本的**玩家可见信息**（前提、基调、开场、`players/` 手札），不读取 `dm/` 秘密。角色创建后仍可用于其他剧本。 |
| **手填角色卡** | 直接填写名字、种族、职业、属性、技能、攻击、背包、法术和性格。保存前可以点「让角色专家校验」，由 agent 修正格式、缺失字段和不可运行数值。 |

交互式创建时，专家每轮给出 3–5 个选项；玩家可以点选项、自由输入，或点「🎲 随机决定」让 agent 代选。也可以随时「直接生成」，或「全部随机生成」一次性完成。

### 背包与物品

每个角色有自己的背包，物品由 **名字（name）**、**数量（quantity，默认 1）**、**图标（icon，玩家侧视觉字段）**、**词条（tags）**、**描述（description）** 组成。同名、同词条、同描述的普通物品会自动堆叠，装备和书籍不自动堆叠；DM 用 `inventory` 的 `consume` / `remove` / `transfer` 和 `count` 处理部分数量。图标是纯视觉信息，不进入 DM 判定；玩家侧由轻量图标 agent 在新物品加入或物品改名时补全，缺失时显示 📦。图标目前是 emoji，后续可替换为 RPG icon 库。打开背包或角色卡时也会对缺失图标做一次懒补全。普通物品描述保持 1–2 句；笔记、密码、暗号等信息物品把信息写在描述里，**描述必须自包含**，换一个上下文也能读懂。地图/示意图要用紧凑的符号、图例和路线，例如：

```text
【奥兰村手绘地图】方位：上北。
图例：S=南门；M=市场广场；T=钟楼；P=通往沼泽的泥路；
路线：S→M→T；S→P。
备注：钟楼第三层画了双圈；纸角被雨打湿。
```

多行地图会原样保存换行、空格和制表对齐；展开物品后用等宽字体显示。手填角色卡时用 `\n` 表示换行。在对话里直接展示地图时，用 fenced code block（三个反引号 + text）包裹；聊天渲染器也会自动识别包含盒线字符的块并用等宽字体显示。

信息物品还可以持续补充。DM 用 `inventory` 的 `annotate` 追加，而不是覆盖原记录；`kind` 区分推断、确认、传闻和更正。例如一张字条可以显示为：

```text
原始记录：嫌疑人是 A. C。
[推断] A. C. 可能是 Alicia Crane。
[确认] 真名是 Alicia Crane Vell。
```

这样玩家能看到自己先前的推断和后来证实/推翻的信息。

装备类物品额外有 **slot**（weapon / armor / shield / accessory）和 **equipped** 状态。带「武器 / 护甲 / 盾牌 / 饰品」词条或明显装备名的物品会自动识别为可装备；背包里会显示「武器」「护甲」等标记和「已装备」高亮。装备类物品如果自带攻击、伤害、AC、豁免、属性/技能检定或先攻的加值/减值，必须写进物品描述（具体数值、作用对象、触发条件和叠加方式）；装备/卸下不会自动改角色卡数值，由 DM 按描述裁决并同步派生值。

- 游戏中点输入框上方的 **🎒 背包** 查看当前玩家角色的物品；角色卡里也有「背包」区。
- 物品卡可以展开：折叠时显示名字、词条和一句摘要，展开后显示完整描述和装备操作。信息物品的完整内容不会被截断。
- 堆叠物品显示 `×N`；DM 消耗或移走一个时数量递减，归零才消失。旧存档里 `20 bolts`、`2 药水`、`20 支箭` 这类非装备计数名会自动迁移为名称 + 数量；`2 handaxes` 这类装备名保留为独立条目。
- 射击/投掷会消耗背包中的弹药/投掷物；弹药不足时不能执行。箭矢/投掷物可回收，回收是一个动作并可能需要检定；魔法效果可以自动回收。
- 点物品旁的「装备」或「卸下」不会直接改变状态，只会把 `装备「物品名」` / `卸下「物品名」` 填入输入框；玩家发送后由 DM 判断是否允许。
- 使用本地 Mock API 时，Mock DM 会识别这两种句式并调用 `inventory` 的 `equip` / `unequip`，可以直接体验完整流程；它还会识别「画地图」场景并把「手绘村庄地图」作为信息物品加入背包。
- 物品的添加、修改、消耗、转移和装备状态由 DM 通过 `inventory` 工具裁决，UI 不直接改动物品或 equipped 状态。
- DM 每次成功改变背包（新增、失去、消耗、转移、更新描述、补充信息、装备或卸下）时，聊天里会出现一条按当前分线和目击者过滤的物品提示气泡，例如「获得了「长弓」」「失去了「绳索」」。提示只用于确认状态，不代替 DM 的叙事。
- 昏迷、被束缚、缴械、护甲穿脱时间、战斗中换武器、装备损坏/掉落等状态都可能让 DM 拒绝装备变更。
- 只有**同一场景**中的角色/NPC 才能交接物品。把物品交给另一地点的队友会被 DM 判定为无效。
- NPC 没有持久背包：NPC 给予物品会加入角色背包，交给 NPC 的物品会离开角色背包；之后需要时由 DM 重新创建。
- 旧角色卡的 `equipment` 字段会自动迁移为背包物品（名字保留，数量默认 1，词条和描述为空），导出的 `equipment` 仍同步为物品名，兼容旧数据。

### 角色专家设置

在 API 配置页的「角色专家（第二级）」里绑定供应商和模型。默认 `max tokens` 为 4096、超时 300000 ms（5 分钟），每次请求不自动重试。角色工坊支持连续修改和撤销上一版（保留最近 10 个版本）；关闭窗口后未保存的草稿仍会保留。

---

## 书籍与阅读

书是**全局作品**，不是一段随物品转手的描述文本：

- `state.books` 保存书单：标题、语言、总阅读时长、简介、可能作用、阅读检定、完成豁免、固定效果、发现框架和可重读标记。
- 背包里的物理副本只保存 `bookId` 和副本备注；转交书不会带走进度。进度保存在 `game.readings[characterId][bookId]`，按角色隔离。
- 阅读通过 `book start` 创建角色级 `thread wait`；中断用 `thread wake`，到期或被打断时系统按实际经过时间结算。主线单次阅读仍受 24 小时 wait 限制。
- 语言：书中语言至少要被一名读者或一名在场的角色/NPC 翻译者掌握；不满足时 DM 不能开始阅读。
- 阅读检定/完成豁免默认由系统用核心骰子自动结算；DM 可以用 `check_result` / `save_result` 或 `overrides` 覆盖，并带 `note`。
- 多读者默认 `shared`：从进度最低的未完成读者开始，每人取 `max(自己的旧进度, 共享进度)`；领先者在共读时复习，不额外前进。DM 可显式使用 `progress_mode:'own'` 让各读各的。
- 固定效果（法术、特性、属性、XP、状态）在完成时由系统结算；`discoveries` 由 DM 用 `book resolve` 补全。玩家 UI 只显示已揭示内容，不显示 DM 填写提示。
- 背包书卡只对**本人人类角色**显示进度、结果、已揭示信息和阅读注记；打开 AI/DM 角色卡或角色库时只显示书籍静态信息。阅读聊天事件只对参与者可见。
- 图书馆/书架浏览 UI 暂未实现；DM 可以用 `book define` 预设或运行时登记作品，用 `book list` / `book status` 查看书单和副本。

剧本可以在 `seed.books` 里预设书籍；创建剧本战役时会写入 `state.books`。完整工具规则见 `DM_PROTOCOL` 的“书籍与阅读”。

## 开始新战役（第三级）

「开始新战役」把剧本和角色组成一桌可开的游戏，是唯一的新战役入口。入口：开始页 🧭、剧本预览「开始新战役」、侧栏「开始新战役」、存档弹窗「开始新战役」。

### 组队规则

- 从剧本库选择剧本，或直接导入剧本 JSON。
- 从角色库添加任意角色卡；也可以在这个页面手填、让角色专家创建或导入角色 JSON。
- 每个角色可以指定控制者：
  - **玩家控制（主控）**：必须**有且仅有 1 名**；
  - **AI 玩家（subagent）**：由 DM 通过 `round` 询问；
  - **DM 同伴**：由 DM 直接扮演。
- 把第二个角色设为玩家控制时，原来的主控会自动改为 AI，保证主控唯一。
- 「开始冒险」会创建战役、加入全部角色，并把主控设为当前行动角色。

### 适配专家

适配专家读取**玩家可见**的剧本信息（前提、基调、等级、人数、开场、`players/` 手札）和已选角色卡，不读取 `dm/` 秘密、战役进度或密钥。它会：

- 检查时代/世界观冲突（例如现代黑客直接进入中古奇幻村庄）；
- 检查等级范围、队伍人数、职业/定位平衡、治疗/前排/调查能力；
- 给出 0–100 适配分、逐角色问题和队伍建议；
- 给出「强行开局」风险提示。

如果某个角色不适配，可以点「让 agent 适配」：适配专家会基于原卡创建一张**新的适配版角色卡**并加入队伍；原卡仍保留在角色库，不会被覆盖。玩家也可以忽略评估，选择「强行开局」。

适配专家默认 `max tokens` 4096、超时 300000 ms，不自动重试。

---

## 战斗轮

遇到战斗时，DM 可以用 `round open(mode:"battle", order)` 开启**战斗轮**。系统按 DM 掷出的先攻顺序，一次只把行动权交给一名角色；轮到的角色提交行动，DM 结算后再交给下一位，其他角色只能桌边交谈。一轮所有行动者都结束后固定推进 2 分钟，再由 DM 选择继续战斗或回到探索；战斗中途加入的召唤物/增援由 DM 用 `round join` 的 `position` 决定当前轮顺序；从其他分线到达的角色只能等战斗轮结算后的 boundary 汇合，并在下一轮优先行动。角色/敌人也可以收起武器进入“停手”：仍可被攻击，下一回合仍能行动；所有可行动者都停手时，系统给 DM 一个停手提示。最后一名角色离开战斗线时，系统自动结束战斗且不推进时间。AI 玩家只在自己回合被调用；中途加入、离场和战斗结束也都由 DM 通过系统工具处理。系统只负责顺序和时间边界，命中、伤害、豁免和敌人战术仍由 DM 裁决。

---

## 角色记忆（AI 玩家）

记忆系统只服务于 **AI 玩家（subagent）**：

- 人类玩家由玩家自己记忆，不自动写入角色记忆。
- DM 同伴由 DM 直接掌握，不单独写入角色记忆。
- 记忆绑定当前 `game` 和 `characterId`，不跨局；新战役从空白开始。
- AI 角色每次被 `round` 时会收到自己的局内记忆和 DM 提供的当前 scene。
- AI 可以在回复中用 `<memory_json>` 提交 0–3 条记忆，记录观察、关系、承诺、线索、目标、情绪、摘要或意图。
- DM 可以用 `memory` 工具 list / add / update / delete，纠正错误记忆、失忆、魔法篡改等。
- 记忆不会显示在玩家 UI；人类玩家查看队友状态时看不到 AI 的私有记忆。DM 通过 `memory` 工具查看和管理。

`players/memory/<characterId>.md` 只作为**出发前背景**，不是本局经历。Mock API 支持用 `THIEFTEST`（A 目击 B 偷窃）和 `THIEFNEXT`（第二天 B 与 A 交谈）测试完整记忆流程。

---

## 世界状态（DM1 + DM2）

世界状态分成两层：

- **DM1（桌面 DM）**：面对玩家/AI，裁决当前场景。正常探索/社交在审查回合用 `round resolve(duration_minutes)` 推进一次时间；downtime/场景过渡才用 `tick`。每个关键 beat 用 `log_event` 写 1–3 句结构化摘要。
- **DM2（世界引擎）**：不面对玩家，读世界日志，维护主时钟、天气、NPC 远行动、clocks、flags、世界事件和世界简报。

核心规则：

- 主时钟是 `world.day` + `world.minute`（0–1439）；`world.inWorldDate` 和 `world.timeOfDay` 只是显示层。
- `tick` 只能向前；每次增加一个 `beat`，跨日或达到间隔时触发世界回合。默认每 4 个 beat 触发一次，可在设置里改。世界回合是后台状态结算，不是时间跳跃：它通常不移动桌面时钟，时间仍由 DM1 的 `round resolve`（正常轮）或明确的 downtime `tick` 推进。
- meta / 现状 / 地图 / 复盘问题不推进时间：DM 不调用 `tick`、不掷骰、不询问 AI，只回答已有状态。系统会在显式 meta / OOC 回合跳过支线循环，并在运行时拒绝 `tick`、`roll_dice`、`round open`、`set_scene`、`narrate`、`log_event`、`get_state`、`thread`、`contact` 以及任务/背包/角色/计划/记忆等状态修改；内容检索和当前线的 `list` / `show` 仍可用。meta prompt 里的状态摘要和分线表也会过滤到当前线，不包含其他线的摘要、任务、NPC、时钟或传讯。常见写法（`问一下DM`、`DM，现在什么情况`、`复盘`、`现在几点`、OOC 勾选）都会识别，`DM，现在我要推门` 这种行动句不会误判。
- 世界回合以 `world_brief` 为终止动作；简报写入后回合立即结束，不会为了额外总结把已写入的世界状态丢掉。
- DM1 不能直接写 `world.day/minute/beat/weather/timeOfDay`；`set_scene` 只改地点、区域和日期显示文本。
- 24 小时以上的时间跳跃必须由玩家明确提出并同意，再由 DM1 调 `request_time_skip`，DM2 用 `time_skip_result` 批准、修改或拒绝。DM2 不能自行发起长时间跳跃。
- 世界事件和世界简报只作为 DM1 的世界内信号，不代表玩家已知；DM1 按地点、感知和传闻决定是否呈现。
- NPC 进入当前场景时用 `npc` 的 `in_scene` 标记；DM2 不会移动或杀死正在场景中的 NPC。
- `backup` / `restore` 包含世界日志、事件、简报、世界回合和长时间跳跃记录。

DM2 默认继承 DM1 的供应商和模型；可以在 API 配置页单独绑定。Mock API 支持 `SETTEST`（推进八小时）和 `LONGSKIPTEST`（多日跳跃）测试世界回合。

---

## 上下文与 token

DM prompt 分成**稳定块**和**动态块**：

- 稳定块：DM 协议、运行说明、内容索引、冒险材料、战役笔记、文本工具目录。
- 动态块：当前状态摘要、世界时钟/事件、分线/pending/计划、队伍、session 日志。

两块之间用 `PROMPT_CACHE_MARKER` 分隔。Anthropic 请求会把稳定块标记为可缓存，并缓存工具 schema；OpenAI-compatible 请求会去掉标记，依赖自动前缀缓存。动态状态放在最后，避免每次工具写入都让前面的长内容缓存失效。

### 冒险内容按需检索

默认 `内容注入 = 按需检索`：

- 始终注入：DM 屏风、冒险开场/概要、分线记录、后台事件、当前地点/队伍/任务相关片段。
- 其余 `dm/` 文件只出现在内容索引里；DM 用 `search_content` / `read_content` 按需读取。
- 设置 → 游戏 → 按需内容预算（字符）控制每次最多注入多少片段。
- 需要最大一致性时可以切回 `全量注入`，但 token 会明显增加。

### 上下文预算

进入游戏后，输入框上方会显示：

```text
上下文 13.9k / 32.0k
```

这是 system + 历史 + 工具 schema + 本轮消息的估算值。超出 `上下文预算` 时，会按顺序自动精简：

1. 缩小冒险内容注入预算
2. 减少历史条数
3. 切换为精简上下文模式
4. 把历史降到 4 条

如果仍然超出，会显示 `仍超出`。预算默认 32000 tokens，可在设置里调整。

实测演示战役：DM system prompt 从约 18.6k 降到约 9.2k tokens，完整请求从约 23.5k 降到约 14k。进一步的工具 schema 瘦身、滚动摘要和工具结果压缩记录在 [`BACKLOG.md`](BACKLOG.md)。

---

## 分线（多线循环）

玩家角色所在的线是**主线**；其他地点如果有可自主决策的 AI 玩家，就是**支线**。

- 每条线有独立的地点、在场角色、时钟、摘要、pending 行动和 beat。
- DM 用 `thread` 工具的 `list / create / split / move / merge / close / wait / wake / summarize / pending` 管理分线。`wait` 把支线挂起为长活动（休息/阅读/赶路），`wake` 提前打断。
- 同一角色同一时刻只能属于一条线；包含玩家的线自动成为主线。
- 移动双向一致：玩家去找 AI 用 `thread move` 玩家→支线（或 merge 旧主线→支线）；AI 来找玩家用 `thread move` AI→主线（或 merge 支线→主线）。移动前先 `set_scene`，移动/汇合在拍边界生效；`thread move` 会把目标线时钟推进到来源线的最新时钟，不会让人物回到过去。
- `thread` 的 `split / move / merge` 结果会附带在场角色状态（HP/AC/状态/力竭/装备）。DM 在移动/汇合后的第一次叙述中，用可感知的细节带出谁受伤、力竭、湿透、拔剑、施法、被绑、昏迷或装备显眼，不要只报名字，也不要逐条报 HP/AC 数字。
- 聊天消息带 `threadId` 和 `witnesses`；玩家 UI 只显示当前主线，并且只显示自己角色目击过的内容。
- **主回合正文和 meta/现状/复盘也只按当前人类线回答**：其他线的 summary、位置、计划、掷骰和过程只供 DM 保持一致性，不能写成“你知道的人”或主线 recap。只有本线亲历、本线角色明确告知、或经 `contact` / 汇合获得的信息才能进入主线。`30-turn.js` 的 `threadIsolationHint` 每回合会追加这条隐藏提示。
- 原来的主线程失去主线地位后，如果名称仍是“主线”，`ensureThreads` 会按地点和在场角色自动改名，避免 DM 把旧主线误认成当前人类线。
- 支线聊天、手札和系统消息对玩家不可见；汇合后玩家自己问 AI，AI 用自己的记忆回答，DM 只补充可见结果。汇合不会自动把主线历史塞给 AI：只有玩家明确告诉/展示的信息，才能进入 AI 的 scene 或 memory。
- `thread merge` 会保留两条线中较晚的时钟，并把被关闭支线的时钟和地点对齐到汇合时间，同时在 `worldLog` 记录时间差。
- 侧边栏会保留支线队友和 NPC 的名字，但它们的卡片是灰色、虚线、不可点击的，只显示“不在当前线”，不显示 HP、AC、状态、态度或位置。角色卡、背包和 NPC 详情仍然不能从这些灰色条目打开。
- `set_scene`、`tick`、`log_event`、`round`、`round open`、`inventory`、`character`、`memory`、`plan` 和 `npc` 都按当前线作用域工作。主线不能直接改支线角色的 HP、背包或记忆。
- 任务和进度时钟默认属于当前线；只有全队都该知道的目标才用 `thread_id="global"`。侧栏只显示本线且玩家知情的目标；已归档任务在任务弹窗里查看。**进度时钟是 DM 内部信息，玩家侧栏和玩家界面不显示时钟。**
- 主线的 `tick` 推进全局时钟；支线的 `tick` 只推进该线时钟。支线落后时可以一次追到主线；从主线同刻起单次最多推进 `sideLineMaxTick`（默认 60 分钟），且最多领先 `sideLineMaxLead`（默认 60 分钟）；不会触发世界回合。
- **长时段活动用 `thread wait`**：登记 `activity` 和 `until`，线的时钟停在开始时间，调度器跳过它；到期、被 `thread wake`、merge 或 close 打断时，把时钟推到对应时间并跑一次唤醒心跳。等待期间不能用 `tick`。
- 世界时钟（`world.day` / `world.minute`）与主线时钟保持同一时间。DM2 的 `advance_time` 和 `time_skip_result` 会同时推进主线时钟；如果旧存档里主线落后于世界，下一次 `tick` 会先对齐再推进，不会出现“world clock cannot move backwards”后主线只走了一半的状态。
- 移动、汇合、关闭分线时，目标线取所有相关线中较晚的时钟；关闭支线不会让返回的角色回到过去。创建带角色的新线也会继承这些角色来源线中的最晚时钟。
- 旧主线在人类角色移出后会立即按地点和在场角色改名，不需要等下一次加载；避免桌面上同时出现两条叫“主线”的线。
- `worldLog` 记录 `threadId`，DM2 可以按线读取后果。

### 任务

- 任务分两类：**主线任务**（`category:"main"`）是剧本核心剧情线和队伍主要目标，一个剧本通常有多个串行主线；**支线任务**（`category:"side"`）是从 NPC 处获得的委托。NPC 委托写 `giver`，默认归为支线；主线任务即使有委托人也应显式写 `category:"main"`。侧栏和任务弹窗按“主线任务 / 支线任务”分组显示；主线使用金色强调，支线使用冰蓝色强调。
- NPC 当面向人类发布任务时，DM 用 `quest add` 的 `offer:true` 记录 `giver` 和 `stages`。它不阻塞回合，只在聊天里生成任务卡；卡片的“接受 / 拒绝”按钮只把一句自然语言回复填进主输入框（不直接发送，也不直接改状态）。玩家通过同一个对话框发送后，DM 按实际表态用 `quest update` 设 active 或 declined。AI 仍然先 `round open` 决定，再直接 `add` 为 active 或 declined。
- 没有 `stages` 的旧任务会自动变成单阶段。多目标任务用 `targets` + `{target}` 拆分，例如 `stages:"找到 {target}"` + `targets:"Ned Pike,Tomm Brack,Elias Crane"` 会生成 3 个**并行**子目标（可以任意顺序完成）；`stages` 也支持用 `|` 分隔。没有占位符时，第一个阶段会展开为“目标：A / B / C”。
- `quest update` 用 `stage` + `stage_status` 推进单个阶段；最后一段完成会自动完成并归档，不需要额外调用。`done` / `fail` 直接归档；`notes` 只给 DM 看。
- 任务发布、接受/拒绝、子目标完成/失败、新增子目标、任务完成/失败和支线任务共享都会在对话里生成特殊任务卡，类似检定卡；这些卡片按线程和知情角色过滤，AI 支线的私密任务不会出现在玩家聊天里。
- 侧栏显示进行中任务、阶段清单和进度条；任务弹窗分“进行中 / 待决定 / 已归档”，显示委托人、奖励和阶段状态，不显示 DM 备注。
- `knownTo` 记录知情角色：主线任务默认包含人类；AI 在支线接的任务默认只有当时在场角色知道。`thread merge` / `thread move`（以及关闭支线时随角色返回）会把任务和所有在场角色同步到共享列表；新任务也会自动加入。
- **共享任务分线后各自推进**：系统为任务保留同一个 `rootId`，每条线拥有自己的阶段/状态副本；一边完成 A→B→D，另一边完成 A→B→E，不会互相覆盖。
- **汇合时系统自动合并所有分支**（玩家-AI 和 AI-AI 相同）：按阶段文本取并集，D/E 都保留；同一阶段按 `done > active > failed > pending` 合并，任务按 `active > completed > failed > declined` 合并。同步是系统行为，不表示队伍交换了情报，也不需要 DM 补“队伍如何得知”。剧情互斥（例如 D/E 只能选一个）由 DM 或专家 agent 用 `quest update` 裁决；合并状态会生成“任务同步”卡，AI 会收到一条系统记忆说明这次更新来自分线汇合。

### 跨线传讯

- 跨线联系只能通过 `contact` 工具。通道（link）定义两端、方向、即时/延迟/死信箱、隐私、保真度和成立条件；传讯（dispatch）是一次性的单向消息。传讯不会共享聊天、记忆、角色卡或位置。
- `contact send` 可以带 `body`，也可以带 `quest_ids`。带任务线时，系统会从发件人当前分支生成**完整任务线快照**（主线/支线分类、全部阶段、状态、委托人、奖励）；不包含 `notes`、`knownTo`、`mergeConflicts` 等内部字段。一条传讯最多带 8 条任务线。
- 任务线快照不会自动更新收件人。收件人必须在自己所在的线确认：AI 用 `round open`，人类用主输入框。只有明确接受后，DM 才调用 `contact resolve` 的 `accept`。
- `contact merge` 是非破坏性的：只把快照合并进收件人的分支，发件人分支保留；不复制 `notes` / `knownTo`。阶段按文本并集和 `done > active > failed > pending` 合并；任务终态优先于 `active`，两边终态互斥或收件人还有独有未完成阶段时写入冲突，交 DM 用 `quest update` 裁决。
- 收件人没有同 `rootId` 分支时不会自动创建任务；只展示完整任务线，需要接任务时由 DM 用 `quest add`。
- 传讯卡按 `threadId + witnesses` 过滤：发件人和收件人各看到自己那一侧；发件线不会自动收到送达/阅读回执。收件人接受后，收件线生成“任务已更新（经传讯确认）”任务卡，AI 记忆写明这是传讯确认，不是分线汇合。

### 循环

每次主线 DM 回合结束后，如果存在开放 AI 分线、主线玩家在等待，或两者都有：

1. **主线**：DM1 处理玩家行动；正常探索/社交在 `round resolve` 中推进时间，downtime 才用 `tick`。
2. **选事件**：所有开放 AI 支线和主线等待事件按时间排序。支线有 active AI 时用自己的 `clock`；全员等待时用最早的 `wait.until`；主线玩家 wait 时，主线 AI 心跳用 `clock`，没有 active AI 但有人等待时用最早的 AI `wait.until`。取时间最早的事件（12:00 在 12:10 和 12:30 之前）。
3. **软前沿**：如果主线当前时间（或玩家 wait 的 `until`）早于该支线事件，循环停止，等玩家输入。支线落后于前沿时可以追到前沿；同刻时可以跑一拍并最多领先 `sideLineMaxLead`。
4. **心跳**：支线跑一次 headless DM1 回合，玩家不在场；主线玩家 wait 时跑一次 **主线等待心跳**，玩家在场但被动，只能让 AI 行动。两者都用 `round open` 让 active AI 自己决定，并在审查回合 `round resolve`；等待中的角色不会被调用。
5. **继续最早事件**：处理完一条后重新排序。如果它仍然是时间最早的线，就继续处理它（例如 A 12:00 只 tick 到 12:10，B 12:30，A 仍是下一条）；当它和另一条线同刻时，优先给本轮还没处理过的线。没有每轮支线条数上限；`finishCycle` 只给实际处理过的线写 `lastCycleId`。

**wait 是角色级的**，不是整条线。`thread wait` 用 `character_ids` / `character_id` 指定休息、阅读或赶路的角色，`all_present:true` 让全队一起 wait。线时钟不前进，但同线其他 active 角色继续被心跳处理；轮值守夜就是典型场景：Aelira 睡到 02:00，Maro 守夜，Aelira 醒来后换 Maro 睡。

等待中的角色不能 `tick`，也不能被 `round open` 调用；需要提前叫醒用 `thread wake`（可指定角色）。全员 wait 的线会停在最早的 `until`，到点自动唤醒并跑一次心跳。move / split / merge / close 会打断被移动角色的 wait，并记录 `lastWakes` 原因，避免跨线时钟漂移。

**主线也可以 wait**：玩家声明在旅店休息/读日志时，DM 可以用 `thread wait` 挂起玩家角色。玩家 wait 期间，同线 AI 会收到主线等待心跳，支线也可以推进到 `until`；主线 `tick` 不能超过玩家的 `until`。随后主线时钟跳到 `until`，并生成一张“等待结束”时间提示。24 小时以上的主线长跳仍用 `request_time_skip`。

meta / 现状 / 复盘 / OOC 回合不跑调度：这类问题不推进时间、不掷骰、也不让支线 AI 额外行动，避免玩家只是问一句“现在什么情况”时后台世界继续运转。

设置 → 游戏里可以关闭后台时间线循环（支线心跳和主线等待心跳），设置支线最多领先主线的分钟数（默认 60）和单次 tick 上限（默认 60）。没有每轮处理条数上限；被中止的循环只结算已处理的线，不会强制把未处理线拉到主线。

### AI 计划与待办

- AI 玩家的回复必须包含 `INTENT`（下一步计划/目的）；简单反应 1–3 句，计划会议、分析或复杂抉择可以写 2–5 句。计划场景要把目标、步骤和风险/退路讲给队伍听。
- AI 玩家会按角色卡的 Personality / Notes / Background 说话：允许开玩笑、吐槽、嘴硬、抱怨、紧张或表现关心；情感表达不应牺牲 INTENT 的下一步计划。DM 不应把 AI 的回复要求成纯战术分析。
- AI 玩家可以在回复末尾用 `<plan_json>{"goal":"...","next":"...","risks":"..."}</plan_json>` 更新自己的长期计划；计划只给 DM 和该 AI 看，不进入玩家 UI。
- DM 调用 `round open` 时，scene 要写清时间地点、可感知细节、已知事实、角色状态/资源和眼前选择；计划会议要明确要求 AI 给出可执行计划，不能只问一句“你怎么办”。
- DM 可以用 `plan` 工具的 `list / set / clear` 纠错或推进计划。
- 支线未结算的后果用 `thread` 的 `pending` 记录；支线心跳会先处理这些待办，完成后标记 resolved。
- 长战役中，当 AI 记忆超过 80 条时，用 `memory` 的 `compact` 把旧记忆归档成一条摘要，保留最近 40 条左右。

Mock API 支持 `SPLITTEST` / `JOINTEST` 测试拆线与汇合；任意主线消息也会触发支线心跳，mock 会走一遍 `round open → thread summarize/pending → 支线叙述`。`SETTEST` 和 `LONGSKIPTEST` 仍用于测试世界回合和长时间跳跃。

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

存档在**浏览器模式**下保存在 IndexedDB（每场战役一个记录；API Key 不进入存档）；**本地服务模式**下直接写入 `saves/`（见「本地文件存档」）。也可以随时：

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

完整的“改什么 → 读哪里”、切片规则和构建/检查命令见 **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**；core 切片表和新增工具/schema 的步骤见 **[web/js/core/README.md](web/js/core/README.md)**。

```text
DnD-Open/
├─ content/
│  ├─ source/           # 运行时规则、DM 屏风、玩家规则（由 sync 生成）
│  └─ manifest.json     # 同步时间 + 文件哈希；--seed 时另有 seed/
├─ web/
│  ├─ index.html        # 模板（build 时内联）
│  ├─ css/app.css
│  └─ js/
│     ├─ core/          # 引擎：48 个有序切片，共享一个 IIFE
│     │  ├─ 00-base.js        # IIFE 开头、版本、跨切片常量
│     │  ├─ 05-utils.js       # 通用工具、时间/时钟、meta 检测
│     │  ├─ 10-dice.js        # 骰子解析与结果判定
│     │  ├─ 12-character.js   # 属性、角色卡、派生值、伤害/治疗
│     │  ├─ 13-inventory.js   # 物品、背包、装备
│     │  ├─ 14-reading.js     # 语言、书籍、阅读记录
│     │  ├─ 15-memory-plan.js # AI 记忆、计划、回复解析
│     │  ├─ 20-campaign-state.js # 状态路径、campaign、game
│     │  ├─ 30-worldfs-store.js  # World FS 存储
│     │  ├─ 31-worldfs-query.js  # World FS 查询
│     │  ├─ 32-world-log.js   # 聊天、session、世界日志、事件
│     │  ├─ 34-thread.js      # 分线、等待、可见性
│     │  ├─ 35-scheduler.js   # 多线循环调度
│     │  ├─ 36-thread-ops.js  # 建线、移动、主线重命名
│     │  ├─ 37-contact-normalize.js
│     │  ├─ 38-quest-merge.js # 任务分支与合并
│     │  ├─ 39-contact.js     # 传讯投递与确认
│     │  ├─ 40-tool-contact.js
│     │  ├─ 41-save.js        # 校验、备份、导出/导入
│     │  ├─ 42-content.js     # 内容索引与读取
│     │  ├─ 50-tool-dispatch.js   # 工具分派
│     │  ├─ 51-tool-state.js      # 掷骰/状态/tick/session 工具
│     │  ├─ 52-tool-quest.js
│     │  ├─ 53-tool-npc.js
│     │  ├─ 54-tool-thread.js   # thread 工具（含 merge）、时钟
│     │  ├─ 55-tool-character.js
│     │  ├─ 56-tool-inventory.js
│     │  ├─ 57-book-reading.js
│     │  ├─ 58-book-start.js
│     │  ├─ 59-tool-book.js
│     │  ├─ 60-tool-memory-plan.js
│     │  ├─ 61-tool-scene.js
│     │  ├─ 62-tool-world.js
│     │  ├─ 70-schema-core.js … 76-schema-index.js # DM/WORLD 工具 schema
│     │  ├─ 80-protocols.js   # DM / 文本协议、DM/世界工具目录
│     │  ├─ 81-content-brief.js
│     │  ├─ 82-prompt-world.js # WORLD_DM_PROTOCOL、世界 DM prompt
│     │  ├─ 83-prompt-dm.js
│     │  ├─ 84-prompt-player.js
│     │  ├─ 85-prompt-history.js
│     │  ├─ 90-markdown.js    # 安全 Markdown
│     │  └─ 99-exports.js     # DnD 导出表与 IIFE 收尾
│     ├─ api.js         # OpenAI-compatible / Anthropic 适配器、服务端转发
│     ├─ config.js      # 供应商模板、浏览器密钥库、脱敏配置、角色绑定解析
│     ├─ library-files.js # server 模式文件库适配器（/api/library/:kind）
│     ├─ save-files.js  # server 模式存档文件适配器（/api/saves）
│     ├─ save-store.js  # Store：IndexedDB/file 后端、迁移、回退、自动保存接口
│     ├─ scenario.js    # 剧本包 schema、库、专家 prompt、PDF 提取、战役落盘
│     ├─ character.js   # 角色卡 schema、角色库、角色专家
│     ├─ adapt.js       # 开始新战役 / 适配专家
│     └─ app/           # UI 切片；build 按文件名顺序拼成一个 IIFE
│        ├─ 00-base.js       # IIFE 入口、设置、IndexedDB、工具函数
│        ├─ 10-render.js     # 顶栏、侧栏、聊天、开场界面
│        ├─ 20-actions.js    # 事件分发、静态绑定、发送/开场
│        ├─ 30-turn.js       # DM 回合编排
│        ├─ 32-world-turn.js # 世界回合（DM2）
│        ├─ 33-party-turn.js # 队伍行动
│        ├─ 34-modals.js     # 通用弹窗
│        ├─ 35-save.js       # 存档/备份/导出
│        ├─ 40-scenario.js   # 剧本库与剧本专家
│        ├─ 50-character-library.js
│        ├─ 52-character-form.js
│        ├─ 54-character-wizard.js
│        ├─ 55-character-actions.js
│        ├─ 60-adapt.js
│        ├─ 70-api.js
│        ├─ 80-settings.js
│        ├─ 82-sheet.js
│        ├─ 83-item-icons.js # 背包图标
│        ├─ 85-add-character.js
│        ├─ 86-new-game-import.js
│        ├─ 88-content.js
│        └─ 99-boot.js
├─ library/             # server 模式用户数据；仓库自带样例
│  ├─ characters/       # <id>.json + .initialized
│  └─ scenarios/        # <id>/scenario.json + dm/ + players/ + .initialized（含三个示例）
├─ saves/               # server 模式用户存档（gitignored；<path>/save.json + <path>/scenario/）
├─ config/
│  ├─ providers.example.json  # 手动编辑模板（无真实 key）
│  └─ providers.json          # 本地密钥配置（gitignored，运行时创建）
├─ build.mjs            # 把内容和 UI 打包成单文件 dist/index.html
├─ server.mjs           # 静态服务器 + 配置/聊天/模型 + 搜索/读取 + 代理 + 文件库/存档
├─ tools/
│  ├─ sync.mjs          # 上游内容镜像
│  ├─ library-store.mjs # 文件库存储：id/路径/大小/标记
│  ├─ library-http.mjs  # /api/library 路由与错误映射
│  ├─ save-store.mjs    # 存档存储：相对路径沙箱/原子写/上限/标记
│  ├─ save-http.mjs     # /api/saves 路由与错误映射
│  ├─ convert-save.mjs  # web 存档 -> 原版目录
│  ├─ import-original.mjs # 原版目录 -> DnD-Open 完整存档
│  └─ mock-server.mjs   # 可选：本地 Mock API（npm run mock）
├─ test/                # node:test 核心测试
└─ dist/index.html      # 构建产物（提交到仓库，双击可玩）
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
