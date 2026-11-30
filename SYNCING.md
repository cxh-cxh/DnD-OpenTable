# 上游同步指南

本项目的定位是 **原版 `DnD/` 的开源浏览器版副本**。原版继续演进，本目录通过脚本同步内容；引擎层因为运行环境不同，需要按清单移植。

---

## 一、什么会自动同步

运行：

```powershell
cd DnD-Open
node tools/sync.mjs --from ..\DnD
```

脚本只读上游，不写上游；然后把以下内容镜像到 `content/`：

| 上游 | 本仓库 | 说明 |
|---|---|---|
| `rules/**` | `content/source/rules/**` | 全文；DM 可按需 `read_content` |
| `dm/screen.md` | `content/source/dm/screen.md` | 通用 DM 屏风；冒险/秘密/地城/手札由剧本库提供 |
| `tables/**` | `content/source/tables/**` | 随机表 |
| `players/**` | `content/source/players/**` | 玩家规则、通用记忆说明；排除 `README.md`、`scene.md`、`memory/aelira.md`、`memory/maro.md` |

默认不嵌入示例 seed；需要时加 `--seed`，会额外同步 `saves/campaign.json`、`saves/characters/*.json`、`saves/rolls.jsonl`、`sessions/*.md` 到 `content/seed/`。

排除：`AGENTS.md`、`README.md`、`players/README.md`、`players/scene.md`、`tools/*.mjs`（上游 coding-agent / CLI 参考，移植时直接读 `../DnD/`）；`saves/archive/`、`saves/backups/`、`tmp/`、`.lock`。浏览器里的实际战役存档不受影响。

### 检查漂移

```powershell
node tools/sync.mjs --from ..\DnD --check
```

有差异时退出码为 1，并列出 `+ / ~ / -`。适合 CI/pre-commit 检查。

### 只同步内容、不重建

```powershell
node tools/sync.mjs --from ..\DnD --no-build
node tools/sync.mjs --from ..\DnD --seed --no-build   # 同时同步示例 seed
```

### 同步后

`sync.mjs` 默认会运行 `build.mjs`，生成新的 `dist/index.html`。如果你跳过构建，记得：

```powershell
node build.mjs
```

---

## 二、什么需要手动移植

上游的“feature”分三类：

### 1. 内容 / 规则 / 冒险 / NPC / 手札

**自动同步。** 只要改的是 `rules/`、`dm/`、`tables/`、`players/PLAYER-RULES.md`，同步后浏览器里即可使用；DM 通过 system prompt 的内容索引或 `read_content` 读取。

### 2. 玩家指令 / 主持协议

`AGENTS.md` 与 `players/README.md` 是**面向 coding agent** 的协议，web 版的 DM 协议是 `web/js/core/80-protocols.js` 里的 `DM_PROTOCOL`（因为工具名、回合编排、UI 不同）。这些文件不再镜像到 `content/source/`；上游改了协议时：

1. 直接看 `../DnD/AGENTS.md` 和 `../DnD/players/README.md` 的新增/修改条款。
2. 判断是否适用于 web（例如新增安全规则、判定原则、叙事节奏 → 适用；CLI 命令示例 → 不适用）。
3. 把适用条款移植到 `DM_PROTOCOL` 或 `buildDMSystemPrompt`。
4. 如果涉及玩家信息隔离，同步检查 `buildPlayerSystemPrompt` / `buildPlayerUserMessage`。
5. 跑 `npm test`，确认“玩家 prompt 不含 dm 秘密”的测试仍通过。

> 为什么不能直接喂 `AGENTS.md`？因为它包含大量 `node tools/save.mjs ...` 命令、面向单 DM agent 的启动清单、以及当前战役的 CLI 习惯。web 版要让模型使用 function calling 工具，并遵守浏览器端的回合/子代理编排。直接把两份协议都塞给模型会互相冲突。

### 3. 工具 / 引擎行为

上游的 `tools/*.mjs` 不再镜像；上游改了 `../DnD/tools/dice.mjs` 或 `../DnD/tools/save.mjs` 时，直接对照移植：

| 上游位置 | web 对应 | 检查 |
|---|---|---|
| `dice.mjs` 表达式语法 | `web/js/core/10-dice.js` `parseDiceExpression` | 支持相同的 `NdS`、`kh/kl/dh/dl`、`adv/dis`、`count` |
| `dice.mjs` 审计结构 | `web/js/core/10-dice.js` `rollDice` | 保持 `id/ts/expression/reason/mode/count/results` 兼容 |
| `save.mjs` 新命令/字段 | `web/js/core/50-tool-dispatch.js` `executeTool` + `web/js/core/70-schema-core.js`…`76-schema-index.js` 的 `DM_TOOLS` | 新工具要有 schema、状态写入、UI 回显 |
| `save.mjs` 备份/校验 | `backupGame` / `ensureGame` | 备份上限 12；导出格式保持兼容 |
| `player-packet.mjs` 字段 | `characterPacket` | 玩家看到的信息粒度一致 |
| 角色卡派生数值 | `normalizeCharacter` / `characterSkillBonus` | 等级、先攻、被动值、熟练加值 |

**原则**：web 版的工具名可以不同，但语义、默认值和审计记录要尽量与上游一致，方便存档往返。

### 4. 移植后验证

```powershell
npm test
node build.mjs
node tools/mock-server.mjs 8899   # 可选
```

端到端手动检查：

1. 用「开始新战役」创建一场，或导入一个已有存档。
2. 让 DM 开场：应触发 `roll_dice`（mock）或正常叙述。
3. 发送 `PLAYERTEST`（mock）：DM 应 `round open`，AI 玩家消息出现，DM 在审查回合继续结算。
4. 手动掷骰、打开角色卡、导出存档、导入存档。
5. 刷新页面：IndexedDB 恢复。

---

## 三、同步的边界与冲突

- **不要手改 `content/source/` 或 `content/seed/`**；下次 sync 会覆盖（seed 只在 `--seed` 时处理）。
- **`library/` 不是上游内容。** 它是 server 模式的用户角色/剧本数据，`tools/sync.mjs` 不读取、不写入、不删除它；同步上游不会覆盖或“复活”本地库文件。不要把 `library/` 加进同步表。
- 如果你需要 web 专属内容（例如新的提示词、额外的示例），放在 `web/` 或 `content/web/`（需要改 build 收录），不要放到 `content/source/`。
- 同步脚本会删除 `content/source/` 中上游已不存在的文件；`--seed` 时同样清理 `content/seed/`。这是为了保持镜像干净。
- `content/manifest.json` 存的是文件 SHA-256、同步时间和上游目录名（只存 basename，不存绝对路径）。
- 浏览器里的实际存档与可选的 `content/seed/` 完全分离：同步示例不会覆盖玩家的游戏。

---

## 四、版本与发布

- 内容同步后更新 `CHANGELOG.md` 的 “Content sync” 段落。
- 引擎版本在 `package.json`（`version`）和 `web/js/core/00-base.js`（`VERSION`）。发版时一起改。
- `dist/index.html` 是提交的构建产物；发布前重新 `node build.mjs`。
- GitHub Releases 可以附：
  - `dist/index.html`（单文件）
  - `source.zip`
  - 内容 manifest 摘要

---

## 五、快捷命令

```powershell
# 同步 + 构建
npm run sync -- --from ..\DnD

# 只检查漂移
node tools/sync.mjs --from ..\DnD --check

# 运行测试与构建
npm test
node build.mjs

# 把 web 存档转回原版目录
node tools/convert-save.mjs dnd-cli-....json --out ..\MySave
```
