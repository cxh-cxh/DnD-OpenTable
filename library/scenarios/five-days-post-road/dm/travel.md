# 五日驿路 — 旅行操作卡

> 这份文件只给 DM。按顺序照抄 'travel' / 'thread' 调用；不要用 'tick' 推进旅途。

## 标准出发

第 1 天 06:00，主线 location = 铜砧镇。队伍全部在场且没有 wait。

```
travel start to="灰桅驿站" route_id="copper-anvil-grey-sail"
```

- 路线自带 600 分钟、unsafe、encounterChance 10、checkinMinutes 360、waypoint 360。
- 不要传 'duration_minutes'；只有路线文件缺失时才用下面的 fallback。
- 系统会为参与者创建 travel wait；不要再用普通 'thread wait' 赶路。

## 决策点流程

1. 系统在 'nextCheckpointAt' 暂停，清掉 travel waits，状态变为 paused/checkpoint。
2. 先用 'narrate' 写可感知的沿途情况（水声、烟、脚印、队伍疲劳），不要报 encounterChance 或隐藏掷骰。
3. 用 'round open'，mode 设为 'travel'；scene 写清时间、地点、已知事实和眼前选择。
4. 每个 'round resolve(duration_minutes: ...)' 后，在 resolved 边界选：
   - 'travel resume'：继续走；
   - 'travel stop'：就地扎营/停留；
   - 'thread split/move'：派人守车/绕路；
   - 继续 'round open'：还有事没处理完。
5. 不要在 declare/review 阶段调用 'travel resume/stop' 或 'thread wait'；系统会拒绝。

## 三段的具体调用

### 第一段：铜砧镇 → 灰桅驿站

```
travel start to="灰桅驿站" route_id="copper-anvil-grey-sail"
```

- 360 分钟：checkin + waypoint「白蜡溪浅滩」合并暂停。跑浅滩场景（dm/adventure.md）。
- resolved 后 'travel resume'；600 分钟到达灰桅驿站。
- 到达后系统更新 location；用 'set_scene' 描述驿站内部。
- 夜间：全队 'thread wait' 到次日 06:00（all_present:true，activity:“在灰桅驿站过夜”）。按生存规则恢复；不要手动改 location。

### 第二段：灰桅驿站 → 断牙隘口

```
travel start to="断牙隘口" route_id="grey-sail-broken-tooth"
```

- 360 分钟：纯 checkin。跑“被盯上”场景；resume。
- 480 分钟：waypoint「矿工神龛」单独暂停。跑神龛/观察/潜行选择；resume。
- 600 分钟到达断牙隘口。地点是隘口，不是堡内；如果队伍进堡，用 'set_scene' 描述堡内。
- 夜宿/离开按队伍选择；如果继续赶夜路，20:00 后应出现 night 决策点（系统会处理）。

### 第三段：断牙隘口 → 银炉城

```
travel start to="银炉城" route_id="broken-tooth-silverforge"
```

- 480 分钟：checkin + waypoint「旧引水渠」合并暂停。跑伏击/环境/线索场景；resume。
- 600 分钟到达银炉城。系统更新 location；用 'set_scene' 描述城门/分会。
- 进入交付：见 dm/adventure.md。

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

- 第 5 天 18:00 前未交付：标记 'deadlineMissed'（flag/笔记），取消准时奖金；Rook 仍会举行仪式。
- 逾期不结束剧本：队伍可以在仪式前/仪式上阻止，或选择调查后再行动。城市守卫更警惕，suspicion +1。
- 如果第 5 天 18:00 时队伍还在路上，系统不会自动失败；DM 用旁白推进到抵达/仪式。

## 路线缺失时的 fallback

如果 'worldFindRoute' 找不到路线（旧存档/手动导入），用显式参数：

```
travel start to="灰桅驿站" duration_minutes=600 danger="unsafe" encounter_chance=10 checkin_minutes=360 waypoints=[{"atTravelMinute":360,"name":"白蜡溪浅滩","type":"ford","stop":true}]
```

第二段：'duration_minutes=600'，'encounter_chance=15'，'checkin_minutes=360'，waypoint 480「矿工神龛」。

第三段：'duration_minutes=600'，'encounter_chance=12'，'checkin_minutes=480'，waypoint 480「旧引水渠」。

## 随机遭遇插入

- 隐藏检查触发 encounter 时，先 'narrate' 可感知的威胁，再开 travel 决策轮。
- 用 dm/screen.md 的遭遇表；遭遇解决后 'travel resume'。
- 如果随机遭遇在 waypoint 之前触发，waypoint 仍在后面；不要跳过它。
- 不要泄露 encounterChance、隐藏掷骰或路线秘密。
