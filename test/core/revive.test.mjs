import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';

const { DnD } = loadCore();
const { threadGame } = createFixtures(DnD);

function deadMira() {
  const game = threadGame();
  const mira = game.characters.mira;
  mira.combat.hp = { current: 0, max: 18, temp: 0 };
  mira.combat.conditions = ['dead'];
  return { game, mira };
}

test('revive: scroll consumes a revive item and clears the dead condition', () => {
  const { game, mira } = deadMira();
  mira.inventory = [{
    id: 'revivify-scroll',
    name: 'Scroll of Revivify',
    quantity: 1,
    tags: ['revive', 'scroll', 'consumable'],
    description: 'A rare scroll.'
  }];
  const result = DnD.executeTool(game, 'character', {
    action: 'revive',
    id: 'mira',
    method: 'scroll',
    item_id: 'revivify-scroll',
    cost: 'Scroll of Revivify',
    note: 'Elias reads the scroll over Mira.'
  }, { threadId: 'main', settings: {} });
  assert.equal(result.ok, true, result.result);
  assert.equal(mira.combat.hp.current, 1);
  assert.equal(mira.combat.conditions.includes('dead'), false);
  assert.equal(mira.inventory.length, 0);
  assert.match(result.result, /已复活/);
});

test('revive: scroll requires a dead condition and a revive item', () => {
  const { game, mira } = deadMira();
  const noItem = DnD.executeTool(game, 'character', {
    action: 'revive', id: 'mira', method: 'scroll', cost: 'Scroll of Revivify'
  }, { threadId: 'main', settings: {} });
  assert.equal(noItem.ok, false);
  assert.match(noItem.result, /revive tag|revive scroll/i);

  mira.combat.hp.current = 0;
  mira.combat.conditions = ['unconscious'];
  mira.inventory = [{ id: 'revivify-scroll', name: 'Scroll of Revivify', quantity: 1, tags: ['revive'] }];
  const notDead = DnD.executeTool(game, 'character', {
    action: 'revive', id: 'mira', method: 'scroll', item_id: 'revivify-scroll', cost: 'Scroll of Revivify'
  }, { threadId: 'main', settings: {} });
  assert.equal(notDead.ok, false);
  assert.match(notDead.result, /dead condition|failed death saves/i);
});

test('revive: temple adds the resurrection penalty, dark ritual marks the character', () => {
  const temple = deadMira();
  const templeResult = DnD.executeTool(temple.game, 'character', {
    action: 'revive', id: 'mira', method: 'temple', cost: '500 gp diamond + a vow'
  }, { threadId: 'main', settings: {} });
  assert.equal(templeResult.ok, true, templeResult.result);
  assert.ok(temple.mira.combat.conditions.includes('复生虚弱'));
  assert.equal(temple.mira.combat.conditions.includes('dead'), false);

  const dark = deadMira();
  const darkResult = DnD.executeTool(dark.game, 'character', {
    action: 'revive', id: 'mira', method: 'dark_ritual', cost: 'Ash Choir ritual'
  }, { threadId: 'main', settings: {} });
  assert.equal(darkResult.ok, true, darkResult.result);
  assert.ok(dark.mira.combat.conditions.includes('灰烬印记'));
  assert.ok(dark.mira.combat.conditions.includes('复生虚弱'));
  assert.equal(dark.game.state.flags.morkanMarked, true);
  assert.equal(dark.game.state.flags.darkRitualUsed, true);
  assert.match(darkResult.result, /ritual|siege/);
});
