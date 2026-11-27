import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './helpers/core-harness.mjs';
import { createFixtures } from './helpers/fixtures.mjs';

const { DnD } = loadCore();
const { threadGame } = createFixtures(DnD);

test('battle: normalizeBattle dedupes keys, clamps cursor and defaults status', () => {
  const battle = DnD.normalizeBattle({
    order: [
      { kind: 'character', id: 'kael', name: 'Kael', controller: 'human', side: 'party', status: 'active' },
      { kind: 'character', id: 'kael', name: 'Duplicate', controller: 'ai', side: 'enemy' },
      { kind: 'npc', id: 'goblin', name: 'Goblin', side: 'enemy', status: 'bogus' }
    ],
    turnIndex: 99,
    turnPhase: 'bogus',
    endReason: 'x'.repeat(1000)
  });
  assert.equal(battle.order.length, 2);
  assert.equal(battle.order[0].key, 'character:kael');
  assert.equal(battle.order[1].key, 'npc:goblin');
  assert.equal(battle.order[1].controller, 'dm');
  assert.equal(battle.order[1].status, 'pending');
  assert.equal(battle.turnIndex, 1);
  assert.equal(battle.turnPhase, 'declaring');
  assert.ok(battle.endReason.length <= 500);
});

test('battle: normalizeRound preserves battle and helpers resolve the current actor', () => {
  const round = DnD.normalizeRound({
    mode: 'battle',
    phase: 'declare',
    battle: {
      order: [
        { kind: 'character', id: 'kael', controller: 'human', side: 'party', status: 'active' },
        { kind: 'npc', id: 'goblin', controller: 'dm', side: 'enemy', status: 'pending' }
      ],
      turnIndex: 0,
      turnPhase: 'declaring'
    }
  });
  assert.equal(round.battle.order.length, 2);
  assert.equal(DnD.battleCurrentActor(round).key, 'character:kael');
  assert.equal(DnD.battleActorByKey(round, 'npc:goblin').id, 'goblin');
  assert.equal(DnD.battleActorKey('npc', 'goblin'), 'npc:goblin');
});
