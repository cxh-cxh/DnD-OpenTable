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
    legMinutes: 9,
    checkinMinutes: 9999,
    danger: 'weird',
    status: 'bogus',
    events: Array(30).fill({ type: 'check' })
  }, { day: 1, minute: 480 });
  assert.equal(journey.legMinutes, 30);
  assert.equal(journey.checkinMinutes, 720);
  assert.equal(journey.danger, 'unsafe');
  assert.equal(journey.status, 'paused');
  assert.equal(journey.events.length, 20);
});

test('journeys: travel waits can be found without touching normal waits', () => {
  const game = gameWithRoute();
  game.waits.pc = DnD.normalizeCharacterWait({
    activity: 'ride',
    startedAt: { day: 1, minute: 480 },
    until: { day: 1, minute: 600 },
    travel: { journeyId: 'j1' }
  }, { day: 1, minute: 480 });
  assert.equal(DnD.isTravelWait(game.waits.pc), true);
  assert.equal(DnD.travelWaitFor(game, 'pc').travel.journeyId, 'j1');
});

test('travel start: rejects missing duration, same destination, waiting participants, and safe without self_sufficient', () => {
  const game = survivalGame();
  const base = { action: 'start', to: 'Hookhill' };
  assert.equal(DnD.executeTool(game, 'travel', base).ok, false);
  assert.equal(DnD.executeTool(game, 'travel', { ...base, duration_minutes: 600, to: 'Orlane' }).ok, false);
  assert.equal(DnD.executeTool(game, 'travel', { ...base, duration_minutes: 600, danger: 'safe' }).ok, false);
});

test('travel start: unsafe creates a journey and a travel wait', () => {
  const game = survivalGame();
  const res = DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe'
  });
  assert.equal(res.ok, true);
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(j.status, 'traveling');
  assert.equal(j.remainingMinutes, 600);
  assert.equal(j.participantIds[0], 'pc');
  assert.equal(DnD.isTravelWait(game.waits.pc), true);
  assert.equal(j.nextCheckpointAt.minute, 600);
});

test('travel start: safe long main creates a time skip request', () => {
  const game = survivalGame();
  const res = DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 2880, danger: 'safe', self_sufficient: true
  });
  assert.equal(res.ok, true);
  assert.equal(res.deferred.type, 'time_skip');
  assert.equal(game.timeSkips.at(-1).kind, 'travel');
});

test('safe short travel arrives and moves the main line', () => {
  const game = survivalGame();
  const res = DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'safe', self_sufficient: true
  });
  assert.equal(res.ok, true);
  const j = DnD.journeyForThread(game, 'main');
  const main = DnD.mainThreadOf(game);
  main.clock = { day: j.nextCheckpointAt.day, minute: j.nextCheckpointAt.minute };
  DnD.syncWorldToMainThread(game);
  const out = DnD.settleTravelCheckpoint(game, main, j);
  assert.equal(out.mode, 'arrive');
  assert.equal(main.location, 'Hookhill');
  assert.equal(game.state.world.currentLocation, 'Hookhill');
  assert.equal(j.status, 'arrived');
  assert.equal(game.lastWakes.pc.reason, 'travel-arrive');
});

test('unsafe travel with 0% encounter chance advances silently to arrival', () => {
  const game = survivalGame();
  const res = DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 300, danger: 'unsafe', encounter_chance: 0
  });
  assert.equal(res.ok, true);
  const main = DnD.mainThreadOf(game);
  let out;
  for (let i = 0; i < 3; i++) {
    const j = DnD.journeyForThread(game, 'main');
    main.clock = { day: j.nextCheckpointAt.day, minute: j.nextCheckpointAt.minute };
    DnD.syncWorldToMainThread(game);
    out = DnD.settleTravelCheckpoint(game, main, j);
    if (out.mode !== 'continue') break;
  }
  assert.equal(out.mode, 'arrive');
  assert.equal(DnD.journeyForThread(game, 'main').status, 'arrived');
});

test('unsafe travel with 100% encounter chance pauses at the first checkpoint', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 300, danger: 'unsafe', encounter_chance: 100
  });
  const main = DnD.mainThreadOf(game);
  const j = DnD.journeyForThread(game, 'main');
  main.clock = { day: j.nextCheckpointAt.day, minute: j.nextCheckpointAt.minute };
  DnD.syncWorldToMainThread(game);
  const out = DnD.settleTravelCheckpoint(game, main, j);
  assert.equal(out.mode, 'pause');
  assert.equal(j.pauseReason, 'encounter');
  assert.equal(game.lastWakes.pc.reason, 'travel-event');
});

test('decision points: 6 hours of travel pauses even with no encounter', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 900, danger: 'unsafe',
    encounter_chance: 0, checkin_minutes: 360
  });
  const main = DnD.mainThreadOf(game);
  let out;
  for (let i = 0; i < 3; i++) {
    const j = DnD.journeyForThread(game, 'main');
    main.clock = { day: j.nextCheckpointAt.day, minute: j.nextCheckpointAt.minute };
    DnD.syncWorldToMainThread(game);
    out = DnD.settleTravelCheckpoint(game, main, j);
    if (out.mode !== 'continue') break;
  }
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(out.mode, 'checkin');
  assert.equal(j.pauseReason, 'checkin');
  assert.equal(j.checkpoint.reasons.includes('checkin'), true);
  assert.equal(j.travelMinutesSinceDecision, 0);
});

test('checkpoint: travel resume is a DM boundary decision, not an awaiting gate', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'safe', self_sufficient: true });
  const main = DnD.mainThreadOf(game);
  const journey = DnD.journeyForThread(game, 'main');
  delete game.waits.pc;
  journey.status = 'paused';
  journey.pauseReason = 'checkin';
  journey.checkpoint = DnD.normalizeTravelCheckpoint({ reasons: ['checkin'] }, main.clock);
  const res = DnD.executeTool(game, 'travel', { action: 'resume', force: true, note: 'DM decision' });
  assert.equal(res.ok, true);
  assert.equal(journey.checkpoint, null);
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

test('travel wake: waking a travel wait pauses the journey', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const out = DnD.executeTool(game, 'thread', { action: 'wake', character_ids: ['pc'], reason: 'test' });
  assert.equal(out.ok, true);
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(j.status, 'paused');
  assert.equal(j.pauseReason, 'interrupt');
  assert.equal(game.waits.pc, undefined);
});

test('checkpoint: a character can wait during a paused checkpoint (guard the wagon)', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const j = DnD.journeyForThread(game, 'main');
  j.status = 'paused';
  j.checkpoint = { id: 'c', mode: 'sequential_broadcast', reasons: ['checkin'] };
  const out = DnD.executeTool(game, 'thread', {
    action: 'wait', character_ids: ['pc'], activity: 'guard the wagon', advance_minutes: 60
  });
  assert.equal(out.ok, true);
});

test('checkpoint: a guard can be split off before the journey resumes', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  const main = DnD.mainThreadOf(game);
  if (!main.present.includes('ally')) main.present.push('ally');
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const journey = DnD.journeyForThread(game, 'main');
  journey.status = 'paused';
  journey.pauseReason = 'checkin';
  journey.checkpoint = DnD.normalizeTravelCheckpoint({ reasons: ['checkin'] }, main.clock);
  delete game.waits.pc;
  delete game.waits.ally;
  const split = DnD.executeTool(game, 'thread', {
    action: 'split', name: 'Wagon guard', character_ids: ['ally'], location: main.location
  });
  assert.equal(split.ok, true);
  const res = DnD.executeTool(game, 'travel', { action: 'resume', force: true, note: 'guard stays with the wagon' });
  assert.equal(res.ok, true);
  assert.equal(journey.participantIds.includes('ally'), false);
  assert.equal(journey.participantIds.includes('pc'), true);
});

test('safe travel resume uses one wait to ETA, not 2h notice checkpoints', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'safe', self_sufficient: true
  });
  DnD.executeTool(game, 'travel', { action: 'stop', reason: 'camp' });
  const out = DnD.executeTool(game, 'travel', { action: 'resume' });
  assert.equal(out.ok, true);
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(DnD.diffWorldClock(j.lastProgressAt, j.nextCheckpointAt), 600);
});

test('travel checkpoints increment beat and can schedule a world turn', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 300, danger: 'unsafe',
    encounter_chance: 0, checkin_minutes: 0, camp_at_night: false
  });
  const main = DnD.mainThreadOf(game);
  let out;
  for (let i = 0; i < 3; i++) {
    const j = DnD.journeyForThread(game, 'main');
    main.clock = { day: j.nextCheckpointAt.day, minute: j.nextCheckpointAt.minute };
    DnD.syncWorldToMainThread(game);
    out = DnD.settleTravelCheckpoint(game, main, j);
    if (out.mode !== 'continue') break;
  }
  assert.equal(out.mode, 'arrive');
  assert.ok(main.beat > 0);
  assert.ok(game.state.world.beat > 0);
});

test('travel stop: mid-leg camping consumes elapsed travel time', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', {
    action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe', encounter_chance: 0
  });
  const main = DnD.mainThreadOf(game);
  main.clock = DnD.addWorldMinutes(main.clock, 60);
  DnD.syncWorldToMainThread(game);
  const out = DnD.executeTool(game, 'travel', { action: 'stop', reason: 'camp' });
  assert.equal(out.ok, true);
  const j = DnD.journeyForThread(game, 'main');
  assert.equal(j.remainingMinutes, 540);
  assert.equal(j.status, 'paused');
  assert.equal(j.pauseReason, 'manual');
});

test('travel resume: rejects while a sleeper is still waiting', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  DnD.executeTool(game, 'travel', { action: 'stop', reason: 'camp' });
  DnD.executeTool(game, 'thread', {
    action: 'wait', character_ids: ['pc'], activity: 'sleep', advance_minutes: 60, rest: 'long'
  });
  const out = DnD.executeTool(game, 'travel', { action: 'resume' });
  assert.equal(out.ok, false);
  assert.match(out.result, /thread wake/);
});

test('scheduler: travel event is due at nextCheckpointAt', () => {
  const game = survivalGame();
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Hookhill', duration_minutes: 600, danger: 'unsafe' });
  const main = DnD.mainThreadOf(game);
  const j = DnD.journeyForThread(game, 'main');
  main.clock = { day: j.nextCheckpointAt.day, minute: j.nextCheckpointAt.minute };
  DnD.syncWorldToMainThread(game);
  const event = DnD.nextLineEvent(game, { settings: {}, seen: [], exclude: [], exhausted: [] });
  assert.equal(event.kind, 'travel');
});

test('exports: app checkpoint helpers are available on DnD', () => {
  assert.equal(typeof DnD.buildTravelCheckpointMessage, 'function');
  assert.equal(typeof DnD.buildTravelCheckpointBrief, 'function');
  assert.equal(typeof DnD.settleTravelDue, 'function');
});

test('travel: checkpoint message asks for a travel round, not the old AI tools', () => {
  const game = survivalGame();
  const journey = DnD.normalizeJourney({
    threadId: 'main',
    participantIds: ['pc'],
    from: 'Orlane',
    to: 'Hookhill',
    startedAt: { day: 1, minute: 480 },
    lastProgressAt: { day: 1, minute: 480 },
    remainingMinutes: 600,
    legMinutes: 9,
    checkinMinutes: 9999,
    danger: 'unsafe',
    status: 'paused',
    checkpoint: { reasons: ['checkin'] }
  }, { day: 1, minute: 480 });
  const message = DnD.buildTravelCheckpointMessage(game, journey);
  assert.match(message, /round open/);
  assert.match(message, /可以跨多个 round/);
  assert.match(message, /resolved 边界/);
  assert.doesNotMatch(message, /character_ids|ask_party|call_player/);
});

test('prompts: journey and checkpoint are current-line only and hide encounter chance', () => {
  const game = survivalGame();
  const journey = DnD.normalizeJourney({
    threadId: 'main',
    participantIds: ['pc'],
    from: 'Orlane',
    to: 'Hookhill',
    startedAt: { day: 1, minute: 480 },
    lastProgressAt: { day: 1, minute: 480 },
    remainingMinutes: 600,
    danger: 'unsafe',
    encounterChance: 20,
    status: 'paused',
    checkpoint: {
      mode: 'sequential_broadcast',
      reasons: ['checkin']
    }
  }, { day: 1, minute: 480 });
  game.journeys.main = journey;
  const dm = DnD.buildDMSystemPrompt({ game, content: {}, settings: {} });
  assert.match(dm, /旅行决策点/);
  const player = DnD.buildPlayerUserMessage({
    game, char: game.characters.pc, scene: 'The road waits.', characterId: 'pc'
  });
  assert.doesNotMatch(player, /encounterChance/i);
  assert.match(player, /Hookhill/);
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
  assert.equal(DnD.journeyForThread(game, 'main').status, 'arrived');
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
  assert.equal(j.remainingMinutes, 2160);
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

test('thread ops: moving into a line with an active journey is rejected', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  const split = DnD.executeTool(game, 'thread', { action: 'split', character_ids: ['ally'], name: 'Side' });
  assert.equal(split.ok, true);
  const side = DnD.characterThread(game, 'ally');
  const started = DnD.executeTool(game, 'travel', {
    action: 'start', thread_id: side.id, to: 'Hookhill', duration_minutes: 600, danger: 'unsafe'
  });
  assert.equal(started.ok, true);
  const moved = DnD.executeTool(game, 'thread', { action: 'move', thread_id: side.id, character_ids: ['pc'] });
  assert.equal(moved.ok, false);
  assert.match(moved.result, /active journey/);
});

test('thread ops: merging a traveling side transfers and pauses its journey', () => {
  const game = survivalGame();
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  game.characters.ally = ally;
  game.players.ally = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('ally');
  DnD.ensureThreads(game);
  const split = DnD.executeTool(game, 'thread', { action: 'split', character_ids: ['ally'], name: 'Side' });
  assert.equal(split.ok, true);
  const side = DnD.characterThread(game, 'ally');
  assert.equal(DnD.executeTool(game, 'travel', {
    action: 'start', thread_id: side.id, to: 'Hookhill', duration_minutes: 600, danger: 'unsafe'
  }).ok, true);
  const merged = DnD.executeTool(game, 'thread', { action: 'merge', from_thread_id: side.id, into_thread_id: 'main' });
  assert.equal(merged.ok, true);
  assert.equal(DnD.journeyForThread(game, side.id), null);
  assert.equal(DnD.journeyForThread(game, 'main').status, 'paused');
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
