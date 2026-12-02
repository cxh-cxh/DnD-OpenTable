// Slice: 章节切分、场景词、内容简报. Part of the concatenated core bundle; shared IIFE scope. Rules: docs/rules/tools-and-prompts.md
  function splitMarkdownSections(text) {
    const lines = String(text || '').split(/\r?\n/);
    const sections = [];
    let current = { heading: '', body: [] };
    for (const line of lines) {
      if (/^#{1,3}\s+/.test(line)) {
        if (current.heading || current.body.some((entry) => entry.trim())) sections.push(current);
        current = { heading: line.replace(/^#{1,3}\s+/, '').trim(), body: [] };
      } else {
        current.body.push(line);
      }
    }
    if (current.heading || current.body.some((entry) => entry.trim())) sections.push(current);
    return sections;
  }

  function sceneTerms(game, thread) {
    const terms = new Set();
    const stopwords = new Set(['the', 'and', 'of', 'in', 'on', 'at', 'to', 'for', 'a', 'an', 'with', 'from', 'by', 'or', 'is', 'as', 'it', 'this', 'that', 'you', 'your']);
    const add = (value) => {
      const text = String(value || '').toLowerCase().trim();
      if (!text) return;
      if (text.length >= 2) terms.add(text);
      for (const part of text.split(/[^\p{L}\p{N}]+/u)) {
        if (part.length >= 2 && !stopwords.has(part)) terms.add(part);
      }
    };
    const line = thread || activeThread(game);
    add(line?.location);
    add(line?.region);
    add(game.state.world.currentLocation);
    add(game.state.world.region);
    for (const id of line?.present || []) {
      const ch = game.characters[id];
      if (!ch) continue;
      add(ch.name);
      add(ch.race);
      add(ch.class);
    }
    for (const npc of game.state.npcs || []) {
      if (npc.inScene && npc.threadId && npc.threadId !== line?.id) continue;
      add(npc.name);
      add(npc.location);
    }
    for (const quest of game.state.quests || []) {
      if (!['active', 'offered'].includes(quest.status)) continue;
      if (quest.threadId && quest.threadId !== line?.id) continue;
      add(quest.title);
      add(quest.objective);
      add(quest.giver);
      for (const stage of quest.stages || []) add(stage.text);
    }
    return [...terms].slice(0, 40);
  }

  function sectionScore(section, terms) {
    const heading = String(section.heading || '').toLowerCase();
    const body = section.body.join('\n').toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (heading.includes(term)) score += 4;
      if (body.includes(term)) score += 1;
    }
    return score;
  }

  function buildContentBrief(game, content, options) {
    const files = contentFiles(content);
    const mode = options?.mode || 'standard';
    const budget = clamp(intOr(options?.budgetChars, mode === 'compact' ? 5000 : DEFAULT_CONTENT_BRIEF_CHARS), 2000, 60000);
    const items = [];
    const usedPaths = new Set();
    let used = 0;
    const addItem = (path, text, label) => {
      if (!text || used >= budget) return;
      const slice = truncate(String(text), Math.min(6000, budget - used));
      if (!slice.trim()) return;
      items.push({ path, label, text: slice });
      used += slice.length;
      usedPaths.add(path);
    };

    addItem('dm/screen.md', files['dm/screen.md'], 'DM 屏风');
    addItem('dm/adventure.md', truncate(files['dm/adventure.md'] || '', 1800), '冒险开场 / 概要');
    addItem('dm/threads.md', files['dm/threads.md'], '分线记录');
    addItem('dm/world-events.md', files['dm/world-events.md'], '后台事件');

    const terms = sceneTerms(game, activeThread(game));
    const candidates = Object.keys(files)
      .filter((p) => p.startsWith('dm/') && !usedPaths.has(p) && !/(screen|adventure|threads|world-events)/.test(p));
    const ranked = [];
    for (const p of candidates) {
      for (const section of splitMarkdownSections(files[p])) {
        const score = terms.length ? sectionScore(section, terms) : 0;
        if (score > 0) ranked.push({ path: p, section, score });
      }
    }
    ranked.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
    for (const entry of ranked.slice(0, 6)) {
      addItem(entry.path, `### ${entry.section.heading}\n${entry.section.body.join('\n')}`, `场景相关：${entry.section.heading}`);
    }
    if (!items.some((item) => item.label.startsWith('场景相关'))) {
      addItem('dm/orlane.md', truncate(files['dm/orlane.md'] || '', 1200), '地点概览');
    }

    const omitted = Object.keys(files)
      .filter((p) => p.startsWith('dm/') && !usedPaths.has(p))
      .sort()
      .slice(0, 24);
    return { items, chars: used, budget, terms, omitted };
  }

  function contentBriefText(game, content, options) {
    const brief = buildContentBrief(game, content, options);
    const lines = [];
    for (const item of brief.items) {
      lines.push('');
      lines.push(`## ${item.path}（${item.label}）`);
      lines.push(item.text);
    }
    if (brief.omitted.length) {
      lines.push('');
      lines.push(`未注入的 dm/ 文件：${brief.omitted.join('、')}。需要时用 search_content / read_content 按需读取，不要假设内容。`);
    }
    return {
      text: lines.join('\n'),
      chars: brief.chars,
      budget: brief.budget,
      injected: brief.items.map((item) => item.path),
      omitted: brief.omitted
    };
  }

  function selectAdventureFiles(content, mode, options) {
    const files = contentFiles(content);
    const paths = Object.keys(files);
    const wanted = [];
    const add = (p) => {
      if (files[p] && !wanted.includes(p)) wanted.push(p);
    };
    if (paths.includes('dm/adventure.md')) add('dm/adventure.md');
    if (paths.includes('dm/screen.md')) add('dm/screen.md');
    // A scenario package already contains only the selected adventure's files.
    // The DM needs all of them to run it without the upstream Orlane material.
    if (options?.scenario) {
      if (mode === 'compact') return wanted;
      const budget = mode === 'full' ? 200000 : 80000;
      let total = wanted.reduce((n, p) => n + String(files[p] || '').length, 0);
      for (const p of paths.sort()) {
        if (!p.startsWith('dm/')) continue;
        const size = String(files[p] || '').length;
        if (total + size > budget && wanted.length) continue;
        add(p);
        total += size;
      }
      if (!wanted.length && paths.includes('dm/adventure.md')) add('dm/adventure.md');
      return wanted;
    }
    if (mode === 'standard' || mode === 'full') {
      for (const p of paths.sort()) {
        if (/^dm\/.*(secret|truth|dm-notes|world-events|threads)/i.test(p)) add(p);
      }
      if (paths.includes('dm/orlane.md')) add('dm/orlane.md');
      for (const p of paths.sort()) {
        if (/^dm\/.*(dungeon|key)/i.test(p) && mode === 'full') add(p);
      }
      if (mode === 'full') {
        for (const p of paths.sort()) {
          if (p.startsWith('dm/') && !wanted.includes(p)) add(p);
        }
        for (const p of ['rules/01-core.md', 'rules/02-combat.md', 'rules/03-skills.md', 'rules/06-bestiary.md', 'rules/08-conditions.md']) add(p);
      }
    }
    return wanted;
  }
