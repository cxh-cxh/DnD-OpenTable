import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';

const { DnD } = loadCore();
const { threadGame } = createFixtures(DnD);

test('usage: accumulates DM, world DM and AI player tokens by role', () => {
  const game = threadGame();
  DnD.addApiUsage(game, 'dm', {
    prompt_tokens: 100,
    completion_tokens: 20,
    total_tokens: 120,
    prompt_tokens_details: { cached_tokens: 30 }
  });
  DnD.addApiUsage(game, 'dm', { prompt_tokens: 40, completion_tokens: 5 });
  DnD.addApiUsage(game, 'player', { input_tokens: 50, output_tokens: 10 });
  DnD.addApiUsage(game, 'worldDm', { promptTokens: 7, completionTokens: 3, totalTokens: 10 });
  DnD.addApiUsage(game, 'player', null);
  DnD.addApiUsage(game, 'player', { prompt_tokens: 0, completion_tokens: 0 });

  assert.equal(game.usage.dm.calls, 2);
  assert.equal(game.usage.dm.promptTokens, 140);
  assert.equal(game.usage.dm.completionTokens, 25);
  assert.equal(game.usage.dm.totalTokens, 165);
  assert.equal(game.usage.dm.cachedPromptTokens, 30);
  assert.equal(game.usage.player.calls, 1);
  assert.equal(game.usage.player.promptTokens, 50);
  assert.equal(game.usage.player.completionTokens, 10);
  assert.equal(game.usage.player.totalTokens, 60);
  assert.equal(game.usage.worldDm.totalTokens, 10);

  const again = DnD.ensureGame(game);
  assert.equal(again.usage.dm.totalTokens, 165);
  assert.equal(again.usage.player.totalTokens, 60);
});
