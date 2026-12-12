# 角色与开始新战役规则

> **何时读我**：修改三级架构、角色卡、NPC、开始新战役（开局适配）或开局后的角色/控制者锁定时。
> **关联源码切片**：`web/js/core/12-character.js`、`web/js/core/53-tool-npc.js`、`web/js/core/55-tool-character.js`、`web/js/character.js`、`web/js/adapt.js`。
> 来源：原 `AGENTS.md` 第 5 节：三级架构、角色卡、适配、开局锁定；规则正文与迁出前的 bullet 一致；仅 `tools-and-prompts.md` 的 allowlist 条目更新了路径。

- 三级架构：剧本（`game.scenario`）→ 角色（`game.characters`）→ 开始新战役 / DM。剧本页不得创建角色；剧本包不得预设玩家角色。新战役只能从「开始新战役」创建；不得提供快速新建、载入示例、创建空战役或从角色卡直接新建战役的旁路。
- 角色卡独立于剧本：角色库（`dnd-open-characters`）不得写入战役进度或 DM 秘密；加入战役时必须复制，不能共享可变对象。角色专家只能拿到玩家可见的剧本材料。
- 开始新战役层必须有且仅有 1 名玩家控制角色；AI/DM 同伴可选。适配专家只能拿到玩家可见的剧本信息和角色卡，不能读取 `dm/`、战役状态或密钥。适配版角色必须保存为新卡，不能覆盖原卡。
- 角色名单、AI/人类/DM 控制者和当前人类角色必须在开局阶段确定。`campaignHasStarted(game)` 为真后，局内不得修改 `game.players[*].controller` / `enabled`，不得添加角色、导入角色到当前战役、从角色库加入当前战役，也不能切换当前行动角色。局内设置页不得再渲染“角色 / AI 玩家”控制者编辑；局内角色库隐藏“加入战役”入口；`character` 工具的 `create` 在开局后必须拒绝。模型绑定可以在 API 配置页修改，但不能改变控制者。
- 生存资源是开局可选项：开始新战役页和开局前游戏设置各有一个“启用生存资源（饱腹 / 精力）”开关；`DnD.setSurvivalEnabled` 在 `campaignHasStarted` 后拒绝修改。关闭时整个 `rules.survival` 键不存在，`game.survival` 为空。详见 [`survival.md`](survival.md)。
- 开局物品是剧本字段：`scenario.start.items` 定义物品（name/tags/description 等 inventory 字段），`scenario.start.itemRecipients` 选 `human`（默认，只发主控人类角色）或 `all`（发给所有已加入角色）。`DnD.Adapt.toGame` 通过 `DnD.Scenario.applyStartingItems` 发放；同名物品已存在时不重复添加。这是开局状态，不是 DM 的 `inventory add`，不写发放审计/聊天。
- 角色卡带 `progression`（「目标等级 → 升级条目」映射，键 2–20）：升级条目写 hp 增量、features、spells（cantrips/known/slots 全量快照）、asi、subclass、choices。覆盖到 `max(5, 剧本等级上限 + 2, 当前等级 + 2)`（上限 20），自由模式到 20。角色专家 `systemPrompt()` 在创建/校验/修改/修复时按种族与职业等级表补全完整 progression：子职等级、ASI 等级、施法类型与全量法术位、关键职业里程碑，以及种族随等级成长的特性；未定子职/ASI/法术分支用 `choices`（每条含 `id`/`label`/`options`/`default`，子职固定用 `id: "subclass"`）。游戏内升级走 `character levelup`，不能用 `character set` 改 level/xp/progression。
- 角色卡同时有规则包无关的通用字段：`rulesetId`、`attributes`、`resources`、`skills`（数值 map）。`dnd5e` 保留 `abilities`/`combat.hp`/`proficiency.skills` 兼容层，并在 normalize、`character set`、damage/heal、levelup 时同步；非 5e 角色用通用字段渲染角色卡、DM/AI packet 和队伍卡，5e 专属的法术/等级 UI 隐藏。非 5e 的角色表单提供 `attributes`/`resources`/`skills` JSON 编辑区。
- 玩家角色卡不再要求 `attacks`：攻击档案由已装备武器（`inventory` 中 `slot:weapon` 且 `equipped`）派生，显示伤害骰、伤害类型、`weaponProperties`、射程、`requirements` 和 `effects`；旧 `attacks` 只在没有已装备武器时作为回退。角色表单的背包行只编辑 name/quantity/tags/description，但保存时必须保留 `tier`/`weaponType`/`damage`/`damageType`/`weaponProperties`/`range`/`requirements`/`effects`/`price`/`presetId`/`source`。装备只校验属性需求，没有职业限定；`tier` 是 DM 内部信息，角色专家和适配专家不得写入。
- 施放有环法术必须扣法术位：先检查角色卡 `spells.slots.N` 是否有剩余；消耗后用 `character set` 的 `path:"spells.slots.N"` 更新剩余值并写 `note`；0 位不能施放。戏法不消耗法术位；长休恢复时也要用 `character set` 写回职业法术表的值，升级由 `character levelup` 覆盖 slots。
- 角色状态不设固定词表：`combat.conditions` 保存状态名，`combat.statusDetails` 保存每个状态的简短描述、来源与可选 `expiresAt`。DM 用 `character status` 的 add/remove/list 维护；带 `status_minutes` 的状态会按角色所在线时钟到期自动移除并提示“状态结束”。系统只管理存在与时限，不解释状态语义，也不自动改 AC/攻击/豁免；需要改数值仍用 `character set`。
- 手填角色表单使用 `DnD.basicProgression(20)` 生成 2–20 级基础路线（只保证 HP/熟练可结算，不发明特性/法术/子职）；之后应由角色专家补全。`Character.validate` 对缺少下一级路线只给 warning，不阻止保存；但新战役/加入战役仍要求下一级路线存在。
- `Character.levelUpPrompt(record)` 生成升级 workshop prompt：要求专家只返回 `<levelup_json>{"entry":{...},"reason":"..."}</levelup_json>`，且不得发明 entry/职业之外的特性；供 AI 玩家做出升级选择时调用。升级专家还会收到角色种族，用于结算种族随等级获得的特性。choices 每条至少 2 个 option，专家只能在 option 内选择。

## 分阶段剧本创作与三层边界

剧本的「分阶段创作」（大纲 → 世界 → 细节 → 数值 → 汇总与修订）仍遵守三层架构：

- **系统层**负责阶段 schema、硬校验、跨阶段引用检查，把草稿最终合并成 `dnd-open-scenario`，并生成玩家安全摘要；模型输出不直接进 DOM，草稿也不写入 `library/` 或 `saves/`。
- **剧本专家**通过阶段工具写作，只能读写当前内存草稿。阶段 1–4 各有字段边界；阶段 5 拥有全稿修订权限，但删除和最终保存仍受系统引用检查与 `Scenario.validate` 约束。
- **UI 只预览和预填**：阶段页、阶段对话和「继续完善」不会自动保存，也不会自动确认阶段；确认阶段、覆盖/另存和最终保存都需要用户操作。
- 草稿存在浏览器 IndexedDB（localStorage 兜底），最终保存前不属于 `library/`；保存时才由系统合并、校验并写入剧本库。玩家安全摘要的暴露问题必须由系统拦截，不能靠专家自述保证。
- **开放世界结构**：`brief.structure = "open"` 使用单 session + 地点/时钟压力，不要求线性幕；阶段提示和警告见 `web/js/scenario/workflow.js`。保存后的剧本用 `open-world` / `sandbox` tag 推断回来；旧草稿仍按 `linear` 处理。设施实体用 `meta.facility: true` 留在 `worldSeed`，不进入 outline 主地点。
- **死亡与复活**：3 次死亡豁免失败后用 `character status add` 写 `dead`。非战斗时用 `character revive`：`method` 为 `scroll`（消耗带 `revive` 标签的 `item_id`）/ `temple` / `dark_ritual` / `other`，`cost` 必填；系统清死亡/昏迷、设置 HP（默认 1）并写审计，但不自动扣金币/法术位。`temple` 加 `复生虚弱`，`dark_ritual` 加 `灰烬印记` + `morkanMarked`，并要求 DM 用 `clock` 推进 `ritual`/`siege`。
