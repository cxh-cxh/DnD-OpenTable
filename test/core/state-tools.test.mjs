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

const { sampleGame, threadGame, at } = createFixtures(DnD);

test('state: path operations and prototype pollution guard', () => {  const obj = { world: { location: 'A' } };
  assert.equal(DnD.getPath(obj, ['world', 'location']), 'A');
  DnD.setPath(obj, ['world', 'location'], 'B');
  assert.equal(obj.world.location, 'B');
  assert.throws(() => DnD.parsePath('__proto__.x'), /unsafe/);
});

test('game: tool mutations write persistent state and audit logs', () => {
  const game = sampleGame();
  let res = DnD.executeTool(game, 'quest', { action: 'add', title: 'Find Tam', objective: 'Search the toll house' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.quests[0].id, 'find-tam');

  res = DnD.executeTool(game, 'npc', { action: 'add', id: 'misha', name: 'Misha Vorn', attitude: 'friendly', location: 'Inn' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.npcs[0].attitude, 'friendly');

  res = DnD.executeTool(game, 'clock', { action: 'set', name: 'awakening', value: 3, max: 6 }, { content: CONTENT });
  assert.equal(game.state.clocks.awakening.value, 3);
  assert.ok(
    game.worldLog.some((entry) => entry.kind === 'clock' && /awakening/.test(entry.summary)),
    'clock changes are auditable in the world log'
  );

  res = DnD.executeTool(game, 'character', { action: 'damage', id: 'kael', amount: 5 }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.combat.hp.current, game.characters.kael.combat.hp.max - 5);

  res = DnD.executeTool(game, 'character', { action: 'heal', id: 'kael', amount: 2 }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.combat.hp.current, game.characters.kael.combat.hp.max - 3);

  res = DnD.executeTool(game, 'set_state', { path: 'world.currentLocation', value: 'Temple' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.world.currentLocation, 'Temple');

  res = DnD.executeTool(game, 'log_event', { text: 'The party entered the temple.' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(game.sessions[0].content, /temple/);

  res = DnD.executeTool(game, 'roll_dice', { expression: '1d20+5', reason: 'perception' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.rolls.length, 1);
  assert.equal(game.chat.at(-1).role, 'roll');

  res = DnD.executeTool(game, 'backup', { label: 'checkpoint' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.backups.length, 1);

  // new_session is now a compatibility alias for advance_session: it ignores the
  // title and advances to the next plan session instead of creating a custom one.
  game.scenario = {
    sessionPlan: [
      { id: 's1', number: 1, title: 'The Arrival', summary: '', keyEvents: [] },
      { id: 's2', number: 2, title: 'The Bell Chamber', summary: '', keyEvents: [] }
    ]
  };
  game.state.session.planId = 's1';
  res = DnD.executeTool(game, 'new_session', { title: 'The Bell Chamber' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.session.number, 2);
  assert.equal(game.state.session.planId, 's2');
  assert.equal(game.state.session.title, 'The Bell Chamber');

  // No plan: new_session is rejected with the plan guidance.
  const noPlan = DnD.createGame({ state: DnD.createCampaign({ name: 'No plan' }), characters: [], players: {} });
  res = DnD.executeTool(noPlan, 'new_session', { title: 'Ignored' }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /sessionPlan|计划/);
});

test('clock: updating a global clock keeps it global', () => {
  const game = sampleGame();
  let res = DnD.executeTool(game, 'clock', {
    action: 'set', name: 'siege', value: 1, max: 20, thread_id: 'global'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.clocks.siege.threadId, '');

  res = DnD.executeTool(game, 'clock', {
    action: 'set', name: 'siege', value: 2
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.clocks.siege.threadId, '', 'updating must not bind a global clock to the active line');
});

test('clock: updating a line clock keeps its line and new clocks default to the active line', () => {
  const game = threadGame();
  const lineId = game.state.activeThreadId;
  let res = DnD.executeTool(game, 'clock', {
    action: 'set', name: 'alarm', value: 1
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.clocks.alarm.threadId, lineId);

  res = DnD.executeTool(game, 'clock', {
    action: 'set', name: 'alarm', value: 2
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.clocks.alarm.threadId, lineId);
});

test('campaign: player/AI roster and controllers lock after the first play message', () => {
  const game = sampleGame();
  assert.equal(DnD.campaignHasStarted(game), false);
  let res = DnD.executeTool(game, 'character', { action: 'create', id: 'new-hero', name: 'New Hero', controller: 'ai' }, { content: CONTENT });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'character', { action: 'create', id: 'second-human', name: 'Second Human', controller: 'human' }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /already has a human/);

  const started = sampleGame();
  DnD.pushChat(started, { role: 'player', characterId: 'kael', text: 'We go north.' });
  assert.equal(DnD.campaignHasStarted(started), true);
  res = DnD.executeTool(started, 'character', { action: 'create', id: 'late-hero', name: 'Late Hero', controller: 'ai' }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /already started/);
});

test('backup/restore includes controller metadata', () => {
  const game = sampleGame();
  game.players.kael = { controller: 'ai', enabled: true, api: { providerId: 'prov_test', model: 'm' } };
  const b = DnD.backupGame(game, 'before change');
  game.players.kael = { controller: 'dm', enabled: false, api: null };
  DnD.restoreBackup(game, b.id);
  assert.equal(game.players.kael.controller, 'ai');
  assert.equal(game.players.kael.enabled, true);
});

test('backup/restore preserves XP award, level-up and claim stores', () => {
  const game = sampleGame();
  game.xpAwards = [{ id: 'award-1', totals: { kael: 100 } }];
  game.levelUps = [{ id: 'lu-1', characterId: 'kael', status: 'pending' }];
  game.sessionEventClaims = { '1': { gate: { recipientIds: ['kael'], perCharacter: 25 } } };
  game.questXpClaims = { 'find-tam': { scope: 'party', recipientIds: ['kael'], perCharacter: 150 } };
  const b = DnD.backupGame(game, 'xp state');
  game.xpAwards = [];
  game.levelUps = [];
  game.sessionEventClaims = {};
  game.questXpClaims = {};
  DnD.restoreBackup(game, b.id);
  assert.equal(game.xpAwards.length, 1);
  assert.equal(game.xpAwards[0].id, 'award-1');
  assert.equal(game.levelUps.length, 1);
  assert.equal(game.levelUps[0].characterId, 'kael');
  assert.deepEqual(JSON.parse(JSON.stringify(game.sessionEventClaims)), { '1': { gate: { recipientIds: ['kael'], perCharacter: 25 } } });
  assert.deepEqual(JSON.parse(JSON.stringify(game.questXpClaims)), { 'find-tam': { scope: 'party', recipientIds: ['kael'], perCharacter: 150 } });
});

test('set_state: session, quests and XP stores are protected', () => {
  const game = sampleGame();
  for (const path of ['session.number', 'quests', 'xpAwards', 'levelUps', 'sessionEventClaims', 'questXpClaims']) {
    const res = DnD.executeTool(game, 'set_state', { path, value: {} }, {});
    assert.equal(res.ok, false);
  }
});

test('character set rejects changing the id', () => {
  const game = sampleGame();
  const res = DnD.executeTool(game, 'character', { action: 'set', id: 'kael', path: 'id', value: 'other' }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /cannot change character id/);
});

test('tools: content reading and search', () => {
  const game = sampleGame();
  let res = DnD.executeTool(game, 'read_content', { path: 'dm/orlane-secrets.md' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /SECRET_TRUTH_DO_NOT_LEAK/);

  res = DnD.executeTool(game, 'search_content', { query: 'SCREEN' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /dm\/screen\.md/);

  res = DnD.executeTool(game, 'read_content', { path: '../secret' }, { content: CONTENT });
  assert.equal(res.ok, false);

  res = DnD.executeTool(game, 'read_content', { path: 'config/providers.json' }, { content: CONTENT });
  assert.equal(res.ok, false);
});

test('tools: shop renders a catalog card without mutating inventory or currency', () => {
  const game = sampleGame();
  const before = JSON.stringify(game.characters.kael.inventory);
  const res = DnD.executeTool(game, 'shop', {
    vendor: 'Dagna Emberhand',
    store: 'Emberhand Smithy',
    location: 'Greyford',
    kind: 'sells',
    items: [
      { name: 'Greyford Watch Spear', description: '民兵制式长矛', price: '2 gp' },
      { name: 'Potion of Healing', description: '恢复 2d4+2 HP', price: 50 }
    ],
    note: '围城时可能涨价。'
  }, { content: CONTENT, threadId: game.state.activeThreadId });
  assert.equal(res.ok, true);
  assert.equal(res.shopEvent.threadId, game.state.activeThreadId);
  const card = game.chat.at(-1);
  assert.equal(card.role, 'shop');
  assert.equal(card.meta.vendor, 'Dagna Emberhand');
  assert.equal(card.meta.store, 'Emberhand Smithy');
  assert.equal(card.meta.kind, 'sells');
  assert.equal(card.meta.items.length, 2);
  assert.equal(card.meta.items[1].price, '50 gp');
  assert.equal(card.meta.note, '围城时可能涨价。');
  assert.match(res.result, /仅展示/);
  assert.equal(JSON.stringify(game.characters.kael.inventory), before);

  const empty = DnD.executeTool(game, 'shop', { vendor: 'Dagna', items: [] }, { content: CONTENT });
  assert.equal(empty.ok, false);
  assert.match(empty.result, /at least one item/);
});

test('tools: narrate sends a visible mid-turn DM message to the active thread', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  assert.ok(DnD.DM_TOOLS.some((tool) => tool.function?.name === 'narrate'));
  const res = DnD.executeTool(game, 'narrate', {
    text: 'Water slaps the pilings; the lamp turns toward the sound.'
  }, { content: CONTENT, threadId: main.id });
  assert.equal(res.ok, true);
  assert.equal(res.narrated, true);
  const message = game.chat[game.chat.length - 1];
  assert.equal(message.role, 'dm');
  assert.equal(message.threadId, main.id);
  assert.equal(message.text, 'Water slaps the pilings; the lamp turns toward the sound.');
  assert.equal(message.meta.midTurn, true);
  assert.deepEqual(Array.from(message.witnesses), Array.from(main.present));
  const empty = DnD.executeTool(game, 'narrate', { text: '   ' }, { content: CONTENT, threadId: main.id });
  assert.equal(empty.ok, false);
  assert.match(DnD.DM_PROTOCOL, /先叙述到达/);
  assert.match(DnD.DM_PROTOCOL, /不要让 AI 的 SAY\/DO 成为玩家在新场景看到的第一条内容/);
  const narrateTool = DnD.DM_TOOLS.find((tool) => tool.function?.name === 'narrate');
  assert.match(narrateTool.function.description, /到达后的地点/);
  const roundTool = DnD.DM_TOOLS.find((tool) => tool.function?.name === 'round');
  assert.match(roundTool.function.description, /开启一轮/);
  assert.equal(DnD.DM_TOOLS.some((tool) => ['call_player', 'ask_party'].includes(tool.function?.name)), false);
});

test('tools: narrate is locked during a non-battle round review', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A door.' }, { threadId: main.id });
  DnD.roundMarkReview(game, main.id);
  const blocked = DnD.executeTool(game, 'narrate', {
    text: 'The stable is quiet.'
  }, { content: CONTENT, threadId: main.id });
  assert.equal(blocked.ok, false);
  assert.match(blocked.result, /round review/);

  DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 1 }, { threadId: main.id });
  const after = DnD.executeTool(game, 'narrate', {
    text: 'The stable is quiet.'
  }, { content: CONTENT, threadId: main.id });
  assert.equal(after.ok, true);
});

test('tools: round open is deferred for the app to collect', () => {
  const game = sampleGame();
  game.players.kael = { controller: 'ai', enabled: true, api: null };
  game.characters.kael.player = 'Player A';
  let res = DnD.executeTool(game, 'round', { action: 'open', character_ids: ['kael'], scene: 'You see a door.' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(res.deferred.type, 'round');
  assert.deepEqual(Array.from(res.deferred.payload.ids), ['kael']);
  DnD.roundResolve(game, game.state.activeThreadId, { durationMinutes: 1 });

  game.players.kael.controller = 'human';
  res = DnD.executeTool(game, 'round', { action: 'open', character_ids: ['kael'], scene: 'You see a door.' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.deepEqual(Array.from(res.deferred.payload.ids), ['kael']);
});

test('backup: plans survive backup, restore and export', () => {
  const game = threadGame();
  DnD.executeTool(game, 'plan', { action: 'set', character_id: 'mira', goal: 'Watch the gate', next: 'Wait for dawn' }, { content: CONTENT });
  const backup = DnD.backupGame(game, 'plans');
  delete game.plans.mira;
  DnD.restoreBackup(game, backup.id);
  assert.equal(game.plans.mira.goal, 'Watch the gate');

  const imported = DnD.importSave(DnD.exportSave(game));
  assert.equal(imported.plans.mira.next, 'Wait for dawn');
});

test('state: new games carry session XP, claims, level-ups and quest rewards', () => {
  const game = sampleGame();
  assert.deepEqual(JSON.parse(JSON.stringify(game.state.session.xpAwarded)), {});
  assert.equal(game.state.session.planId, '');
  assert.deepEqual(Array.from(game.xpAwards), []);
  assert.deepEqual(Array.from(game.levelUps), []);
  assert.deepEqual(JSON.parse(JSON.stringify(game.sessionEventClaims)), {});
  assert.deepEqual(JSON.parse(JSON.stringify(game.questXpClaims)), {});
  const res = DnD.executeTool(game, 'quest', {
    action: 'add',
    title: 'Find Tam',
    objective: 'Search the toll house',
    xp: 150,
    xpScope: 'party',
    sessions: ['s1', 's2']
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const quest = game.state.quests.find((entry) => entry.id === 'find-tam');
  assert.equal(quest.xp, 150);
  assert.equal(quest.xpScope, 'party');
  assert.deepEqual(Array.from(quest.sessions), ['s1', 's2']);
});

test('quests: merge preserves xp, xpScope and sessions', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'xp-job', title: 'XP Job', stages: 'A',
    xp: 150, xpScope: 'party', sessions: ['s1']
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  const mainQuest = game.state.quests.find((quest) => quest.id === 'xp-job');
  const branch = game.state.quests.find((quest) => quest.threadId === side.id && quest.rootId === 'xp-job');
  assert.ok(branch, 'split should fork the shared quest');
  branch.xp = 100;
  branch.sessions = ['s2'];
  branch.xpScope = 'ids';
  const res = DnD.executeTool(game, 'thread', {
    action: 'merge', from_thread_id: side.id, into_thread_id: main.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.quests.some((quest) => quest.id === branch.id), false);
  assert.equal(mainQuest.xp, 150);
  assert.equal(mainQuest.xpScope, 'party');
  assert.deepEqual(Array.from(mainQuest.sessions), ['s1', 's2']);
  assert.ok(mainQuest.mergeConflicts.some((conflict) => conflict.stage === '任务奖励'));
});
