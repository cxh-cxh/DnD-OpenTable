import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';

const { DnD } = loadCore();

function journey(overrides = {}) {
  return DnD.normalizeJourney({
    threadId: 'main',
    participantIds: ['pc'],
    from: 'Orlane',
    to: 'Hookhill',
    startedAt: { day: 1, minute: 480 },
    lastProgressAt: { day: 1, minute: 480 },
    remainingMinutes: 600,
    status: 'traveling',
    ...overrides
  }, { day: 1, minute: 480 });
}

test('journey: normalize derives reference total and encounter guidance', () => {
  const j = journey({
    remainingMinutes: 540,
    travelElapsedMinutes: 60,
    encounterIntervalMinutes: 90
  });
  assert.equal(j.totalMinutes, 600);
  assert.equal(j.encounterIntervalMinutes, 90);
  assert.equal(j.lastTravelMinutes, 0);
});

test('journey: progress helper reports reference minutes, not clock', () => {
  const j = journey({ totalMinutes: 600, remainingMinutes: 300, travelElapsedMinutes: 300 });
  const p = DnD.journeyProgress(j);
  assert.equal(p.percent, 50);
  assert.equal(p.total, 600);
  assert.equal(p.elapsed, 300);
  assert.equal(p.remaining, 300);
  assert.equal(p.label, 'Orlane → Hookhill');
});

test('journey: normalize bounds corrupt totals and elapsed', () => {
  const j = journey({ totalMinutes: 999999, remainingMinutes: 999999, travelElapsedMinutes: 0 });
  assert.equal(j.totalMinutes, 43200);
  assert.equal(j.remainingMinutes, 43200);
  const overElapsed = journey({ totalMinutes: 600, remainingMinutes: 300, travelElapsedMinutes: 9999 });
  assert.equal(overElapsed.travelElapsedMinutes, 600);
  assert.equal(DnD.journeyProgress(overElapsed).percent, 100);
});

test('journey: progress clamps odd or legacy totals', () => {
  const j = journey({ totalMinutes: 0, remainingMinutes: 0, travelElapsedMinutes: 0 });
  const p = DnD.journeyProgress(j);
  assert.equal(p.percent, 0);
  assert.equal(p.total, 0);
});

test('journey: turn hint separates travel montage from paused journey', () => {
  const traveling = DnD.travelTurnHint(journey());
  assert.match(traveling, /60/);
  assert.match(traveling, /遭遇/);
  assert.match(traveling, /事件/);
  const paused = DnD.travelTurnHint(journey({ status: 'paused', pauseReason: 'manual' }));
  assert.match(paused, /resume/i);
});

test('journey: combat pause reason survives normalization', () => {
  const j = journey({ status: 'paused', pauseReason: 'combat' });
  assert.equal(j.pauseReason, 'combat');
});

function routeGame() {
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Travel', currentLocation: 'Orlane' }),
    characters: [DnD.newCharacter('pc', { name: 'PC', class: 'Fighter', level: 1 })],
    players: { pc: { controller: 'human', enabled: false, api: null } }
  });
  DnD.worldWrite(game, {
    path: 'world/routes/orlane-hookhill.md',
    kind: 'route',
    title: 'Orlane Road',
    summary: 'Mud road',
    body: 'A day of mud.',
    meta: { id: 'orlane-hookhill', from: 'Orlane', to: 'Hookhill', minutes: 600, danger: 'unsafe' }
  }, { actor: 'dm1', threadId: 'main' });
  const main = DnD.mainThreadOf(game);
  main.location = 'Orlane';
  game.state.world.currentLocation = 'Orlane';
  return game;
}

test('journey advance: 60 reference minutes updates progress', () => {
  const game = routeGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const main = DnD.mainThreadOf(game);
  const { journey, event } = DnD.advanceJourneyOnRoundResolve(game, main, 60);
  assert.equal(event, null);
  assert.equal(journey.remainingMinutes, 540);
  assert.equal(journey.travelElapsedMinutes, 60);
  assert.equal(journey.lastTravelMinutes, 60);
});

test('journey advance: zero progress marks a stopped non-travel round', () => {
  const game = routeGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const main = DnD.mainThreadOf(game);
  const { journey, event } = DnD.advanceJourneyOnRoundResolve(game, main, 0);
  assert.equal(event, null);
  assert.equal(journey.remainingMinutes, 600);
  assert.equal(journey.lastTravelMinutes, 0);
});

test('journey advance: waypoint caps at its reference minute', () => {
  const game = routeGame();
  DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe',
    waypoints: [{ atTravelMinute: 360, name: 'Ford', type: 'ford', stop: true }]
  });
  const main = DnD.mainThreadOf(game);
  DnD.advanceJourneyOnRoundResolve(game, main, 330);
  const { journey, event } = DnD.advanceJourneyOnRoundResolve(game, main, 60);
  assert.equal(event.type, 'waypoint');
  assert.match(event.message, /Ford/);
  assert.equal(journey.travelElapsedMinutes, 360);
  assert.equal(journey.remainingMinutes, 240);
  assert.equal(journey.waypointIndex, 1);
  assert.equal(journey.status, 'traveling');
});

test('journey advance: arrival sets location and last wake', () => {
  const game = routeGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const main = DnD.mainThreadOf(game);
  const { journey, event } = DnD.advanceJourneyOnRoundResolve(game, main, 600);
  assert.equal(event.type, 'arrival');
  assert.equal(journey.status, 'arrived');
  assert.equal(journey.remainingMinutes, 0);
  assert.equal(main.location, 'Hookhill');
  assert.equal(game.state.world.currentLocation, 'Hookhill');
  assert.equal(game.lastWakes.pc.reason, 'travel-arrive');
});

test('journey advance: low supplies is a notice, not an auto-pause', () => {
  const game = routeGame();
  DnD.setSurvivalEnabled(game, true);
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  game.survival.pc.satiety = 0;
  const main = DnD.mainThreadOf(game);
  const { journey, event } = DnD.advanceJourneyOnRoundResolve(game, main, 60);
  assert.equal(event.type, 'supplies');
  assert.equal(journey.status, 'traveling');
});

test('journey advance: paused journey rejects route progress', () => {
  const game = routeGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const main = DnD.mainThreadOf(game);
  DnD.pauseJourney(game, main, DnD.journeyForThread(game, main.id), 'manual');
  assert.throws(() => DnD.advanceJourneyOnRoundResolve(game, main, 60), /paused/i);
});

test('journey advance: does not roll encounters itself', () => {
  const game = routeGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const before = game.rolls.length;
  const main = DnD.mainThreadOf(game);
  DnD.advanceJourneyOnRoundResolve(game, main, 60);
  assert.equal(game.rolls.length, before);
});

test('journey migration: old travel waits settle survival before removal', () => {
  const game = routeGame();
  DnD.setSurvivalEnabled(game, true);
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const main = DnD.mainThreadOf(game);
  const journey = DnD.journeyForThread(game, main.id);
  game.waits.pc = DnD.normalizeCharacterWait({
    activity: 'ride', startedAt: main.clock, until: { day: 1, minute: 540 },
    travel: { journeyId: journey.id }, survivalMode: 'paused'
  }, main.clock);
  main.clock = { day: 1, minute: 540 };
  DnD.syncWorldToMainThread(game);
  game.survival.pc.satiety = 100;
  const removed = DnD.migrateLegacyTravelWaits(game);
  assert.equal(removed, 1);
  assert.equal(game.waits.pc, undefined);
  assert.equal(game.survival.pc.satiety, 100);
  assert.equal(game.survival.pc.lastSettledAt.day, 1);
  assert.equal(game.survival.pc.lastSettledAt.minute, 540);
});

test('journey migration: orphan paused travel wait still decays survival', () => {
  const game = routeGame();
  DnD.setSurvivalEnabled(game, true);
  const main = DnD.mainThreadOf(game);
  game.waits.pc = DnD.normalizeCharacterWait({
    activity: 'ride', startedAt: main.clock, until: { day: 1, minute: 540 },
    travel: { journeyId: 'missing-journey' }, survivalMode: 'paused'
  }, main.clock);
  main.clock = { day: 1, minute: 540 };
  DnD.syncWorldToMainThread(game);
  game.survival.pc.satiety = 100;
  const removed = DnD.migrateLegacyTravelWaits(game);
  assert.equal(removed, 1);
  assert.equal(game.waits.pc, undefined);
  assert.ok(game.survival.pc.satiety < 100);
});

test('journey migration: old unsafe travel wait charges survival before removal', () => {
  const game = routeGame();
  DnD.setSurvivalEnabled(game, true);
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const main = DnD.mainThreadOf(game);
  const journey = DnD.journeyForThread(game, main.id);
  game.waits.pc = DnD.normalizeCharacterWait({
    activity: 'ride', startedAt: main.clock, until: { day: 1, minute: 540 },
    travel: { journeyId: journey.id }, survivalMode: 'normal'
  }, main.clock);
  main.clock = { day: 1, minute: 540 };
  DnD.syncWorldToMainThread(game);
  game.survival.pc.satiety = 100;
  DnD.migrateLegacyTravelWaits(game);
  assert.ok(game.survival.pc.satiety < 100);
  assert.equal(game.waits.pc, undefined);
});

test('journey migration: legacy checkpoint/checkin fields are dropped', () => {
  const j = DnD.normalizeJourney({
    threadId: 'main', participantIds: ['pc'], from: 'A', to: 'B',
    remainingMinutes: 600, travelElapsedMinutes: 0,
    checkinMinutes: 360, checkpoint: { reasons: ['checkin'] },
    nextCheckpointAt: { day: 1, minute: 600 }, autoContinue: true, campAtNight: false,
    status: 'paused'
  }, { day: 1, minute: 480 });
  assert.equal(j.checkinMinutes, undefined);
  assert.equal(j.checkpoint, undefined);
  assert.equal(j.nextCheckpointAt, undefined);
  assert.equal(j.autoContinue, undefined);
  assert.equal(j.campAtNight, undefined);
});
