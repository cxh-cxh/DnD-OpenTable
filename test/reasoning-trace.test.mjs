import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';
import { createFixtures } from './helpers/fixtures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TURN_APP = fs.readFileSync(path.join(ROOT, 'web', 'js', 'app', '30-turn.js'), 'utf8');

function loadTurnApp(game, chat) {
  const { DnD, context } = loadCore();
  const profile = { providerId: 'mock', provider: 'mock', model: 'mock', maxTokens: 100, toolMode: 'text' };
  DnD.ApiConfig = { resolve: () => profile };
  DnD.API = { chat, estimateTokens: () => 0, friendlyError: (error) => String(error?.message || error) };
  context.APP = { game, settings: { assignments: { dm: {} } }, abort: null, busy: false, busyLabel: '' };
  context.window = {};
  context.document = { querySelector: () => null };
  context.location = { search: '' };
  context.$ = () => null;
  context.contentForGame = () => ({ files: {} });
  context.dmReady = () => true;
  context.openApiScreen = () => {};
  context.toast = () => {};
  context.setBusy = () => {};
  context.setBusyLabel = () => {};
  context.syncBusyUi = () => {};
  context.renderChat = () => {};
  context.renderLive = () => {};
  context.scheduleSave = () => {};
  context.saveGameNow = async () => {};
  context.flushItemIconQueue = () => {};
  context.runSideLineCycle = async () => {};
  context.playerViewThreadId = () => 'main';
  context.activeHumanId = () => 'kael';
  context.roundRuntime = () => ({ reviewing: false, pendingOpen: null, pendingReference: null, pendingConflict: null, editing: false });
  context.pushDmTurnResult = () => false;
  context.startRound = () => {};
  context.handleRoundReference = async () => {};
  context.handleRoundConflict = async () => {};
  vm.runInContext(TURN_APP, context, { filename: '30-turn.js' });
  return { DnD, context, game };
}

test('reasoning trace: DM1 records a table-talk reply', async () => {
  const { DnD } = loadCore();
  const { threadGame } = createFixtures(DnD);
  const game = threadGame();
  const { context } = loadTurnApp(game, async () => ({
    content: 'A short reply.',
    reasoning: [{ kind: 'reasoning_content', text: 'dm plan' }],
    finishReason: 'stop',
    toolCalls: [],
    usage: null
  }));

  await context.runDMTurn({ tableTalk: true });
  assert.equal(game.meta.reasoningTrace.length, 1);
  assert.equal(game.meta.reasoningTrace[0].actor, 'dm1');
  assert.equal(game.meta.reasoningTrace[0].calls[0].reasoning[0].text, 'dm plan');
});

test('reasoning trace: never enters prompts, digest, markdown or CLI export', () => {
  const { DnD } = loadCore();
  const { threadGame } = createFixtures(DnD);
  const game = threadGame();
  DnD.recordReasoningTrace(game, {
    actor: 'dm1',
    calls: [{ phase: 'main', reasoning: [{ kind: 'reasoning_content', text: 'SECRET_PLAN' }] }]
  });

  const history = DnD.buildDMHistory(game, { historyLimit: 20 }, { threadId: 'main' });
  assert.ok(!JSON.stringify(history).includes('SECRET_PLAN'));
  const digest = DnD.stateDigest(game.state, {
    currentOnly: false,
    threadId: 'main',
    waits: game.waits,
    pausedWaits: game.pausedWaits,
    journeys: game.journeys,
    lastWakes: game.lastWakes,
    characters: game.characters
  });
  assert.ok(!JSON.stringify(digest).includes('SECRET_PLAN'));
  assert.ok(!DnD.gameToMarkdown(game, {}).includes('SECRET_PLAN'));
  assert.ok(!JSON.stringify(DnD.exportForCli(game, {})).includes('SECRET_PLAN'));
  assert.equal(DnD.exportSave(game).game.meta.reasoningTrace, undefined);
});

test('reasoning trace: AI retry abort keeps the partial attempt', async () => {
  const { DnD } = loadCore();
  const { threadGame } = createFixtures(DnD);
  const game = threadGame();
  let calls = 0;
  const { context } = loadTurnApp(game, async () => {
    calls += 1;
    if (calls === 1) {
      return { content: '', reasoning: [{ kind: 'reasoning_content', text: 'first plan' }], usage: null };
    }
    throw new Error('network down');
  });

  await assert.rejects(
    () => context.callPlayerAgent('mira', 'scene', false, 'main', { mode: 'declare' }),
    /network down/
  );
  assert.equal(game.meta.reasoningTrace.length, 1);
  assert.equal(game.meta.reasoningTrace[0].actor, 'ai');
  assert.equal(game.meta.reasoningTrace[0].characterId, 'mira');
  assert.equal(game.meta.reasoningTrace[0].calls.length, 1);
  assert.equal(game.meta.reasoningTrace[0].calls[0].reasoning[0].text, 'first plan');
});
