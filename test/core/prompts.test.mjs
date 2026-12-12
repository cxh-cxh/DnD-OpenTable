import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key)
  };
}

const { DnD, context } = loadCore({
  Blob,
  Response,
  localStorage: makeStorage(),
  __DND_CONTENT__: { files: {} }
});
for (const file of ['scenario.js', 'character.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', file), 'utf8'), context);
}

const CONTENT = {
  files: {
    'players/PLAYER-RULES.md': '# Player Rules\n只输出 SAY/DO/INTENT。',
    'dm/adventure.md': '# Adventure\nADVENTURE_TEXT',
    'dm/screen.md': '# DM Screen\nSCREEN_TEXT',
    'dm/orlane-secrets.md': '# Secrets\nSECRET_TRUTH_DO_NOT_LEAK',
    'rules/01-core.md': '# Core\nCORE_RULES',
    'players/memory/kael.md': '# Memory\nKAEL_KNOWS_THIS',
    'players/memory/other.md': '# Memory\nOTHER_PLAYER_MEMORY'
  }
};

const { sampleGame, threadGame, at } = createFixtures(DnD);

test('prompts: short notes are not books', () => {
  assert.match(DnD.DM_PROTOCOL, /短内容/);
  assert.match(DnD.DM_PROTOCOL, /纸条/);
  assert.match(DnD.DM_PROTOCOL, /book start/);
  const game = sampleGame();
  const prompt = DnD.buildDMSystemPrompt({
    game,
    content: CONTENT,
    settings: { contextMode: 'standard', contentInjection: 'retrieval' }
  });
  assert.match(prompt, /短内容不是书/);
  const bookTool = DnD.DM_TOOLS.find((tool) => tool.function?.name === 'book');
  assert.match(bookTool.function.description, /短内容/);
});

test('prompts: review turns remind the DM to settle item actions first', () => {
  const game = sampleGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.round = {
    id: 'round_review',
    threadId: 'main',
    mode: 'explore',
    phase: 'review',
    number: 1,
    participants: []
  };
  const prompt = DnD.buildDMSystemPrompt({
    game,
    content: CONTENT,
    settings: { contextMode: 'standard', contentInjection: 'retrieval' }
  });
  assert.match(prompt, /审查时先核对本轮 action/);
  assert.match(prompt, /inventory/);
  assert.match(prompt, /round resolve/);
  assert.match(prompt, /离场角色到新地点后的购物/);
  assert.match(prompt, /先叙述谁离开、谁留在原地点/);
  assert.match(prompt, /结算叙述不要写离开后的新地点场景/);
});

test('prompts: a departing character settles shopping in the side line', () => {
  assert.match(DnD.DM_PROTOCOL, /主线本轮只结算“离开”本身/);
  assert.match(DnD.DM_PROTOCOL, /购物、交涉、发现、检定和 `inventory` 变化/);
  assert.match(DnD.DM_PROTOCOL, /分线前不要替他结算/);
  assert.match(DnD.DM_PROTOCOL, /离场后的检定、战斗、购物、场景和 `inventory` 变化都属于支线回合/);
  assert.match(DnD.DM_PROTOCOL, /先叙述谁离开、谁留在原地点/);
  assert.match(DnD.DM_PROTOCOL, /不要写离开后的新地点场景/);
});

test('prompts: rule 7 delegates details to canonical sections', () => {
  const protocol = DnD.DM_PROTOCOL;
  const rule7 = protocol.match(/7\. \*\*不替 AI 玩家说话或行动\*\*[^\n]*/)?.[0] || '';
  assert.ok(rule7.length > 0);
  assert.ok(rule7.length < 700, `rule 7 is ${rule7.length} chars`);
  assert.match(rule7, /「多人玩家」/);
  assert.match(rule7, /「桌边规则」/);
  assert.match(rule7, /「分线纪律」/);

  const between = (start, end) => protocol.slice(protocol.indexOf(start), protocol.indexOf(end, protocol.indexOf(start)));
  const party = between('# 多人玩家', '# 世界状态与时间');
  assert.match(party, /round warn/);
  assert.match(party, /round reject/);
  const table = between('# 桌边规则', '# 多人玩家');
  assert.match(table, /桌边交谈不是行动/);
  const threads = between('# 分线纪律', '# 存档纪律');
  assert.match(threads, /round resolve/);
  assert.match(threads, /空间连续/);
  const inventory = between('# 背包与物品', '# 书籍与阅读');
  assert.match(inventory, /\[装备核对\]/);
  assert.match(inventory, /短文件就是信息物品/);
  assert.match(inventory, /inventory add/);
  assert.match(inventory, /round resolve.*inventory|inventory.*round resolve/);
});

test('player bindings reference providers and models, never keys', () => {
  const game = sampleGame();
  game.players.kael = {
    controller: 'ai',
    enabled: true,
    api: { providerId: 'prov_dm', model: 'model-x', temperature: 0.4, maxTokens: 300, apiKey: 'should-drop', baseUrl: 'https://x.test' }
  };
  const clean = DnD.ensureGame(game);
  assert.deepEqual(JSON.parse(JSON.stringify(clean.players.kael.api)), {
    providerId: 'prov_dm',
    model: 'model-x',
    temperature: 0.4,
    maxTokens: 300
  });
  const binding = DnD.playerProfile(clean, 'kael', {
    assignments: { player: { providerId: 'prov_base', model: 'base-model', temperature: 0.9, maxTokens: 420 } }
  });
  assert.equal(binding.providerId, 'prov_dm');
  assert.equal(binding.model, 'model-x');
  assert.equal(binding.temperature, 0.4);
  assert.equal(binding.maxTokens, 300);
  assert.equal(binding.apiKey, undefined);
});

test('prompts: settings and provider metadata never include api keys', () => {
  const game = sampleGame();
  const dmPrompt = DnD.buildDMSystemPrompt({
    game,
    content: CONTENT,
    settings: {
      contextMode: 'standard',
      assignments: { dm: { providerId: 'prov_1', model: 'model-a' }, player: { providerId: 'prov_1', model: 'model-b' } }
    }
  });
  const playerPrompt = DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters.kael,
    content: CONTENT,
    characterId: 'kael'
  });
  for (const text of [dmPrompt, playerPrompt]) {
    assert.doesNotMatch(text, /sk-secret|apiKey|authorization/i);
  }
});

test('prompts: scene transitions are detected for arrival hints', () => {
  assert.equal(DnD.sceneTransitionIntent('和elowen去船屋'), true);
  assert.equal(DnD.sceneTransitionIntent('先去船屋，pip可能还在那里'), true);
  assert.equal(DnD.sceneTransitionIntent('现在有谁在场'), false);
  assert.equal(DnD.sceneTransitionIntent('问pip：刚才我在船屋底下被袭击了，你怎么没过来'), false);
  assert.equal(DnD.sceneTransitionIntent('和他们说，坡口出了点麻烦，可能需要支援'), false);
  assert.equal(DnD.sceneTransitionIntent('我不去船屋'), false);
  assert.equal(DnD.sceneTransitionIntent('去船屋怎么走'), false);
  assert.equal(DnD.sceneTransitionIntent('go to the boathouse'), true);
  assert.equal(DnD.sceneTransitionIntent('I do not want to go there'), false);
});

test('prompts: meta questions are detected for status, recap and DM-addressed text', () => {
  const cases = [
    '问一下DM：现在什么情况',
    '问问DM',
    'DM，现在队伍在哪',
    'DM，现在是什么情况',
    'DM，介绍一下故事背景，以及我们3人的背景',
    'DM，我们三人是谁',
    'DM，我们是谁？',
    'DM，我的角色卡是什么',
    'DM，现在我要推门吗',
    '向DM提问：之前发生了什么',
    '（非行动）我想确认一下时间',
    '用地图描述一下',
    '复盘一下',
    '你还记得那个井吗',
    '现在几点了',
    '现在是什么时候',
    '我们都有谁',
    '我们状态怎么样',
    'meta question'
  ];
  for (const text of cases) assert.equal(DnD.isMetaQuestion(text), true, text);
  assert.equal(DnD.isMetaQuestion('我走向北门'), false);
  assert.equal(DnD.isMetaQuestion('我告诉 Maro：井口有动静'), false);
  assert.equal(DnD.isMetaQuestion('先不去了'), false);
  assert.equal(DnD.isMetaQuestion('DM，现在我要推门'), false, 'addressing the DM is not automatically meta');
  assert.equal(DnD.isMetaQuestion('我们什么时候出发'), false, 'party planning is not a meta question');
  assert.equal(DnD.isMetaQuestion('我确认一下门锁了没'), true, 'broad meta cues still pause side cycles');
  assert.equal(DnD.isMetaQuestion('我确认一下门锁了没', {}, { explicit: true }), false, 'ambiguous cues do not hard-lock tools');
  assert.equal(DnD.isMetaQuestion('问一下DM：现在什么情况', {}, { explicit: true }), true);
  assert.equal(DnD.isMetaQuestion('随便聊聊', { ooc: true }), true);

  assert.equal(DnD.metaBlockedTool('tick', {}), 'tick');
  assert.equal(DnD.metaBlockedTool('round', {}), 'round');
  assert.equal(DnD.metaBlockedTool('thread', { action: 'move' }), 'thread');
  assert.equal(DnD.metaBlockedTool('thread', { action: 'list' }), 'thread');
  assert.equal(DnD.metaBlockedTool('contact', { action: 'list' }), 'contact');
  assert.equal(DnD.metaBlockedTool('inventory', { action: 'equip' }), 'inventory equip');
  assert.equal(DnD.metaBlockedTool('inventory', { action: 'list' }), '');
  assert.equal(DnD.metaBlockedTool('read_content', {}), '');
  assert.equal(DnD.metaBlockedTool('get_state', {}), 'get_state');

  assert.equal(DnD.tableTalkBlockedTool('round', { action: 'open' }), '');
  assert.equal(DnD.tableTalkBlockedTool('round', { action: 'status' }), '');
  assert.equal(DnD.tableTalkBlockedTool('round', { action: 'resolve' }), 'round');
  assert.equal(DnD.tableTalkBlockedTool('tick', {}), 'tick');
  assert.equal(DnD.tableTalkBlockedTool('roll_dice', {}), 'roll_dice');
  assert.equal(DnD.tableTalkBlockedTool('inventory', { action: 'list' }), '');
  assert.equal(DnD.tableTalkBlockedTool('inventory', { action: 'equip' }), 'inventory equip');
});

test('prompts: meta and table talk cannot advance the session', () => {
  const game = sampleGame();
  game.scenario = {
    sessionPlan: [
      { id: 's1', number: 1, title: 'Arrival', keyEvents: [] },
      { id: 's2', number: 2, title: 'Temple', keyEvents: [] }
    ]
  };
  game.state.session.planId = 's1';
  const before = game.state.session.number;
  assert.equal(DnD.metaBlockedTool('advance_session', {}), 'advance_session');
  assert.equal(DnD.tableTalkBlockedTool('advance_session', {}), 'advance_session');
  // The app refuses blocked tools before executeTool; simulate that contract so
  // the session state cannot move through a meta/table-talk turn.
  for (const guard of [DnD.metaBlockedTool, DnD.tableTalkBlockedTool]) {
    const blocked = guard('advance_session', {});
    if (!blocked) DnD.executeTool(game, 'advance_session', {}, {});
  }
  assert.equal(game.state.session.number, before);
  assert.equal(game.state.session.planId, 's1');
});

test('prompts: table-talk turns let the DM answer, ask the table, or refuse without advancing state', () => {
  const game = sampleGame();
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: {}, tableTalk: true });
  assert.match(prompt, /本轮是桌边交谈/);
  assert.match(prompt, /直接回答/);
  assert.match(prompt, /拒绝回答/);
  assert.match(prompt, /不要推进时间/);
  assert.match(prompt, /队友\/同伴\/大家\/你们/);
});

test('prompts: table-talk AI replies are conversational, not action declarations', () => {
  const game = threadGame();
  const user = DnD.buildPlayerUserMessage({
    game,
    char: game.characters.kael,
    scene: 'Aelira，Maro，我在前面探路，你们在后面跟着，不要暴露。',
    characterId: 'kael',
    threadId: 'main',
    ask: { mode: 'talk' }
  });
  assert.match(user, /桌边交谈，不是行动轮/);
  assert.match(user, /不要移动、调查、战斗/);
  assert.match(user, /可以修改你本轮尚未结算的行动/);
  assert.match(user, /ACTION:/);
  assert.match(user, /只输出 SAY/);
  assert.doesNotMatch(user, /现在轮到你.*行动/);
  assert.doesNotMatch(user, /INTENT 必须写/);
});

test('prompts: AI player scenes name the speaker before the text', () => {
  const game = threadGame();
  const user = DnD.buildPlayerUserMessage({
    game,
    char: game.characters.mira,
    scene: '我有盔甲，我先进去。',
    characterId: 'mira',
    threadId: 'main',
    ask: { mode: 'talk', sceneLabel: 'Torvald 对你们说；其中“我”指 Torvald' }
  });
  assert.match(user, /## 当前场景（Torvald 对你们说/);
});

test('prompts: AI player only uses equipment on the character sheet', () => {
  const game = threadGame();
  const prompt = DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters.mira,
    content: CONTENT,
    characterId: 'mira'
  });
  assert.match(prompt, /只使用你角色卡 Attacks \/ Inventory \/ Spells/);
  assert.match(prompt, /未列出的物品不属于你/);
  assert.match(prompt, /不要因为 scene 或最近公开事件里别人拿着某物/);
  assert.match(prompt, /如果 scene 或 DM 叙述提到你拿着角色卡上没有的装备/);
});

test('prompts: AI players treat the party as a trusting team when splitting up', () => {
  const game = threadGame();
  const prompt = DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters.mira,
    content: CONTENT,
    characterId: 'mira'
  });
  assert.match(prompt, /相互信任的团队/);
  assert.match(prompt, /不要一个人去做过于危险的行为/);
  assert.match(prompt, /可以.*分头行动/);
  assert.match(prompt, /确保你们能够再次汇合/);
  assert.match(prompt, /汇合地点.*信号.*最晚时间/);
});

test('prompts: AI players focus on the current main problem and avoid aimless checks', () => {
  const game = threadGame();
  const prompt = DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters.mira,
    content: CONTENT,
    characterId: 'mira'
  });
  assert.match(prompt, /抓住重点/);
  assert.match(prompt, /围绕队伍当前面临的主要问题/);
  assert.match(prompt, /避免无意义的打听、争辩和检查/);
  assert.match(prompt, /每次行动前先问/);
});

test('prompts: accepting an NPC request requires a quest even without reward', () => {
  const game = sampleGame();
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: {} });
  assert.match(prompt, /玩家接受 NPC 的具体委托/);
  assert.match(prompt, /quest add/);
  assert.match(prompt, /reward.*可空|reward` 可以留空/);
});

test('prompts: pacing belongs to the players and clocks follow their triggers', () => {
  const game = sampleGame();
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: {} });
  assert.match(prompt, /节奏属于玩家/);
  assert.match(prompt, /不要每轮追加/);
  assert.match(prompt, /单次战斗/);
  assert.match(prompt, /时钟.*剧本/);
  assert.match(prompt, /不要创建剧本未定义的进度时钟/);
});

test('prompts: events follow event -> completion -> cooldown -> next event', () => {
  const game = sampleGame();
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: {} });
  assert.match(prompt, /# 叙事节奏（硬规则）/);
  assert.match(prompt, /事件[\s\S]*完成[\s\S]*收束[\s\S]*下一事件/);
  assert.match(prompt, /收束轮/);
  assert.match(prompt, /不要新增威胁、线索或事件/);
  assert.match(prompt, /收束阶段可以用背景描写暗示/);
  assert.match(prompt, /不要把下一个事件直接推到玩家面前/);
  assert.match(prompt, /只有玩家[\s\S]*选择方向|玩家[\s\S]*选择[\s\S]*才开下一个事件/);
});

test('prompts: the scenario screen is injected far enough to include the hub pacing section', () => {
  const game = sampleGame();
  const content = {
    files: {
      ...CONTENT.files,
      'dm/screen.md': `# DM Screen\n${'x'.repeat(2000)}\n## 玩家节奏（重要）\n接下来你们想去哪里/做什么？`
    }
  };
  const prompt = DnD.buildDMSystemPrompt({ game, content, settings: { contextMode: 'standard', contentInjection: 'retrieval' } });
  assert.match(prompt, /玩家节奏/);
  assert.match(prompt, /接下来你们想去哪里/);
});

test('prompts: a resolved scene returns to the hub instead of queuing the next key event', () => {
  const game = sampleGame();
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: {} });
  assert.match(prompt, /场景收束后回到 hub/);
  assert.match(prompt, /接下来你们想去哪里/);
  assert.match(prompt, /关键事件.*队列|不要按列表顺序自动推进/);
  assert.match(prompt, /支线.*不默认.*今天/);
  assert.match(prompt, /安全\/hub 场景.*不要.*风险/);
});

test('prompts: new campaign kickoff requires round open', () => {
  const game = sampleGame();
  const message = DnD.buildKickoffMessage(game);
  assert.match(message, /round open/);
  assert.match(message, /handoff/);
  assert.match(message, /不要只写叙述/);
});

test('prompts: AI player gets scenario background without DM notes', () => {
  const game = threadGame();
  game.state.campaign.premise = 'Greyford is under siege by Morkan Ash.';
  game.state.campaign.tone = 'Autumn rain, muddy roads, real stakes.';
  game.state.dmNotes = 'SECRET_DM_NOTE_DO_NOT_LEAK';
  game.worldviewId = 'blackmarsh';
  const prompt = DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters.mira,
    content: CONTENT,
    characterId: 'mira'
  });
  assert.match(prompt, /## 世界背景/);
  assert.match(prompt, /Greyford is under siege by Morkan Ash/);
  assert.match(prompt, /Autumn rain, muddy roads/);
  assert.match(prompt, /你就是这名玩家/);
  assert.doesNotMatch(prompt, /玩家可见/);
  assert.doesNotMatch(prompt, /代管/);
  assert.doesNotMatch(prompt, /SECRET_DM_NOTE_DO_NOT_LEAK/);
  assert.doesNotMatch(prompt, /Blackmarsh/);
});

test('prompts: AI players may observe and stay brief', () => {
  const game = threadGame();
  const prompt = DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters.mira,
    content: CONTENT,
    characterId: 'mira'
  });
  assert.match(prompt, /可以旁观/);
  assert.match(prompt, /观察、等待、按兵不动/);
  assert.match(prompt, /不需要 PASS 之类的特殊格式/);
  const user = DnD.buildPlayerUserMessage({
    game, char: game.characters.mira, characterId: 'mira', scene: 'The road waits.'
  });
  assert.match(user, /如果你选择旁观\/等待/);
});

test('prompts: DM does not assign human equipment to AI players', () => {
  const game = threadGame();
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: {} });
  assert.match(prompt, /叙述 AI 玩家时只用其角色卡/);
  assert.match(prompt, /不要把人类角色的武器\/装备写给 AI/);
});

test('prompts: DM does not infer absent party members current location from old errands', () => {
  const prompt = DnD.buildDMSystemPrompt({ game: threadGame(), content: CONTENT, settings: {} });
  assert.match(prompt, /玩家问起不在当前线的角色时/);
  assert.match(prompt, /不要用旧行程推断对方现在的位置或状态/);
  assert.match(prompt, /不知道就说不知道/);
});

test('prompts: pending merges and arrivals are surfaced to the DM', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.pendingArrivals = ['mira'];
  game.state.threads.push(DnD.normalizeThread({
    id: 'side-merge',
    name: '北巷',
    kind: 'side',
    location: 'North Alley',
    present: [],
    clock: main.clock,
    pendingMergeInto: main.id
  }));
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: {} });
  assert.match(prompt, /待汇合/);
  assert.match(prompt, /thread merge/);
  assert.match(prompt, /汇合到达/);
  assert.match(prompt, /叙述到达后.*round open/);
  assert.match(prompt, /不要只叙述就结束/);
  assert.match(prompt, /Mira/);
});

test('prompts: travel is a 60-minute montage with DM-scheduled encounters', () => {
  const game = threadGame();
  DnD.worldWrite(game, {
    path: 'world/routes/orlane-hookhill.md', kind: 'route', title: 'Orlane Road',
    summary: 'Mud road', body: 'A day of mud.',
    meta: { id: 'orlane-hookhill', from: 'Stonebridge', to: 'Hookhill', minutes: 600, danger: 'unsafe', encounterChance: 10, legMinutes: 120 }
  }, { actor: 'dm1', threadId: 'main' });
  const main = DnD.mainThreadOf(game);
  main.location = 'Stonebridge';
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  assert.ok(DnD.journeyForThread(game, 'main'));
  const dm = DnD.buildDMSystemPrompt({ game, content: {}, settings: {} });
  assert.match(dm, /当前旅行：/);
  assert.match(dm, /已走 .*参考分钟/);
  assert.match(dm, /旅行进度是队伍的真实位置/);
  assert.match(dm, /事件重复自检/);
  assert.match(dm, /DM-only 遭遇参考/);
  assert.match(dm, /60 分钟/);
  assert.match(dm, /travel_minutes/);
  assert.match(dm, /roll_dice/);
  assert.match(dm, /时间和路程只在 round resolve 结算/);
  assert.match(dm, /duration_minutes.*当前线.*时钟|时钟.*精确前进/);
  const player = DnD.buildPlayerUserMessage({
    game, char: game.characters.kael, scene: 'The road.', characterId: 'kael'
  });
  assert.doesNotMatch(player, /encounterChance|encounterIntervalMinutes/);
});

test('prompts: DM keeps event clocks internal but time/location public', () => {
  const game = threadGame();
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: {} });
  assert.match(prompt, /事件时钟/);
  assert.match(prompt, /不要直接复述数字/);
  assert.match(prompt, /0\/4/);
  assert.match(prompt, /时间、日期、地点、天气是公开信息/);
  assert.match(prompt, /round open.*scene.*可以写清时间/);
  assert.match(prompt, /顶部状态栏/);
});

test('prompts: round scene is complete and handoff only adds new information', () => {
  assert.match(DnD.DM_PROTOCOL, /handoff/);
  assert.match(DnD.DM_PROTOCOL, /不要复述 scene/);
  assert.match(DnD.DM_PROTOCOL, /所有.*信息.*scene/);
  const prompt = DnD.buildDMSystemPrompt({ game: threadGame(), content: CONTENT, settings: {} });
  assert.match(prompt, /handoff/);
  assert.match(prompt, /scene \+ handoff 就是完整开场/);
  assert.doesNotMatch(prompt, /最终文本只补充结果\/收尾/);
});

test('prompts: round question/options are the player action prompt source', () => {
  assert.match(DnD.DM_PROTOCOL, /问题\/行动选项放 `question` \/ `options`/);
  assert.match(DnD.DM_PROTOCOL, /玩家 UI 会在对话里的行动提示卡显示/);
  assert.match(DnD.DM_PROTOCOL, /不会自动发送/);
  const prompt = DnD.buildDMSystemPrompt({ game: threadGame(), content: CONTENT, settings: {} });
  assert.match(prompt, /问题\/行动选项放 question\/options/);
  assert.match(prompt, /点击只预填输入框/);
  assert.match(prompt, /选项只是建议，不是限制/);
  assert.match(prompt, /选项之外的行动/);
  const roundTool = DnD.DM_TOOLS.find((tool) => tool.function?.name === 'round');
  const props = roundTool.function.parameters.properties;
  assert.match(props.question.description, /玩家 UI 会显示/);
  assert.match(props.options.description, /玩家 UI 会显示/);
  assert.match(props.options.description, /选项之外的行动/);
  assert.match(props.handoff.description, /只写 scene 没有的新信息/);

  const game = threadGame();
  const aiUser = DnD.buildPlayerUserMessage({
    game,
    char: game.characters.mira,
    scene: '门开着。',
    characterId: 'mira',
    threadId: 'main',
    ask: { mode: 'declare', question: '你做什么？', options: ['推门', '听动静'] }
  });
  assert.match(aiUser, /这些选项只是建议，不是限制/);
  assert.match(aiUser, /选项之外的行动/);
});

test('prompts: standing up clears prone via round next', () => {
  assert.match(DnD.DM_PROTOCOL, /stand_up:true/);
  assert.match(DnD.DM_PROTOCOL, /起身 \/ prone/);
  const roundTool = DnD.DM_TOOLS.find((tool) => tool.function?.name === 'round');
  assert.match(roundTool.function.parameters.properties.stand_up.description, /prone/);
});

test('prompts: DM reviews actions against the equipment sheet', () => {
  const game = threadGame();
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: {} });
  assert.match(prompt, /审查任何角色的行动时/);
  assert.match(prompt, /\[装备核对\]/);
  assert.match(prompt, /角色卡 Attacks\/Inventory 里/);
});

test('prompts: table talk asks players within one line, without distance limits', () => {
  const game = threadGame();
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: {}, tableTalk: true });
  assert.match(prompt, /同一分线内/);
  assert.match(prompt, /不受角色距离/);
  assert.match(prompt, /不要用“她听不见/);
  assert.match(prompt, /不同分线不能直接交流/);
});

test('prompts: retrieval content stays on demand, full injection includes secrets, player never gets them', () => {
  const game = sampleGame();
  game.players.kael = { controller: 'ai', enabled: true, api: null };
  const dmPrompt = DnD.buildDMSystemPrompt({
    game,
    content: CONTENT,
    settings: { contextMode: 'standard', contentInjection: 'retrieval' }
  });
  assert.match(dmPrompt, /# 内容索引/);
  assert.match(dmPrompt, /dm\/orlane-secrets\.md/);
  assert.doesNotMatch(dmPrompt, /SECRET_TRUTH_DO_NOT_LEAK/);
  assert.match(dmPrompt, /SCREEN_TEXT/);
  assert.doesNotMatch(dmPrompt, /ADVENTURE_TEXT/);
  assert.match(dmPrompt, /Kael/);
  assert.match(dmPrompt, /round open/);

  const fullPrompt = DnD.buildDMSystemPrompt({
    game,
    content: CONTENT,
    settings: { contextMode: 'standard', contentInjection: 'full' }
  });
  assert.match(fullPrompt, /SECRET_TRUTH_DO_NOT_LEAK/);
  assert.match(fullPrompt, /ADVENTURE_TEXT/);

  const playerPrompt = DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters.kael,
    content: CONTENT,
    characterId: 'kael'
  });
  assert.doesNotMatch(playerPrompt, /SECRET_TRUTH_DO_NOT_LEAK/);
  assert.doesNotMatch(playerPrompt, /ADVENTURE_TEXT/);
  assert.match(playerPrompt, /SAY/);
  assert.match(playerPrompt, /Kael/);
  assert.match(playerPrompt, /KAEL_KNOWS_THIS/);
  assert.doesNotMatch(playerPrompt, /OTHER_PLAYER_MEMORY/);
  assert.doesNotMatch(playerPrompt, /SECRET_TRUTH_DO_NOT_LEAK/);

  const scene = 'You stand before a locked door.';
  const user = DnD.buildPlayerUserMessage({ game, char: game.characters.kael, scene, characterId: 'kael' });
  assert.match(user, /locked door/);
  assert.doesNotMatch(user, /SECRET_TRUTH_DO_NOT_LEAK/);
});

test('prompts: AI players see the canonical shared quest list without DM notes', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add',
    id: 'shared-prompt-job',
    title: 'Shared Prompt Job',
    stages: 'A\nB',
    notes: 'DM_SECRET_QUEST_NOTE'
  }, { content: CONTENT });
  const user = DnD.buildPlayerUserMessage({
    game,
    char: game.characters.mira,
    scene: 'The dock is quiet.',
    characterId: 'mira',
    threadId: main.id
  });
  assert.match(user, /队伍当前任务/);
  assert.match(user, /Shared Prompt Job/);
  assert.match(user, /A/);
  assert.doesNotMatch(user, /DM_SECRET_QUEST_NOTE/);
});

test('prompts: shop cards use a compact format for AI players and DM history', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.pushChat(game, {
    role: 'shop',
    threadId: main.id,
    text: 'Emberhand Smithy（Dagna Emberhand）的出售目录（2 项）',
    meta: {
      vendor: 'Dagna Emberhand',
      store: 'Emberhand Smithy',
      location: 'Greyford',
      kind: 'sells',
      items: [
        { name: 'Greyford Watch Spear', description: '民兵制式长矛', price: '2 gp' },
        { name: 'Potion of Healing', description: '恢复 2d4+2 HP', price: '50 gp' }
      ]
    }
  });
  const user = DnD.buildPlayerUserMessage({
    game,
    char: game.characters.mira,
    scene: 'The smith waits.',
    characterId: 'mira',
    threadId: main.id
  });
  assert.match(user, /\[商店目录·出售\] Emberhand Smithy · Dagna Emberhand · Greyford/);
  assert.match(user, /Greyford Watch Spear｜2 gp｜民兵制式长矛/);
  assert.doesNotMatch(user, /====|商品目录卡/);
  const history = DnD.buildDMHistory(game, { historyLimit: 10 }, { threadId: main.id });
  assert.ok(history.some((m) => (
    /\[商店目录·出售\]/.test(m.content) && /Potion of Healing｜50 gp/.test(m.content)
  )));
});

test('prompts: DM protocol and schema route merchant catalogs through shop', () => {
  assert.match(DnD.DM_PROTOCOL, /# 商店与交易/);
  assert.match(DnD.DM_PROTOCOL, /先用 `shop`/);
  assert.match(DnD.DM_PROTOCOL, /不扣钱、不增物/);
  const shop = DnD.DM_TOOLS.find((tool) => tool.function?.name === 'shop');
  assert.ok(shop, 'shop tool schema');
  assert.match(shop.function.description, /不扣钱/);
  assert.match(shop.function.description, /世界文件/);
  assert.deepEqual(Array.from(shop.function.parameters.required), ['vendor', 'items']);
});

test('prompts: scenario player identity is injected into DM and AI player prompts', () => {
  const game = threadGame();
  game.state.campaign.playerIdentity = 'The party are Greyford freemen: they answer only to the Ironcliff Council and cannot be conscripted by the town.';
  const dm = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: {} });
  assert.match(dm, /# 玩家身份/);
  assert.match(dm, /Greyford freemen/);
  assert.match(dm, /具体权限以这段文字为准/);
  const ai = DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters.mira,
    content: CONTENT,
    characterId: 'mira'
  });
  assert.match(ai, /## 你的身份/);
  assert.match(ai, /Greyford freemen/);
  assert.match(ai, /不要替队伍接受未经同意的安排/);
});

test('prompts: DM history keeps player and roll messages', () => {
  const game = sampleGame();
  DnD.pushChat(game, { role: 'player', characterId: 'kael', author: 'Kael', text: 'I open the door.' });
  const record = DnD.rollDice('1d20+5', { reason: 'open door', rng: () => 10 });
  DnD.pushRoll(game, record);
  DnD.pushChat(game, { role: 'dm', text: 'The door creaks open.' });
  const history = DnD.buildDMHistory(game, { historyLimit: 10 });
  assert.equal(history.at(-1).role, 'assistant');
  assert.match(history[0].content, /I open the door/);
  assert.ok(history.some((m) => /掷骰/.test(m.content)));
});

test('text: reasoning blocks are stripped before play', () => {
  assert.equal(DnD.stripReasoningText('visible'), 'visible');
  assert.equal(DnD.stripReasoningText('hidden chain</think>SAY: hello'), 'SAY: hello');
  assert.equal(DnD.stripReasoningText('<thinking>plan</thinking>SAY: hello'), 'SAY: hello');
  assert.equal(DnD.stripReasoningText('<think>a</think>DO: run<think>b</think>'), 'DO: run');
});

test('plans: AI plans stay private to the DM and the player, and can be parsed from replies', () => {
  const game = threadGame();
  let res = DnD.executeTool(game, 'plan', {
    action: 'set',
    character_id: 'mira',
    goal: 'Find the north gate',
    next: 'Ask the guard about the bell',
    risks: 'The guard may call for help'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.plans.mira.goal, 'Find the north gate');
  assert.equal(game.plans.mira.risks, 'The guard may call for help');

  const dmPrompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: { contextMode: 'standard' } });
  assert.match(dmPrompt, /AI 玩家当前计划/);
  assert.match(dmPrompt, /Find the north gate/);
  const playerPrompt = DnD.buildPlayerSystemPrompt({ game, char: game.characters.mira, content: CONTENT, characterId: 'mira' });
  assert.match(playerPrompt, /你当前的计划/);
  assert.match(playerPrompt, /Ask the guard about the bell/);
  assert.match(playerPrompt, /The guard may call for help/);
  const humanPrompt = DnD.buildPlayerSystemPrompt({ game, char: game.characters.kael, content: CONTENT, characterId: 'kael' });
  assert.doesNotMatch(humanPrompt, /Find the north gate/);

  const parsed = DnD.parsePlayerPlan('SAY: North.\n<plan_json>{"goal":"Cross the river","next":"Steal a boat","risks":"The boat may be guarded"}</plan_json>', {
    characterId: 'mira',
    threadId: 'main'
  });
  assert.equal(parsed.plan.goal, 'Cross the river');
  assert.equal(parsed.plan.next, 'Steal a boat');
  assert.equal(parsed.plan.risks, 'The boat may be guarded');
  assert.doesNotMatch(parsed.text, /plan_json/);

  res = DnD.executeTool(game, 'plan', { action: 'list' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /Find the north gate/);
  res = DnD.executeTool(game, 'plan', { action: 'clear', character_id: 'mira' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.plans.mira, undefined);
});

test('prompts: meta turns hide other thread summaries from the DM context', () => {
  const game = threadGame();
  DnD.executeTool(game, 'thread', { action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley' }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  side.summary = 'SIDE_LINE_SECRET_SUMMARY';

  const normal = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: { contextMode: 'standard' } });
  assert.match(normal, /SIDE_LINE_SECRET_SUMMARY/);
  assert.match(normal, /只叙述当前线/);

  const meta = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: { contextMode: 'standard' }, meta: true });
  assert.doesNotMatch(meta, /SIDE_LINE_SECRET_SUMMARY/);
  assert.match(meta, /分线表只列出当前线/);
});

test('prompts: stable content precedes the cache marker and dynamic state follows it', () => {
  const game = sampleGame();
  const prompt = DnD.buildDMSystemPrompt({
    game,
    content: CONTENT,
    settings: { contextMode: 'standard', contentInjection: 'retrieval', contentBriefChars: 4000 }
  });
  assert.ok(prompt.includes(DnD.PROMPT_CACHE_MARKER));
  const [stable, dynamic] = prompt.split(DnD.PROMPT_CACHE_MARKER);
  assert.match(stable, /# 内容索引/);
  assert.match(stable, /# DM 速查/);
  assert.match(stable, /SCREEN_TEXT/);
  assert.doesNotMatch(stable, /"activeThreadId"/);
  assert.match(dynamic, /# 当前战役状态/);
  assert.match(dynamic, /# 世界时钟/);
  assert.match(dynamic, /# 分线/);
  assert.match(dynamic, /meta\/现状\/复盘也只按当前线回答/);
  assert.doesNotMatch(dynamic, /# 内容索引/);

  const digest = DnD.stateDigest(game.state);
  assert.equal('updatedAt' in digest.campaign, false);
  assert.equal('createdAt' in digest.campaign, false);
  assert.equal('lastWorldTurnAt' in digest.world, false);
  assert.equal('updatedAt' in digest.threads[0], false);
});

test('prompts: the world clock is factual and environment must match time and season', () => {
  const game = sampleGame();
  game.state.world.minute = 899;
  game.state.world.timeOfDay = 'afternoon';
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: { contextMode: 'standard' } });
  assert.match(prompt, /世界时钟是事实信息/);
  assert.match(prompt, /环境的描述（光照、NPC 日常行动等）需要与当前所处的时间、季节相符/);
  assert.doesNotMatch(prompt, /天还亮着（黄昏约/);
});

test('content brief: injects scene-relevant sections and leaves the rest on demand', () => {
  const game = sampleGame();
  const content = {
    files: {
      'dm/adventure.md': '# Adventure\nOPENING_TEXT',
      'dm/screen.md': '# Screen\nSCREEN_TEXT',
      'dm/gazetteer.md': [
        '# Gazetteer',
        '',
        '## Stonebridge',
        '',
        'BRIDGE_TOWN_TEXT',
        '',
        '## Far Keep',
        '',
        'FAR_KEEP_TEXT'
      ].join('\n'),
      'dm/orlane-secrets.md': [
        '# Secrets',
        '',
        '## Far Keep',
        '',
        'FAR_SECRET_TEXT',
        '',
        '## Stonebridge',
        '',
        'BRIDGE_SECRET_TEXT'
      ].join('\n')
    }
  };
  const brief = DnD.contentBriefText(game, content, { mode: 'standard', budgetChars: 5000 });
  assert.match(brief.text, /BRIDGE_TOWN_TEXT/);
  assert.match(brief.text, /BRIDGE_SECRET_TEXT/);
  assert.doesNotMatch(brief.text, /FAR_SECRET_TEXT/);
  assert.doesNotMatch(brief.text, /FAR_KEEP_TEXT/);
  assert.ok(brief.omitted.includes('dm/orlane-secrets.md') === false);

  const prompt = DnD.buildDMSystemPrompt({
    game,
    content,
    settings: { contextMode: 'standard', contentInjection: 'retrieval', contentBriefChars: 5000 }
  });
  assert.match(prompt, /# 内容索引/);
  assert.match(prompt, /dm\/orlane-secrets\.md/);
  assert.doesNotMatch(prompt, /FAR_SECRET_TEXT/);
});

test('player reply: SAY/DO are displayed in two paragraphs and INTENT stays private', () => {
  const reply = DnD.parsePlayerReply('SAY: 你好。\nDO: 我挥手。\nINTENT: 试探对方。');
  assert.equal(reply.say, '你好。');
  assert.equal(reply.do, '我挥手。');
  assert.equal(reply.intent, '试探对方。');
  assert.match(reply.display, /\*\*SAY\*\*\n你好。/);
  assert.match(reply.display, /\*\*DO\*\*\n我挥手。/);
  assert.doesNotMatch(reply.display, /试探对方/);
  assert.match(reply.dm, /INTENT: 试探对方/);

  const inline = DnD.parsePlayerReply('SAY: "走。"DO: 我转身。INTENT: 离开这里。');
  assert.equal(inline.say, '"走。"');
  assert.equal(inline.do, '我转身。');
  assert.equal(inline.intent, '离开这里。');

  const combat = DnD.parsePlayerReply('MOVE: 靠近门。\nACTION: 推门。\nBONUS: none\nINTENT: 找掩护。');
  assert.match(combat.do, /MOVE: 靠近门/);
  assert.match(combat.do, /ACTION: 推门/);
  assert.doesNotMatch(combat.do, /BONUS/);

  const targeted = DnD.parsePlayerReply('SAY: 你举灯。\nDO: 我指向门口。\nTARGET: kael\nINTENT: 让他先走。');
  assert.equal(targeted.target, 'kael');
  assert.doesNotMatch(targeted.do, /TARGET/);
  assert.doesNotMatch(targeted.display, /TARGET/);

  const vote = DnD.parsePlayerReply('CHOICE: 北巷\nREASON: 更安全。', { mode: 'decision' });
  assert.equal(vote.choice, '北巷');
  assert.equal(vote.reason, '更安全。');
  assert.match(vote.display, /\*\*CHOICE\*\*\n北巷/);
  assert.match(vote.display, /\*\*REASON\*\*\n更安全。/);

  const fallback = DnD.parsePlayerReply('我直接推门进去。');
  assert.equal(fallback.display, '我直接推门进去。');
  assert.equal(fallback.say, '');

  const game = sampleGame();
  DnD.pushChat(game, {
    role: 'ai-player',
    author: 'Kael',
    characterId: 'kael',
    text: [reply.say, reply.do].join('\n\n'),
    meta: { say: reply.say, do: reply.do, intent: reply.intent }
  });
  const history = DnD.buildDMHistory(game, { historyLimit: 10, historyBudgetChars: 30000 }, { threadId: 'main' });
  const aiMessage = history.find((entry) => /Kael/.test(String(entry.content)));
  assert.ok(aiMessage);
  assert.match(aiMessage.content, /SAY: 你好/);
  assert.match(aiMessage.content, /DO: 我挥手/);
  assert.match(aiMessage.content, /INTENT（仅 DM 可见/);
  assert.match(aiMessage.content, /试探对方/);
});

test('player prompt: requires a concrete plan in INTENT and accepts PLAN as an alias', () => {
  const game = threadGame();
  const prompt = DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters.mira,
    content: CONTENT,
    characterId: 'mira',
    threadId: 'main'
  });
  assert.match(prompt, /每次回复都必须给出 INTENT/);
  assert.match(prompt, /2–3 句/);
  assert.match(prompt, /目标、步骤、风险\/退路/);
  assert.match(prompt, /## 扮演与语气/);
  assert.match(prompt, /可以开玩笑/);
  assert.match(prompt, /Personality \/ Notes \/ Background/);
  assert.match(prompt, /不要把所有人都写成同一种理性助手/);
  const user = DnD.buildPlayerUserMessage({
    game,
    char: game.characters.mira,
    scene: '这是计划会议：你们要决定下一步。',
    characterId: 'mira',
    threadId: 'main'
  });
  assert.match(user, /## 计划要求/);
  assert.match(user, /INTENT 必须写/);
  const parsed = DnD.parsePlayerReply('SAY: 我建议先查井。\nDO: 摊开地图。\nPLAN: 先去集市井，再回塔问 Ramne。');
  assert.equal(parsed.intent, '先去集市井，再回塔问 Ramne。');
  assert.doesNotMatch(parsed.display, /集市井/);
  assert.match(parsed.dm, /PLAN:/);
});

test('prompts: current session exposes events, checks and attached enemies', () => {
  const game = sampleGame();
  game.scenario = { sessionPlan: [{
    id: 's1', number: 1, title: 'Gate', summary: 'Arrive',
    keyEvents: [{ id: 'gate', label: 'Gate', description: 'A gate at dusk; location: south road.', xp: 25 }],
    keyChecks: [{ id: 'insight', label: 'Read guard', type: 'check', ability: 'wis', skill: 'insight', dc: 14, eventId: 'gate' }],
    keyEnemies: [{ id: 'guards', label: 'Guards', eventId: 'gate', trigger: 'Combat if forced.', count: 2, role: 'standard', hp: 13, ac: 13, attacks: [] }],
    fallback: { xp: { none: 0 }, dc: { medium: 15 }, enemy: {} }
  }] };
  game.state.session.planId = 's1';
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: { contextMode: 'standard' } });
  assert.match(prompt, /# 当前 session/);
  assert.match(prompt, /关键事件（参考节拍，不是必做清单；事件不是队列，不要按列表顺序自动推进；/);
  assert.match(prompt, /事件未发生不发放 XP/);
  assert.doesNotMatch(prompt, /A gate at dusk/);
  assert.match(prompt, /Combat if forced/);
  assert.match(prompt, /# 队伍 XP/);
  assert.doesNotMatch(prompt, /整本 sessionPlan/);
});

test('prompts: XP section names level-up-ready characters and the boundary action', () => {
  const game = sampleGame();
  const id = (game.state.party && game.state.party[0]) || Object.keys(game.characters)[0];
  game.characters[id].xp = 300;
  game.state.party = [id];
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: { contextMode: 'standard' } });
  assert.match(prompt, /# 队伍 XP/);
  assert.match(prompt, /升级边界：/);
  assert.match(prompt, /先逐个调用 character levelup，再 round open/);
});

test('prompts: old saves without a session plan say they cannot advance', () => {
  const game = sampleGame();
  assert.ok(!game.scenario);
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: { contextMode: 'standard' } });
  assert.match(prompt, /本剧本未定义 sessionPlan；只能停留在当前 session；请让剧本专家补充。/);

  const mismatch = sampleGame();
  mismatch.scenario = { sessionPlan: [{ id: 's1', number: 1, title: 'Arrival', keyEvents: [] }] };
  mismatch.state.session.planId = 'missing';
  mismatch.state.session.number = 9;
  mismatch.state.session.title = 'Elsewhere';
  const mismatchPrompt = DnD.buildDMSystemPrompt({ game: mismatch, content: CONTENT, settings: { contextMode: 'standard' } });
  assert.match(mismatchPrompt, /本剧本未定义 sessionPlan；只能停留在当前 session；请让剧本专家补充。/);
});

test('prompts: experts know progression and sessionPlan', () => {
  assert.match(DnD.Scenario.systemPrompt(), /sessionPlan/);
  assert.match(DnD.Scenario.systemPrompt(), /description/);
  const characterPrompt = DnD.Character.systemPrompt();
  assert.match(characterPrompt, /progression/);
  assert.match(characterPrompt, /创建、校验、修改、修复角色卡时都要按种族与职业补全 progression/);
  assert.match(characterPrompt, /只是结构示例/);
  assert.match(characterPrompt, /必须按覆盖范围写满每一级/);
  assert.match(characterPrompt, /子职等级：Cleric \/ Sorcerer \/ Warlock 1；Druid \/ Wizard 2；Barbarian \/ Bard \/ Fighter \/ Monk \/ Paladin \/ Ranger \/ Rogue 3/);
  assert.match(characterPrompt, /ASI 等级：多数职业 4 \/ 8 \/ 12 \/ 16 \/ 19；Fighter 额外 6 \/ 14；Rogue 额外 10/);
  assert.match(characterPrompt, /Pact Magic/);
  assert.match(characterPrompt, /Extra Attack（Barbarian \/ Fighter \/ Monk \/ Paladin \/ Ranger 5 级；Fighter 11 \/ 20 级）/);
  assert.match(characterPrompt, /龙裔吐息伤害在 5 \/ 11 \/ 17 级提升/);
  assert.match(characterPrompt, /写进对应 entry 的 features/);
  assert.match(characterPrompt, /spells\.known 或 features/);
  assert.match(characterPrompt, /没有升级特性的种族不要编/);
  assert.match(characterPrompt, /3 级法师 \{ "1": 4, "2": 2 \}/);
  assert.match(characterPrompt, /1 级 Paladin\/Ranger 留空对象/);
  assert.match(characterPrompt, /提升前的 CON 调整值/);
  assert.match(characterPrompt, /id 用稳定短键（子职固定用 "subclass"）/);
  assert.match(characterPrompt, /"id": "subclass"/);
  assert.match(characterPrompt, /Artificer 视为 half caster/);

  const schemaBlock = characterPrompt.match(/## 角色 JSON 结构\n```json\n([\s\S]*?)\n```/);
  assert.ok(schemaBlock, 'character schema block');
  const schema = JSON.parse(schemaBlock[1]);
  assert.deepEqual(schema.progression['2'].spells.slots, {});

  const levelUpPrompt = DnD.Character.levelUpPrompt({ characterId: 'kael', toLevel: 2, entry: { choices: [] } });
  assert.match(levelUpPrompt, /choices/);
  assert.match(levelUpPrompt, /entry\.features 已包含种族特性的升级描述/);
  assert.match(levelUpPrompt, /不要新增 entry 未列出的特性或法术/);
  assert.match(levelUpPrompt, /属性提升 choice/);
  assert.match(levelUpPrompt, /"str": 2/);
  assert.match(levelUpPrompt, /子职 choice/);
});
