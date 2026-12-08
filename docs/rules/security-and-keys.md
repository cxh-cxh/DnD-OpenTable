# 安全与密钥规则

> **何时读我**：修改剧本文件校验、SSRF 防护、API key 存储、导出擦除或遥测时。
> **关联源码切片**：`web/js/core/41-save.js`、`web/js/core/42-content.js`、`server.mjs`。
> 来源：原 `AGENTS.md` 第 5 节：剧本文件、SSRF、API key、导出擦除、遥测；规则正文与迁出前的 bullet 一致；仅 `tools-and-prompts.md` 的 allowlist 条目更新了路径。

- 剧本文件只能是 `dm/` 或 `players/` 下的 `.md`/`.txt`；禁止 `config/`、路径穿越和 `javascript:` URL。
- 剧本专家 / 角色专家 / 适配专家只接收 prompt 与用户提供的材料；不得接触 `config/providers.json`、密钥或任意本地文件。
- `/api/search`、`/api/fetch` 只能读取公开 http(s)/80/443，拒绝内网/保留地址；不要移除 SSRF 检查。
- API 配置与角色绑定必须保持解耦：provider 只存在于 API 配置层，剧本专家 / 角色专家 / 适配专家 / DM / 玩家 / 角色覆盖只引用 `providerId + model`。
- 本地服务模式：密钥只在 `config/providers.json`（gitignored）。`/api/config` 只能返回 `hasKey` 等脱敏字段；`/api/chat` / `/api/models` 由 server 附加密钥。任何游戏内工具都不得读取该文件或任意 URL。
- 浏览器模式：密钥在独立 localStorage 键 `dnd-open.providers.v1`；不得写入 `dnd-open.settings.v2`、游戏状态、提示词、聊天、日志、诊断或导出。
- 存档 / 角色 / Markdown / rolls / 诊断导出必须剥离 key、authorization、extraHeaders，并用当前密钥值做文本擦除。本地文件存档是例外：`DnD.exportLocalSave` 只剥离 credential 字段、保留 backups，不做文本擦除；分享或诊断仍用有擦除的 `exportSave`。`saves/` 里不得出现 API key 或 `config/providers.json`。
- `game.meta.reasoningTrace` 是本地调试数据，只保留最近 10 个 DM1/DM2/AI 玩家回合的 provider reasoning。它不渲染、不进 DM/玩家 prompt，也不进入 `exportSave`；本地 canonical `save.json` 会保留，手动分享该文件前请先删除此字段。
- `server.mjs` 的配置、聊天、模型接口只接受本机和同源请求；默认绑定 `127.0.0.1`，不要默认开放到 LAN。`/api/library/*` 与 `/api/saves/*` 始终只接受 loopback，即使 `DND_ALLOW_REMOTE=1` 也不放宽；存档路径限制在 `saves/` 内。`library/characters/`、`library/scenarios/` 与 `saves/` 都不被静态服务；内置 `library/rulesets/` 是唯一构建注入例外。
- 不要用 `eval` / `new Function` 执行模型输出。
- 不要添加隐私侵入式遥测。
