# 背包与物品规则

> **何时读我**：修改物品、装备/卸下、图标、信息物品或 `inventory` 工具时。
> **关联源码切片**：`web/js/core/13-inventory.js`、`web/js/core/56-tool-inventory.js`、`web/js/app/83-item-icons.js`。
> 来源：原 `AGENTS.md` 第 5 节：物品、装备、图标、信息物品；规则正文与迁出前的 bullet 一致；仅 `tools-and-prompts.md` 的 allowlist 条目更新了路径。

- 背包物品（`character.inventory`）由 name / tags / description 组成；装备类物品额外有 `slot` 和 `equipped`。`icon` 是纯视觉字段（当前为单个 emoji），不进入 DM prompt、DM 工具结果、任务/检定判定或 AI 决策。图标由 `web/js/app/83-item-icons.js` 的轻量视觉 agent 懒补全：只在新物品加入、物品改名、或玩家打开背包/角色卡且缺图标时触发；使用 DM 模型绑定但独立的短 prompt、无工具、低 token，只写 `item.icon`。缺失图标显示 📦；未来替换为 RPG icon 库时只改渲染和存储格式，不改 DM 逻辑。物品描述会展示给玩家，DM 不得把尚未被发现的秘密写进物品描述。装备类物品自带的攻击、伤害、AC、豁免、属性/技能检定或先攻加值/减值必须写进 description（数值、作用对象、触发条件、持续时间、充能与叠加方式），并在装备后由 DM 同步角色派生值；不要把加值只写在角色卡或物品名里。信息物品的 description 必须自包含；地图/示意图要用符号、图例和路线，并在存储与 UI 中保留换行和缩进。已有信息物品获得新信息时必须用 `inventory` 的 `annotate` 追加，保留原始记录；旧信息被推翻时用 `correction`，不要删除历史。旧的 `equipment` 字符串必须迁移为 inventory，并继续同步为物品名以兼容旧存档。
- 玩家在场景中写下的清单、便条、名单、账目、地图等短文件，只要要携带、收起、展示或交出，就是信息物品：用 `inventory add` 创建（name / tags / description 写清内容、来源和日期），不能只在叙述里说“收好”；审查时必须先落账，再 `round resolve`。但已有物品的拿出/收起/展示不是新增：先核对 `[装备核对]` / `character show`，不要用 `add` 复制。审查摘要会列出全部信息物品；其他物品超过上限时会标注“另有 N 件”，涉及未列出的物品必须先 `character show` 查完整背包。离场角色到新地点后的购物、交涉、检定和物品变化属于支线回合：先 `round resolve` 再 `thread split/move`，分线前不要替他写入。
- 物品数量用 `quantity`（1–9999，默认 1）表示；同名、同词条、同描述的普通物品自动堆叠，装备和书籍不自动堆叠。`consume` 的 `count` 默认 1，`remove` / `transfer` 的 `count` 默认整堆；不要把“20 支箭”写进名字。角色卡编辑格式支持 `2× 药水 | 消耗品 | ...`。旧存档中的非装备计数名（如 `20 bolts`、`2 药水`、`20 支箭`）在规范化时迁移为名称 + quantity；装备名（如 `2 handaxes`）保持原样，避免把两把武器合成一个可装备堆叠。同名或仅括号后缀不同（如「柜印提单」与「柜印提单（驮骡）」）的信息物品视为同一份，`add` 会要求显式传 `duplicate:true`；补充信息应使用 `annotate` / `update`，避免同一张提单、便条或地图出现两份。
- 射击/投掷等动作必须消耗背包中的弹药/投掷物；弹药不足时不能执行；具体消耗量由实际情况决定。远程攻击/投掷的 `roll_dice` 在攻击骰上带 `character_id` + `consume_ammo:true`，系统会在掷骰前扣一件 `ammunition` 或 `ammo_item_id` 指定的物品；不足时掷骰被拒绝，伤害骰不重复扣。箭矢/投掷物可回收；回收是一个动作，可能需要检定；魔法效果可以自动回收。
- 装备/卸下必须由 DM 调用 `inventory` 的 `equip` / `unequip`；玩家 UI 只能把请求填入输入框，不能直接改 `equipped`。
- `inventory` 的每次成功变更（add/update/annotate/equip/unequip/remove/consume/transfer）必须在 core 里生成 `role:"inventory"` 的玩家可见提示气泡，按当前线的 threadId 和 witnesses 过滤；UI 只负责渲染，不得由 DM 在叙述里重复逐条播报，也不得让玩家 UI 直接修改物品。
- 治疗类物品可带 `heal`（骰式如 `2d4+2`，或固定值如 `4`）。骰式 `heal` 必须由 DM 先用 `roll_dice` 掷出，再把结果作为 `consume` 的 `heal` 传入；系统只负责消耗并应用该数值，**不代掷**，缺少 `heal` 时拒绝消耗。固定值 `heal` 可直接 `consume`。结果返回实际恢复量和当前 HP；带 `heal` 的物品不要再调用 `character heal` 重复结算；旧存档的普通治疗药水按名称迁移为 `2d4+2`。`heal` 参与堆叠键，不同治疗量不堆叠。
- 食物/药水物品可带可选 `satiety` / `energy`（0–100，每消耗 1 件的补充量）。`consume` 在生存资源开启时自动结算并乘 `count`；关闭时只消耗物品、不补资源，UI 与 prompt 不显示效果。物品效果参与堆叠键，不同效果的同名食物不堆叠。详见 [`survival.md`](survival.md)。
