# 旅行系统规则

> **何时读我**：新增/修改旅行、路线、旅途决策点、遭遇检查、旅途扎营/守夜或 `travel` 工具时。
> **关联源码切片**：`web/js/core/18-travel.js`、`19-tool-travel.js`、`35-scheduler.js`、`54-tool-thread.js`、`30-turn.js`、`10-render.js`。
> 设计稿：`docs/superpowers/specs/2026-11-21-wait-tiers-and-travel-design.md`

## 1. 定位

旅行是队伍级的 `journey` 状态，不是普通 wait，也不是 `set_scene` 的字符串切换。它负责：

- 从 A 到 B 的时长、剩余路程、ETA；
- 2 小时隐藏遭遇检查；
- 每 6 小时**累计旅行时间**的全员决策点；
- 途中扎营/守夜/补给后的暂停与恢复；
- 到达时的地点、世界地点、`lastWakes` 和日志。

DM 负责路线是否可行、危险度、遭遇内容、天气、NPC 反应和叙述；系统负责时间、检查点、到达、资源暂停和审计。

## 2. 数据

```js
game.journeys[threadId] = {
  id, threadId, participantIds, from, to, routeId,
  startedAt, lastProgressAt, eta,
  remainingMinutes, legMinutes, legIndex, nextCheckpointAt,
  checkinMinutes, travelElapsedMinutes, travelMinutesSinceDecision,
  campAtNight, autoContinue, waypoints, waypointIndex,
  checkpoint: { mode, reasons, roundCount, at, createdAt } | null,
  danger: 'safe' | 'unsafe', encounterChance,
  selfSufficient, supplies,
  status: 'traveling' | 'paused' | 'arrived' | 'cancelled',
  pauseReason, pausedAt, events
}
```

- `remainingMinutes` 只含旅行时间，不含扎营/休息。
- `checkinMinutes` 默认 360；按累计旅行时间，扎营不累计；任何决策点重置。
- `participantIds` 在出发时等于 `thread.present`；部分移动会更新，整队移动会转移 journey。
- `checkpoint` 是旅行决策上下文，不是回应列表；参与者/宣言/结算都在 `thread.round`（`mode:"travel"`）。一个 checkpoint 可以跨多个 round。`checkpoint` 非空时，`travel start/stop/resume/cancel` 只在 `declare`/`review` 被锁；`resolved` 边界由 DM 决定继续开轮、分线或 resume/stop。守车/守营角色用 `thread wait` 或分线排除，不再有 `awaiting` gate。

## 3. 安全 vs 不安全

- `danger:'safe'`：必须 `self_sufficient:true`；无 2 小时遭遇检查，资源暂停衰减；24 小时以上主线走时间跳跃，少于 24 小时用 travel wait。
- `danger:'unsafe'`：每 `leg_minutes`（默认 120）隐藏检查一次；资源正常衰减；低补给暂停；每 6 小时旅行时间出现决策点。
- 安全旅行是直达承诺；想中途休息/探索，用不安全旅行或拆成多段。

## 4. 检查点与决策点

- **遭遇检查**每 2 小时一次，系统隐藏掷 `1d100`；触发才中断。无事发生可以静默推进。
- **决策点**每累计 6 小时旅行时间、路线 waypoint、跨夜间时必定暂停，即使无事发生。
- 决策点暂停后：
  1. 清除 travel waits；所有参与者 active；
  2. 创建 `checkpoint`（`reasons` + `roundCount`；不存 awaiting/responses）；
  3. 主线触发非 headless 的 `runTravelCheckpointTurn`；支线走 headless heartbeat；
  4. DM 先 `narrate` 广播沿途/队伍状态，再用 `round open`（mode:"travel"）让当前线所有可行动角色表态；守车/守营角色先 `thread wait` 或分线。每个 round 用 `round resolve` 结算；一个 checkpoint 可以跨多个 round，DM 在任意 resolved 边界决定继续开轮、分线或 `travel resume/stop`。
  5. 没有“所有回应到齐” gate：每个 round 独立结算；DM 在任意 `resolved` 边界用 `round resolve(duration_minutes)` 结算决策时间（通常很短），再决定继续 `round open`、`thread split/move` 留下守车者，或 `travel resume`/`stop`。`round` 的 `declare` / `review` 期间不能 `travel start/stop/resume/cancel`。

AI 只看到自己的精确 HP/饱腹/精力；广播用可感知状态（受伤、疲惫、脸色）。不要泄露 `encounterChance`、隐藏掷骰或路线秘密。

## 5. 中途扎营/守夜

1. 玩家说“扎营/守夜/休息”时，DM 先 `travel stop`。
2. `travel stop` 按 `lastProgressAt` 扣掉已走路程，保留 `remainingMinutes`；清除 travel waits；状态 `paused`。
3. 此时允许 `set_scene` 到路旁营地/驿站。
4. 睡觉者 `thread wait`（`rest:'long'`），守夜者保持 active；夜间事件用 `thread wake`。
5. 休息期间剩余路程不消耗。
6. 所有参与者 active 后 `travel resume`；ETA 顺延，剩余不变。
7. `travel resume` 会拒绝仍有 wait 的角色；先 `thread wake`。

## 6. 工具

`travel`：

- `start`：`to` + (`duration_minutes` 或 `route_id`)；`danger`、`leg_minutes`、`encounter_chance`、`checkin_minutes`、`camp_at_night`、`auto_continue`、`waypoints`、`self_sufficient`、`supplies`。
- `status`：当前线旅行状态、剩余、ETA、下一检查、决策点等待。
- `stop`：就地扎营/停留；保留剩余路程。
- `resume`：所有参与者 active 后继续；可覆盖 `checkin_minutes`/`camp_at_night`/`auto_continue`；低资源需要 `force:true` + `note`。
- `cancel`：放弃行程，不移动地点。

`thread`：

- 赶路中不能普通 `wait`；先 `travel stop`。
- 决策点暂停时可以 `thread wait`（例如守车/守营）；但 `thread wait/wake/continue` 在 `declare`/`review` 期间被锁，必须在 `resolved` 边界做。
- `travel resume` 要求出发线没有仍在 wait 的角色；要留下守车者，先在边界 `thread split/move` 到支线。`thread wake` 打断 travel wait 会暂停 journey。

## 7. 路线文件

- `world/routes/<id>.md`，`kind:'route'`。
- `meta`：`from`、`to`、`minutes`、`danger`、`terrain`、`encounterChance`、`supplies`、可选 `waypoints`。
- 剧本 `worldSeed.routes` 可预置；`worldFindRoute` 匹配 id/title/alias/from/to。
- waypoint 只在每个 `leg_minutes`（默认 120）的旅行检查点结算；`atTravelMinute` 不在检查点网格上时，会推到下一个检查点。需要精确在该分钟暂停时，把 waypoint 放在检查点上，或把 `checkin_minutes` 设为同一分钟。
- `travel start` 的显式参数覆盖 route 字段；`route.from` 必须匹配当前地点，否则用 `duration_minutes` 自由路线。

## 8. 调度与到达

- `nextLineEvent` 在 `nextCheckpointAt` 产生 `kind:'travel'` 事件。
- 无事件检查点由 `settleTravelCheckpoint` 自动创建下一段 travel wait；不跑 DM 回合。
- 暂停/决策点：主线触发 `runTravelCheckpointTurn`，支线 heartbeat。
- 到达：`completeJourneyArrival` 更新 `thread.location` / `world.currentLocation`（主线）、world pin、`lastWakes` reason `travel-arrive`；主线触发 `runTravelArrivalTurn`。
- 安全长旅行由 `applyTimeSkipOutcome` 的 `kind='travel'` 分支处理：批准到达，修改暂停，拒绝取消。

## 9. 可见性与上限

- 只显示当前线；其他线 journey 不进入当前线 prompt。
- `MAX_JOURNEYS=8` 只计 active；`MAX_JOURNEY_RECORDS=24` 含历史。
- `MAX_JOURNEY_EVENTS=20`、`MAX_TRAVEL_CHECKPOINT_RESPONSES=24`。
- 不把遭遇概率、隐藏掷骰、AI 私密回应放进玩家/AI prompt。

## 10. 测试

```powershell
node --test test/travel.test.mjs
npm.cmd test
npm.cmd run check
node build.mjs
```
