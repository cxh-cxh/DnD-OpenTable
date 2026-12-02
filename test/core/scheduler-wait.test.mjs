import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';

const { DnD } = loadCore();

const CONTENT = {
  files: {
    'players/PLAYER-RULES.md': '# Player Rules\n只输出 SAY/DO/INTENT。',
    'dm/adventure.md': '# Adventure\nADVENTURE_TEXT',
    'dm/screen.md': '# DM Screen\nSCREEN_TEXT',
    'dm/orlane-secrets.md': '# Secrets\nSECRET_TRUTH_DO_NOT_LEAK',
    'rules/01-core.md': '# Core\nCORE_RULES',
    'players/memory/kael.md': '# Memory\nKAEL_KNOWS_THIS',
    'players/memory/other.md': '# Memory\nOTHER_PLAYER_MEMORY'
  }
};

const { threadGame, addAi, at } = createFixtures(DnD);

test('scheduler: earliest side line first; the main line is the soft barrier', () => {
  const game = threadGame();
  addAi(game, 'nera', 'Nera');
  addAi(game, 'bram', 'Bram');
  DnD.executeTool(game, 'thread', { action: 'split', name: 'A', character_ids: ['mira'], location: 'A' }, { content: CONTENT });
  DnD.executeTool(game, 'thread', { action: 'split', name: 'B', character_ids: ['nera'], location: 'B' }, { content: CONTENT });
  DnD.executeTool(game, 'thread', { action: 'split', name: 'C', character_ids: ['bram'], location: 'C' }, { content: CONTENT });
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  const a = game.state.threads.find((thread) => thread.name === 'A');
  const b = game.state.threads.find((thread) => thread.name === 'B');
  const c = game.state.threads.find((thread) => thread.name === 'C');
  main.clock = at(1, 760);
  a.clock = at(1, 720);
  b.clock = at(1, 730);
  c.clock = at(1, 750);
  a.skipPending = false;
  b.skipPending = false;
  c.skipPending = false;
  const settings = { sideLineMaxLead: 60, sideLineMaxTick: 60 };

  let next = DnD.nextSideLine(game, { settings, processed: [] });
  assert.equal(next.thread.id, a.id, '12:00 comes before 12:10 and 12:30');
  next = DnD.nextSideLine(game, { settings, processed: [a.id] });
  assert.equal(next.thread.id, b.id);
  next = DnD.nextSideLine(game, { settings, processed: [a.id, b.id] });
  assert.equal(next.thread.id, c.id);

  main.clock = at(1, 720);
  next = DnD.nextSideLine(game, { settings, processed: [a.id, b.id] });
  assert.equal(next, null, 'main at 12:00 is earlier than C at 12:30');

  main.clock = at(1, 750);
  next = DnD.nextSideLine(game, { settings, processed: [a.id, b.id] });
  assert.equal(next.thread.id, c.id, 'a side tied with main gets its beat');

  a.skipPending = true;
  main.clock = at(1, 750);
  next = DnD.nextSideLine(game, { settings, processed: [] });
  assert.equal(next.thread.id, b.id, 'a newly created side line skips one scheduler pass');
});

test('scheduler: the earliest line repeats until another line is earlier or ties', () => {
  const game = threadGame();
  addAi(game, 'nera', 'Nera');
  DnD.executeTool(game, 'thread', { action: 'split', name: 'A', character_ids: ['mira'], location: 'A' }, { content: CONTENT });
  DnD.executeTool(game, 'thread', { action: 'split', name: 'B', character_ids: ['nera'], location: 'B' }, { content: CONTENT });
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  const a = game.state.threads.find((thread) => thread.name === 'A');
  const b = game.state.threads.find((thread) => thread.name === 'B');
  main.clock = at(1, 780);
  a.clock = at(1, 720);
  b.clock = at(1, 750);
  a.skipPending = false;
  b.skipPending = false;
  const settings = { sideLineMaxLead: 60, sideLineMaxTick: 60 };

  let next = DnD.nextSideLine(game, { settings, seen: [], exclude: [] });
  assert.equal(next.thread.id, a.id);
  a.clock = at(1, 730);
  next = DnD.nextSideLine(game, { settings, seen: [a.id], exclude: [] });
  assert.equal(next.thread.id, a.id, 'A at 12:10 is still earlier than B at 12:30');
  a.clock = at(1, 750);
  next = DnD.nextSideLine(game, { settings, seen: [a.id], exclude: [] });
  assert.equal(next.thread.id, b.id, 'at a tie, the line not yet seen this turn goes first');
});

test('scheduler: character waits keep a rotating watch line active', () => {
  const game = threadGame();
  addAi(game, 'nera', 'Nera');
  DnD.executeTool(game, 'thread', { action: 'split', name: 'A', character_ids: ['mira', 'nera'], location: 'A' }, { content: CONTENT });
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  const a = game.state.threads.find((thread) => thread.name === 'A');
  main.clock = at(2, 360);
  a.clock = at(1, 1200);
  a.skipPending = false;
  const settings = { sideLineMaxLead: 60, sideLineMaxTick: 60 };

  let res = DnD.executeTool(game, 'thread', {
    action: 'wait',
    thread_id: a.id,
    character_ids: ['mira'],
    activity: '在磨坊休息',
    to_day: 2,
    to_minute: 120
  }, { content: CONTENT, settings });
  assert.equal(res.ok, true);
  assert.equal(game.waits.mira.until.minute, 120, 'wait is stored on the character');
  assert.equal(a.wait, null, 'wait is not stored on the line');
  assert.equal(a.clock.minute, 1200, 'wait does not move the line clock');

  let next = DnD.nextSideLine(game, { settings, seen: [], exclude: [] });
  assert.equal(next.thread.id, a.id, 'the line is still active because Nera is awake');
  assert.equal(next.kind, 'active');
  assert.equal(next.aiIds.join(','), 'nera', 'only the active AI is callable');

  a.clock = at(2, 120);
  const wakes = DnD.wakeDueWaits(game, a);
  assert.equal(wakes.length, 1);
  assert.equal(wakes[0].characterId, 'mira');
  assert.equal(game.waits.mira, undefined);
  assert.equal(game.lastWakes.mira.reason, 'until');

  next = DnD.nextSideLine(game, { settings, seen: [], exclude: [] });
  assert.equal(next.aiIds.join(','), 'mira,nera', 'after the wake both are active');

  res = DnD.executeTool(game, 'thread', {
    action: 'wait',
    thread_id: a.id,
    character_ids: ['nera'],
    activity: '守夜',
    to_day: 2,
    to_minute: 360
  }, { content: CONTENT, settings });
  assert.equal(res.ok, true);
  next = DnD.nextSideLine(game, { settings, seen: [], exclude: [] });
  assert.equal(next.aiIds.join(','), 'mira', 'the other character keeps the line active');

  DnD.executeTool(game, 'thread', {
    action: 'wait',
    thread_id: a.id,
    character_ids: ['mira'],
    activity: '换班休息',
    to_day: 2,
    to_minute: 240
  }, { content: CONTENT, settings });
  next = DnD.nextSideLine(game, { settings, seen: [], exclude: [] });
  assert.equal(next.kind, 'wake', 'a fully sleeping line parks until the earliest wake');
  assert.equal(next.time.minute, 240);
  assert.equal(next.wakeIds.join(','), 'mira');
});

test('wait: a player wait lets same-line AI act, and the frontier is the player until', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 720);
  const settings = { sideLineMaxLead: 60, sideLineMaxTick: 60 };

  let res = DnD.executeTool(game, 'thread', {
    action: 'wait',
    thread_id: main.id,
    character_ids: ['kael'],
    activity: '玩家在旅店阅读',
    to_day: 1,
    to_minute: 900
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.waits.kael.until.minute, 900);
  assert.equal(DnD.mainFrontierClock(game).minute, 900, 'the player wait raises the frontier');
  assert.equal(main.clock.minute, 720, 'the main clock still starts at 12:00');

  let next = DnD.nextLineEvent(game, { settings, seen: [], exclude: [], exhausted: [] });
  assert.equal(next.kind, 'main-active', 'same-line AI still gets a wait heartbeat');
  assert.equal(next.thread.id, main.id);
  assert.equal(next.aiIds.join(','), 'mira');
  assert.equal(next.time.minute, 720);

  res = DnD.executeTool(game, 'tick', { advance_minutes: 10, reason: 'normal tick' }, { content: CONTENT, settings });
  assert.equal(res.ok, false);
  assert.match(res.result, /human player is waiting/);

  game.state.activeThreadId = main.id;
  res = DnD.executeTool(game, 'tick', { advance_minutes: 60, reason: 'AI keeps watch' }, { content: CONTENT, settings, waitHeartbeat: true });
  assert.equal(res.ok, true);
  assert.equal(main.clock.minute, 780);

  res = DnD.executeTool(game, 'tick', { advance_minutes: 180, reason: 'past player wake' }, { content: CONTENT, settings, waitHeartbeat: true });
  assert.equal(res.ok, false);
  assert.match(res.result, /at most to/);

  res = DnD.executeTool(game, 'tick', { advance_minutes: 120, reason: 'to player wake' }, { content: CONTENT, settings, waitHeartbeat: true });
  assert.equal(res.ok, true);
  assert.equal(main.clock.minute, 900);
  assert.equal(game.waits.kael.until.minute, 900, 'the human wait stays until finalization');

  next = DnD.nextLineEvent(game, { settings, seen: [], exclude: [], exhausted: [] });
  assert.equal(next.kind, 'main-end', 'the main wait ends when the clock reaches the player until');

  const finalized = DnD.finalizeMainWait(game);
  assert.equal(finalized.reason, 'until');
  assert.equal(main.clock.minute, 900);
  assert.equal(game.state.world.minute, 900);
  assert.equal(game.waits.kael, undefined);
  assert.equal(game.lastWakes.kael.reason, 'until');
  assert.match(game.chat.at(-1).text, /等待结束/);
});

test('wait: a sleeping player does not block an AI wake before the player until', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 1200);
  DnD.syncWorldToMainThread(game);
  const settings = { sideLineMaxLead: 60, sideLineMaxTick: 60 };

  DnD.executeTool(game, 'thread', {
    action: 'wait',
    thread_id: main.id,
    character_ids: ['kael'],
    activity: '整夜休息',
    to_day: 2,
    to_minute: 480
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'wait',
    thread_id: main.id,
    character_ids: ['mira'],
    activity: '先睡到换班',
    to_day: 2,
    to_minute: 120
  }, { content: CONTENT });

  let next = DnD.nextLineEvent(game, { settings, seen: [], exclude: [], exhausted: [] });
  assert.equal(next.kind, 'main-wake');
  assert.equal(next.time.minute, 120, 'the AI wake is earlier than the player wake');

  main.clock = at(2, 120);
  DnD.syncWorldToMainThread(game);
  const wakes = DnD.wakeDueWaits(game, main);
  assert.equal(wakes.length, 1);
  assert.equal(wakes[0].characterId, 'mira');
  assert.equal(game.waits.mira, undefined);
  assert.equal(game.waits.kael.until.minute, 480, 'the player is still asleep');

  next = DnD.nextLineEvent(game, { settings, seen: [], exclude: [], exhausted: [] });
  assert.equal(next.kind, 'main-active');
  assert.equal(next.aiIds.join(','), 'mira');
  assert.equal(DnD.mainFrontierClock(game).minute, 480, 'the frontier is still the player until');
});

test('wait: round open excludes waiting characters', () => {
  const game = threadGame();
  addAi(game, 'nera', 'Nera');
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.executeTool(game, 'thread', {
    action: 'wait',
    thread_id: main.id,
    character_ids: ['mira'],
    activity: '打盹',
    advance_minutes: 60
  }, { content: CONTENT });

  const res = DnD.executeTool(game, 'round', { action: 'open', scene: '有人敲门', mode: 'explore', character_ids: ['mira'] }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(res.deferred.type, 'round');
  assert.ok(res.deferred.payload.ids.includes('nera'));
  assert.equal(res.deferred.payload.ids.includes('mira'), false);
});

test('scheduler: a traveling journey is not a travel event candidate', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.journeys.main = DnD.normalizeJourney({
    threadId: 'main',
    participantIds: ['kael'],
    from: 'A',
    to: 'B',
    startedAt: main.clock,
    lastProgressAt: main.clock,
    remainingMinutes: 600,
    legMinutes: 120,
    nextCheckpointAt: DnD.addWorldMinutes(main.clock, 60),
    danger: 'unsafe',
    status: 'traveling'
  }, main.clock);
  const next = DnD.nextLineEvent(game, { seen: [], exclude: [], exhausted: [] });
  assert.equal(next, null);
});

test('wait: move, split, merge and close clear the moved character waits', () => {
  const game = threadGame();
  addAi(game, 'nera', 'Nera');
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.executeTool(game, 'thread', { action: 'split', name: 'A', character_ids: ['mira'], location: 'A' }, { content: CONTENT });
  DnD.executeTool(game, 'thread', { action: 'split', name: 'B', character_ids: ['nera'], location: 'B' }, { content: CONTENT });
  const a = game.state.threads.find((thread) => thread.name === 'A');
  const b = game.state.threads.find((thread) => thread.name === 'B');
  main.clock = at(1, 720);
  a.clock = at(1, 720);
  b.clock = at(1, 720);

  DnD.executeTool(game, 'thread', {
    action: 'wait', thread_id: a.id, character_ids: ['mira'], activity: '休息', to_day: 1, to_minute: 900
  }, { content: CONTENT });
  let res = DnD.executeTool(game, 'thread', {
    action: 'move', thread_id: b.id, character_ids: ['mira']
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.waits.mira, undefined);
  assert.equal(game.lastWakes.mira.reason, 'move', 'move interrupts a character wait');

  DnD.executeTool(game, 'thread', {
    action: 'wait', thread_id: b.id, character_ids: ['mira'], activity: '继续休息', to_day: 1, to_minute: 900
  }, { content: CONTENT });
  game.state.activeThreadId = b.id;
  res = DnD.executeTool(game, 'thread', {
    action: 'split', name: 'C', character_ids: ['mira'], location: 'C'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.waits.mira, undefined);
  assert.equal(game.lastWakes.mira.reason, 'split');

  const c = game.state.threads.find((thread) => thread.name === 'C');
  DnD.executeTool(game, 'thread', {
    action: 'wait', thread_id: c.id, character_ids: ['mira'], activity: '再休息', to_day: 1, to_minute: 900
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'wait', thread_id: b.id, character_ids: ['nera'], activity: '守夜', to_day: 1, to_minute: 900
  }, { content: CONTENT });
  res = DnD.executeTool(game, 'thread', {
    action: 'merge', from_thread_id: c.id, into_thread_id: b.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.waits.mira, undefined, 'the arriving character wait is interrupted');
  assert.equal(game.lastWakes.mira.reason, 'merge');
  assert.ok(game.waits.nera, 'the destination line keeps its own character wait');

  res = DnD.executeTool(game, 'thread', {
    action: 'close', thread_id: b.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.waits.nera, undefined);
  assert.equal(game.lastWakes.nera.reason, 'close');
});

test('wait: wake and clear are character-scoped and non-interruptible waits need clear', () => {
  const game = threadGame();
  addAi(game, 'nera', 'Nera');
  DnD.executeTool(game, 'thread', { action: 'split', name: 'A', character_ids: ['mira', 'nera'], location: 'A' }, { content: CONTENT });
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  const a = game.state.threads.find((thread) => thread.name === 'A');
  main.clock = at(1, 720);
  a.clock = at(1, 720);

  DnD.executeTool(game, 'thread', {
    action: 'wait', thread_id: a.id, character_ids: ['mira'], activity: '在磨坊休息', to_day: 1, to_minute: 960
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'wait', thread_id: a.id, character_ids: ['nera'], activity: '守夜', to_day: 1, to_minute: 960
  }, { content: CONTENT });

  let res = DnD.executeTool(game, 'thread', {
    action: 'wake', thread_id: a.id, character_ids: ['mira'], reason: '守卫敲门', at_day: 1, at_minute: 780
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(a.clock.minute, 780);
  assert.equal(game.waits.mira, undefined);
  assert.equal(game.lastWakes.mira.reason, 'interrupt');
  assert.match(res.result, /守卫敲门/);
  assert.ok(game.waits.nera, 'waking one character leaves the other asleep');

  DnD.executeTool(game, 'thread', {
    action: 'wait', thread_id: a.id, character_ids: ['mira'], activity: '补觉', to_day: 1, to_minute: 960, interruptible: false
  }, { content: CONTENT });
  res = DnD.executeTool(game, 'thread', {
    action: 'wake', thread_id: a.id, character_ids: ['mira'], reason: '敲门'
  }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /non-interruptible/);

  res = DnD.executeTool(game, 'thread', {
    action: 'wait', thread_id: a.id, character_ids: ['mira'], clear: true
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.waits.mira, undefined);
  assert.equal(a.clock.minute, 780, 'clearing a wait does not advance the line clock');

  const cycle = DnD.beginCycle(game);
  DnD.finishCycle(game, cycle, [a.id]);
  assert.ok(game.waits.nera, 'finishCycle does not clear character waits');
  assert.equal(game.waits.nera.until.minute, 960);
  assert.equal(a.lastCycleId, cycle.number);
});

test('wait: legacy line waits migrate to the characters that actually wait', () => {
  const game = threadGame();
  addAi(game, 'nera', 'Nera');
  DnD.executeTool(game, 'thread', { action: 'split', name: 'A', character_ids: ['mira'], location: 'A' }, { content: CONTENT });
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  const a = game.state.threads.find((thread) => thread.name === 'A');
  main.clock = at(1, 720);
  a.clock = at(1, 720);
  main.wait = {
    activity: '旧版主线等待',
    until: at(1, 900),
    startedAt: at(1, 720),
    reason: 'legacy',
    interruptible: true
  };
  a.wait = {
    activity: '旧版支线等待',
    until: at(1, 840),
    startedAt: at(1, 720),
    reason: 'legacy',
    interruptible: true
  };
  a.lastWake = {
    reason: 'until',
    at: at(1, 700),
    activity: '旧版醒来',
    note: '',
    plannedUntil: at(1, 700)
  };

  const restored = DnD.ensureGame(JSON.parse(JSON.stringify(game)));
  assert.equal(restored.waits.kael.activity, '旧版主线等待', 'main legacy wait goes to the human');
  assert.equal(restored.waits.mira.activity, '旧版支线等待', 'side legacy wait goes to its enabled AI');
  assert.equal(restored.waits.nera, undefined, 'AI that were not in the waiting line are not affected');
  assert.equal(restored.lastWakes.mira.activity, '旧版醒来');
  assert.equal(restored.state.threads.find((thread) => thread.id === main.id).wait, null);
  assert.equal(restored.state.threads.find((thread) => thread.id === a.id).wait, null);
  assert.ok(restored.worldLog.some((entry) => (entry.tags || []).includes('migration')));
});

test('wait: character waits survive backup, restore and export/import', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 720);
  DnD.executeTool(game, 'thread', {
    action: 'wait', thread_id: main.id, character_ids: ['kael'], activity: '休息', to_day: 1, to_minute: 900
  }, { content: CONTENT });
  const backup = DnD.backupGame(game, 'wait test');
  DnD.executeTool(game, 'thread', {
    action: 'wait', thread_id: main.id, character_ids: ['kael'], clear: true
  }, { content: CONTENT });
  assert.equal(game.waits.kael, undefined);
  DnD.restoreBackup(game, backup.id);
  assert.equal(game.waits.kael.activity, '休息');
  assert.equal(game.waits.kael.until.minute, 900);

  const imported = DnD.importSave(DnD.exportSave(game, { secrets: [] }));
  assert.equal(imported.waits.kael.activity, '休息');
  assert.equal(imported.waits.kael.until.minute, 900);
});

test('tick: a side line with no active characters cannot tick, but one active character is enough', () => {
  const game = threadGame();
  addAi(game, 'nera', 'Nera');
  DnD.executeTool(game, 'thread', { action: 'split', name: 'A', character_ids: ['mira'], location: 'A' }, { content: CONTENT });
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  const side = game.state.threads.find((thread) => thread.name === 'A');
  main.clock = at(1, 720);
  side.clock = at(1, 480);
  DnD.executeTool(game, 'thread', {
    action: 'wait', thread_id: side.id, character_ids: ['mira'], activity: '读日志', to_day: 1, to_minute: 900
  }, { content: CONTENT });
  game.state.activeThreadId = side.id;

  let res = DnD.executeTool(game, 'tick', { advance_minutes: 10, reason: 'test' }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /no active characters/);
  assert.equal(side.clock.minute, 480);

  DnD.executeTool(game, 'thread', { action: 'move', thread_id: side.id, character_ids: ['nera'] }, { content: CONTENT });
  game.state.activeThreadId = side.id;
  res = DnD.executeTool(game, 'tick', { advance_minutes: 10, reason: 'Nera keeps time' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(side.clock.minute, 490);
});

test('tick: side lines catch up to main and respect the soft lead and tick cap', () => {
  const game = threadGame();
  DnD.executeTool(game, 'thread', { action: 'split', name: 'A', character_ids: ['mira'], location: 'A' }, { content: CONTENT });
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  const side = game.state.threads.find((thread) => thread.name === 'A');
  main.clock = at(1, 720);
  side.clock = at(1, 660);
  game.state.activeThreadId = side.id;
  const settings = { sideLineMaxLead: 60, sideLineMaxTick: 60 };

  let res = DnD.executeTool(game, 'tick', { advance_minutes: 120, reason: 'too much' }, { content: CONTENT, settings });
  assert.equal(res.ok, false);
  assert.match(res.result, /catch up to the main frontier/);
  res = DnD.executeTool(game, 'tick', { advance_minutes: 60, reason: 'catch up' }, { content: CONTENT, settings });
  assert.equal(res.ok, true);
  assert.equal(side.clock.minute, 720);
  res = DnD.executeTool(game, 'tick', { advance_minutes: 30, reason: 'lead' }, { content: CONTENT, settings });
  assert.equal(res.ok, true);
  assert.equal(side.clock.minute, 750);
  res = DnD.executeTool(game, 'tick', { advance_minutes: 31, reason: 'too far ahead' }, { content: CONTENT, settings });
  assert.equal(res.ok, false);
  assert.match(res.result, /at most 60 minutes past the main frontier/);

  const capped = { sideLineMaxLead: 120, sideLineMaxTick: 60 };
  side.clock = at(1, 720);
  res = DnD.executeTool(game, 'tick', { advance_minutes: 61, reason: 'too long' }, { content: CONTENT, settings: capped });
  assert.equal(res.ok, false);
  assert.match(res.result, /at most 60 minutes per tick/);
});

test('cycle: legacy skip markers become one-shot flags instead of blocking forever', () => {
  const game = threadGame();
  DnD.executeTool(game, 'thread', {
    action: 'split',
    name: '北巷',
    character_ids: ['mira'],
    location: 'North Alley'
  }, { content: CONTENT });
  const legacy = game.state.threads.find((thread) => thread.name === '北巷');
  legacy.lastCycleId = 1;
  legacy.skipPending = false;
  game.state.cycleNumber = 0;

  DnD.ensureThreads(game);
  const migrated = game.state.threads.find((thread) => thread.name === '北巷');
  assert.equal(migrated.lastCycleId, 0);
  assert.equal(migrated.skipPending, true);
  assert.equal(DnD.normalizeThreads([migrated])[0].skipPending, true);
});
