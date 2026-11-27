# 本地文件存档（server 模式）

> **何时读我**：修改 `saves/` 文件存储、`/api/saves` 路由、`Store` 的 file/fallback 分支、首次迁移或自动保存接口时。
> **关联源码切片**：`web/js/save-store.js`、`web/js/save-files.js`、`tools/save-store.mjs`、`tools/save-http.mjs`、`web/js/core/41-save.js`、`web/js/app/00-base.js`、`web/js/app/35-save.js`。

## 1. 模式与真源

- **只有 server 模式**（`DnD.ApiConfig.info().mode === 'server'`，由 `server.mjs` 提供页面）使用 `saves/<path>/` 目录包。`save.json` 是正式存档，`scenario/` 是开局复制进存档的真实剧本文件；新建、自动保存、手动保存、删除都直接读写它们。
- **浏览器模式**（`file://`、普通静态托管）完全不变：IndexedDB（`dnd-open-table` / `games`，打不开时 localStorage 兜底）+ 导入/导出；`saves/` 与 `/api/saves` 不参与，剧本继续内联在 IndexedDB 对象里。
- `web/js/app/99-boot.js` 先 `await DnD.ApiConfig.init()`，再 `await Store.init()`；`Store` 由 `web/js/save-store.js` 的 `DnD.createSaveStore` 创建，文件后端是 `DnD.SaveFiles.create()`。
- 文件模式**不写 IndexedDB**，只有首次迁移和网络/5xx 回退例外（见第 4、5 节）。

```text
server:   saveGameNow → Store.put → DnD.SaveFiles.put
          → PUT /api/saves/item?path=<相对目录> → tools/save-http.mjs
          → tools/save-store.mjs → saves/<相对目录>/save.json
                                  + saves/<相对目录>/scenario/...

browser:  saveGameNow → Store.put → IndexedDB (localStorage fallback)
```

## 2. 目录与文件格式

```text
saves/
  <save-path>/
    save.json                  # dnd-open-save 包装；game.scenario 不含 files 正文
    scenario/
      scenario.json            # 开局复制来的大纲/元数据
      dm/**.md|txt
      players/**.md|txt
  imports/
    reptile-god-of-orlane/     # 旧 imports/reptile-god-of-orlane.json 保存时迁移到这里
  .backups/<timestamp>/...     # 旧单文件迁移前的备份（隐藏目录，不参与列表）
  .initialized                 # 首次迁移完成标记（隐藏空文件，只由 init 创建）
```

- 路径是 `saves/` 下的**相对目录路径**（正斜杠，允许子目录）；目录路径不能以 `.json` 结尾。旧版 `*.json` 路径继续作为兼容别名。最长 512 字符；拒绝绝对路径、盘符、反斜杠、`:`、控制字符、`..`/`.` 段、点文件、`backups/`、临时文件（`.tmp-`、`.tmp`）和 Windows 设备名（`CON`、`NUL`、`COM1`…），也拒绝以空格/点结尾的段。
- `save.json` 是 `dnd-open-save` 包装，包含完整 `game`，但 `game.scenario.files` 在落盘时被移除。剧本正文放 `scenario/` 下的真实文件；`scenario/scenario.json` 不含 `files`，只带 `fileList` 清单。
- 旧版单文件 `saves/<path>.json` 仍可读，`game.scenario.files` 仍可内联；下一次保存会迁移成目录包，旧文件移到 `.backups/`。
- `scenario/scenario.json` 损坏时仍读取可读的 `dm/`/`players/` 文件并记 warning；`scenario/` 整个缺失时下一次保存会从内存里的 `game.scenario.files` 重建。
- 同 stem 的 `foo.json` 只作为 `foo/` 的兼容别名；目录包存在时 GET/PUT/DELETE `foo.json` 都作用于 `foo/`，不会写回旧文件。

```json
{
  "format": "dnd-open-save",
  "version": 1,
  "exportedAt": "2026-11-20T00:00:00.000Z",
  "app": { "name": "DnD Open Table", "version": "0.31.0" },
  "game": { "...": "...", "scenario": { "id": "quest", "title": "Quest" } }
}
```

- 写入用 `DnD.exportLocalSave(game)`：深拷贝 → `scrubSecretFields`（删除 `apiKey` / `api_key` / `authorization` / `x-api-key` / `extraHeaders` 等 credential 字段）→ 只删除 `meta.savePath`。**保留** `backups`、chat、rolls、sessions、worldFs；**不做** `scrubSecretValues` 文本擦除（会把玩家文本误伤），也不清空 backups。
- 手动「导出完整存档」仍用 `DnD.exportSave`：清空 `backups`、擦除 credential 字段并用当前密钥值做文本擦除。它是有损的分享导出，**不能**拿去写 `saves/`。
- 读取接受 wrapper、`dnd-open-game` 裸对象，或带 `state` + `characters` 的裸 game；`DnD.readSaveGame` 用 `ensureGame` 规范化并保留 `id`。无法识别的格式报可读错误。

## 3. 路径身份与 `meta.savePath`

- **file 模式的身份是目录相对路径**，不是 `game.id`。`game.id` 只是游戏内部 id；同一 id 可以存在于多个存档目录（例如手工复制的备份），列表、打开、删除、active key 都按 path 区分。UI 的 `open-game` / `delete-game` 在 file 模式传 `data-path`，浏览器模式仍传 `data-id`。
- `Store.list()` 给每个目录包盖章 `game.meta.savePath = <实际相对目录>`。文件内容里的 `meta.savePath` **永不采信**：复制/导入的文件可能带着旧路径，照抄会覆盖别的存档。
- 写入时从序列化副本中移除 `meta.savePath`（`exportLocalSave`）以及 `meta.source` / `meta.recoveryKey` / `meta.recoveryPath`（`store` 的 `fileWriteCopy`）；真实来源（`seed` / `scenario` / `import`）保留。
- `DnD.importSave` 清空 `meta.savePath`；导入后第一次保存写新的顶层 `<new-id>/` 目录，不覆盖导入来源。
- 恢复条目使用 `meta.savePath = ''`、`meta.source = 'indexeddb'`、`meta.recoveryKey = 'idb:<id>'`，可选 `meta.recoveryPath = <原目录相对路径>`。恢复条目的身份键是 `idb:<id>`；保存它不会写回 `recoveryPath`。

## 4. 首次迁移与 `.initialized`

`.initialized` 只由 `POST /api/saves/init` 创建；`PUT` 永远不创建它。

`Store.init()` 文件模式流程：

1. `DnD.SaveFiles.list()` 列出全部目录包和旧单文件。
2. `initialized:true`：文件是唯一真相，不读 IndexedDB。
3. 未初始化：读取旧 IndexedDB `games`，**按 `game.id` 在全部已列存档中匹配**（不是按 path）：
   - 找到同 id：优先顶层 `<id>/` 目录包，其次 `<id>.json`；否则取 `updatedAt` 最新的条目，并在 `warning` 里记录重复 id。只在旧条目 `updatedAt` **严格更新**时写回该 path，否则保留文件。
   - 没找到：写顶层 `<id>/` 目录包。
   - 只有文件、没有旧条目：保留文件，不删除。
4. 全部写入成功后 `POST /api/saves/init` 写标记；失败不写标记，下次启动按同一流程幂等重试（同 id 覆盖，不会重复创建）。
5. `truncated:true`（文件超过 200 个，或序列化列表超过 256MB）且未初始化时跳过迁移并显示 warning，避免覆盖没看到的文件。

迁移不会删除旧 IndexedDB 记录（有意保留为恢复入口）。初始化后：同 id 仍有文件时，只有比最新文件更新的记录才作为恢复条目出现；如果同 id 的所有文件都不存在（例如外部删除），IndexedDB 记录会直接列为恢复条目（见第 5 节）。

## 5. 失败分类、回退与恢复条目

`Store` 按 HTTP 状态分类（网络错误 `.status = 0`）：

| 情况 | 处理 |
|---|---|
| 网络错误 / 超时（0）、`403`、`5xx` | **可恢复回退**：本次会话切到 IndexedDB，`storage = 'indexedDB (fallback)'`，持久 warning。`Store.put` resolve，`saveGameNow` 视为已保存到浏览器，但 UI 明确显示“未写 `saves/`”。`list()` 成功一次（点「刷新本地存档」）即退出回退。 |
| `400` / `413` / `415` / `422` | **硬错误**：不回退，保持 file 模式；`Store.put` reject，`saveGameNow` 报错并保留 `APP.saveError`。自动保存只提示一次，直到手动保存/刷新。 |

- 回退期间写入的存档在记录上标记 `meta.source = 'indexeddb'`。下次以 file 模式启动时，`Store.list()` 把只存在于 IndexedDB 的战役追加为恢复条目：`meta.recoveryKey = 'idb:<id>'`、`meta.savePath = ''`、可选 `meta.recoveryPath`。同 id 的目录条目仍照常列出；同 id 仍有目录时，只有比最新目录更新的 IndexedDB 记录才显示，**如果同 id 的所有目录都不存在，IndexedDB 记录也会显示为恢复条目**。
- **同一次回退会话内**：`APP.game` 保留原 `meta.savePath`。服务恢复后刷新并保存，会写回原目录（例如 `imports/foo`）。
- **删除不是保存**：文件 API 不可用（网络/403/5xx）时，删除存档目录会直接报错，不会回退到只删除浏览器副本；请服务恢复后重试。
- **重启后**：恢复条目的 `savePath` 已清空，打开并保存会写入新的顶层 `<id>/` 目录包，并删除对应 IndexedDB 记录。这是有意为之：原目录可能在回退期间被外部修改，不能用旧进度覆盖。
- `init()` 时文件 API 失败（网络/`403`/5xx）同样进入回退；`Store.list()` 先读 IndexedDB 供继续玩。文件 API 恢复后点「刷新本地存档」切回 file 模式。回退改动不会自动合并回目录。
- 这与角色/剧本库的“只读回退”不同：存档不能只读，否则玩家会丢进度；折中是“可继续写浏览器 + 明确警告 + 可恢复条目”。

## 6. 刷新、删除与外部修改

- **刷新**：存档弹窗的 `⟳ 刷新本地存档`（action `save-refresh`，只在 file 模式显示）调用 `refreshGames()` → `Store.list()` 重新列目录，不整页刷新；没有实时文件监听。
- **重新读取剧本文件**：存档弹窗的 `重新读取剧本文件`（action `reload-scenario-files`）读取当前目录的 `scenario/`，只替换 `APP.game.scenario.files`，不覆盖战役状态、聊天或未保存草稿。外部改 DM Markdown 后用这个动作即可生效。
- 外部删除**非当前**目录：刷新后条目消失。纯 file 模式创建、没有 IndexedDB 副本的存档会彻底消失；迁移或回退留下的 IndexedDB 副本不会被迁移删除，如果同 id 的所有目录都不存在，就会以 `idb:<id>` 恢复条目重新出现。应用内删除会删除目录与同 id 的 IndexedDB 记录，因此不会复活；但如果 IndexedDB 副本比被删目录更新，会保留该恢复副本（不连带删除更新的进度）。如果目录已经被外部删除（`DELETE` 返回 `removed:false`），恢复记录不会被清理，刷新后仍可能作为恢复条目出现。
- 外部删除**当前**目录：刷新保留当前游戏并显示 warning「当前存档目录已被外部删除」；不自动替换 `APP.game`。继续自动保存会以 `PUT` 重建该 path（这是允许的），或用户可切换/另存到别的目录。
- 外部修改**当前**目录的 `scenario/`：刷新只重列 `APP.games`，不自动替换当前 `APP.game`；点「重新读取剧本文件」只换 files，切换/重新打开才载入完整新内容，避免覆盖未保存状态。
- **手动验证（Task 8）**：先用旧 IndexedDB 战役触发首次迁移（或让一次保存走 file API 回退），确认 `saves/<id>/save.json` 存在且 IndexedDB 里仍有同 id 记录；关闭页面后从磁盘删除该目录；重新打开并点「刷新本地存档」，列表应出现 `idb:<id>` 恢复条目；打开并保存后应生成新的顶层 `<id>/`，且同 id 的 IndexedDB 记录被删除。再对一个纯 file 模式创建、无 IndexedDB 副本的存档做同样操作，刷新后应直接消失。另需验证：删除较旧目录时，较新的 `idb:<id>` 恢复条目应保留；停止 server 后删除目录应报错，且目录和恢复副本都仍在。

## 7. 服务端 API 与限制

路由：`server.mjs` → `tools/save-http.mjs` → `tools/save-store.mjs`。

| 方法 | 路径 | 行为 |
|---|---|---|
| `GET` | `/api/saves` | `{ initialized, items: [{ path, game }], warnings, truncated }`；目录包只读 `save.json`，打开时再读 `scenario/` |
| `GET` | `/api/saves/item?path=<相对目录或旧 .json>` | `{ path, game, warnings }`；不存在 404；旧 `.json` 在同 stem 目录包存在时别名到目录包 |
| `PUT` | `/api/saves/item?path=<相对目录或旧 .json>` | 写入/覆盖目录包，返回 `{ ok: true, path: <最终目录> }`；旧 `.json` 会迁移并备份；不创建标记 |
| `DELETE` | `/api/saves/item?path=<相对目录或旧 .json>` | `{ ok: true, removed }`；目录包整目录删除；不存在也成功 |
| `POST` | `/api/saves/init` | 创建 `.initialized`，幂等，返回 `{ ok: true }` |

- 限制：`save.json` ≤ 32MB、整个 `PUT` body（含剧本文件）≤ 32MB、列表最多 200 个存档、序列化列表 ≤ 256MB。`PUT` body 超限返回 `413`。列表：存档超过 200 个时 API 返回 `truncated: true`（本身不带 warning，客户端会补一条“本地存档过多”的提示）；序列化列表超过 256MB 时 API 返回 `truncated: true` 并附 warning。损坏/形状不符的 `save.json` 跳过，列表 `warnings` 只含相对路径。
- 写入：先写 `scenario/`（临时目录 + rename），再原子写 `save.json`（同目录临时文件 + rename；Windows 覆盖失败先删目标再 rename，最后直接写），失败清理临时文件；`mkdir -p` 创建子目录，但永不创建 `.initialized`。已有 `save.json` 的目录包不会重写 `scenario/`。
- `GET /api/health` 返回 `saves: true`；`DND_SAVE_ROOT` 可覆盖存档根目录（测试用）。
- `saves/` **不被静态服务**，也不进入 `dist/index.html`；只有 `/api/saves/*` 能访问。`saves/` 已 gitignore，是用户数据，不要提交个人存档。

## 8. 安全边界

- `/api/saves/*` **只接受 loopback**（`127.0.0.1` / `::1` / `::ffff:127.0.0.1`），即使 `DND_ALLOW_REMOTE=1` 也不放宽；之后仍经过 `localApiGuard` 的同源检查。
- 路径经过 `safeSavePath` 白名单 + `path.resolve` 包含检查；任何写入都限制在 `saves/` 内，不能写 `library/`、`config/` 或任意路径。
- `PUT` / `DELETE` / `POST /init` 要求 `content-type: application/json`，否则 415；错误码映射为 400/404/405/413/415/422；500 只返回固定文本，不泄露内部路径或内容。响应和列表 `warnings` 不会带绝对路径；服务端错误日志（`console.error`）可能包含原始 fs 错误文本，其中可能有绝对路径，不要把日志当作脱敏输出。
- 存档里不得出现 API key、`config/providers.json`、`.env` 或真实玩家隐私；`exportLocalSave` 剥离 credential 字段，但本地文件不是分享格式——需要分享时用有损的「导出完整存档」。

## 9. 自动存档扩展点（v1 只预留，不改变行为）

v1 仍是 `saveGameNow` 的 450ms debounce，不新增定时器、快照或并发检测。接口已经为未来自动存档留好位置：

- `saveGameNow({ reason = 'manual', path, signal } = {}) -> Promise<{ ok, path, storage }>`；`reason` 取 `manual` / `auto` / `turn` / `scene` / `import` / `migration`，写入 `game.meta.lastSave`。现有无参调用保持默认行为。
- `scheduleSave({ delayMs, reason = 'auto' } = {})`；默认 `delayMs` 取 `DnD.defaultSavePolicy.debounceMs`（450），返回实际延迟。
- `Store.put(game, { path, reason, snapshot, baseUpdatedAt, signal })`；v1 只用 `path` / `reason`，其余参数保留给 `saves/backups/` 快照和乐观并发（未来可选 `409`）。
- `Store.subscribe(listener) -> unsubscribe`；事件 `{ type: 'saving' | 'saved' | 'error', reason, path, storage, error? }`。监听器抛错只 `console.warn`，不会让成功的保存看起来失败。
- `DnD.defaultSavePolicy = { mode: 'debounced', debounceMs: 450, intervalMs: 0, snapshotEvery: 0, maxSnapshots: 0 }`；v1 不读取 `intervalMs` / `snapshotEvery` / `maxSnapshots`。

## 10. 测试要求

改动本地存档时至少保留并通过：

- `test/save-store.test.mjs`：list/get/put/delete/init、目录包与旧单文件、`save.json` 去除 `scenario.files`、`scenario/` 文件写入/读取、旧文件迁移与 `.backups`、同 stem 别名、缺文件 warning、路径穿越/`backups/`/`.json` 目录/绝对路径、损坏 JSON 与错误 shape 跳过并 warning、32MB/200 条目/256MB 上限、标记只由 init 创建、wrapper 与裸 game 读取、原子覆盖。
- `test/save-http.test.mjs`：路由与方法、200/400/404/405/413/415/422/500、loopback 谓词、同源、content-type、query path 编码、500 不泄露。
- `test/save-files.test.mjs`：客户端适配器 list/get/put/remove/init、传输 wrapper 保留 backups、超时、路径校验、错误状态。
- `test/save-store-client.test.mjs`：browser/file 模式、path 身份与重复 id、恢复条目、迁移按 id 跨 path、回退与 4xx 硬错误、刷新退出回退、`subscribe` 事件、`put` 忽略未使用选项、默认策略值。
- `test/core/save-files.test.mjs`：`exportLocalSave` 保留 backups/chat/rolls/sessions/worldFs 并剥离 credential 字段；`readSaveGame` 往返保留 id；`importSave` 清空 `meta.savePath`；`exportSave` 行为不变。
- `node --test`、`node tools/check-bundles.mjs`、`node tools/check-docs.mjs`、`node build.mjs` 全部通过；改 UI 后手动验证 server 与浏览器两种模式。
