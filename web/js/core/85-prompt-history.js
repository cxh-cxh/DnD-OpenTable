// Slice: buildDMHistory. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  function buildDMHistory(game, settings, options) {
    const limit = clamp(intOr(settings?.historyLimit, 40), 4, 200);
    const budget = clamp(intOr(settings?.historyBudgetChars, 30000), 4000, 200000);
    const threadId = options?.threadId || game.state.activeThreadId || 'main';
    const msgs = [];
    for (const m of game.chat) {
      if ((m.threadId || 'main') !== threadId) continue;
      if (m.role === 'dm') {
        msgs.push({ role: 'assistant', content: String(m.text || '') });
      } else if (m.role === 'player') {
        const name = game.characters[m.characterId]?.name || m.author || '玩家';
        msgs.push({ role: 'user', content: `[玩家 ${name}]${m.meta?.ooc ? ' [OOC]' : ''}\n${m.text}` });
      } else if (m.role === 'ai-player') {
        const name = game.characters[m.characterId]?.name || m.author || 'AI 玩家';
        const structured = m.meta?.say || m.meta?.do
          ? [
              m.meta.say ? `SAY: ${m.meta.say}` : '',
              m.meta.do ? `DO: ${m.meta.do}` : ''
            ].filter(Boolean).join('\n')
          : m.text;
        const intent = m.meta?.intent ? `\n[INTENT（仅 DM 可见，不要复述或展示）] ${m.meta.intent}` : '';
        msgs.push({ role: 'user', content: `[玩家 ${name}（AI 队友）]\n${structured}${intent}` });
      } else if (m.role === 'roll') {
        msgs.push({ role: 'user', content: `[掷骰] ${rollSummary(m.record)}` });
      } else if (m.role === 'quest') {
        msgs.push({ role: 'user', content: `[任务] ${m.text}` });
      } else if (m.role === 'inventory') {
        msgs.push({ role: 'user', content: `[物品] ${m.text}` });
      } else if (m.role === 'shop') {
        msgs.push({ role: 'user', content: shopPromptSummary(m, { maxItems: 20, maxChars: 2400 }) });
      } else if (m.role === 'reading') {
        msgs.push({ role: 'user', content: `[阅读] ${m.text}` });
      } else if (m.role === 'dispatch') {
        const quests = (m.meta?.questSnapshots || []).map((snapshot) => `${snapshot.title}（${snapshot.status}）`).join('、');
        msgs.push({
          role: 'user',
          content: `[传讯${m.meta?.direction === 'out' ? '·已送出' : ''}] ${m.meta?.fromName || '?'} → ${m.meta?.toName || '?'}：${m.meta?.body || m.text}${quests ? `\n附任务线：${quests}` : ''}`
        });
      } else if (m.role === 'handout') {
        msgs.push({ role: 'assistant', content: `[手札：${m.title}]\n${m.text}` });
      } else if (m.role === 'system' && m.meta?.includeInHistory !== false) {
        msgs.push({ role: 'user', content: `[系统] ${m.text}` });
      }
    }
    let sliced = msgs.slice(-limit);
    while (sliced.length > 4 && sliced.reduce((n, m) => n + String(m.content || '').length, 0) > budget) {
      sliced = sliced.slice(1);
    }
    return sliced;
  }
