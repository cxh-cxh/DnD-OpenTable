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

function addNpc(game, id, threadId, overrides = {}) {
  const npc = {
    id,
    name: id,
    hp: { current: 7, max: 7 },
    ac: 13,
    conditions: [],
    inScene: true,
    threadId,
    ...overrides
  };
  game.state.npcs.push(npc);
  return npc;
}

function openBattle(game, order, extra = {}) {
  return DnD.executeTool(game, 'round', {
    action: 'open',
    mode: 'battle',
    scene: 'The goblins close in.',
    order,
    ...extra
  }, { threadId: 'main', settings: {}, content: { files: {} } });
}

test('battle: open requires an order and validates the current line', () => {
  const game = threadGame();
  let res = DnD.executeTool(game, 'round', {
    action: 'open', mode: 'battle', scene: 'The goblins close in.'
  }, { threadId: 'main', settings: {}, content: { files: {} } });
  assert.equal(res.ok, false);
  assert.match(res.result, /order/);

  const absent = DnD.newCharacter('absent', { name: 'Absent', class: 'Rogue', level: 1 });
  game.characters.absent = absent;
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  const leaveOut = main.present.filter((id) => id !== 'absent');
  main.present = leaveOut;
  res = openBattle(game, [{ kind: 'character', id: 'absent', side: 'party' }]);
  assert.equal(res.ok, false);
  assert.match(res.result, /current line/i);
});

test('battle: open activates the first actor and keeps participants to the order', () => {
  const game = threadGame();
  const extra = DnD.newCharacter('nera', { name: 'Nera', class: 'Rogue', level: 1 });
  game.characters.nera = extra;
  game.players.nera = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('nera');
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.present.push('nera');
  addNpc(game, 'goblin', 'main');

  const res = openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' },
    { kind: 'character', id: 'mira', side: 'party' }
  ]);
  assert.equal(res.ok, true);
  const round = DnD.roundForThread(game, 'main');
  assert.equal(round.mode, 'battle');
  assert.equal(round.phase, 'declare');
  assert.equal(round.battle.turnIndex, 0);
  assert.equal(round.battle.order[0].status, 'active');
  assert.equal(round.battle.order[1].status, 'pending');
  assert.deepEqual(Array.from(round.participants, (entry) => entry.id), ['kael', 'mira']);
});
