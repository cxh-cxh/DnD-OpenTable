# 五日驿路 — 旅行操作卡

> 这份文件只给 DM。按顺序照抄 'travel' / 'round' 调用；不要用 'tick' 或 'thread wait' 推进旅途。

## 标准出发

第 1 天 06:00，主线 location = 铜砧镇。队伍全部在场且没有 wait、没有 journey。

第一段旅行的第一个 round 直接在 resolve 里出发：

```
round resolve(duration_minutes: 60, travel_minutes: 60, departure_to: "灰桅驿站", departure_route_id: "copper-anvil-grey-sail")
```

- 路线自带 600 参考分钟、unsafe、encounterChance 5、legMinutes 180、waypoint 360。第一段没有组织性劫道，遭遇主要是环境风险；不要安排收费或验货。
- 系统会在结算前创建 journey，并把这一轮 60 分钟记为已走；下一轮开场就是 10%。
- 不要先把 60 分钟路程叙述完，再 `travel start`。如果已经提前 `travel start`，后续轮次用普通 `travel_minutes` 即可。
- 没有路线文件时才用 `departure_minutes`，例如 `departure_minutes: 600`。

## 旅行轮流程

1. 每次下一轮开场，先决定本轮是：继续旅行、事件延续，还是新遭遇/探索。
2. 继续旅行时用 'round open'（普通 explore 轮，不要另设旅行模式），然后：
   ```
   round resolve(duration_minutes: 60, travel_minutes: ...)
   ```
   - 'travel_minutes' 是路线参考分钟，不是时钟分钟。
   - 正常脚程：'travel_minutes' = 'duration_minutes'（通常 60）。
   - 急行：'travel_minutes' 可以高于 60，最多 120；资源消耗同步加快。
   - 慢行或事件/探索轮：'travel_minutes: 0'。
3. 没有事件时，写“无事发生”或一两句简短沿途；不要硬塞遭遇。
4. 想安排随机遭遇时，在开场用 'roll_dice(secret)' 按路线 encounterChance（第一段 5、第二段 30、第三段 5）与 legMinutes 或 dm/screen.md 的表判断；系统不掷。第一段只安排环境风险，第二段安排断牙众追货/拦路/伏击，第三段不安排组织性伏击。遭遇/探索是非旅行轮，'travel_minutes: 0'，可以跨多个 round；事件结束后下一轮恢复 60 分钟旅行。
5. 低补给和 waypoint 只是系统 notice，不会自动暂停 journey；收到后由你决定是否把它当事件轮处理。

## 三段的具体调用

### 第一段：铜砧镇 → 灰桅驿站

```
round resolve(duration_minutes: 60, travel_minutes: 60, departure_to: "灰桅驿站", departure_route_id: "copper-anvil-grey-sail")
```

- 正常 6 个 60 分钟旅行轮；第 6 轮在 360 分钟触发「白蜡溪浅滩」waypoint notice。
- 把浅滩当事件轮处理（'travel_minutes: 0'），跑 dm/adventure.md 的浅滩场景：水声、死骡、信筒和货运单残片。
- 事件结束后下一轮恢复 60 分钟旅行，走完余下 240 分钟到达灰桅驿站。
- 到达后系统更新 location；用 'set_scene' 描述驿站内部。
- 夜间：全队 'thread wait' 到次日 06:00（all_present:true，activity:“在灰桅驿站过夜”）。按生存规则恢复；不要手动改 location。

### 第二段：灰桅驿站 → 断牙隘口

```
round resolve(duration_minutes: 60, travel_minutes: 60, departure_to: "断牙隘口", departure_route_id: "grey-sail-broken-tooth")
```

- 本段没有额外的自动事件。第 8 个 60 分钟旅行轮（480 分钟）触发「矿工神龛与山路阻断」waypoint notice，把它当事件轮处理。
- 在 360 分钟前后，可以用 'roll_dice(secret)' 安排断牙众的斥候远远跟上来，或让队伍发现被做了记号；他们是在找货，不是收费。这是你按 encounterChance 30 决定的，不是系统自动触发。
- 神龛处先给观察、清理、绕路或潜行的选择；不要在这里收过路费或开箱验货。事件结束后恢复 60 分钟旅行。
- 600 分钟到达断牙隘口。地点是隘口，不是堡内；如果队伍进堡，用 'set_scene' 描述堡内。断牙众会拦路要货，不设收费站。
- 夜宿/离开按队伍选择；如果继续赶夜路，在下一轮开场按路线提示决定是否安排夜间追兵/环境风险。

### 第三段：断牙隘口 → 银炉城

```
round resolve(duration_minutes: 60, travel_minutes: 60, departure_to: "银炉城", departure_route_id: "broken-tooth-silverforge")
```

- 第 8 个 60 分钟旅行轮（480 分钟）触发「旧引水渠（安全路段）」waypoint notice，把它当事件轮处理。
- 这一段是较安全的官道/商路：只跑环境/线索/气氛，不安排组织性伏击，也不要让断牙众或买家在这里设“接货点”。事件轮 'travel_minutes: 0'，可跨多轮。
- 事件结束后恢复 60 分钟旅行；600 分钟到达银炉城。系统更新 location；用 'set_scene' 描述城门/分会。
- 进入交付：见 dm/adventure.md。**全程只有这里需要核验封蜡/重量；沿途没有验货站、收费关卡或登记。**

## 日期更新

每到一个新黎明（06:00），用 'set_scene' 的 'in_world_date' 更新：
- 第 1 天：丰获月 3 日，1147
- 第 2 天：丰获月 4 日，1147
- 第 3 天：丰获月 5 日，1147
- 第 4 天：丰获月 6 日，1147
- 第 5 天：丰获月 7 日，1147

如果队伍拖到第 6 天，写“丰获月 8 日”，并让公会/城市局势变差。系统不会自动改自定义日期文本。

## 休息 / 扎营

- 到达驿站/据点后，journey 已 arrived，可以 'thread wait'。
- 全队 'thread wait'：'all_present:true'，'activity:"在灰桅驿站过夜"'，'to_day'/'to_minute' 设为次日 06:00。
- 如果要中途扎营：先 'travel stop'，再 'set_scene' 路旁营地，再 'thread wait'；起身后 'thread wake'（如需要）并 'travel resume'。
- 不要在 journey 仍在 traveling 时 'thread wait'；系统会拒绝并提示先 'travel stop'。

## 逾期

- 第 5 天 18:00 前未交付：标记 'deadlineMissed'（flag/笔记），取消准时加赏；Rook 仍会举行仪式。
- 逾期不结束剧本：队伍可以在仪式前/仪式上阻止，或选择调查后再行动。城市守卫更警惕，suspicion +1。
- 如果第 5 天 18:00 时队伍还在路上，系统不会自动失败；DM 用旁白推进到抵达/仪式。

## 路线缺失时的 fallback

如果 'worldFindRoute' 找不到路线（旧存档/手动导入），用显式参数：

```
travel start to="灰桅驿站" duration_minutes=600 danger="unsafe" encounter_chance=5 leg_minutes=180 waypoints=[{"atTravelMinute":360,"name":"白蜡溪浅滩","type":"ford","stop":true}]
```

第二段：'duration_minutes=600'，'encounter_chance=30'，'leg_minutes=90'，waypoint 480「矿工神龛与山路阻断」。

第三段：'duration_minutes=600'，'encounter_chance=5'，'leg_minutes=180'，waypoint 480「旧引水渠（安全路段）」。

## 随机遭遇插入

- 在下一轮开场决定是否插入遭遇；需要时用 'roll_dice(secret)' 按路线提示判断，系统不掷。
- 遭遇出现时，先 'narrate' 可感知的威胁，再开一个非旅行轮（'travel_minutes: 0'）；不要切成旅行模式。
- 遭遇可能跨多个 round；解决后下一轮恢复 60 分钟旅行。
- 如果随机遭遇在 waypoint 之前触发，waypoint 仍在后面；不要跳过它。
- 不要泄露 encounterChance、隐藏掷骰或路线秘密。
