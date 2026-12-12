# 战斗轮规则

> **何时读我**：修改 battle 轮、先攻顺序、当前行动者、`round next` / `round join` / `round resolve` / `round close`、战斗结束提示，或战斗相关 prompt/UI 时。
> **关联源码切片**：`web/js/core/33-round.js`、`web/js/core/43-round-battle.js`、`web/js/core/61-tool-scene.js`、`web/js/core/54-tool-thread.js`、`web/js/core/55-tool-character.js`、`web/js/core/53-tool-npc.js`、`web/js/core/73-schema-scene.js`、`web/js/core/83-prompt-dm.js`、`web/js/core/84-prompt-player.js`、`web/js/app/36-battle-round.js`、`web/js/app/10-render.js`。

## 1. 定位

`round.mode:"battle"` 与 `explore` 并列。旅行不是轮类型，而是跑在普通 explore 轮上的 journey 状态。系统只负责**回合顺序、当前行动者和时间边界**；先攻、命中、伤害、豁免、敌人战术、行动经济和战斗结束判断仍由 DM 裁决。

- 一个 battle round 是**所有参战者各行动一次**。
- 同一时刻只有一个当前行动者（current actor）可以行动；其他角色只能桌边交谈。
- app 只启用当前行动者的行动卡、只调用当前 AI actor；其他人类与 AI 只能桌边交谈。
- 每场战斗第一次开轮时，app 显示“战斗开始”全屏提示，列出地点、敌方和先攻顺序。提示在 DM 调用 `round open(mode:"battle")` 时立即触发，不等到 DM 回合结束；聊天里的“战斗开始”卡片排在 round scene 之前，先于 DM 的开场叙述。提示只挡住玩家的 UI 点击/输入，AI/DM 仍照常结算；玩家点“确定”或等 10 秒后恢复操作。同一场战斗的后续轮次不重复显示：去重标记持久化在 `round.battle.introShown`，后续 battle 轮从上一轮继承；刷新页面不会重新出现，`round close` 后的新遭遇才会重新显示。
- 一个完整 battle round 固定推进 **2 分钟**。
- battle 轮不进入 `review`，`roundCanAutoResolve` 对 battle 永远返回 `false`；`round reference` / `conflict` / `reject` / `warn` 在 battle 中被拒绝。
- 战斗会暂停活跃 journey（`pauseReason:'combat'`），battle 轮固定 `travel_minutes:0`；战斗结束后用 `travel resume` 继续。开战前的那段路属于上一轮旅行轮，不补算进战斗轮。

## 2. 边界

- 只能在该线**没有 active round** 时开启：上一轮已经 `resolved` / `closed`，或这是该线的第一轮；这就是 resolved/closed 边界。`round open` 还必须通过现有调度检查（另一条线有未结算 round 时拒绝）。
- battle 不能插进另一个已经打开的 round；当前 turn 处于 `resolving` 时也不能开新一轮。
- `round resolve` 之后进入 `resolved` 边界。DM 只发布结算信息、推进时间并叙述本轮结果，然后结束本回合；**不能在同一回合 `round open` 下一轮**。系统按拍/时序调度；轮到该线时，app 进入 **battle boundary 回合**，允许 `round open` / `round join` / `round close` / `round status` / `roll_dice`（新遭遇先攻） / `narrate`，以及 `thread move` / `thread merge`（处理新到达者或空线待汇合），由 DM 决定继续战斗、回到探索或结束场景。同一场战斗续轮复用上一轮顺序（不重掷先攻、不传 order）；新战斗/新遭遇才先掷先攻，再 `round open`。**`round close` 结束整场遭遇，不是结束本轮；还要继续同一场战斗时必须用 `round open(mode:"battle")`。**
- app **不会**在战斗结算后自动切 explore，也不会自动重开 battle。

## 3. 数据

```js
round = {
  mode: 'battle',
  phase: 'declare',        // 复用 declare/review/resolved/closed；battle 活动期间保持 declare
  number: 1,
  battle: {
    order: [BattleActor],
    turnIndex: 0,
    turnPhase: 'declaring' | 'resolving' | 'round_end' | 'ended',
    endReason: '',
    introShown: false       // 本轮战斗是否已显示过“战斗开始”提示；续轮继承
  }
}
```

`BattleActor` 的关键字段：

```js
{
  key: 'character:kael' | 'npc:goblin-1',
  id, kind: 'character' | 'npc', name,
  controller: 'human' | 'ai' | 'dm',
  side: 'party' | 'enemy' | 'neutral',
  initiative,            // 只用于显示/记录，系统不排序
  status: 'pending' | 'active' | 'declared' | 'resolved' | 'skipped' | 'joined' | 'left',
  standDown: false,      // 停手/收起武器；仍可被攻击，下一回合仍可行动
  action, note
}
```

- `order` 是权威顺序；系统不会按 `initiative` 重排。
- `key` 防止角色和 NPC 的 id 冲突；同一 order 中不能出现重复 key。
- `round.participants` 只包含本轮可行动/已行动的 **character** order 条目，用于装备核对、XP 和 round 摘要；NPC、`joined`（仅 resolved 边界加入）、`skipped`、`left` 和旁观者都不进入本轮 participants；活动轮中加入者会立即成为 `active` 并进入 participants。

### 3.1 开战前的伏击轮（普通 explore 轮）

伏击不是新的 round 类型，也不需要给 battle 增加 `surprised` / `skipped` 字段；它复用现有 explore 轮和 resolve → boundary 流程：

1. 敌人尚未察觉、潜行/突袭成立时，先 `round open(mode:"explore")`（或使用当前已打开的 explore 轮），让全队一起宣言攻击。敌人不在本轮 participants 中，所以本轮不能行动。
2. DM 在审查回合统一结算全队攻击，然后 `round resolve(duration_minutes:1)` 结束这轮免费突袭；不要在同一回合开 battle 轮。
3. 到 boundary 后再按正常流程 `roll_dice` 掷先攻，并用 `round open(mode:"battle", order)` 开战斗轮。免费突袭轮就是先机；第一战斗轮按正常先攻，不额外跳过敌人。
4. 如果潜行/突袭失败、敌人提前察觉或队伍暴露，跳过免费 explore 轮，直接掷先攻并开 battle 轮。

## 4. 开启战斗

```js
round open {
  action: 'open',
  mode: 'battle',
  scene: '...',
  order: [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin-1', side: 'enemy' },
    { kind: 'character', id: 'mira', side: 'party' }
  ]
}
```

- DM 先用 `roll_dice` 掷先攻，再把**有序**数组传给系统；系统不掷先攻、不自动排序。
- 第一次 battle 必须传 `order`；之后正常的下一轮可以省略 `order`，复用上一轮已 resolve 且未 close 的战斗顺序。
- 复用顺序时，`left` 条目会丢弃，暂时不可用的条目跳过；`joined` 条目在下一轮重置为 `pending`。
- 显式 `order` 逐项校验：每个条目必须带合法 `side`（`party` / `enemy` / `neutral`）；角色必须在当前线且可行动（HP > 0、无失能类状态、未等待）；NPC 必须存在、属于当前线、`inScene`、HP > 0 且状态可用。非法条目拒绝开轮并给出原因。
- `order` 最多 **48 条总条目**，其中 `kind:"character"` 最多 **24 条**。超过 24 名角色会超出 `round.participants` 的截断上限，后面的角色永远无法宣言或推进，所以系统直接拒绝开轮。
- order 允许没有敌人（例如友方切磋），但 DM 需要在 scene 里说明。
- 开轮后第一位行动者 `active`，其余 `pending`，`turnPhase = 'declaring'`。第一位是 AI 时 app 只调用该 AI；是人类时启用行动卡；是 DM/NPC 时启动 DM 战斗结算回合。
- 最多 48 个 order 条目（其中 character 最多 24 个）；battle 状态会随存档、备份和导入导出保留，`normalizeBattle` 负责去重、夹取 cursor、回退未知 status 和截断文本。

## 5. 当前行动者与宣言

- `battleCurrentActor(round)` 返回 `order[turnIndex]`；`round_end` / `ended` 时没有当前行动者。
- `roundDeclare` 只接受当前 actor，且当前 actor 必须是 `character`。非当前角色宣言返回可操作错误；NPC / DM 控制角色没有玩家宣言步骤。
- 宣言成功后该 actor 变为 `declared`，`turnPhase = 'resolving'`，app 启动一次只结算该 actor 的 DM 战斗回合。
- 未轮到的玩家/AI 不能行动，只能桌边交谈；桌边交谈不消耗 turn、不推进时间、不改变当前行动者。玩家在桌边交谈里让某个 AI 做“下一回合/等会”的计划或命令时，仍要用 `ask_players` 让该 AI 口头回应；不能用“还没轮到你”代替回答，也不能替它答应或拒绝。
- 只有当前 AI 行动者的 participant 状态是 `thinking`（正在准备本轮宣言）；其他 AI 参战者保持 `pending`，不能被当作“正在提交”而拒绝桌边询问，也不应触发 AI watchdog。

## 6. `round next` 与 DM 批次

```js
round next { action: 'next', actor: '<current-key>', note: '...' }
```

- `actor` 必须等于当前 actor 的 key。key 不匹配、重复调用、或角色尚未宣言时返回错误并且**不推进**，防止重试或重复调用跳过一个角色。
- 玩家/AI 角色必须已经 `declared`；`kind:"npc"` 或 `controller:"dm"` 的行动者必须带非空 `note`，记录它这回合做了什么。
- 结算顺序：先把当前 actor 标记 `resolved`，再找下一位 `pending` 且可用的行动者设为 `active`，`turnPhase` 回到 `declaring`。不可用的后续条目会被标记 `left` / `skipped` 并跳过。
- 连续多个 DM 控制的角色 / NPC / 敌人可以在**同一个 DM 回合**里逐个 `round next`；每个行动者都要有自己的 `note`，不能合并或跳过。
- 下一位是玩家/AI 时，DM 必须停止并交给系统；app 会启动该玩家/AI 的回合。
- 最后一位行动者结束后，`turnIndex` 移到 order 末尾，`turnPhase = 'round_end'`；此时不能 `round next`，必须 `round resolve`。

## 7. 一轮结束与 2 分钟

- 所有 order 条目都进入 `resolved` / `skipped` / `left` 后，`turnPhase = 'round_end'`；`joined`（只会在 `resolved` 边界出现）不算已结束，它要等下一轮 `round open` 才行动。
- 只有 `round_end` 可以调用 `round resolve`；固定 `duration_minutes: 2`，其他时长（包括 1 分钟）会被拒绝。
- `round resolve` 推进本线时钟 2 分钟，`phase = 'resolved'`，`battle.turnPhase = 'ended'`，本轮结束。可选 `xp_awards` 走现有 XP 审计。
- battle 不按轮自动发 XP；建议在战斗结束时通过 `round resolve` 的 `xp_awards` 发放。
- resolve 后本回合只发布结算信息、推进时间并叙述，然后结束本回合；不要在同一回合 `round open` 下一轮。系统调度到该线后，由 battle boundary 回合决定继续战斗、回到探索或结束场景。

## 8. 中途加入 / 离场

### 8.1 加入

```js
round join { action: 'join', kind: 'character', id: 'mira', side: 'party', initiative: 20 }
```

- battle 专用；角色必须在当前线且可行动，NPC 必须在当前线 `inScene`。
- 战斗进行中加入者会在**当前轮行动**，顺序由 `position` 决定：`first` 放到 order 第一位并设为 `active`，原当前行动者改为 `pending`，调用后本回合结束；`next`（默认）插到当前行动者之后，当前行动者不变，继续结算当前行动者后用 `round next` 推进；`last` 插到所有未行动者之后，同理。加入者进入本轮 participants，拿本轮战斗 XP，也进入本轮装备核对。`turnPhase === 'round_end'` 时加入者直接获得一个额外行动回合。
- `resolved` 边界（未 close）加入时本轮已经结束，加入者标记 `joined`，不进入已结算的 participants；下一轮 `round open` 复用顺序时才排到最前面行动。如果源线已空，必须先 `thread merge` 清掉待汇合，否则下一次 `round open` 会被拒绝。
- `left` 过的角色重新加入时复用原 key（不新增条目）；在活动轮中按 `position` 插入并行动。重复加入（仍在 order 中且非 `left`）会被拒绝；character 条目达到 24 个后不能再通过 join 增加角色。
- `resolved` 边界留下的 `joined` 条目在下一轮 `round open` 省略 order 时移到最前面并变为 `pending`，按加入后的相对顺序优先行动。显式传 order 时以新名单为准，系统不自动重排。
- 开战前就要参战的人直接写进 `round open` 的 `order`；战斗中途才到的召唤物/增援用 `round join` + `position`，由 DM 决定本回合顺序。`resolved` 边界加入则进入下一轮最前面。
- **分线到达只在 round 边界**：活动战斗轮中不能把其他线的角色 `thread move` / `thread merge` 进战斗线；先 `round resolve`，到 boundary 再汇合并 `round join`。战斗中途离开战斗线仍可用 `thread split` / `thread move` 出去。
- 加入者只看到加入后公开的桌边交谈和 DM 叙述，不自动获得之前的战斗记忆。
- `turnPhase === 'resolving'` 时拒绝加入。

### 8.2 离场与 skipped

- 角色离开当前线走 `thread split` / `move` / `merge`；NPC 离开场景用 `npc set in_scene:false` 或 `status`。拓扑/NPC 变化后会调用 `reconcileBattleOrder`。
- 战斗敌人默认是临时记录：`npc add` 带 `session_enemy_id` / `fallback_role` 或 HP/AC/攻击等战斗字段时标记为 `combatant`；HP 降到 0 或 `status` 设为 dead 时从 `state.npcs` 移除并归档世界文件。`fallback_role` 创建的随机敌人在整场战斗 `round close` 时自动清理；需要长期追踪的命名反派用 `persistent:true` 保留。
- `left`：不再属于当前线的角色、离开场景的 NPC、NPC 状态为 `dead` / `fled` / `surrendered` / `missing`（或中文 `死亡` / `逃跑` / `逃离` / `投降` / `失踪`）。从当前轮 participants 移除，下一轮复用 order 时丢弃。
- `skipped`：仍在场但暂时无法行动的角色（HP 0、失能类 condition、等待等）。只让出当前轮，order 条目保留；下一轮恢复可用时在 `round open` 中重置为 `pending`。
- 已经 `resolved` 的 actor 不会被 reconcile 改写成 `skipped` / `left`，也保留本轮 participant、action 和 XP。
- 角色离场后不保留本场 action/intent；记忆只记录其亲历内容。
- 最后一名角色离开活动战斗线时，系统自动结束战斗：`battle.endReason` 记录“所有角色离开战斗线”，`phase = 'closed'`，`battle.turnPhase = 'ended'`，**不推进时间**；空线按 split/move 规则关闭或等待 merge。
- 当前 actor 在 `declaring` 阶段变得不可用时，自动跳到下一位；在 `resolving` 阶段则先完成当前结算，由 `round next` 推进。
- battle 期间（活动中的 battle round）拒绝 `thread wait` / `wake` / `continue`；活动轮中不能把其他线 `thread move` / `thread merge` 进来，从别处到达只能等 `resolved` 边界再汇合 + `round join`。离开战斗线仍可用 `thread split` / `thread move`。战斗 resolve 后的边界可以正常做等待/分线。
- 旅行 `start/stop/resume/cancel` 仍按现有 round 边界锁定；除 split/move/merge 和 NPC 的 `in_scene` / `status` / `damage` / `heal` 外，其他改线操作在活动 battle round 中保持锁定。
- `turnPhase === 'resolving'` 时锁定分线拓扑：`thread split/move/merge/close`、NPC `in_scene` 变化等拒绝，避免结算到一半改变参战者；NPC 的 `damage` / `heal` / `status` 仍可用于结算当前行动的结果，但这些变化不会推进战斗回合。

### 8.3 停手 / 收起武器

- 角色或敌人可以把“收起武器”作为行动；结算时 `round next` 传 `stand_down:true`，actor 保留在 order 和本轮 participants 中，**仍可被攻击**，下一回合仍能行动/攻击。
- 如果该 actor 下一回合选择攻击、施法或准备战斗，用 `round next` 传 `stand_down:false` 清除；被攻击不会自动清除停手，是否继续停手由 DM 按行动裁决。
- `standDown` 随 order 复用保留到下一轮；新遭遇、重新加入或 `round open` 新建 order 时为 `false`。
- 当所有可行动 actor（排除 `skipped` / `left` / HP 0 / 失能 condition 等）都处于 `standDown` 时，`battleEndHint.ceasefire` 为 `true`，`battleRoundSummary` 给出停手提示；是否结束战斗仍由 DM 用 `round close(reason)` 决定，系统不自动结束（最后一名角色离开战斗线除外）。

### 8.4 起身 / prone

- 角色处于 `prone`（倒地）并在自己的回合起身时，结算该 actor 的 `round next` 必须传 `stand_up:true`；系统从角色或 NPC 的 `conditions` 里移除 `prone`/`倒地`。
- 起身的移动力/动作消耗（5e 的 half movement）由 DM 在 `note` 和叙述里裁决；系统不自动扣移动力。
- 不要只在叙述里写“站起来”而把 `prone` 留在角色卡上。探索/社交轮没有 `round next` 时，用 `character set path:"combat.conditions"` 或 `npc set conditions` 写回。

## 9. 战斗结束

DM 可以在任意**非 `resolving`** 的 turn 边界结束战斗：

```js
round close { action: 'close', reason: 'The goblin flees into the sewers.' }
```

- `reason` 必填；`round close` 记录 `battle.endReason`，`battle.turnPhase = 'ended'`，`phase = 'closed'`，**不推进时间**。`round close` 结束的是**整场遭遇**，不是“结束本轮”；还要继续同一场战斗时不要 close，否则下一轮会被当成新遭遇（重新显示战斗开始提示，且上一轮 `joined` 条目不再复用）。
- 如果想把当前 round 的 2 分钟计入，先在 `round_end` 调用 `round resolve(2)`。`resolved` 的战斗轮已经结束，不需要再 close；只有还想补记结束原因时才带非空 `reason` 调用 close（仍不推进时间），不带 `reason` 会报错。
- `resolving` 时拒绝 close；必须先 `round next` 完成当前行动者。
- 系统只在 round/status 摘要里给出 `battleEndHint`，**不自动结束战斗**：
  - 统计 `party` / `enemy` 两侧 order 条目的 `total` 和 `usable`。
  - `left` / `skipped` 条目不计为可用；NPC HP ≤ 0、约定的不可用 `npc.status`（`dead` / `fled` / `surrendered` / `missing` 或中文 `死亡` / `逃跑` / `逃离` / `投降` / `失踪`）、失能 condition、离开场景或不属于当前线的 NPC 都不可用；角色不可用按 `roundCanAct` 判断（HP 0、失能类 condition、等待等）。
  - party 或 enemy 至少一侧有 order 条目、且该侧 `usable` 为 0 时给出提示（`no usable enemy actors` / `no usable party actors`）；两侧 `total` 都是 0 且没有停手提示时不给结束提示。
  - 所有 `usable` actor（包括 neutral）都 `standDown` 时给出 `all usable actors stand down` / `ceasefire:true` 提示；`skipped` / `left` / 昏迷 / 濒死 / 失能等不可用者不计入。
  - 自由文本状态（如 `knocked out`、`dying`）不会触发提示；DM 可以直接按叙事判断结束。目标完成、谈判成功、撤退成功也可以结束，不受提示限制。
- 战斗结束后先发布结束叙述并结束本回合；系统调度到该线后，再在 boundary / 下一轮开场回合开 explore 或 battle 下一轮（旅行继续时开 60 分钟旅行轮）。

## 10. 非目标

battle mode **不**做完整战斗引擎：

- 不自动掷先攻、不自动排序；DM 掷骰后传入有序 order。
- 不自动跟踪 action / bonus / reaction 经济，不自动执行敌人 AI、战术或反应。
- 不自动处理死亡豁免；0 HP 角色不进入 battle turn 循环，死亡豁免仍由 DM 在回合外处理。
- 不把战斗轮改成 6 秒；每个完整 battle round 固定 2 分钟。
- 不引入网格、距离、掩体自动计算。
- 不改变 explore（含旅行轮）的并行宣言和统一审查流程。

## 11. 工具速查

| 工具/动作 | battle 中的行为 |
|---|---|
| `round open(mode:"battle", order)` | 在无 active round 的边界开战斗轮；第二次起可省略 order 复用顺序 |
| `round status` | 返回 order、当前行动者、各 actor 状态、`battleEndHint` |
| `round next(actor, note, stand_down?, stand_up?)` | 结束当前行动者；NPC/DM 必须带 note；玩家必须已宣言。`stand_down:true` 设置停手，`false` 清除；`stand_up:true` 移除当前 actor 的 prone/倒地 |
| `round join(kind, id, side, initiative?, position?)` | 中途加入；活动轮按 `position` 行动并进入本轮 participants；resolved 边界则下一轮最前面 |
| `round resolve(duration_minutes:2)` | 只在 `round_end` 可用；推进 2 分钟并结束本轮 |
| `round close(reason)` | 非 resolving 时结束战斗；记录原因，不推进时间 |
| `round reference/conflict/reject/warn` | battle 中拒绝（不进入 review） |

## 12. 测试

```powershell
node --test test/battle-round.test.mjs
node --test test/battle-prompts.test.mjs
npm.cmd test
node build.mjs
```
