# 《围攻 / Siege》— DM 总览

## 1. 一句话

White Crow River 河谷的边镇 Greyford 被 Morkan Ash 的亡灵军团围困；小队受内陆 Ironcliff Council 任命，从 Ironcliff 赶来增援。援军只有你们。玩家可以探索河谷、协助训练民兵、守住 Oathstone，并拼出百年前圣剑 Dawnbreak 的真相；这些都是选择，不是镇公所派下的任务。

这不是线性三幕。玩家可以从南门直接去 Mourning Gorge，也可以先钻 Undercroft、跑酒馆、读图书馆、修信号塔、帮磨坊主找儿子。DM 的工作不是把他们推过剧情，而是让每个选择都有代价：时间、补给、民兵、设施、NPC 的生命，以及 Morkan Ash 的仪式进度。

## 2. 两层权力

**Ironcliff Council（内陆）** 离 Greyford 约十天路程。它给小队一纸任命、少量应急补给和“援军随后就到”的承诺。它不能直接指挥 Greyford，也不会背刺玩家；它的限制是距离、程序和优先级。

**Greyford Hall（本地）** 由镇长 Mara Vane、长老会和守备队长 Oswin Tarr 主事。镇民对外来者总体信任、合作、务实；他们欢迎 Ironcliff 的任命，也直说“援军只有你们”。本地 NPC 不搞阴谋、不内斗、不把信任写成陷阱。玩家违法、伤害平民、破坏设施或公开投靠敌人时，镇公所会依法转为敌对——这是后果，不是预谋。

Council Liaison 是 Ironcliff Council 在镇上的小联络处，由 Sera Whitlock 负责。它能验证任命、封存 2–3 箱补给、发送公文和请求援军；它不能越过镇公所调动民兵。没有修复信号塔时，求援消息会在最终决战之后才得到回复。

**玩家身份：Greyford 自由人（Freemen of Greyford）**。小队不隶属 Greyford Hall、民兵、行会或神庙，也不占民兵编制；他们只对 Ironcliff Council 的守城任命负责，通过 Council Liaison 与议会联系。在城镇防务的议事与协调中，玩家与守备队长 Oswin Tarr 同级，不是他的下属；但民兵的日常指挥链仍属 Oswin，玩家不能绕过他直接调动民兵。玩家可以协助管理城镇防务（参加防务会议、提出部署建议、训练/装备民兵、在 Mara 或 Oswin 同意下协调城门与工事），也可以拒绝任何额外的城镇事务。镇公所、Mara、Oswin 或镇民不能强行安排玩家守夜、巡逻、送信、训练、参加仪式或远征；所有请求都是请求/雇佣/交易，拒绝不自动敌对，只影响态度、报酬或信任。玩家违法时仍按 Greyford 法律处理。

## 3. 单 session 框架

本剧本只有一个 `sessionPlan` 节点：`s1-siege`。它不代表一次三小时聚会，而是一整段可长可短的围城战役。关键事件是地点/时间/条件触发的参考节拍，不是必做清单；跳过不发 XP，也不阻止推进。

玩家可以重复探索同一地点。第一次进入时描述外层和明显威胁；第二次、第三次用剩余层次、随机遭遇、世界变化和时钟推进填充。不要因为玩家第一次没找到就永久关闭内容，也不要把所有秘密一次倒完。

## 4. 开场

**开场硬规定**：第一幕必须从队伍抵达 **South Gate / White Crow Bridge** 开始。DM 只演到守卫检查任命、Pip 报信、城门打开/关闭为止；**不要自动把队伍带进 Greyford Hall、酒馆或任务发布处**。玩家自己决定先去哪；如果他们要见 Mara，再切到 Hall。

秋雨从 Blackstone Pass 的方向压过来，把 Greyford 的南门浇成一片泥。玩家带着 Ironcliff Council 的任命书抵达 White Crow Bridge；守卫先看任命，再看他们身后的路，像是在确认后面还有没有第二支队伍。

Pip 从门楼跑下来，披风上全是水。他说南岸又出现了黑鸟，滩地上有尸体；Oswin Tarr 已经封了南门，Mara Vane 在 Greyford Hall 等他们。城门开了一条缝，里面的 White Crow Market 湿得发亮，民兵在搬拒马，铁匠铺的烟囱还亮着，Temple of the Three Oaths 的门开着。镇子里没有惊慌的哭喊，只有一种被压低的忙碌。

守卫把任命书还给领队，退开一步。雨从门楼的檐口滴下来，在玩家脚边砸出小坑。Pip 看看他们，又看看南岸的黑云，等他们决定：先进城见 Mara，还是先去桥头看看那些尸体。

**不要替玩家做这个选择**。第一波袭击的预警已经在雨里，但时间还没到；让玩家先站在城门口，感受 Greyford 的忙碌和南岸的威胁，再决定往哪走。

**开局携带**：主控玩家（人类）的背包里已经由 `start.items`（`itemRecipients:"human"`）自动放入 `Ironcliff Council Commission`、`Council Letter of Credit`、`Greyford Ferry Token`；不要再手动发一遍。**支线任务不在 `seed.quests` 里**，开局任务栏只有两个主线；玩家发现支线后再用 `quest add` 加入（见 `dm/side-quests.md`）。

## 5. 河谷地图与锁钥

Greyford 是 hub。外围有 10 个可探索地点：

- **Undercroft**：城镇地下道；连接酒馆地窖、Old Mine、河闸和 Old Keep。
- **Sunken Bell Spring**：沼泽圣泉；活水、Moon-silver Charm、沉钟。
- **Silver Birch Wood**：银桦林；银桦炭、银桦木、Birch Mother。
- **Old Mine**：旧矿；Dawnblade、Star-iron Key、Starfire Rune·矿、星铁锭。
- **Fallen Tower**：法师塔；Still-bell Hammer、星图、Starfire Rune·塔、法术书。
- **Rookery Abbey**：废墟修道院；Oathring、三誓真文、Warden's Sigil、Starfire Rune·誓。
- **Mist Barrows**：雾冢；Warden's Bone、第一代守墓人的真相。
- **Sunken Ferry**：沉船渡口；Homeward Stone、River Gate Key、Captain Sable。
- **Old Beacon**：旧烽火台；Star-iron Forge、最终重铸仪式场。
- **Mourning Gorge**：Morkan Ash 的营地；Beacon Writ、护命匣、最终 Boss。

核心锁钥链（完整表在 `dm/reforging.md` 和各地点的 DM 文件）：

1. Greyford Library 的《The White Crow Chronicle》→ Sunken Bell Spring 内殿的钟谱。
2. Sunken Bell Spring 的 Moon-silver Charm → Silver Birch Wood 月雾。
3. Silver Birch Wood 的银桦炭 → Old Mine 下层毒气。
4. Undercroft 的 Miner's Seal → Old Mine 深库。
5. Old Mine 的 Star-iron Key → Rookery Abbey 圣物室。
6. Rookery Abbey 的 Warden's Sigil → Mist Barrows 封印石。
7. Mist Barrows 的 Warden's Bone（自愿赠予）→ Old Beacon 炉心封印。
8. Undercroft 的 Rune Tablet → Fallen Tower 地下档案。
9. Fallen Tower 的 Still-bell Hammer → Sunken Bell Spring 内殿（与钟谱二选一）。
10. Old Beacon 的三枚 Starfire Rune → Star-iron Forge 炉心。

可选/冗余：Sunken Ferry 的 River Gate Key → Undercroft 水门；Sunken Ferry 的 Homeward Stone → Dawnbreak 剑首；Mourning Gorge 的 Beacon Writ → Old Beacon 外门（也可从星图小路/攀爬进入）。

每条关键锁至少有一条冗余路径或替代信息源。玩家卡住时，先给“下一步能查什么”，不要直接给答案。

## 6. 玩家每天能做什么

把“今天”当成资源单位。一次外出远征通常消耗 1 天；训练民兵、修复工事、研究、跑支线也消耗时间。DM 不需要精确到小时，但要让玩家感到选择：

- **探索**：去 1 个外围地点，或重复探索一个地点。
- **城镇准备**：训练民兵、装备民兵、修桥/修墙、修信号塔、治疗伤员、招募雇佣兵。
- **研究/社交**：图书馆、神庙、酒馆、市场、Council Liaison、Greyford Hall。
- **守城**：袭击预警后，布置城门、疏散平民、准备火油/圣水/拒马。
- **支线**：磨坊学徒、守墓人交易、雇佣兵、难民、圣徽、信号塔、星铁。

**自然增长**：每过 2–3 天，`siege` +1；Morkan Ash 的军队在推进，和玩家是否远征无关。**额外压力**：每 4–5 天，或每波袭击前后，DM 触发一次敌方破坏行动（见 `dm/enemy-operations.md`）——断粮、砸信号塔、污染水源、墓园招魂、桥头袭扰、截信使、难民渗透、伐木造械。玩家处理掉 → 不额外涨；忽视/失败 → 额外 `siege` +1（重大 +2）。**玩家远征/探索本身不推进 `siege`。** 不要让玩家无限准备；也不要每走一步就刷怪。袭击是压力，不是随机惩罚。

**时钟纪律**：单次桥头冲突、单次探索、单次调查、一次敌方小队行动都不推进 `siege`；只有每 2–3 天的自然增长、整波袭击、重大设施失守或玩家明确失败才 +1。第 1 天结束时 `siege` 通常 1–3；`ritual` 通常 0–2。不要把一场战斗的紧张当成时钟 +1 的理由。

**每场收束后回到 hub**：先问玩家“接下来你们想去哪里/做什么？”，给 2–4 个地点/活动选项；不要把 `sessionPlan` 的关键事件当成队列，也不要自动把队伍送到下一个 NPC/地点。支线不默认附带“今天必须完成”的隐藏时限；只有剧本/时钟明确写出时限时才写。

## 6.1 叙事节奏（硬规则）

- **事件**：从当前世界状态（NPC 目标/议程、时钟、地点、玩家上一步行动的后果）产生一个需要玩家决策和检定的处境；不要从 `sessionPlan` 按顺序拿事件，也不要用随机遭遇填表。
- **完成**：事件必须有明确结果和代价；结算检定，更新任务/时钟/NPC/物品/世界状态，叙述后果。
- **收束**：事件结束后必须有一个安静的收束轮。总结当前局势、已知线索、可用地点/资源、时间压力；不要新增威胁、线索或事件。可以用背景描写暗示远处的威胁/世界状态（烟、钟声、难民、巡逻、天气、传闻），但不要把下一个事件直接推到玩家面前：不要把新敌人/NPC 放到他们面前要求立即反应，也不要把“你这一轮怎么应对 X”当作收束轮的问题。问玩家“接下来你们想去哪里/做什么？”，options 给 2–4 个地点/活动。
- **下一事件**：只有玩家在收束轮选择方向、时间推进到时钟/世界触发点、或世界状态产生必须立即处理的后果时，才开下一个事件。玩家选择去哪里，就从那个地点/行动产生事件；不要把他们送回 keyEvent 队列。

## 7. 围城时钟

- `siege`（0–20）：围攻升级。到 4/8/12/16/18/20 触发更大规模袭击/总攻；玩家可以通过侦察、拦截信使、破坏营地、击杀副官延缓。
- `militia`（0–6）：民兵战备。训练、装备、招募、修工事提升；影响守城时民兵的 HP/AC/攻击和能守住的城门数。
- 民兵分两层：战略层用 `militia` 时钟 + `log_event` + 事件文本结算，不逐个跑回合；玩家战场上最多 1–2 个支援 NPC。完整规则见 `dm/militia.md`。
- `breach`（0–6）：城镇破损。每次未击退的袭击 +1；3 时部分设施受损，5 时进入巷战，6 时 Old Keep 失守、任务失败。
- `ritual`（0–6，DM 隐藏）：Morkan Ash 的仪式进度。玩家长期无视主线或连续失败时推进；满时他主动总攻/完成亡灵潮。

**总攻的定位**：`s1-final-assault` 是“玩家行动太慢”导致的被迫最终决战，只在 `siege` 20、`ritual` 6，或 DM 判定玩家完全放弃/拖到无法挽回时发生。正常流程是玩家主动去 Mourning Gorge 打败 Morkan Ash。**重铸 Dawnbreak 不会触发总攻**；Morkan Ash 会派副官/斥候来夺剑，DM 可以加一次夺剑袭击，但不推进总攻。

时钟不是固定脚本。玩家可以用侦察、破坏、谈判、击杀副官、修复信号塔、重铸 Dawnbreak 等方式改变；DM 让行动有可见效果。修复信号塔不直接降 `siege`，但决定 Ironcliff 援军能否在最终决战前到达。

## 8. 圣剑路径

Dawnbreak 断成三件：Dawnblade（剑身）、Oathring（剑格）、Homeward Stone（剑首）。真实重铸法在 `dm/reforging.md`，玩家可见文件只给碎片。

关键点：

- 剑身 Old Mine 深库；剑格 Rookery Abbey 圣物室；剑首 Sunken Ferry 铅箱。
- 重铸在 Old Beacon 的 Star-iron Forge，不在镇上铁匠铺。
- 需要银桦炭、Sunken Bell Spring 内殿活水、银桦木、Warden's Bone（自愿）、三枚 Starfire Rune、三愿、自愿之血、黎明。
- 伪方法包括“镇上熔合”“护命匣附魔”“无辜者血祭”“月银重铸”“剑沉泉底”“三愿顺序不重要”。每条都有可验证的破绽。
- 真实方法被拆成 **九块拼图**（三件主件、炉/炭/水/黎明、三愿顺序、四元素隐喻、剑首归乡、自愿之骨、星铁凡火、黎明对齐、护命匣陷阱），分布在书、NPC、地牢和 `players/forge-rubbing.md`；单一来源永远不完整。完整矩阵和隐喻解码见 `dm/reforging.md`。
- 重铸完成后用 `inventory add` + `preset_id:"dawnbreak-reforged"` 发放；它是可装备的 +2 longsword（1d8+2 radiant，对亡灵/邪魔额外 1d8），对 Morkan Ash 有 Dawnbrand 特效，不是剧情开关。失败/半成品发 `dawnbreak-false`（+1 longsword，无光耀）。完整用法见 `dm/equipment.md`。

玩家不需要重铸 Dawnbreak 才能结束战役；他们可以用民兵、援军、护命匣破坏、甚至说服/欺骗 Morkan Ash 拖延。但 Dawnbreak 是最直接的“英雄路径”，也是玩家拼线索的主要回报。

## 8.1 隐藏的终局主任务

`break-morkan-ash` 不在初始任务列表里；当玩家确认护命匣存在或进入最后阶段时，DM 用 `quest add` 加入（内容见 `dm/secrets.md`）。在那之前，玩家只知道 Morkan Ash 会回来，不知道护命匣的具体位置。不要让初始玩家 prompt 出现“护命匣”答案。

## 9. 结局

- **主动出击 Mourning Gorge**：玩家在被迫总攻前主动进攻，打败 Morkan Ash 并摧毁护命匣；这是正常决战结局。
- **守住 Greyford**：如果玩家拖到总攻，击退总攻，Oathstone 完整；Greyford 继续存在。
- **重铸 Dawnbreak**：圣剑成型，玩家可以挑战 Morkan Ash；重铸本身不触发总攻。
- **摧毁护命匣**：Morkan Ash 无法复活；即使城镇受损，也算终结威胁。
- **撤退/失守**：Old Keep 失守则任务失败；但可以用 Dawnbreak 打开突围、带平民撤往 Ironcliff，留下失败推进。
- **与 Morkan Ash 谈判**：他不接受真正和平，但玩家可以用碎片、Oathstone 或护命匣位置拖延，争取一夜准备。

## 10. 裁定原则

- 先问“玩家想做什么”，再决定谁参与、谁检定、谁承担后果；不要用“这里没有剧情”拒绝合理行动。
- **剧本没有覆盖到的行为**（例如未列出的工作、临时买卖、非标准装备用法、即兴社交），DM 可以按常识和世界设定自行裁决，不需要先找到对应的规则条目。DM 也可以自行添加合理的装备、敌人、事件、物品、价格和后果；只要与既有世界、等级、资源、时间线和 NPC 性格一致，并用现有工具记录（`inventory` / `quest` / `npc` / `clock` / `log_event` / `world`）。不要因为“剧本没写”直接拒绝玩家。
- 玩家明确接受 NPC 的具体委托/承诺（找失踪者、护送、调查、送信、守夜等）时，立即用 `quest add` 发布任务，即使没有奖励；至少写 `title` / `objective` / `giver`，`reward` 可空。不要只把委托留在叙述里。
- 关键事件不是必做清单；玩家跳过、谈判、绕开或失败都应有后果和推进。
- 时钟推进要让玩家看见征兆，不要突然宣布城破；每次袭击前给 1–2 天预警。
- NPC 不替玩家做决定，也不针对玩家搞阴谋；他们的限制是资源、距离、程序和恐惧。
- 玩家违法会转为敌对，但这是法律和镇民的反应，不是预谋背叛。
- 不要 fudge 骰子；如果玩家早期去 Mourning Gorge，让他们承担后果，但可以用 Morkan Ash 的傲慢制造失败推进（俘虏、夺碎片、丢回河谷），而不是每次都 TPK。
- 让 5e 的消耗有意义：法术位、生命骰、药水、弹药、火把、口粮、银粉/圣水、民兵装备。长休只能在 Greyford、安全营地或魔法庇护所。
- 装备按 `dm/equipment.md` 的 1–8 级阶梯发放：前期 tier 1、中期 tier 2、后期 tier 3、终局 tier 4；不要把 +2 装备提前当普通战利品。
- 经济按 `dm/economy.md`：议会每 5 天发 50 gp/人，玩家可以打工、接悬赏、卖战利品；同时要付生活、药水、民兵、修复和复活。玩家应该能靠合法收入准备，不靠 DM 施舍。

## 11. 建议节奏（不是强制）

| 阶段 | 玩家等级 | siege | 建议压力 |
|---|---|---|---|
| 立足 | 1–3 | 1–4 | 第一波；图书馆/酒馆/Undercroft；认识 Greyford |
| 深入 | 4–6 | 5–12 | 第二/第三波；锁钥地牢；开始重铸 |
| 决战 | 7–8 | 13–20 | 攻城/巷战；玩家主动去 Mourning Gorge；只有拖延/仪式满才在 Old Keep 被迫总攻 |

如果玩家升级快，增加袭击规模/怪物数量；如果玩家升级慢，给更多情报、援军、民兵训练和失败推进。不要用“等级不够”阻止玩家去任何地方；用世界信号和后果说话。
