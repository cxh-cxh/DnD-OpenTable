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
        description: '在当前线的聊天中立即发送一条给玩家看的 DM 叙述。用于检定结果之后、AI 玩家反应之前，先交代所有人都能感知到的直接后果（声音、光、震动、气味、NPC 动作）。玩家移动到新地点时，也先用它写清到达后的地点、光线、声音、气味、在场者和第一眼威胁，再 call_player / ask_party；不要用 AI 的 SAY/DO 代替到达叙述。它不是最终总结，不会结束回合；之后仍要 call_player / ask_party 和最终叙述。不要写 AI 玩家的决定、台词或内心；普通连续叙述不要拆成多条。',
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
        name: 'call_player',
        description: '询问一名 AI 玩家角色如何行动。scene 必须只包含该角色能感知到的信息；不要在这里泄露秘密、其他地点的过程或 DM 解释。scene 不能只写一句“你看到 X，怎么办？”：至少写清当前时间/地点、该角色看到/听到/闻到的具体细节、已知关键事实、自身状态/资源、眼前风险与选择；计划会议、分析或复杂抉择要明确要求角色给出 2–5 句计划（目标、步骤、风险/退路），并在 INTENT 里写下一步。scene 可以给角色留出情绪反应空间；允许角色开玩笑、抱怨、紧张、按性格顶嘴或拒绝，不要把 AI 压成纯战术分析。不要替 AI 玩家写 SAY/DO。人类玩家或 DM 同伴不需要调用。突发危险、新威胁、可交涉对象、关键物品或 NPC 直接对这名角色说话时，应主动调用，不要只在叙述里替他决定“没出声/跟着走”。如果这是玩家刚到达的新场景或刚出现的新对象，先用 `narrate` 写清到达与眼前情况，再调用本工具；不要让 AI 的 SAY/DO 成为玩家在新场景看到的第一条内容。汇合后，该角色不会自动知道主线历史；只有玩家在主线里明确告诉/展示的信息，才能写进 scene 或它的 memory，不能用“某某告诉了你”补全未发生的对话。',
        parameters: {
          type: 'object',
          properties: {
            character_id: { type: 'string', description: 'AI 玩家角色 id' },
            scene: { type: 'string', description: '该角色看到/听到/知道的场景，以及轮到他行动' },
            private: { type: 'boolean', description: '是否为私密场景；私密内容在桌面上默认折叠' }
          },
          required: ['character_id', 'scene']
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'ask_party',
        description: '同时向当前线的一名或多名 AI 玩家提问，用于队伍表决、同时声明行动或聚光灯。mode=decision 时给出问题/选项，AI 只选一个并给一句理由；declare 时每名 AI 同时声明 SAY/DO/INTENT；spotlight 只问第一个角色，其余人只能反应。scene 只能包含这些角色能感知的信息，不要泄露秘密或其他地点。scene 要写清时间/地点、可感知细节、已知事实、角色状态/资源和眼前选择；计划会议/复杂抉择要明确要求 2–5 句计划（目标、步骤、风险/退路），不要只问一句态度。突发危险或需要多人同时反应时，应主动调用，不要替 AI 玩家决定。如果这是玩家刚到达的新场景，先用 `narrate` 写清到达与眼前情况，再调用本工具。',
        parameters: {
          type: 'object',
          properties: {
            mode: { type: 'string', enum: ['decision', 'declare', 'spotlight'], description: '提问模式；默认 declare' },
            character_ids: { type: 'array', items: { type: 'string' }, description: '要询问的 AI 角色 id；省略时询问当前线所有启用的 AI' },
            scene: { type: 'string', description: '所有被询问者共同感知到的场景' },
            question: { type: 'string', description: 'decision 模式下要表决的问题' },
            options: { type: 'array', items: { type: 'string' }, description: 'decision 模式的选项，最多 8 个' },
            private: { type: 'boolean', description: '是否为私密场景' }
          },
          required: ['mode']
        }
      }
    },
  ];
