# D&D 5e SRD 规则包

这是应用内置的第一套规则包，行为与 0.36.0 之前的内置 5e 逻辑一致。

- `ruleset.json` 提供六项属性、18 项技能、职业生命骰、XP 阈值、战斗轮参数和背包槽位。
- `prompts/dm.md` 是原来的 `prompts/dm-protocol.md` 正文，现在由本规则包提供。
- 全局世界观不在本规则包内，而在 `library/worlds/<id>/`；默认 `duanji`（断脊大陆），可选 `blackmarsh`。由 `DnD.Worldview` 解析，DM1、DM2、剧本 agent 和百科 writer 都把它作为 `# 全局世界观` 块使用，剧本/当前战役设定优先。
- `web/js/core/00-base.js` 从本包派生 `ABILITY_KEYS`、`SKILL_ABILITIES`、
  `CLASS_HIT_DICE`、`XP_THRESHOLDS` 等常量；`DnD.Ruleset` 负责解析当前规则包。
- 剧本、角色和战役的 `rulesetId` 默认是 `dnd5e`。

修改本包后要重新跑：

```powershell
node --test test/prompt-externalization.test.mjs
node --test
node build.mjs
```

如果 DM 稳定前缀有意变化，更新 `test/fixtures/prompt-stable.sha256` 并在提交信息里说明。
