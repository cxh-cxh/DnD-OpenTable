# 装备阶梯与商店库存

> 剧本等级 1–8；预设装备覆盖 tier 1–4。`tier` 只给 DM 看，不要写进玩家描述、聊天或 AI 玩家 prompt。
> 预设物品用 `inventory add` 的 `preset_id` 发放；`once:false` 的商店货可以重复，`once:true` 的任务/地牢奖励只发一次。
> 对玩家展示库存时用 `shop` 卡片；`shop` 不持久化目录，常备货、缺货和价格写进对应 NPC 世界文件。

## 1. 等级与 tier

| 角色等级 | 建议 tier | 定位 | 预设例子 |
|---|---|---|---|
| 1–3 | 1 | 民兵级、普通、银制 | Greyford Watch Spear、Boiled Leather Cuirass、Militia Shield、Silvered Longsword、Potion of Healing |
| 4–6 | 2 | +1 / 精制 | Star-iron Blade、Silver Birch Bow、Warden's Shield、Oathsworn Chain、Dagna's Battleaxe |
| 7–8 | 3 | +2 / 稀有 | Star-iron Warblade、Silver Birch Warbow、Oathkeeper Plate、T5 地牢 Boss 奖励 |
| 终局 | 4 | 传说 | Dawnbreak (Reforged) |

- 不要跨两级发装备。玩家如果提前拿到高阶物品，保留它，但让敌人、环境和资源压力跟上，不要事后回收。
- 1 级角色用职业/背景起始装备；如果玩家缺少合适武器，Dagna 可以按民兵价给 Watch Spear / Boiled Leather / Militia Shield，或在第一次任务后折扣补齐。
- 每名角色通常只需要 1 件武器 + 1 件护甲 + 1 面盾/饰品；不要把 tier 3 当普通商店货。
- `effects` 是 DM 裁决参考，系统不自动求和。攻击、伤害、AC 的变化要在 `roll_dice` 或 `character set` 里体现。

## 2. 商店常备

### Emberhand Smithy（Dagna Emberhand）

| preset_id | 物品 | tier | 价格 | 何时有 |
|---|---|---|---|---|
| `greyford-watch-spear` | Greyford Watch Spear | 1 | 2 gp | 常备；民兵制式 |
| `boiled-leather-cuirass` | Boiled Leather Cuirass | 1 | 25 gp | 常备 |
| `militia-shield` | Militia Shield | 1 | 10 gp | 常备 |
| `silvered-longsword` | Silvered Longsword | 1 | 110 gp | 常备；围城后期可能断货 |
| `dagnas-battleaxe` | Dagna's Battleaxe | 2 | 450 gp | 玩家 4 级后；Dagna 的精品 |
| `oathsworn-chain` | Oathsworn Chain | 2 | 500 gp | 玩家 4 级后；可订做 |
| `star-iron-warblade` | Star-iron Warblade | 3 | 2,000 gp | 后期；需要星铁和 Old Beacon 炉火 |
| `silver-birch-warbow` | Silver Birch Warbow | 3 | 2,200 gp | 后期；需要银桦木、星铁和 Old Beacon 炉火 |

Dagna 也做修理、改甲、给武器镀银（100 gp、1 天；需要银料）。围城时价格按 `dm/town.md` 的 1.5–3 倍调整；`silvered-longsword`、`oathsworn-chain` 这类需要外来材料的货可能直接缺货。

### Bitterroot Apothecary（Vera Moss）

| preset_id | 物品 | tier | 价格 | 说明 |
|---|---|---|---|---|
| `potion-of-healing` | Potion of Healing | 1 | 50 gp | 2d4+2；围城 75–100 gp |

Vera 可以批量配药，但需要银桦露、沉钟苔或玩家带回的药材；没有材料时只能卖存货。

### Temple of the Three Oaths（Elias Dawn）

圣水 25 gp（对亡灵/邪魔 2d6 光耀；投掷 20 尺），由 DM 用 `inventory add` 即兴发放，不作为预设装备。祝福武器 10 gp（短时、非永久）；治疗和 Raise Dead 见 `dm/resurrection.md`。

### White Crow Market（Harlan Ford）

普通绳索、火把、口粮、背包、箭矢等按 PHB 价格 1.5–3 倍；没有魔法装备现货。Harlan 可以替玩家找 Dagna 或 Vera 订货，但要加价/等一天。

## 3. 地牢与任务奖励

| 地点 / 层级 | 建议掉落 |
|---|---|
| T1 Undercroft | 1 件 tier 1 装备、1 瓶治疗药水、信息物品 |
| T2 Sunken Bell Spring / Sunken Ferry | tier 1–2；Moon-silver Charm、Still-bell Hammer、Homeward Stone |
| T3 Silver Birch Wood / Old Mine / Fallen Tower | tier 2；Silver Birch Bow、Star-iron Blade 材料、Rune Tablet |
| T4 Mist Barrows / Rookery Abbey | tier 2；Warden's Shield、Oathring、Warden's Bone |
| T5 Old Beacon | tier 3；Oathkeeper Plate、Star-iron Warblade / Silver Birch Warbow 加工、重铸 Dawnbreak |
| T6 Mourning Gorge | Dawnbreak（若已重铸）、终局奖励、护命匣相关物品 |

- T1–T2 地牢以消耗品、tier 1 装备和信息为主；不要在第一层塞 +2 武器。
- 每个 Boss/小 Boss 掉 1 件符合层级的装备 + 1 个消耗品 + 1 条线索，不要掉一整套。
- 玩家漏掉关键物品时，允许用价格/任务/打造拿到较弱替代；不要硬锁死主线。

## 4. Dawnbreak (Reforged)：真武器

Dawnbreak 重铸后是一把**可装备、可攻击的 +2 longsword**，不是剧情开关。

- **攻击**：+2 命中。
- **伤害**：1d8+2 radiant；双手握持 1d10+2。
- **对亡灵/邪魔**：额外 1d8 radiant。
- **恐惧**：持剑者对抗恐惧的豁免有优势。
- **晨光**：30 尺明亮光照 + 30 尺微光；亡灵/邪魔在明亮光照内不能隐身。
- **对 Morkan Ash：Dawnbrand**：每轮第一次命中他时，他 DC 17 Cha save；失败则直到他下回合结束不能使用传奇动作/传送/回血；若此时降到 0 HP，他 1d4 天内不能重组，即使护命匣仍在。
- **发放**：真实重铸完成后用 `inventory add` + `preset_id:"dawnbreak-reforged"`。失败/半成品用 `preset_id:"dawnbreak-false"`（+1 longsword，无光耀，Morkan Ash 能感应）。
- **tier 提示**：Dawnbreak 是 tier 4，8 级发放时系统可能提示“高于建议区间”；这是刻意的传说级例外，保留提示即可，不要降级。
- **装备**：用 `inventory equip` 的 `item_id` 装备。系统不会自动把 +2 加到攻击/伤害上；DM 在 `roll_dice` 里写 `1d20+...+2` 和 `1d8+2`，对亡灵/邪魔再加 `1d8`。如果桌面用固定角色卡，可用 `character set` 同步攻击加值。
- **限制**：剑为守土护民而亮；用来屠杀、统治或复仇会黯淡。DM 用这个裁定制造后果，但不要用它惩罚合理的战斗。
- **护命匣**：Dawnbreak 可以作为摧毁护命匣的武器/仪式焦点，但仍需要晨光、真誓或自愿代价；不要因为拿到剑就跳过终局条件。

## 5. 快速发放清单

- **刚到 Greyford**：Dagna 推荐 Watch Spear / Boiled Leather / Militia Shield；Vera 卖 Potion of Healing；Elias 卖圣水（DM 即兴）。
- **第一次远征后**：1 件 tier 1 奖励 + 1 瓶药水；如果玩家救了民兵/商队，给折扣。
- **T2–T3 之后**：+1 装备（Star-iron Blade、Silver Birch Bow、Warden's Shield、Oathsworn Chain、Dagna's Battleaxe）。
- **T4–T5 之后**：Oathkeeper Plate、Star-iron Warblade、Silver Birch Warbow；玩家应开始准备重铸。
- **终局**：Dawnbreak；如果玩家没走圣剑线，用民兵/援军/护命匣计划作为替代奖励。

## 6. 反堆砌

- 不要把 10 件魔法物品塞进一个宝箱；每层地牢 1–2 件关键装备就够。
- 商店不无限供应 +2；围城缺料、涨价、断货都是压力。
- 玩家可以用战利品、任务、保护民兵/商队、修复设施换折扣；Harlan 和 Dagna 都吃这套。
- 装备是工具，不是答案；最终决战仍要看准备、情报、民兵和玩家选择。
