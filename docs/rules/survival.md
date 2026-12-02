# 生存资源（饱腹 / 精力）规则

> **何时读我**：修改生存资源、时间衰减、进食/休息补充、饥饿/力竭提示、开局开关或时间跳跃桥接时。
> **关联源码切片**：`web/js/core/16-survival.js`、`web/js/core/17-tool-survival.js`、`web/js/core/35-scheduler.js`、`web/js/core/51-tool-state.js`、`web/js/core/54-tool-thread.js`、`web/js/core/56-tool-inventory.js`、`web/js/core/83-prompt-dm.js`、`web/js/core/12-character.js`。

## 1. 定位

- 两条**可选**资源：饱腹 `satiety`、精力 `energy`，默认 0–100，满值 100。
- 只在开局配置启用；关闭时 `game.state.campaign.rules.survival` 整个键不存在，`game.survival` 为空对象。
- 系统负责衰减、补充、阈值标签和持续时间；**不自动**施加力竭、HP 伤害或 conditions。低值后果由 DM 用 `character` 工具决定并记录。

## 2. 数据

```js
game.state.campaign.rules.survival = {
  enabled: true,
  ratePerHour: 2,
  lowThreshold: 25
};

game.survival[characterId] = {
  satiety: 100.0,
  energy: 100.0,
  satietyMax: 100,
  energyMax: 100,
  satietyRate: 2,
  energyRate: 2,
  lastSettledAt: { day: 1, minute: 480 },
  satietyLowSince: null,
  energyLowSince: null,
  satietyZeroSince: null,
  energyZeroSince: null,
  updatedAt: 'ISO'
};
```

- 状态放在 `game.survival`，不写角色卡；角色导出/角色库不会带当前饥饿值。
- `lastSettledAt` 是角色所在分线的本地时钟；移动/分线时不会倒扣。
- `satietyRate`/`energyRate` 默认来自 `ratePerHour`，疾病等可以单独覆盖。
- 系统层用 **float** 结算（例如 15 分钟后 `99.5`）；UI、DM prompt、玩家 prompt 和工具结果用 `Math.round` 显示 int。低值/归零计时和标签基于精确 float，显示值只是近似。

## 3. 衰减与阈值

- 默认 `-2 / 游戏小时`；100 → 0 需要 50 小时（约 2 天）。
- 低值计时阈值 `25`：低于 25 开始记 `*LowSince`，归零记 `*ZeroSince`。
- 展示标签：75+ 饱足/充沛，50–74 正常，25–49 饥饿/疲惫，1–24 虚弱/力竭，0 断粮/崩溃。
- 标签只是提示；系统不会自动加 `exhaustion` 或扣 HP。
- `settleCharacterSurvival` 按角色当前线时钟结算；`settleCharacterAt` 会按 `waitEffectiveUntil` 截断，`settleThreadSurvival` 结算整条线，`settleAllSurvival` 在 DM 回合开始、AI 玩家调用前兜底。
- `tick`、`thread wait` 结束/打断/覆盖、`wakeCharacters`、`finalizeMainWait` 都会结算。
- 中档 wait 会计算 `interruptAt`（低资源预计中断）；调度器必须使用 `waitEffectiveUntil`，不能越过中断点。
- 长档 wait 使用 `survivalMode: 'paused'`：时间推进但资源不衰减；`advanceSurvivalClock` 只推进 `lastSettledAt`，不做补扣。
- 普通 wait 中断时生成 `game.pausedWaits[id]`；`thread wait continue` 只恢复剩余时长和剩余恢复，不重复结算。普通新 wait 不会清除 paused wait。
- 旅行 wait 的暂停由 travel 状态机处理，不生成普通 paused wait。

## 4. 补充

### 休息

- `thread wait` 可带 `rest: 'short' | 'long'`。
- 短休默认 **+10 / 实际休息小时**（30 分钟 +5，2 小时 +20，上限 100）。
- 长休默认 **+100**（8 小时睡眠；实际回满）。
- 休息默认不补饱腹；吃东西才补饱腹。
- 等待中断/覆盖按已过时长比例给；覆盖带 `rest` 的新 wait 从当前时钟重新开始，避免重复计算旧时段。
- `tick` 也可带 `rest`、`satiety_recovery`、`energy_recovery`；`tick` 的 rest 只作用于当前线 active 角色，等待中的角色由 wait 结算。

### 食物/药水

- 物品可带 `satiety` / `energy`（每消耗 1 件的补充量）。
- `inventory consume` 自动结算；`count: 2` 效果乘 2，最终 clamp 到上限。
- 物品效果只在启用时显示和生效；关闭时物品仍可消耗，但不补资源。
- 普通进食/特殊药水/没有物品记录的餐食，用 `survival` 工具的 `adjust`。

### `survival` 工具

只在启用时注入工具目录。

- `list`：当前线或指定角色。
- `adjust`：增减（负数用于毒/诅咒等特殊惩罚）。
- `set`：绝对值；先结算再设值，并重算低值/归零计时。
- `rate`：修改每角色速率；先结算再改，避免追溯。

## 5. 低值惩罚（DM 裁决）

建议但非强制：

- 饱腹 <25：饥饿相关劣势、NPC 反应、不能自然恢复。
- 饱腹 0：扣 HP、强制力竭、无法长休恢复。
- 精力 <25：疲惫/劣势、专注或察觉受影响。
- 精力 0：强制休息、昏迷风险、力竭升级。

DM 必须用 `character` 的 `set`/`damage`/`heal` 记录 `exhaustion`、`conditions`、HP；不要把惩罚只写在叙述里。

## 6. 可见性

- DM prompt 动态块：当前线在场角色的饱腹/精力、标签、低值持续时间、非默认速率。
- 人类 UI：侧栏和角色卡显示自己 + 同一分线队友；不在当前线不显示。
- AI 玩家 prompt：只显示自己的值（与 HP 可见性一致）；背包行显示食物效果。
- World DM（DM2）prompt：不显示当前值/阈值；序列化 `campaign` 时去掉 `rules`。时间跳跃请求里的 `survivalUpkeep` 可能作为请求元数据可见，但 DM2 不写 PC 状态。
- 关闭时 DM/玩家 prompt、工具目录、侧栏、角色卡、背包徽章都不出现 `饱腹/精力/satiety/energy`。

## 7. 时间跳跃与长 wait

- `request_time_skip` 可带 `survival: [{ character_id, satiety, energy }]`，表示整段跳跃的净补充。
- `time_skip_result` 批准/修改时走 `applyTimeSkipOutcome`：
  - `kind='time-skip'`（默认）：清主线 wait，按正常时间结算到 `actual`，再按 `actual / requested` 比例应用 `survivalUpkeep`；旧存档没有 `kind` 时按此处理。
  - `kind='wait'`：不衰减，`advanceSurvivalClock` 推进到 `actual`，再按比例应用长 wait 的恢复；由 `thread wait` 的 24h+ 自给自足分支创建。
  - `kind='travel'`：旅行计划创建；安全旅行不衰减，到达/中断由 `applyTimeSkipOutcome` 的系统分支处理（见 `travel.md`）。
- 拒绝不结算。
- 24h+ 主线 wait 不再手写 `request_time_skip`；`thread wait` 在 `self_sufficient:true` 时自动创建时间跳跃请求。
- 支线 24h+ wait 是持久 wait（`survivalMode:'paused'`），不调用 DM2；被外部事件打断时生成 paused wait。
- 未声明/未安排补给的普通时间跳跃仍会把主线角色打到 0；这是有意的，防止跳时间逃避资源消耗。

## 8. 存档与兼容

- 旧存档没有 `rules.survival` → 关闭，不显示、不扣。
- 启用后从 100/100 开始；关闭会清空 `game.survival`。
- `backupGame`/`restoreBackup`、`exportLocalSave`/`readSaveGame`、`importSave` 保留 `game.survival`。
- 角色卡/角色库/角色导出不包含 `game.survival`；物品上的 `satiety`/`energy` 是物品定义，可以随角色卡保存。

## 9. 测试

```powershell
node --test test/survival.test.mjs
npm.cmd test
npm run check
node build.mjs
```

`test/survival.test.mjs` 覆盖：旧档关闭、启用/关闭、衰减/float、阈值计时、恢复、`survival` 工具、角色列表/详情、食物消耗、`tick`、wait/wake/覆盖、回合兜底、时间跳跃、prompt 门控。`test/wait-tiers.test.mjs` 覆盖分档、`interruptAt`、paused wait、`continue`、长 wait、wait-aware 结算和 `applyTimeSkipOutcome`；`test/travel.test.mjs` 覆盖旅行与 journey 迁移。UI 源码门控断言在 `test/app-helpers.test.mjs`。
