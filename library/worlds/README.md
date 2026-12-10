# 世界包（World Packs）

内置世界包存放在 `library/worlds/<id>/`：

```text
library/worlds/<id>/
  world.json      # id / name / subtitle / license / attribution
  worldview.md    # 约 300 字的全局世界观 prompt 块
```

- `id` 必须与目录名一致，使用小写 kebab-case。
- `worldview.md` 是注入 DM、剧本 agent 和百科 writer 的 `# 全局世界观` 正文；建议 250–350 个中文字符。
- 默认世界包是 `duanji`（断脊大陆，原创）。
- `blackmarsh` 是可选世界包，改编自 Robert Conley 的 **Blackmarsh**，CC BY 4.0；署名与改动说明见 `NOTICE.md`。
- 世界观只提供风格与宏观锚点；剧本 / 当前战役设定始终优先。
