// Slice: DM_TOOLS_SCENE 工具 schema（内容检索、场景、讲义、叙述与 AI 征询）. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const DM_TOOLS_SCENE = [
    {
      type: 'function',
      function: {
        name: 'read_content',
        description: '读取规则、冒险、地城 key、NPC、随机表、玩家规则等内容文件。先用 list_content/content 索引查路径。剧透文件只供你裁决，不要直接展示给玩家。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: '内容路径，例如 dm/orlane-secrets.md' },
            line_start: { type: 'integer', description: '从第几行开始，默认 1' },
            line_count: { type: 'integer', description: '读取多少行，默认 4000' }
          },
          required: ['path']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'search_content',
        description: '在全部规则与冒险文本中搜索关键词，返回文件路径、行号和上下文。适合快速查规则、NPC、地点。',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: '关键词或短语' },
            max_results: { type: 'integer', description: '最多返回几个文件，默认 8' }
          },
          required: ['query']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'list_content',
        description: '列出内容文件；可用 prefix 过滤，例如 dm、rules、players。',
        parameters: {
          type: 'object',
          properties: { prefix: { type: 'string', description: '可选目录前缀' } }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'set_scene',
        description: '更新当前线的场景地点、区域和世界日期标签。角色移动或换地点时必须先调用，保持线程地点准确；线程地点是判断是否汇合的依据。时间推进和天气由 tick / DM2 维护，不要在这里改。',
        parameters: {
          type: 'object',
          properties: {
            location: { type: 'string' },
            region: { type: 'string' },
            in_world_date: { type: 'string', description: '世界日期显示文本，例如“第 12 天”或“春分”' }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'show_handout',
        description: '向玩家展示一张手札/信件/地图说明卡片，正文用 Markdown。适合信件、日记、告示、线索。',
        parameters: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            markdown: { type: 'string' }
          },
          required: ['title', 'markdown']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'narrate',
        description: '在当前线的聊天中立即发送一条给玩家看的 DM 叙述。用于检定结果之后、AI 玩家反应之前，先交代所有人都能感知到的直接后果（声音、光、震动、气味、NPC 动作）。玩家移动到新地点时，也先用它写清到达后的地点、光线、声音、气味、在场者和第一眼威胁，再 `round open`；不要用 AI 的 SAY/DO 代替到达叙述。它不是最终总结，不会结束回合；之后仍要 `round open` 和最终叙述。不要写 AI 玩家的决定、台词或内心；普通连续叙述不要拆成多条。',
        parameters: {
          type: 'object',
          properties: {
            text: { type: 'string', description: '2–4 句可感知结果；只写世界和 NPC，不写 AI 玩家反应' }
          },
          required: ['text']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'round',
        description: '管理当前线的行动轮。action=open：在场景叙述后开启一轮，默认包含当前线所有可行动角色（包括人类玩家），系统会并行收集宣言；本回合结束，等全员确认后系统再叫你审查。以上是探索/旅行轮流程；battle 轮只用 order 开轮，只有当前行动者宣言，系统逐个行动者推进，不进入审查。只有当前被调度到的线能开新轮：如果另一条分线还有未结算的 round，或本线还没轮到，系统会拒绝；被拒绝时直接结束叙述，不要重试。action=status：查看当前轮摘要。action=join：战斗中途有一个当前线上的角色或 NPC 加入；position 决定本回合顺序（first 立即成为当前行动者，next 排在当前行动者之后（默认），last 排在未行动者最后）；resolved 边界加入则排到下一轮最前面。不需要重新 open。action=next：battle 轮中结束当前行动者的回合并推进到下一个；必须带 actor（当前 key），角色需已宣言，NPC/DM 行动者需带 note。action=reference：只在审查回合使用；你读到某人的宣言或桌边话指向另一名角色时，由你决定触发一次定向 re-poll；系统会只重问被指代者。action=conflict：只在审查回合使用；你发现两个行动冲突时，指定需要调整的角色并重开其行动。action=reject：只在审查回合使用；任何人类或 AI 角色提交了 OOC/meta/不可执行的无效行动时，逐个退回该角色并说明原因；一次审查可以退回多个，系统会重问 AI 并让人类重新提交；不要用 resolve 硬结算无效行动。action=warn：只在审查回合使用；行动本身可行但明显危险/愚蠢时，先提醒后果并问玩家是否仍然执行；玩家确认后保留原行动，不要再用 warn 重复警告。action=resolve：审查回合或战斗轮结束时调用；战斗轮固定耗时 2 分钟且必须先到 round_end；根据本轮所有角色的行动决定一个统一的本轮耗时，系统会按这个时长推进本线时钟并进入结算边界；之后系统按最早线调度，只有被调度到的线才能 round open 下一轮。action=close：关闭当前轮。AI 的 TARGET 只是提示，是否 re-poll 由你判断。scene 是完整开场，只写当前线所有参与者能感知的信息；等待、昏迷、死亡、休息中的角色默认不参与。handoff 是 scene 之后的短收束，只补充 scene 没有的新信息，不要复述 scene；问题/行动选项放 question/options，当前线有人类玩家时至少给 2–3 个具体选项，玩家 UI 会在对话里的行动提示卡显示；选项只是建议，不是限制，玩家/AI 可以选择选项之外的行动。scene 和 handoff 会一起发给玩家和 AI。开新事件前先做一次“事件重复自检”：回看最近 2–3 个玩家实际经历的事件，比较玩家要做的决定、对抗方目的、代价/后果；如果高度相似，改写本轮事件或压成过场，不要只换皮。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['open', 'status', 'join', 'next', 'reference', 'conflict', 'reject', 'warn', 'close', 'resolve'], description: 'open 开启；status 查看；join 战斗中途加入一名行动者（position 决定当前轮顺序；resolved 边界排到下一轮最前面）；next 战斗轮推进到下一个行动者；reference 定向 re-poll；conflict 重开冲突方的行动；reject 退回无效行动并重新轮询；warn 提醒危险行动并等待确认；resolve 结算并推进一次时钟；close 在 resolve 后清理，或在 battle 轮中带 reason 直接结束战斗（不推进时间）' },
            scene: { type: 'string', description: 'open：本轮完整开场，会作为 DM 自然语言叙述原样发给玩家和 AI；只写角色能感知的内容，不写 HP/风险清单/系统提示；问题/选项放 question/options。关键发现不要留到 handoff。' },
            handoff: { type: 'string', description: 'open：scene 之后的短收束，1–3 句；只写 scene 没有的新信息、NPC 新动作/台词或时间压力，不要复述 scene。会作为第二条 DM 消息显示，并和 scene 一起发给 AI 玩家。' },
            question: { type: 'string', description: '本轮要回答的问题（可选；当前线有人类玩家时建议写清行动问题，玩家 UI 会显示）' },
            options: { type: 'array', items: { type: 'string' }, description: '行动建议选项（可选，最多 8 个；当前线有人类玩家时建议 2–3 个，玩家 UI 会显示为可点击预填的选项；选项只是建议，玩家/AI 可以选择选项之外的行动）' },
            duration_minutes: { type: 'integer', minimum: 1, maximum: 60, description: 'resolve：本轮实际经过的时钟分钟；结算后当前线时钟精确推进该分钟数，叙事时间跨度必须与它一致。非战斗轮最多 60；旅行轮默认 60。battle 固定 2 分钟。更长的休息/阅读/赶路用 tick 或 thread wait。' },
            travel_minutes: { type: 'integer', minimum: 0, maximum: 120, description: 'resolve：本轮推进的路线参考分钟（默认速度所需时间），不是时钟分钟。0=非旅行场景（遭遇/探索/休息/社交）；=duration_minutes 正常；>duration_minutes 急行（最多 2x）。旅行中必填；departure_to 时可省略，默认等于 duration_minutes。' },
            departure_to: { type: 'string', description: 'resolve：本轮是真正离开聚落/路线起点的出发回合且还没有 journey 时，目的地。系统会在结算前创建 journey，并把本轮 travel_minutes 记为首段进度；不要结算后再 travel start。' },
            departure_route_id: { type: 'string', description: 'departure_to：预置路线 id；省略时用 departure_minutes 作为总路线参考分钟。' },
            departure_minutes: { type: 'integer', minimum: 30, maximum: 43200, description: 'departure_to：没有 route_id 时的总路线参考分钟；有 route_id 时省略，用路线 minutes。' },
            note: { type: 'string', description: 'resolve：结算备注/耗时理由；next：DM/NPC 行动者本轮的行动摘要（必填）' },
            reason: { type: 'string', description: 'close（battle）：结束战斗的原因；系统只记录，不推进时间。' },
            actor: { type: 'string', description: 'next：当前行动者的 key，例如 character:kael 或 npc:goblin；过期 key 会被拒绝' },
            stand_down: { type: 'boolean', description: 'next：当前行动者收起武器进入停手状态；true 设置，false 清除（攻击/施法/准备战斗时清除）。被攻击不会自动清除。' },
            stand_up: { type: 'boolean', description: 'next：当前行动者从 prone/倒地起身；true 时移除该角色/NPC 的 prone/倒地状态。起身的移动力/动作消耗由你按 5e 规则裁决，系统不自动扣移动。' },
            xp_awards: { type: 'array', description: 'resolve：本轮结算时发放的 XP。每个对象只能指定 event_id/kind/quest_id 之一（xp 可覆盖该值），或只给 xp。事件与即兴奖励发给本轮参与者（不含 excluded）；任务按 scope 发放（party=全队，participants=本轮参与者，ids=显式名单）。', items: { type: 'object', properties: {
              event_id: { type: 'string', description: '当前 session 计划中的关键事件 id（每个 session 只能领一次）' },
              kind: { type: 'string', description: 'fallback.xp 中的即兴事件类别，例如 combat_minor' },
              quest_id: { type: 'string', description: '已完成任务的 id 或 rootId（每个根任务只能领一次）' },
              xp: { type: 'integer', description: '覆盖默认 XP 值；允许 0' },
              scope: { type: 'string', enum: ['party', 'participants', 'ids'], description: '任务 XP 领取范围（覆盖任务默认 xpScope）' },
              ids: { type: 'array', items: { type: 'string' }, description: 'scope=ids 时的显式角色 id 名单（必须在队伍内）' },
              note: { type: 'string', description: '发放备注' }
            } } },
            mode: { type: 'string', enum: ['explore', 'battle'], description: '探索/社交或战斗；默认 explore（旅行场景也用 explore）。battle 时用 order 指定先攻顺序。' },
            order: { type: 'array', description: 'open（battle）：先攻顺序，按先攻从高到低排列，只列参与战斗的角色和 NPC。', items: { type: 'object', properties: {
              kind: { type: 'string', enum: ['character', 'npc'], description: '角色或 NPC' },
              id: { type: 'string', description: '角色/NPC 的 id' },
              side: { type: 'string', enum: ['party', 'enemy', 'neutral'], description: '阵营（必填）' },
              initiative: { type: 'integer', description: '先攻值（可选）' }
            }, required: ['kind', 'id', 'side'] } },
            kind: { type: 'string', enum: ['character', 'npc'], description: 'join：中途加入的实体类型，默认 character' },
            id: { type: 'string', description: 'join：角色/NPC 的 id，必须在当前线且可行动' },
            side: { type: 'string', enum: ['party', 'enemy', 'neutral'], description: 'join：阵营' },
            initiative: { type: 'integer', description: 'join：先攻值（可选）' },
            position: { type: 'string', enum: ['first', 'next', 'last'], description: 'join：活动轮中的顺序；first 立即成为当前行动者，next 排在当前行动者之后（默认），last 排在所有未行动者之后；resolved 边界忽略' },
            from: { type: 'string', description: 'reference：发起指向的角色 id' },
            to: { type: 'string', description: 'reference：被指代、需要 re-poll 的角色 id' },
            target: { type: 'string', description: 'conflict/reject/warn：必填，需要调整、退回或警告的角色 id' },
            text: { type: 'string', description: 'reference/conflict/reject/warn：转给被指代者的话、冲突说明、退回原因或危险警告' },
            dm_actions: { type: 'object', description: 'open：可选，DM 队友本轮的可见行动，按角色 id 映射到一句话' },
            source: { type: 'string', description: '可选来源标记，例如 travel-checkpoint' }
          },
          required: ['action']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'ask_players',
        description: '桌边交谈中由你判断玩家在叫谁，并让这些 AI 玩家各自回应。targets 用角色 id；可附一句你要问他们的话。系统只校验在场/可回应，并在本回合结束后逐个调用；不会推进时间、掷骰或结算。玩家让某个 AI 做“下一回合/等会”的计划或命令时也必须用它让该 AI 口头回应；不能以“还没轮到你”代替回答。',
        parameters: {
          type: 'object',
          properties: {
            targets: { type: 'array', items: { type: 'string' }, description: '要回应的角色 id（只限当前线在场、可行动的 AI 玩家；不同分线不能直接交流）' },
            text: { type: 'string', description: '可选：你要问他们的话；省略时使用玩家最近的桌边消息' }
          },
          required: ['targets']
        }
      }
    },
  ];
