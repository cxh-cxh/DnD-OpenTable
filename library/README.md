# library/ — 本地角色库与剧本库

这是**库目录**：`characters/` 和 `scenarios/` 是用户数据；`rulesets/` 是内置规则包，属于应用数据，会在构建时注入 `dist/index.html`。它不是上游同步内容。

用 `npm start` / `node server.mjs` 打开应用时（server 模式），角色库和剧本库直接读写这里的文件：

```text
library/
  characters/
    <id>.json
    .initialized
  scenarios/
    <id>/
      scenario.json
      dm/*.md
      players/*.md
    .initialized
  rulesets/
    <id>/
      ruleset.json
      prompts/*.md
```

直接打开 `dist/index.html`（浏览器模式）时，角色库和剧本库使用浏览器 IndexedDB；只有 `rulesets/` 会被构建注入，随单文件一起离线运行。仓库跟踪内置规则包、示例剧本《五日驿路》《围攻》和示例角色 Torvald / Aelira / Maro；其他 `library/` 文件是本地用户数据，默认被 `.gitignore` 忽略。

## 文件格式

角色是规范化后的 JSON；剧本是目录包。两类条目都带自己的 `format` / `version`；没有导出包装，也没有每次变化的 `exportedAt`。导出包装只在导入/保存请求里作为传输信封，不会写回文件：

```json
{
  "format": "dnd-open-character",
  "version": 1,
  "id": "aelira-vell",
  "name": "Aelira Vell",
  "createdAt": "2026-11-20T10:00:00.000Z",
  "updatedAt": "2026-11-20T10:30:00.000Z"
}
```

剧本目录包用 `scenario.json` 存 `"format": "dnd-open-scenario"`、`"version": 1`、`"title"` 和大纲字段；DM 正文放在 `dm/*.md`，玩家材料放在 `players/*.md`。`scenario.json` 不内嵌 `files`。

- 角色文件名 stem、剧本目录名就是库条目 id；重命名等于换一个库身份，正在被角色卡引用的剧本 id 不要随意改。
- id 只能使用小写字母、数字、`.`、`_`、`-`，并以字母或数字开头（最长 121 字符）。`init` 保留。
- 可以直接用编辑器或 coding agent 修改文件，然后在应用里点「刷新文件库」或刷新页面。剧本的 `.md` 也是真实文件，改完刷新即可。
- 应用内删除条目会删除对应文件或整个剧本目录；外部删除后刷新，条目会消失，不会从浏览器缓存复活。
- 迁移完成后目录里会有 `.initialized` 空标记。不要删除它，否则下次打开会再次从浏览器 IndexedDB 迁移旧条目；想彻底重置库时才删。
- 角色单条上限 8MB；剧本包最多 48 个文件、单文件 200,000 字符、总计 500,000 字符 / 8MB；列表最多 500 条。损坏或形状不对的 JSON 会被跳过并在库页面提示。
- 旧版 `library/scenarios/<id>.json` 仍可读取；保存时写成目录包。批量转换用 `node tools/migrate-scenario-packages.mjs`。

## 提交到 git

`characters/` 和 `scenarios/` 是用户数据；仓库只跟踪内置规则包、示例剧本《五日驿路》《围攻》和示例角色 Torvald / Aelira / Maro，其他文件默认被 `.gitignore` 忽略。提交前确认：

- **绝对不要把 API key、`config/providers.json`、`.env` 或真实玩家隐私数据放进 `library/`。** 密钥只属于 `config/providers.json`（已 gitignore）或浏览器 localStorage。
- 如果想换一组示例，修改 `.gitignore` 里的白名单；应用仍会正常读写本地文件。

详细规则（迁移标记、删除语义、API 安全、限制、测试）见 [`docs/rules/library-files.md`](../docs/rules/library-files.md)。
