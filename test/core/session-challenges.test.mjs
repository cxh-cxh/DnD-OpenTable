import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';
const { DnD } = loadCore();
const { threadGame } = createFixtures(DnD);

function challengeGame() {
  const game = threadGame();
  game.scenario = {
    sessionPlan: [{
      id: 's1', number: 1, title: 'Gate',
      keyEvents: [{ id: 'gate', label: 'Gate', description: 'A gate at dusk; location: south road.', xp: 25 }],
      keyChecks: [{
        id: 'insight', label: 'Read guard', type: 'check', ability: 'wis',
        skill: 'insight', dc: 14, eventId: 'gate',
        success: 'She is afraid.', failure: 'She hides it.'
      }],
      keyEnemies: [{
        id: 'guards', label: 'Guards', eventId: 'gate', trigger: 'Combat if forced.',
        count: 2, role: 'standard', cr: 0.5, xp: 100, hp: 13, ac: 13,
        attacks: [{ name: 'Spear', bonus: 4, damage: '1d6+2' }]
      }],
      fallback: {
        xp: { none: 0 },
        dc: { medium: 15 },
        enemy: {
          standard: {
            role: 'standard', cr: { min: 0.25, max: 1 }, xp: { min: 50, max: 200 },
            hp: { min: 9, max: 18 }, ac: { min: 12, max: 14 },
            attacks: [{ name: 'Claw', bonus: { min: 3, max: 5 }, damage: ['1d6+1', '1d8+2'] }]
          }
        }
      }
    }]
  };
  game.state.session.planId = 's1';
  return game;
}

test('roll: check_id supplies DC and DM hints', () => {
  const game = challengeGame();
  const res = DnD.executeTool(game, 'roll_dice', {
    expression: '1d20+3', reason: 'insight', check_id: 's1-insight'
  }, { content: { files: {} } });
  assert.equal(res.ok, true);
  assert.match(res.result, /DC 14/);
  assert.match(res.result, /She is afraid/);
});

test('npc: key enemy and fallback ranges create statblocks', () => {
  const game = challengeGame();
  let res = DnD.executeTool(game, 'npc', {
    action: 'add', session_enemy_id: 's1-guards', count: 2
  }, { content: { files: {} } });
  assert.equal(res.ok, true);
  assert.equal(game.state.npcs.filter((n) => n.tags?.includes('enemy')).length, 2);
  res = DnD.executeTool(game, 'npc', {
    action: 'add', fallback_role: 'standard', hp: 99, ac: 13,
    attacks: [{ name: 'Claw', bonus: 4, damage: '1d6+2' }]
  }, { content: { files: {} } });
  assert.equal(res.ok, false);
});

test('npc: damage/heal and conditions update the auxiliary HP state', () => {
  const game = challengeGame();
  DnD.executeTool(game, 'npc', { action: 'add', session_enemy_id: 's1-guards' }, { content: { files: {} } });
  const npc = game.state.npcs.find((n) => n.tags?.includes('enemy'));
  DnD.executeTool(game, 'npc', { action: 'damage', id: npc.id, amount: 5 }, { content: { files: {} } });
  assert.equal(npc.hp.current, npc.hp.max - 5);
  DnD.executeTool(game, 'npc', { action: 'heal', id: npc.id, amount: 2 }, { content: { files: {} } });
  assert.equal(npc.hp.current, npc.hp.max - 3);
  DnD.executeTool(game, 'npc', { action: 'set', id: npc.id, conditions: ['prone'] }, { content: { files: {} } });
  assert.deepEqual(JSON.parse(JSON.stringify(npc.conditions)), ['prone']);
});

test('npc: plain add writes ac and attacks without hp', () => {
  const game = challengeGame();
  const res = DnD.executeTool(game, 'npc', {
    action: 'add', id: 'bandit', name: 'Bandit', ac: 14,
    attacks: [{ name: 'Shortsword', bonus: 4, damage: '1d6+2' }]
  }, { content: { files: {} } });
  assert.equal(res.ok, true);
  const npc = game.state.npcs.find((n) => n.id === 'bandit');
  assert.equal(npc.ac, 14);
  assert.equal(npc.hp, undefined);
  assert.equal(npc.attacks.length, 1);
  assert.equal(npc.attacks[0].name, 'Shortsword');
  assert.equal(npc.attacks[0].bonus, 4);
  assert.equal(npc.attacks[0].damage, '1d6+2');
});

test('npc: set rejects an invalid negative hp', () => {
  const game = challengeGame();
  DnD.executeTool(game, 'npc', { action: 'add', id: 'bandit', name: 'Bandit' }, { content: { files: {} } });
  const res = DnD.executeTool(game, 'npc', { action: 'set', id: 'bandit', hp: -5 }, { content: { files: {} } });
  assert.equal(res.ok, false);
  assert.match(res.result, /hp/);
});

test('npc: fallback attack with damage outside options is rejected', () => {
  const game = challengeGame();
  const res = DnD.executeTool(game, 'npc', {
    action: 'add', fallback_role: 'standard', hp: 12, ac: 13,
    attacks: [{ name: 'Claw', bonus: 4, damage: '2d8+3' }]
  }, { content: { files: {} } });
  assert.equal(res.ok, false);
  assert.match(res.result, /damage/);
});
