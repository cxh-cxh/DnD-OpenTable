# 书籍与阅读规则

> **何时读我**：改动书籍、阅读进度、阅读检定、书卡或阅读可见性时。
> **关联源码切片**：`web/js/core/14-reading.js`、`web/js/core/57-book-reading.js`、`web/js/core/58-book-start.js`、`web/js/core/59-tool-book.js`。
> 来源：原 `AGENTS.md` 0.4 书籍与阅读；规则正文与迁出前的 bullet 一致；仅 `tools-and-prompts.md` 的 allowlist 条目更新了路径。

- 书是全局作品：`state.books` 保存 title/language/minutes/effects/discoveries；背包副本只存 `bookId`；阅读进度和结果在 `game.readings[characterId][bookId]`。不要把进度或结果写进物品 `updates`。
- 阅读只走 `book start` + `thread wait`；结算必须挂在所有 wait 结束路径（wake/until/clear/move/split/merge/close/覆盖旧 wait）上，并保持幂等。**只有真正的书籍/长文档才走这条路径**：纸条、便条、短笔记、账单、名单、几行字、地图角注等短内容不建 `state.books`、不 `book start`、不挂 wait，直接在当前轮 `round resolve` 的叙述里写出内容。判断依据是阅读是否需要持续时间和进度，不是物品名里有没有“笔记/册子”。
- 语言门槛、阅读检定、完成豁免、固定效果、来源失效和按角色可见性由系统硬编码；DM 只通过 `book` / `inventory` / `thread` / `character` 做世界内裁量。
- `book` 是 DM 专用工具；AI 玩家没有工具 schema。背包书卡只对本人人类角色显示进度/结果/发现，打开 AI/DM 角色卡或角色库时只显示静态书籍信息；阅读聊天事件的 witnesses 只含参与者。
- 多读者默认 `shared`（最低未完成进度起步 + 每人取 max）；`own` 是 DM 显式覆盖。已完成角色不作为 shared 基准。
- `set_state` 不得写 `books` / `readings`；来源转交、移除、改 `bookId`、`set_scene`、分线移动和 NPC 离场都必须中断阅读会话并结算实际经过时间。
