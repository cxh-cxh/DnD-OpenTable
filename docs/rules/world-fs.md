# World FS 规则

> **何时读我**：改动 `game.worldFs`、`world_*` 工具、世界日志、世界资料可见性或剧本 `worldSeed` 时。
> **关联源码切片**：`web/js/core/30-worldfs-store.js`、`web/js/core/31-worldfs-query.js`、`web/js/core/32-world-log.js`。
> 来源：原 `AGENTS.md` 0.3 World FS；规则正文与迁出前的 bullet 一致；仅 `tools-and-prompts.md` 的 allowlist 条目更新了路径。

- 世界叙事事实写入 `game.worldFs` 的 `world/` 文件：地点、地图、NPC 全文、派系、书籍、lore、quest、event、brief、note、handout、预设物品（`world/items/`）。`state` 仍是机械真相（HP、时间、任务状态、NPC 态度/位置、flags/clocks）。
- DM1/DM2 通过 `world_index` / `world_lookup` / `world_read` / `world_search` / `world_write` / `world_append` / `world_archive` / `world_restore` / `world_pin` / `world_unpin` 访问。更新已有文件必须带 `base_rev`，默认 patch。
- prompt 注入 campaign card、DM notes、world manifest、working set、recent changes 和 session 尾部；`world/notes/dm.md` 与 `world/notes/campaign-card.md` 在 DM1 manifest 里只保留路径并标 `已注入prompt`。World manifest 按 地点 → 路线 → NPC → 派系 → 书籍 → 设定/传说 → 手札 → 预设物品 → 事件 → 笔记 → 其他 分组；空类别省略，已知类别内不再重复 `[kind]`，`其他` 保留 `[kind]`，标题计入同一字符预算。不要重新引入 `buildContentBrief` 默认路径、完整 campaignNotes/worldBrief/worldEvents/session 日志；DM notes 只通过 `# DM Notes` 注入一次。
- 剧本生成最终校验要求 `dmNotes` 与标题/前提，确保载入战役时能生成 `world/notes/dm.md` 和 `world/notes/campaign-card.md`；两者缺失时格式校验失败。
- `world_write` 不能写 `world/` 之外，不能改 `state.npcs`/`state.books`/`state.quests` 机械字段；`npc` 创建/更新时由系统双写文件。
- `scope: 'thread'` 文件只对对应线可见；`visibility: 'dm'` / `secret: true` 不进入玩家 UI；玩家世界资料只显示 campaign notes、campaign card 和 handouts。
- 剧本包可选 `worldSeed`：开局只补缺失的 locations / routes / npcs / factions / books / lore / handouts / items 文件；不预填 events/session；同名文件不覆盖。`items` 投影为 `world/items/<id>.md`，结构化物品在 `meta.item`，触发信息在 `meta.spawn`，默认 DM-only。
- `sessionPlan.keyEvents` 在 `ensureWorldFs` 时投影为 `world/events/plan-<sessionId>--<eventId>.md`（`visibility: 'dm'`、`createdBy: 'system'`）；`summary` 是 `trigger`，body 含使用方式警告、触发与完整事件。只补建缺失文件，已有文件（含 DM 修改）不覆盖；被归档（`archived`）的卡片不会自动补建，只有硬删除（从 `worldFs.files` 移除）后下次加载才会重新补建。
- 事件卡是**单向投影**：`sessionPlan.keyEvents` 仍是 XP、发放状态和 `advance_session` 的真相源；`adventure.md` 保留完整事件正文用于创作与大纲。通过 `world_write` 修改事件卡只写入 `game.worldFs` / 存档，不回写 `sessionPlan`，也不回写 `adventure.md`；不要人工同时维护两份正文。
- DM1 的 World 文件索引与当前场景 working set 在存在当前 session 计划时排除 `kind: event` 且路径为 `world/events/plan-*` 的计划事件卡；`world_event` 写入的运行时事件（如 `world/events/0001-*.md`）仍然保留。当前 session 的事件由 `# 当前 session` 的事件索引（id/label/kind/XP/发放状态/路径/触发）负责发现，完整事件在该索引给出的路径上用一次 `world_read` 读完，不需要再读 `adventure.md`。事件卡缺失或已归档时，session card 省略该路径。没有 `sessionPlan` 时 DM1 不排除计划事件卡，避免事件从 prompt 消失。DM2 没有 session 事件索引，其 World manifest 始终保留事件文件。
