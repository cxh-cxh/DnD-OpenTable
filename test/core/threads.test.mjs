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

const { threadGame, at } = createFixtures(DnD);

test('threads: ensureGame creates a main line and tags legacy chat', () => {
  const game = threadGame();
  assert.ok(game.state.threads.length >= 1);
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  assert.equal(main.present.includes('kael'), true);
  assert.equal(main.present.includes('mira'), true);
  assert.equal(game.state.activeThreadId, main.id);

  const raw = DnD.deepClone(game);
  raw.state.threads = [];
  raw.state.activeThreadId = '';
  raw.chat = [
    { id: 'm1', role: 'dm', text: 'legacy dm' },
    { id: 'm2', role: 'ai-player', characterId: 'mira', text: 'legacy ai' },
    { id: 'm3', role: 'ai-player', characterId: 'mira', text: 'legacy private', meta: { private: true } }
  ];
  const migrated = DnD.ensureGame(raw);
  const migratedMain = migrated.state.threads.find((thread) => thread.kind === 'main');
  assert.ok(migratedMain);
  assert.equal(migrated.chat[0].threadId, migratedMain.id);
  assert.deepEqual(Array.from(migrated.chat[0].witnesses), Array.from(migratedMain.present));
  assert.deepEqual(Array.from(migrated.chat[2].witnesses), ['mira']);
});

test('threads: a non-main thread named 主线 is renamed by location and present characters', () => {
  const game = threadGame();
  const split = DnD.executeTool(game, 'thread', {
    action: 'split',
    name: '主线',
    character_ids: ['mira'],
    location: 'Old Well'
  }, { content: CONTENT });
  assert.equal(split.ok, true);
  const side = game.state.threads.find((thread) => thread.kind === 'side' && thread.present.includes('mira'));
  assert.ok(side);
  assert.match(side.name, /Old Well/);
  assert.match(side.name, /Mira/);
  // Legacy saves can still carry the old literal name; loading renames them too.
  side.name = '主线';
  const loaded = DnD.ensureGame(game);
  const renamed = loaded.state.threads.find((thread) => thread.id === side.id);
  assert.equal(renamed.kind, 'side');
  assert.match(renamed.name, /Old Well/);
  assert.match(renamed.name, /Mira/);
});

test('threads: split, move, merge and main-line reconciliation', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  let res = DnD.executeTool(game, 'thread', {
    action: 'split',
    name: '北巷',
    character_ids: ['mira'],
    location: 'North Alley'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /新线在场状态：/);
  assert.match(res.result, /Mira/);
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  assert.ok(side);
  assert.equal(side.kind, 'side');
  assert.equal(side.present.includes('mira'), true);
  assert.equal(main.present.includes('mira'), false);
  assert.equal(game.state.activeThreadId, main.id);
  assert.equal(side.lastCycleId, 0);
  assert.equal(side.skipPending, true, 'a newly split side line skips exactly one following cycle attempt');

  const dmPrompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: { contextMode: 'standard' } });
  assert.match(dmPrompt, /# 分线/);
  assert.match(dmPrompt, /北巷/);
  const miraPrompt = DnD.buildPlayerSystemPrompt({ game, char: game.characters.mira, content: CONTENT, characterId: 'mira' });
  assert.match(miraPrompt, /北巷/);
  assert.match(miraPrompt, /你只知道这条线/);

  side.clock.minute = Math.max(0, main.clock.minute - 60);
  res = DnD.executeTool(game, 'thread', { action: 'move', thread_id: side.id, character_ids: ['kael'] }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /汇合后在场状态：/);
  assert.match(res.result, /Kael/);
  assert.match(res.result, /Mira/);
  assert.equal(side.kind, 'main');
  assert.equal(main.kind, 'side');
  assert.equal(game.state.activeThreadId, side.id);
  assert.equal(game.state.world.currentLocation, 'North Alley');
  assert.equal(game.state.world.minute, main.clock.minute, 'promoting a lagging side line must not move the world clock backwards');

  res = DnD.executeTool(game, 'thread', { action: 'merge', from_thread_id: main.id, into_thread_id: side.id }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /汇合后在场状态：/);
  assert.match(res.result, /Kael/);
  assert.match(res.result, /Mira/);
  assert.equal(main.status, 'closed');
  assert.equal(main.mergedInto, side.id);
  assert.equal(side.present.includes('kael'), true);
  assert.equal(side.present.includes('mira'), true);
  assert.equal(game.state.activeThreadId, side.id);
  assert.ok(game.chat.some((m) => m.role === 'system' && /汇合/.test(m.text)));
});

test('threads: earliestLineThread blocks later lines and prefers the player line on ties', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.executeTool(game, 'thread', {
    action: 'split',
    name: '北巷',
    character_ids: ['mira'],
    location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');

  side.clock = DnD.addWorldMinutes(main.clock, -10);
  assert.equal(DnD.earliestLineThread(game)?.id, side.id);
  side.clock = { ...main.clock };
  assert.equal(DnD.earliestLineThread(game)?.id, main.id);
  side.clock = DnD.addWorldMinutes(main.clock, 10);
  assert.equal(DnD.earliestLineThread(game)?.id, main.id);
});

test('threads: an open round is scheduled before a side that is earlier on the clock', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.roundOpen(game, main.id, { scene: 'A door.' });
  const side = DnD.normalizeThread({
    id: 'side-early',
    name: '北巷',
    kind: 'side',
    location: 'North Alley',
    present: ['mira'],
    clock: DnD.addWorldMinutes(main.clock, -10)
  });
  game.state.threads.push(side);

  assert.equal(DnD.earliestLineThread(game)?.id, side.id);
  assert.equal(DnD.openRoundThread(game)?.id, main.id);
  assert.equal(DnD.scheduledLineThread(game)?.id, main.id);

  DnD.roundResolve(game, main.id, { durationMinutes: 5 });
  assert.equal(DnD.scheduledLineThread(game)?.id, side.id);
});

test('threads: scheduler treats every non-player line as equal regardless of kind', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.executeTool(game, 'thread', {
    action: 'split',
    name: '北巷',
    character_ids: ['mira'],
    location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  assert.equal(DnD.playerThreadId(game), main.id);
  assert.deepEqual(Array.from(DnD.schedulerThreads(game), (thread) => thread.id), [side.id]);

  main.kind = 'side';
  side.kind = 'main';
  assert.equal(DnD.playerThreadId(game), main.id);
  assert.deepEqual(Array.from(DnD.schedulerThreads(game), (thread) => thread.id), [side.id]);
});

test('threads: moving the last character marks an empty source for merge and records arrivals', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  const split = DnD.executeTool(game, 'thread', {
    action: 'split',
    name: '北巷',
    character_ids: ['mira'],
    location: 'North Alley'
  }, { content: CONTENT });
  assert.equal(split.ok, true);
  const side = game.state.threads.find((thread) => thread.name === '北巷');

  const move = DnD.executeTool(game, 'thread', {
    action: 'move',
    thread_id: side.id,
    character_ids: ['kael']
  }, { content: CONTENT });
  assert.equal(move.ok, true);
  assert.match(move.result, /汇合到达/);
  assert.match(move.result, /待汇合/);
  assert.ok(side.pendingArrivals.includes('kael'));
  assert.equal(main.pendingMergeInto, side.id);
  assert.ok(game.chat.some((message) => (
    message.role === 'system' && /汇合到达/.test(message.text) && /Kael/.test(message.text)
  )));

  const blocked = DnD.executeTool(game, 'round', {
    action: 'open',
    scene: 'A door.'
  }, { threadId: side.id });
  assert.equal(blocked.ok, false);
  assert.match(blocked.result, /pending thread merge/);

  const merge = DnD.executeTool(game, 'thread', {
    action: 'merge',
    from_thread_id: main.id,
    into_thread_id: side.id
  }, { content: CONTENT });
  assert.equal(merge.ok, true);
  assert.match(merge.result, /汇合到达/);
  assert.match(merge.result, /round open/);
  assert.match(merge.result, /不要只叙述/);
  assert.ok(side.pendingArrivals.includes('kael'));
  assert.equal(main.status, 'closed');

  const opened = DnD.executeTool(game, 'round', {
    action: 'open',
    scene: 'A door.'
  }, { threadId: side.id });
  assert.equal(opened.ok, true);
});

test('threads: split carries the departing character last witnessed context', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.pushChat(game, {
    role: 'dm',
    threadId: main.id,
    text: 'Kael 把缰绳交给 Mira，让她留在北门等。',
    witnesses: ['kael', 'mira']
  });
  const split = DnD.executeTool(game, 'thread', {
    action: 'split',
    name: '北巷',
    character_ids: ['mira'],
    location: 'North Alley'
  }, { content: CONTENT });
  assert.equal(split.ok, true);
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  const carry = game.chat.find((message) => message.threadId === side.id && message.meta?.threadCarryover);
  assert.ok(carry);
  assert.match(carry.text, /留在北门/);
  assert.deepEqual(Array.from(carry.witnesses), ['mira']);
  assert.equal(DnD.chatVisibleTo(game, carry, 'mira', side.id), false);
  const history = DnD.buildDMHistory(game, { historyLimit: 20 }, { threadId: side.id });
  assert.ok(history.some((message) => /留在北门/.test(message.content)));
});

test('threads: move carries the mover context into the destination line', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  let res = DnD.executeTool(game, 'thread', {
    action: 'split',
    name: '北巷',
    character_ids: ['mira'],
    location: 'North Alley'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  DnD.pushChat(game, {
    role: 'dm',
    threadId: main.id,
    text: 'Kael 让 Maro 留在闸口看守骡子。',
    witnesses: ['kael']
  });

  res = DnD.executeTool(game, 'thread', {
    action: 'move',
    thread_id: side.id,
    character_ids: ['kael']
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const carry = game.chat.find((message) => (
    message.threadId === side.id
    && message.meta?.threadCarryover
    && /留在闸口/.test(message.text)
  ));
  assert.ok(carry);
  assert.deepEqual(Array.from(carry.witnesses), ['kael']);
  const history = DnD.buildDMHistory(game, { historyLimit: 20 }, { threadId: side.id });
  assert.ok(history.some((message) => /留在闸口/.test(message.content)));
});

test('threads: merge carries the source line context into the destination', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  let res = DnD.executeTool(game, 'thread', {
    action: 'split',
    name: '西街',
    character_ids: ['mira'],
    location: 'West Street'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const side = game.state.threads.find((thread) => thread.name === '西街');
  DnD.pushChat(game, {
    role: 'dm',
    threadId: side.id,
    text: 'Mira 在西街马厩看见 Maro。',
    witnesses: ['mira']
  });

  res = DnD.executeTool(game, 'thread', {
    action: 'merge',
    from_thread_id: side.id,
    into_thread_id: main.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const carry = game.chat.find((message) => (
    message.threadId === main.id
    && message.meta?.threadCarryover
    && /西街马厩/.test(message.text)
  ));
  assert.ok(carry);
  assert.deepEqual(Array.from(carry.witnesses), ['mira']);
  const history = DnD.buildDMHistory(game, { historyLimit: 20 }, { threadId: main.id });
  assert.ok(history.some((message) => /西街马厩/.test(message.content)));
});

test('threads: player history lists only witnessed messages across lines', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.pushChat(game, { role: 'dm', threadId: main.id, text: 'main kael', witnesses: ['kael'] });
  DnD.pushChat(game, { role: 'dm', threadId: main.id, text: 'main mira', witnesses: ['mira'] });
  DnD.pushChat(game, { role: 'dm', threadId: main.id, text: 'main global', witnesses: null });

  const split = DnD.executeTool(game, 'thread', {
    action: 'split',
    name: '北巷',
    character_ids: ['mira'],
    location: 'North Alley'
  }, { content: CONTENT });
  assert.equal(split.ok, true);
  const side = game.state.threads.find((thread) => thread.name === '北巷');

  DnD.pushChat(game, { role: 'dm', threadId: side.id, text: 'side mira', witnesses: ['mira'] });
  DnD.pushChat(game, { role: 'dm', threadId: side.id, text: 'side kael', witnesses: ['kael'] });
  DnD.pushChat(game, { role: 'dm', threadId: side.id, text: 'side hidden', witnesses: ['mira'], meta: { hidden: true } });
  DnD.pushChat(game, { role: 'dm', threadId: side.id, text: 'side global', witnesses: null });
  DnD.pushChat(game, { role: 'dm', threadId: 'gone-line', text: 'gone mira', witnesses: ['mira'] });

  const history = DnD.playerHistoryThreads(game, 'mira', side.id);
  assert.deepEqual(Array.from(history, (entry) => entry.thread.id), [side.id, 'gone-line', main.id]);

  const sideEntry = history.find((entry) => entry.thread.id === side.id);
  assert.deepEqual(Array.from(sideEntry.messages, (message) => message.text), ['side mira', 'side global']);

  const mainEntry = history.find((entry) => entry.thread.id === main.id);
  assert.deepEqual(Array.from(mainEntry.messages, (message) => message.text), ['main mira']);

  const goneEntry = history.find((entry) => entry.thread.id === 'gone-line');
  assert.equal(goneEntry.thread.name, 'gone-line');
  assert.equal(goneEntry.thread.status, 'closed');

  const currentMain = DnD.playerHistoryThreads(game, 'mira', main.id);
  const currentMainEntry = currentMain[0];
  assert.equal(currentMainEntry.thread.id, main.id);
  assert.deepEqual(Array.from(currentMainEntry.messages, (message) => message.text), ['main mira', 'main global']);
});

test('threads: quest knowledge alone does not expose an unvisited line', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  const split = DnD.executeTool(game, 'thread', {
    action: 'split',
    name: '北巷',
    character_ids: ['mira'],
    location: 'North Alley'
  }, { content: CONTENT });
  assert.equal(split.ok, true);
  const side = game.state.threads.find((thread) => thread.name === '北巷');

  DnD.pushChat(game, {
    role: 'quest',
    threadId: side.id,
    text: 'shared quest',
    witnesses: ['kael'],
    meta: { event: 'offered', questId: 'q1', quest: { id: 'q1', title: 'Shared quest' } }
  });

  let history = DnD.playerHistoryThreads(game, 'kael', main.id);
  assert.equal(history.some((entry) => entry.thread.id === side.id), false);

  DnD.pushChat(game, {
    role: 'dm',
    threadId: side.id,
    text: 'kael was here',
    witnesses: ['kael']
  });

  history = DnD.playerHistoryThreads(game, 'kael', main.id);
  const sideEntry = history.find((entry) => entry.thread.id === side.id);
  assert.ok(sideEntry);
  assert.deepEqual(Array.from(sideEntry.messages, (message) => message.text), ['shared quest', 'kael was here']);
});

test('threads: only arrivals delivered at turn start are consumed', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.pendingArrivals = ['kael', 'mira'];

  assert.equal(DnD.clearThreadArrivals(game, main.id, ['kael']), 1);
  assert.deepEqual(Array.from(main.pendingArrivals), ['mira']);

  assert.equal(DnD.clearThreadArrivals(game, main.id), 1);
  assert.deepEqual(Array.from(main.pendingArrivals), []);
});

test('threads: AI can join the player line and merge syncs the closed side clock', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  let res = DnD.executeTool(game, 'thread', {
    action: 'split',
    name: '北巷',
    character_ids: ['mira'],
    location: 'North Alley'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  side.clock = DnD.addWorldMinutes(main.clock, -45);

  res = DnD.executeTool(game, 'thread', {
    action: 'move',
    thread_id: main.id,
    character_ids: ['mira']
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(main.kind, 'main');
  assert.equal(main.present.includes('mira'), true);
  assert.equal(main.clock.minute, game.state.world.minute);

  res = DnD.executeTool(game, 'thread', {
    action: 'split',
    name: '南巷',
    character_ids: ['mira'],
    location: 'South Alley'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const side2 = game.state.threads.find((thread) => thread.name === '南巷');
  side2.clock = DnD.addWorldMinutes(main.clock, -20);
  res = DnD.executeTool(game, 'thread', {
    action: 'merge',
    from_thread_id: side2.id,
    into_thread_id: main.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(side2.status, 'closed');
  assert.equal(side2.clock.minute, main.clock.minute);
  assert.ok(game.worldLog.some((entry) => /支线时钟/.test(entry.summary)));
});

test('threads: headless side tool calls keep the processed side line active', () => {
  const game = threadGame();
  DnD.executeTool(game, 'thread', { action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley' }, { content: CONTENT });
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  side.clock = DnD.addWorldMinutes(main.clock, -60);
  game.state.activeThreadId = side.id;

  let res = DnD.executeTool(game, 'thread', {
    action: 'move',
    thread_id: side.id,
    character_ids: ['mira']
  }, { content: CONTENT, headlessThreadId: side.id });
  assert.equal(res.ok, true);
  assert.equal(game.state.activeThreadId, side.id, 'a thread tool must not redirect the rest of a headless side turn');

  res = DnD.executeTool(game, 'tick', { advance_minutes: 10, reason: '搜索巷口' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(side.clock.minute, main.clock.minute - 50, 'the tick after the thread tool still belongs to the side line');
  assert.equal(game.state.world.minute, main.clock.minute, 'the side tick must not move the world clock');
});

test('threads: moving the human out renames the old main line immediately', () => {
  const game = threadGame();
  DnD.executeTool(game, 'thread', { action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley' }, { content: CONTENT });
  const oldMain = game.state.threads.find((thread) => thread.kind === 'main');
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  game.state.activeThreadId = oldMain.id;

  const res = DnD.executeTool(game, 'thread', {
    action: 'move',
    thread_id: side.id,
    character_ids: ['kael']
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(side.kind, 'main');
  assert.equal(oldMain.kind, 'side');
  assert.notEqual(String(oldMain.name).trim(), '主线');
});

test('threads: closing a later side line aligns the current line forward', () => {
  const game = threadGame();
  const nera = DnD.newCharacter('nera', {
    name: 'Nera',
    race: 'Human',
    class: 'Rogue',
    level: 1,
    abilities: { str: 10, dex: 16, con: 12, int: 12, wis: 10, cha: 13 }
  });
  game.characters.nera = nera;
  game.players.nera = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('nera');
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.present.push('nera');

  DnD.executeTool(game, 'thread', { action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley' }, { content: CONTENT });
  const sideA = game.state.threads.find((thread) => thread.name === '北巷');
  DnD.executeTool(game, 'thread', { action: 'split', name: '南巷', character_ids: ['nera'], location: 'South Alley' }, { content: CONTENT });
  const sideB = game.state.threads.find((thread) => thread.name === '南巷');
  sideA.clock = DnD.addWorldMinutes(main.clock, -60);
  sideB.clock = DnD.addWorldMinutes(main.clock, -10);
  game.state.activeThreadId = sideA.id;

  const res = DnD.executeTool(game, 'thread', { action: 'close', thread_id: sideB.id }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(sideB.status, 'closed');
  assert.equal(sideA.present.includes('nera'), true);
  assert.equal(DnD.diffWorldClock(sideA.clock, main.clock), 10, 'returning characters must not move back in time');
  assert.match(game.worldLog.at(-1).summary, /当前线时钟对齐/);
});

test('threads: scene, tick, chat and tools are scoped to the active line', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.executeTool(game, 'thread', { action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley' }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  const worldBefore = { location: game.state.world.currentLocation, minute: game.state.world.minute };
  side.clock = DnD.addWorldMinutes(main.clock, -60);
  const sideBefore = { ...side.clock };

  game.state.activeThreadId = side.id;
  let res = DnD.executeTool(game, 'set_scene', { location: 'North Alley · 后门' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(side.location, 'North Alley · 后门');
  assert.equal(game.state.world.currentLocation, worldBefore.location);

  res = DnD.executeTool(game, 'tick', { advance_minutes: 30, reason: '支线等待' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(side.clock.minute, sideBefore.minute + 30);
  assert.equal(game.state.world.minute, worldBefore.minute);
  assert.equal(res.worldTurnDue, false);

  res = DnD.executeTool(game, 'log_event', { text: 'Mira 在巷口观察。' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.worldLog.at(-1).threadId, side.id);
  assert.doesNotMatch(game.sessions[0].content, /巷口观察/);

  game.state.activeThreadId = main.id;
  // The side is earlier, so the main line cannot open a new round until the
  // side is resolved.
  side.clock = DnD.addWorldMinutes(main.clock, -30);
  res = DnD.executeTool(game, 'round', { action: 'open', scene: 'main scene', character_ids: ['mira'] }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /还没轮到/);

  game.state.activeThreadId = side.id;
  res = DnD.executeTool(game, 'round', { action: 'open', scene: 'side scene', character_ids: ['mira'] }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(res.deferred.payload.threadId, side.id);
  assert.ok(res.deferred.payload.ids.includes('mira'));

  game.state.activeThreadId = main.id;
  DnD.pushChat(game, { role: 'dm', threadId: main.id, text: 'main message' });
  game.state.activeThreadId = side.id;
  DnD.pushChat(game, { role: 'dm', threadId: side.id, text: 'side message' });

  const mainVisible = DnD.visibleChatMessages(game, 'kael', main.id);
  const sideVisible = DnD.visibleChatMessages(game, 'mira', side.id);
  assert.ok(mainVisible.some((m) => m.text === 'main message'));
  assert.equal(mainVisible.some((m) => m.text === 'side message'), false);
  assert.ok(sideVisible.some((m) => m.text === 'side message'));
  assert.equal(sideVisible.some((m) => m.text === 'main message'), false);

  const mainHistory = DnD.buildDMHistory(game, { historyLimit: 40, historyBudgetChars: 30000 }, { threadId: main.id });
  assert.equal(mainHistory.some((m) => String(m.content).includes('side message')), false);
});

test('threads: inventory and character changes cannot cross lines', () => {
  const game = threadGame();
  DnD.executeTool(game, 'thread', { action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley' }, { content: CONTENT });
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  game.state.activeThreadId = main.id;

  let res = DnD.executeTool(game, 'inventory', { action: 'add', character_id: 'mira', name: 'Cross-line item' }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /current line/);

  res = DnD.executeTool(game, 'character', { action: 'damage', id: 'mira', amount: 1 }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /current line/);

  game.state.activeThreadId = side.id;
  res = DnD.executeTool(game, 'inventory', { action: 'add', character_id: 'mira', name: 'Side item' }, { content: CONTENT });
  assert.equal(res.ok, true);
  const sideNotice = game.chat.filter((m) => m.role === 'inventory').at(-1);
  assert.equal(sideNotice.threadId, side.id);
  assert.equal(DnD.visibleChatMessages(game, 'kael', main.id).some((m) => m.id === sideNotice.id), false);
  assert.equal(DnD.visibleChatMessages(game, 'mira', side.id).some((m) => m.id === sideNotice.id), true);
  res = DnD.executeTool(game, 'character', { action: 'damage', id: 'mira', amount: 1 }, { content: CONTENT });
  assert.equal(res.ok, true);
});

test('threads: player-facing party and NPC lists hide side-line entries', () => {
  const game = threadGame();
  DnD.executeTool(game, 'thread', { action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley' }, { content: CONTENT });
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  assert.deepEqual(Array.from(DnD.visiblePartyIds(game, main.id)), ['kael']);
  assert.deepEqual(Array.from(DnD.visiblePartyIds(game, side.id)), ['mira']);

  game.state.npcs.push(
    { id: 'jim', name: 'Jim', inScene: true, threadId: side.id, location: 'North Alley' },
    { id: 'innkeeper', name: 'Innkeeper', inScene: true, threadId: main.id, location: 'Inn' },
    { id: 'rumor', name: 'Rumor', inScene: false, location: 'Unknown' }
  );
  assert.deepEqual(Array.from(DnD.visibleNpcs(game, main.id)).map((npc) => npc.id), ['innkeeper', 'rumor']);
  assert.deepEqual(Array.from(DnD.visibleNpcs(game, side.id)).map((npc) => npc.id), ['jim', 'rumor']);
});

test('threads: round open defaults to the whole party and ignores explore subsets', () => {
  const game = threadGame();
  let res = DnD.executeTool(game, 'round', {
    action: 'open',
    character_ids: ['mira'],
    scene: 'The gate is closing.',
    question: 'Which road?',
    options: ['north', 'south']
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(res.deferred.type, 'round');
  assert.deepEqual(Array.from(res.deferred.payload.ids).sort(), ['kael', 'mira']);
  assert.deepEqual(Array.from(res.deferred.payload.options), ['north', 'south']);
  DnD.roundResolve(game, game.state.activeThreadId, { durationMinutes: 1 });

  res = DnD.executeTool(game, 'round', {
    action: 'open',
    character_ids: ['mira'],
    partial: true,
    scene: 'A private word with Mira.'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.deepEqual(Array.from(res.deferred.payload.ids).sort(), ['kael', 'mira']);
  DnD.roundResolve(game, game.state.activeThreadId, { durationMinutes: 1 });

  res = DnD.executeTool(game, 'round', { action: 'open', scene: 'The gate is closing.' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.deepEqual(Array.from(res.deferred.payload.ids).sort(), ['kael', 'mira']);
  DnD.roundResolve(game, game.state.activeThreadId, { durationMinutes: 1 });

  DnD.executeTool(game, 'thread', { action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley' }, { content: CONTENT });
  game.state.activeThreadId = game.state.threads.find((thread) => thread.kind === 'main').id;
  res = DnD.executeTool(game, 'round', { action: 'open', character_ids: ['mira'], scene: 'x' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.deepEqual(Array.from(res.deferred.payload.ids), ['kael']);
  DnD.roundResolve(game, game.state.activeThreadId, { durationMinutes: 1 });

  res = DnD.executeTool(game, 'round', { action: 'open', mode: 'explore', character_ids: ['mira'], scene: 'x' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.deepEqual(Array.from(res.deferred.payload.ids), ['kael']);
});

test('threads: topology is locked during declare and review', () => {
  const game = threadGame();
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  let res = DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /topology is locked/);
  DnD.roundMarkReview(game, 'main');
  res = DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /topology is locked/);
  DnD.roundResolve(game, 'main', { durationMinutes: 1 });
  res = DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
});

test('threads: create with character ids is topology-locked during a round', () => {
  const game = threadGame();
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  let res = DnD.executeTool(game, 'thread', {
    action: 'create', name: 'Scout', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /topology is locked/);
  assert.equal(game.state.threads.find((thread) => thread.kind === 'main').present.includes('mira'), true);
  DnD.roundResolve(game, 'main', { durationMinutes: 1 });
  res = DnD.executeTool(game, 'thread', {
    action: 'create', name: 'Scout', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
});

test('threads: move, merge and close are topology-locked during a round', () => {
  for (const action of ['move', 'merge', 'close']) {
    const game = threadGame();
    DnD.executeTool(game, 'thread', {
      action: 'create', name: 'Scout', character_ids: ['mira'], location: 'North Alley'
    }, { content: CONTENT });
    const main = game.state.threads.find((thread) => thread.kind === 'main');
    const side = game.state.threads.find((thread) => thread.name === 'Scout');
    game.state.activeThreadId = main.id;
    DnD.roundOpen(game, 'main', { scene: 'A door.' });
    let res;
    if (action === 'move') {
      res = DnD.executeTool(game, 'thread', { action: 'move', thread_id: main.id, character_ids: ['mira'] }, { content: CONTENT });
    } else if (action === 'merge') {
      res = DnD.executeTool(game, 'thread', { action: 'merge', from_thread_id: side.id, into_thread_id: main.id }, { content: CONTENT });
    } else {
      res = DnD.executeTool(game, 'thread', { action: 'close', thread_id: side.id }, { content: CONTENT });
    }
    assert.equal(res.ok, false, `${action} should be locked`);
    assert.match(res.result, /topology is locked/, `${action} error`);
  }
});

test('threads: a wait cannot start during a round', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  let res = DnD.executeTool(game, 'thread', {
    action: 'wait', thread_id: main.id, character_ids: ['mira'], activity: 'reading', advance_minutes: 30
  }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /cannot start a wait/);
  DnD.roundResolve(game, 'main', { durationMinutes: 1 });
  res = DnD.executeTool(game, 'thread', {
    action: 'wait', thread_id: main.id, character_ids: ['mira'], activity: 'reading', advance_minutes: 30
  }, { content: CONTENT });
  assert.equal(res.ok, true);
});

test('threads: pending actions can be added, listed, resolved and cleared', () => {
  const game = threadGame();
  DnD.executeTool(game, 'thread', { action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley' }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  game.state.activeThreadId = side.id;

  let res = DnD.executeTool(game, 'thread', { action: 'pending', text: 'Mira 需要决定是否跟踪脚印。', character_id: 'mira' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(side.pending.length, 1);
  assert.equal(side.pending[0].id, 'p1');

  res = DnD.executeTool(game, 'thread', { action: 'pending' }, { content: CONTENT });
  assert.match(res.result, /p1 \[pending\]/);
  res = DnD.executeTool(game, 'thread', { action: 'pending', pending_id: 'p1', status: 'resolved' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(side.pending[0].status, 'resolved');

  res = DnD.executeTool(game, 'thread', { action: 'pending', clear: true }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(side.pending.length, 0);
});

test('local state: quests and clocks are scoped to the current line', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.executeTool(game, 'thread', { action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley' }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');

  game.state.activeThreadId = main.id;
  let res = DnD.executeTool(game, 'quest', { action: 'add', title: 'Main quest' }, { content: CONTENT });
  assert.equal(res.ok, true);
  DnD.executeTool(game, 'clock', { action: 'set', name: 'main-clock', value: 2 }, { content: CONTENT });

  game.state.activeThreadId = side.id;
  res = DnD.executeTool(game, 'quest', { action: 'add', title: 'Side quest' }, { content: CONTENT });
  assert.equal(res.ok, true);
  DnD.executeTool(game, 'clock', { action: 'set', name: 'side-clock', value: 3 }, { content: CONTENT });
  DnD.executeTool(game, 'quest', { action: 'add', title: 'Global quest', thread_id: 'global' }, { content: CONTENT });

  assert.deepEqual(Array.from(DnD.visibleQuests(game, side.id)).map((q) => q.title), ['Side quest', 'Global quest']);
  assert.deepEqual(Array.from(DnD.visibleClocks(game, side.id)).map(([name]) => name), ['side-clock']);
  assert.deepEqual(Array.from(DnD.visibleQuests(game, main.id)).map((q) => q.title), ['Main quest', 'Global quest']);
  assert.deepEqual(Array.from(DnD.visibleClocks(game, main.id)).map(([name]) => name), ['main-clock']);

  game.state.activeThreadId = main.id;
  res = DnD.executeTool(game, 'quest', { action: 'done', id: 'side-quest' }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /another line/);
});

test('local state: merging a line carries its pending, quests and clocks', () => {
  const game = threadGame();
  DnD.executeTool(game, 'thread', { action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley' }, { content: CONTENT });
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  game.state.activeThreadId = side.id;
  DnD.executeTool(game, 'quest', { action: 'add', title: 'Alley clue' }, { content: CONTENT });
  DnD.executeTool(game, 'clock', { action: 'set', name: 'alley-alarm', value: 2 }, { content: CONTENT });
  DnD.executeTool(game, 'thread', { action: 'pending', text: 'Check the locked door.' }, { content: CONTENT });

  const res = DnD.executeTool(game, 'thread', { action: 'merge', from_thread_id: side.id, into_thread_id: main.id }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.quests.find((quest) => quest.title === 'Alley clue').threadId, main.id);
  assert.equal(game.state.clocks['alley-alarm'].threadId, main.id);
  assert.ok((main.pending || []).some((entry) => /locked door/.test(entry.text)));
  assert.equal(side.pending.length, 0);
});

test('threads: backup, restore and export keep lines and witnesses', () => {
  const game = threadGame();
  DnD.executeTool(game, 'thread', { action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley' }, { content: CONTENT });
  DnD.pushChat(game, { role: 'dm', threadId: game.state.threads.find((t) => t.name === '北巷').id, text: 'side clue' });
  const backup = DnD.backupGame(game, 'threads');
  game.state.threads = [];
  game.state.activeThreadId = '';
  DnD.restoreBackup(game, backup.id);
  assert.ok(game.state.threads.some((thread) => thread.name === '北巷'));
  assert.ok(game.chat.some((m) => m.text === 'side clue' && m.threadId === game.state.threads.find((t) => t.name === '北巷').id));

  const save = DnD.exportSave(game);
  const imported = DnD.importSave(save);
  assert.ok(imported.state.threads.some((thread) => thread.name === '北巷'));
  assert.equal(imported.state.activeThreadId, imported.state.threads.find((thread) => thread.kind === 'main').id);
});
