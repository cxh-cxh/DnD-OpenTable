# 规则包（ruleset）

> **何时读我**：新增/修改 `library/rulesets/*`、`DnD.Ruleset`、角色/剧本的 `rulesetId`、DM 静态 prompt、规则包落盘与构建注入时。

## 1. 当前范围

- 只支持**内置规则包**，存放在 `library/rulesets/<id>/`。
- 目前只有 `dnd5e`。DM 协议、5e 数值、通用角色字段（attributes/resources/skills）和角色专家 prompt 已和 core 分离；剧本专家/适配 prompt、工具 schema、通用 statblock 仍是下一步。
- 用户自建规则包、规则包版本编辑 UI 不在当前范围。

## 2. 目录格式

```text
library/rulesets/<id>/
  ruleset.json
  prompts/
    dm.md
```

`ruleset.json` 关键字段：

| 字段 | 用途 |
|---|---|
| `id` | 必须与目录名一致；剧本/角色/战役的 `rulesetId` 引用它 |
| `name` / `subtitle` | prompt 和 UI 展示名 |
| `attributes` | 属性列表：`key` / `label` / `zh` / `min` / `max` / `default` |
| `skills` | 技能 -> 属性 key 的映射 |
| `hitDice` | 职业 -> 生命骰面数 |
| `check` | 检定类型（`d20_vs_dc` / `d100_under`）、骰型、难度档位、暴击规则 |
| `progression` | `mode`、`maxLevel`、`xpThresholds` |
| `combat` | `roundMinutes`、先攻来源、死亡豁免、行动经济标签 |
| `resources` | 角色资源池：`key` / `label` / `zh` / `min` / `max` / `initial` |
| `inventory` | 装备槽与货币 |
| `capabilities` | 魔法/枪械/电子设备/超自然能力声明 |
| `prompts` | 角色 -> prompt 文件相对路径；目前使用 `dm`（DM 协议） |

prompt 文件的读取方式与 `tools/prompts.mjs` 一致：UTF-8、CRLF 规范成 LF、去掉恰好一个尾部换行。

全局世界观不放在规则包里，而是由 `library/worlds/<id>/` 的世界包提供。默认 `duanji`（断脊大陆，原创），可选 `blackmarsh`（Blackmarsh 改编，CC BY 4.0）。`DnD.Worldview` 负责解析 `game.worldviewId`；DM1、DM2、剧本 agent（单次 + 多阶段）和百科 writer 通过 `# 全局世界观` 块使用。剧本 / 当前战役设定始终优先，世界观只补足未覆盖内容的风格与宏观锚点。

## 3. 构建与测试注入

`tools/rulesets.mjs` 的 `readRulesets()` 读取全部内置包，`tools/worlds.mjs` 的 `readWorlds()` 读取全部世界包；`tools/bundles.mjs` 的 `readCore()` 把它们分别注入 `web/js/core/00-base.js` 的 `__BUILTIN_RULESETS__` 和 `__BUILTIN_WORLDS__` 占位符。

- `build.mjs` 与 `loadCore()` 使用同一入口，所以 `dist/index.html` 和测试看到的是同一份规则包。
- 注入时 `<` 会转义成 `\u003c`，避免 prompt 里的 Markdown 关闭内联 `<script>`。
- 缺 `ruleset.json`、`id` 与目录不一致、缺 prompt 文件、属性 key 重复都会让加载失败并给出可操作错误。

## 4. 运行时接口

`web/js/core/01-rulesets.js` 暴露 `DnD.Ruleset`：

```js
DnD.Ruleset.list()            // 全部内置包
DnD.Ruleset.get('dnd5e')      // 包或 null
DnD.Ruleset.default()         // dnd5e，否则第一个包
DnD.Ruleset.forGame(game)     // game.rulesetId -> 包；未知 id 回退默认
DnD.Ruleset.normalizeId(value)// 空值 -> dnd5e；保留未知 id
DnD.Ruleset.assert(id)        // 未知 id 直接抛错
DnD.Ruleset.compatible(a, b)  // 规范化后比较
DnD.Ruleset.prompt(id, role)  // 包内 prompt 片段
DnD.Ruleset.agentBrief(id)    // 一行规则包摘要
```

`00-base.js` 仍导出 `ABILITY_KEYS`、`SKILL_ABILITIES`、`CLASS_HIT_DICE`、`XP_THRESHOLDS` 等 5e 常量，但它们现在从 `dnd5e` 包派生，不能再在 core 里直接写死新值。

`02-checks.js` 的 `resolveCheck(game, character, options)` 按当前规则包的 `check.kind` 结算：

- `d20_vs_dc`：`1d20 + 属性/技能/豁免加值` 对比 DC；支持 advantage/disadvantage。成功只看 `total >= DC`，自然 20/1 只作为叙事标签；没有 DC 时 `resolveCheck` 返回 `success:null`，`roll_check` 工具会拒绝并提示改用 `roll_dice`。
- `d100_under`：`1d100` 小于等于技能/属性目标值；`difficulty` 作为目标倍率（如 hard=0.5、extreme=0.2）。

DM 工具 `roll_check` 是它的入口；`roll_dice` 保留给伤害、随机表和原始骰。

## 5. 绑定与兼容

- `scenario.rulesetId`、`character.rulesetId`、`game.rulesetId` 缺省都是 `dnd5e`。
- `game.rulesetId` 从剧本或存档状态解析；`ensureGame()` 会把缺失的角色/战役字段补成当前规则包。
- `DnD.Character.attachToGame()` 拒绝显式跨规则角色，并提示先做适配转换。
- 开始新战役时，适配页只允许加入与剧本同规则包的角色；切换剧本会移除不匹配的队伍成员，`Adapt.readiness` / `Adapt.toGame` 会再次校验，创建出的 game 记录 `meta.ruleset` 快照。
- 跨规则转换只生成目标规则的新卡，不原地改卡。
- 角色卡的通用字段：`attributes`（规则包声明的属性键）、`resources`（HP/SAN/MP/LUCK 等资源池）、`skills`（数值技能 map）。`dnd5e` 同时维护 `abilities`、`combat.hp`、`proficiency.skills`，并在 normalize、`character set`、damage/heal、levelup 时同步。

## 6. 当前已知缺口

- `web/js/scenario.js` 和 `web/js/adapt.js` 的专家 prompt 仍有 5e 文案；`web/js/character.js` 的 system/interview/review/revision/repair prompt 已按规则包分支，但升级专家 `levelUpPrompt` 仍以 5e progression 为主。
- 角色卡已有通用 `attributes` / `resources` / `skills`，5e 通过 `abilities` / `combat.hp` / `proficiency.skills` 兼容层同步；角色表单、角色卡、队伍卡和 DM/AI packet 已能按规则包渲染。角色专家创建/校验 prompt 已按规则包分支；升级专家和适配 prompt 仍需继续迁移。
- `roll_dice` 仍是原始骰入口；`roll_check` 已实现，但 `character resource`、通用 statblock 尚未实现。
- 装备槽和货币仍以 `dnd5e` 的 weapon/armor/shield/accessory 与 cp/sp/ep/gp/pp 为主；现代/科幻规则需要后续扩展。
- `web/js/core/33-round.js` 的战斗轮分钟数、`web/js/core/55-tool-character.js` 的倒地文案仍从 5e 常量/字符串读取。

## 7. 验证

```powershell
node --test test/rulesets.test.mjs
node --test test/prompt-externalization.test.mjs
node --test
node tools/check-bundles.mjs
node tools/check-docs.mjs
node build.mjs
```

如果 DM 稳定前缀有意变化，更新 `test/fixtures/prompt-stable.sha256` 并在提交信息里说明。
