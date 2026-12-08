# rulesets — 内置规则包

每个内置规则包是一个目录：

```text
library/rulesets/<id>/
  ruleset.json     规则包元数据、属性/技能/成长/战斗/背包声明
  prompts/         该规则包的 prompt 片段（dm、player、scenario、character、adapt）
```

`tools/rulesets.mjs` 在构建和测试加载 core 时读取这些目录，把整个包注入
`__BUILTIN_RULESETS__`。`dist/index.html` 因此仍是单文件、离线可用的。

当前只有 `dnd5e`。规则包的 `id` 必须与目录名一致；剧本、角色和战役用
`rulesetId` 引用它，缺省值都是 `dnd5e`。

用户自建规则包不在当前范围内。后续接入时，计划复用 `library/` 的
`/api/library/:kind` 机制，但规则包需要单独的校验和版本快照。
