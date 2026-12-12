# 本地文件库（server 模式）

> 角色库、剧本库在**本地服务模式**下以文件为唯一真相：`library/characters/*.json`、`library/scenarios/<id>/`。浏览器模式（`file://` 或普通静态托管）继续使用 IndexedDB，两套存储不双向镜像。用户说明见 [`library/README.md`](../../library/README.md)。

## 1. 模式判定与启动顺序

- `DnD.ApiConfig.info().mode === 'server'` 表示由 `server.mjs` 提供页面；同时存在 `DnD.FileLibrary` 时启用文件模式。
- `99-boot.js` 先 `await DnD.ApiConfig.init()`，再并行初始化 `Store`、`DnD.Scenario`、`DnD.Character`。文件适配器必须在 `config.js` 之后、`scenario.js` / `character.js` 之前加载（`__LIBRARY_FILES_JS__`）。
- 测试或静态环境没有 `DnD.ApiConfig` / `DnD.FileLibrary` 时自动回退浏览器存储，现有测试行为不变。
- `web/js/scenario.js` 和 `web/js/character.js` 的 `info()` 暴露 `storage`、`fileMode`、`readOnly`、`fileRoot`、`warning`、`warnings`、`truncated`；UI 只负责显示，不直接改文件。

## 2. 目录与文件格式

```text
library/
  characters/
    <id>.json
    .initialized        # 迁移完成标记（隐藏空文件）
  scenarios/
    <id>/
      scenario.json     # 大纲/元数据；不内嵌 Markdown 正文
      dm/**.md|txt
      players/**.md|txt
    .initialized
  README.md             # 用户数据说明，可提交
```

- 角色仍是 `<id>.json`；剧本是**目录包**。`scenario.json` 只存 `format/version/id/title/premise/playerIdentity/start/seed/worldSeed/sessionPlan/origin/createdAt/updatedAt` 等大纲字段，`files` 正文放在 `dm/`、`players/` 下的真实文件里。`playerIdentity` 是玩家队伍的固定身份/权限，开局写入 `campaign.playerIdentity`，并注入 DM 与 AI 玩家 prompt。
- 文件内容是**规范化后的内层对象**，不写导出包装、不写 `exportedAt`；`createdAt` / `updatedAt` 保留。规范化条目本身可带顶层 `format` / `version`，所以不需要再包一层。
- `{ format, version, character|scenario }` 包装只是 `PUT` / 导入的**传输信封**：`DnD.FileLibrary.put()` 发送包装，服务端 `validatePayload` 解包后落盘；`GET` / `list` 返回的 `item` 是内层对象，客户端不再解包。
- id 必须匹配 `^[a-z0-9][a-z0-9._-]{0,120}$`；`init` 保留；`.`、`..`、斜杠、反斜杠、控制字符、Windows 设备名（`CON`、`NUL`、`COM1`…）都拒绝。客户端生成 id 时用 `DnD.slugify` 等安全规则，写不进去就报错，不静默改名。
- 旧版 `library/scenarios/<id>.json`（`files` 内嵌）继续可读；保存/删除时清理旧文件，转换工具见 `tools/migrate-scenario-packages.mjs`。
- 目录名 stem 是规范 id；`scenario.json` 内 id 不一致时以目录名为准，并记 `internal id differs from filename`。
- 剧本文件路径只允许 `dm/`、`players/` 下的 `.md`/`.txt`；单包最多 48 个文件、单文件 200,000 字符、总计 500,000 字符、总计 8MB。`scenario.json` 的 `fileList` 记录写入时的文件清单；读取时缺文件只 warning，不自动用别的来源覆盖。
- 内置剧本不再存在；仓库自带两个公开样例包（《五日驿路》《围攻》）作为普通文件库条目，可编辑、复制、删除。

## 3. 首次迁移与 `.initialized`

每个 kind 目录下的 `.initialized` 是空标记：

1. `init()` 调 `backend.list()`；`initialized:true` 时文件是唯一真相，不读 IndexedDB。
2. 未初始化时读取旧 IndexedDB 条目（旧数据只作迁移来源，不删除）：
   - 同 id 文件已存在：比较原始 `updatedAt`；旧条目更新才 `put`，文件更新或相同则保留文件。
   - 没有同 id 文件：`put`。
   - 只有文件、没有旧条目的条目保留。
3. 全部写入成功后调 `POST /api/library/:kind/init` 创建标记；任一步失败都不创建标记，旧 IndexedDB 保留，下次 `init` / 刷新按同一流程幂等重试（同 id 覆盖，不会重复）。
4. `PUT` **不创建**标记；只有 `POST .../init` 创建。这样部分迁移不会把未完成目录误标为已初始化。
5. 列表 `truncated:true`（超过 500 项）且未初始化时拒绝迁移，进入只读模式，避免覆盖没看到的文件。

标记存在时空目录就是空库：用户删光文件后不会再次从 IndexedDB 复活条目。

## 4. 保存、删除与刷新

- `save()` 先 `normalize`，文件模式只调用 `backend.put` 成功后更新 `state.user`；不写 IndexedDB。`duplicate`、`importJson`、专家生成、修订都走 `save()`。剧本保存会写目录包：`scenario.json` + `dm/`/`players/` 文件。
- `remove()` 文件模式先 `backend.remove(id)`，成功后更新内存列表。服务端删除不存在的文件返回 `{ ok: true, removed: false }`；剧本会删除整个目录并清理同 id 旧 `.json`。
- `reload()` 供「刷新文件库」按钮和迁移重试使用：重新 `list()`、normalize，成功才清除只读；不写标记、不重复迁移已初始化目录。
- 文件模式没有实时文件监听；外部改文件后点「刷新文件库」或刷新页面。剧本文件在 `dm/`、`players/` 里可以直接编辑。

## 5. 失败语义（只读回退）

文件 API 在 `init()` / `reload()` 失败时进入**只读文件模式**，不把 IndexedDB 当作文件库显示，也不回退写入：

- `storage = 'files (unavailable)'`、`fileMode = true`、`readOnly = true`、`user = []`；
- `warning` 写明错误和“修复后点刷新文件库”；
- `save` / `remove` 抛错，状态不变；UI 显示警告并禁用写操作。
- 修复服务或权限后点「刷新文件库」，`reload()` 成功即清除 `readOnly` 并加载文件。

这样避免“以为保存成功、下次启动却消失”。浏览器模式不受影响，仍是 IndexedDB（localStorage 兜底）+ 导入/导出。

## 6. 服务端 API 与安全

路由（`server.mjs` → `tools/library-http.mjs` → `tools/library-store.mjs`）：

| 方法 | 路径 | 行为 |
|---|---|---|
| `GET` | `/api/library/:kind` | `{ initialized, items: [{id,item}], warnings, truncated }` |
| `GET` | `/api/library/:kind/:id` | `{ id, item }`；不存在 404 |
| `PUT` | `/api/library/:kind/:id` | 角色写 `<id>.json`；剧本写 `<id>/` 目录包；返回 `{ ok, id }`；不创建标记 |
| `DELETE` | `/api/library/:kind/:id` | 删除文件；不存在也成功 |
| `POST` | `/api/library/:kind/init` | 创建 `.initialized`，幂等 |

- `kind` 只能是 `characters` / `scenarios`；`id` 过正则和 Windows 设备名检查，不允许路径分隔符。`readItem` / `writeItem` / `deleteItem` 都通过 `itemPath` → `confinedPath` 解析目标：`path.relative(kindDir, target)` 必须非空、非绝对、不以 `..` 开头，作为路径沙箱的纵深防御。
- 文件 API **只接受 loopback**（`127.0.0.1` / `::1` / `::ffff:127.0.0.1`），即使 `DND_ALLOW_REMOTE=1` 也不放宽；同时经过 `localApiGuard` 的同源检查。
- `PUT` 要求 JSON 对象且形状匹配 kind（角色有 `name` 或角色包装；剧本有 `title` / `files` 或剧本包装），不匹配 422；请求体上限 10MB，角色单条 8MB，剧本包总计 8MB/48 文件/500k 字符，列表 64MB，最多 500 条。剧本的 `files` 可以内联传输，服务端拆成真实文件。
- `PUT`、`DELETE` 和 `POST /init` 要求 `content-type: application/json`（允许带 charset），否则 415；`GET` 不要求。
- 写文件用同目录临时文件 + rename；Windows 拒绝覆盖时先删目标再 rename，最后退回直接写。错误返回 4xx/5xx 和可操作文本；500 不泄露内部路径。
- `library/characters/` 与 `library/scenarios/` 不被静态服务；只有 `/api/library/*` 能访问。不读取 `config/`、`saves/` 或任意 URL。
- 文件里**不得出现 API key、`config/providers.json`、真实玩家隐私数据**；现有导出擦除逻辑仍适用于导出和诊断。不要把角色/剧本库注入 prompt、`dist/index.html` 或静态响应。内置规则包 `library/rulesets/` 是唯一例外，由 `tools/rulesets.mjs` 在构建时注入 core。
- `GET /api/health` 返回 `library: true`，可用于探测；客户端当前不读取该字段。`DND_LIBRARY_ROOT` 可覆盖测试根目录。

## 7. 测试要求

改动文件库时至少保留并通过：

- `test/library-store.test.mjs`：角色 list/put/delete/init；剧本目录包 list/read/write/delete、文件拆分、旧 JSON 兼容、同 id 优先级、路径穿越与 `scenarioPackagePath` / `confinedPath` 沙箱、非法 kind/id、`init` 保留、损坏 JSON / 错误 shape 跳过并 warning、`PUT` 不创建标记、`POST init` 幂等、8MB/64MB/500 条上限、Windows 设备名。
- `test/library-http.test.mjs`：路由、方法限制、10MB body、422/413/405/500 映射、内容类型、标记语义。
- `test/library-files.test.mjs`：客户端适配器 list/get/put/remove/init、传输包装格式、id 编码、错误状态与文本。
- `test/character.test.mjs` / `test/scenario.test.mjs`：首次迁移、部分失败重试、初始化后文件为准、文件名 id 覆盖、save/remove 只走 backend、写失败状态不变、只读回退与 reload 恢复、truncated 拒绝迁移。
- `test/action-ownership.test.mjs`：`scenario-refresh` / `character-refresh` 仍归 40/50 切片。
- `node tools/check-bundles.mjs`、`node tools/check-docs.mjs`、`node --test` 全部通过；改 UI 后跑 `node build.mjs` 并手动验证 server / 浏览器两种模式。
