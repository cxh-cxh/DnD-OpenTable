# World FS 规则

> **何时读我**：改动 `game.worldFs`、`world_*` 工具、世界日志、世界资料可见性或剧本 `worldSeed` 时。
> **关联源码切片**：`web/js/core/30-worldfs-store.js`、`web/js/core/31-worldfs-query.js`、`web/js/core/32-world-log.js`。
> 来源：原 `AGENTS.md` 0.3 World FS；规则正文与迁出前的 bullet 一致；仅 `tools-and-prompts.md` 的 allowlist 条目更新了路径。

- 世界叙事事实写入 `game.worldFs` 的 `world/` 文件：地点、地图、NPC 全文、派系、书籍、lore、quest、event、brief、note、handout。`state` 仍是机械真相（HP、时间、任务状态、NPC 态度/位置、flags/clocks）。
- DM1/DM2 通过 `world_index` / `world_lookup` / `world_read` / `world_search` / `world_write` / `world_append` / `world_archive` / `world_restore` / `world_pin` / `world_unpin` 访问。更新已有文件必须带 `base_rev`，默认 patch。
- prompt 注入 campaign card、DM notes、world manifest、working set、recent changes 和 session 尾部；`world/notes/dm.md` 与 `world/notes/campaign-card.md` 在 DM1 manifest 里只保留路径并标 `已注入prompt`。不要重新引入 `buildContentBrief` 默认路径、完整 campaignNotes/worldBrief/worldEvents/session 日志；DM notes 只通过 `# DM Notes` 注入一次。
- 剧本生成最终校验要求 `dmNotes` 与标题/前提，确保载入战役时能生成 `world/notes/dm.md` 和 `world/notes/campaign-card.md`；两者缺失时格式校验失败。
- `world_write` 不能写 `world/` 之外，不能改 `state.npcs`/`state.books`/`state.quests` 机械字段；`npc` 创建/更新时由系统双写文件。
- `scope: 'thread'` 文件只对对应线可见；`visibility: 'dm'` / `secret: true` 不进入玩家 UI；玩家世界资料只显示 campaign notes、campaign card 和 handouts。
- 剧本包可选 `worldSeed`：开局只补缺失的 locations / routes / npcs / factions / books / lore / handouts 文件；不预填 events/session；同名文件不覆盖。
