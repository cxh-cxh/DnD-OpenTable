# 工具与提示词规则

> **何时读我**：新增/修改工具 schema 或 `executeTool`、DM prompt、内容检索、上下文预算、Markdown 渲染时。
> **关联源码切片**：`web/js/core/00-base.js`、`10-dice.js`、`20-campaign-state.js`、`42-content.js`、`50-tool-dispatch.js`、`51-tool-state.js`、`62-tool-world.js`、`70`–`76` schema 切片、`80-protocols.js`、`81-content-brief.js`、`82-prompt-world.js`、`83-prompt-dm.js`、`85-prompt-history.js`、`90-markdown.js`、`99-exports.js`（均在 `web/js/core/`）。
> **Prompt 源文件**：`DM_PROTOCOL` / `WORLD_DM_PROTOCOL` 的正文在 `prompts/dm-protocol.md`、`prompts/world-dm-protocol.md`；编辑后跑 `node --test test/prompt-externalization.test.mjs`。
> 来源：原 `AGENTS.md` 第 4 节 工具/提示词改动检查；规则正文与迁出前的 bullet 一致，路径按 allowlist 更新。

- 新工具：`web/js/core/50-tool-dispatch.js` 的 `executeTool` + `web/js/core/70-schema-core.js`–`76-schema-index.js` 的 `DM_TOOLS` schema + test。物品/背包改动只走 `inventory` 工具；跨地点转移必须由 DM 拒绝。
- 掷骰结果的成功/失败/大成功/大失败由 core 的 `rollOutcome` 硬编码计算，UI 不得依赖 DM 复述；`roll_dice` 可传 `dc`，未传时从 reason 解析 `DC n`。自然 20/1 只是桌面提示，正式自动效果仍按规则和 DM 裁决。
- 掷骰前声明的失败后果必须在同一线叙述中兑现（水声、暴露、损坏、时间流逝、警报等）；`roll_dice` 失败时会在工具结果里附加 DM-only 提醒，不能只写 NPC 的后续反应而跳过失败本身。该提醒不进入玩家 UI。
- `narrate` 是 DM1 的 mid-turn 可见叙述工具：检定结果出来后、AI 玩家反应之前，用它把可感知的直接后果发到当前线，再 `call_player` / `ask_party`。每回合最多 3 条，只写当前线、只写世界/NPC，不写 AI 的决定或台词；世界 DM 不使用此工具。
- 玩家不可感知的随机判定必须用 `roll_dice` 的 `secret: true`：人数、随机表、隐藏 NPC 的反应、埋伏、暗门、天气、幕后事件等。`secret` 不生成聊天 roll 卡，只写入审计数据并把结果返回给 DM；骰子弹窗、公开掷骰计数和 `rolls.jsonl` 导出都必须过滤 `secret`。公开的是角色主动做的检定，不是幕后生成的事实。**玩家侧栏暂不显示“骰子记录”入口**；恢复前必须按人类当前线和 witnesses 过滤，不能列出支线公开掷骰或全局计数。
- 保持骰子记录结构兼容（见 `SYNCING.md`）。
- 保持存档兼容 `campaign.json`；web 额外元数据放 game 对象。
- 玩家 prompt 绝不能包含 `dm/` 秘密、完整 campaign、其他角色卡。加测试。
- DM prompt 改动后检查：七条不可违反规则、`call_player` 信息隔离、工具名/参数完整、上下文 token 可控。
- DM prompt 必须保持“稳定块 → `PROMPT_CACHE_MARKER` → 动态块”的顺序。稳定块放 DM 协议、运行说明、内容索引、按需冒险材料、战役笔记和文本工具目录；动态块放状态摘要、时钟、分线、pending/计划、队伍和 session 日志。不要把每回合都变的时间戳或完整状态树放回稳定块。
- 冒险内容默认按需检索：`buildContentBrief` 只注入屏风、开场、分线记录、后台事件和当前地点/队伍/任务相关章节；其余内容必须留在内容索引里，由 `search_content` / `read_content` 读取。`contentInjection="full"` 只是显式的全量回退。
- 上下文预算由 app 的 `makeTurnContext` 执行：估算 system + 历史 + 工具 schema + 本轮消息，超出时按内容预算 → 历史 → 精简模式 → 历史 4 条的顺序降级；如果仍然超出，UI 必须显示“仍超出”。不要静默超预算。
- API 适配器改动后检查：OpenAI 工具调用、Anthropic tool_use/tool_result、代理、超时/重试、CORS 错误提示。
