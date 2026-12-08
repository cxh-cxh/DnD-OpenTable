# NPC 队友（companion）

> **何时读我**：修改局内 NPC 入队/离队、offstage 归档、轻量 NPC 镜像、同伴忠诚/任务钩子或 `companion` 工具时。

## 1. 两个概念别混

- `npc` 工具：轻量 statblock（attitude/location/hp/ac/attacks/conditions），用于普通 NPC、敌人、商人和没有完整角色卡的场景。
- `companion` 工具：DM 控制的**完整角色卡**，和开局角色同结构，能参与 round/battle、拿背包、掉 HP、升级。只有局内加入的队友才带 `character.companion` 字段；开局就有的 DM 同伴没有该字段，`companion leave` 不接受他们。

## 2. 在队状态

在队队友是 `game.characters[id]`，控制者固定：

```js
game.players[id] = { controller: 'dm', enabled: false, api: null };
character.companion = {
  loyalty: 'loyal' | 'steady' | 'wavering' | 'hostile',
  bond, questIds, publicNote, dmNote,
  joinedAt, joinedLocation, source, npcId,
  history: [{ at, kind: 'join'|'battle'|'leave'|'note', text, key }]
};
```

- `loyalty` 是叙事参考，不是自动士气检定；DM 决定何时逃跑/背叛，并在回合边界调用 `companion leave`。
- `bond`/`questIds`/`dmNote` 只给 DM；`publicNote` 才可以在角色卡上显示。
- 队友是完整 party 成员：在 `state.party`、参与 party XP/生存、出现在队伍表；但不会被当作 AI 玩家轮询。

## 3. 加入

`companion join` 三个来源：

1. **offstage 归档**：`id` 命中 `game.offstageCharacters[id]`，恢复原卡；用 `state.npcs[id]` 当前的 HP/AC/conditions/位置同步。
2. **NPC 提升**：`npc_id`（或 `id`）命中 `state.npcs`，生成完整卡；`npc.notes` 进入 `companion.dmNote`，不会进玩家可见的 `character.notes`。
3. **新卡**：给 `name`/`id` 和可选属性，创建 DM 控制的完整角色。

目标线默认当前线，也可以用 `thread_id` 指定另一条开放线。以下情况拒绝：

- 战役还没开始（开局用角色/适配流程）。
- 目标线关闭、有待汇合的 `pendingMergeInto`、已有 24 名角色，或处于 `declare`/`review`。
- NPC 在另一条线的场景里（先移动或 `npc set in_scene:false`）。
- NPC/归档状态是 `dead`/`missing` 或 HP 为 0。
- 规则包与战役不一致。

加入会在目标线 `present`、`state.party` 和旅行 `journey.participantIds` 中同步（复用 `moveCharactersToThread`）。

## 4. 离队与 offstage

`companion leave` 只在 round 边界可用（`declare`/`review` 拒绝）。它做这些事：

1. 从所有 `thread.present`、`state.party`、wait/旅行参与者里移除。
2. 把完整角色卡、player 映射、survival、readings、plan、memories 归档到 `game.offstageCharacters[id]`。
3. 在 `state.npcs[id]` 写轻量镜像：attitude、location、inScene、threadId、hp/ac/attacks/conditions、`companion.history`，并复用 `syncNpcWorldFile` 写 `world/npcs/<id>.md`。
4. 如果该线是最后一名角色所在的非主线，关闭这条线；关闭前把该线上 `inScene:true` 的 NPC 改为 `inScene:false`（保留 location）。

`reason`：

| reason | 默认留在场景 | 默认态度 | 默认 NPC status |
|---|---|---|---|
| dismissed | 否 | neutral | '' |
| fled | 否 | neutral | '' |
| betrayed | 是 | hostile | '' |
| dead | 是 | neutral | dead（HP 0） |
| captured | 是 | neutral | captured |
| other | 否 | neutral | '' |

离队后，世界侧以 `state.npcs` 为准：`npc set`/DM2 `npc_update` 改位置、态度、HP、status 后，`companion list offstage:true` 和 DM prompt 读 NPC，不读旧归档快照。再入队时也从 NPC 同步这些字段。

## 5. 分线与战斗

- 同一角色只能在一线；在队队友在 `thread.present` 里，`round open` 自动包含它（`controller:'dm'`，不会被 AI 轮询）。
- 战斗中用 `kind:'character'`、`side:'party'` 放入 order。背叛后先 `leave reason=betrayed`，再用 `kind:'npc'`、`side:'enemy'` 把它放进新战斗。
- 战斗记忆在战斗开始时写入：`round open(mode:'battle')` 为 order 里的每个 companion 追加一条 `battle` history，`key = battle.id`；`round join` 复用同一个 key，不重复。连续战斗轮复用 `battle.id`，`round close` 后的新战斗才生成新 id。
- `companion join/leave` 不允许在 `declare`/`review` 改参与者或战斗顺序。

## 6. 更新与查看

- `companion update`：改 `loyalty`/`bond`/`quest_ids`/`public_note`/`dm_note`；active 和 offstage 都支持，offstage 还支持 `attitude`。`quest_ids` 必须存在。
- `companion list`：active 队友的 id/name/忠诚/线/HP/羁绊/任务。
- `companion list offstage:true`：最近 20 条离队记录，位置/status/attitude 优先读 NPC 镜像。

## 7. Prompt 与 UI

- DM prompt 稳定块有 `companion` 使用规则；动态块在队伍表后列当前线队友的忠诚/羁绊/任务/公开/幕后备注，以及最多 6 条 offstage 摘要。
- 玩家 prompt 不新增同伴块；AI 玩家仍然只拿自己的角色卡和 scene。
- 角色卡只显示 `companion.publicNote`（“同行理由”）。`exportCharacterFile` 和原始 JSON 编辑器会脱敏 `companion`；原始 JSON 保存时保留原 `companion`，避免编辑数值时丢元数据。
- 角色库导出（`Character.fromCharacter`）删除 `companion`。

## 8. 存档与备份

- `ensureGame` 规范化 `game.offstageCharacters`；active 角色优先，同 id 归档条目被丢弃。
- `backupGame`/`restoreBackup` 包含 `offstageCharacters`；恢复时用备份自己的归档，再丢弃与 active 角色重复的 id。
- 归档是存档的一部分；导出完整存档会包含它，这是再入队恢复原卡所需。
- 不把 API key、provider 配置或真实玩家隐私写进归档/NPC notes。

## 9. 代码与测试

- 核心：`web/js/core/45-companion.js`（元数据、归档/恢复、镜像、工具、prompt 行）。
- 战斗：`web/js/core/33-round.js`（`battle.id`、战斗开始 history）、`web/js/core/43-round-battle.js`（`round join` history）。
- 备份：`web/js/core/41-save.js`。
- Prompt：`web/js/core/83-prompt-dm.js`；5e 协议：`library/rulesets/dnd5e/prompts/dm.md`。
- UI：`web/js/app/82-sheet.js`、`web/js/app/35-save.js`、`web/js/character.js`。
- 测试：`test/companions.test.mjs`。
