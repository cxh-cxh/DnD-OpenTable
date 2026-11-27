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

test('battle: reusing an order drops actors whose status is left', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  const opened = openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' },
    { kind: 'character', id: 'mira', side: 'party' }
  ]);
  assert.equal(opened.ok, true);
  const round = DnD.roundForThread(game, 'main');
  round.phase = 'resolved';
  round.resolvedAt = '2026-01-01T00:00:00.000Z';
  // The goblin is still present, alive and in scene, but it left the fight.
  round.battle.order[1].status = 'left';

  const res = openBattle(game, undefined);
  assert.equal(res.ok, true);
  const reopened = DnD.roundForThread(game, 'main');
  assert.deepEqual(
    Array.from(reopened.battle.order, (actor) => actor.key),
    ['character:kael', 'character:mira']
  );
  assert.equal(reopened.battle.order[0].status, 'active');
  assert.equal(reopened.battle.order[1].status, 'pending');
});

test('battle: open rejects NPCs with an incapacitating condition', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main', { conditions: ['unconscious'] });
  let res = openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  assert.equal(res.ok, false);
  assert.match(res.result, /not usable/i);

  game.state.npcs.length = 0;
  addNpc(game, 'ogre', 'main', { conditions: ['昏迷'] });
  res = openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'ogre', side: 'enemy' }
  ]);
  assert.equal(res.ok, false);
  assert.match(res.result, /not usable/i);

  game.state.npcs.length = 0;
  addNpc(game, 'wolf', 'main', { conditions: ['prone'] });
  res = openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'wolf', side: 'enemy' }
  ]);
  assert.equal(res.ok, true);
});

test('battle: only the current actor may declare', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  assert.throws(() => DnD.roundDeclare(game, 'main', 'mira', { action: 'Cast a spell.' }), /current/i);
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), false);
  assert.throws(() => DnD.roundMarkReview(game, 'main'), /battle/i);
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack the goblin.' });
  assert.equal(DnD.roundForThread(game, 'main').battle.turnPhase, 'resolving');
});

test('battle: next requires the current actor key and a declaration', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  let res = DnD.executeTool(game, 'round', { action: 'next', actor: 'character:mira' }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, false);
  assert.match(res.result, /current actor/i);
  res = DnD.executeTool(game, 'round', { action: 'next', actor: 'character:kael' }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, false);
  assert.match(res.result, /declare/i);
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  res = DnD.executeTool(game, 'round', { action: 'next', actor: 'character:kael' }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.equal(res.next.key, 'character:mira');
});

test('battle: duplicate next does not skip another actor', () => {
  const game = threadGame();
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' }
  ]);
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'character:kael' }, { threadId: 'main', settings: {} });
  const res = DnD.executeTool(game, 'round', { action: 'next', actor: 'character:kael' }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, false);
  assert.equal(DnD.roundForThread(game, 'main').battle.turnIndex, 1);
});

test('battle: DM actors require a note and batch to the next DM actor', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  addNpc(game, 'goblin-2', 'main');
  openBattle(game, [
    { kind: 'npc', id: 'goblin', side: 'enemy' },
    { kind: 'npc', id: 'goblin-2', side: 'enemy' },
    { kind: 'character', id: 'kael', side: 'party' }
  ]);
  let res = DnD.executeTool(game, 'round', { action: 'next', actor: 'npc:goblin' }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, false);
  assert.match(res.result, /note/i);
  res = DnD.executeTool(game, 'round', { action: 'next', actor: 'npc:goblin', note: 'Goblin throws a spear.' }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.equal(res.next.key, 'npc:goblin-2');
  assert.equal(DnD.roundForThread(game, 'main').battle.turnPhase, 'declaring');
});

test('battle: the last next enters round_end and resolve advances one minute', () => {
  const game = threadGame();
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' }
  ]);
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'character:kael' }, { threadId: 'main', settings: {} });
  DnD.roundDeclare(game, 'main', 'mira', { action: 'Cast a spell.' });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'character:mira' }, { threadId: 'main', settings: {} });
  assert.equal(DnD.roundForThread(game, 'main').battle.turnPhase, 'round_end');
  let res = DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 2 }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, false);
  res = DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 1 }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.equal(DnD.roundForThread(game, 'main').phase, 'resolved');
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), false);
});

test('battle: a DM-controlled companion advances with a note instead of declaring', () => {
  const game = threadGame();
  const nora = DnD.newCharacter('nora', { name: 'Nora', class: 'Cleric', level: 1 });
  game.characters.nora = nora;
  game.players.nora = { controller: 'dm', enabled: true, api: null };
  game.state.party.push('nora');
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  if (!main.present.includes('nora')) main.present.push('nora');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'nora', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' }
  ]);
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  let res = DnD.executeTool(game, 'round', { action: 'next', actor: 'character:kael' }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.equal(res.next.key, 'character:nora');
  res = DnD.executeTool(game, 'round', { action: 'next', actor: 'character:nora', note: 'Nora calls down a blessing.' }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.equal(res.next.key, 'character:mira');
  const round = DnD.roundForThread(game, 'main');
  const actor = DnD.battleActorByKey(round, 'character:nora');
  assert.equal(actor.status, 'resolved');
  assert.equal(actor.note, 'Nora calls down a blessing.');
  assert.equal(round.participants.find((entry) => entry.id === 'nora').status, 'resolved');
});
