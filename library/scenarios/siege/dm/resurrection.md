# 死亡与复活

> 死亡必须真实，但队友不应该因为一次倒霉的死亡豁免就永久退场。本剧本提供三种复活方式；都需要 DM 用 `character revive` 记录，且只能在非战斗时使用。

## 0. 死亡状态

- 0 HP：昏迷，回合开始掷死亡豁免；3 成功稳定，3 失败死亡（DM prompt 规则）。
- 3 失败后，DM 用 `character status add` 写 `dead`，描述死亡原因/时间；不要只在旁白里说“他死了”。
- 只有 `dead` / 0 HP 的目标才能被复活；普通治疗只能救昏迷/稳定，不能让死者回来。
- 复活后 HP 默认 1；`character revive` 会清除 `dead`/`dying`/`unconscious`/`死亡`/`濒死`/`昏迷`/`stable`。

## 1. 复活卷轴（稀有物品）

**物品**：`revivify-scroll`（Scroll of Revivify）。它不是固定放在某个房间，而是在探索隐藏处时**极低概率**发现；全战役最多 1 张。

- **发现方式**：每当玩家彻底搜索一个隐藏宝箱、暗格、沉船铅箱或古墓侧室，DM 可以为该地点掷一次 d100（每个地点最多一次；不要每进一个房间就掷）。**99–00 才发现卷轴**。推荐地点：Rookery Abbey、Old Beacon、Sunken Ferry、Fallen Tower、Old Mine、Mist Barrows。没有发现时，隐藏处给普通战利品/线索。
- **限制**：不限制死亡时间（只要尸体还在）；尸体完整；非战斗时使用；一次性。
- **代价**：消耗卷轴本身。卷轴是稀有品，没有额外钻石要求（如果 DM 想加 300 gp 钻石也可以，但本剧本默认卷轴就是代价）。
- **系统操作**：
  1. 确认死者有 `dead` 状态。
  2. `character revive`：`id`、`method:"scroll"`、`item_id:"revivify-scroll"`、`cost:"Scroll of Revivify"`。
  3. 系统消耗卷轴、设置 HP、清死亡状态、写审计。
- **叙事**：卷轴上的字会在读到最后一行时烧掉；复活者醒来时记得一片冷光，不记得死亡过程。

## 2. Temple of the Three Oaths 的 Raise Dead

**地点**：Temple of the Three Oaths，Elias Dawn 主持。

- **限制**：死亡不超过 10 天；尸体完整；非战斗时；需要 Elias 在场/愿意主持。
- **代价**：500 gp 钻石（或等价的神庙材料/一笔大额捐赠）+ 一次三誓承诺。承诺可以是：守住 Greyford、保护难民、修复神庙、完成一个神圣任务。DM 不要免费复活；代价必须具体。
- **系统操作**：
  1. 玩家支付钻石/承诺（`inventory`/`quest`/`log_event`）。
  2. `character revive`：`method:"temple"`、`cost:"500 gp diamond + oath"`、`note` 写承诺。
  3. 系统加 `复生虚弱`：直到长休，攻击/豁免/属性检定 -4（5e Raise Dead 风格；DM 裁定）。
- **替代**：如果队伍拿不出 500 gp，Elias 可以接受“等价的牺牲”——例如把神庙最后一批圣水用在守城、替神庙完成一个危险任务、或让队伍公开立誓。不要无条件免费。
- **叙事**：Elias 会先问死者是谁、为什么值得回来；他不会把复活当交易，但也不会假装没有代价。

## 3. Dark Ritual（Ash Choir 的黑暗仪式）

**地点**：Rookery Abbey 地下墓室、Mourning Gorge 的 Ash Choir 祭坛，或任意有 Ash Choir Codex + 祭坛的地点。

- **限制**：无条件；不需要钻石/卷轴；尸体不完整也可以（但复活者会带伤/印记）。
- **代价**（必须至少选一项）：
  - `ritual` +1（Morkan Ash 的仪式进度加快）；或
  - `siege` +1（下一次袭击提前/更强）；或
  - 两者都 +1（如果玩家没有付出别的代价）。
- **系统操作**：
  1. DM 允许仪式（需要 Codex/祭坛/被俘 cultist；按桌上情况）。
  2. `character revive`：`method:"dark_ritual"`、`cost:"Ash Choir ritual"`。
  3. 系统加 `灰烬印记` + `复生虚弱`，并写 `flags.morkanMarked=true`、`flags.darkRitualUsed=true`。
  4. DM 用 `clock` 推进 `ritual` 或 `siege` 1 点；这是硬性代价，不要忘记。
- **叙事**：复活者醒来时嘴里有灰味；从此 Morkan Ash 偶尔能看见他/她看到的东西。标记不是立刻控制，但会在关键时刻被利用（DM 可给一次 Wis 豁免/幻象/定位）。
- **红线**：这是外部邪教的交易，不是镇民内斗；Elias/Greyford Hall 可以反对，但不会因此背叛玩家。

## 4. NPC 队友

- 活跃的 NPC 队友如果是 `game.characters` 里的完整卡，直接用 `character revive`。
- 如果队友已经 `companion leave reason:"dead"` 进入 offstage：先用 `npc` 把镜像 NPC 的 `status` 改为 `alive`、`hp` 设为复活后 HP，再用 `companion join` 拉回；复活方式和代价同上。若 `companion join` 仍拒绝，使用 `companion` 的 offstage 记录/DM 手工清 `dead`，但不要绕过 `character revive` 的代价记录。
- 不要把 NPC 队友的死亡当成“剧情自动复活”；玩家要付出卷轴/神庙代价/黑暗仪式。

## 5. 限制与反滥用

- 每个方法都要求非战斗；战斗中死亡只能先稳定/撤退，战斗结束后再复活。
- 复活卷轴只有 1 张；神庙每次都要 500 gp 钻石 + 承诺；黑暗仪式每次都推进时钟。
- 不要因为玩家有复活就设计“必死陷阱”；死亡仍要有预兆和选择。
- 不要让复活变成免费满血长休；复活后 HP 1，`复生虚弱`/`灰烬印记` 要真实影响下一场战斗。
- 如果玩家反复用黑暗仪式，Morkan Ash 的 `ritual` 会更快满；这是他们自己选择的代价。

## 6. DM 速查

| 方法 | 位置 | 代价 | 系统 |
|---|---|---|---|
| 复活卷轴 | 探索隐藏处（每地点一次 d100，99–00） | 消耗卷轴 | `character revive` method=scroll item_id=revivify-scroll |
| 神庙 Raise Dead | Temple of the Three Oaths | 500 gp 钻石 + 三誓承诺 | `character revive` method=temple；加复生虚弱 |
| 黑暗仪式 | Rookery Abbey 墓室/Mourning Gorge | `ritual` 或 `siege` +1 | `character revive` method=dark_ritual；加灰烬印记；`clock` |
