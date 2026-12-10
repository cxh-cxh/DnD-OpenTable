import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './helpers/core-harness.mjs';
import { createFixtures } from './helpers/fixtures.mjs';

const { DnD } = loadCore();
const { sampleGame } = createFixtures(DnD);

test('encyclopedia: normalization dedupes, maps categories and protects ids', () => {
  const entries = DnD.normalizeEncyclopedia([
    { id: 'same', term: '银帆航运公会', category: '帮派', description: 'd1', aliases: ['银帆公会', '银帆航运公会'] },
    { id: 'same', term: '《银帆航运公会》', category: '组织', description: 'duplicate' },
    { id: 'same', term: '银帆公会', category: '组织', description: 'alias duplicate' },
    { id: 'same', term: '北岸封印', category: '封印', description: 'd2' },
    { term: '', category: '地点', description: 'bad' },
    { term: '常识', category: '地点', description: '' }
  ]);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].category, '组织');
  assert.deepEqual(Array.from(entries[0].aliases), ['银帆公会']);
  assert.equal(entries[1].category, '事件');
  assert.equal(entries[1].id, 'same-2');
  assert.equal(DnD.normalizeEncyclopediaCategory('faction'), '组织');
  assert.equal(DnD.normalizeEncyclopediaCategory('封印'), '事件');
  assert.equal(DnD.normalizeEncyclopediaCategory('bogus'), '其他');
  assert.equal(DnD.normalizeEncyclopediaCategory(''), '其他');
});

test('encyclopedia: distinct terms with the same explicit id get a suffix', () => {
  const entries = DnD.normalizeEncyclopedia([
    { id: 'same', term: 'Alpha', description: 'a' },
    { id: 'same', term: 'Beta', description: 'b' }
  ]);
  assert.equal(entries[0].id, 'same');
  assert.equal(entries[1].id, 'same-2');
});

test('encyclopedia: long descriptions, caps and aliases are clamped', () => {
  const [entry] = DnD.normalizeEncyclopedia([{
    term: 'Long',
    description: 'x'.repeat(1300),
    aliases: ['a', 'a', 'b', 'c', 'd', 'e', 'f', 'g']
  }]);
  assert.equal(entry.description.length, 1200);
  assert.equal(entry.aliases.length, 6);
  const many = DnD.normalizeEncyclopedia(Array.from({ length: 501 }, (_, i) => ({
    term: `Entry ${i}`,
    description: 'd'
  })));
  assert.equal(many.length, 500);
});

test('encyclopedia: find and search match term, alias, description and category', () => {
  const game = sampleGame();
  game.state.encyclopedia = DnD.normalizeEncyclopedia([
    { term: '银帆航运公会', category: '组织', description: '雾港的主要航运组织。', aliases: ['银帆公会'] },
    { term: '北岸封印', category: '事件', description: '旧神战争留下的封印。' }
  ]);
  assert.equal(DnD.encyclopediaFind(game, '银帆公会').term, '银帆航运公会');
  assert.equal(DnD.encyclopediaSearch(game, { query: '航运' }).length, 1);
  assert.equal(DnD.encyclopediaSearch(game, { query: '旧神' }).length, 1);
  assert.equal(DnD.encyclopediaSearch(game, { category: '事件' }).length, 1);
  assert.equal(DnD.encyclopediaSearch(game, { query: '不存在' }).length, 0);
});

test('encyclopedia: state defaults and summaries stay lightweight', () => {
  const defaults = DnD.ensureCampaign({}).encyclopedia;
  assert.equal(Array.isArray(defaults), true);
  assert.deepEqual(Array.from(defaults), []);
  const game = sampleGame();
  game.state.encyclopedia = DnD.normalizeEncyclopedia([
    { term: '雾港', category: '地点', description: '北岸港口城市。' }
  ]);
  assert.equal(DnD.compactState(game.state).encyclopedia, undefined);
  assert.doesNotMatch(JSON.stringify(DnD.stateDigest(game.state, {})), /雾港/);
});

function addEntry(game, overrides) {
  return DnD.executeTool(game, 'encyclopedia', {
    action: 'add',
    term: '银帆航运公会',
    category: '组织',
    description: '雾港的主要航运组织，控制着北岸的贸易航线。',
    ...(overrides || {})
  });
}

test('encyclopedia: add writes one entry and one thread-scoped card', () => {
  const game = sampleGame();
  const res = addEntry(game);
  assert.equal(res.ok, true, res.result);
  assert.equal(game.state.encyclopedia.length, 1);
  const card = game.chat.find((m) => m.role === 'encyclopedia');
  assert.equal(card.text, '百科全书已添加条目：银帆航运公会');
  assert.equal(card.meta.entryId, game.state.encyclopedia[0].id);
  assert.equal(card.meta.category, '组织');
  assert.equal(card.threadId, 'main');
  assert.equal(card.witnesses, null);
  assert.equal(card.meta.includeInHistory, false);
  assert.equal(DnD.buildDMHistory(game, {}, { threadId: 'main' })
    .some((m) => String(m.content).includes('百科全书已添加条目')), false);
});

test('encyclopedia: add records the ctx thread id on the entry and the card', () => {
  const game = sampleGame();
  const res = DnD.executeTool(game, 'encyclopedia', {
    action: 'add',
    term: '银帆航运公会',
    category: '组织',
    description: '雾港的主要航运组织，控制着北岸的贸易航线。'
  }, { threadId: 'main' });
  assert.equal(res.ok, true, res.result);
  assert.equal(game.state.encyclopedia[0].threadId, 'main');
  const card = game.chat.find((m) => m.role === 'encyclopedia');
  assert.equal(card.threadId, 'main');
});

test('encyclopedia: add refuses a full encyclopedia', () => {
  const game = sampleGame();
  game.state.encyclopedia = DnD.normalizeEncyclopedia(Array.from({ length: 500 }, (_, i) => ({
    term: `Entry ${i}`,
    description: 'd'
  })));
  assert.equal(game.state.encyclopedia.length, 500);
  const res = addEntry(game, { term: 'Overflow', description: 'd' });
  assert.equal(res.ok, false);
  assert.match(res.result, /full/);
});

test('encyclopedia: duplicate add is idempotent across term, punctuation and aliases', () => {
  const game = sampleGame();
  addEntry(game, { aliases: ['银帆公会'] });
  const again = addEntry(game, { term: '《银帆航运公会》', aliases: [] });
  assert.equal(again.ok, true);
  assert.match(again.result, /已存在/);
  assert.equal(again.duplicate, true);
  const aliasAgain = addEntry(game, { term: '银帆公会' });
  assert.equal(aliasAgain.ok, true);
  assert.match(aliasAgain.result, /已存在/);
  assert.equal(game.state.encyclopedia.length, 1);
  assert.equal(game.chat.filter((m) => m.role === 'encyclopedia').length, 1);
  const collision = DnD.executeTool(game, 'encyclopedia', {
    action: 'add',
    term: '雾港',
    description: '港口城市。',
    aliases: ['银帆航运公会']
  });
  assert.equal(collision.ok, false);
  assert.match(collision.result, /alias|别名/);
  assert.equal(game.state.encyclopedia.length, 1);
});

test('encyclopedia: update changes fields without publishing a card', () => {
  const game = sampleGame();
  addEntry(game, { aliases: ['银帆公会'] });
  const before = game.chat.filter((m) => m.role === 'encyclopedia').length;
  const res = DnD.executeTool(game, 'encyclopedia', {
    action: 'update',
    term: '银帆公会',
    description: '更新后的说明。',
    category: '历史',
    aliases: ['银帆公会', '北岸航运公会']
  });
  assert.equal(res.ok, true, res.result);
  assert.equal(game.state.encyclopedia[0].description, '更新后的说明。');
  assert.equal(game.state.encyclopedia[0].category, '历史');
  assert.deepEqual(Array.from(game.state.encyclopedia[0].aliases), ['银帆公会', '北岸航运公会']);
  assert.equal(game.chat.filter((m) => m.role === 'encyclopedia').length, before);
});

test('encyclopedia: update rejects alias collisions and unknown entries', () => {
  const game = sampleGame();
  addEntry(game);
  addEntry(game, { term: '雾港', category: '地点', description: '港口城市。' });
  const res = DnD.executeTool(game, 'encyclopedia', {
    action: 'update',
    term: '银帆航运公会',
    aliases: ['雾港']
  });
  assert.equal(res.ok, false);
  assert.match(res.result, /alias|别名/);
  const missing = DnD.executeTool(game, 'encyclopedia', { action: 'update', term: '不存在', description: 'x' });
  assert.equal(missing.ok, false);
});

test('encyclopedia: search returns compact matches and lists entries', () => {
  const game = sampleGame();
  addEntry(game, { aliases: ['银帆公会'] });
  addEntry(game, { term: '北岸封印', category: '事件', description: '旧神战争留下的封印。' });
  const before = game.chat.filter((m) => m.role === 'encyclopedia').length;
  const hit = DnD.executeTool(game, 'encyclopedia', { action: 'search', term: '旧神' });
  assert.equal(hit.ok, true);
  assert.match(hit.result, /北岸封印/);
  assert.doesNotMatch(hit.result, /银帆航运公会/);
  const all = DnD.executeTool(game, 'encyclopedia', { action: 'search' });
  assert.match(all.result, /银帆航运公会/);
  assert.doesNotMatch(all.result, /—/);
  assert.equal(game.chat.filter((m) => m.role === 'encyclopedia').length, before);
});

test('encyclopedia: backups and restores keep entries', () => {
  const game = sampleGame();
  addEntry(game);
  const backup = DnD.backupGame(game, 'lore');
  game.state.encyclopedia = [];
  DnD.restoreBackup(game, backup.id);
  assert.equal(game.state.encyclopedia[0].term, '银帆航运公会');
});

test('encyclopedia: meta/table-talk stay open and set_state cannot bypass the tool', () => {
  assert.equal(DnD.metaBlockedTool('encyclopedia', { action: 'add' }), '');
  assert.equal(DnD.tableTalkBlockedTool('encyclopedia', { action: 'add' }), '');
  const game = sampleGame();
  const res = DnD.executeTool(game, 'set_state', { path: 'encyclopedia', value: [] });
  assert.equal(res.ok, false);
  assert.match(res.result, /encyclopedia/);
});

test('encyclopedia: schema exposes the fixed categories and actions', () => {
  const tool = DnD.DM_TOOLS.find((t) => t.function.name === 'encyclopedia');
  assert.ok(tool);
  assert.deepEqual(Array.from(tool.function.parameters.properties.action.enum), ['add', 'search', 'update']);
  assert.deepEqual(tool.function.parameters.properties.category.enum, DnD.ENCYCLOPEDIA_CATEGORIES);
  assert.match(tool.function.description, /公开/);
  assert.match(tool.function.description, /静态知识/);
  assert.match(tool.function.description, /add 按概念名和别名去重/);
  assert.match(tool.function.parameters.properties.aliases.description, /update 时替换现有别名/);
});

test('encyclopedia: main DM prompt no longer asks for automatic entries', () => {
  const game = sampleGame();
  const prompt = DnD.buildDMSystemPrompt({
    game,
    content: { files: {} },
    settings: { contextMode: 'compact', contentInjection: 'retrieval' }
  });
  assert.doesNotMatch(prompt, /用 `encyclopedia` 补一条百科/);
  assert.doesNotMatch(prompt, /玩家追问世界概念时/);
  assert.equal(typeof DnD.loreQuestionHint, 'undefined');
});

test('encyclopedia: archivist reply parser accepts JSON arrays and rejects junk', () => {
  assert.deepEqual(Array.from(DnD.parseEncyclopediaArchivistReply('["白蜡溪浅滩","灰桅驿站"]')), ['白蜡溪浅滩', '灰桅驿站']);
  assert.deepEqual(Array.from(DnD.parseEncyclopediaArchivistReply('```json\n["铜砧镇"]\n```')), ['铜砧镇']);
  assert.deepEqual(Array.from(DnD.parseEncyclopediaArchivistReply('结果如下：["银炉城"]。')), ['银炉城']);
  assert.deepEqual(Array.from(DnD.parseEncyclopediaArchivistReply('not json')), []);
  assert.deepEqual(Array.from(DnD.parseEncyclopediaArchivistReply('[1,null,""]')), []);
  const many = Array.from({ length: 12 }, (_, i) => `Term ${i + 1}`);
  assert.equal(DnD.parseEncyclopediaArchivistReply(JSON.stringify(many)).length, 10);
});

test('encyclopedia: archivist candidates filter party, dedupe and attach matches', () => {
  const game = sampleGame();
  DnD.executeTool(game, 'encyclopedia', {
    action: 'add',
    term: '银炉承运公会',
    category: '组织',
    description: '活跃于银炉城的公會。',
    aliases: ['承运公会']
  });
  game.offstageCharacters.ghost = {
    character: DnD.normalizeCharacter(DnD.newCharacter('ghost', { name: 'Ghost' })),
    player: { controller: 'dm', enabled: false, api: null }
  };
  const terms = ['Kael', 'Ghost', '银炉承运公会', '白蜡溪', '白蜡溪', '雾港'];
  const candidates = DnD.prepareEncyclopediaArchivistCandidates(terms, game);
  assert.deepEqual(Array.from(candidates.map((c) => c.term)), ['银炉承运公会', '白蜡溪', '雾港']);
  assert.ok(candidates[0].matches.some((m) => m.term === '银炉承运公会'));
  assert.equal(candidates[0].possibleDuplicate, true);
  assert.equal(candidates[1].possibleDuplicate, false);
  const manyTerms = Array.from({ length: 12 }, (_, i) => `Candidate ${i + 1}`);
  assert.equal(DnD.prepareEncyclopediaArchivistCandidates(manyTerms, sampleGame()).length, 10);
});

test('encyclopedia: writer context carries scenario/world but not party or battle', () => {
  const game = sampleGame();
  game.scenario = { title: '五日驿路', premise: '把封匣送到银炉城。' };
  game.state.campaign.premise = '一段山路。';
  game.state.world.currentLocation = '铜砧镇';
  game.state.world.day = 1;
  game.state.world.minute = 360;
  game.state.world.inWorldDate = '丰获月 3 日';
  game.state.world.timeOfDay = 'morning';
  game.state.world.weather = 'clear';
  game.worldBrief = { text: '断牙众在隘口活动。' };
  const context = DnD.buildEncyclopediaWriterContext(game, {
    content: { files: { 'dm/screen.md': 'SCREEN_TEXT', 'dm/adventure.md': 'ADVENTURE_TEXT' } },
    narration: '你们在铜砧镇的公会小厅里。',
    candidates: [{ term: '铜砧镇', matches: [], possibleDuplicate: false }]
  });
  assert.match(context, /五日驿路/);
  assert.match(context, /铜砧镇/);
  assert.match(context, /SCREEN_TEXT/);
  assert.match(context, /你们在铜砧镇/);
  assert.doesNotMatch(context, /Kael/);
  assert.doesNotMatch(context, /HP 7\/7/);
  assert.doesNotMatch(context, /battle|战斗|round/i);
  assert.doesNotMatch(context, /inventory|背包|party|队伍/i);
});

test('encyclopedia: writer tool allowlist rejects state and player tools', () => {
  assert.equal(DnD.encyclopediaWriterToolAllowed('world_lookup', { name: '铜砧镇' }), true);
  assert.equal(DnD.encyclopediaWriterToolAllowed('world_read', { path: 'world/locations/copper-anvil.md', line_count: 80 }), true);
  assert.equal(DnD.encyclopediaWriterToolAllowed('world_read', { path: 'world/locations/copper-anvil.md', line_count: 81 }), false);
  assert.equal(DnD.encyclopediaWriterToolAllowed('world_read', { path: 'world/locations/copper-anvil.md', mode: 'full' }), false);
  assert.equal(DnD.encyclopediaWriterToolAllowed('world_search', { query: '铜砧', limit: 5 }), true);
  assert.equal(DnD.encyclopediaWriterToolAllowed('world_search', { query: '铜砧', limit: 6 }), false);
  assert.equal(DnD.encyclopediaWriterToolAllowed('get_state', { path: 'world.currentLocation' }), true);
  assert.equal(DnD.encyclopediaWriterToolAllowed('get_state', { path: 'flags.cultExposed' }), true);
  assert.equal(DnD.encyclopediaWriterToolAllowed('get_state', { path: 'party' }), false);
  assert.equal(DnD.encyclopediaWriterToolAllowed('get_state', {}), false);
  assert.equal(DnD.encyclopediaWriterToolAllowed('character', { action: 'list' }), false);
  assert.equal(DnD.encyclopediaWriterToolAllowed('encyclopedia', { action: 'add' }), true);
  assert.equal(DnD.encyclopediaWriterToolAllowed('encyclopedia', { action: 'delete' }), false);
});

test('encyclopedia: archivist/writer prompts and usage role are wired', () => {
  assert.match(DnD.ENCYCLOPEDIA_ARCHIVIST_PROMPT, /只输出.*JSON/);
  assert.match(DnD.ENCYCLOPEDIA_ARCHIVIST_PROMPT, /term/);
  assert.match(DnD.ENCYCLOPEDIA_ARCHIVIST_PROMPT, /最多 10/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /最多新增 10 条/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /3–5 句/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /100–200 字/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /地点：.*位置.*自然.*历史.*人文/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /资料不足时可以补充安全的公开背景细节/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /worldSeed/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /不要编造关键事实/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /可以补充：.*地理/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /权威顺序：worldSeed/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /研究轮先对候选做 world_lookup 或 world_search/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /人物与组织的身份.*必须有世界资料或叙事依据/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /人物和组织条目.*不适用上面的“可以补充”清单/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /资料不足时保持 2–3 句/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /人物和组织条目最多 3 句/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /不要写推测性的内心想法/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /人物：只写资料或叙事明确给出的身份/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /关键人物.*动机.*关系/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /日期.*距离.*人口.*价格/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /据说/);
  assert.doesNotMatch(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /资料不足时写 2–3 句/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /第三人称/);
  assert.doesNotMatch(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /1–2 句/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /最多进行 2 轮资料查询/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /同一轮/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /写入轮.*(?:不要|不再).*search|写入轮.*add\/update/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /写入轮只允许调用 encyclopedia 的 add\/update/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /立刻改用 add\/update/);
  assert.doesNotMatch(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /漏写候选|补写/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /category/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /description/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /add/);
  assert.match(DnD.ENCYCLOPEDIA_WRITER_PROMPT, /update/);
  const game = sampleGame();
  DnD.addApiUsage(game, 'archivist', { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 });
  assert.equal(game.usage.archivist.calls, 1);
  assert.equal(game.usage.archivist.totalTokens, 15);
});

test('encyclopedia: manual tool asks for a full entry', () => {
  const tool = DnD.DM_TOOLS.find((entry) => entry.function?.name === 'encyclopedia');
  assert.ok(tool);
  assert.match(tool.function.description, /3–5 句/);
  assert.match(tool.function.description, /100–200 字/);
  assert.match(tool.function.description, /第三人称/);
  assert.match(tool.function.description, /worldSeed/);
  assert.match(tool.function.description, /资料不足/);
  assert.match(tool.function.description, /人物和组织条目.*只写资料明确给出的信息/);
  assert.match(tool.function.description, /人物和组织条目最多 3 句/);
  assert.match(tool.function.parameters.properties.description.description, /3–5 句/);
  assert.match(tool.function.parameters.properties.description.description, /100–200 字/);
  assert.match(tool.function.parameters.properties.description.description, /第三人称/);
  assert.match(tool.function.parameters.properties.description.description, /worldSeed/);
  assert.match(tool.function.parameters.properties.description.description, /资料不足/);
});
