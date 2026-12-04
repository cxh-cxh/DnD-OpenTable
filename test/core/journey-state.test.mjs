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

test('journey: turn hint keeps the opening at the current spot and names the next waypoint', () => {
  const traveling = DnD.travelTurnHint(journey({
    waypoints: [{ atTravelMinute: 360, name: '白蜡溪浅滩', stop: true }],
    travelElapsedMinutes: 120,
    remainingMinutes: 480
  }), { id: 'main', clock: { day: 1, minute: 480 } });
  assert.match(traveling, /60/);
  assert.match(traveling, /遭遇/);
  assert.match(traveling, /事件/);
  assert.match(traveling, /当前地点和当前时间/);
  assert.match(traveling, /不要写.*走了/);
  assert.match(traveling, /大半个时辰/);
  assert.match(traveling, /旅行进度就是队伍的真实位置/);
  assert.match(traveling, /不能为了发事件提前写成已接近\/到达/);
  assert.match(traveling, /白蜡溪浅滩/);
  assert.match(traveling, /路线第 360 参考分钟/);
  assert.match(traveling, /4 小时/);
  assert.match(traveling, /12:00/);
  assert.doesNotMatch(traveling, /没有事件就写|简短沿途/);
  const paused = DnD.travelTurnHint(journey({ status: 'paused', pauseReason: 'manual' }));
  assert.match(paused, /resume/i);
  assert.match(paused, /当前地点和当前时间/);
});

test('journey: prompt lines show the next waypoint instead of inviting an opening montage', () => {
  const j = journey({
    waypoints: [{ atTravelMinute: 360, name: '白蜡溪浅滩', stop: true }],
    travelElapsedMinutes: 120,
    remainingMinutes: 480
  });
  const lines = DnD.travelPromptLines({ journeys: { main: j } }, { id: 'main', clock: { day: 1, minute: 480 } }).join('\n');
  assert.match(lines, /白蜡溪浅滩/);
  assert.match(lines, /路线第 360 参考分钟/);
  assert.match(lines, /还需 4 小时/);
  assert.match(lines, /12:00/);
  assert.match(lines, /16:00/);
  assert.match(lines, /不要为了剧本里的固定到达时间压缩路程/);
  assert.match(lines, /旅行进度是队伍的真实位置/);
  assert.match(lines, /不要为了派发事件提前推进地点/);
  assert.match(lines, /无事发生/);
  assert.match(lines, /决定旅行时开场仍停在当前地点\/当前时间/);
  assert.match(lines, /没有事件就在结算叙述里写/);
  assert.doesNotMatch(lines, /没有事件就写/);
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

test('journey scene: set_scene to the destination is rejected while time remains', () => {
  const game = routeGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const main = DnD.mainThreadOf(game);
  DnD.advanceJourneyOnRoundResolve(game, main, 511);
  assert.equal(DnD.journeyForThread(game, main.id).remainingMinutes, 89);

  const res = DnD.executeTool(game, 'set_scene', { location: 'Hookhill · gate' });
  assert.equal(res.ok, false);
  assert.match(res.result, /still has/);
  assert.match(res.result, /travel_minutes/);
  const j = DnD.journeyForThread(game, main.id);
  assert.equal(j.status, 'traveling');
  assert.equal(j.remainingMinutes, 89);
  assert.equal(main.location, 'Orlane');
});

test('journey scene: set_scene to the destination completes a finished journey', () => {
  const game = routeGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const main = DnD.mainThreadOf(game);
  DnD.advanceJourneyOnRoundResolve(game, main, 511);
  const j = DnD.journeyForThread(game, main.id);
  j.remainingMinutes = 0;
  j.status = 'paused';
  j.pauseReason = 'manual';

  const res = DnD.executeTool(game, 'set_scene', { location: 'Hookhill · gate' });
  assert.equal(res.ok, true);
  assert.equal(j.status, 'arrived');
  assert.equal(j.remainingMinutes, 0);
  assert.equal(j.travelElapsedMinutes, 600);
  assert.equal(main.location, 'Hookhill · gate');
  assert.equal(game.state.world.currentLocation, 'Hookhill · gate');
});

test('journey scene: set_scene can refine a road location while traveling', () => {
  const game = routeGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const main = DnD.mainThreadOf(game);

  const res = DnD.executeTool(game, 'set_scene', { location: 'Orlane Road · ford' });
  assert.equal(res.ok, true);
  assert.equal(main.location, 'Orlane Road · ford');
  assert.equal(DnD.journeyForThread(game, main.id).status, 'traveling');
});

test('journey scene: set_scene away from the route is allowed after travel stop', () => {
  const game = routeGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const main = DnD.mainThreadOf(game);
  DnD.executeTool(game, 'travel', { action: 'stop' });

  const res = DnD.executeTool(game, 'set_scene', { location: 'Roadside Inn' });
  assert.equal(res.ok, true);
  assert.equal(main.location, 'Roadside Inn');
});

test('journey: loading repairs an active journey already at its destination', () => {
  const game = routeGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const main = DnD.mainThreadOf(game);
  DnD.advanceJourneyOnRoundResolve(game, main, 511);
  main.location = 'Hookhill · gate';
  game.state.world.currentLocation = 'Hookhill · gate';

  const reloaded = DnD.ensureGame(game);
  const j = DnD.journeyForThread(reloaded, reloaded.state.threads.find((t) => t.kind === 'main').id);
  assert.equal(j.status, 'arrived');
  assert.equal(j.remainingMinutes, 0);
  assert.equal(j.travelElapsedMinutes, 600);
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
