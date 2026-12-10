# prompts — 构建期 prompt 模板

这里只放**需要逐字保持的 core 协议文本**。`tools/prompts.mjs` 在 `readCore()` 阶段把
`__PROMPT_<NAME>__` 替换成 Markdown 文件内容的 JS 字符串字面量；`dist/index.html`
和 `loadCore()` 测试拿到的是同一份文本。

## 文件

| 文件 | 占位符 | 使用方 |
|---|---|---|
| `world-dm-protocol.md` | `__PROMPT_WORLD_DM_PROTOCOL__` | `web/js/core/82-prompt-world.js` |
| `encyclopedia-archivist.md` | `__PROMPT_ENCYCLOPEDIA_ARCHIVIST__` | `web/js/core/46-encyclopedia.js` |
| `encyclopedia-writer.md` | `__PROMPT_ENCYCLOPEDIA_WRITER__` | `web/js/core/46-encyclopedia.js` |

DM 协议不再是通用 prompt，而是规则包的一部分：

- `library/rulesets/<id>/ruleset.json` 声明 `prompts.dm` 等角色；
- `library/rulesets/<id>/prompts/dm.md` 保存正文；
- `tools/rulesets.mjs` 在 `readCore()` 阶段把整个内置规则包注入
  `__BUILTIN_RULESETS__`，`dist/index.html` 与 `loadCore()` 测试拿到同一份文本。

专家 prompt（`scenario.js` / `character.js` / `adapt.js`）仍留在 JS 中；规则包
只提供 `rulesetId`、能力声明和可选的 `prompts.*` 片段，完整迁移留到后续步骤。

## 编辑规则

- 文件是 prompt 正文本身，不要加 frontmatter、标题或解释性前缀。
- 使用 UTF-8 + LF；`readPrompts()` 会把 CRLF 规范成 LF。
- 文件末尾可以有一个换行；`readPrompts()` 只去掉恰好一个尾部换行。
- 不要在正文里写 `__PROMPT_*__` 占位符。
- 不要把 prompt 放进 `content/source/`；那里会被 `tools/sync.mjs` 从上游重新生成。
- 不要在正文里写 `</script>`；注入器会转义 `<`，但保持文本干净更安全。

## 验证

```powershell
node --test test/prompt-externalization.test.mjs
node --test
node tools/check-bundles.mjs
node tools/check-docs.mjs
node build.mjs
```

`test/fixtures/prompt-stable.sha256` 锁住 `PROMPT_CACHE_MARKER` 之前的 DM 稳定前缀。
如果这次修改**有意**改变稳定块，必须显式更新该 fixture，并在提交信息里说明；不要为了
让测试变绿而盲目更新。

## 新增一个 core prompt

1. 新建 `prompts/foo-bar.md`。
2. 在 core 源文件里写 `const FOO_BAR = __PROMPT_FOO_BAR__;`。
3. 运行 `node --test test/prompt-externalization.test.mjs`；缺文件时 `injectPrompts`
   会抛出带占位符名的错误。
4. 更新本表和 `web/js/core/README.md` 的对应说明。
