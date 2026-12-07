import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './helpers/core-harness.mjs';

const { DnD } = loadCore();

function gameWithRoute() {
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Travel', currentLocation: 'Orlane' }),
    characters: [DnD.newCharacter('pc', { name: 'PC', class: 'Fighter', level: 1 })],
    players: { pc: { controller: 'human', enabled: false, api: null } }
  });
  DnD.worldWrite(game, {
    path: 'world/routes/orlane-hookhill.md',
    kind: 'route',
    title: 'Orlane Road',
    summary: 'Mud road to Hookhill',
    body: 'A day of mud and carts.',
    meta: { id: 'orlane-hookhill', from: 'Orlane', to: 'Hookhill', minutes: 600, danger: 'unsafe' }
  }, { actor: 'dm1', threadId: 'main' });
  return game;
}

function survivalGame() {
  const game = gameWithRoute();
  DnD.setSurvivalEnabled(game, true);
  return game;
}

test('routes: worldFindRoute matches id, title, aliases, from and to', () => {
  const game = gameWithRoute();
  assert.equal(DnD.worldFindRoute(game, 'orlane-hookhill', 'main').path, 'world/routes/orlane-hookhill.md');
  assert.equal(DnD.worldFindRoute(game, 'Orlane Road', 'main').kind, 'route');
  assert.equal(DnD.worldFindRoute(game, 'Hookhill', 'main').path, 'world/routes/orlane-hookhill.md');
  assert.equal(DnD.worldFindRoute(game, 'Nowhere', 'main'), null);
});

test('journeys: old saves get an empty map and normalize caps', () => {
  const game = gameWithRoute();
  assert.equal(Object.keys(game.journeys).length, 0);
  const journey = DnD.normalizeJourney({
    threadId: 'main',
    participantIds: ['pc'],
    from: 'Orlane',
    to: 'Hookhill',
    startedAt: { day: 1, minute: 480 },
    lastProgressAt: { day: 1, minute: 480 },
    remainingMinutes: 600,
    encounterIntervalMinutes: 9,
    danger: 'weird',
    status: 'bogus',
    events: Array(30).fill({ type: 'check' })
  }, { day: 1, minute: 480 });
  assert.equal(journey.encounterIntervalMinutes, 30);
  assert.equal(journey.legMinutes, undefined);
  assert.equal(journey.totalMinutes, 600);
  assert.equal(journey.danger, 'unsafe');
  assert.equal(journey.status, 'paused');
  assert.equal(journey.events.length, 20);
});

test('travel start: creates a journey without travel waits', () => {
  const game = survivalGame();
  const res = DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe'
  });
  assert.equal(res.ok, true, res.result);
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(j.status, 'traveling');
  assert.equal(j.totalMinutes, 600);
  assert.equal(j.remainingMinutes, 600);
  assert.equal(game.waits.pc, undefined);
});

test('travel status: reports route progress and no checkpoint', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  DnD.advanceJourneyOnRoundResolve(game, DnD.mainThreadOf(game), 60);
  const res = DnD.executeTool(game, 'travel', { action: 'status' });
  assert.equal(res.ok, true);
  assert.match(res.result, /10%/);
  assert.match(res.result, /9 小时/);
  assert.doesNotMatch(res.result, /checkpoint|决策点/);
});

test('travel stop/resume: pause and continue without waits', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  assert.equal(DnD.executeTool(game, 'travel', { action: 'stop', reason: 'camp' }).ok, true);
  assert.equal(DnD.journeyForThread(game, 'main').status, 'paused');
  assert.equal(DnD.executeTool(game, 'travel', { action: 'resume' }).ok, true);
  assert.equal(DnD.journeyForThread(game, 'main').status, 'traveling');
  assert.equal(game.waits.pc, undefined);
});

test('travel guard: a traveler cannot start a normal wait', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const out = DnD.executeTool(game, 'thread', {
    action: 'wait', character_ids: ['pc'], activity: 'nap', advance_minutes: 60
  });
  assert.equal(out.ok, false);
  assert.match(out.result, /travel stop/);
});

test('travel resume: rejects a waiting participant and recalculates the party', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  DnD.executeTool(game, 'travel', { action: 'stop', reason: 'camp' });
  DnD.executeTool(game, 'thread', { action: 'wait', character_ids: ['pc'], activity: 'sleep', advance_minutes: 60 });
  assert.equal(DnD.executeTool(game, 'travel', { action: 'resume' }).ok, false);
});

test('travel start: accepts a route from a sublocation', () => {
  const game = gameWithRoute();
  const main = DnD.mainThreadOf(game);
  main.location = 'Orlane · North Gate';
  const res = DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', route_id: 'orlane-hookhill', danger: 'unsafe'
  });
  assert.equal(res.ok, true, res.result);
});

test('travel start: rejects missing duration, same destination, waiting participants, and safe without self_sufficient', () => {
  const game = survivalGame();
  const base = { action: 'start', to: 'Hookhill' };
  assert.equal(DnD.executeTool(game, 'travel', base).ok, false);
  assert.equal(DnD.executeTool(game, 'travel', { ...base, duration_minutes: 600, to: 'Orlane' }).ok, false);
  assert.equal(DnD.executeTool(game, 'travel', { ...base, duration_minutes: 600, danger: 'safe' }).ok, false);
  const waited = DnD.executeTool(game, 'thread', {
    action: 'wait', character_ids: ['pc'], activity: 'nap', advance_minutes: 60
  });
  assert.equal(waited.ok, true, waited.result);
  assert.equal(DnD.executeTool(game, 'travel', { ...base, duration_minutes: 600 }).ok, false);
});

test('travel stop: route progress changes only on round resolve', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const main = DnD.mainThreadOf(game);
  main.clock = DnD.addWorldMinutes(main.clock, 60);
  DnD.syncWorldToMainThread(game);
  assert.equal(DnD.executeTool(game, 'travel', { action: 'stop', reason: 'camp' }).ok, true);
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(j.remainingMinutes, 600);
  assert.equal(j.travelElapsedMinutes, 0);
});

test('safe travel: short main-line arrives without survival drain', () => {
  const game = survivalGame();
  DnD.setSurvivalEnabled(game, true);
  DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 300, danger: 'safe', self_sufficient: true
  });
  game.survival.pc.satiety = 100;
  const main = DnD.mainThreadOf(game);
  const { journey, event } = DnD.advanceJourneyOnRoundResolve(game, main, 300);
  assert.equal(event.type, 'arrival');
  assert.equal(journey.status, 'arrived');
  assert.equal(main.location, 'Hookhill');
  assert.equal(game.survival.pc.satiety, 100);
});

test('travel start: safe long main-line still creates a time skip request', () => {
  const game = survivalGame();
  const res = DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 2880, danger: 'safe', self_sufficient: true
  });
  assert.equal(res.ok, true);
  assert.equal(res.deferred.type, 'time_skip');
  assert.equal(game.timeSkips.at(-1).kind, 'travel');
});

test('travel time skip: approved moves the main line to the destination', () => {
  const game = survivalGame();
  const res = DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 2880, danger: 'safe', self_sufficient: true
  });
  assert.equal(res.ok, true);
  const request = game.timeSkips.at(-1);
  const to = DnD.addWorldMinutes(request.from, 2880);
  const out = DnD.executeWorldTool(game, 'time_skip_result', {
    time_skip_id: request.id,
    status: 'approved',
    actual_day: to.day,
    actual_minute: to.minute,
    summary: 'Road and inns.'
  });
  assert.equal(out.ok, true);
  assert.equal(DnD.mainThreadOf(game).location, 'Hookhill');
  const journey = DnD.journeyForThread(game, 'main');
  assert.equal(journey.status, 'arrived');
  assert.equal(journey.remainingMinutes, 0);
  assert.equal(journey.travelElapsedMinutes, journey.totalMinutes);
  assert.equal(DnD.journeyProgress(journey).percent, 100);
});

test('travel time skip: modified pauses en route with remaining time', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 2880, danger: 'safe', self_sufficient: true
  });
  const request = game.timeSkips.at(-1);
  const to = DnD.addWorldMinutes(request.from, 720);
  const out = DnD.executeWorldTool(game, 'time_skip_result', {
    time_skip_id: request.id,
    status: 'modified',
    actual_day: to.day,
    actual_minute: to.minute,
    summary: 'Road washed out.'
  });
  assert.equal(out.ok, true);
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(j.status, 'paused');
  assert.equal(j.pauseReason, 'interrupt');
  assert.equal(j.remainingMinutes, 2160);
  assert.equal(j.travelElapsedMinutes, 720);
  assert.equal(DnD.mainThreadOf(game).location, 'Orlane');
});

test('travel resume: a pending safe long time skip leaves the journey paused', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 2880, danger: 'safe', self_sufficient: true
  });
  const request = game.timeSkips.at(-1);
  const actual = DnD.addWorldMinutes(request.from, 720);
  DnD.executeWorldTool(game, 'time_skip_result', {
    time_skip_id: request.id, status: 'modified',
    actual_day: actual.day, actual_minute: actual.minute, summary: 'interrupted'
  });
  const before = DnD.journeyForThread(game, 'main');
  assert.equal(before.status, 'paused');
  const resumed = DnD.executeTool(game, 'travel', { action: 'resume' });
  assert.equal(resumed.ok, true);
  assert.equal(resumed.deferred.type, 'time_skip');
  assert.equal(DnD.journeyForThread(game, 'main').status, 'paused');
});

test('thread ops: moving into a traveling journey keeps it traveling', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  assert.equal(DnD.executeTool(game, 'thread', {
    action: 'split', character_ids: ['ally'], name: 'Side'
  }).ok, true);
  const side = DnD.characterThread(game, 'ally');
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe'
  }).ok, true);
  const moved = DnD.executeTool(game, 'thread', {
    action: 'move', thread_id: 'main', character_ids: ['ally']
  });
  assert.equal(moved.ok, true);
  const journey = DnD.journeyForThread(game, 'main');
  assert.equal(journey.status, 'traveling');
  assert.deepEqual(Array.from(journey.participantIds).sort(), ['ally', 'pc']);
  assert.equal(DnD.journeyForThread(game, side.id), null);
});

test('thread ops: moving a whole traveling side into a non-travel line keeps it traveling', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  assert.equal(DnD.executeTool(game, 'thread', {
    action: 'split', character_ids: ['ally'], name: 'Side'
  }).ok, true);
  const side = DnD.characterThread(game, 'ally');
  side.location = 'North Road';
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', thread_id: side.id, to: 'Hookhill', duration_minutes: 600, danger: 'unsafe'
  }).ok, true);
  const moved = DnD.executeTool(game, 'thread', {
    action: 'move', thread_id: 'main', character_ids: ['ally']
  });
  assert.equal(moved.ok, true);
  const journey = DnD.journeyForThread(game, 'main');
  assert.equal(journey.status, 'traveling');
  assert.deepEqual(Array.from(journey.participantIds).sort(), ['ally', 'pc']);
  assert.equal(DnD.threadById(game, 'main').location, 'North Road');
  assert.equal(DnD.journeyForThread(game, side.id), null);
});

test('thread ops: moving into a paused journey keeps its progress', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe'
  }).ok, true);
  assert.equal(DnD.executeTool(game, 'travel', { action: 'stop' }).ok, true);
  const paused = DnD.journeyForThread(game, 'main');
  paused.travelElapsedMinutes = 95;
  paused.remainingMinutes = 505;
  assert.equal(DnD.executeTool(game, 'thread', {
    action: 'split', character_ids: ['ally'], name: 'Side'
  }).ok, true);
  const side = DnD.characterThread(game, 'ally');
  const moved = DnD.executeTool(game, 'thread', {
    action: 'move', thread_id: 'main', character_ids: ['ally']
  });
  assert.equal(moved.ok, true);
  const journey = DnD.journeyForThread(game, 'main');
  assert.equal(journey.status, 'paused');
  assert.equal(journey.travelElapsedMinutes, 95);
  assert.equal(journey.remainingMinutes, 505);
  assert.deepEqual(Array.from(journey.participantIds).sort(), ['ally', 'pc']);
  const merged = DnD.executeTool(game, 'thread', {
    action: 'merge', from_thread_id: side.id, into_thread_id: 'main'
  });
  assert.equal(merged.ok, true);
  assert.equal(DnD.journeyForThread(game, 'main').status, 'paused');
});

test('thread ops: moving with a journey into a travel line keeps the more-progressed journey', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe', route_id: 'orlane-hookhill'
  }).ok, true);
  assert.equal(DnD.executeTool(game, 'thread', {
    action: 'split', character_ids: ['ally'], name: 'Side'
  }).ok, true);
  const side = DnD.characterThread(game, 'ally');
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', thread_id: side.id, to: 'Hookhill', duration_minutes: 600, danger: 'unsafe', route_id: 'orlane-hookhill'
  }).ok, true);
  const mainJourney = DnD.journeyForThread(game, 'main');
  mainJourney.travelElapsedMinutes = 120;
  mainJourney.remainingMinutes = 480;
  const sideJourney = DnD.journeyForThread(game, side.id);
  sideJourney.travelElapsedMinutes = 300;
  sideJourney.remainingMinutes = 300;
  side.location = 'North Road';
  const moved = DnD.executeTool(game, 'thread', {
    action: 'move', thread_id: 'main', character_ids: ['ally']
  });
  assert.equal(moved.ok, true);
  const journey = DnD.journeyForThread(game, 'main');
  assert.equal(journey.status, 'traveling');
  assert.equal(journey.travelElapsedMinutes, 300);
  assert.equal(journey.remainingMinutes, 300);
  assert.deepEqual(Array.from(journey.participantIds).sort(), ['ally', 'pc']);
  assert.equal(DnD.threadById(game, 'main').location, 'North Road');
  assert.equal(DnD.journeyForThread(game, side.id), null);
});

test('thread ops: merging a traveling side keeps the journey traveling', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  const split = DnD.executeTool(game, 'thread', { action: 'split', character_ids: ['ally'], name: 'Side' });
  assert.equal(split.ok, true);
  const side = DnD.characterThread(game, 'ally');
  side.location = 'North Road';
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', thread_id: side.id, to: 'Hookhill', duration_minutes: 600, danger: 'unsafe'
  }).ok, true);
  const merged = DnD.executeTool(game, 'thread', { action: 'merge', from_thread_id: side.id, into_thread_id: 'main' });
  assert.equal(merged.ok, true);
  assert.equal(DnD.journeyForThread(game, side.id), null);
  const journey = DnD.journeyForThread(game, 'main');
  assert.equal(journey.status, 'traveling');
  assert.deepEqual(Array.from(journey.participantIds).sort(), ['ally', 'pc']);
  assert.equal(DnD.threadById(game, 'main').location, 'North Road');
});

test('thread ops: merging a non-travel side into a travel line keeps the journey', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  DnD.executeTool(game, 'thread', { action: 'split', character_ids: ['ally'], name: 'Side' });
  const side = DnD.characterThread(game, 'ally');
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe'
  }).ok, true);
  const merged = DnD.executeTool(game, 'thread', { action: 'merge', from_thread_id: side.id, into_thread_id: 'main' });
  assert.equal(merged.ok, true);
  const journey = DnD.journeyForThread(game, 'main');
  assert.equal(journey.status, 'traveling');
  assert.deepEqual(Array.from(journey.participantIds).sort(), ['ally', 'pc']);
});

test('thread ops: same-route merge chooses the more-progressed journey', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  DnD.executeTool(game, 'thread', { action: 'split', character_ids: ['ally'], name: 'Side' });
  const side = DnD.characterThread(game, 'ally');
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe', route_id: 'orlane-hookhill'
  }).ok, true);
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', thread_id: side.id, to: 'Hookhill', duration_minutes: 600, danger: 'unsafe', route_id: 'orlane-hookhill'
  }).ok, true);
  DnD.journeyForThread(game, 'main').travelElapsedMinutes = 120;
  DnD.journeyForThread(game, 'main').remainingMinutes = 480;
  DnD.journeyForThread(game, side.id).travelElapsedMinutes = 300;
  DnD.journeyForThread(game, side.id).remainingMinutes = 300;
  const merged = DnD.executeTool(game, 'thread', { action: 'merge', from_thread_id: side.id, into_thread_id: 'main' });
  assert.equal(merged.ok, true);
  const journey = DnD.journeyForThread(game, 'main');
  assert.equal(journey.travelElapsedMinutes, 300);
  assert.equal(journey.remainingMinutes, 300);
  assert.equal(journey.status, 'traveling');
});

test('thread ops: different-route merge chooses more progress and logs the mismatch', () => {
  const game = survivalGame();
  DnD.worldWrite(game, {
    path: 'world/routes/orlane-elsewhere.md',
    kind: 'route',
    title: 'Orlane Elsewhere',
    summary: 'Another road',
    body: 'A different road.',
    meta: { id: 'orlane-elsewhere', from: 'Orlane', to: 'Elsewhere', minutes: 600, danger: 'unsafe' }
  }, { actor: 'dm1', threadId: 'main' });
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  DnD.executeTool(game, 'thread', { action: 'split', character_ids: ['ally'], name: 'Side' });
  const side = DnD.characterThread(game, 'ally');
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe', route_id: 'orlane-hookhill'
  }).ok, true);
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', thread_id: side.id, to: 'Elsewhere', duration_minutes: 600, danger: 'unsafe', route_id: 'orlane-elsewhere'
  }).ok, true);
  DnD.journeyForThread(game, 'main').travelElapsedMinutes = 100;
  DnD.journeyForThread(game, 'main').remainingMinutes = 500;
  DnD.journeyForThread(game, side.id).travelElapsedMinutes = 320;
  DnD.journeyForThread(game, side.id).remainingMinutes = 280;
  const merged = DnD.executeTool(game, 'thread', { action: 'merge', from_thread_id: side.id, into_thread_id: 'main' });
  assert.equal(merged.ok, true);
  const journey = DnD.journeyForThread(game, 'main');
  assert.equal(journey.routeId, 'orlane-elsewhere');
  assert.equal(journey.travelElapsedMinutes, 320);
  assert.ok(game.worldLog.some((entry) => /路线不一致/.test(entry.summary)));
});

test('thread ops: equal progress prefers the target journey', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  DnD.executeTool(game, 'thread', { action: 'split', character_ids: ['ally'], name: 'Side' });
  const side = DnD.characterThread(game, 'ally');
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe', route_id: 'orlane-hookhill'
  }).ok, true);
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', thread_id: side.id, to: 'Hookhill', duration_minutes: 600, danger: 'unsafe', route_id: 'orlane-hookhill'
  }).ok, true);
  DnD.journeyForThread(game, 'main').travelElapsedMinutes = 200;
  DnD.journeyForThread(game, 'main').remainingMinutes = 400;
  DnD.journeyForThread(game, side.id).travelElapsedMinutes = 200;
  DnD.journeyForThread(game, side.id).remainingMinutes = 400;
  DnD.journeyForThread(game, 'main').from = 'MainStart';
  DnD.journeyForThread(game, side.id).from = 'SideStart';
  const merged = DnD.executeTool(game, 'thread', { action: 'merge', from_thread_id: side.id, into_thread_id: 'main' });
  assert.equal(merged.ok, true);
  assert.equal(DnD.journeyForThread(game, 'main').from, 'MainStart');
  assert.equal(Object.keys(game.journeys).length, 1);
});

test('thread ops: paused travel stays paused after merging', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  DnD.executeTool(game, 'travel', { action: 'stop' });
  DnD.executeTool(game, 'thread', { action: 'split', character_ids: ['ally'], name: 'Side' });
  const side = DnD.characterThread(game, 'ally');
  const merged = DnD.executeTool(game, 'thread', { action: 'merge', from_thread_id: side.id, into_thread_id: 'main' });
  assert.equal(merged.ok, true);
  assert.equal(DnD.journeyForThread(game, 'main').status, 'paused');
});

test('thread ops: a paused source journey stays paused in a non-travel target', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  DnD.executeTool(game, 'thread', { action: 'split', character_ids: ['ally'], name: 'Side' });
  const side = DnD.characterThread(game, 'ally');
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', thread_id: side.id, to: 'Hookhill', duration_minutes: 600, danger: 'unsafe'
  }).ok, true);
  DnD.executeTool(game, 'travel', { action: 'stop', thread_id: side.id });
  const merged = DnD.executeTool(game, 'thread', { action: 'merge', from_thread_id: side.id, into_thread_id: 'main' });
  assert.equal(merged.ok, true);
  assert.equal(DnD.journeyForThread(game, 'main').status, 'paused');
  assert.equal(Object.keys(game.journeys).length, 1);
});

test('thread ops: merging a travel line wakes target waiters', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  DnD.executeTool(game, 'thread', { action: 'split', character_ids: ['ally'], name: 'Side' });
  const side = DnD.characterThread(game, 'ally');
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', thread_id: side.id, to: 'Hookhill', duration_minutes: 600, danger: 'unsafe'
  }).ok, true);
  assert.equal(DnD.executeTool(game, 'thread', {
    action: 'wait', character_ids: ['pc'], activity: '休息', to_day: 1, to_minute: 900
  }).ok, true);
  const merged = DnD.executeTool(game, 'thread', { action: 'merge', from_thread_id: side.id, into_thread_id: 'main' });
  assert.equal(merged.ok, true);
  assert.equal(game.waits.pc, undefined);
  assert.equal(DnD.journeyForThread(game, 'main').status, 'traveling');
  assert.deepEqual(Array.from(DnD.journeyForThread(game, 'main').participantIds).sort(), ['ally', 'pc']);
});

test('thread ops: partial move pauses the journey and updates participants', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const out = DnD.executeTool(game, 'thread', { action: 'split', character_ids: ['ally'], name: 'Side' });
  assert.equal(out.ok, true);
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(j.status, 'paused');
  assert.equal(j.participantIds.length, 1);
  assert.equal(j.participantIds[0], 'pc');
});

test('prompts: journey is current-line only and hides encounter chance', () => {
  const game = survivalGame();
  const journey = DnD.normalizeJourney({
    threadId: 'main',
    participantIds: ['pc'],
    from: 'Orlane',
    to: 'Hookhill',
    startedAt: { day: 1, minute: 480 },
    lastProgressAt: { day: 1, minute: 480 },
    remainingMinutes: 600,
    totalMinutes: 600,
    danger: 'unsafe',
    encounterChance: 20,
    status: 'traveling'
  }, { day: 1, minute: 480 });
  game.journeys.main = journey;
  const dm = DnD.buildDMSystemPrompt({ game, content: {}, settings: {} });
  assert.match(dm, /当前旅行/);
  const player = DnD.buildPlayerUserMessage({
    game, char: game.characters.pc, scene: 'The road waits.', characterId: 'pc'
  });
  assert.doesNotMatch(player, /encounterChance/i);
  assert.match(player, /Hookhill/);
});
