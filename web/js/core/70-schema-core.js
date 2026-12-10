// Slice: DM_TOOLS_CORE 工具 schema（掷骰、状态读写、时间推进与会话备份）. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const DM_TOOLS_CORE = [
    {
      type: 'function',
      function: {
        name: 'roll_dice',
        description: '掷原始骰。用于伤害、先攻、攻击、随机表、天气、NPC 反应等；规则检定（技能/属性/豁免/对抗）优先用 roll_check。支持 1d20+5、2d6+3、1d8+1d6+3、4d6dl1；优势/劣势只能用于单个 d20。公开掷骰会写入审计日志并显示给玩家；玩家不可感知的幕后判定必须用 secret: true，只把结果给你。掷骰属于当前线；角色离场后先用 thread split/move 分线，不能把支线检定掷在主线。不要心算或编造骰子。远程武器攻击/投掷必须在攻击骰上带 character_id 和 consume_ammo:true；系统会先扣一件弹药/投掷物，不足时拒绝。',
        parameters: {
          type: 'object',
          properties: {
            expression: { type: 'string', description: '骰子表达式，例如 1d20+5、2d6+3、4d6dl1' },
            reason: { type: 'string', description: '这次掷骰的用途，例如 "Torvald 的长剑伤害" 或 "先攻"' },
            dc: { type: 'integer', minimum: 1, maximum: 40, description: '可选 DC；系统会显示成功/失败，未传时从 reason 中解析 DC。与 check_id / dc_tier 互斥。' },
            check_id: { type: 'string', description: '当前 session 的 keyChecks 中某个关键检定的 id（形如 s1-insight）；系统取其 DC 并附带 DM 可见的成功/失败提示。只预设 DC，不硬结算后果。与 dc / dc_tier 互斥；无 sessionPlan 时拒绝。' },
            dc_tier: { type: 'string', enum: ['very_easy', 'easy', 'medium', 'hard', 'very_hard'], description: '当前 session 的 fallback.dc 档位；系统取其 DC。与 dc / check_id 互斥；无 sessionPlan 时拒绝。' },
            secret: { type: 'boolean', description: '幕后判定：只记录骰子和结果给你，不显示在玩家聊天。用于人数、随机表、隐藏 NPC 反应、埋伏、暗门、天气、幕后事件等玩家不可感知的随机性。' },
            mode: { type: 'string', enum: ['normal', 'advantage', 'disadvantage'], description: '优势/劣势；默认 normal' },
            count: { type: 'integer', minimum: 1, maximum: 20, description: '重复次数，默认 1；多只怪物先攻可用' },
            character_id: { type: 'string', description: '远程攻击/投掷的发起者角色 id；consume_ammo 时必填' },
            consume_ammo: { type: 'boolean', description: '远程武器攻击或投掷时设为 true；系统会在掷骰前消耗一件弹药/投掷物，没有或不足时拒绝。伤害骰不要重复设置。' },
            ammo_item_id: { type: 'string', description: '可选：指定要消耗的弹药/投掷物 id；省略时自动找第一件 ammunition 物品。投掷整件武器时指向该武器。' }
          },
          required: ['expression', 'reason']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'roll_check',
        description: '进行规则检定。按当前规则包计算骰型、加值和成功等级：d20 规则用属性/技能/豁免加值与 DC；d100 规则用技能/属性目标值做 roll-under。优先用它处理技能、属性、豁免和对抗检定；roll_dice 只用于伤害、随机表和原始骰。dc、dc_tier、check_id 三选一；skill 会使用对应属性，save 使用豁免，attribute 是裸属性检定。失败后果仍由 DM 在叙述中兑现。',
        parameters: {
          type: 'object',
          properties: {
            reason: { type: 'string', description: '检定用途，例如 "Torvald 的隐匿检定"' },
            character_id: { type: 'string', description: '参与检定的角色 id；需要角色加值时必填' },
            attribute: { type: 'string', description: '裸属性检定，例如 str/dex/int' },
            skill: { type: 'string', description: '技能检定，例如 athletics/perception' },
            save: { type: 'string', description: '豁免检定，例如 dex/wis' },
            dc: { type: 'integer', minimum: 1, maximum: 200, description: '显式难度值；与 dc_tier / check_id 互斥' },
            dc_tier: { type: 'string', enum: ['very_easy', 'easy', 'medium', 'hard', 'very_hard'], description: '当前 session 的 fallback DC 档位；与 dc / check_id 互斥' },
            check_id: { type: 'string', description: '当前 session 的 keyChecks id；与 dc / dc_tier 互斥' },
            difficulty: { type: 'string', description: '规则包定义的难度档位，例如 d100 规则的 regular/hard/extreme；d20 规则也可用 very_easy…very_hard' },
            target: { type: 'number', description: 'd100 roll-under 的目标值；省略时从角色技能/属性读取' },
            mode: { type: 'string', enum: ['normal', 'advantage', 'disadvantage'], description: '优势/劣势；默认 normal' },
            secret: { type: 'boolean', description: '幕后检定：只记录结果给你，不显示在玩家聊天' }
          },
          required: ['reason']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'get_state',
        description: '读取战役状态。省略 path 时返回世界、任务、NPC、时钟、flags 的完整快照。路径用点号，例如 world.currentLocation、flags.cultExposed。',
        parameters: {
          type: 'object',
          properties: { path: { type: 'string', description: '可选的点号路径' } }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'set_state',
        description: '写入战役状态。所有持久变化必须用工具写入，不要只靠聊天记忆。角色 HP/法术位请用 character 工具；这里用于 flags、clocks、world.currentLocation 等。world 的 day/minute/beat/weather 由 tick 和 DM2 维护，不能直接写。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: '点号路径，例如 world.currentLocation 或 flags.cultExposed' },
            value: { description: '新值，可以是字符串、数字、布尔、对象或数组' }
          },
          required: ['path', 'value']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'log_event',
        description: '写一条结构化世界日志，同时写入当前 session 日志。每个关键 beat、战斗结束、场景切换、玩家重大决定后使用；摘要 1–3 句，不要复制整段叙述。',
        parameters: {
          type: 'object',
          properties: {
            text: { type: 'string', description: '1–3 句摘要，包含结果和玩家发现' },
            kind: { type: 'string', enum: ['scene', 'decision', 'combat', 'travel', 'npc', 'discovery', 'world', 'other'] },
            actors: { type: 'array', items: { type: 'string' }, description: '涉及的角色 id' },
            tags: { type: 'array', items: { type: 'string' }, description: '关键词，便于世界引擎检索' },
            secret: { type: 'boolean', description: '是否是玩家尚未发现的秘密' }
          },
          required: ['text']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'tick',
        description: '推进当前线时钟。用于场景内几分钟到几小时的时间流逝；会自动更新 day/minute、beat，并在跨日或达到阈值时安排世界回合。主线超过 24 小时的跳跃必须得到玩家同意后改用 request_time_skip。支线落后时可以在一次 tick 内追到主线前沿（主线 wait 时取 wait.until）；到达前沿后，单次最多推进 60 分钟，并且最多领先前沿 60 分钟；更长的休息/阅读/赶路用 thread wait，不要连续 tick。',
        parameters: {
          type: 'object',
          properties: {
            advance_minutes: { type: 'integer', minimum: 1, description: '向前推进多少分钟' },
            to_day: { type: 'integer', minimum: 1, description: '推进到第几天；可与 to_minute 搭配' },
            to_minute: { type: 'integer', minimum: 0, maximum: 1439, description: '推进到当天第几分钟（0–1439）' },
            in_world_date: { type: 'string', description: '可选：同步更新世界日期显示文本' },
            reason: { type: 'string', description: '为什么时间流逝，例如“搜索房间”“短休”' },
            summary: { type: 'string', description: '写入世界日志的 1 句摘要' }
          },
          required: ['reason']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'request_time_skip',
        description: '请求世界引擎处理 24 小时以上的长时间跳跃，仅限主线。必须先由玩家明确提出并同意；你不能自行决定。DM2 会批准、修改或拒绝，并返回可见结果。支线的长休/阅读/赶路用 thread wait，不要用 request_time_skip。',
        parameters: {
          type: 'object',
          properties: {
            to_day: { type: 'integer', minimum: 1, description: '跳跃结束于第几天' },
            to_minute: { type: 'integer', minimum: 0, maximum: 1439, description: '跳跃结束于当天第几分钟' },
            reason: { type: 'string', description: '玩家为什么要跳跃这段时间' },
            activities: {
              type: 'array',
              description: '各角色在这段时间的安排',
              items: {
                type: 'object',
                properties: {
                  character_id: { type: 'string' },
                  activity: { type: 'string' }
                },
                required: ['character_id', 'activity']
              }
            },
            conditions: { type: 'array', items: { type: 'string' }, description: '需要世界引擎注意的条件，例如补给、毒发、被通缉' }
          },
          required: ['to_day', 'to_minute', 'reason']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'new_session',
        description: '兼容别名：与 advance_session 相同，推进到剧本的下一个预设 session；传入的标题会被忽略。旧剧本无 sessionPlan 时拒绝。',
        parameters: {
          type: 'object',
          properties: { title: { type: 'string', description: '已忽略（兼容旧调用）' } }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'advance_session',
        description: '推进到剧本的下一个预设 session：归档当前 session（写入 summary 与本 session 每人累计 XP），并切换到下一个节点，返回新 session 的紧凑卡片。只能在 resolved/closed 边界调用（任何线还有 declare/review round 时拒绝）；不能自定义标题或跳过节点；旧剧本无 sessionPlan 时拒绝。',
        parameters: {
          type: 'object',
          properties: {
            summary: { type: 'string', description: '本 session 发生了什么（可选，归档用）' },
            note: { type: 'string', description: '可选备注' }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'backup',
        description: '创建当前战役、角色、骰子日志和对话的快照。session 结束或重大分支前使用。',
        parameters: {
          type: 'object',
          properties: { label: { type: 'string', description: '备份标签' } }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'encyclopedia',
        description: '为战役百科添加、检索或修订公开世界观词条（地点、组织、宗教、习俗、历史、人物、事件、物品）。只写玩家可公开知道的静态知识；可写公开传闻和可见异常，但不揭示秘密、幕后原因、真凶或未发现线索；不记“剑/面包”这类常识。条目说明写 3–5 句、约 100–200 字，第三人称，按类别写公开稳定知识（地点可含位置、自然、历史、人文）；人物和组织条目最多 3 句；只写资料明确给出的信息，不写推测性的内心想法或内部议程；资料不足时可以补充安全的公开背景细节，但不得与 worldSeed/世界文件冲突，不编造关键事实。add 按概念名和别名去重，重复时返回已有条目；内容变化用 update。',
        parameters: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['add', 'search', 'update'] },
            term: { type: 'string', description: '概念名；search 时作为关键词，省略表示列出最近词条' },
            category: { type: 'string', enum: ENCYCLOPEDIA_CATEGORIES, description: '类别；省略按“其他”' },
            description: { type: 'string', description: '3–5 句、约 100–200 字第三人称书面、解释性说明；按类别补充稳定背景；人物和组织条目最多 3 句；只写资料明确给出的信息；资料不足时可补充安全的公开背景细节，不编造关键事实，不与 worldSeed/世界文件冲突；add 必填，update 可选' },
            aliases: { type: 'array', items: { type: 'string' }, description: '别名/旧称，最多 6 个；用于去重和检索；update 时替换现有别名' }
          },
          required: ['action']
        }
      }
    },
  ];
