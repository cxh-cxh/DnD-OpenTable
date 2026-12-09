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
  assert.equal(entries[1].id.startsWith('id-'), true);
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
