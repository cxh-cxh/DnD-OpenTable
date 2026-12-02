# 奥兰村的蛇神 — D&D 5e 跑团项目

一个**自包含的 D&D 5e 跑团工程**：规则、骰子工具、角色卡、战役存档、session 日志、地下城主机密，全部是本地文件。任何有文件/终端访问权限的 agent 都能读取协议并接着当 DM——不依赖某个聊天窗口。

---

## 快速开始

### 继续已有战役

把项目目录交给 agent（或在本目录启动 agent），说：

> 读 `AGENTS.md`，从存档继续跑团。先复述我们在哪、当前目标、我身上还有什么资源。

### 开新战役

> 读 `AGENTS.md`，我们开一个新团。先帮我建角色。

### 自己查看状态

```powershell
node tools/save.mjs show
node tools/save.mjs char list
node tools/save.mjs clock show
node tools/save.mjs quest list
node tools/save.mjs validate
```

---

## 这个项目里有什么

| 路径 | 内容 |
|---|---|
| `AGENTS.md` | **给 agent 的主持协议**（先读这个） |
| `rules/` | 核心规则、战斗、技能、装备、法术、怪物、建卡、状态 |
| `tools/dice.mjs` | 真随机骰子（`crypto.randomInt`），自动记录审计日志 |
| `tools/save.mjs` | 战役/角色/任务/NPC/时钟/日志/备份 CLI |
| `tools/player-packet.mjs` | 从角色 JSON 生成低 token 玩家包 |
| `dm/adventure.md` | 当前冒险《奥兰村的蛇神》（玩家可见框架） |
| `dm/orlane.md` | 奥兰村 gazetteer：地点、NPC、传闻、日程 |
| `dm/orlane-secrets.md` | 真相与分支（剧透，玩家别读） |
| `dm/orlane-dungeon.md` | 沉没旧庙地城 key（剧透） |
| `players/` | 多人 subagent 协议、玩家规则、Lyra packet、场景 packet |
| `tables/random.md` | 名字、传闻、地城装饰、战利品、天气 |
| `saves/campaign.json` | 当前世界状态（唯一真相源） |
| `saves/characters/` | 角色卡 JSON |
| `saves/rolls.jsonl` | 每一次掷骰的完整记录 |
| `saves/backups/` | 时间戳备份 |
| `sessions/` | 每场 session 的 Markdown 日志 |

**环境要求**：Node.js 18+（本机已用 Node 24 测试）。无第三方依赖。

---

## 为什么骰子要过工具

- `crypto.randomInt` 是加密级随机，且做了拒绝采样，没有取模偏差。
- 每次掷骰写入 `saves/rolls.jsonl`：时间、表达式、优势/劣势、每颗骰子、总结果、用途。
- 玩家可以随时查日志，确认 DM 没有暗改。
- 支持：`1d20+5`、`2d6+3`、`4d6dl1`、`1d8+1d6+3`、`--adv/--dis`、`--count N`、`--json`。

```powershell
node tools/dice.mjs "1d20+5" --reason "开锁"
node tools/dice.mjs "2d6+3" --reason "长剑伤害"
node tools/dice.mjs "1d20+3" --adv --reason "优势攻击"
```

---

## 存档与回滚

- 所有状态都在 `saves/`，不是“聊天记忆”。
- 每场结束让 agent 运行 `node tools/save.mjs backup "end of session N"`。
- 回滚：把备份目录里的 `campaign.json` 和 `characters/` 复制回 `saves/`。

```powershell
Get-ChildItem saves/backups | Sort-Object Name -Descending | Select-Object -First 5
Copy-Item saves/backups/<时间戳>/campaign.json saves/campaign.json -Force
Copy-Item saves/backups/<时间戳>/characters/* saves/characters/ -Force
node tools/save.mjs validate
```

`tools/save.mjs` 使用临时文件 + 原子重命名写入，正常使用时不会写坏 JSON。

---

## 当前战役（无剧透）

**《奥兰村的蛇神》The Reptile God of Orlane**

奥兰村是石桥镇以东两天的农业村庄，坐落在格罗姆芬沼泽边缘。三周内七个人失踪：货郎、帮工、裁缝、磨坊主的儿子、一对母女、法师的学徒。村长说“是狼群”，但村民不信。夜里，沼泽深处有绿光；梅里卡神庙的钟有时会自己响。

凯尔和 Lyra 带着 Sister Elsbeth 的信来到村里，Rilla 带路，Bram 在村口接应——他的妹妹和侄女也在失踪者名单上。

- 适合：4 名角色（凯尔 + Lyra + Rilla + Bram）
- 起始等级：1，里程碑升级
- 风格：村庄调查、邪教阴谋、沼泽地城、经典低等级沙盒
- 原型：N1 *Against the Cult of the Reptile God* 的 5e 原创改编
- 预计：4–6 次 session

旧战役《沼泽钟声》已归档在 `saves/archive/bell-in-the-marsh/`，角色卡（凯尔、Rilla）带到了新战役。

想换冒险？在 `dm/` 里新建一个 `adventure-xxx.md`，更新 `saves/campaign.json` 的 `campaign.name` / `session` / `world`，并在 `AGENTS.md` 第 13 节改指针即可。规则和工具不用动。

---

## 常见问题

**Q：能多人吗？**  
可以。两种方式：

1. **真人同桌**：每个玩家建一张角色卡（`char new`），把 id 加进 `party`，战斗时分别掷先攻。
2. **subagent 玩家**：1 名人类 + 1–3 个 AI 玩家。玩家 subagent 用 `opencode/glm-5.3-flash-free`，DM 用 `deepseek/deepseek-flash`；每个玩家一个 session，只拿紧凑角色卡 + brief + 场景 packet，不读 `dm/`、不掷骰、不写存档。协议和 spawn 模板在 `players/README.md`。

当前队伍：Kael（人类玩家）+ Lyra（subagent 牧师）+ Rilla（DM 斥候）+ Bram（DM 民兵）。

**Q：能让别的 agent 接手吗？**  
可以。把整个文件夹复制/移动到新位置，让新 agent 读 `AGENTS.md` 即可。命令都是相对路径，不绑定机器（需要 Node.js）。

**Q：同一个角色能出现在不同剧本/战役里吗？**  
能。角色卡是独立的 JSON，和冒险模块解耦：

```powershell
node tools/save.mjs char export kael
# 在另一个战役/项目里：
node tools/save.mjs char import path/to/kael.json kael
```

导入时会自动加入当前 `party`。等级、装备、HP、法术位都会带过去；如果新剧本起始等级不同，用 `char set kael level N` 和对应 HP/法术位调整。

**Q：玩家能读 `dm/orlane-secrets.md` 吗？**  
技术上能，但那是剧透。想保留惊喜就别读。`dm/adventure.md` 和 `dm/orlane.md` 是给玩家看的框架，可以读；`dm/orlane-dungeon.md` 也是剧透。

**Q：骰子结果能改吗？**  
`rolls.jsonl` 是纯文本，技术上能改，但那就失去意义了。DM 协议明确禁止 fudge；玩家也可以对照日志。

**Q：想加魔法物品/自定义规则？**  
写进 `rules/04-equipment.md` 或新开 `rules/09-houserules.md`，并在 `AGENTS.md` 里加一行指针。角色卡用 `char set` 更新。

**Q：存档坏了？**  
`node tools/save.mjs validate` 会指出问题；从 `saves/backups/` 恢复最近一份。

**Q：怎么重置整个战役？**  
先备份，再删 `saves/campaign.json`、`saves/characters/*.json`、`sessions/*.md`，运行 `node tools/save.mjs init`。或者直接复制一份项目文件夹开新档。

---

## 设计原则

1. **文件是真相**：聊天会丢，JSON 不会。
2. **随机性可审计**：每个骰子都有记录。
3. **agent 可移植**：协议、规则、工具、存档自包含。
4. **玩家有选择**：DM 准备情境，不写死剧情。
5. **失败有后果**：不 fudge，但危险有预兆。

祝你玩得开心。记住：别让蛇神醒来。
