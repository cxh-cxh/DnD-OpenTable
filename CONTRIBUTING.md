# Contributing

感谢你愿意改进 DnD Open Table。这个项目刻意保持**零依赖、单文件、可离线**。

## 快速开发

```powershell
git clone <repo>
cd DnD-Open
npm test
node build.mjs
node server.mjs --open
```

浏览器端不需要安装任何包。测试使用 Node 内置 `node:test`。完整的源码地图见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

端到端测试可以另开一个终端：

```powershell
node tools/mock-server.mjs 8899
```

然后在应用里把 Base URL 配成 `http://127.0.0.1:8899/v1`，模型名任意。mock 支持：

- `Reply with the single word OK` → 测试连接
- `ROLLTEST` → DM 原生 `roll_dice` 工具调用
- `PLAYERTEST` → DM `round open`，player mock 返回 SAY/DO
- `TEXTTEST` → 文本工具协议（需把 DM 工具模式设为“文本”）

## 目录与边界

| 路径 | 规则 |
|---|---|
| `web/` | **源码**。所有 UI/引擎改动在这里。 |
| `web/js/core/` | 引擎切片（48 个有序文件，共享一个 IIFE）。切片表见 [`web/js/core/README.md`](web/js/core/README.md)。 |
| `web/js/app/` | UI 切片（共享另一个 IIFE）。切片表与 action 归属见 [`web/js/app/README.md`](web/js/app/README.md)。 |
| `test/` | `node:test` 测试；`test/core/` 按域拆分，`test/helpers/` 放加载器与共享夹具。 |
| `tools/bundles.mjs` | 唯一的切片拼接入口；build、测试和存档导入都用它。 |
| `tools/check-bundles.mjs` | 切片命名、行数、换行、重复函数名和拼接语法检查。 |
| `tools/check-docs.mjs` | 文档旧路径、本地链接和 core 切片表检查。 |
| `tools/library-store.mjs` | 文件库纯 Node 存储：id 校验、路径沙箱、原子写、列表上限、`.initialized` 标记。 |
| `tools/library-http.mjs` | `/api/library/*` 路由、10MB body 上限、错误码映射；loopback 检查在 `server.mjs`。 |
| `tools/save-store.mjs` | 存档纯 Node 存储：相对路径沙箱、wrapper/裸 game、原子写、32MB/200/256MB 上限、`.initialized` 标记。 |
| `tools/save-http.mjs` | `/api/saves/*` 路由、32MB body 上限、错误码映射；loopback/同源检查在 `server.mjs`。 |
| `web/js/library-files.js` | server 模式文件库浏览器适配器；`config.js` 之后、`scenario.js` / `character.js` 之前加载。 |
| `web/js/save-files.js` | server 模式存档浏览器适配器；在 `library-files.js` 之后、`save-store.js` 之前加载。 |
| `web/js/save-store.js` | `Store`：IndexedDB/localStorage、file 后端、首次迁移、回退、`subscribe` 与自动保存策略。 |
| `library/` | **用户数据**。server 模式下的角色 JSON、剧本目录包；不是生成物，不被静态服务。不要提交密钥或个人隐私数据。 |
| `saves/` | **用户数据（gitignored）**。server 模式下的战役存档 JSON；不是生成物，不被静态服务；不要提交个人存档。 |
| `build.mjs` | 把 `web/` + `content/` 打包成 `dist/index.html`。 |
| `dist/index.html` | **生成物**。不要手改；提交前重新 build。 |
| `content/source/` | **生成物**。由 `tools/sync.mjs` 从上游镜像，不要手改。 |
| `content/seed/` | **可选生成物**。仅在 `tools/sync.mjs --seed` 时从上游镜像示例存档。 |
| `content/manifest.json` | 同步哈希。由 sync 生成。 |
| `server.mjs` | 本地静态服务 + `/api/config`、`/api/chat`、`/api/models`、`/api/search`、`/api/fetch`、CORS 代理、`/api/library` 和 `/api/saves`。 |
| `config/` | `providers.json` 是本地密钥文件（gitignored）；示例和说明可提交。 |
| `tools/` | 同步、存档转换、mock API、结构/文档检查。 |

**永远不要修改 `../DnD/` 原版目录。** 上游是只读输入。

## 改代码时的检查清单

- 新工具：在 `web/js/core/5x-tool-*.js` 实现，在 `50-tool-dispatch.js` 的 `executeTool` 分派，并在 `70`–`74` 对应的 schema 切片里加 schema；补测试。
- 骰子格式：保持与 `tools/dice.mjs` 的记录结构兼容（`id/ts/expression/reason/mode/count/results/parts/total/nat20/nat1`）。
- 状态结构：保持与原版 `campaign.json` 兼容；web 额外字段放在 game 对象，不要污染角色卡。
- Prompt：DM 协议在 `web/js/core/80-protocols.js`，DM prompt 组装在 `83-prompt-dm.js`；玩家信息隔离在 `84-prompt-player.js` 的 `buildPlayerSystemPrompt` / `buildPlayerUserMessage`。改动后检查 **玩家 prompt 绝不能包含 `dm/` 秘密**。
- API：请求适配器改 `web/js/api.js`；供应商模板、密钥库、配置脱敏和绑定解析改 `web/js/config.js`。不要引入 SDK。
- 剧本：schema / 库 / 专家 prompt / PDF / 落盘改 `web/js/scenario.js`；示例和用户剧本都放 `library/scenarios/<id>/`（`scenario.json` + `dm/`/`players/`），构建不再嵌入剧本。开局时剧本包复制进存档。剧本页不得创建角色，剧本包不得预设玩家角色。
- 角色：角色卡 schema / 角色库 / 角色专家 prompt / 校验改 `web/js/character.js`。角色卡必须独立于剧本；加入战役时要复制，角色专家只能读取玩家可见的剧本材料。
- 文件库：server 模式的存储/迁移/只读回退在 `web/js/scenario.js` 和 `web/js/character.js`，HTTP 适配器在 `web/js/library-files.js`，目录包读写/路径校验在 `tools/scenario-package.mjs`，服务端路由和磁盘操作在 `tools/library-http.mjs` / `tools/library-store.mjs`。改路由时保持 `GET/PUT/DELETE /api/library/:kind/:id`、`POST /api/library/:kind/init`，并保留 loopback 检查、id 白名单、`library/<kind>/` 路径沙箱、10MB body / 角色 8MB / 剧本包 8MB / 500 条列表上限。不要把 `library/` 变成静态目录，也不要从文件 API 读写 `config/`、`saves/` 或任意 URL。
- 本地存档：file/browser 模式、首次迁移、回退和自动保存接口在 `web/js/save-store.js`，HTTP 适配器在 `web/js/save-files.js`，序列化在 `web/js/core/41-save.js` 的 `exportLocalSave` / `readSaveGame`，服务端目录包和磁盘操作在 `tools/save-store.mjs` / `tools/save-http.mjs`，路径/文件校验在 `tools/scenario-package.mjs`。保持 **path 是身份**、`save.json` 不内嵌 `scenario.files`、旧 `.json` 仅在下次保存时迁移并备份、`.initialized` 只由 `POST /api/saves/init` 创建、网络/403/5xx 回退而 400/413/415/422 硬错误，以及 `/api/saves/*` 的 loopback + `saves/` 路径沙箱 + 32MB body/200 存档/256MB 列表上限。不要在 file 模式静默写 IndexedDB，不要把 `saves/` 静态服务或提交个人存档。
- 开局适配：评估 / 队伍建议 / 适配版角色 prompt / 开局落盘改 `web/js/adapt.js`。必须有且仅有 1 名玩家控制角色；适配专家只能读取玩家可见的剧本材料；适配版必须保存为新卡。
- 密钥边界：provider key 只能出现在 `config/providers.json`（服务端）或 `dnd-open.providers.v1`（浏览器）；绝不能进入游戏状态、prompt、聊天、日志、诊断或导出。
- 联网研究：`/api/search`、`/api/fetch` 必须保留本机/同源和 SSRF 检查；不要允许 `config/`、内网地址或任意本地文件。
- UI：不要用 `innerHTML` 直接插入模型输出；先过 `renderMarkdown` 或 `escapeHtml`。
- 安全：不要加 CDN、分析脚本、远程字体或任何会外发的资源。
- 无障碍：交互元素用 `<button>` / `<label>`；保留键盘操作（Enter 发送、Esc 关闭/停止）。

## 测试

```powershell
npm test                          # node --test
node tools/check-bundles.mjs      # 切片命名、行数、重复函数名、拼接语法
node tools/check-docs.mjs         # 文档路径与链接
node build.mjs                    # 拼接 core/app、做语法检查并生成 dist/index.html
node --check web/js/api.js        # 独立模块（不在切片 bundle 里）
node --check web/js/config.js
node --check web/js/library-files.js
node --check web/js/save-files.js
node --check web/js/save-store.js
node --check web/js/scenario.js
node --check web/js/character.js
node --check web/js/adapt.js
node --check tools/library-store.mjs
node --check tools/library-http.mjs
node --check tools/save-store.mjs
node --check tools/save-http.mjs
node --check server.mjs
```

`web/js/core/` 和 `web/js/app/` 都由 `tools/bundles.mjs` 按文件名顺序拼接；不要逐个对切片跑 `node --check`，用 bundle 检查覆盖整包语法。

测试覆盖：骰子解析/优势/keep-highest、角色派生数值、状态路径、工具写入、内容读取、玩家 prompt 隔离、Markdown XSS、导出/导入往返、API 适配器转换、服务端转发、供应商模板、配置脱敏、密钥擦除、剧本 schema/库/内容合并/无角色战役/PDF 提取、角色卡 schema/校验/库往返/跨战役复制/角色专家 prompt 隔离/回合解析、背包物品迁移/添加/转移/消耗/装备类型推断/装备与卸下/信息物品追加/多行地图保留、AI 局内记忆/记忆工具/跨局隔离/记忆归档、世界时钟/legacy 时段迁移/tick/beat 与世界回合阈值/长跳三级链/世界日志/事件/简报/NPC 场景锁/DM2 工具隔离/世界状态校验/世界备份恢复、分线迁移/主线识别/拆线/移动/汇合/目击过滤/线程时钟/跨线工具拒绝/分线备份导出/玩家信息栏灰显侧线角色与 NPC/支线 pending/round/计划/AI 计划解析/循环 pre-tick 与 sync/支线 tick 上限/任务与时钟按线隔离/开局后角色与控制者锁定、prompt 稳定块与缓存标记/按需内容检索/全量注入回退/Anthropic 缓存块与 OpenAI 标记剥离、适配评估解析/唯一主控/玩家可见信息隔离/适配版卡生成/开局组队、文件库列表/写入/删除/迁移标记/路径穿越/大小上限/文件名 id/HTTP 路由与错误码/客户端适配器/首次迁移与部分失败重试/只读回退/刷新恢复、本地存档文件 list/get/put/delete/init/路径沙箱/大小与数量上限/wrapper 与裸 game/HTTP 路由与错误码/客户端适配器/file 模式 path 身份与重复 id/首次迁移/IndexedDB 恢复条目/回退与 4xx 硬错误/刷新恢复/`exportLocalSave` 保留 backups/`meta.savePath` 盖章与剥离/自动保存订阅。

## 内容同步

```powershell
node tools/sync.mjs --from ..\DnD --check
node tools/sync.mjs --from ..\DnD
```

详见 [SYNCING.md](SYNCING.md)。

## Pull Request

- 保持改动聚焦；不要把 `dist/index.html` 的巨大 diff 和逻辑改动混在一起（可以先逻辑 commit，再 build commit）。
- 描述改了什么、为什么、如何测试。
- 涉及 prompt/信息隔离的改动请附一段“玩家 prompt 不应包含什么”的说明。
- 不要提交 API Key、个人存档、`.env`、`config/providers.json` 或真实战役数据。`library/` 默认可以提交，但提交前确认里面没有密钥或真实玩家隐私；不想提交个人角色时把 `library/` 加进 `.gitignore`。提交前跑一次 `git status` 检查。

## 行为准则

这是一个跑团工具。讨论规则、设计和代码时对事不对人；不欢迎骚扰、歧视或剧透骚扰。安全工具（停/淡出、PvP 同意、儿童伤害镜头避开）是产品的一部分，不接受移除。
