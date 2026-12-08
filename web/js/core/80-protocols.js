// Slice: DM/文本/世界 DM 协议与工具目录. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  const DM_PROTOCOL = DEFAULT_RULESET.prompts?.dm || '';

  const TEXT_TOOL_PROTOCOL = `# 文本工具协议（重要）

你的 API 当前没有原生工具调用。当你需要工具时，**只输出一个 \`\`\`dnd-tool\` 代码块**，里面是 JSON：

\`\`\`dnd-tool
{"tool":"roll_check","args":{"character_id":"torvald","skill":"stealth","dc":15,"reason":"Torvald 的隐匿检定"}}
\`\`\`

- 一次可以输出多个：{"tools":[{"tool":"...","args":{...}}, ...]}。
- 工具块里不要写叙述。系统执行后会把结果发回给你，你再继续。
- 不需要工具时，正常用中文叙述，不要输出工具块。
- 工具名、参数必须严格来自下面的目录；不要发明工具。`;

  function textToolCatalog(tools) {
    return (tools || DM_TOOLS).map((t) => {
      const f = t.function;
      const props = f.parameters?.properties || {};
      const params = Object.entries(props).map(([k, v]) => `${k}${v.type ? `:${v.type}` : ''}${v.enum ? `(${v.enum.join('|')})` : ''}`).join(', ');
      return `- ${f.name}(${params}) — ${f.description}`;
    }).join('\n');
  }

  function worldToolCatalog() {
    return WORLD_TOOLS.map((t) => {
      const f = t.function;
      const props = f.parameters?.properties || {};
      const params = Object.entries(props).map(([k, v]) => `${k}${v.type ? `:${v.type}` : ''}${v.enum ? `(${v.enum.join('|')})` : ''}`).join(', ');
      return `- ${f.name}(${params}) — ${f.description}`;
    }).join('\n');
  }
