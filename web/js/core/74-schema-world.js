// Slice: DM_TOOLS_WORLD 工具 schema（World FS 文件索引、读取、写入与归档）. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const DM_TOOLS_WORLD = [
    {
      type: 'function',
      function: {
        name: 'world_index',
        description: '列出 World 文件索引。可按目录或类型过滤；返回路径、标题、摘要，不返回正文。',
        parameters: {
          type: 'object',
          properties: {
            prefix: { type: 'string', description: '路径前缀，例如 world/npcs' },
            kind: { type: 'string', enum: WORLD_KINDS },
            include_archived: { type: 'boolean' },
            limit: { type: 'integer', minimum: 1, maximum: 200 }
          }
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_lookup',
        description: '按名字或别名查找 World 文件，返回最多 5 个候选。玩家提到具体 NPC、地点、物品或组织时先用它。',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            kind: { type: 'string', enum: WORLD_KINDS }
          },
          required: ['name']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_read',
        description: '读取 World 文件。默认 summary；需要细节用 full 或行范围，不要一次读整份长文。',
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
        description: '在 World 文件中搜索关键词，返回路径和最多 3 个片段；适合不知道具体文件名时。',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string' },
            prefix: { type: 'string' },
            limit: { type: 'integer', minimum: 1, maximum: 20 }
          },
          required: ['query']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_write',
        description: '创建或更新 World 文件。默认 patch；更新已有文件必须传 base_rev。不要用它改 NPC 的态度/位置/HP 等机械状态。',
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
            mode: { type: 'string', enum: ['patch', 'replace'] },
            scope: { type: 'string', enum: WORLD_SCOPES },
            thread_id: { type: 'string' },
            visibility: { type: 'string', enum: WORLD_VISIBILITIES },
            secret: { type: 'boolean' }
          },
          required: ['path']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_append',
        description: '向已有 World 文件追加正文；不会创建新文件。事件和补充信息优先追加，保留旧内容。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            text: { type: 'string' },
            summary: { type: 'string' },
            base_rev: { type: 'integer', minimum: 1 }
          },
          required: ['path', 'text']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_archive',
        description: '归档 World 文件，不物理删除；归档后默认不进入索引和 working set。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            base_rev: { type: 'integer', minimum: 1 },
            reason: { type: 'string' }
          },
          required: ['path']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_restore',
        description: '恢复已归档的 World 文件。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            base_rev: { type: 'integer', minimum: 1 }
          },
          required: ['path']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_pin',
        description: '把 World 文件加入当前线 working set。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            thread_id: { type: 'string' }
          },
          required: ['path']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'world_unpin',
        description: '取消 World 文件的 working set pin。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            thread_id: { type: 'string' }
          },
          required: ['path']
        }
      }
    }
  ];
