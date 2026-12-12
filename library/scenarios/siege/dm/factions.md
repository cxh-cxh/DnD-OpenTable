# 派系

## 1. Ironcliff Council（内陆任命者）

- **目标**：守住 Blackstone Pass 西侧，限制 Morkan Ash 进入东境，把损失控制在可接受范围。
- **资源**：一纸任命、少量应急补给、延迟的援军、Ironcliff 的赏金、定期守城经费（50 gp/人/5 天）。
- **限制**：离 Greyford 十天路程；议会程序慢；边境不止 Greyford 一个麻烦；经费需要报告，信号塔坏了会延迟。
- **对玩家**：合作，但资源有限。Sera Whitlock 会帮玩家把求援送出去；她不能伪造命令，也不会背刺。
- **玩家可以**：用信号塔/信使求援；用战功/报告争取补给和经费；用 Ironcliff 的任命压 Greyford Hall（慎用，镇民反感“拿内地压人”）。

## 2. Greyford Hall（本地政府/民兵）

- **目标**：守住 Greyford、保护 Oathstone、减少平民伤亡。
- **资源**：民兵、旧堡、设施、镇民、少量金币/补给、100 gp 防御基金。
- **限制**：民兵训练不足；设施老旧；资源有限；玩家违法会转为敌对。
- **对玩家**：合作、务实、信任。Mara Vane 和 Oswin Tarr 会直说困难，不会设局。
- **玩家身份**：Greyford 自由人（Freemen of Greyford），不隶属镇公所、民兵、行会或神庙，只对 Ironcliff Council 的守城任命负责；在防务议事中与 Oswin 同级，不是他的下属，但民兵的日常指挥仍属 Oswin。
- **玩家可以**：接主任务、协助训练/装备民兵、在 Mara 或 Oswin 同意下协调城门与工事、申请物资、参加镇民会议、修复设施；用防御基金或自己的钱升级城防。
- **不能强迫玩家**：镇公所、Mara、Oswin 或镇民不能强行安排玩家守夜、巡逻、送信、训练、参加仪式或远征。请求必须由玩家自愿接受；拒绝不自动敌对，只影响态度、报酬或信任。
- **敌对条件**：玩家袭击平民/民兵、破坏防御、投靠敌人、反复违法。敌对是法律后果，不是阴谋。

## 3. The Ash Choir（邪教）

- **目标**：完成 Morkan Ash 的复活仪式，把 Greyford 变成亡灵城。
- **资源**：Rookery Abbey、cultists、Ash Abbot、部分走私者交易、难民中的探子。
- **限制**：人数不多；不敢正面攻 Greyford；依赖 Morkan Ash 的力量。
- **对玩家**：敌对。他们会渗透、欺骗、伏击，但不控制 Greyford Hall。
- **玩家可以**：清剿 Abbey、识别难民探子、策反被胁迫者、夺取真文/护命匣线索。
- **红线**：被 Ash Choir 操控的 NPC 是受害者；不要写成镇民预谋背叛。

## 4. River Smugglers（河上走私者）

- **目标**：保住船、货和退路；在围城中赚一笔。
- **资源**：沉船、河闸、Undercroft 水门、Captain Sable 的船员。
- **限制**：不愿为任何人送命；怕 River Ghost；怕 Greyford 封河。
- **对玩家**：中立/可交易。Captain Sable 可以谈判、收买或威胁；她不是 Ash Choir 的人。
- **玩家可以**：买 River Gate Key、雇船运兵、换取撤离路线、帮她解决 River Ghost。
- **红线**：走私者可以坐地起价、隐瞒信息，但不会假装盟友再背刺；他们的限制是利益和恐惧。

## 5. 派系互动

- Ironcliff Council 与 Greyford Hall 互相需要，但互不指挥；玩家是两者之间的桥。玩家是 Greyford 自由人，只对 Council 的守城任命负责，不是镇公所的下属；镇公所可以请求协助，不能强行派活。
- Ash Choir 试图利用难民和走私者，但不控制镇公所。
- River Smugglers 可以给 Ash Choir 卖情报，也可以给玩家卖情报；他们只认钱和退路。
- 没有“隐藏反派镇长”“神庙阴谋”“民兵出卖玩家”的桥段。冲突来自外部威胁、资源不足、误会和玩家选择。

## 6. 派系状态建议

DM 可以用 `seed.flags` 或 `world` 文件记录：

- `ironcliffCommission`：玩家是否仍有合法任命。
- `greyfordHostile`：镇公所是否敌对。
- `ashChoirAlert`：邪教是否知道玩家在找剑。
- `sableDeal`：是否与 Captain Sable 达成交易。
- `signalTower`：信号塔是否修好。
- `militiaTrained`：民兵是否经过训练。
- `councilStipend`：议会经费（perMember / periodDays / lastPaidDay / arrears）。
- `greyfordDefenseFund`：Greyford Hall 的防御基金余额。

不需要新增核心机制；用现有 `quest`、`npc`、`clock`、`world`、`inventory` 工具结算。金币和经费见 `dm/economy.md`。
