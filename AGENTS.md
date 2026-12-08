# AGENTS.md — 开发协议

> 面向本仓库的 coding agent；先读 `README.md`、`CONTRIBUTING.md`、`SYNCING.md`。
> 这是开发协议，不是游戏 DM 协议；游戏协议见 `web/js/core/80-protocols.js` 的 `DM_PROTOCOL`。

## 0. 硬性边界

1. **绝不修改 `../DnD/` 原版目录。** 它是只读上游；所有改动写在本仓库。
2. **不要手改生成物**：`content/source/`、`content/manifest.json` 由 `tools/sync.mjs` 生成；`content/seed/` 只在显式 `--seed` 时生成；`dist/index.html` 由 `build.mjs` 生成。
3. **不要引入运行时依赖 / CDN / 分析脚本 / 远程字体。** 目标是单文件、离线、零依赖。
4. **不要提交 API Key、个人存档、`.env` 或真实玩家数据。** 示例 seed 来自上游，发布前确认授权。
5. **不要把模型输出直接塞进 `innerHTML`。** 必须经过 `DnD.renderMarkdown`（先 escape）或 `escapeHtml`。
6. **文件库 API 仅限本机。** `/api/library/*` 只接受 loopback（不受 `DND_ALLOW_REMOTE=1` 放宽），写入必须经过 id 校验和 `library/<kind>/` 路径沙箱；不得把 API key、`config/providers.json`、`.env` 或真实玩家隐私写进 `library/`。`library/` 的角色/剧本是用户数据，不进入 `dist/` 或静态服务；内置 `rulesets/` 例外，由构建注入 core。
7. **存档文件 API 仅限本机。** `/api/saves/*` 同样只接受 loopback（`DND_ALLOW_REMOTE=1` 不放宽）并经过 `saves/` 相对路径沙箱；`saves/` 已 gitignore，是用户数据，不进入 `dist/` 或静态服务，也不要提交个人战役。

## 0.1 三层架构原则

这是整个项目的硬性原则，所有功能都必须遵守：

1. **系统层以 hard code 为主，维护一致的游戏机制。** 规则、状态转换、时间与进度、资源消耗、随机判定、存档规范化、信息隔离都由 `web/js/core/` 等系统代码实现；系统不解析自然语言，不做“看起来像某个动作”的猜测。例如阅读时长、进度、语言校验、检定/豁免、固定效果和物品转交后的可见性必须由系统结算，不能靠 DM 记忆或叙述维持。
2. **DM 层是灵活的 agent，也是玩家/AI 与系统之间的唯一桥梁。** DM 理解自由输入、判断可行性、决定谁参与、叙述后果，并把这些决定翻译成 `book` / `inventory` / `thread` / `character` 等工具调用。DM 可以做世界内的合理裁量，但不能绕过系统工具直接改状态。
3. **玩家/AI 层是自由输入，不直接接触系统层。** AI 玩家没有工具 schema，只能通过 SAY/DO/INTENT 表达意图；需要 AI 决定时必须先 `round open`，再由 DM 调用系统工具。人类玩家同样只通过对话框行动，不直接调用工具。
4. **UI 只展示和预填，不是系统入口。** 背包、角色卡、书籍卡等界面可以显示系统状态，也可以把一句自然语言填入输入框；但不得自动发送、不得直接开始阅读/装备/接受任务，也不得直接修改进度、完成状态、结果或发现内容。
5. **覆盖必须显式且可审计。** 系统默认按硬规则自动结算；DM 只有在特殊情况下才能用 `force`、`check_result`、`save_result` 等参数覆盖，并应带 `note`。系统仍做合法性校验并记录审计，不因覆盖而放弃一致性。
6. **禁止的捷径**：玩家/AI 直接调用系统工具；UI 直接改游戏状态；DM 用 `set_state` 绕过 `book` / `inventory` / `thread` 等专用工具；把系统内部字段（如未揭示的 `discoveries.prompt`、其他角色的阅读进度）塞进玩家 prompt。

一句话：**系统保证“规则一致”，DM 保证“世界灵活”，玩家/AI 只负责“想做什么”。**

## 0.2 Agent harness 优化原则

DnD-Open 是多 agent harness 变体（DM1/DM2、专家 agent、AI 玩家、工具层、上下文预算）；新增功能必须沿用 harness 的优化纪律：

1. **稳定块 / 动态块分离**：规则、工具目录、静态设定放稳定块；进度、时钟、当前线状态、待办放 `PROMPT_CACHE_MARKER` 之后的动态块。不要把每回合变化的数据写回稳定块。
2. **检索优先**：prompt 只注入当前线的最小必要摘要；完整目录、长文本、历史记录用专用查询工具按需读取。不要每回合 dump 全量 `state` 或全部作品/记录。
3. **工具 schema 瘦身**：参数说明保持短；详细规则放 `DM_PROTOCOL` 或按需读取的文档。新增工具先问“能不能复用现有工具”，不能把静态规则复制进每个字段描述。
4. **状态外置与确定性**：持久状态只通过工具写入；随机性走核心骰子；结算幂等；覆盖参数显式、带 `note`、可审计。聊天不是记忆。
5. **隔离**：DM、AI 玩家、人类玩家看到不同的上下文；支线和私密信息不进入错误视图；未揭示的 DM 字段不进玩家 prompt。
6. **有界上下文与错误**：记录数量、prompt 注入长度、工具结果都有上限；工具错误要可操作，不静默降级或无限重试。

## 1. 目录

| 路径 | 用途 |
|---|---|
| `web/index.html` | HTML 模板；`__APP_CSS__`、`__CORE_JS__` 等占位符由 build 替换 |
| `web/css/app.css` | 全部样式（暗夜 / 羊皮纸主题、响应式） |
| [`web/js/core/`](web/js/core/README.md) | UI-free 引擎：骰子、campaign 状态、角色、工具、prompt、Markdown、导入导出 |
| `web/js/api.js` | OpenAI-compatible / Anthropic 适配器、服务端转发、代理、错误 |
| `web/js/config.js` | 供应商模板、浏览器密钥库、服务端脱敏配置、角色绑定解析 |
| `web/js/http-client.js` | 共享浏览器 JSON 请求客户端：超时、content-type、错误映射 |
| `web/js/library-files.js` | 文件库浏览器适配器：`/api/library/:kind` 的 list/get/put/remove/init；只在 server 模式使用 |
| `web/js/save-files.js` | 存档文件浏览器适配器：`/api/saves` 的 list/get/put/remove/init；只在 server 模式使用 |
| `web/js/save-store.js` | `Store`：IndexedDB/localStorage、file 后端、首次迁移、回退、`subscribe` 与自动保存策略 |
| `web/js/scenario.js` | 剧本包 schema、剧本库、专家 prompt、PDF 提取、战役落盘；server 模式走文件库 |
| `web/js/character.js` | 独立角色卡 schema、角色库、角色专家 prompt、校验/导入导出；server 模式走文件库 |
| `web/js/adapt.js` | 第三级开局适配：剧本/角色/控制者评估、队伍建议、适配版角色 prompt |
| `web/js/app/` | UI 组件源码：DOM、IndexedDB、设置、API/剧本/角色/适配页、回合编排、`round` 回合、弹窗。按文件名排序拼接为 IIFE；中间文件不自包 IIFE |
| `prompts/` | 构建 prompt；见 `prompts/README.md` |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | 三层架构与数据流、源码切片树、改什么读哪里、构建/测试命令 |
| [`docs/rules/`](docs/rules/) | 按需读取的规则包；索引见第 4 节 |
| `library/` | 用户数据：server 模式的 `characters/`、`scenarios/` 与 `.initialized`；不进 `dist/`/静态服务。例外：内置 `rulesets/` 由构建注入 core |
| `saves/` | 用户数据（gitignored）：server 模式的 `<path>/save.json` + `<path>/scenario/` 目录包与 `.initialized` 标记；不进入构建/静态服务 |
| `config/` | 本地 `providers.json`（gitignored）；示例与说明可提交 |
| `build.mjs` | 内容 + UI → `dist/index.html` |
| `server.mjs` | 静态服务 + `/api/` 的 config、chat、models、search、fetch、proxy、library、saves |
| `tools/sync.mjs` | 上游镜像 |
| `tools/bundles.mjs` | 切片拼接的唯一入口：按数字前缀排序 + `join('')`；build、测试 harness、导入和结构检查共用 |
| `tools/prompts.mjs` | 注入 `prompts/*.md` 到 core |
| `tools/web-modules.mjs` | 顶层模块 manifest：占位符、文件、契约、依赖 |
| `tools/check-bundles.mjs` | 切片命名/行数/换行/重复顶层函数名/拼接语法检查 |
| `tools/check-docs.mjs` | 文档旧路径、坏链接、core 切片表、AGENTS 体积检查 |
| `tools/library-store.mjs` | 文件库纯 Node 存储：id 校验、路径沙箱、原子写、列表上限、迁移标记 |
| `tools/library-http.mjs` | `/api/library/*` 路由、body 上限、错误码映射；loopback 检查在 `server.mjs` |
| `tools/save-store.mjs` | 存档纯 Node 存储：相对路径沙箱、wrapper/裸 game、原子写、32MB/200/256MB 上限、迁移标记 |
| `tools/save-http.mjs` | `/api/saves/*` 路由、body 上限、错误码映射；loopback/同源检查在 `server.mjs` |
| `tools/convert-save.mjs` | web 存档 → 原版 `saves/` 结构 |
| `tools/import-original.mjs` | 原版 `saves/` → DnD-Open `dnd-open-save`（角色/世界/任务/NPC/session/rolls/记忆/剧本） |
| `tools/mock-server.mjs` | 端到端测试用的 OpenAI-compatible mock |
| `test/` | `node:test` 核心测试 |
| `BACKLOG.md` | 尚未实现的优化、验证和清理项；新想法先写这里再排期 |

`web/js/app/` 分片共享外层 IIFE：`00-base.js` 打开，`99-boot.js` 关闭，中间文件不自包；按数字前缀排序后由 `build.mjs` 拼接并检查语法。

## 2. 常用命令

```powershell
npm test
npm run check
node build.mjs
node server.mjs --open
node tools/sync.mjs --from ..\DnD --check
node tools/import-original.mjs ..\DnD\saves --out saves\imports\orlane.json
```

## 3. 修改流程

1. 确认改动属于哪一层：内容（上游同步）、引擎（core）、API（api）、UI（app/css）、工具（server/build/sync）。
2. 在 `web/` 改源码；不要改 `dist/`。
3. 跑测试；涉及 UI 的改动用 `node build.mjs` + 浏览器手动验证。
4. 更新 `CHANGELOG.md`（用户可见的行为变化）。
5. `node build.mjs` 生成新的 `dist/index.html`。

## 4. 规则索引表

详细规则按主题拆到 `docs/rules/`；改到相关区域时先读对应文件：

| 改什么 | 先读 |
|---|---|
| World FS、world 文件工具、世界资料可见性、`worldSeed` | [`docs/rules/world-fs.md`](docs/rules/world-fs.md) |
| 书籍、阅读进度、阅读检定、书卡 | [`docs/rules/reading.md`](docs/rules/reading.md) |
| 生存资源 | [`docs/rules/survival.md`](docs/rules/survival.md) |
| 工具/schema、DM prompt、内容检索、上下文预算、Markdown | [`docs/rules/tools-and-prompts.md`](docs/rules/tools-and-prompts.md) |
| 角色卡、开局适配、开局锁定 | [`characters.md`](docs/rules/characters-and-adaptation.md)、[`companions.md`](docs/rules/companions.md) |
| 背包、装备、图标、信息物品 | [`docs/rules/inventory.md`](docs/rules/inventory.md) |
| AI 玩家记忆、SAY/DO、重试、`round` 回合 | [`docs/rules/players.md`](docs/rules/players.md) |
| battle 轮、先攻、`round next`、结束 | [`docs/rules/battle-round.md`](docs/rules/battle-round.md) |
| meta 回合、`world_brief`、工具轮次、世界时钟/时间跳跃、时钟同步、headless | [`docs/rules/turn-and-meta.md`](docs/rules/turn-and-meta.md) |
| 分线、移动、汇合、等待、调度 | [`docs/rules/threads.md`](docs/rules/threads.md) |
| 旅行、路线、决策点、扎营/守夜 | [`docs/rules/travel.md`](docs/rules/travel.md) |
| 任务、分类、共享、跨线传讯 | [`docs/rules/quests-contacts.md`](docs/rules/quests-contacts.md) |
| 规则包、`rulesetId`、`DnD.Ruleset` | [`docs/rules/rulesets.md`](docs/rules/rulesets.md) |
| 角色/剧本文件库、迁移标记、只读回退、`/api/library` 安全 | [`docs/rules/library-files.md`](docs/rules/library-files.md) |
| 本地存档文件、path 身份、迁移、回退恢复、自动保存接口 | [`docs/rules/save-files.md`](docs/rules/save-files.md) |
| 剧本文件安全、SSRF、API key、导出擦除、遥测 | [`docs/rules/security-and-keys.md`](docs/rules/security-and-keys.md) |

## 5. 发布

- `package.json` version 与 `web/js/core/00-base.js` `VERSION` 同步。
- `dist/index.html` 重新构建。
- 检查 `LICENSE` / `NOTICE.md` / SRD attribution。
- 打 tag，附 `dist/index.html`。
