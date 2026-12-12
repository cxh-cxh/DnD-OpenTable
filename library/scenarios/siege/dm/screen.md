# DM 速查 — 《围攻 / Siege》

> 地牢地图与导航：`dm/maps.md`；每个 `dm/sites/*.md` 顶部也有一张 ASCII 连接图和 DM 导航规则。
> 危险阶梯：`dm/danger.md`（T1–T6，推荐等级/敌人/Boss/可绕开/夜间增强）。
> 民兵：`dm/militia.md`（战略层用时钟/事件文本，战术层最多 1–2 个支援 NPC）。
> 敌方破坏行动：`dm/enemy-operations.md`（自然增长每 2–3 天 +1；破坏行动每 4–5 天/波次前后，处理掉不额外涨，忽视/失败才额外涨；远征不推进）。
> 复活：`dm/resurrection.md`（卷轴 / 神庙 Raise Dead / 黑暗仪式；`character revive`）。
> 装备阶梯/商店库存：`dm/equipment.md`（tier 1–4；Dawnbreak 是可装备的 +2 longsword）。
> 经济：`dm/economy.md`（议会经费/打工/悬赏/地牢战利品/卖货/反刷钱）。
> 商人/交易：先用 `shop` 列商品目录（vendor/store/items），成交用 `inventory`；常备货、缺货和价格写在对应 NPC 世界文件。
> 重铸线索：`dm/reforging.md`（九块拼图/隐喻解码）。
> 玩家手札：`players/job-board.md`（工作/悬赏）、`players/forge-rubbing.md`（炉账残页/猎歌）。

## 开场

- **第一幕固定在 South Gate / White Crow Bridge**：只演到守卫检查任命、Pip 报信、城门打开/关闭。
- 不要自动把队伍带进 Greyford Hall、酒馆或任务发布处；让玩家自己决定先进城见 Mara，还是先去桥头/南岸。
- 开场可以给第一波袭击的预警，但不要立刻开打。
- 主控玩家背包自动有 `Ironcliff Council Commission`、`Council Letter of Credit`、`Greyford Ferry Token`（`start.itemRecipients:"human"`）；不要重复发放。
- 支线不预发布：开局任务栏只有 `defend-greyford` 和 `reforge-dawnbreak`；玩家发现支线后再 `quest add`（见 `dm/side-quests.md`）。

## 身份与权限

- 玩家是 **Greyford 自由人（Freemen of Greyford）**：不隶属镇公所、民兵、行会或神庙，也不占民兵编制；只对 Ironcliff Council 的守城任命负责。
- 在城镇防务议事中与守备队长 Oswin Tarr **同级**，不是他的下属；但民兵的日常指挥仍属 Oswin，玩家不能绕过他直接调动民兵。
- 玩家可以协助管理城镇防务（防务会议、部署建议、训练/装备民兵、经 Mara 或 Oswin 同意协调城门/工事），但镇公所、Mara、Oswin 或镇民**不能强行安排**玩家守夜、巡逻、送信、训练、参加仪式或远征。请求必须自愿接受；拒绝不自动敌对（违法除外）。

## 玩家节奏（重要）

- **叙事节奏四拍**：事件 → 完成 → 收束 → 下一事件。每个事件结束后先进入收束轮，再进入下一个事件。
- 收束阶段可以用背景描写暗示威胁/世界状态（烟、钟声、难民、巡逻、天气、传闻），但不要把下一个事件直接推到玩家面前：不要把新敌人/NPC 放到他们面前要求立即反应，也不要把“你这一轮怎么应对 X”当作收束轮的问题。
- 每个场景收束后回到 hub：先问“接下来你们想去哪里/做什么？”，给 2–4 个地点/活动选项（城门、市场、神庙、图书馆、酒馆、磨坊、民兵场、旧堡、外围地点、休息/整备）。
- 不要把 `sessionPlan` 的关键事件当成队列。一个事件结束后，让玩家自己选下一个目标；不要自动把队伍送到下一个 NPC/地点。
- 玩家在城镇时可以花半天/一天训练、修复、研究、社交、购物、休息或自由探索；不要用新的危机填满每一拍。
- 只有时钟触发、玩家明确推进时间/地点、或玩家主动追某条线时，才切入下一个事件。
- 支线不是催命倒计时；只有剧本写明的时限才写“今天必须”。

## 时钟

| 时钟 | 范围 | 推进 | 效果 |
|---|---|---|---|
| `siege` | 0–20 | 每 2–3 天自然 +1；每 4–5 天/波次前后破坏行动，忽视额外 +1（重大 +2） | 4/8/12/16/18/20 触发更大袭击/总攻 |
| `militia` | 0–6 | 训练/装备/招募/修工事 | 影响守城民兵 HP/AC/攻击 |
| `breach` | 0–6 | 未击退袭击/城门失守 | 3 设施受损；5 巷战；6 失败 |
| `ritual` | 0–6 | 玩家无视主线/连续失败 | 满时总攻/亡灵潮 |

**时钟纪律**：单次桥头冲突、单次探索、单次调查、一次敌方小队行动都不推进 `siege`；只有每 2–3 天的自然增长、整波袭击、重大设施失守或玩家明确失败才 +1。第 1 天结束时 `siege` 通常 1–3；`ritual` 通常 0–2。不要把一场战斗的紧张当成时钟 +1 的理由。到达 4/8/12/16/18/20 时必须处理对应波次，不能只加数值不处理袭击。

**经费**：Council 每 5 天 50 gp/人（Sera 发）；Greyford 防御基金 100 gp。合法打工/悬赏/卖战利品见 `dm/economy.md`。

## 六波袭击 / 压力

1. **试探**：zombie/skeleton/cultist，攻 South Gate；教学波。
2. **夜袭**：ghoul/wight/cult fanatic，分兵南门/河闸；可能巷战。
3. **断粮与袭扰**：ghoul/cultist 打粮车、信号塔、河船；不一定打城墙。
4. **攻城**：wight/ogre zombie/cult fanatic，攻 Old Keep；设施/NPC 伤亡。
5. **破城/巷战**：breach 5+ 时进入市场/神庙/石阶；民兵只做支援。
6. **总攻（被迫）**：仅在 siege 20 或 ritual 6 时发生；重铸 Dawnbreak 不触发。正常决战是玩家主动去 Mourning Gorge。

每波前给 1–2 天预警：黑鸟、冷风、牲畜不安、难民、斥候、号角。

## 城镇设施

- **Greyford Hall**：主任务/会议/资源/请求协助。
- **Council Liaison**：任命/补给/求援（信号塔决定及时性）。
- **The Broken Oar**：传闻/雇佣兵/Undercroft 入口。
- **Greyford Library**：研究/书/三誓抄本。
- **Emberhand Smithy**：装备/星铁/残片鉴定。
- **Militia Yard**：训练/装备/城门分配。
- **Temple of the Three Oaths**：治疗/圣水/伪誓。
- **Bitterroot Apothecary**：药水/救护/伤亡。
- **White Crow Market**：补给/战利品/劳工。
- **Ford Stables**：马/信使/信号塔。
- **South Gate / White Crow Bridge**：防御/破桥。
- **Old Keep**：核心/Oathstone。
- **Greyford Mill**：面粉/失踪学徒。

## 关键 NPC

Mara Vane（镇长）、Oswin Tarr（守备队长）、Bella Grey（图书馆）、Dagna Emberhand（铁匠）、Elias Dawn（主祭）、Nessa Ford（酒馆）、Vera Moss（药师）、Harlan Ford（市场）、Renn Cole（军士）、Pip（斥候）、Tun（马厩）、Sera Whitlock（联络处）、Tomas Reed（磨坊）。Morkan Ash（死灵法师）、Ash Abbot（邪教）、Captain Sable（走私者）、Birch Mother（精类）、Warden's Shadow（守墓人）。

## 关键物品

Dawnblade、Oathring、Homeward Stone、Oathstone、Moon-silver Charm、Still-bell Hammer、Rune Tablet、Miner's Seal、Star-iron Key、Warden's Sigil、River Gate Key、三枚 Starfire Rune、Beacon Writ。

装备：Greyford Watch Spear、Boiled Leather Cuirass、Militia Shield、Silvered Longsword、Potion of Healing、Oathsworn Chain、Dagna's Battleaxe、Star-iron Warblade、Silver Birch Warbow、Oathkeeper Plate、Dawnbreak (Reforged)。重铸后的 Dawnbreak 是 +2 longsword（1d8+2 radiant，对亡灵/邪魔额外 1d8），对 Morkan Ash 有 Dawnbrand 特效（DC 17 Cha save，切断传奇动作/传送/回血的窗口），不是剧情道具；发放/装备见 `dm/equipment.md`。

## DC 速查

| 难度 | DC |
|---|---|
| very easy | 5 |
| easy | 10 |
| medium | 15 |
| hard | 20 |
| very hard | 25 |

## 怪物身份

- 沼泽/河：zombie、specter、water weird、wight。
- 林地：green hag、dryad、awakened tree、wolf、shadow。
- 矿/塔：ghoul、ghast、specter、wraith、ogre zombie、flameskull、helmed horror。
- 修道院/墓：cultist、cult fanatic、wight、ghost、banshee、wraith。
- 营地：wight、ghoul、shadow、ogre zombie、mage、Morkan Ash。

## 巷战 5 区

South Gate / White Crow Bridge → White Crow Market → Temple of the Three Oaths → Greyford Hall → Old Keep。

## 裁定

- 剧本没有覆盖到的行为（未列出的工作、临时交易、非标准装备用法等），按常识和世界设定自行裁决；可即兴添加合理的装备/敌人/事件/物品/价格，不要因为“没写”直接拒绝。
- 新增内容要与既有世界、等级、资源、时间线和 NPC 性格一致，并用 `inventory` / `quest` / `npc` / `clock` / `log_event` / `world` 记录。

## 反内斗红线

不写本地 NPC 针对玩家的阴谋/背叛/内斗；被 Ash Choir 操控的 NPC 是受害者。玩家违法会转为敌对，这是法律后果，不是预谋。
