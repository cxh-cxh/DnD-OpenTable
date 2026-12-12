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

const { sampleGame, at } = createFixtures(DnD);

test('world: normal world turns cannot advance the table clock', () => {
  const game = sampleGame();
  let res = DnD.executeWorldTool(game, 'advance_time', { advance_minutes: 60, reason: 'world turn' }, { content: CONTENT, worldTurn: true });
  assert.equal(res.ok, false);
  assert.match(res.result, /not allowed in a normal world turn/);
  res = DnD.executeWorldTool(game, 'advance_time', { advance_minutes: 60, reason: 'time skip' }, { content: CONTENT, worldTurn: true, timeSkip: true });
  assert.equal(res.ok, true);
});

test('world: numeric clock normalizes legacy time-of-day and ticks forward', () => {
  const legacy = DnD.ensureCampaign({ world: { timeOfDay: 'dusk' }, campaign: {}, session: {} });
  assert.equal(legacy.world.day, 1);
  assert.equal(legacy.world.minute, 1080);
  assert.equal(DnD.formatWorldClock(legacy.world), '18:00 黄昏');

  const game = sampleGame();
  assert.equal(game.state.world.day, 1);
  assert.equal(game.state.world.minute, 480);
  assert.equal(game.state.world.timeOfDay, 'morning');

  let res = DnD.executeTool(game, 'tick', { advance_minutes: 90, reason: 'search', summary: '搜索房间' }, { content: CONTENT, settings: { worldTurnEveryBeats: 4 } });
  assert.equal(res.ok, true);
  assert.equal(game.state.world.minute, 570);
  assert.equal(game.state.world.timeOfDay, 'morning');
  assert.equal(game.state.world.beat, 1);
  assert.equal(res.worldTurnDue, false);
  assert.equal(game.worldLog.at(-1).kind, 'tick');
  assert.match(game.worldLog.at(-1).summary, /搜索房间/);

  for (let i = 0; i < 3; i++) {
    res = DnD.executeTool(game, 'tick', { advance_minutes: 15, reason: 'wait' }, { content: CONTENT, settings: { worldTurnEveryBeats: 4 } });
  }
  assert.equal(game.state.world.beat, 4);
  assert.equal(game.worldTurnDue.due, true);
  assert.equal(res.deferred.type, 'tick');
  assert.match(res.deferred.reason, /beat/);
});

test('world: long ticks are rejected and short ticks cannot move backwards', () => {
  const game = sampleGame();
  let res = DnD.executeTool(game, 'tick', { advance_minutes: 1440, reason: 'skip a day' }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /request_time_skip/);

  res = DnD.executeTool(game, 'tick', { to_day: 1, to_minute: 470, reason: 'backwards' }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /backwards/);
  assert.equal(game.state.world.minute, 480);
});

test('world: long time skip goes through a deferred DM2 request and can be approved', () => {
  const game = sampleGame();
  const res = DnD.executeTool(game, 'request_time_skip', {
    to_day: 4,
    to_minute: 480,
    reason: '休整三周',
    activities: [{ character_id: 'kael', activity: '训练' }],
    conditions: ['需要补给']
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(res.deferred.type, 'time_skip');
  assert.equal(game.state.world.day, 1, 'requesting a skip must not advance the clock');
  const record = game.timeSkips.at(-1);
  assert.equal(record.status, 'pending');
  assert.equal(record.activities[0].characterId, 'kael');
  assert.equal(record.activities[0].activity, '训练');

  const settled = DnD.executeWorldTool(game, 'time_skip_result', {
    time_skip_id: record.id,
    status: 'approved',
    actual_day: 4,
    actual_minute: 480,
    in_world_date: '6th of Frost, 1147',
    summary: '三周后，队伍从训练中回来。'
  }, { content: CONTENT });
  assert.equal(settled.ok, true);
  assert.equal(game.state.world.day, 4);
  assert.equal(game.state.world.minute, 480);
  assert.equal(game.state.world.inWorldDate, '6th of Frost, 1147');
  assert.equal(record.status, 'approved');
  assert.equal(record.actualTo.day, 4);
  assert.equal(game.worldLog.at(-1).kind, 'time-skip');
});

test('world: time skip and world advance keep the main thread clock aligned', () => {
  const game = sampleGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');

  let res = DnD.executeWorldTool(game, 'advance_time', { advance_minutes: 60, reason: '世界回合' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(DnD.diffWorldClock(main.clock, game.state.world), 0, 'advance_time must carry the main line forward too');

  DnD.executeTool(game, 'request_time_skip', { to_day: 4, to_minute: 480, reason: '休整三周' }, { content: CONTENT });
  const record = game.timeSkips.at(-1);
  res = DnD.executeWorldTool(game, 'time_skip_result', {
    time_skip_id: record.id,
    status: 'approved',
    actual_day: 4,
    actual_minute: 480,
    summary: '三周后，队伍从训练中回来。'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(DnD.diffWorldClock(main.clock, game.state.world), 0, 'time_skip_result must carry the main line forward too');

  res = DnD.executeTool(game, 'tick', { advance_minutes: 10, reason: '回到路上' }, { content: CONTENT });
  assert.equal(res.ok, true, 'the first tick after a long skip must not collide with the world clock');
  assert.equal(DnD.diffWorldClock(main.clock, game.state.world), 0);
});

test('world: a stale main thread clock heals before the next tick', () => {
  const game = sampleGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  // Simulate an older save where the world advanced without the table clock.
  game.state.world.day = 2;
  game.state.world.minute = 480;

  const res = DnD.executeTool(game, 'tick', { advance_minutes: 10, reason: '重新上路' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(main.clock.day, 2);
  assert.equal(main.clock.minute, 490);
  assert.equal(game.state.world.day, 2);
  assert.equal(game.state.world.minute, 490);
});

test('world: time skip can be modified, interrupted or rejected without corrupting the clock', () => {
  const game = sampleGame();
  DnD.executeTool(game, 'request_time_skip', { to_day: 10, to_minute: 480, reason: '远行' }, { content: CONTENT });
  const first = game.timeSkips.at(-1);
  let res = DnD.executeWorldTool(game, 'time_skip_result', {
    time_skip_id: first.id,
    status: 'modified',
    actual_day: 3,
    actual_minute: 600,
    interrupted_day: 3,
    interrupted_minute: 600,
    summary: '第三天清晨，信使拦住了队伍。'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.world.day, 3);
  assert.equal(game.state.world.minute, 600);
  assert.equal(first.status, 'modified');
  assert.equal(first.interruptedAt.minute, 600);

  DnD.executeTool(game, 'request_time_skip', { to_day: 20, to_minute: 480, reason: '再等一段时间' }, { content: CONTENT });
  const second = game.timeSkips.at(-1);
  res = DnD.executeWorldTool(game, 'time_skip_result', {
    time_skip_id: second.id,
    status: 'rejected',
    summary: '围城期间无法安稳休整。'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(second.status, 'rejected');
  assert.equal(game.state.world.day, 3, 'rejected skip must not advance time');
});

test('world: secret log entries stay out of the player-visible session log', () => {
  const game = sampleGame();
  const res = DnD.executeTool(game, 'log_event', { text: 'The mayor is the cult leader.', secret: true }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /secret/);
  assert.equal(game.worldLog.some((entry) => entry.secret && /mayor/.test(entry.summary)), true);
  assert.doesNotMatch(game.sessions[0].content, /mayor/);
});

test('world: DM2 tools update weather, events, briefs, NPC agendas and flags', () => {
  const game = sampleGame();
  game.state.world.region = 'Test Marches';
  game.state.npcs.push({ id: 'jim', name: 'Jim', attitude: 'neutral', location: 'Inn', inScene: true });

  let res = DnD.executeWorldTool(game, 'npc_update', { id: 'jim', location: 'North Alley' }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /inScene/);

  res = DnD.executeWorldTool(game, 'npc_update', { id: 'jim', agenda: 'flee north before dawn' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(game.state.npcs[0].agenda, /flee/);

  res = DnD.executeWorldTool(game, 'set_weather', { weather: 'rain', note: '雨从北边压过来。' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.world.weather, 'rain');

  res = DnD.executeWorldTool(game, 'world_event', { text: '北门在午夜关闭。', scope: 'region', region: 'Test Marches', importance: 3 }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(DnD.activeWorldEvents(game, { limit: 5 }).length, 1);

  res = DnD.executeWorldTool(game, 'world_brief', { text: '雨会持续到明天；北门午夜关闭。' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(game.worldBrief.text, /北门/);

  res = DnD.executeWorldTool(game, 'flag_update', { key: 'northGateClosed', value: true }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.flags.northGateClosed, true);

  res = DnD.executeWorldTool(game, 'clock_update', { name: 'siege', value: 2, max: 6, label: '围城' }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /cannot create a new clock/);

  res = DnD.executeTool(game, 'clock', { action: 'set', name: 'siege', value: 1, max: 6, label: '围城' }, { content: CONTENT });
  assert.equal(res.ok, true);
  res = DnD.executeWorldTool(game, 'clock_update', { name: 'siege', value: 2, max: 6, label: '围城' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.clocks.siege.value, 2);
  assert.equal(game.state.clocks.siege.max, 6);

  const before = game.state.world.minute;
  res = DnD.executeWorldTool(game, 'advance_time', { advance_minutes: 60, reason: '世界回合' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.world.minute, before + 60);
});

test('world: a world turn can write at most two events', () => {
  const game = sampleGame();
  const budget = { events: 0 };
  let res = DnD.executeWorldTool(game, 'world_event', { text: 'one', scope: 'global' }, { content: CONTENT, worldTurn: true, worldTurnBudget: budget });
  assert.equal(res.ok, true);
  res = DnD.executeWorldTool(game, 'world_event', { text: 'two', scope: 'global' }, { content: CONTENT, worldTurn: true, worldTurnBudget: budget });
  assert.equal(res.ok, true);
  res = DnD.executeWorldTool(game, 'world_event', { text: 'three', scope: 'global' }, { content: CONTENT, worldTurn: true, worldTurnBudget: budget });
  assert.equal(res.ok, false);
  assert.match(res.result, /最多/);
  assert.equal(game.worldEvents.length, 2);
});

test('world: clock_update cannot move or delete an existing clock', () => {
  const game = sampleGame();
  let res = DnD.executeTool(game, 'clock', {
    action: 'set',
    name: 'siege',
    value: 1,
    max: 20,
    label: '围城',
    thread_id: 'global'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.clocks.siege.threadId, '');

  res = DnD.executeWorldTool(game, 'clock_update', {
    name: 'siege',
    value: 2,
    thread_id: 'main'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.clocks.siege.value, 2);
  assert.equal(game.state.clocks.siege.threadId, '', 'DM2 must not bind a global clock to a line');
  const clockLog = (game.worldLog || []).slice(-1)[0];
  assert.equal(clockLog.kind, 'clock');
  assert.match(clockLog.summary, /siege: 1→2/);

  res = DnD.executeWorldTool(game, 'clock_update', {
    name: 'siege',
    action: 'delete',
    value: 2
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.ok(game.state.clocks.siege, 'DM2 must not delete a clock');
  assert.equal(game.state.clocks.siege.value, 2);
});

test('world: DM2 prompt carries the scenario world-layer rules', () => {
  const game = sampleGame();
  const content = {
    files: {
      ...CONTENT.files,
      'dm/screen.md': '# DM Screen\n## 时钟\nSIEGE_CLOCK_RULES\n单次桥头冲突不推进 siege。'
    }
  };
  const prompt = DnD.buildWorldDMSystemPrompt({ game, content, settings: {} });
  assert.match(prompt, /剧本世界层规则/);
  assert.match(prompt, /SIEGE_CLOCK_RULES/);
  assert.match(prompt, /单次桥头冲突/);
});

test('world: prompts carry clock, brief and events for DM1, and only world data for DM2', () => {
  const game = sampleGame();
  DnD.appendWorldEvent(game, { text: '远处传来钟声。', scope: 'global', importance: 2 });
  DnD.setWorldBrief(game, '天气转阴，北门多了守卫。');

  const dmPrompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: { contextMode: 'standard' } });
  assert.match(dmPrompt, /世界时钟/);
  assert.match(dmPrompt, /天气转阴/);
  assert.match(dmPrompt, /远处传来钟声/);
  assert.match(dmPrompt, /request_time_skip/);
  assert.match(dmPrompt, /tick/);

  const worldPrompt = DnD.buildWorldDMSystemPrompt({ game, content: CONTENT, settings: {} });
  assert.match(worldPrompt, /世界引擎（DM2）/);
  assert.match(worldPrompt, /world_brief/);
  assert.match(worldPrompt, /当前世界状态/);
  assert.doesNotMatch(worldPrompt, /SAY:/);
  assert.doesNotMatch(worldPrompt, /<\/memory_json>/);
});

test('world: DM1 cannot write the master clock or weather; DM2 tool set is isolated', () => {
  const game = sampleGame();
  let res = DnD.executeTool(game, 'set_state', { path: 'world.minute', value: 600 }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /maintained by tick/);

  res = DnD.executeTool(game, 'set_state', { path: 'world.weather', value: 'storm' }, { content: CONTENT });
  assert.equal(res.ok, false);

  res = DnD.executeTool(game, 'set_state', { path: 'world', value: { day: 99, minute: 0 } }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.equal(game.state.world.day, 1);

  const names = DnD.WORLD_TOOLS.map((t) => t.function.name);
  assert.ok(names.includes('time_skip_result'));
  assert.ok(names.includes('world_event'));
  assert.equal(names.includes('round'), false);
  assert.equal(names.includes('character'), false);
  assert.equal(names.includes('inventory'), false);
  assert.equal(names.includes('show_handout'), false);
});

test('world: backup and restore include clocks, logs, events, briefs and skips', () => {
  const game = sampleGame();
  DnD.executeTool(game, 'tick', { advance_minutes: 30, reason: 'wait' }, { content: CONTENT });
  DnD.executeWorldTool(game, 'world_event', { text: 'A bell rings.', scope: 'global' }, { content: CONTENT });
  DnD.executeWorldTool(game, 'world_brief', { text: 'A bell rings in the distance.' }, { content: CONTENT });
  const b = DnD.backupGame(game, 'world checkpoint');

  game.state.world.minute = 900;
  game.worldLog = [];
  game.worldEvents = [];
  game.worldBrief = null;
  DnD.restoreBackup(game, b.id);

  assert.equal(game.state.world.minute, 510);
  assert.ok(game.worldLog.length >= 1);
  assert.ok(game.worldEvents.length >= 1);
  assert.match(game.worldBrief.text, /bell/);
  assert.ok(Array.isArray(game.timeSkips));
});

test('world: validateWorldState rejects backwards clocks and bad ranges', () => {
  const game = sampleGame();
  const before = DnD.worldClockSnapshot(game.state.world);
  game.state.world.minute = 600;
  assert.equal(DnD.validateWorldState(game, { beforeClock: before }).length, 0);
  game.state.world.minute = 470;
  assert.ok(DnD.validateWorldState(game, { beforeClock: before }).some((p) => /backwards/.test(p)));
  game.state.world.minute = 2000;
  assert.ok(DnD.validateWorldState(game).some((p) => /0-1439/.test(p)));
});
