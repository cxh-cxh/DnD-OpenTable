import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';

const { DnD } = loadCore();
const { threadGame } = createFixtures(DnD);

function routeGame({ survival = false, danger = 'unsafe' } = {}) {
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Travel', currentLocation: 'Orlane' }),
    characters: [DnD.newCharacter('pc', { name: 'PC', class: 'Fighter', level: 1 })],
    players: { pc: { controller: 'human', enabled: false, api: null } }
  });
  DnD.worldWrite(game, {
    path: 'world/routes/orlane-hookhill.md', kind: 'route', title: 'Orlane Road',
    summary: 'Mud road', body: 'A day of mud.',
    meta: { id: 'orlane-hookhill', from: 'Orlane', to: 'Hookhill', minutes: 600, danger }
  }, { actor: 'dm1', threadId: 'main' });
  const main = DnD.mainThreadOf(game);
  main.location = 'Orlane';
  game.state.world.currentLocation = 'Orlane';
  if (survival) DnD.setSurvivalEnabled(game, true);
  return game;
}

function start(game, extra = {}) {
  return DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe', ...extra
  });
}

function openReview(game) {
  DnD.roundOpen(game, 'main', { scene: 'The road.' });
  DnD.roundMarkReview(game, 'main');
}

test('travel round: rejects more than 60 clock minutes', () => {
  const game = routeGame();
  start(game);
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 61, travel_minutes: 61
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /60/);
});

test('travel round: active journey requires travel_minutes', () => {
  const game = routeGame();
  start(game);
  openReview(game);
  const res = DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 60 }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /travel_minutes/);
});

test('travel round: null, empty and non-numeric travel_minutes are rejected', () => {
  const game = routeGame();
  start(game);
  openReview(game);
  for (const value of [null, '', 'abc']) {
    const res = DnD.executeTool(game, 'round', {
      action: 'resolve', duration_minutes: 60, travel_minutes: value
    }, { threadId: 'main' });
    assert.equal(res.ok, false, JSON.stringify(value));
    assert.match(res.result, /travel_minutes/, JSON.stringify(value));
  }
});

test('travel round: travel_minutes cannot exceed 2x duration_minutes', () => {
  const game = routeGame();
  start(game);
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10, travel_minutes: 30
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /2x/);
});

test('travel round: paused journey rejects positive travel_minutes', () => {
  const game = routeGame();
  start(game);
  DnD.executeTool(game, 'travel', { action: 'stop' });
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10, travel_minutes: 10
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /resume/);
});

test('travel round: tick is rejected while a journey is traveling', () => {
  const game = routeGame();
  start(game);
  const res = DnD.executeTool(game, 'tick', { advance_minutes: 10, reason: 'test' });
  assert.equal(res.ok, false);
  assert.match(res.result, /active journey|round resolve/i);
});

test('travel round: departure starts the journey and credits the first leg', () => {
  const game = routeGame();
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 60, travel_minutes: 60,
    departure_to: 'Hookhill', departure_route_id: 'orlane-hookhill'
  }, { threadId: 'main' });
  assert.equal(res.ok, true, res.result);
  const j = DnD.journeyForThread(game, 'main');
  const main = DnD.mainThreadOf(game);
  assert.equal(j.status, 'traveling');
  assert.equal(j.from, 'Orlane');
  assert.equal(j.to, 'Hookhill');
  assert.equal(j.travelElapsedMinutes, 60);
  assert.equal(j.remainingMinutes, 540);
  assert.equal(j.lastTravelMinutes, 60);
  assert.equal(DnD.diffWorldClock(j.startedAt, main.clock), 60);
  assert.equal(DnD.journeyProgress(j).percent, 10);

  openReview(game);
  const next = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 60, travel_minutes: 60
  }, { threadId: 'main' });
  assert.equal(next.ok, true, next.result);
  assert.equal(DnD.journeyForThread(game, 'main').remainingMinutes, 480);
});

test('travel round: departure defaults the first leg to the round duration', () => {
  const game = routeGame();
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 30,
    departure_to: 'Hookhill', departure_route_id: 'orlane-hookhill'
  }, { threadId: 'main' });
  assert.equal(res.ok, true, res.result);
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(j.travelElapsedMinutes, 30);
  assert.equal(j.remainingMinutes, 570);
});

test('travel round: departure can replace an arrived journey for the next leg', () => {
  const game = routeGame();
  openReview(game);
  const first = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 60, travel_minutes: 60,
    departure_to: 'Hookhill', departure_route_id: 'orlane-hookhill'
  }, { threadId: 'main' });
  assert.equal(first.ok, true, first.result);
  DnD.advanceJourneyOnRoundResolve(game, DnD.mainThreadOf(game), 540);
  assert.equal(DnD.journeyForThread(game, 'main').status, 'arrived');

  openReview(game);
  const second = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 60, travel_minutes: 60,
    departure_to: 'Next Stop', departure_minutes: 300
  }, { threadId: 'main' });
  assert.equal(second.ok, true, second.result);
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(j.status, 'traveling');
  assert.equal(j.from, 'Hookhill');
  assert.equal(j.to, 'Next Stop');
  assert.equal(j.travelElapsedMinutes, 60);
  assert.equal(j.remainingMinutes, 240);
});

test('travel round: departure with an existing journey is rejected', () => {
  const game = routeGame();
  start(game);
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 60, travel_minutes: 60,
    departure_to: 'Hookhill', departure_route_id: 'orlane-hookhill'
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /already.*journey|active journey/i);
});

test('travel round: departure without a route or total is rejected', () => {
  const game = routeGame();
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 60, travel_minutes: 60,
    departure_to: 'Hookhill'
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /duration_minutes|route/i);
});

test('travel round: normal pace advances 60 reference minutes', () => {
  const game = routeGame();
  start(game);
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 60, travel_minutes: 60
  }, { threadId: 'main' });
  assert.equal(res.ok, true, res.result);
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(j.remainingMinutes, 540);
  assert.equal(j.travelElapsedMinutes, 60);
  assert.equal(DnD.roundForThread(game, 'main').travelMinutes, 60);
});

test('travel round: fast pace advances 90 and drains more survival', () => {
  const game = routeGame({ survival: true });
  start(game);
  game.survival.pc.satiety = 100;
  const before = game.survival.pc.satiety;
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 60, travel_minutes: 90
  }, { threadId: 'main' });
  assert.equal(res.ok, true, res.result);
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(j.travelElapsedMinutes, 90);
  assert.ok(game.survival.pc.satiety < before - 2);
});

test('travel round: safe journey pauses survival', () => {
  const game = routeGame({ survival: true, danger: 'safe' });
  start(game, { danger: 'safe', self_sufficient: true });
  game.survival.pc.satiety = 100;
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 60, travel_minutes: 60
  }, { threadId: 'main' });
  assert.equal(res.ok, true, res.result);
  assert.equal(game.survival.pc.satiety, 100);
});

test('travel round: a safe-route event round still drains survival', () => {
  const game = routeGame({ survival: true, danger: 'safe' });
  start(game, { danger: 'safe', self_sufficient: true });
  game.survival.pc.satiety = 100;
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10, travel_minutes: 0
  }, { threadId: 'main' });
  assert.equal(res.ok, true, res.result);
  assert.ok(game.survival.pc.satiety < 100);
});

test('travel round: no journey rejects travel_minutes', () => {
  const game = threadGame();
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10, travel_minutes: 10
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /no active journey/i);
});

test('travel round: arrived journey rejects travel_minutes', () => {
  const game = routeGame();
  start(game);
  DnD.advanceJourneyOnRoundResolve(game, DnD.mainThreadOf(game), 600);
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10, travel_minutes: 10
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /journey|active/i);
});

test('travel round: cancelled journey rejects travel_minutes', () => {
  const game = routeGame();
  start(game);
  DnD.executeTool(game, 'travel', { action: 'cancel' });
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10, travel_minutes: 10
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /journey|active/i);
});

test('travel round: travel_minutes 0 is a non-travel scene', () => {
  const game = routeGame();
  start(game);
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10, travel_minutes: 0
  }, { threadId: 'main' });
  assert.equal(res.ok, true, res.result);
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(j.remainingMinutes, 600);
  assert.equal(j.lastTravelMinutes, 0);
});

test('travel round: an event round does not count clock time as route progress', () => {
  const game = routeGame();
  start(game);
  openReview(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10, travel_minutes: 0
  }, { threadId: 'main' });
  assert.equal(res.ok, true, res.result);
  const main = DnD.mainThreadOf(game);
  const j = DnD.journeyForThread(game, 'main');
  assert.deepEqual(j.lastProgressAt, main.clock);
  const stopped = DnD.executeTool(game, 'travel', { action: 'stop' });
  assert.equal(stopped.ok, true, stopped.result);
  assert.equal(DnD.journeyForThread(game, 'main').remainingMinutes, 600);
});

test('travel round: opening a battle pauses the journey', () => {
  const game = routeGame();
  start(game);
  const res = DnD.executeTool(game, 'round', {
    action: 'open', mode: 'battle', scene: 'Ambush on the road.',
    order: [{ kind: 'character', id: 'pc', side: 'party' }]
  }, { threadId: 'main' });
  assert.equal(res.ok, true, res.result);
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(j.status, 'paused');
  assert.equal(j.pauseReason, 'combat');
  assert.doesNotMatch(DnD.travelTurnHint(j), /60 分钟旅行轮/);
});

test('travel round: travel start leaves no legacy wait and travel mode is explore', () => {
  const game = routeGame();
  start(game);
  assert.equal(game.waits.pc, undefined);
  const round = DnD.roundOpen(game, 'main', { scene: 'A checkpoint.', mode: 'travel' });
  assert.equal(round.mode, 'explore');
  assert.equal(game.waits.pc, undefined);
  DnD.roundResolve(game, 'main', { durationMinutes: 1 });
  DnD.roundClose(game, 'main');
  game.characters.pc.combat.hp.current = 0;
  assert.throws(
    () => DnD.roundOpen(game, 'main', { scene: 'Nobody can act.' }),
    /able participant/
  );
  assert.equal(game.waits.pc, undefined);
});

test('travel round: the round schema no longer offers a travel mode', () => {
  const game = routeGame();
  const roundTool = DnD.dmToolsFor(game).find((tool) => tool.function.name === 'round');
  assert.equal(roundTool.function.parameters.properties.mode.enum.includes('travel'), false);
  assert.ok(roundTool.function.parameters.properties.travel_minutes);
});

test('travel round: a multi-round event stays non-travel, then travel resumes at 60', () => {
  const game = routeGame();
  start(game);
  for (let i = 0; i < 2; i++) {
    openReview(game);
    const eventRes = DnD.executeTool(game, 'round', {
      action: 'resolve', duration_minutes: 10, travel_minutes: 0
    }, { threadId: 'main' });
    assert.equal(eventRes.ok, true, eventRes.result);
    assert.equal(DnD.journeyForThread(game, 'main').remainingMinutes, 600);
  }
  openReview(game);
  const travelRes = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 60, travel_minutes: 60
  }, { threadId: 'main' });
  assert.equal(travelRes.ok, true, travelRes.result);
  assert.equal(DnD.journeyForThread(game, 'main').remainingMinutes, 540);
});
