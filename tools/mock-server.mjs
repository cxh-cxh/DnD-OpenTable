#!/usr/bin/env node
/**
 * test/mock-server.mjs — a tiny OpenAI-compatible mock for end-to-end UI tests.
 * Not part of the app; run it manually:
 *   node test/mock-server.mjs 8899
 */
import http from 'node:http';

const PORT = Number(process.argv[2] || 8899);
const MAX = 2 * 1024 * 1024;

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX) return reject(new Error('too large'));
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function textOf(content) {
  if (content == null) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((x) => (typeof x === 'string' ? x : x?.text || '')).join('');
  return String(content);
}

function firstAiId(system) {
  const match = /\|\s*([^|\s]+)\s*\|\s*[^|\n]+\|\s*AI 玩家\s*\|/.exec(String(system || ''));
  return match ? match[1] : '';
}

function firstSideThreadId(system) {
  const match = /\|\s*[^|]*\|\s*(id-[^|\s]+)\s*\|[^|]*\|\s*side\s*\|\s*open\s*\|/.exec(String(system || ''));
  return match ? match[1] : '';
}

function reply(content, toolCalls) {
  return {
    id: `chatcmpl-mock-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: 'mock-dm',
    choices: [{
      index: 0,
      message: {
        role: 'assistant',
        content: content ?? null,
        ...(toolCalls ? { tool_calls: toolCalls } : {})
      },
      finish_reason: toolCalls ? 'tool_calls' : 'stop'
    }],
    usage: { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130 }
  };
}

function toolCall(name, args) {
  return {
    id: `call_${Math.random().toString(36).slice(2, 10)}`,
    type: 'function',
    function: { name, arguments: JSON.stringify(args) }
  };
}

function parseTaggedJson(text, tag) {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(String(text || ''));
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

function mockCharacter(draft, story) {
  const d = draft && typeof draft === 'object' ? draft : {};
  const level = Math.max(1, Math.min(20, Number(d.level) || 1));
  const className = d.class || 'Fighter';
  const hp = 10 + (level - 1) * 6 + Math.max(0, Math.floor(((Number(d.abilities?.con) || 14) - 10) / 2));
  return {
    format: 'dnd-open-character',
    version: 1,
    name: d.name || 'Mock Hero',
    race: d.race || 'Human',
    class: className,
    subclass: d.subclass || 'Mock Archetype',
    level,
    background: d.background || (story ? '剧情背景（Mock）' : '通用'),
    alignment: d.alignment || 'Neutral Good',
    abilities: d.abilities || { str: 15, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
    proficiency: d.proficiency || {
      saves: ['str', 'con'],
      skills: ['athletics', 'perception', 'persuasion'],
      expertise: [],
      tools: [],
      languages: ['Common']
    },
    combat: d.combat || {
      ac: 16,
      speed: 30,
      hp: { current: hp, max: hp, temp: 0 },
      hitDice: { total: `${level}d10`, remaining: level }
    },
    attacks: d.attacks || [
      { name: 'Longsword', bonus: 4, damage: '1d8+2 slashing', notes: 'mock weapon' }
    ],
    equipment: d.equipment || ['Longsword', 'Shield', 'Explorer pack'],
    features: d.features || ['Second Wind', 'Mock Determination'],
    spells: d.spells || { ability: '', saveDC: 0, attackBonus: 0, cantrips: [], known: [], slots: {} },
    currency: { cp: 0, sp: 0, ep: 0, gp: 10, pp: 0 },
    xp: 0,
    personality: d.personality || {
      traits: 'Keeps a careful eye on every exit.',
      ideals: 'A job finished is a life saved.',
      bonds: 'Still owes a debt to an old mentor.',
      flaws: 'Cannot resist a mystery.'
    },
    notes: d.notes || 'Mock character created for the interaction test. Has a useful hook for the DM.',
    card: {
      mode: story ? 'scenario' : 'free',
      concept: d.concept || (story ? 'A character shaped by the mock scenario.' : 'A mock adventurer for testing the character workshop.'),
      tags: ['mock', 'test']
    }
  };
}

function mockAdaptationEvaluation(userText) {
  const team = parseTaggedJson(userText, 'team') || [];
  const scenario = parseTaggedJson(userText, 'scenario_context') || {};
  const min = Number(scenario.level?.min || 1);
  const max = Number(scenario.level?.max || 3);
  const issues = [];
  const advice = [];
  const modern = /phone|smartphone|hacker|computer|cyber|internet|现代科技|手机|电脑|黑客|赛博|太空|互联网/i;
  for (const entry of team) {
    const c = entry.character || {};
    if (Number(c.level) < min || Number(c.level) > max) {
      issues.push({
        characterId: c.id,
        severity: 'warning',
        title: '等级与剧本范围不符',
        detail: `${c.name || c.id} 是 ${c.level} 级，剧本建议 ${min}–${max} 级。`,
        fixHint: '创建一张等级合适的适配版。'
      });
    }
    const text = [c.background, c.concept, c.notes, c.personality?.traits, c.personality?.bonds].join(' ');
    if (modern.test(text)) {
      issues.push({
        characterId: c.id,
        severity: 'blocker',
        title: '时代/世界观冲突',
        detail: `${c.name || c.id} 带有现代或科幻元素，直接进入中古奇幻剧本会破坏基调。`,
        fixHint: '把现代概念改写成同功能的奇幻职业、工具或身份。'
      });
    }
  }
  const nums = String(scenario.players || '').match(/\d+/g)?.map(Number) || [];
  const partyMin = nums[0] || 1;
  if (team.length < partyMin) {
    advice.push({ kind: 'size', severity: 'warning', title: '队伍人数偏少', detail: `剧本建议至少 ${partyMin} 人，当前 ${team.length} 人。` });
  }
  const classes = team.map((x) => String(x.character?.class || '').toLowerCase());
  const dup = classes.find((c, i) => c && classes.indexOf(c) !== i);
  if (dup) {
    advice.push({ kind: 'class', severity: 'info', title: '职业重复', detail: `队伍里有多个 ${dup}；可以增加不同定位的同伴。` });
  }
  const healers = ['cleric', 'druid', 'bard', 'paladin'];
  if (!classes.some((c) => healers.includes(c))) {
    advice.push({ kind: 'role', severity: 'info', title: '缺少治疗角色', detail: '考虑药水、休息规则或一个治疗型 AI/DM 同伴。' });
  }
  const humans = team.filter((x) => x.controller === 'human').length;
  if (humans !== 1) {
    advice.push({ kind: 'controller', severity: 'warning', title: '主控角色数量', detail: `当前有 ${humans} 名玩家控制角色；必须有且仅有 1 名。` });
  }
  const blocked = issues.some((i) => i.severity === 'blocker');
  const warned = issues.some((i) => i.severity === 'warning') || advice.some((a) => a.severity === 'warning');
  return {
    score: blocked ? 42 : warned ? 68 : 88,
    verdict: blocked ? 'blocked' : warned ? 'warning' : 'good',
    summary: blocked
      ? '存在需要先处理的世界观冲突；建议创建适配版角色，或确认接受强行开局的风险。'
      : warned
        ? '整体可以开局，但队伍规模或等级范围仍有可调整之处。'
        : '角色与剧本整体契合，队伍结构没有明显硬伤。',
    issues,
    partyAdvice: advice,
    forceStartRisk: blocked
      ? '现代/科幻元素可能破坏中古奇幻剧本的基调。'
      : warned ? '队伍偏小或等级偏差可能让部分遭遇过难或过易。' : ''
  };
}

function mockAdaptedCharacter(userText) {
  const current = parseTaggedJson(userText, 'current_character');
  const scenario = parseTaggedJson(userText, 'scenario_context') || {};
  if (!current) return null;
  const revised = JSON.parse(JSON.stringify(current));
  revised.name = /适配版$/.test(revised.name || '') ? revised.name : `${revised.name || 'Mock Hero'} · 适配版`;
  revised.background = `${revised.background || '通用'}（适配：${scenario.title || 'Mock Scenario'}）`;
  revised.notes = 'Mock adaptation: 已把与剧本冲突的元素重新解释为奇幻等价物；原卡保留在角色库。';
  const min = Number(scenario.level?.min || 1);
  const max = Number(scenario.level?.max || 3);
  revised.level = Math.max(min, Math.min(max, Number(revised.level) || min));
  revised.card = {
    ...(revised.card || {}),
    mode: 'scenario',
    concept: '一名被宫廷雇用的密探，擅长潜入、伪造文书和解读密文。',
    scenarioId: scenario.id || '',
    scenarioTitle: scenario.title || '',
    tags: Array.isArray(revised.card?.tags) ? revised.card.tags : ['adapted']
  };
  return revised;
}

function mockCharacterTurn(userText) {
  const draft = parseTaggedJson(userText, 'draft_character') || {};
  const match = /进度：第 (\d+) 步/.exec(userText);
  const step = Number(match?.[1] || 1);
  const story = /模式：剧情模式/.test(userText);
  if (step >= 4) return { final: mockCharacter(draft, story) };
  if (step === 1) {
    Object.assign(draft, {
      name: draft.name || 'Mock Hero',
      race: draft.race || 'Human',
      class: draft.class || 'Fighter',
      level: draft.level || 1,
      concept: draft.concept || 'A mock adventurer built through choices.'
    });
    return {
      message: '先定队伍定位：你希望这个角色在队伍里主要承担什么？',
      options: [
        { label: '前排守护者', value: '前排守护者：站在最前面，保护队友。', hint: '高 AC / 高 HP' },
        { label: '灵活输出', value: '灵活输出：找机会打出高伤害。', hint: '机动与爆发' },
        { label: '调查与支援', value: '调查与支援：用技能和知识解决问题。', hint: '技能与法术' }
      ],
      draft
    };
  }
  if (step === 2) {
    draft.background = draft.background || (story ? '剧情背景（Mock）' : '通用');
    draft.alignment = draft.alignment || 'Neutral Good';
    draft.personality = draft.personality || {
      traits: 'Talks little, notices everything.',
      ideals: 'Protect the people who cannot protect themselves.',
      bonds: 'Owes a debt to an old mentor.',
      flaws: 'Trusts the wrong person at the wrong time.'
    };
    return {
      message: '他的过去和现在最在意什么？这会决定背景、性格和剧情钩子。',
      options: [
        { label: '一段未还的债', value: '一个旧日债主仍在找他，他必须决定是偿还还是反抗。' },
        { label: '失去的家人', value: '家人失踪了，他一边冒险一边寻找线索。' },
        { label: '想摆脱的名声', value: '他曾被当成英雄，但那次胜利其实是一场灾难。' }
      ],
      draft
    };
  }
  draft.abilities = draft.abilities || { str: 15, dex: 14, con: 14, int: 10, wis: 12, cha: 8 };
  draft.attacks = draft.attacks || [{ name: 'Longsword', bonus: 4, damage: '1d8+2 slashing', notes: 'mock weapon' }];
  return {
    message: '最后一个问题：战斗时你希望他更稳，还是更冒险？',
    options: [
      { label: '稳扎稳打', value: '稳扎稳打，优先保护队友和保留退路。' },
      { label: '抓住机会', value: '抓住机会，用风险换取决定性的优势。' }
    ],
    draft
  };
}

const server = http.createServer(async (req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'content-type, authorization, x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access');
  res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  if (req.method === 'GET' && req.url.startsWith('/v1/models')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({
      object: 'list',
      data: [
        { id: 'mock-dm', object: 'model' },
        { id: 'mock-player', object: 'model' },
        { id: 'mock-text', object: 'model' }
      ]
    }));
  }
  if (req.method !== 'POST' || !req.url.startsWith('/v1/chat/completions')) {
    res.writeHead(404, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: { message: 'not found' } }));
  }

  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch (e) {
    res.writeHead(400, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ error: { message: e.message } }));
  }

  const messages = body.messages || [];
  const system = messages.filter((m) => m.role === 'system').map((m) => textOf(m.content)).join('\n');
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const userText = textOf(lastUser?.content);
  const toolMessages = messages.filter((m) => m.role === 'tool');
  const isWorldDM = system.includes('你是世界引擎（DM2）');
  const isPlayer = system.includes('你是一名 D&D 5e 玩家角色');
  const isScenario = system.includes('剧本专家 agent');
  const isCharacter = system.includes('角色专家 agent');
  const isAdapt = system.includes('适配专家 agent');
  const hasTools = Array.isArray(body.tools) && body.tools.length > 0;

  let out;
  if (isWorldDM) {
    if (toolMessages.length > 0) {
      out = reply('世界回合完成。');
    } else if (/时间跳跃请求/.test(userText)) {
      const request = parseTaggedJson(userText, 'time_skip_request') || {};
      const to = request.to || {};
      out = reply(null, [
        toolCall('time_skip_result', {
          time_skip_id: request.id,
          status: 'approved',
          actual_day: to.day,
          actual_minute: to.minute,
          in_world_date: `第 ${to.day} 天`,
          summary: `经过 ${request.reason || '一段时间'}，世界继续运转。`
        }),
        toolCall('set_weather', { weather: 'overcast', note: '长时间跳跃期间天气转阴。' }),
        toolCall('world_event', { text: '远处传来钟声，北门多了守卫。', scope: 'region', importance: 2 }),
        toolCall('world_brief', { text: '时间已经过去；天气转阴，远处有钟声，北门多了守卫。' })
      ]);
    } else {
      out = reply(null, [
        toolCall('set_weather', { weather: 'overcast', note: 'mock 世界回合：天气转阴。' }),
        toolCall('world_event', { text: '远处传来钟声。', scope: 'region', importance: 2 }),
        toolCall('world_brief', { text: '天气转阴；远处传来钟声；北门多了守卫。' })
      ]);
    }
  } else if (isAdapt) {
    const repairCard = parseTaggedJson(userText, 'character_to_repair');
    if (repairCard) {
      out = reply(`<character_json>${JSON.stringify(repairCard)}</character_json>`);
    } else if (/评估剧本与队伍适配度/.test(userText)) {
      out = reply(`<fitting_json>${JSON.stringify(mockAdaptationEvaluation(userText))}</fitting_json>`);
    } else if (/<current_character>/.test(userText)) {
      const adapted = mockAdaptedCharacter(userText);
      out = adapted
        ? reply(`<character_json>${JSON.stringify(adapted)}</character_json>`)
        : reply('<fitting_json>{"score":50,"verdict":"warning","summary":"Mock 适配失败。","issues":[],"partyAdvice":[]}</fitting_json>');
    } else {
      out = reply(`<fitting_json>${JSON.stringify(mockAdaptationEvaluation(userText))}</fitting_json>`);
    }
  } else if (isCharacter) {
    const reviewCard = parseTaggedJson(userText, 'character_to_review');
    const currentCard = parseTaggedJson(userText, 'current_character');
    if (reviewCard) {
      const revised = JSON.parse(JSON.stringify(reviewCard));
      revised.background = revised.background || '通用';
      revised.features = Array.isArray(revised.features) && revised.features.length ? revised.features : ['Mock Resolve'];
      revised.equipment = Array.isArray(revised.equipment) && revised.equipment.length ? revised.equipment : ['Adventurer pack'];
      revised.notes = revised.notes || 'Mock review filled in the missing notes.';
      out = reply(`<character_review>\n- Mock 校验：补齐了背景、装备、特性和笔记。\n- 保留玩家原本的名字、职业和核心概念。\n</character_review>\n<character_json>${JSON.stringify(revised)}</character_json>`);
    } else if (currentCard) {
      const feedback = /修改意见：\s*([\s\S]*?)\n\n当前角色卡完整 JSON/.exec(userText)?.[1]?.trim() || 'mock revision';
      const revised = JSON.parse(JSON.stringify(currentCard));
      revised.name = `${revised.name || 'Mock Hero'} · 修订`;
      revised.notes = `${revised.notes || ''}\n\nMock revision applied: ${feedback.slice(0, 300)}`.trim();
      revised.updatedAt = new Date().toISOString();
      out = reply(`<character_json>${JSON.stringify(revised)}</character_json>`);
    } else if (/# 任务：结束问答/.test(userText)) {
      const draft = parseTaggedJson(userText, 'draft_character');
      const story = /模式：剧情模式/.test(userText);
      out = reply(`<character_json>${JSON.stringify(mockCharacter(draft, story))}</character_json>`);
    } else {
      const turn = mockCharacterTurn(userText);
      if (turn.final) {
        out = reply(`<character_json>${JSON.stringify(turn.final)}</character_json>`);
      } else {
        out = reply(`<character_turn>${JSON.stringify({ ...turn, done: false })}</character_turn>`);
      }
    }
  } else if (isScenario) {
    const currentMatch = /<current_scenario>([\s\S]*?)<\/current_scenario>/.exec(userText);
    let currentScenario = null;
    if (currentMatch) {
      try {
        currentScenario = JSON.parse(currentMatch[1]);
      } catch {
        currentScenario = null;
      }
    }
    if (currentScenario) {
      const feedback = /修改意见：\s*([\s\S]*?)\n\n当前剧本完整 JSON/.exec(userText)?.[1]?.trim() || 'mock revision';
      const revised = JSON.parse(JSON.stringify(currentScenario));
      revised.title = `${revised.title || 'Mock Scenario'} · 修订`;
      revised.premise = `${revised.premise || ''}（Mock 已按意见修改：${feedback.slice(0, 120)}）`;
      revised.updatedAt = new Date().toISOString();
      revised.files = revised.files || {};
      const adventure = revised.files['dm/adventure.md'] || '# Mock Scenario';
      revised.files['dm/adventure.md'] = `${adventure}\n\n## 修订说明\n\nMock revision applied: ${feedback.slice(0, 300)}`;
      out = reply(`<scenario_json>${JSON.stringify(revised)}</scenario_json>`);
    } else if (hasTools && toolMessages.length === 0 && /研究主题/.test(userText)) {
      out = reply(null, [toolCall('web_search', { query: 'free one page dungeon public domain' })]);
    } else {
      const title = /标题方向：(.+)/.exec(userText)?.[1]?.trim() || /主题\/前提：(.+)/.exec(userText)?.[1]?.trim() || 'Mock Scenario';
      const scenario = {
        format: 'dnd-open-scenario',
        version: 1,
        id: 'mock-scenario',
        title: title.slice(0, 120),
        subtitle: 'A mock scenario generated for end-to-end tests',
        author: 'Mock API',
        license: 'original',
        tags: ['mock', 'test'],
        level: { min: 1, max: 3 },
        players: '3–5',
        sessions: '1',
        language: '中文',
        tone: 'Lightweight test tone.',
        premise: 'This is a mock scenario used to verify the scenario library, preview and campaign creation flow.',
        start: {
          currentLocation: 'Mock Village',
          region: 'Test Marches',
          inWorldDate: '1st of Testing, 2026',
          timeOfDay: 'morning',
          weather: 'clear',
          sessionTitle: 'The Mock Gate',
          opening: 'A gate appears. It is clearly a mock gate.'
        },
        seed: {
          quests: [{ id: 'mock-quest', title: 'Enter the mock dungeon', status: 'active', objective: 'Find the test artifact.', reward: 'A green checkmark.', notes: '' }],
          npcs: [{ id: 'mock-npc', name: 'Mock Keeper', attitude: 'friendly', location: 'Mock Village', notes: 'Knows this is a test.' }],
          clocks: { test: { label: 'Tests passing', value: 1, max: 4 } },
          flags: {},
          dmNotes: 'Mock DM notes.'
        },
        files: {
          'dm/adventure.md': '# The Mock Scenario. ' + 'This adventure exists to exercise the scenario pipeline. '.repeat(30),
          'dm/secrets.md': '# Secrets. The artifact is a green checkmark.',
          'dm/screen.md': '# Screen. All DCs are 10.',
          'players/handouts/notice.md': '# Notice. This is a test.'
        }
      };
      out = reply(`<scenario_json>${JSON.stringify(scenario)}</scenario_json>`);
    }
  } else if (isPlayer) {
    const name = /只控制 \*\*(.+?)\*\*/.exec(system)?.[1] || '角色';
    if (/CHOICE:/.test(userText)) {
      out = reply('CHOICE: 先观察，不立刻表态\nREASON: 信息不足，贸然行动会把队伍拖进更大的麻烦。\n\n（mock 队伍表决）');
    } else if (/后巷|钱箱|吉姆.*偷|偷.*吉姆/.test(userText)) {
      out = reply(`SAY: ……\nDO: 我退到巷口阴影里，记住吉姆的脸、披风颜色和逃跑方向。\nINTENT: 先不追，离开这里，之后再决定要不要告诉队伍。\n\n（${name} · mock）\n\n<memory_json>\n${JSON.stringify([
        { kind: 'observation', importance: 4, confidence: 'certain', text: '独眼吉姆撬开玛尔塔的钱箱，抓走一袋银币，发现我后逃进北巷。' },
        { kind: 'intent', importance: 3, confidence: 'certain', text: '我暂时不追吉姆，先离开巷子，之后再决定是否告诉队伍。' }
      ])}\n</memory_json>`);
    } else if (/第二天|市场.*吉姆|吉姆.*打招呼|喝酒/.test(userText) && /你的局内记忆/.test(system) && /吉姆/.test(system)) {
      out = reply(`SAY: “昨天没见过我？吉姆，你昨晚在北巷跑得可不慢。”\nDO: 我把手放在刀柄上，先不拔刀，观察他身后有没有同伙。\nINTENT: 逼他解释昨晚的事；如果他撒谎或动手，我就喊卫兵。\n\n（${name} · mock）\n\n<memory_json>\n${JSON.stringify([
        { kind: 'relationship', importance: 3, confidence: 'likely', text: '吉姆装作昨天没见过我，他在试探我是否会把偷窃的事说出去。' },
        { kind: 'goal', importance: 4, confidence: 'certain', text: '我要逼吉姆解释昨晚北巷的事，并留意他是否有同伙。' }
      ])}\n</memory_json>`);
    } else {
      out = reply(`SAY: 我跟上队伍，眼睛盯着暗处。\nDO: 我把手放在武器上，慢慢向前走。\nINTENT: 保持警惕，掩护队友。\n\n（${name} · mock）`);
    }
  } else if (userText.includes('Reply with the single word OK')) {
    out = reply('OK');
  } else if (/REDACTTEST/.test(userText)) {
    out = reply(`echo: ${req.headers.authorization || req.headers['x-api-key'] || 'none'}`);
  } else if (hasTools && /\[第 \d+ 轮 review\]/.test(userText)) {
    out = reply(null, [toolCall('round', { action: 'resolve', duration_minutes: 10, note: 'mock review' })]);
  } else if (hasTools && toolMessages.length === 0 && /ROLLTEST|开场|新战役|继续这场战役/.test(userText)) {
    out = reply(null, [toolCall('roll_dice', { expression: '1d20+5', reason: 'mock DM roll' })]);
  } else if (hasTools && toolMessages.length === 0 && /ROUNDTEST/.test(userText)) {
    out = reply(null, [toolCall('round', {
      action: 'open',
      scene: '测试场景：石门后传来金属摩擦声。Kael 顶着盾，Elowen 举弓。',
      question: '你要做什么？',
      mode: 'explore'
    })]);
  } else if (hasTools && toolMessages.length === 0 && /PLAYERTEST/.test(userText)) {
    const aiId = firstAiId(system) || 'maro';
    out = reply(null, [toolCall('round', {
      action: 'open',
      character_ids: [aiId],
      scene: 'The party stands at the edge of the market square. You hear a bell. What do you do?'
    })]);
  } else if (hasTools && toolMessages.length === 0 && /SETTEST/.test(userText)) {
    out = reply(null, [toolCall('tick', { advance_minutes: 480, reason: 'mock SETTEST：时间推进八小时', summary: 'mock 时间推进。' })]);
  } else if (hasTools && toolMessages.length === 0 && /布兰.*(怎么样|状态|如何|在哪)/.test(userText)) {
    const sideId = firstSideThreadId(system);
    out = sideId
      ? reply('DM（mock）：布兰不在你的视线内。你只知道他去了北巷；他的 HP、状态和具体位置对你不可见。你做什么？')
      : reply('DM（mock）：布兰就在你旁边，盔甲上还沾着巷子的泥。你做什么？');
  } else if (hasTools && toolMessages.length === 0 && /SPLITTEST/.test(userText)) {
    const aiId = firstAiId(system) || 'maro';
    out = reply(null, [toolCall('thread', {
      action: 'split',
      name: '北巷',
      character_ids: [aiId],
      location: 'Orlane — North Alley'
    })]);
  } else if (hasTools && toolMessages.length === 0 && /JOINTEST/.test(userText)) {
    out = reply(null, [toolCall('thread', {
      action: 'merge',
      from_thread_id: firstSideThreadId(system) || 'north-alley',
      into_thread_id: 'main'
    })]);
  } else if (hasTools && toolMessages.length === 0 && /LONGSKIPTEST/.test(userText)) {
    out = reply(null, [toolCall('request_time_skip', {
      to_day: 8,
      to_minute: 480,
      reason: 'mock 长时间休整',
      activities: [],
      conditions: []
    })]);
  } else if (hasTools && toolMessages.length === 0 && /【支线心跳/.test(userText)) {
    const aiId = firstAiId(system) || 'maro';
    out = reply(null, [toolCall('round', {
      action: 'open',
      character_ids: [aiId],
      scene: '支线心跳：你们在另一个地点，主线暂时没有介入。眼前有一条刚出现的线索。',
      question: '现在要怎么做？',
      options: ['先观察', '立刻追上去', '回主线报信']
    })]);
  } else if (hasTools && toolMessages.length === 0 && /THIEFTEST/.test(userText)) {
    const aiId = firstAiId(system) || 'maro';
    out = reply(null, [toolCall('round', {
      action: 'open',
      character_ids: [aiId],
      scene: '你在杂货铺后巷。独眼吉姆撬开玛尔塔的钱箱，抓出一袋银币。他抬头看见了你，转身逃进北巷。'
    })]);
  } else if (hasTools && toolMessages.length === 0 && /THIEFNEXT/.test(userText)) {
    const aiId = firstAiId(system) || 'maro';
    out = reply(null, [toolCall('round', {
      action: 'open',
      character_ids: [aiId],
      scene: '第二天上午，市场。独眼吉姆从人群里走过来，笑着跟你打招呼：“朋友，昨天没见过你。要不要一起喝一杯？”'
    })]);
  } else if (hasTools && toolMessages.length === 0 && /装备「([^」]+)」/.test(userText)) {
    const itemName = /装备「([^」]+)」/.exec(userText)[1];
    const charId = /当前人类玩家正在以 \*\*.+?（([^）]+)）\*\*/.exec(system)?.[1] || '';
    out = reply(null, [toolCall('inventory', { action: 'equip', character_id: charId, item_name: itemName })]);
  } else if (hasTools && toolMessages.length === 0 && /卸下「([^」]+)」/.test(userText)) {
    const itemName = /卸下「([^」]+)」/.exec(userText)[1];
    const charId = /当前人类玩家正在以 \*\*.+?（([^）]+)）\*\*/.exec(system)?.[1] || '';
    out = reply(null, [toolCall('inventory', { action: 'unequip', character_id: charId, item_name: itemName })]);
  } else if (hasTools && toolMessages.length === 0 && /字条/.test(userText) && /A\.\s*C/.test(userText)) {
    const charId = /当前人类玩家正在以 \*\*.+?（([^）]+)）\*\*/.exec(system)?.[1] || '';
    out = reply(null, [toolCall('inventory', {
      action: 'add',
      character_id: charId,
      name: '嫌疑人的字条',
      tags: ['信息', '线索'],
      description: '嫌疑人是 A. C。'
    })]);
  } else if (hasTools && toolMessages.length === 0 && /真名/.test(userText) && /Alicia Crane Vell/.test(userText)) {
    const charId = /当前人类玩家正在以 \*\*.+?（([^）]+)）\*\*/.exec(system)?.[1] || '';
    out = reply(null, [toolCall('inventory', {
      action: 'annotate',
      character_id: charId,
      item_name: '嫌疑人的字条',
      kind: 'confirmed',
      text: '真名是 Alicia Crane Vell。'
    })]);
  } else if (hasTools && toolMessages.length === 0 && /Alicia Crane/.test(userText)) {
    const charId = /当前人类玩家正在以 \*\*.+?（([^）]+)）\*\*/.exec(system)?.[1] || '';
    out = reply(null, [toolCall('inventory', {
      action: 'annotate',
      character_id: charId,
      item_name: '嫌疑人的字条',
      kind: 'inferred',
      text: 'A. C. 可能是 Alicia Crane。'
    })]);
  } else if (hasTools && toolMessages.length === 0 && /蛇神.*(地图|地下|神殿)|神殿.*地图/.test(userText)) {
    const charId = /当前人类玩家正在以 \*\*.+?（([^）]+)）\*\*/.exec(system)?.[1] || '';
    const description = [
      '【蛇神神殿地下层·手绘】方位：上北。',
      '图例：B=破败中殿（主拱门）；C=宿舍；D=礼拜堂；E=水牢；F=蛇神之池；▲=祭坛西北角。',
      '',
      '         B 破败中殿（主拱门）',
      '                 │',
      '   E 水牢 ──石阶──┤        D 礼拜堂',
      '                 │   ┌──────────────┐',
      '   C 宿舍 ─隐藏门─┼───│   祭坛（水中）│',
      '                 │   │      ▲       │',
      '                 │   │   西北角     │',
      '                 └───│              │',
      '                     └────坡道──────┘',
      '                              │',
      '                        F 蛇神之池'
    ].join('\n');
    out = reply(null, [toolCall('inventory', {
      action: 'add',
      character_id: charId,
      name: '蛇神神殿地下图',
      tags: ['信息', '地图'],
      description
    })]);
  } else if (hasTools && toolMessages.length === 0 && /重新画.*地图|重画.*地图|更新.*地图/.test(userText)) {
    const charId = /当前人类玩家正在以 \*\*.+?（([^）]+)）\*\*/.exec(system)?.[1] || '';
    out = reply(null, [toolCall('inventory', {
      action: 'update',
      character_id: charId,
      item_name: '手绘村庄地图',
      description: '【奥兰村手绘地图】方位：上北。图例：S=南门；M=市场广场；T=钟楼；P=通往沼泽的泥路；+=房屋；~=沼泽边缘。路线：S→M→T；S→P。备注：钟楼第三层画了双圈；纸角被雨打湿。'
    })]);
  } else if (hasTools && toolMessages.length === 0 && /画.*地图|地图.*画/.test(userText)) {
    const charId = /当前人类玩家正在以 \*\*.+?（([^）]+)）\*\*/.exec(system)?.[1] || '';
    out = reply(null, [toolCall('inventory', {
      action: 'add',
      character_id: charId,
      name: '手绘村庄地图',
      tags: ['信息', '地图'],
      description: '【奥兰村手绘地图】方位：上北。图例：S=南门；M=市场广场；T=钟楼；P=通往沼泽的泥路；+=房屋；~=沼泽边缘。路线：S→M→T；S→P。备注：钟楼第三层画了双圈；纸角被雨打湿。'
    })]);
  } else if (hasTools && toolMessages.length > 0) {
    const lastTool = textOf(toolMessages.at(-1)?.content);
    if (/split \[side\]|拆分分线|分线 北巷/.test(lastTool)) {
      out = reply('DM（mock）：布兰把兜帽压低，转身走进北巷。你留在南门，只能看见他的背影消失在拐角；他的状态已经不在你的信息栏里。你做什么？');
    } else if (/merged|汇合/.test(lastTool)) {
      out = reply('DM（mock）：布兰从北巷回来，拍了拍靴子上的泥。队伍重新汇合，他的状态重新出现在你的信息栏里。你做什么？');
    } else if (/ask_party/.test(lastTool)) {
      out = reply(null, [
        toolCall('thread', { action: 'summarize', summary: '支线（mock）：队伍在另一个地点观察线索，决定暂不贸然行动。' }),
        toolCall('thread', { action: 'pending', text: '支线（mock）：下一步要决定是否追上去或回主线报信。' })
      ]);
    } else if (/summary updated|pending \d/.test(lastTool)) {
      out = reply('支线（mock）：布兰在巷口停了一会儿，记下线索的位置，然后退回阴影里等待。主线暂时看不到这边发生了什么。');
    } else if (/call_player|SAY:/.test(lastTool)) {
      out = reply('DM（mock）：（subagent 已私下行动，结果未公开。）你做什么？');
    } else if (/地图|地下图/.test(lastTool)) {
      out = reply('DM（mock）：已把地图收进背包。展开物品可以查看完整图例和路线。你做什么？');
    } else {
      out = reply(`DM（mock）：工具已结算。\n\n> ${lastTool.slice(0, 500)}\n\n你做什么？`);
    }
  } else if (!hasTools && /TEXTTEST/.test(userText)) {
    out = reply('```dnd-tool\n{"tool":"roll_dice","args":{"expression":"1d8+2","reason":"text protocol test"}}\n```');
  } else if (!hasTools && /\[第 \d+ 轮 review\]/.test(userText)) {
    out = reply('```dnd-tool\n{"tool":"round","args":{"action":"resolve","duration_minutes":10,"note":"mock text review"}}\n```');
  } else if (!hasTools && /\[工具结果\]/.test(userText)) {
    out = reply(`DM（mock 文本工具）：结果已收到。\n\n${userText.slice(0, 400)}\n\n你做什么？`);
  } else if (toolMessages.length > 0) {
    const lastTool = textOf(toolMessages.at(-1)?.content);
    out = reply(`DM（mock 文本工具）：结果已收到。\n\n${lastTool.slice(0, 400)}\n\n你做什么？`);
  } else {
    out = reply(`DM（mock）：这里是测试叙事。当前场景没有变化。\n\n你做什么？`);
  }

  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(out));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock API listening on http://127.0.0.1:${PORT}/v1`);
});
