# Dawnbreak 重铸法

> 这是 DM 真相。玩家可见文件只给碎片；不要直接把本文件读给玩家。

## 1. 真实方法（唯一有效）

Dawnbreak 不是“把三块碎片熔在一起”那么简单。它是一把守誓之剑：剑身是星铁，剑格是誓约，剑首是归乡；缺任何一层，剑都会脆、暗或拒绝持剑者。

### 必要条件

1. **三件主件**
   - Dawnblade（剑身）：Old Mine 深库的星铁匣。
   - Oathring（剑格）：Rookery Abbey 圣物室。
   - Homeward Stone（剑首）：Sunken Ferry 的铅箱。

2. **重铸地点**
   - Old Beacon 的 Star-iron Forge。镇上 Emberhand Smithy 的炉温不够；Dagna 会明确说会脆裂。

3. **燃料**
   - Silver Birch Wood 的银桦炭。必须是封闭炭窑闷烧的炭，不能见明火。

4. **淬火水**
   - Sunken Bell Spring 内殿的活水；必须用银器盛装，不能用铁器。铁器会让水“死掉”。

5. **剑柄**
   - 银桦木做外衣；Warden's Bone 做内芯。骨必须由守墓人自愿赠予，不能强夺。

6. **炉心**
   - 三枚 Starfire Rune 归位：矿（Old Mine）、塔（Fallen Tower）、誓（Rookery Abbey）。三枚归位后 Star-iron Forge 才会点燃。

7. **时间**
   - 秋末第一次霜降后的黎明；晨光越过 Blackstone Pass 的瞬间淬火。错过要等下一个黎明。DM 可以用天气/云层制造一次“差一点”的紧张，但不要随机没收玩家的准备。

8. **三愿**
   - 持剑者与至少一名见证者在炉前说：**守土、护民、不矜**。顺序必须是这个顺序。见证者必须真心愿意守城；不能是被胁迫的 NPC。

9. **自愿之血**
   - 一位自愿守城者献一滴血混入淬火水。不需要死亡；强迫、欺骗或杀戮会让剑拒绝。血可以是玩家角色、NPC、民兵或难民，只要自愿。DM 要问清楚“你自愿吗”，不要替玩家决定。

10. **持剑者**
    - 任何愿意守土护民的人都可以；没有职业限制。剑在用于守土护民时发挥全部力量；用于复仇、统治或屠杀会黯淡。DM 用这个裁定，不要用它惩罚合理的战斗。

### 仪式步骤（桌面版）

1. 在 Old Beacon 炉心放入三枚 Starfire Rune，点燃 Star-iron Forge。
2. 把 Dawnblade 放入炉膛，用银桦炭加热到晨光色。
3. 把 Oathring 套上剑身，念出三愿（守土、护民、不矜）。
4. 用银器把活水倒入淬火槽；加入自愿之血。
5. 把 Warden's Bone 嵌入剑柄，银桦木包柄。
6. 在晨光越过 Blackstone Pass 的瞬间，将剑身淬入水中；Homeward Stone 嵌入剑首。
7. 持剑者握剑，重复三愿；见证者回应。剑成。

### 重铸后的武器数据（真武器）

Dawnbreak 不是只能展示的剧情道具。重铸成功后用 `inventory add` + `preset_id:"dawnbreak-reforged"` 发放，再用 `inventory equip` 装备。

- **类型**：+2 longsword；可双手握持。
- **攻击**：+2 命中。
- **伤害**：1d8+2 radiant；双手 1d10+2。
- **对亡灵/邪魔**：额外 1d8 radiant。
- **恐惧**：持剑者对抗恐惧的豁免有优势。
- **晨光**：30 尺明亮光照 + 30 尺微光；亡灵/邪魔在明亮光照内不能隐身。
- **对 Morkan Ash：Dawnbrand**：每轮第一次命中他时，他必须做 DC 17 Cha save；失败则直到他下回合结束不能使用传奇动作/传送/回血；若此时降到 0 HP，他 1d4 天内不能重组，即使护命匣仍在。DM 用这个效果制造“斩断灰烬联系”的窗口，但不要让它跳过护命匣。
- **桌面写法**：攻击 `1d20+...+2`，伤害 `1d8+2`；对亡灵/邪魔再加 `1d8`。系统不自动加值，DM 在 `roll_dice` 或角色卡里体现。
- **限制**：剑为守土护民而亮；用来屠杀、统治或复仇会黯淡。DM 用这个裁定制造后果，但不要惩罚合理的战斗。
- **护命匣**：Dawnbreak 可以作为摧毁护命匣的武器/仪式焦点，但仍需要晨光、真誓或自愿代价；拿到剑不等于跳过终局条件。

失败/半成品也可以用 `dawnbreak-false` 发放：它是一把真实可用的 +1 longsword，但没有光耀，也不能破坏护命匣。

### 失败/半成品

- 缺一件主件：剑无法成型；最多得到一把 +1 的星铁剑（用 `star-iron-blade` 或 DM 即兴的 +1 weapon）。
- 缺银桦炭/活水：剑身脆裂；第一次重击（自然 1 或 DM 裁定）会断。
- 缺 Warden's Bone：剑能用但不稳；持剑者对抗恐惧的豁免没有优势，Morkan Ash 可以尝试侵蚀。
- 骨是强夺的：重铸时骨碎裂；剑成“伪 Dawnbreak”（`dawnbreak-false`），+1 longsword，无光耀，Morkan Ash 能感应。
- 三愿顺序错：剑在淬火时碎裂；材料损坏，需要重新准备（DM 给一次补救机会，不要让全队卡死）。
- 没有自愿之血/强迫血：剑拒绝；淬火水变黑；仪式失败。
- 错过黎明：剑身冷却不当；可以下个黎明重试，但材料消耗一半。
- 用护命匣附魔：剑变成 Morkan Ash 的导管；他会通过剑观察/控制持剑者。DM 给一次抵抗/摧毁剑的机会，但后果真实。
- 用无辜者血祭：剑成诅咒剑；持剑者每次长休做 DC 15 Wis 豁免，失败被 Morkan Ash 梦魇侵扰。镇民会发现血祭，Greyford Hall 可能转为敌对。

## 2. 伪方法 / 半真方法

玩家会在书、传闻、NPC 和地牢里遇到这些说法。每条都要有可验证的破绽；DM 不要直接说“假的”，让玩家自己判断。

### 2.1 “找齐三件就能自动复原”

- 来源：White Crow Chronicle 的删改段、酒馆传闻。
- 真假：三件是必要不充分。
- 破绽：Beacon Forge Ledger 说需要炉、炭、水、黎明；三誓真文说需要誓词与自愿之血。

### 2.2 “把碎片交给镇上铁匠熔合”

- 来源：Dagna 的同行、急着交差的商人。
- 真假：半真；碎片可以熔，但镇上炉温不够。
- 破绽：Dagna 会明确说会脆裂；Old Beacon 的 Star-iron Forge 是唯一能处理星铁的地方。

### 2.3 “用护命匣反向附魔普通剑”

- 来源：Ash Choir Codex、被俘 cultist。
- 真假：假/危险；会造出 Morkan Ash 控制的诅咒剑。
- 破绽：三誓真文说剑必须“归乡”；护命匣是 Morkan Ash 的锚，不是圣剑的材料。

### 2.4 “以无辜者的血祭剑”

- 来源：Ash Choir 的伪经、绝望的难民。
- 真假：假；剑拒绝或变成嗜血诅咒剑。
- 破绽：三誓真文说“愿血不取，唯献”；Elias 会明确反对；Warden's Shadow 会拒绝。

### 2.5 “只要一位圣武士祝福普通剑”

- 来源：神庙的简化仪礼、路过骑士的吹嘘。
- 真假：半真；只能得到短暂的对亡灵 +1 祝福，不是 Dawnbreak。
- 破绽：Beacon Forge Ledger 说剑身必须是星铁；White Crow Chronicle 说三件主件。

### 2.6 “剑完整地沉在 Sunken Bell Spring 底”

- 来源：White Crow Chronicle 的删改段、老渔夫。
- 真假：假；泉底只有剑首线索/伪剑，真正剑身在 Old Mine。
- 破绽：旧志这段墨色不同；Old Mine 矿工手册记录星铁库；Drowned Bell Deacon 守的是活水，不是完整剑。

### 2.7 “月银为骨”

- 来源：Silver Birch Hunt 的改句、卖护符的商人。
- 真假：假；月银用于护符和圣水器，不是剑身/剑骨。
- 破绽：月银剑对狼人有效，对 Morkan Ash 无效；Warden's Shadow 说骨是守墓人的。

### 2.8 “三愿顺序不重要”

- 来源：神庙抄本、怕担责任的修士。
- 真假：假；顺序错剑会碎。
- 破绽：神庙石碑与抄本不一致；Rookery Abbey 真文明确顺序；Elias 发现后会承认抄本被改。

### 2.9 “从峡谷直接斩首就能结束战争”

- 来源：酒馆里没去过峡谷的年轻人。
- 真假：半真/危险；Morkan Ash 会死，但护命匣还在，1d4 天后复活。
- 破绽：Ash Choir Codex 提到“灰烬之杯”；Grave Marshal 知道杯的位置；Morkan Ash 不怕一次死亡。

## 3. 线索矩阵

| 来源 | 给什么 | 隐瞒/误导 |
|---|---|---|
| The White Crow Chronicle | 三件主件、Seren 的最后一战、剑身在 Old Mine | “剑沉泉底”是删改段 |
| The Beacon Forge Ledger | Star-iron Forge、银桦炭、活水、黎明 | 最后几页（骨/誓词）被撕走 |
| The Three Oaths（神庙抄本） | 三愿大意、愿血 | 顺序被改、页边“复仇亦誓” |
| The Three Oaths（Rookery Abbey 真文） | 正确顺序、愿血不取 | 需要先打开圣物室 |
| The Silver Birch Hunt | 银桦炭、骨/木/水/誓四要素 | “月银为骨”是改句 |
| The Miner's Handbook | Old Mine 毒气、深库、Miner's Seal | 不知道 Dawnblade 是圣剑 |
| The Fallen Tower Notebooks | Still-bell Hammer、星图小路、黎明对齐 | 不写骨/誓词 |
| The Ash Choir Codex | 护命匣存在、Morkan 的计划 | “护命匣附魔”是陷阱 |
| The Bitterroot Herbal | 银桦露、战地救护 | 不写重铸 |
| The Militia Drill Book | 守城、巷战分区 | 不写圣剑 |
| The Ferry Ledger | Homeward Stone、River Gate Key | 不写真实重铸 |
| Seren Dawn / Warden's Shadow | 骨必须自愿、剑为守土 | 不直接给完整方法 |
| Birch Mother | 银桦炭/木、骨/水/誓 | 可能故意说错一句 |
| Dagna Emberhand | 镇上炉温不够、Old Beacon 才是重铸地 | 不知道完整仪式 |
| Bella Grey | 旧史、书页、神庙抄本问题 | 不知道护命匣位置 |
| Elias Dawn | 三愿、圣水、祝福 | 不知道抄本被改，直到玩家拿真文对照 |

### 3.1 九块拼图（每块只给一部分）

| 碎片 | 来源 | 字面 | 真意 | 误导/破绽 |
|---|---|---|---|---|
| 三件主件 | The White Crow Chronicle | 剑断为 Dawnblade、Oathring、Homeward Stone | 三个主件的位置 | “剑沉泉底”是删改段 |
| 炉、炭、水、黎明 | The Beacon Forge Ledger | 银桦炭、活水、晨光 | Star-iron Forge、燃料、淬火、时机 | 最后几页（骨/誓词）被撕走 |
| 三愿顺序 | The Three Oaths（Rookery Abbey 真文） | 守土、护民、不矜 | 剑格与誓词必须按这个顺序 | 神庙抄本调换了顺序 |
| 四元素隐喻 | The Silver Birch Hunt | 骨为脊，木为衣，水为魂，火为誓 | Warden's Bone、银桦木、活水、炉火/三愿 | “月银为骨”是改句 |
| 剑首归乡 | The Ferry Ledger | Homeward Stone 在铅箱 | 剑首位置 | “把剑送回 Greyford”是误读 |
| 自愿之骨 | Mist Barrows / Warden's Shadow | 骨必须给，不能拿 | Warden's Bone 必须自愿赠予 | “任何英雄的骨都行”是假 |
| 星铁凡火 | Dagna / Old Mine | 星铁不熔于凡火 | 必须去 Old Beacon 的 Star-iron Forge | “镇上铁匠铺也能重铸”是假 |
| 黎明对齐 | The Fallen Tower Notebooks | 晨光越过 Blackstone Pass | 淬火窗口 | “白天就行”是误读 |
| 护命匣陷阱 | The Ash Choir Codex | 用护命匣附魔 | 这是 Morkan Ash 的陷阱 | 会把剑变成他的导管 |

**交叉验证规则**：

- 至少从 **4 个不同来源**拿到碎片，才能安全重铸；单一来源永远不完整。
- 每个来源只负责一类信息：位置、材料、时机、条件、伪方法。不要把完整方法塞进一本书。
- 三件主件齐了但仪式碎片不全，也可以尝试；失败给 `dawnbreak-false` 或一次有代价的挫折，不要直接卡死主线。
- 玩家把不同来源对照时，给 XP/`log_event`/信任奖励，不要只给一句“你说对了”。

### 3.2 民间隐喻解码

| 说法 | 容易被听成 | 真正意思 | 交叉验证 |
|---|---|---|---|
| 骨为脊 | 随便找英雄的骨头 | Warden's Bone，且必须自愿赠予 | Warden's Shadow / Mist Barrows |
| 木为衣 | 活树、月银或普通木柄 | 银桦木做剑柄外衣 | 炭窑 / Birch Mother |
| 水为魂 | 河水、圣水或普通井水 | Sunken Bell Spring 内殿活水，用银器盛 | 炉账 / 泉内殿 |
| 火为誓 | 烧剑、血祭或普通炉火 | Star-iron Forge 的炉火 + 三愿 | Old Beacon / 三誓真文 |
| 剑首归乡 | 把剑送回 Greyford | Homeward Stone 是剑首；归乡是持剑者的誓言 | Ferry Ledger / Seren Dawn |
| 晨光为刃 | 白天打就行 | 霜降后黎明、晨光越过山口的瞬间 | Fallen Tower 星图 |
| 血为契 | 杀无辜者献祭 | 自愿守城者的一滴血 | 三誓真文 / Elias |
| 三愿为箍 | 顺序无所谓 | 守土、护民、不矜，顺序固定 | Rookery Abbey 真文 |
| 月银为骨 | 用月银铸剑身 | 假；月银只用于护符/圣水器 | Silver Birch Hunt 页边批注 |

**给玩家的实体道具**：`players/forge-rubbing.md` 是 Old Beacon 炉账的残页拓片，正面是炉账，背面是猎歌。玩家在 Old Beacon/Fallen Tower 找到炉账时给这张纸；它只给一部分线索，不替代三誓真文和 Warden's Bone。DM 可以把同一段文字抄在纸上、撕掉一角，效果更好。

**失败也要有信息**：玩家用错方法时，让失败揭示一个碎片（例如“铁器盛水，水会死”或“骨不是抢来的”），而不是只说“你们失败了”。

## 4. 给玩家的“拼图”节奏

- 第一次进图书馆：给三件主件和“剑在 Old Mine”的方向；不要给完整仪式。
- 第一次进 Old Beacon 或 Fallen Tower：给炉、炭、水、黎明；让玩家知道“还缺骨/誓词”。
- 第一次进 Rookery Abbey：给正确三愿和“愿血不取”；让玩家知道神庙抄本有问题。
- 第一次进 Mist Barrows：给“骨必须自愿”；让玩家知道强夺会失败。
- 第一次进 Sunken Ferry：给剑首和河闸；让玩家知道三件齐了还不够。
- 第一次进 Mourning Gorge/读 Ash Choir Codex：给护命匣和伪方法；让玩家知道“不毁杯，杀他没用”。

每个来源只给一块；玩家至少需要 3–4 个来源交叉验证。DM 可以用 `detect magic`、`identify`、`speak with dead`、`legend lore`（如果有）和 NPC 对照来奖励调查，但不要用一个法术跳过整个拼图。

## 5. 失败推进

- 如果玩家在仪式中失败：材料损坏，但三件主件通常保留（除非 DM 裁定灾难）；给玩家一次重新准备的机会。
- 如果玩家用伪方法：让他们得到一把“看起来像圣剑”的剑；在关键时刻（对 Morkan Ash、守 Oathstone）暴露问题。不要事后才说“其实无效”；提前给破绽。
- 如果玩家强夺 Warden's Bone：骨碎裂；The Warden's Shadow 不再合作；镇民/神庙可能知道。玩家可以用一次真诚的赎罪/仪式补救，但代价高。
- 如果玩家血祭无辜者：Greyford Hall 可能转为敌对；Elias 会拒绝合作；Dawnbreak 变成诅咒剑。这是玩家选择，不是 DM 陷阱。

## 6. 反内斗提醒

重铸线索可以来自 NPC 的误会、恐惧、学术争论或宗教保守，但不要写成 NPC 故意把玩家引向错误方法。神庙抄本的错误是百年前抄写员改的，不是 Elias 的阴谋；Birch Mother 可能故意说错一句，但她是精类，不是镇民。镇民不会合谋害玩家。
