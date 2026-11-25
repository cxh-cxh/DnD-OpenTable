// Slice: DM_TOOLS 索引，按域顺序拼接 DM 工具 schema；dmToolsFor 仅在生存资源开启时注入相关字段. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const DM_TOOLS = [...DM_TOOLS_CORE, ...DM_TOOLS_SOCIAL, ...DM_TOOLS_TRAVEL, ...DM_TOOLS_CAMPAIGN, ...DM_TOOLS_SCENE, ...DM_TOOLS_WORLD];

  const SURVIVAL_DM_TOOL = {
    type: 'function',
    function: {
      name: 'survival',
      description: '管理角色的饱腹/精力。衰减已由系统按游戏时间结算；这里只处理进食、休息、药水等补充和速率覆盖。action: list / adjust / set / rate。低值惩罚仍由 DM 用 character 工具施加。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list', 'adjust', 'set', 'rate'] },
          character_id: { type: 'string', description: '角色 id；list 省略时列当前线' },
          satiety: { type: 'integer', minimum: -100, maximum: 100, description: 'adjust 为增量，set 为绝对值' },
          energy: { type: 'integer', minimum: -100, maximum: 100, description: 'adjust 为增量，set 为绝对值' },
          satiety_rate: { type: 'number', minimum: 0, maximum: 24, description: '每游戏小时扣减；默认 2' },
          energy_rate: { type: 'number', minimum: 0, maximum: 24, description: '每游戏小时扣减；默认 2' },
          note: { type: 'string', description: '世界内原因；可选' }
        },
        required: ['action']
      }
    }
  };

  function dmToolsFor(game) {
    if (!survivalEnabled(game)) return DM_TOOLS;
    const tools = deepClone(DM_TOOLS);
    const tool = (name) => tools.find((entry) => entry.function.name === name);
    const addProps = (name, props) => {
      const target = tool(name);
      if (target) Object.assign(target.function.parameters.properties, props);
    };
    const rest = {
      type: 'string',
      enum: ['short', 'long'],
      description: 'short=短休；long=长休/睡眠。省略时只推进时间'
    };
    const recovery = (label) => ({
      type: 'integer',
      minimum: 0,
      maximum: 100,
      description: `${label}补充量；省略时按 rest 默认值`
    });
    addProps('tick', { rest, satiety_recovery: recovery('饱腹'), energy_recovery: recovery('精力') });
    addProps('thread', { rest, satiety_recovery: recovery('饱腹'), energy_recovery: recovery('精力') });
    addProps('inventory', {
      satiety: { type: 'integer', minimum: 0, maximum: 100, description: '消耗 1 件补充的饱腹' },
      energy: { type: 'integer', minimum: 0, maximum: 100, description: '消耗 1 件补充的精力' }
    });
    addProps('request_time_skip', {
      survival: {
        type: 'array',
        description: '整段跳跃的净补充；只写预计吃饭/睡觉补回的量',
        items: {
          type: 'object',
          properties: {
            character_id: { type: 'string' },
            satiety: { type: 'integer', minimum: 0, maximum: 100 },
            energy: { type: 'integer', minimum: 0, maximum: 100 }
          },
          required: ['character_id']
        }
      }
    });
    tools.push(deepClone(SURVIVAL_DM_TOOL));
    return tools;
  }
