# 回合与 meta 规则

> **何时读我**：修改 meta/现状/复盘回合、`world_brief`、工具轮次收尾、世界时钟/时间跳跃、时钟同步或 headless 回合时。
> **关联源码切片**：`web/js/core/05-utils.js`、`web/js/core/35-scheduler.js`、`web/js/core/51-tool-state.js`、`web/js/core/61-tool-scene.js`、`web/js/core/85-prompt-history.js、web/js/core/86-turn-hints.js`。
> 来源：原 `AGENTS.md` 第 5 节：meta、world_brief、工具轮次、世界时钟、时间跳跃、时钟同步、headless；规则正文与迁出前的 bullet 一致；仅 `tools-and-prompts.md` 的 allowlist 条目更新了路径。

- 玩家询问 meta / 现状 / 地图 / 复盘时（`[OOC]`、“现在什么情况”、“（非行动）”、“用地图描述一下”、“问DM”、“问一下DM”、“DM，现在什么情况”、“复盘”、“现在几点”等），`web/js/core/86-turn-hints.js` 的 `metaQuestionHint` / `metaLock` 会附加隐藏提示并进入 meta 回合：跳过 `runSideLineCycle`，不投递到期传讯，也不补跑 `worldTurnDue`；`runToolCall` 用 `DnD.metaBlockedTool` 在运行时拒绝 `tick`、`roll_dice`、`call_player` / `ask_party`、`set_scene`、`narrate`、`log_event`、`get_state`、`thread`、`contact` 以及任务/背包/角色/计划/记忆等状态修改；内容检索和当前线的 `list` / `show` 保留。`buildDMSystemPrompt({ meta:true })` 会把 `stateDigest` 和分线表过滤到当前线，省略其他线的摘要、任务、NPC、时钟与传讯。检测集中在 `core.isMetaQuestion`：broad 模式用于跳过循环，`{explicit:true}` 模式用于硬锁，`DM，现在我要推门` / `我们什么时候出发` 这类行动或计划句不得误判。该提示和锁定不写入聊天、存档或玩家 UI。DM prompt 里也必须保留这条规则。
- 世界回合以 `world_brief` 为终止动作：`world_brief` 成功写入后必须立即结束本轮，不得再要求模型额外总结；达到工具轮次上限时如果已有 `world_brief`，必须提交已写入的世界状态，不能整轮回滚。普通世界回合不是时间跳跃，不移动桌面时钟；时间由 DM1 的 `tick` 推进。
- DM1 在主回合或支线心跳中用尽 `maxToolIterations` 仍未产生最终文本时，必须先做一次无工具的收尾调用，让模型只叙述当前结果；只有收尾调用也失败/为空时，才能显示“工具调用循环达到上限”。收尾文本要剥离 `dnd-tool` 块，不能把原始工具 JSON 发到聊天。
- 世界时钟与世界状态由 `world.day/minute` 和 `tick` 维护；DM1 不得直接写 `world.day/minute/beat/weather/timeOfDay`。24 小时以上的时间跳跃必须走玩家 → DM1 `request_time_skip` → DM2 `time_skip_result` 三级链，DM2 不得自行发起。DM2 只写世界层，不写玩家对话、不改 PC HP/背包/记忆。世界事件/简报只是 DM1 的感知线索，不能自动当作玩家已知事实。
- 世界时钟推进（DM2 的 `advance_time` 或 `time_skip_result`）后必须同步主线时钟；`toolTick` 在计算目标前也要先修复主线落后于 `world` 的旧存档，避免 `world` 领先时 `tick` 报错但主线已经被部分推进。`syncWorldToMainThread` 是这条不变量的唯一修复入口。
- headless 支线心跳中，`runToolCall` 必须把固定的 `headlessThreadId` 传给 `executeTool`；`toolThread` 的 `reconcileMainThread` 必须保留仍在开放的当前支线为 `activeThreadId`，否则一次 `thread split/move/merge/close` 之后的 `tick`、`narrate` 或 `call_player` 会落到人类主线。只有该支线真的被关闭或合并时才回落到新的主线。meta / 现状 / 复盘 / OOC 回合不跑 `runSideLineCycle`。
