import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';
import { createFixtures } from './helpers/fixtures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORLD_TURN_APP = fs.readFileSync(path.join(ROOT, 'web', 'js', 'app', '32-world-turn.js'), 'utf8');

function loadWorldTurnApp(game, chat) {
  const { DnD, context } = loadCore();
  const profile = { providerId: 'mock', provider: 'mock', model: 'mock', maxTokens: 200, toolMode: 'native' };
  DnD.ApiConfig = { resolve: () => profile };
  DnD.API = { chat, friendlyError: (error) => String(error?.message || error) };
  context.APP = {
    game,
    settings: { maxWorldToolIterations: 2, worldTurnEveryBeats: 4 },
    abort: null
  };
  context.contentForGame = () => ({ files: {} });
  context.worldDmBinding = () => profile;
  context.setBusyLabel = () => {};
  context.toast = () => {};
  context.scheduleSave = () => {};
  context.renderLive = () => {};
  vm.runInContext(WORLD_TURN_APP, context, { filename: '32-world-turn.js' });
  return { DnD, context, game };
}

function toolCall(name, args) {
  return {
    id: `call_${name}`,
    type: 'function',
    function: { name, arguments: JSON.stringify(args) }
  };
}

test('world turn: hitting the tool cap still commits a closing world brief', async () => {
  const { DnD } = loadCore();
  const { sampleGame } = createFixtures(DnD);
  const game = sampleGame();
  game.state.world.lastWorldTurnBeat = 0;
  game.state.world.beat = 4;
  const beforeLog = game.worldLog.length;
  const calls = [];

  const { context } = loadWorldTurnApp(game, async (profile, messages, options) => {
    calls.push({ messages: messages.map((m) => ({ role: m.role, content: m.content })), tools: options?.tools || null });
    if (calls.length === 1) {
      return { content: '', toolCalls: [toolCall('set_weather', { weather: 'rain' })], usage: null };
    }
    if (calls.length === 2) {
      return { content: '', toolCalls: [toolCall('set_weather', { weather: 'storm' })], usage: null };
    }
    return { content: '世界简报：风暴逼近石桥，北门提前关闭。', toolCalls: [], usage: null };
  });

  const result = await context.runWorldTurn({ reason: 'test cap' });

  assert.equal(result.ok, true);
  assert.equal(calls.length, 3);
  assert.ok(calls[2].tools === null, 'the closing call must not offer tools');
  assert.match(calls[2].messages.at(-1).content, /世界简报|world_brief/);
  const committed = context.APP.game;
  assert.equal(committed.state.world.weather, 'storm');
  assert.equal(committed.worldBrief?.text, '世界简报：风暴逼近石桥，北门提前关闭。');
  assert.ok(committed.worldLog.length > beforeLog);
  assert.match(committed.worldLog.at(-1).summary, /风暴逼近石桥/);
});

test('world turn: caps world_event writes at two per turn', async () => {
  const { DnD } = loadCore();
  const { sampleGame } = createFixtures(DnD);
  const game = sampleGame();
  game.state.world.lastWorldTurnBeat = 0;
  game.state.world.beat = 4;
  let calls = 0;

  const { context } = loadWorldTurnApp(game, async () => {
    calls++;
    if (calls === 1) {
      return {
        content: '',
        toolCalls: [
          toolCall('world_event', { text: 'one', scope: 'global' }),
          toolCall('world_event', { text: 'two', scope: 'global' }),
          toolCall('world_event', { text: 'three', scope: 'global' })
        ],
        usage: null
      };
    }
    return {
      content: '',
      toolCalls: [toolCall('world_brief', { text: '两个事件已经足够。' })],
      usage: null
    };
  });

  const result = await context.runWorldTurn({ reason: 'event budget' });

  assert.equal(result.ok, true);
  assert.equal(context.APP.game.worldEvents.length, 2);
});

test('world turn: a brief on the last tool round skips the closing call', async () => {
  const { DnD } = loadCore();
  const { sampleGame } = createFixtures(DnD);
  const game = sampleGame();
  game.state.world.lastWorldTurnBeat = 0;
  game.state.world.beat = 4;
  const calls = [];

  const { context } = loadWorldTurnApp(game, async (profile, messages, options) => {
    calls.push({ tools: options?.tools || null });
    if (calls.length === 1) {
      return { content: '', toolCalls: [toolCall('set_weather', { weather: 'rain' })], usage: null };
    }
    return {
      content: '',
      toolCalls: [toolCall('world_brief', { text: '雨停后北门重开。' })],
      usage: null
    };
  });

  const result = await context.runWorldTurn({ reason: 'test brief on cap' });

  assert.equal(result.ok, true);
  assert.equal(calls.length, 2);
  assert.ok(calls[1].tools !== null, 'the last tool round still offers the world tools');
  assert.equal(context.APP.game.worldBrief?.text, '雨停后北门重开。');
});

test('world turn: records DM2 reasoning on success', async () => {
  const { DnD } = loadCore();
  const { sampleGame } = createFixtures(DnD);
  const game = sampleGame();
  game.state.world.lastWorldTurnBeat = 0;
  game.state.world.beat = 4;
  const { context } = loadWorldTurnApp(game, async () => ({
    content: '世界简报：北门重开。',
    reasoning: [{ kind: 'reasoning_content', text: 'world plan' }],
    toolCalls: [],
    usage: null
  }));

  const result = await context.runWorldTurn({ reason: 'reasoning test' });

  assert.equal(result.ok, true);
  assert.equal(context.APP.game.meta.reasoningTrace.length, 1);
  assert.equal(context.APP.game.meta.reasoningTrace[0].actor, 'dm2');
  assert.equal(context.APP.game.meta.reasoningTrace[0].calls[0].reasoning[0].text, 'world plan');
});

test('world turn: records partial DM2 reasoning before a failure', async () => {
  const { DnD } = loadCore();
  const { sampleGame } = createFixtures(DnD);
  const game = sampleGame();
  game.state.world.lastWorldTurnBeat = 0;
  game.state.world.beat = 4;
  let calls = 0;
  const { context } = loadWorldTurnApp(game, async () => {
    calls += 1;
    if (calls === 1) {
      return {
        content: '',
        reasoning: [{ kind: 'reasoning_content', text: 'partial world plan' }],
        toolCalls: [toolCall('set_weather', { weather: 'rain' })],
        usage: null
      };
    }
    throw new Error('network down');
  });

  const result = await context.runWorldTurn({ reason: 'failure test' });

  assert.equal(result.ok, false);
  assert.equal(game.meta.reasoningTrace.length, 1);
  assert.equal(game.meta.reasoningTrace[0].actor, 'dm2');
  assert.equal(game.meta.reasoningTrace[0].calls[0].reasoning[0].text, 'partial world plan');
});

test('world turn: a post-commit failure does not record the same turn twice', async () => {
  const { DnD } = loadCore();
  const { sampleGame } = createFixtures(DnD);
  const game = sampleGame();
  game.state.world.lastWorldTurnBeat = 0;
  game.state.world.beat = 4;
  const { context } = loadWorldTurnApp(game, async () => ({
    content: '世界简报：北门重开。',
    reasoning: [{ kind: 'reasoning_content', text: 'world plan' }],
    toolCalls: [],
    usage: null
  }));
  context.renderLive = () => { throw new Error('render failed'); };

  await context.runWorldTurn({ reason: 'double record test' });

  assert.equal(context.APP.game.meta.reasoningTrace.length, 1);
});
