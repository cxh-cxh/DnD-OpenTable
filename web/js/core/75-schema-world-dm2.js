// Slice: WORLD_TOOLS 工具 schema. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const WORLD_TOOLS = [
    {
      type: 'function',
      function: {
        name: 'world_snapshot',
        description: '读取当前世界快照：时间、天气、NPC、时钟、flags、世界简报和最近日志。',
        parameters: {
          type: 'object',
          properties: {
            include_log: { type: 'boolean', description: '是否附带最近 20 条世界日志' }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'read_world_log',
        description: '读取世界日志。默认从上次世界回合之后开始；用于保持连续性和发现未结算的后果。',
        parameters: {
          type: 'object',
          properties: {
            since_seq: { type: 'integer', minimum: 0 },
            limit: { type: 'integer', minimum: 1, maximum: 200 }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'advance_time',
        description: '把世界时钟向前推进。只能向前；用于长时间跳跃的中间结算或世界回合内的必要时间流逝。',
        parameters: {
          type: 'object',
          properties: {
            to_day: { type: 'integer', minimum: 1 },
            to_minute: { type: 'integer', minimum: 0, maximum: 1439 },
            advance_minutes: { type: 'integer', minimum: 1 },
            in_world_date: { type: 'string', description: '可选：更新世界日期显示文本' },
            reason: { type: 'string' }
          },
          required: ['reason']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'time_skip_result',
        description: '结算一次长时间跳跃请求。必须对每个 pending 请求调用一次；批准/修改时把时钟推进到实际结束时间，拒绝时不要改时间。',
        parameters: {
          type: 'object',
          properties: {
            time_skip_id: { type: 'string' },
            status: { type: 'string', enum: ['approved', 'modified', 'rejected'] },
            actual_day: { type: 'integer', minimum: 1 },
            actual_minute: { type: 'integer', minimum: 0, maximum: 1439 },
            interrupted_day: { type: 'integer', minimum: 1 },
            interrupted_minute: { type: 'integer', minimum: 0, maximum: 1439 },
            in_world_date: { type: 'string', description: '可选：更新世界日期显示文本' },
            summary: { type: 'string', description: '给 DM1 的可见结果摘要' },
            reason: { type: 'string', description: '拒绝或修改的世界内理由' }
          },
          required: ['time_skip_id', 'status', 'summary']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'set_weather',
        description: '更新全局天气。天气会作用于所有地点；不要让局部场景覆盖全局天气。',
        parameters: {
          type: 'object',
          properties: {
            weather: { type: 'string', description: '例如 clear / rain / storm / snow / fog / heatwave' },
            note: { type: 'string', description: '世界日志摘要，可选' }
          },
          required: ['weather']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'npc_update',
        description: '更新 NPC 的远行动、位置、议程或状态。NPC 正在场景中（inScene=true）时，不能改 location/status；只能更新 agenda/notes。',
        parameters: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            location: { type: 'string' },
            attitude: { type: 'string' },
            status: { type: 'string' },
            agenda: { type: 'string', description: 'NPC 当前目标或下一步行动' },
            next_action_at: { type: 'string', description: '下次行动的粗略时间，例如“第 5 天傍晚”' },
            notes: { type: 'string' }
          },
          required: ['id']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'clock_update',
        description: '更新剧本已定义的全局时钟；不能新建、移动或删除 clock，只改 value/max/label。value 必须在 0..max 之间，并且只在剧本写明的时间阈值、整波袭击、重大失败或玩家主动选择时推进。',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            value: { type: 'integer', minimum: 0 },
            max: { type: 'integer', minimum: 1 },
            label: { type: 'string' }
          },
          required: ['name', 'value']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'flag_update',
        description: '写入世界级 flag。只能写单个 key；不要覆盖整个 flags 对象。',
        parameters: {
          type: 'object',
          properties: {
            key: { type: 'string' },
            value: { description: '字符串、数字、布尔或对象' }
          },
          required: ['key', 'value']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_event',
        description: '创建世界事件。事件是 DM1 可用的世界内信号，不代表玩家一定知道；scope 决定它在哪里可见。',
        parameters: {
          type: 'object',
          properties: {
            text: { type: 'string' },
            scope: { type: 'string', enum: ['global', 'region', 'location'] },
            location: { type: 'string' },
            region: { type: 'string' },
            importance: { type: 'integer', minimum: 1, maximum: 5 },
            expires_in_days: { type: 'integer', minimum: 1, description: '多少天后过期；省略则长期有效' }
          },
          required: ['text']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_brief',
        description: '写给 DM1 的世界简报：2–4 句，只说明自上次世界回合以来已经发生的变化、已到期的后果和玩家可能感知到的迹象；没有变化就写安静简报。不要写玩家对话，不要建议 DM1/玩家下一步做什么，不要制造新钩子。',
        parameters: {
          type: 'object',
          properties: { text: { type: 'string' } },
          required: ['text']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'roll_dice',
        description: '为世界层的不确定结果掷骰（天气、NPC 反应、随机事件）。结果只进入审计日志，不直接显示给玩家。',
        parameters: {
          type: 'object',
          properties: {
            expression: { type: 'string' },
            reason: { type: 'string' },
            mode: { type: 'string', enum: ['normal', 'advantage', 'disadvantage'] }
          },
          required: ['expression', 'reason']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'read_content',
        description: '读取规则、冒险、地城 key、NPC、随机表等内容文件。内容索引见 system prompt。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            line_start: { type: 'integer', minimum: 1 },
            line_end: { type: 'integer', minimum: 1 }
          },
          required: ['path']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'search_content',
        description: '在内容库中搜索关键词，用于核对世界设定。',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string' },
            limit: { type: 'integer', minimum: 1, maximum: 20 }
          },
          required: ['query']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'list_content',
        description: '列出内容文件。',
        parameters: {
          type: 'object',
          properties: { prefix: { type: 'string' } }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_index',
        description: '列出 World 文件索引；只返回路径、标题、摘要。',
        parameters: {
          type: 'object',
          properties: { prefix: { type: 'string' }, kind: { type: 'string', enum: WORLD_KINDS }, limit: { type: 'integer', minimum: 1, maximum: 200 } }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_lookup',
        description: '按名字/别名查找 World 文件，返回最多 5 个候选。',
        parameters: {
          type: 'object',
          properties: { name: { type: 'string' }, kind: { type: 'string', enum: WORLD_KINDS } },
          required: ['name']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_read',
        description: '读取 World 文件；默认 summary，可用 full 或行范围。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            mode: { type: 'string', enum: ['summary', 'outline', 'full'] },
            line_start: { type: 'integer', minimum: 1 },
            line_count: { type: 'integer', minimum: 1, maximum: MAX_WORLD_READ_LINES }
          },
          required: ['path']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_search',
        description: '在 World 文件中搜索关键词。',
        parameters: {
          type: 'object',
          properties: { query: { type: 'string' }, prefix: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 20 } },
          required: ['query']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_write',
        description: '创建/更新世界文件。DM2 只能写 event/brief/npc/location/faction/lore/book；更新必须带 base_rev。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            kind: { type: 'string', enum: WORLD_KINDS },
            title: { type: 'string' },
            summary: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
            aliases: { type: 'array', items: { type: 'string' } },
            body: { type: 'string' },
            meta: { type: 'object' },
            base_rev: { type: 'integer', minimum: 1 },
            mode: { type: 'string', enum: ['patch', 'replace'] }
          },
          required: ['path']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_append',
        description: '向已有世界文件追加正文。',
        parameters: {
          type: 'object',
          properties: { path: { type: 'string' }, text: { type: 'string' }, summary: { type: 'string' }, base_rev: { type: 'integer', minimum: 1 } },
          required: ['path', 'text']
        }
      }
    }
  ];
