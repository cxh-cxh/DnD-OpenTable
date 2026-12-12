# 支线任务

> **这些支线不在 `seed.quests` 里，开局不会出现在任务栏。** 玩家通过 NPC、地点或事件发现后，DM 才用 `quest add` 加入；刚听到时用 `status:"offered"`，接受后再改 `active`。**玩家一旦明确答应（“我去找”“我帮你们”），立即 `quest add` 为 `active`，不要等任务完成或回到城里；没有奖励也照样发。** 下面每个标题括号里是 quest id。
> 这些是参考流程，不是必做清单。玩家可以跳过、失败、谈判或即兴解决；DM 用现有 `quest` 工具记录，不要强迫玩家按顺序做。
> 玩家是 Greyford 自由人，NPC 的委托是请求，不是命令。玩家可以拒绝、拖延或谈条件；拒绝不自动敌对，只影响态度、报酬或信任（违法除外）。
> 日常打工、议会经费、悬赏和卖战利品见 `dm/economy.md`；这些支线的奖励可以叠加，但不要变成无限刷钱。

| id | 标题 | 发现渠道 | giver | XP |
|---|---|---|---|---|
| `missing-miller-apprentice` | 磨坊的失踪者 | Greyford Mill / Tomas | `tomas-reed` | 800 |
| `wardens-bargain` | 守墓人的交易 | Mist Barrows / Warden's Shadow | `warden-shadow` | 900 |
| `broken-oar-mercenaries` | The Broken Oar 的雇佣兵 | The Broken Oar / Nessa | `nessa-ford` | 700 |
| `refugees-and-spies` | 南门的难民 | 第一波袭击后的南门 | `mara-vane` | 800 |
| `stolen-relic` | 失窃的圣徽 | Temple / Elias | `elias-dawn` | 600 |
| `signal-ironcliff` | 信号塔与援军 | Ford Stables / Council Liaison | `sera-whitlock` | 1000 |
| `blacksmith-star-iron` | 铁匠的星铁 | Emberhand Smithy / Dagna | `dagna-emberhand` | 800 |

发现时用 `quest add` 填入 `id` / `title` / `category:"side"` / `status:"offered"` / `giver` / `objective` / `reward` / `xp` / `xpScope:"party"` / `sessions:["s1-siege"]`；玩家接受后改 `status:"active"`。不要一次性把整张表贴进任务栏。

## 1. 磨坊的失踪者（missing-miller-apprentice）

**触发**：玩家第一次去 Greyford Mill，或 Tomas Reed 在市场上拦住玩家。

**表面**：Tomas 的儿子在围城前失踪；最后有人看见他往南岸古道走。

**真相**：学徒被 Ash Choir 掳走并胁迫，替他传递 Greyford 的守军情报。他不是自愿加入邪教；他害怕、羞愧，可能已经受伤。DM 可以把他放在 Rookery Abbey 的地下室或 Undercroft 的旧储藏室。

**流程**：
1. 问 Tomas / Nessa / Pip → 得到“南岸古道/黑鸦”线索。
2. 去 Rookery Abbey 或 Undercroft → 找到学徒/他的记号。
3. 救出/说服/伪装 → 他给出一条 Ash Choir 巡逻路线或难民探子线索。
4. 回 Greyford Mill → Tomas 修复磨坊，给补给/面粉/20 gp。

**非战斗解法**：潜行、伪装成朝圣者、用 Ash Choir 暗号（从 cultist 身上搜到）、用 Speak with Dead（如果学徒已死）。

**失败推进**：学徒死了/被转化 → Tomas 悲痛，但会把磨坊存粮交给玩家；玩家得到“邪教在招募难民”的情报。不是 NPC 背叛玩家。

**奖励**：磨坊修复（城镇补给 +1）、20 gp、Undercroft 线索、Tomas 的信任。

## 2. 守墓人的交易（wardens-bargain）

**触发**：玩家拿到 Warden's Sigil，进入 Mist Barrows。

**表面**：Warden's Shadow 要队伍念完阵亡者名单，才愿意给 Warden's Bone。

**真相**：名单的一部分在 Rookery Abbey 的墓册里，一部分在 Greyford Library 的旧档里。守墓人要的不是仪式表演，而是玩家真正承诺“守土、护民、不矜”。

**流程**：
1. 从 Abbey/Library 取得名单。
2. 在 Mist Barrows 念名单；可以分几次，错名/漏名会让 Shadow 愤怒。
3. 回答 Shadow 的问题：“你们为什么守 Greyford？”（玩家自由回答；DM 不给标准答案，但不能是“为了钱/为了杀 Morkan Ash”这种明显违背三誓的答案）。
4. 承诺后，Warden's Bone 自愿赠予；如果玩家强夺，骨碎裂。

**非战斗解法**：整条任务不打；用 Religion/History/Performance 增强仪式，用 Speak with Dead 让死者作证。

**失败推进**：玩家念错/强夺 → Shadow 攻击或消失；骨碎裂；玩家可以用一次赎罪/重建仪式补救（需要 Abbey 真文 + 神庙圣水 + 真诚承诺）。

**奖励**：Warden's Bone、Oathstone 祝福（对亡灵恐惧豁免优势一次）、Mist Barrows 侧冢宝藏。

## 3. The Broken Oar 的雇佣兵（broken-oar-mercenaries）

**触发**：玩家在 The Broken Oar 打听雇佣兵，或 Nessa 主动提起。

**表面**：一队雇佣兵欠债/内讧，愿意守城但价钱没谈拢。

**真相**：队伍里有人想拿钱跑路，有人想留下；不是针对玩家的阴谋。玩家可以谈判、比试、还债、找出挑拨者（可能是 Ash Choir 探子，也可能只是贪心的中间人）。

**流程**：
1. 和雇佣兵头目谈；了解他们的价码/顾虑。
2. 选择：付钱（10–30 gp）、比试（三局两胜）、还债（找债主）、找出挑拨者、承诺战利品分成。
3. 成功 → 总攻时 +1 队雇佣兵；失败 → 他们离开或只守一夜。

**非战斗解法**：谈判、表演、 Insight 找出挑拨者、用 Greyford Hall 的任命/信誉担保。

**失败推进**：雇佣兵离开 → 民兵压力更大；玩家可以之后用更好的条件召回，或从难民中招募替补。

**奖励**：雇佣兵援军、酒馆情报折扣、Nessa 的信任。

## 4. 难民与探子（refugees-and-spies）

**触发**：第一波袭击后，一批难民抵达南门。

**表面**：难民求入城；镇公所担心粮食和间谍。

**真相**：难民中混入 1–2 名 Ash Choir 探子；难民本身不知情。镇民/民兵没有故意放水。

**流程**：
1. 决定接纳/拒绝/另寻安置；接纳 → 粮食压力，但获得人力/情报；拒绝 → 士气下降，可能被邪教利用。
2. 调查探子：Insight/Investigation/Perception，或让 Pip 跟踪；可以用 Detect Magic/Detect Evil and Good（如果有）辅助，但不要让一个法术直接点名。
3. 处理探子：逮捕/驱逐/策反/公开审判；避免伤害无辜难民。
4. 安置：市场/神庙/磨坊/旧堡；不同选择影响 `breach` 伤亡和民兵。

**非战斗解法**：社交、调查、谈判、给难民工作/安置。

**失败推进**：探子破坏（放火/开闸/传情报）→ `siege` +1 或 `breach` +1；玩家可以追查/补救。不是“镇民背叛”。

**奖励**：人力（民兵/劳工 +1）、情报（敌军巡逻/袭击时间）、士气。

## 5. 失窃的圣徽（stolen-relic）

**触发**：Elias Dawn 发现 Temple 的圣徽不见。

**表面**：圣徽被盗；镇民议论纷纷。

**真相**（二选一，按桌上走向定）：
- **助祭版**：年轻助祭为了救一个垂死的难民孩子，偷偷拿圣徽去祈祷；他不是恶意，只是害怕。
- **探子版**：Ash Choir 探子偷走圣徽，想用它污染神庙的祝福。

**流程**：
1. 调查神庙/市场/难民区；问 Elias、Vera、难民。
2. 找到助祭/探子；选择归还/掩盖/公开/惩罚。
3. 如果助祭版：玩家可以帮他救孩子（Medicine/Religion/药水），Elias 会原谅；神庙支持 +1。
4. 如果探子版：追回圣徽，清剿同伙；神庙支持 +1。

**非战斗解法**：调查、谈判、医疗、宗教仪式。**不写神庙内部有人故意害玩家**。

**失败推进**：圣徽被污染/损坏 → 神庙祝福减弱；Elias 失望但不会敌对（除非玩家暴力/亵渎）。

**奖励**：神庙支持、治疗折扣、圣水/祝福。

## 6. 信号塔与援军（signal-ironcliff）

**触发**：玩家去 Ford Stables 或 Council Liaison 问援军。

**表面**：修好渡口信号塔/派信使，向 Ironcliff Council 求援。

**真相**：Ironcliff 的援军需要时间；没有信号塔，消息会在最终决战之后才到。修好信号塔后，援军能在总攻中延迟到达（不是立刻解围）。

**流程**：
1. 找 Tun/Sera 了解信号塔位置/坏在哪。
2. 需要材料（100 gp + 木材/铁件）、1 天、一次危险的外出（信号塔在河边/高处，可能遭遇 Ash Choir 斥候）。
3. 修理：Arcana/Investigation/Survival 或合理背景；失败可以重试，但时间/材料消耗。
4. 成功 → `signalTower` flag；总攻时援军延迟到达。

**非战斗解法**：谈判、工程、用魔法（Mending/Message 等）辅助。

**失败推进**：信号塔被破坏/信使被杀 → 援军不会及时到；玩家可以亲自去 Ironcliff 求援（来回 20 天，基本不可行）或靠民兵/Dawnbreak。

**奖励**：延迟援军（总攻时 1 队 Ironcliff 士兵）、Sera/Tun 的信任、Ironcliff 的正式承认。

## 7. 铁匠的星铁（blacksmith-star-iron）

**触发**：玩家去 Emberhand Smithy，Dagna 抱怨没有好铁。

**表面**：Dagna 需要 Old Mine 的星铁锭，给民兵打造装备。

**真相**：星铁在 Old Mine 深库/矿脉；有怪物和毒气。玩家可以自己用，也可以给 Dagna。

**流程**：
1. 去 Old Mine，取得星铁锭（至少 2 块）。
2. 给 Dagna → 她给民兵打造装备（`militia` +1）或给玩家打造 Star-iron Blade（折扣/材料费）。
3. 如果玩家私吞 → 民兵装备不升级；Dagna 不满但不会敌对。

**非战斗解法**：谈判、付钱、用矿工印章/矿工手册找矿脉。

**后续**：玩家 7 级后带更多星铁和 2,000 gp，Dagna 可以打 Star-iron Warblade（+2 longsword；需要 Old Beacon 炉火已点燃，见 `dm/equipment.md`）。

**失败推进**：星铁被毁/被敌人抢走 → 玩家可以再去矿里找，或从 Captain Sable 买高价星铁。

**奖励**：Star-iron Blade、民兵装备升级、Dagna 的信任；后期可升级 Star-iron Warblade。
