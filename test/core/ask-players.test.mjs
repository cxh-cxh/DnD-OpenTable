import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';

const { DnD } = loadCore();
const { threadGame, addAi } = createFixtures(DnD);

function mainThread(game) {
  return game.state.threads.find((thread) => thread.kind === 'main');
}

function ask(game, args) {
  return DnD.executeTool(game, 'ask_players', args, { threadId: mainThread(game).id });
}

function openRound(game, scene = 'A room.') {
  const res = DnD.executeTool(game, 'round', { action: 'open', scene }, { threadId: mainThread(game).id });
  assert.equal(res.ok, true);
  return res;
}

test('ask_players: valid AI target returns a table-talk deferred payload', () => {
  const game = threadGame();
  const res = ask(game, { targets: ['mira'], text: '你怎么看？' });
  assert.equal(res.ok, true);
  assert.equal(res.deferred.type, 'tableTalk');
  assert.deepEqual(Array.from(res.deferred.payload.targets), ['mira']);
  assert.equal(res.deferred.payload.text, '你怎么看？');
});

test('ask_players: rejects a non-AI target', () => {
  const game = threadGame();
  const res = ask(game, { targets: ['kael'] });
  assert.equal(res.ok, false);
  assert.match(res.result, /不是 AI 玩家/);
});

test('ask_players: rejects an absent target', () => {
  const game = threadGame();
  addAi(game, 'absent', 'Absent One', 'Rogue');
  const main = mainThread(game);
  main.present = main.present.filter((id) => id !== 'absent');
  const res = ask(game, { targets: ['absent'] });
  assert.equal(res.ok, false);
  assert.match(res.result, /不在当前线/);
});

test('ask_players: does not bridge a target on another line', () => {
  const game = threadGame();
  const main = mainThread(game);
  addAi(game, 'sideai', 'Side Line Scout', 'Rogue');
  main.present = main.present.filter((id) => id !== 'sideai');
  game.state.threads.push({
    id: 'side-1',
    name: 'North Alley',
    kind: 'side',
    status: 'active',
    location: 'North Alley',
    present: ['sideai'],
    clock: { ...main.clock }
  });
  const res = ask(game, { targets: ['sideai'] });
  assert.equal(res.ok, false);
  assert.match(res.result, /不在当前线/);
});

test('ask_players: rejects a waiting target', () => {
  const game = threadGame();
  const main = mainThread(game);
  game.waits.mira = DnD.normalizeCharacterWait({
    activity: 'sleeping',
    startedAt: main.clock,
    until: DnD.addWorldMinutes(main.clock, 30)
  }, main.clock);
  const res = ask(game, { targets: ['mira'] });
  assert.equal(res.ok, false);
  assert.match(res.result, /无法回应/);
});

test('ask_players: skips thinking declarations and accepts declared AIs', () => {
  const game = threadGame();
  addAi(game, 'maro', 'Maro Vey', 'Bard');
  openRound(game);
  let res = ask(game, { targets: ['mira'] });
  assert.equal(res.ok, false);
  assert.match(res.result, /正在提交本轮行动|无法回应/);

  DnD.roundDeclare(game, mainThread(game).id, 'maro', {
    status: 'declared',
    action: 'Hold the door.'
  });
  res = ask(game, { targets: ['mira', 'maro'] });
  assert.equal(res.ok, true);
  assert.deepEqual(Array.from(res.deferred.payload.targets), ['maro']);
  assert.match(res.result, /跳过/);
});

test('ask_players: rejects during round review', () => {
  const game = threadGame();
  openRound(game);
  DnD.roundMarkReview(game, mainThread(game).id);
  const res = ask(game, { targets: ['mira'] });
  assert.equal(res.ok, false);
  assert.match(res.result, /review|round reference/);
});

test('ask_players: meta and table-talk guards classify the tool correctly', () => {
  assert.equal(DnD.metaBlockedTool('ask_players', {}), 'ask_players');
  assert.equal(DnD.tableTalkBlockedTool('ask_players', {}), '');
});
