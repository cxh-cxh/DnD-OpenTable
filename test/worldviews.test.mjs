import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './helpers/core-harness.mjs';

const { DnD } = loadCore();

test('worldviews: the default is the original 断脊大陆 pack', () => {
  const world = DnD.Worldview.default();
  assert.equal(world.id, 'duanji');
  assert.match(world.name, /断脊大陆/);
  assert.match(world.worldview, /断脊大陆/);
  assert.match(world.worldview, /断脊山脉/);
  assert.match(world.worldview, /帝国/);
  assert.match(world.worldview, /硬通货|商队/);
  assert.ok(world.worldview.length >= 250);
  assert.ok(world.worldview.length <= 350);
  assert.equal(world.license, 'original');
});

test('worldviews: Blackmarsh is an optional CC BY 4.0 pack', () => {
  const world = DnD.Worldview.get('blackmarsh');
  assert.ok(world);
  assert.match(world.name, /Blackmarsh/);
  assert.match(world.worldview, /黑沼/);
  assert.match(world.worldview, /Robert Conley/);
  assert.match(world.worldview, /CC BY 4\.0/);
  assert.ok(world.worldview.length >= 250);
  assert.ok(world.worldview.length <= 350);
  assert.equal(world.license, 'CC-BY-4.0');
  assert.match(world.attribution, /Robert Conley/);
});

test('worldviews: unknown ids fall back to the default; games resolve their own world', () => {
  assert.equal(DnD.Worldview.normalizeId(''), 'duanji');
  assert.equal(DnD.Worldview.normalizeId('blackmarsh'), 'blackmarsh');
  assert.equal(DnD.Worldview.get('not-a-world'), null);
  assert.equal(DnD.Worldview.forGame({}).id, 'duanji');
  assert.equal(DnD.Worldview.forGame({ worldviewId: 'blackmarsh' }).id, 'blackmarsh');
  assert.equal(DnD.Worldview.forGame({ state: { campaign: { worldviewId: 'blackmarsh' } } }).id, 'blackmarsh');
  assert.equal(DnD.Worldview.prompt('blackmarsh'), DnD.Worldview.get('blackmarsh').worldview);
});

test('worldviews: games persist the selected worldview and legacy games default', () => {
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'World Test' }),
    characters: [],
    worldviewId: 'blackmarsh'
  });
  assert.equal(game.worldviewId, 'blackmarsh');
  assert.equal(game.state.campaign.worldviewId, 'blackmarsh');
  assert.equal(DnD.Worldview.forGame(game).id, 'blackmarsh');
  const legacy = DnD.ensureGame({
    ...game,
    worldviewId: '',
    state: { ...game.state, campaign: { ...game.state.campaign, worldviewId: '' } }
  });
  assert.equal(legacy.worldviewId, 'duanji');
  assert.equal(legacy.state.campaign.worldviewId, 'duanji');
});
