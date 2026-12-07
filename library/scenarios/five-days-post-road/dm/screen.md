# 五日驿路 — DM 速查

## NPC 速查

| NPC | 位置 | 想要 | 可观察的秘密 |
|---|---|---|---|
| Oren Vask | 铜砧镇公会 | 晋升、保住职务 | 不敢碰匣子；新蜡下有旧矿号 |
| Nella Fenn | 灰桅驿站 | 保住驿站和 Tamsin | 酒窖里藏着失踪信使 |
| Tamsin Vale | 驿站酒窖 | 活下来、洗清自己 | 货单被改过；日志有空白页 |
| Kara Flint | 断牙隘口 | 抢下匣子、让公会疼 | 手下戴名字布条；知道买家是 Cassian |
| Halden Rook | 银炉城分会 | 城市稳定、仪式成功 | 知道匣子不是灯；压下裂缝报告 |
| Maera Voss | 分会公事房 | 自保、被看见 | 抄了工事图 |
| Ysolde | 旧档案室 | 名字别被忘掉 | 保留原始矿工名册 |
| Cassian Vell | 银泪仓库 | 水权、扳倒 Rook | 雇了断牙众；银泪铜牌 |

> 第一段没有验货/收费；断牙众要货，不要过路费。全程只有银炉城终点交货需要核验封蜡。

## 关键日期 / 截止

- 第 1 天 = 丰获月 3 日，06:00 出发。
- 第 2 天 = 4 日；第 3 天 = 5 日；第 4 天 = 6 日；第 5 天 = 7 日。
- **交付截止：第 5 天 18:00。** 第 5 天入夜仍未交付 = 逾期；仪式仍会举行，队伍还能阻止/调查。
- 每个黎明用 'set_scene' 的 'in_world_date' 更新显示文本。

## 旅行速查

| 段 | route_id | from → to | 参考分钟 | 紧张度 | 系统 notice |
|---|---|---|---|---|---|
| 1 | 'copper-anvil-grey-sail' | 铜砧镇 → 灰桅驿站 | 600 | 较安全：自然环境为主，NPC 少 | 360 白蜡溪浅滩 waypoint |
| 2 | 'grey-sail-broken-tooth' | 灰桅驿站 → 断牙隘口 | 600 | 最危险：断牙众追货、设伏、拦路 | 480 矿工神龛与山路 waypoint |
| 3 | 'broken-tooth-silverforge' | 断牙隘口 → 银炉城 | 600 | 较安全：官道/商路，不设伏 | 480 旧引水渠（安全路段）waypoint |

- 旅行轮默认 60 分钟；'round resolve' 传 'travel_minutes'（0=事件/探索轮，=duration_minutes 正常，>duration_minutes 急行）。
- 系统只发 waypoint/低补给 notice；遭遇由 DM 在下一轮开场用 'roll_dice(secret)' 按 encounterChance（5/30/5）与 legMinutes（180/90/180）或遭遇表判断，系统不掷。
- **沿途没有验货站、收费关卡或登记；只有银炉城终点交货需要核验封蜡。**
- 到达后 location 由系统更新；DM 只 'set_scene' 描述内部。
- 休息用 'thread wait' 到次日 06:00；不要用 tick 赶路。

## 关键 DC

| 场景 | 检定 | DC |
|---|---|---|
| 观察匣子过轻/低鸣 | Perception/Investigation | 12 |
| 发现新蜡下旧矿号 | Investigation | 14 |
| 看穿 Oren 回避 | Insight | 12 |
| 逼 Oren 说封蜡 | Persuasion / Intimidation | 13 / 14 |
| 过白蜡溪（涉水） | 全队 Athletics/Survival | 13 |
| 固定渡河绳 | Athletics | 12 |
| 读懂泡水货单 | Investigation | 10 |
| 说服 Nella 带路 | Persuasion | 13 |
| 修渡口铁链 | Athletics/工具 | 12 |
| 治疗 Tamsin | Medicine | 12 |
| 观察断牙众盯梢 | Perception/Survival | 12 / 13 |
| 断牙众的名字布条 | Insight | 12 |
| 见证人回执上的“记忆抚平”条款 | Insight | 12 |
| 纪念广场空白铜牌 / 旧矿口无字碑 | History/Investigation | 10 / 12 |
| 山羊道潜行 | 全队 Stealth | 15 |
| 藏匣/假货骗过劫道者 | Deception / Sleight of Hand | 15 / 14 |
| 和 Kara 谈条件（货/时间） | Persuasion | 16 |
| 旧引水渠石拱线索 | Investigation | 13 |
| 抬铁闸 | Athletics | 14 |
| 躲落石 | Dex save | 13 |
| 旧档案室找名册 | Investigation | 13 |
| 说服 Ysolde | Persuasion | 13 |
| 拿 Maera 抄件 | Investigation / Persuasion / Intimidation | 14 / 13 / 15 |
| 银泪仓库找账本 | Investigation | 13 |
| 第七池感知记忆 | Arcana | 14 |
| 最终仪式说服 | Persuasion | 15 |
| 到达晶体 | Stealth/Athletics/Acrobatics | 14 |
| 稳定晶体 | Arcana（Ysolde 指导 13） | 15 |

## 战斗数值（SRD 风格）

- **断牙众 Bandit**：AC 12，HP 11，scimitar +3（1d6+1），light crossbow +3（1d8+1）。
- **断牙斥候 Scout**：AC 13，HP 16，shortbow +4（1d6+2），scimitar +3（1d6+1）。
- **Dorn（Thug）**：AC 11，HP 32，mace +4（1d6+2），Pack Tactics。
- **Kara Flint（Bandit Captain 轻量版）**：AC 15，HP 45，2 次 scimitar +4（1d6+2）；Parry +2；短弩 +5（1d8+2）。Half HP 或 Dorn 倒下时考虑撤退，不为货送命。
- **公会护卫 Guard**：AC 16，HP 11，spear +3（1d6+1）。
- **公会巡察 Spy**：AC 12，HP 27，shortsword +4（1d6+2），hand crossbow +4（1d6+2），Sneak Attack 2d6。
- **Cassian 的 Thug / Guard**：用上面 Thug/Guard；Cassian 本人 AC 12，HP 18，短剑 +2（1d6），优先逃跑/谈判。
- **驮马 / 骡**：AC 10，HP 11；受惊时 Dex save DC 12 控制。

## 遭遇表（d6，非必用）

### 第一段（较安全，环境为主）
1. 浅滩涨水（环境，DC 13）。
2. 死骡与信筒（线索）。
3. 一辆翻倒的商车，车夫需要帮忙（社交，可能给驿站消息）。
4. 1d4 只狼（饥饿，非主动）。
5. 远处有人观察队伍，但不接触（不给战斗，只给被盯上的感觉）。
6. 无 encounter；只给河声和冷雾。

### 第二段（最危险，断牙众抢货）
1. 落石（Dex DC 13，2d6）。
2. 断牙斥候（1 Scout，吹哨撤退）。
3. 逃难矿工一家（给旧矿信息，怕公会）。
4. 断轮货车堵路（Athletics/Animal Handling）。
5. 废矿坑（Survival DC 13，掉下去 1d6）。
6. Dorn 的巡逻（1 Thug + 2 Bandit，拦路要匣子，不收费）。

### 第三段（较安全，官道/商路）
1. 旧引水渠松动石拱（可选环境风险，Dex DC 13，1d8；不安排敌人）。
2. 进城难民/商贩（消息：旧城区裂缝）。
3. 一辆坏在路边的货车，车夫需要帮忙（社交）。
4. 城卫巡逻（Guard 2，维持秩序；不查货、不验封）。
5. 无 encounter；只给城市烟和彩旗。
6. 无 encounter；直接进入城门和交付准备。

## 最终仪式追踪

- 先到 3 者结束：第 3 次成功立刻进入结局选择；第 3 次失败立刻由 Rook 完成仪式或晶体失控。
- 每个有效行动计 1 次；确凿证据/证人可自动成功一次。
- 3 成功：队伍选择结局方向（公开/改革/毁掉/交易）；DM 按 dm/secrets.md 后果收尾。
- 战斗中每轮会消耗仪式时间；如果队伍全员参战，让 1 名 NPC/证人拖住仪式或给一次“仪式推进”提示。

## 奖励

- 交付：120 gp；封蜡完整时 +20 gp 准时；30 gp 已预付。
- 公开/改革：公会酬谢 100 gp 或等价物资；Ysolde 的矿工铜牌（对矿难/公会历史检定有优势，DM 裁定）。
- 打碎晶体：无公会余款；遗属可能凑 50 gp 和一枚旧矿牌。
- 交易：Cassian 给 150 gp，但公会通缉/水权易手。
