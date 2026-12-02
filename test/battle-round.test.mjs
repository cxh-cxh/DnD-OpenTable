import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './helpers/core-harness.mjs';
import { createFixtures } from './helpers/fixtures.mjs';

const { DnD } = loadCore();
const { threadGame, addAi } = createFixtures(DnD);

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

test('battle: consecutive round openings keep the encounter intro marker', () => {
  let game = threadGame();
  addNpc(game, 'goblin', 'main');
  const order = [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ];
  openBattle(game, order);
  const first = DnD.roundForThread(game, 'main');
  assert.equal(first.battle.introShown, false);
  // The app flips this when the overlay actually renders.
  first.battle.introShown = true;

  first.phase = 'resolved';
  first.battle.turnPhase = 'ended';
  const continued = openBattle(game, order);
  assert.equal(continued.ok, true);
  const second = DnD.roundForThread(game, 'main');
  assert.equal(second.battle.introShown, true);

  // The marker must survive a save/load cycle, not just the live runtime.
  const reloaded = DnD.ensureGame(JSON.parse(JSON.stringify(game)));
  const reloadedRound = DnD.roundForThread(reloaded, 'main');
  assert.equal(reloadedRound.battle.introShown, true);
  game = reloaded;

  // Closing the encounter ends the sequence; the next battle gets a fresh intro.
  reloadedRound.phase = 'closed';
  const fresh = openBattle(game, order);
  assert.equal(fresh.ok, true);
  const third = DnD.roundForThread(game, 'main');
  assert.equal(third.battle.introShown, false);
});

test('battle: normalizeBattle preserves the intro marker', () => {
  const battle = DnD.normalizeBattle({
    introShown: true,
    order: [{ kind: 'character', id: 'kael', side: 'party' }]
  });
  assert.equal(battle.introShown, true);
  assert.equal(DnD.normalizeBattle({ order: [] }).introShown, false);
});

test('battle: only the current AI is marked thinking across participant turns', () => {
  const game = threadGame();
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' }
  ]);
  let round = DnD.roundForThread(game, 'main');
  assert.equal(round.participants.find((entry) => entry.id === 'mira').status, 'pending');

  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  const res = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:kael'
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  round = DnD.roundForThread(game, 'main');
  assert.equal(round.participants.find((entry) => entry.id === 'kael').status, 'resolved');
  assert.equal(round.participants.find((entry) => entry.id === 'mira').status, 'thinking');
});

test('battle: ask_players can reach a legacy non-current AI marked thinking', () => {
  const game = threadGame();
  const opened = openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' }
  ]);
  assert.equal(opened.ok, true);
  const round = DnD.roundForThread(game, 'main');
  const mira = round.participants.find((entry) => entry.id === 'mira');
  // Old saves may still have every AI participant marked thinking.
  mira.status = 'thinking';
  assert.equal(DnD.battleCurrentActor(round).id, 'kael');

  const res = DnD.executeTool(game, 'ask_players', {
    targets: ['mira'],
    text: '下一回合你想做什么？'
  }, { threadId: 'main', settings: {}, content: { files: {} } });
  assert.equal(res.ok, true);
  assert.equal(res.deferred?.type, 'tableTalk');
  assert.deepEqual(Array.from(res.deferred.payload.targets), ['mira']);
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

test('battle: the last next enters round_end and resolve advances two minutes', () => {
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
  let res = DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 1 }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, false);
  assert.match(res.result, /exactly 2 minutes/i);
  res = DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 2 }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.equal(DnD.roundForThread(game, 'main').durationMinutes, 2);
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

test('battle: joining first takes a priority turn in the current round', () => {
  const game = threadGame();
  openBattle(game, [{ kind: 'character', id: 'kael', side: 'party' }]);
  const res = DnD.executeTool(game, 'round', {
    action: 'join', kind: 'character', id: 'mira', side: 'party', initiative: 20, position: 'first'
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  const round = DnD.roundForThread(game, 'main');
  const joined = round.battle.order.find((actor) => actor.id === 'mira');
  assert.equal(joined.status, 'active');
  assert.equal(round.battle.order[0].id, 'mira');
  assert.equal(round.battle.turnIndex, 0);
  assert.equal(DnD.battleCurrentActor(round).id, 'mira');
  assert.equal(round.battle.order.find((actor) => actor.id === 'kael').status, 'pending');
  assert.ok(round.participants.some((entry) => entry.id === 'mira'));
  assert.equal(round.participants[0].id, 'mira');

  DnD.roundDeclare(game, 'main', 'mira', { action: 'Cast a spell.' });
  const next = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:mira'
  }, { threadId: 'main', settings: {} });
  assert.equal(next.ok, true);
  assert.equal(next.next.id, 'kael');
});

test('battle: joining next defaults to after the current actor in the same round', () => {
  const game = threadGame();
  openBattle(game, [{ kind: 'character', id: 'kael', side: 'party' }]);
  const res = DnD.executeTool(game, 'round', {
    action: 'join', kind: 'character', id: 'mira', side: 'party', initiative: 20
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  let round = DnD.roundForThread(game, 'main');
  assert.deepEqual(Array.from(round.battle.order, (actor) => actor.key), [
    'character:kael', 'character:mira'
  ]);
  assert.equal(DnD.battleCurrentActor(round).key, 'character:kael');
  assert.equal(DnD.battleActorByKey(round, 'character:mira').status, 'pending');
  assert.equal(round.participants[0].id, 'kael');

  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:kael'
  }, { threadId: 'main', settings: {} });
  round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleCurrentActor(round).key, 'character:mira');
});

test('battle: joining last acts after the other pending actors in the same round', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  const res = DnD.executeTool(game, 'round', {
    action: 'join', kind: 'character', id: 'mira', side: 'party', initiative: 20, position: 'last'
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  let round = DnD.roundForThread(game, 'main');
  assert.deepEqual(Array.from(round.battle.order, (actor) => actor.key), [
    'character:kael', 'npc:goblin', 'character:mira'
  ]);
  assert.equal(DnD.battleCurrentActor(round).key, 'character:kael');

  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:kael'
  }, { threadId: 'main', settings: {} });
  round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleCurrentActor(round).key, 'npc:goblin');
  DnD.executeTool(game, 'round', {
    action: 'next', actor: 'npc:goblin', note: 'The goblin attacks.'
  }, { threadId: 'main', settings: {} });
  round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleCurrentActor(round).key, 'character:mira');
});

test('battle: join rejects duplicates and cross-line actors', () => {
  const game = threadGame();
  openBattle(game, [{ kind: 'character', id: 'kael', side: 'party' }]);
  let res = DnD.executeTool(game, 'round', {
    action: 'join', kind: 'character', id: 'kael', side: 'party'
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, false);
  assert.match(res.result, /already/i);

  DnD.executeTool(game, 'thread', {
    action: 'split', name: 'North Alley', character_ids: ['mira'], location: 'North Alley'
  }, { content: { files: {} } });
  res = DnD.executeTool(game, 'round', {
    action: 'join', kind: 'character', id: 'mira', side: 'party'
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, false);
  assert.match(res.result, /current line/i);
});

test('battle: leaving the current line removes the actor and advances the turn', () => {
  const game = threadGame();
  openBattle(game, [
    { kind: 'character', id: 'mira', side: 'party' },
    { kind: 'character', id: 'kael', side: 'party' }
  ]);
  const res = DnD.executeTool(game, 'thread', {
    action: 'split', name: 'North Alley', character_ids: ['mira'], location: 'North Alley'
  }, { content: { files: {} } });
  assert.equal(res.ok, true);
  assert.doesNotMatch(res.result, /战斗自动结束/);
  const round = DnD.roundForThread(game, 'main');
  assert.equal(round.phase, 'declare');
  const actor = round.battle.order.find((entry) => entry.id === 'mira');
  assert.equal(actor.status, 'left');
  assert.equal(round.battle.order[round.battle.turnIndex].id, 'kael');
  assert.equal(round.participants.some((entry) => entry.id === 'mira'), false);
});

test('battle: splitting the last character out auto-closes the battle', () => {
  const game = threadGame();
  let res = DnD.executeTool(game, 'thread', {
    action: 'split', name: 'Camp', character_ids: ['mira'], location: 'Camp'
  }, { content: { files: {} } });
  assert.equal(res.ok, true);
  openBattle(game, [{ kind: 'character', id: 'kael', side: 'party' }]);
  const main = DnD.threadById(game, 'main');
  const before = { day: main.clock.day, minute: main.clock.minute };

  res = DnD.executeTool(game, 'thread', {
    action: 'split', name: 'Retreat', character_ids: ['kael'], location: 'Retreat'
  }, { content: { files: {} } });
  assert.equal(res.ok, true);
  assert.match(res.result, /战斗自动结束/);
  const round = DnD.roundForThread(game, 'main');
  assert.equal(round.phase, 'closed');
  assert.equal(round.battle.turnPhase, 'ended');
  assert.match(round.battle.endReason, /所有角色离开战斗线/);
  assert.equal(main.present.length, 0);
  assert.equal(main.status, 'closed');
  assert.deepEqual({ day: main.clock.day, minute: main.clock.minute }, before);
});

test('battle: moving the last character out auto-closes the battle and keeps the empty line for merge', () => {
  const game = threadGame();
  let res = DnD.executeTool(game, 'thread', {
    action: 'split', name: 'Camp', character_ids: ['mira'], location: 'Camp'
  }, { content: { files: {} } });
  assert.equal(res.ok, true);
  const camp = game.state.threads.find((thread) => thread.name === 'Camp');
  openBattle(game, [{ kind: 'character', id: 'kael', side: 'party' }]);
  const main = DnD.threadById(game, 'main');
  const before = { day: main.clock.day, minute: main.clock.minute };

  res = DnD.executeTool(game, 'thread', {
    action: 'move', thread_id: camp.id, character_ids: ['kael']
  }, { content: { files: {} } });
  assert.equal(res.ok, true);
  assert.match(res.result, /战斗自动结束/);
  const round = DnD.roundForThread(game, 'main');
  assert.equal(round.phase, 'closed');
  assert.equal(round.battle.turnPhase, 'ended');
  assert.match(round.battle.endReason, /所有角色离开战斗线/);
  assert.equal(main.present.length, 0);
  assert.equal(main.pendingMergeInto, camp.id);
  assert.deepEqual({ day: main.clock.day, minute: main.clock.minute }, before);
});

test('battle: waits are rejected and topology changes lock during resolution', () => {
  const game = threadGame();
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' }
  ]);
  let res = DnD.executeTool(game, 'thread', {
    action: 'wait', character_ids: ['mira'], activity: 'resting', advance_minutes: 30
  }, { threadId: 'main', content: { files: {} } });
  assert.equal(res.ok, false);
  assert.match(res.result, /battle|round|locked/i);
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  res = DnD.executeTool(game, 'thread', {
    action: 'split', name: 'North Alley', character_ids: ['mira'], location: 'North Alley'
  }, { content: { files: {} } });
  assert.equal(res.ok, false);
  assert.match(res.result, /locked|resolving/i);
});

test('battle: an NPC dropping to 0 HP is skipped and its turn passes on', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main', { hp: { current: 4, max: 4 } });
  openBattle(game, [
    { kind: 'npc', id: 'goblin', side: 'enemy' },
    { kind: 'character', id: 'kael', side: 'party' }
  ]);
  const res = DnD.executeTool(game, 'npc', { action: 'damage', id: 'goblin', amount: 4 }, { threadId: 'main' });
  assert.equal(res.ok, true);
  const round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleActorByKey(round, 'npc:goblin').status, 'skipped');
  assert.equal(DnD.battleCurrentActor(round).key, 'character:kael');
});

test('battle: moving a character into the battle line is rejected until the round resolves', () => {
  const game = threadGame();
  let res = DnD.executeTool(game, 'thread', {
    action: 'split', name: 'B Road', character_ids: ['mira'], location: 'B'
  }, { content: { files: {} } });
  assert.equal(res.ok, true);
  openBattle(game, [{ kind: 'character', id: 'kael', side: 'party' }]);

  res = DnD.executeTool(game, 'thread', {
    action: 'move', thread_id: 'main', character_ids: ['mira']
  }, { content: { files: {} } });
  assert.equal(res.ok, false);
  assert.match(res.result, /active battle|resolve the round/i);
  assert.equal(DnD.threadById(game, 'main').present.includes('mira'), false);

  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:kael'
  }, { threadId: 'main', settings: {} });
  res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 2
  }, { threadId: 'main', settings: {}, content: { files: {} } });
  assert.equal(res.ok, true);

  res = DnD.executeTool(game, 'thread', {
    action: 'move', thread_id: 'main', character_ids: ['mira']
  }, { content: { files: {} } });
  assert.equal(res.ok, true);
  assert.equal(DnD.threadById(game, 'main').present.includes('mira'), true);
});

test('battle: merging a side line into the battle line is rejected until the round resolves', () => {
  const game = threadGame();
  let res = DnD.executeTool(game, 'thread', {
    action: 'split', name: 'B Road', character_ids: ['mira'], location: 'B'
  }, { content: { files: {} } });
  assert.equal(res.ok, true);
  const side = game.state.threads.find((thread) => thread.name === 'B Road');
  openBattle(game, [{ kind: 'character', id: 'kael', side: 'party' }]);

  res = DnD.executeTool(game, 'thread', {
    action: 'merge', from_thread_id: side.id, into_thread_id: 'main'
  }, { content: { files: {} } });
  assert.equal(res.ok, false);
  assert.match(res.result, /active battle|resolve the round/i);
  assert.equal(side.status, 'open');

  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:kael'
  }, { threadId: 'main', settings: {} });
  res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 2
  }, { threadId: 'main', settings: {}, content: { files: {} } });
  assert.equal(res.ok, true);

  res = DnD.executeTool(game, 'thread', {
    action: 'merge', from_thread_id: side.id, into_thread_id: 'main'
  }, { content: { files: {} } });
  assert.equal(res.ok, true);
  assert.equal(side.status, 'closed');
});

test('battle: a late arrival can merge and join at the resolved boundary', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main', { hp: { current: 8, max: 8 } });
  let res = DnD.executeTool(game, 'thread', {
    action: 'split', name: 'B Road', character_ids: ['mira'], location: 'B'
  }, { content: { files: {} } });
  assert.equal(res.ok, true);
  const side = game.state.threads.find((thread) => thread.name === 'B Road');
  res = openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  assert.equal(res.ok, true);
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack the goblin.' });
  res = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:kael'
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'npc:goblin', note: 'The goblin claws at Kael.'
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 2
  }, { threadId: 'main', settings: {}, content: { files: {} } });
  assert.equal(res.ok, true);

  // The boundary turn can clear the empty source line and register the arrival
  // before opening the next round of the same encounter.
  res = DnD.executeTool(game, 'thread', {
    action: 'merge', from_thread_id: side.id, into_thread_id: 'main'
  }, { content: { files: {} } });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'round', {
    action: 'join', kind: 'character', id: 'mira', side: 'party', initiative: 12
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  const resolvedRound = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleActorByKey(resolvedRound, 'character:mira').status, 'joined');
  assert.equal(resolvedRound.battle.turnPhase, 'ended');
  res = DnD.executeTool(game, 'round', {
    action: 'open', mode: 'battle', scene: 'Round two.'
  }, { threadId: 'main', settings: {}, content: { files: {} } });
  assert.equal(res.ok, true);

  const round = DnD.roundForThread(game, 'main');
  const mira = DnD.battleActorByKey(round, 'character:mira');
  assert.equal(mira.status, 'active');
  assert.equal(round.battle.order[0].key, 'character:mira');
  assert.equal(round.battle.turnIndex, 0);
  assert.ok(round.participants.some((entry) => entry.id === 'mira'));
  assert.equal(round.battle.introShown, true);
});

test('battle: an enemy joining first takes a priority turn in the current round', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  addNpc(game, 'goblin-2', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  let res = DnD.executeTool(game, 'round', {
    action: 'join', kind: 'npc', id: 'goblin-2', side: 'enemy', initiative: 18, position: 'first'
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  const round = DnD.roundForThread(game, 'main');
  assert.equal(round.battle.order[0].key, 'npc:goblin-2');
  assert.equal(round.battle.order[0].status, 'active');
  assert.equal(round.battle.turnIndex, 0);
  assert.equal(DnD.battleCurrentActor(round).key, 'npc:goblin-2');
  assert.equal(DnD.battleActorByKey(round, 'character:kael').status, 'pending');

  res = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'npc:goblin-2', note: 'The second goblin lunges at Kael.'
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.equal(res.next.key, 'character:kael');
});

test('battle: a join at round_end adds a same-round priority turn', () => {
  const game = threadGame();
  openBattle(game, [{ kind: 'character', id: 'kael', side: 'party' }]);
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:kael'
  }, { threadId: 'main', settings: {} });
  let round = DnD.roundForThread(game, 'main');
  assert.equal(round.battle.turnPhase, 'round_end');

  const res = DnD.executeTool(game, 'round', {
    action: 'join', kind: 'character', id: 'mira', side: 'party', initiative: 12
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  round = DnD.roundForThread(game, 'main');
  assert.equal(round.battle.turnPhase, 'declaring');
  assert.equal(round.battle.order[0].id, 'mira');
  assert.equal(round.battle.order[0].status, 'active');
  assert.equal(DnD.battleCurrentActor(round).id, 'mira');
  assert.ok(round.participants.some((entry) => entry.id === 'mira'));

  DnD.roundDeclare(game, 'main', 'mira', { action: 'Cast a spell.' });
  DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:mira'
  }, { threadId: 'main', settings: {} });
  assert.equal(DnD.roundForThread(game, 'main').battle.turnPhase, 'round_end');
});

test('battle: reconciliation during resolution leaves the current actor to round next', () => {
  const game = threadGame();
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' }
  ]);
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  game.characters.kael.combat.conditions = ['unconscious'];
  DnD.reconcileBattleOrder(game, 'main');
  const round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleActorByKey(round, 'character:kael').status, 'declared');
  assert.equal(round.battle.turnPhase, 'resolving');
  assert.equal(round.battle.turnIndex, 0);
  const res = DnD.executeTool(game, 'round', { action: 'next', actor: 'character:kael' }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.equal(res.next.key, 'character:mira');
});

test('battle: a present PC dropped to 0 HP is skipped, not left, when the order reconciles', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  const damage = DnD.executeTool(game, 'character', { action: 'damage', id: 'mira', amount: 999 }, {});
  assert.equal(damage.ok, true);
  let round = DnD.roundForThread(game, 'main');
  let actor = DnD.battleActorByKey(round, 'character:mira');
  assert.ok(actor);
  assert.equal(actor.status, 'skipped');
  assert.equal(round.participants.some((entry) => entry.id === 'mira'), false);

  // Routine enemy bookkeeping also reconciles: it must not turn the downed PC
  // into a permanent leaver.
  const npcRes = DnD.executeTool(game, 'npc', { action: 'damage', id: 'goblin', amount: 1 }, { threadId: 'main' });
  assert.equal(npcRes.ok, true);
  round = DnD.roundForThread(game, 'main');
  actor = DnD.battleActorByKey(round, 'character:mira');
  assert.equal(actor.status, 'skipped');
  assert.equal(round.participants.some((entry) => entry.id === 'mira'), false);
});

test('battle: a healed skipped PC rejoins the order when it is reused', () => {
  const game = threadGame();
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' }
  ]);
  DnD.executeTool(game, 'character', { action: 'damage', id: 'mira', amount: 999 }, {});
  DnD.executeTool(game, 'character', { action: 'heal', id: 'mira', amount: 999 }, {});
  const round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleActorByKey(round, 'character:mira').status, 'skipped');
  round.phase = 'resolved';
  round.resolvedAt = '2026-01-01T00:00:00.000Z';

  const res = openBattle(game, undefined);
  assert.equal(res.ok, true);
  const reopened = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleActorByKey(reopened, 'character:mira').status, 'pending');
  assert.equal(reopened.participants.some((entry) => entry.id === 'mira'), true);
});

test('battle: a character who split from the line stays left and is dropped on reuse', () => {
  const game = threadGame();
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' }
  ]);
  DnD.executeTool(game, 'thread', {
    action: 'split', name: 'North Alley', character_ids: ['mira'], location: 'North Alley'
  }, { content: { files: {} } });
  const round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleActorByKey(round, 'character:mira').status, 'left');
  round.phase = 'resolved';
  round.resolvedAt = '2026-01-01T00:00:00.000Z';

  const res = openBattle(game, undefined);
  assert.equal(res.ok, true);
  const reopened = DnD.roundForThread(game, 'main');
  assert.deepEqual(Array.from(reopened.battle.order, (actor) => actor.key), ['character:kael']);
});

test('battle: NPC death marks left while an in-scene NPC at 0 HP is skipped', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main', { hp: { current: 5, max: 5 } });
  addNpc(game, 'ogre', 'main', { hp: { current: 5, max: 5 } });
  openBattle(game, [
    { kind: 'npc', id: 'goblin', side: 'enemy' },
    { kind: 'npc', id: 'ogre', side: 'enemy' },
    { kind: 'character', id: 'kael', side: 'party' }
  ]);
  const downed = DnD.executeTool(game, 'npc', { action: 'damage', id: 'goblin', amount: 5 }, { threadId: 'main' });
  assert.equal(downed.ok, true);
  let round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleActorByKey(round, 'npc:goblin').status, 'skipped');
  assert.equal(DnD.battleCurrentActor(round).key, 'npc:ogre');

  const dead = DnD.executeTool(game, 'npc', { action: 'set', id: 'ogre', status: 'dead' }, { threadId: 'main' });
  assert.equal(dead.ok, true);
  round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleActorByKey(round, 'npc:ogre').status, 'left');
  assert.equal(DnD.battleCurrentActor(round).key, 'character:kael');
});

test('battle: damage after a resolved turn keeps the resolved actor and their XP line', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Kael swings at the goblin.' });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'character:kael' }, { threadId: 'main', settings: {} });
  DnD.roundDeclare(game, 'main', 'mira', { action: 'Mira casts a bolt.' });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'character:mira' }, { threadId: 'main', settings: {} });

  const damage = DnD.executeTool(game, 'character', { action: 'damage', id: 'kael', amount: 999 }, {});
  assert.equal(damage.ok, true);

  const round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleCurrentActor(round).key, 'npc:goblin');
  assert.equal(DnD.battleActorByKey(round, 'character:kael').status, 'resolved');
  assert.equal(round.participants.some((entry) => entry.id === 'kael'), true);
  assert.equal(round.participants.find((entry) => entry.id === 'kael').status, 'resolved');
  assert.match(DnD.roundSummary(game, 'main'), /Kael swings at the goblin\./);
});

test('battle: damage does not rewrite an actor already marked left', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  DnD.executeTool(game, 'thread', {
    action: 'split', name: 'North Alley', character_ids: ['mira'], location: 'North Alley'
  }, { content: { files: {} } });
  const move = DnD.executeTool(game, 'thread', {
    action: 'move', thread_id: 'main', character_ids: ['mira']
  }, { content: { files: {} } });
  assert.equal(move.ok, false);
  assert.equal(DnD.battleActorByKey(DnD.roundForThread(game, 'main'), 'character:mira').status, 'left');

  const side = game.state.threads.find((thread) => thread.name === 'North Alley');
  const previousThread = game.state.activeThreadId;
  game.state.activeThreadId = side.id;
  const damage = DnD.executeTool(game, 'character', { action: 'damage', id: 'mira', amount: 999 }, {});
  game.state.activeThreadId = previousThread;
  assert.equal(damage.ok, true);

  const round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleActorByKey(round, 'character:mira').status, 'left');
  assert.equal(round.participants.some((entry) => entry.id === 'mira'), false);
});

test('battle: resolve advances two minutes and the next battle round reuses the order', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.id === 'main');
  addNpc(game, 'goblin', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'character:kael' }, { threadId: 'main', settings: {} });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'npc:goblin', note: 'Goblin attacks.' }, { threadId: 'main', settings: {} });
  const before = { day: main.clock.day, minute: main.clock.minute };
  const res = DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 2 }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.equal(main.clock.minute, before.minute + 2);
  assert.equal(DnD.roundForThread(game, 'main').phase, 'resolved');
  assert.equal(DnD.roundForThread(game, 'main').battle.turnPhase, 'ended');

  // A resolved battle does not need close; a bare close must explain that
  // supplying a reason is what ends the fight.
  const prematureClose = DnD.executeTool(game, 'round', { action: 'close' }, { threadId: 'main', settings: {} });
  assert.equal(prematureClose.ok, false);
  assert.match(prematureClose.result, /ends the battle|does not need close/i);
  assert.equal(DnD.roundForThread(game, 'main').phase, 'resolved');
  assert.equal(DnD.roundForThread(game, 'main').battle.endReason, '');

  const next = openBattle(game, undefined);
  assert.equal(next.ok, true);
  const round = DnD.roundForThread(game, 'main');
  assert.equal(round.battle.order[0].id, 'kael');
  assert.equal(round.battle.order[1].id, 'goblin');
  assert.equal(round.battle.order[0].status, 'active');
});

test('battle: close records a reason, does not move time and refuses while resolving', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.id === 'main');
  openBattle(game, [{ kind: 'character', id: 'kael', side: 'party' }]);
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  let res = DnD.executeTool(game, 'round', { action: 'close', reason: 'The goblin flees.' }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, false);
  assert.match(res.result, /resolving/i);
  res = DnD.executeTool(game, 'round', { action: 'next', actor: 'character:kael' }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  const before = { day: main.clock.day, minute: main.clock.minute };
  res = DnD.executeTool(game, 'round', { action: 'close', reason: '   ' }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, false);
  assert.match(res.result, /reason/i);
  assert.match(res.result, /ends the battle|does not need close/i);
  res = DnD.executeTool(game, 'round', { action: 'close', reason: 'The goblin flees.' }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.equal(DnD.roundForThread(game, 'main').phase, 'closed');
  assert.equal(DnD.roundForThread(game, 'main').battle.endReason, 'The goblin flees.');
  assert.deepEqual({ day: main.clock.day, minute: main.clock.minute }, before);
});

test('battle: full handoff loop resolves two minutes and reuses the order', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'character', id: 'mira', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'character:kael' }, { threadId: 'main', settings: {} });
  DnD.roundDeclare(game, 'main', 'mira', { action: 'Cast a spell.' });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'character:mira' }, { threadId: 'main', settings: {} });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'npc:goblin', note: 'Goblin attacks Kael.' }, { threadId: 'main', settings: {} });
  const before = game.state.threads.find((thread) => thread.id === 'main').clock.minute;
  const res = DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 2 }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.equal(game.state.threads.find((thread) => thread.id === 'main').clock.minute, before + 2);
  assert.equal(DnD.roundForThread(game, 'main').battle.turnPhase, 'ended');

  // The next battle round reopens with an omitted order and reuses the same
  // actors in the same positions, reset to a fresh active/pending cycle.
  const reopened = openBattle(game, undefined);
  assert.equal(reopened.ok, true);
  const next = DnD.roundForThread(game, 'main');
  assert.deepEqual(
    Array.from(next.battle.order, (actor) => actor.key),
    ['character:kael', 'character:mira', 'npc:goblin']
  );
  assert.equal(next.battle.order[0].status, 'active');
  assert.equal(next.battle.order[1].status, 'pending');
  assert.equal(next.battle.order[2].status, 'pending');
  assert.equal(next.battle.turnIndex, 0);
  assert.equal(next.battle.turnPhase, 'declaring');
});

test('battle: round next sets and clears the 停手 stance', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  DnD.roundDeclare(game, 'main', 'kael', { action: '收起武器。' });
  let res = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:kael', stand_down: true
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  let round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleActorByKey(round, 'character:kael').standDown, true);
  assert.match(DnD.roundSummary(game, 'main'), /停手/);

  res = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'npc:goblin', note: '地精也收起武器。', stand_down: true
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleActorByKey(round, 'npc:goblin').standDown, true);
  let hint = DnD.battleEndHint(game, 'main');
  assert.equal(hint.ceasefire, true);
  assert.equal(hint.canEnd, true);
  assert.match(hint.reasons.join(' '), /stand down|停手/i);

  res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 2
  }, { threadId: 'main', settings: {}, content: { files: {} } });
  assert.equal(res.ok, true);
  res = openBattle(game, undefined);
  assert.equal(res.ok, true);
  round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleActorByKey(round, 'character:kael').standDown, true);

  DnD.roundDeclare(game, 'main', 'kael', { action: '拔剑攻击。' });
  res = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:kael', stand_down: false
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleActorByKey(round, 'character:kael').standDown, false);
  hint = DnD.battleEndHint(game, 'main');
  assert.equal(hint.ceasefire, false);
});

test('battle: round next stand_up clears prone from the current character', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  game.characters.kael.combat.conditions = ['prone'];
  DnD.roundDeclare(game, 'main', 'kael', { action: '起身并举盾。' });
  const res = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:kael', stand_up: true
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.deepEqual(Array.from(game.characters.kael.combat.conditions), []);
});

test('battle: round next stand_up clears prone from the current NPC', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main', { conditions: ['prone'] });
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  DnD.roundDeclare(game, 'main', 'kael', { action: '等待。' });
  let res = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:kael', stand_up: false
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.deepEqual(Array.from(game.state.npcs.find((n) => n.id === 'goblin').conditions), ['prone']);
  res = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'npc:goblin', note: '地精从地上爬起。', stand_up: true
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.deepEqual(Array.from(game.state.npcs.find((n) => n.id === 'goblin').conditions), []);
});

test('battle: ceasefire hint ignores actors who cannot act', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  addNpc(game, 'dying-one', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' },
    { kind: 'npc', id: 'dying-one', side: 'enemy' }
  ]);
  DnD.roundDeclare(game, 'main', 'kael', { action: '收起武器。' });
  let res = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:kael', stand_down: true
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'npc', {
    action: 'set', id: 'dying-one', conditions: ['濒死']
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'npc', {
    action: 'damage', id: 'goblin', amount: 999
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  const round = DnD.roundForThread(game, 'main');
  assert.equal(DnD.battleActorByKey(round, 'npc:goblin').status, 'skipped');
  assert.equal(DnD.battleActorByKey(round, 'npc:dying-one').status, 'skipped');
  const hint = DnD.battleEndHint(game, 'main');
  assert.equal(hint.ceasefire, true);
  assert.match(hint.reasons.join(' '), /stand down|停手/i);
});

test('battle: a non-stand-down actor prevents the ceasefire hint', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  addNpc(game, 'goblin-2', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' },
    { kind: 'npc', id: 'goblin-2', side: 'enemy' }
  ]);
  DnD.roundDeclare(game, 'main', 'kael', { action: '收起武器。' });
  let res = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'character:kael', stand_down: true
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'npc:goblin', note: '地精收起武器。', stand_down: true
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  const hint = DnD.battleEndHint(game, 'main');
  assert.equal(hint.ceasefire, false);
  assert.doesNotMatch(hint.reasons.join(' '), /stand down|停手/i);
});

test('battle: end hint recognizes the Chinese fled status 逃离', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  game.state.npcs.find((npc) => npc.id === 'goblin').status = '逃离';
  const hint = DnD.battleEndHint(game, 'main');
  assert.equal(hint.canEnd, true);
  assert.equal(hint.sides.enemy.usable, 0);
  assert.match(hint.reasons.join(' '), /enemy/i);
});

test('battle: end hint recognizes 死亡 and 逃跑 NPC statuses and 0 HP', () => {
  const game = threadGame();
  addNpc(game, 'dead-one', 'main');
  addNpc(game, 'fled-one', 'main');
  addNpc(game, 'downed-one', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'dead-one', side: 'enemy' },
    { kind: 'npc', id: 'fled-one', side: 'enemy' },
    { kind: 'npc', id: 'downed-one', side: 'enemy' }
  ]);
  const npc = (id) => game.state.npcs.find((entry) => entry.id === id);
  npc('dead-one').status = '死亡';
  npc('fled-one').status = '逃跑';
  npc('downed-one').hp.current = 0;
  const hint = DnD.battleEndHint(game, 'main');
  assert.equal(hint.canEnd, true);
  assert.equal(hint.sides.enemy.usable, 0);
});

test('battle: an order from another line cannot add an NPC', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'other-line');
  const res = openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  assert.equal(res.ok, false);
  assert.match(res.result, /not usable/i);
});

test('battle: round join is rejected while the current turn is resolving', () => {
  const game = threadGame();
  openBattle(game, [{ kind: 'character', id: 'kael', side: 'party' }]);
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  const res = DnD.executeTool(game, 'round', {
    action: 'join', kind: 'character', id: 'mira', side: 'party'
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, false);
  assert.match(res.result, /resolving/i);
});

test('battle: order rejects 25 character entries at the 24 participant boundary', () => {
  const game = threadGame();
  const order = [{ kind: 'character', id: 'kael', side: 'party' }];
  for (let i = 0; i < 24; i += 1) {
    const id = `extra-${i}`;
    addAi(game, id, `Extra ${i}`, 'Rogue');
    order.push({ kind: 'character', id, side: 'party' });
  }
  const res = openBattle(game, order);
  assert.equal(res.ok, false);
  assert.match(res.result, /24|character/i);
  assert.equal(DnD.roundForThread(game, 'main'), null);
});

test('battle: round join cannot exceed the 24-character participant boundary', () => {
  const game = threadGame();
  const order = [{ kind: 'character', id: 'kael', side: 'party' }];
  for (let i = 0; i < 23; i += 1) {
    const id = `extra-${i}`;
    addAi(game, id, `Extra ${i}`, 'Rogue');
    order.push({ kind: 'character', id, side: 'party' });
  }
  assert.equal(openBattle(game, order).ok, true);
  addAi(game, 'late', 'Late', 'Rogue');
  const res = DnD.executeTool(game, 'round', {
    action: 'join', kind: 'character', id: 'late', side: 'party'
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, false);
  assert.match(res.result, /24|character/i);
});

test('battle: an order entry without a valid side is rejected', () => {
  const game = threadGame();
  let res = openBattle(game, [{ kind: 'character', id: 'kael' }]);
  assert.equal(res.ok, false);
  assert.match(res.result, /side/i);
  res = openBattle(game, [{ kind: 'character', id: 'kael', side: 'bogus' }]);
  assert.equal(res.ok, false);
  assert.match(res.result, /side/i);
});

test('battle: a neutral-only order opens but never produces an end hint', () => {
  const game = threadGame();
  const res = openBattle(game, [{ kind: 'character', id: 'kael', side: 'neutral' }]);
  assert.equal(res.ok, true);
  const hint = DnD.battleEndHint(game, 'main');
  assert.equal(hint.canEnd, false);
  assert.deepEqual(Array.from(hint.reasons), []);
  assert.equal(hint.sides.party.total, 0);
  assert.equal(hint.sides.enemy.total, 0);
});

test('battle: a non-array order is invalid rather than omitted', () => {
  const game = threadGame();
  const res = openBattle(game, 'kael');
  assert.equal(res.ok, false);
  assert.match(res.result, /array|order/i);
});

test('battle: a DM-controlled character cannot declare for itself', () => {
  const game = threadGame();
  const nora = DnD.newCharacter('nora', { name: 'Nora', class: 'Cleric', level: 1 });
  game.characters.nora = nora;
  game.players.nora = { controller: 'dm', enabled: true, api: null };
  game.state.party.push('nora');
  const main = game.state.threads.find((thread) => thread.id === 'main');
  if (!main.present.includes('nora')) main.present.push('nora');
  openBattle(game, [
    { kind: 'character', id: 'nora', side: 'party' },
    { kind: 'character', id: 'kael', side: 'party' }
  ]);
  assert.throws(() => DnD.roundDeclare(game, 'main', 'nora', { action: 'Attack.' }), /DM|dm/i);
  assert.equal(DnD.roundForThread(game, 'main').battle.turnPhase, 'declaring');
});

test('battle: an NPC sharing a PC id cannot resolve the character participant', () => {
  const game = threadGame();
  addNpc(game, 'mira', 'main');
  openBattle(game, [
    { kind: 'npc', id: 'mira', side: 'enemy' },
    { kind: 'character', id: 'mira', side: 'party' },
    { kind: 'character', id: 'kael', side: 'party' }
  ]);
  const res = DnD.executeTool(game, 'round', {
    action: 'next', actor: 'npc:mira', note: 'The NPC snarls.'
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  const round = DnD.roundForThread(game, 'main');
  const participant = round.participants.find((entry) => entry.id === 'mira');
  assert.equal(participant.status, 'thinking');
});

test('battle: end hint recognizes downed enemies and downed party members', () => {
  const game = threadGame();
  addNpc(game, 'goblin', 'main');
  openBattle(game, [
    { kind: 'character', id: 'kael', side: 'party' },
    { kind: 'npc', id: 'goblin', side: 'enemy' }
  ]);
  let hint = DnD.battleEndHint(game, 'main');
  assert.equal(hint.canEnd, false);
  assert.equal(hint.sides.party.total, 1);
  assert.equal(hint.sides.party.usable, 1);
  assert.equal(hint.sides.enemy.total, 1);
  assert.equal(hint.sides.enemy.usable, 1);
  const status = DnD.executeTool(game, 'round', { action: 'status' }, { threadId: 'main', settings: {} });
  assert.equal(status.ok, true);
  assert.equal(status.battleEndHint.canEnd, false);
  const goblin = game.state.npcs.find((npc) => npc.id === 'goblin');
  goblin.status = 'fled';
  hint = DnD.battleEndHint(game, 'main');
  assert.equal(hint.canEnd, true);
  assert.match(hint.reasons.join(' '), /enemy/i);
  assert.equal(hint.sides.enemy.usable, 0);
  game.characters.kael.combat.hp.current = 0;
  hint = DnD.battleEndHint(game, 'main');
  assert.match(hint.reasons.join(' '), /party/i);
  assert.equal(hint.sides.party.usable, 0);
});
