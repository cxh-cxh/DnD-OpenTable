# AI 玩家规则

> **何时读我**：修改 AI 记忆、SAY/DO/INTENT、回复重试、`call_player` / `ask_party` 或玩家 prompt 时。
> **关联源码切片**：`web/js/core/15-memory-plan.js`、`web/js/core/60-tool-memory-plan.js`、`web/js/core/61-tool-scene.js`、`web/js/core/84-prompt-player.js、web/js/core/86-turn-hints.js`。
> 来源：原 `AGENTS.md` 第 5 节：AI 记忆、SAY/DO、重试、call_player、ask_party；规则正文与迁出前的 bullet 一致；仅 `tools-and-prompts.md` 的 allowlist 条目更新了路径。

- AI 玩家记忆必须绑定 `game.memories` 与 `characterId`，不跨局；人类角色和 DM 同伴不使用自动记忆。AI 记忆只能来自该角色能感知的 scene / 自己的行动，DM 可通过 `memory` 工具纠正；`players/memory/*.md` 只作为出发前背景，不进本局记忆。AI 记忆不得显示在玩家可查看的角色卡 UI 中。
- AI 玩家回复必须解析为 SAY / DO 两个独立气泡显示，并隐藏 `SAY` / `DO` 标签；存储文本和“复制”只保留两段内容。**AI 每次回复必须包含 INTENT（下一步计划/目的）；简单反应 1–3 句，计划会议/分析/复杂抉择可以 2–5 句，写清目标、步骤和风险/退路。** INTENT 只作为 DM 裁决提示，不进入玩家 UI。私密 `call_player` / `ask_party` 的 SAY/DO 也不显示给人类玩家，只显示人类能感知的结果。DM 收到 AI 回应后不得复述 SAY/DO，也不得用角色名开头总结；只写环境、NPC、掷骰和后果。英文人名、地名、组织名和物品专名保留原文，不要音译或翻译。
- AI 玩家必须按角色卡的 Personality / Notes / Background 说话：允许开玩笑、吐槽、嘴硬、抱怨、紧张、表现关心或按性格拒绝；不要把回复压成纯理性分析或会议纪要。情感表达不能牺牲 INTENT 的具体下一步。DM 的 scene 也要给情绪反应留空间，不能把 AI 当战术问答机。
- AI 玩家回复为空、只有 reasoning 或只有 memory/plan 标签时，最多自动重试 2 次（共 3 次），并在重试消息里要求 SAY/DO；仍无可读正文但模型返回了文本时，直接把该文本作为 AI 气泡显示（不 parse，标记 `raw` / `parseFailed`）。全部为空才显示“玩家暂时无法回应”。重试只针对解析失败，API 层自己的 429/5xx 重试仍按原逻辑。
- 突发危险、新威胁、可交涉对象、关键物品或道德抉择出现时，DM 必须在本回合至少给在场相关 AI 玩家一次 `call_player` / `ask_party` 机会；只有该角色的既有 `plan` 已明确覆盖当前情况（例如“继续躲藏、不暴露”）时，才可以按计划裁决为被动延续。不得只在叙述里替 AI 写“他没出声/跟着走”等新决定。`call_player` / `ask_party` 的 scene 必须包含时间地点、可感知细节、已知事实、角色状态/资源和眼前选择；计划会议/复杂抉择要明确要求 AI 给出 2–5 句计划，不能只问一句“你怎么办”。
- 玩家最新消息直接点名或直接指向在场 AI 玩家时（“向 Pip 打手势”“问 Elowen”等），`web/js/core/86-turn-hints.js` 的 `directAiAddressHint` 会在本轮 API 消息末尾附加隐藏系统提示，要求先 `call_player` / `ask_party`。该提示不写入聊天、存档或玩家 UI；改动此逻辑时保持同样的隔离。
- `ask_party` 只允许当前线、已启用的 active AI 角色（等待中的角色会被跳过并报告），支持 `decision`（问题+选项）、`declare`（同时声明）和 `spotlight`（只问第一个角色）。`plan` 按角色保存目标/下一步/风险退路，只对 DM 和该 AI 可见；AI 可通过 `<plan_json>` 提交。支线未结算后果用 `thread` 的 `pending` 记录，不能只靠聊天。
