# 旅行系统规则

> **何时读我**：新增/修改旅行、路线、旅途遭遇、旅途扎营/守夜、`travel` 工具或旅行 prompt 时。
> **关联源码切片**：`web/js/core/18-travel.js`、`19-tool-travel.js`、`20-campaign-state.js`、`33-round.js`、`61-tool-scene.js`、`71-schema-social.js`、`73-schema-scene.js`、`83-prompt-dm.js`、`web/js/app/33-party-turn.js`。

## 1. 定位

旅行是队伍级的 `journey` 状态，不是普通 wait，也不是 round 的一种 mode。它只保存：

- 从 A 到 B 的参考分钟、已走、剩余、百分比和 ETA；
- 危险度、路点、补给提示；
- 暂停/恢复/到达，以及一条受上限约束的旅途事件记录。

DM 负责路线是否可行、危险度、遭遇内容、天气、NPC 反应和叙述；系统负责路线进度、waypoint/低补给 notice、到达、生存结算和审计。**遭遇不是系统行为**：系统不掷遭遇、不自动中断旅途。

**旅行进度是队伍的真实位置，不是事件进度条。** 已走/剩余参考分钟表示队伍距起点/终点的相对距离；地点、可见地标、与终点的远近必须与它一致。不要为了触发关键事件提前推进地点或压缩剩余路程；空缺用“无事发生”、沿途细节或按路线提示安排的随机事件填充。

## 2. 数据

```js
game.journeys[threadId] = {
  id, threadId, participantIds, from, to, routeId,
  startedAt, lastProgressAt, eta,
  remainingMinutes, totalMinutes, travelElapsedMinutes,
  danger, encounterChance, encounterIntervalMinutes,
  selfSufficient, supplies,
  waypoints, waypointIndex, lastTravelMinutes,
  status: 'traveling' | 'paused' | 'arrived' | 'cancelled',
  pauseReason, pausedAt, events
}
```

- `remainingMinutes` / `totalMinutes` / `travelElapsedMinutes` 只含**路线参考分钟**，不含扎营、休息或事件时间。
- `encounterIntervalMinutes` 与 `encounterChance` 只是给 DM 的遭遇密度提示；新 journey 流程不会按它们掷骰。
- `participantIds` 在出发时等于 `thread.present`；部分移动、分线或合线会更新；没有参与者时 journey 会被取消（`normalizeJourneys`）。
- `thread merge` 与 `thread move` 都以 travel 优先：目标线有 active journey 时保留它，并把移入角色加入 `participantIds`；移动角色自带 journey 且其全部参与者一起移动时，两边都选 `travelElapsedMinutes / totalMinutes` 更高的一条（同路线或不同路线；不同路线会在 world log 标记），并保留其 `traveling`/`paused` 状态。`thread move` 不再拒绝进入 active journey 线。
- 旧存档里的 `nextCheckpointAt`、`checkinMinutes`、`travelMinutesSinceDecision`、`autoContinue`、`campAtNight`、`legMinutes`、`legIndex`、`checkpoint` 由 `normalizeJourney` 直接丢弃，不再进入内存状态。
- `legMinutes` 只是路线 meta 的输入别名，用来给新 journey 推算 `encounterIntervalMinutes`，不会保存在 journey 上。

## 3. 旅行轮与 `travel_minutes`

旅行使用普通 explore 轮，没有 `mode:"travel"`。审查回合统一调用：

```js
round resolve { action: 'resolve', duration_minutes: 60, travel_minutes: 60 }
```

- `duration_minutes` 是**时钟分钟**，也是当前线世界时钟实际推进的分钟数；结算后线程时钟（主线同步 `world`）精确前进这么多，叙事里的时间跨度必须与它一致。旅行/探索轮上限 60；正常旅行轮默认 60。
- `travel_minutes` 是**路线参考分钟**，不是时钟分钟。路线进度只由它推进。
- 时间和路程只在 `round resolve` 结算；不要在 `round open` 的 scene/handoff 或 closing 叙述里写“走了半个时辰/大半个时辰/一个时辰”等未结算时间。下一轮从结算后的时钟和位置开始。**活跃 journey 的下一轮开场必须停在当前地点和当前时间**，只写出发前/当前路段的画面；不能先写已经走了一段或到达下一地点。
- `travelPromptLines` 会给出下一路点的名字、路线分钟、还需时间和按当前时钟估算的 ETA，以及终点的 ETA；未到路点前不要写已经抵达或看见它。剧本里的固定到达时间（例如“约 16:00”）只是参考，不能为了对齐它压缩路程；缺口用旅行轮/事件轮补，不能用叙述跳时间。
- 有 `status:'traveling'` 的 journey 时，`round resolve` 必须给 `travel_minutes`，否则拒绝。
- 语义：
  - `0`：非旅行场景（遭遇、探索、休息、社交、战斗外事件）。路线进度不变；`lastProgressAt` 会跟到结算后的时钟，避免事件时间被算成赶路。
  - `= duration_minutes`：正常脚程。
  - `> duration_minutes`：急行，最多 `2x duration_minutes`；生存消耗按 `travel_minutes / duration_minutes` 放大（上限 2x）。
  - `< duration_minutes`：慢行。
- 没有 journey、或 journey 已 `paused` / `arrived` / `cancelled` 时，`travel_minutes` 必须是 0 或省略；暂停的 journey 要先 `travel resume`。
- **出发回合**：如果本轮开始时还没有 journey，而队伍在本轮真正离开聚落/路线起点，`round resolve` 要带 `departure_to`，以及 `departure_route_id`（有预置路线时）或 `departure_minutes`（总路线参考分钟）；`travel_minutes` 可省略，默认等于本轮时长。系统会在结算前创建 journey，并把本轮前进记为已走，下一轮开场直接显示正确进度。不要先叙述完 60 分钟路程，再 `travel start`。
- battle 轮固定 `travel_minutes:0`，并会暂停正在进行的 journey（`pauseReason:'combat'`）。

## 4. 遭遇与事件调度

- **新 journey 流程中系统绝不掷遭遇。** 遭遇由 DM 在下一轮开场用 `roll_dice(secret)` 按路线 `encounterChance` / `legMinutes`、预设事件或随机表判断；结果只回到 DM，不生成玩家可见的 roll 卡。旧存档迁移只结算并清除遗留 travel wait，不重新启用系统遭遇检查。
- 每次下一轮开场，DM 先决定本轮是：
  1. 继续旅行（正常 60 分钟旅行轮；开场仍停在当前地点/当前时间，只写出发前画面）；
  2. 事件延续（非旅行轮，`travel_minutes:0`）；
  3. 新遭遇/探索（非旅行轮，`travel_minutes:0`，可以跨多个 round）。
- 没有事件就在 `round resolve` 的结算叙述里写“无事发生”或简短沿途；不要在 `round open` 的 scene/handoff 预写这段路程。事件轮的 `duration_minutes` 由 DM 决定，通常短于 60。事件结束后，下一轮恢复 60 分钟旅行轮。
- 遭遇/探索轮可以跨多个 round；系统不设“到齐”gate，也不要求一次收齐所有人。
- **安全旅行**（`danger:'safe'`）不排随机遭遇，生存消耗暂停；事件轮仍然按实际时间消耗资源。
- **不安全旅行**（`danger:'unsafe'`）正常消耗资源，遭遇由 DM 安排。
- 系统只发 **waypoint notice** 和 **低补给 notice**，不会自动暂停 journey、不会自动开场景、不会自动创建 round 或 wait。收到 notice 后由 DM 决定是否把它当事件轮处理。
- AI 只看到自己的精确 HP/饱腹/精力；广播用可感知状态（受伤、疲惫、脸色）。不要泄露 `encounterChance`、`encounterIntervalMinutes`、隐藏掷骰或路线秘密。

## 5. 出发、暂停与恢复

- `travel start`：需要 `to` + (`duration_minutes` 或带 `minutes` 的 `route_id`)。出发线必须有在场角色，且这些角色不能处于 wait。它只创建 journey，**不创建 travel wait**。
- `danger:'safe'` 必须显式 `self_sufficient:true`。主线安全旅行达到 24 小时（`LONG_SKIP_MINUTES`）时走 `request_time_skip`，由世界引擎批准/修改/拒绝；未批准前不推进。
- `travel stop`：就地停止，保留剩余参考分钟；状态 `paused`。适合玩家说“扎营/休息/探索这里”。
- `travel resume`：要求参与者都已 active（没有 wait）；从当前时钟重新锚定 `lastProgressAt`，按剩余分钟继续。安全长旅行同样可能转成时间跳跃。低资源恢复是否需要 `force` 由 DM 按当前状态裁决。
- `travel cancel`：放弃行程，不移动地点，不改时钟。
- 开 battle 轮会自动 `pauseJourney`（`reason:'combat'`）；战斗结束后用 `travel resume` 继续。
- 到达由系统结算：`completeJourneyArrival` 更新 `thread.location`、主线 `world.currentLocation`、world pin、`lastWakes`（`travel-arrive`）、世界日志和一条系统消息。
- **`set_scene` 不能绕过未走完的路程。** `status:'traveling'` 或 `paused` 时，如果 `remainingMinutes > 0`，把地点改到目的地（含 `目的地 · 子地点`）会被拒绝；必须先用 `round resolve(travel_minutes)` 走完剩余参考分钟，或显式 `travel cancel` 放弃路线。剩余为 0 时改到目的地会调用 `completeJourneyArrival` 补记到达。沿路细化地点（例如 `Orlane Road · ford`）不受影响；要扎营/进路旁旅店仍应先 `travel stop`。
- 读档时若活跃旅程的线程地点已经在目的地（同样支持 `目的地 · 子地点`），`normalizeJourneys` 会把旅程规范化为 `arrived`、剩余 0；这是对旧存档的一次性修复。新回合仍按上面的 `set_scene` 规则阻止提前到站。

## 6. 中途扎营/守夜

1. 玩家说“扎营/守夜/休息”时，DM 先 `travel stop`。
2. 此时允许 `set_scene` 到路旁营地/驿站。
3. 睡觉者 `thread wait`（`rest:'long'`），守夜者保持 active；夜间事件用 `thread wake`。
4. 休息期间剩余路程不消耗，因为 journey 已暂停。
5. 所有参与者 active 后 `travel resume`；剩余参考分钟不变，ETA 顺延。
6. 不要在没有 `travel stop` 时给赶路角色挂普通 `thread wait`；系统仍会提示先 stop。

## 7. 路线文件

- `world/routes/<id>.md`，`kind:'route'`。
- `meta`：`from`、`to`、`minutes`、`danger`、`terrain`、`legMinutes`、`encounterChance`、`supplies`、可选 `waypoints`。
- `travel start` 的 `route_id` 会读取 `meta.minutes`；`route.from` 必须匹配当前地点，否则改用 `duration_minutes` 自由路线。
- 显式参数覆盖 route 字段（`duration_minutes`、`danger`、`leg_minutes`、`encounter_chance`、`supplies`、`waypoints`）。
- `waypoints[].atTravelMinute` 使用**路线参考分钟**，不是时钟分钟。`stop:true` 的 waypoint 在推进跨过它时把本轮实际进度截到该分钟，并返回 waypoint notice；`stop:false` 的 waypoint 直接跳过。
- `legMinutes` / `encounterChance` 只用于 DM 判断遭遇，不驱动系统掷骰。
- 剧本 `worldSeed.routes` 可预置；`worldFindRoute` 匹配 id/title/alias/from/to。路线元数据只用 `minutes`、`danger`、`encounterChance`、`legMinutes`、`supplies` 和 `waypoints`。

## 8. 可见性与上下文

- 只显示当前线；其他线的 journey 不进入当前线 prompt。
- 玩家 prompt 只显示 from/to/status/剩余/补给，绝不包含 `encounterChance`、`encounterIntervalMinutes`、隐藏掷骰或路线秘密。
- DM prompt 的 `travelPromptLines` 显示路线进度、下一路点距离、60 分钟旅行轮、`travel_minutes` 语义、DM 遭遇调度和 DM-only 遭遇参考。
- `[下一轮开场 — 只开轮]` 消息在有活跃 journey 时附带 `travelTurnHint`，提醒 DM 先决定旅行还是事件轮；旅行轮开场必须停在当前地点/时间，不能预写已经走过的路。
- `stateDigest` 的 journey 投影只保留 from/to/status/remaining/total/elapsed/eta/danger/selfSufficient/pauseReason；旧 checkpoint 字段不再进入 DM prompt。

## 9. 迁移与兼容

- 旧存档可能仍有 travel wait、`nextCheckpointAt`、`checkinMinutes`、`checkpoint` 或 `mode:"travel"` 的 round。`ensureGame` 在规范化 survival 后调用 `migrateLegacyTravelWaits`：匹配到 journey 的 wait 按 `survivalMode` 结算到当前线时钟，然后删除；找不到对应 journey 的孤立 wait 一律按普通模式结算（即使旧 wait 标了 `paused`），不给它免扣资源的例外。`normalizeJourney` 丢弃旧字段；`round open` 把 `mode:"travel"` 归一到 explore。
- `settleTravelCheckpoint`、`settleTravelDue`、`startTravelWait`、`runTravelCheckpointTurn` 等旧函数已移除，新代码不再引用。
- 安全长旅行的 `applyTravelTimeSkipOutcome`（`kind:'travel'`）仍用于时间跳跃：批准到达、修改为暂停、拒绝取消。
- 读档时不要因为 journey 里有旧字段就重新启用 checkin 或系统遭遇检查。

## 10. 上限与测试

- `MAX_JOURNEYS=8` 只计 active；`MAX_JOURNEY_RECORDS=24` 含历史；`MAX_JOURNEY_EVENTS=20`。
- 不把遭遇概率、隐藏掷骰、AI 私密回应放进玩家/AI prompt。
- 相关测试：

```powershell
node --test test/core/travel-round.test.mjs test/core/journey-state.test.mjs test/travel.test.mjs test/core/prompts.test.mjs
npm.cmd test
npm.cmd run check
node build.mjs
```
