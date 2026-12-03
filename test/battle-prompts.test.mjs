import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './helpers/core-harness.mjs';
import { createFixtures } from './helpers/fixtures.mjs';

const { DnD } = loadCore();
const { threadGame } = createFixtures(DnD);
const CONTENT = { files: {} };

function battleGame() {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.npcs.push({
    id: 'goblin', name: 'Goblin', hp: { current: 7, max: 7 }, ac: 13,
    inScene: true, threadId: main.id, conditions: []
  });
  DnD.executeTool(game, 'round', {
    action: 'open', mode: 'battle', scene: 'Goblins rush the road.',
    order: [
      { kind: 'character', id: 'kael', side: 'party' },
      { kind: 'npc', id: 'goblin', side: 'enemy' },
      { kind: 'character', id: 'mira', side: 'party' }
    ]
  }, { threadId: main.id, settings: {}, content: CONTENT });
  return { game, main };
}

test('battle: round summary lists order, current actor and status', () => {
  const { game } = battleGame();
  const summary = DnD.roundSummary(game, 'main');
  assert.match(summary, /battle/i);
  assert.match(summary, /当前行动者：.*Kael/i);
  assert.match(summary, /Goblin/);
  assert.match(summary, /active/i);
});

test('battle: DM prompt contains battle rules and current order', () => {
  const { game } = battleGame();
  const prompt = DnD.buildDMSystemPrompt({
    game, content: CONTENT, settings: {}, textMode: false
  });
  assert.match(prompt, /battle/i);
  assert.match(prompt, /round next/);
  assert.match(prompt, /文字不能结束战斗回合/);
  assert.match(prompt, /current actor/i);
  assert.match(prompt, /Goblin/);
  assert.doesNotMatch(prompt, /系统会在全员确认后叫你审查/);
  assert.match(prompt, /等待.*宣言/);
});

test('battle: table talk can use ask_players without breaking turn order', () => {
  const { game } = battleGame();
  const prompt = DnD.buildDMSystemPrompt({
    game, content: CONTENT, settings: {}, textMode: false
  });
  assert.match(prompt, /桌边交谈不受轮次限制/);
  assert.match(prompt, /ask_players/);
  assert.match(prompt, /没有轮到行动的角色不能行动/);
});

test('battle: summary reports phase, notes and the end hint', () => {
  const { game } = battleGame();
  // Resolve Kael's turn, then the goblin's, leaving Mira active.
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Kael swings at the goblin.' });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'character:kael' }, { threadId: 'main', settings: {} });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'npc:goblin', note: 'Goblin throws a spear.' }, { threadId: 'main', settings: {} });
  const summary = DnD.roundSummary(game, 'main');
  assert.match(summary, /Kael swings at the goblin\./);
  assert.match(summary, /Goblin throws a spear\./);
  assert.match(summary, /turnPhase|declaring/);

  // No usable enemy remains: the hint tells the DM the fight can end.
  const goblin = game.state.npcs.find((npc) => npc.id === 'goblin');
  goblin.status = 'fled';
  const hintSummary = DnD.roundSummary(game, 'main');
  assert.match(hintSummary, /no usable enemy actors/);
});

test('battle: AI prompt shows the order, current actor and table talk without NPC HP', () => {
  const { game, main } = battleGame();
  game.state.npcs.find((npc) => npc.id === 'goblin').hp.current = 3;
  const user = DnD.buildPlayerUserMessage({
    game,
    char: game.characters.mira,
    characterId: 'mira',
    threadId: main.id,
    scene: 'The goblin snarls.',
    ask: { mode: 'battle', tableTalk: 'Kael: 先打倒拿矛的那个。' }
  });
  assert.match(user, /战斗轮/);
  assert.match(user, /Goblin/);
  assert.match(user, /当前行动者/);
  assert.match(user, /先打倒拿矛的那个/);
  assert.doesNotMatch(user, /HP 3\/7|3\/7/);
});

test('battle: AI prompt marks the character as the current actor on its turn', () => {
  const { game, main } = battleGame();
  DnD.roundDeclare(game, main.id, 'kael', { action: 'Kael swings.' });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'character:kael' }, { threadId: main.id, settings: {} });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'npc:goblin', note: 'Goblin lunges.' }, { threadId: main.id, settings: {} });
  const user = DnD.buildPlayerUserMessage({
    game,
    char: game.characters.mira,
    characterId: 'mira',
    threadId: main.id,
    scene: 'Steel rings.'
  });
  assert.match(user, /当前行动者：Mira/);
  assert.match(user, /现在轮到你行动/);
  assert.doesNotMatch(user, /还没有轮到你/);
});

test('battle: a non-current AI prompt never tells the character to act', () => {
  const { game, main } = battleGame();
  const user = DnD.buildPlayerUserMessage({
    game,
    char: game.characters.mira,
    characterId: 'mira',
    threadId: main.id,
    scene: 'The goblin snarls.'
  });
  assert.match(user, /当前行动者：Kael/);
  assert.match(user, /还没有轮到你/);
  assert.doesNotMatch(user, /现在轮到你/);
});

test('battle: review and talk asks keep battle context without a turn instruction', () => {
  const { game, main } = battleGame();
  const base = {
    game,
    char: game.characters.mira,
    characterId: 'mira',
    threadId: main.id,
    scene: 'Steel rings.'
  };
  const review = DnD.buildPlayerUserMessage({
    ...base,
    ask: { mode: 'review', question: 'Kael moved through your line.', originalAction: 'Mira holds.' }
  });
  assert.match(review, /## 战斗轮/);
  assert.match(review, /当前行动者：Kael/);
  assert.match(review, /Goblin/);
  assert.doesNotMatch(review, /现在轮到你/);
  assert.doesNotMatch(review, /还没有轮到你/);
  assert.match(review, /你可以调整 ACTION/);

  const talk = DnD.buildPlayerUserMessage({
    ...base,
    ask: { mode: 'talk', question: 'Kael asks you to fall back.' }
  });
  assert.match(talk, /## 战斗轮/);
  assert.match(talk, /当前行动者：Kael/);
  assert.doesNotMatch(talk, /现在轮到你/);
  assert.doesNotMatch(talk, /还没有轮到你/);
  assert.match(talk, /ACTION: <新的本轮行动/);
});

test('battle: AI system prompt keeps the no-tools rule and marks table talk advisory', () => {
  const { game } = battleGame();
  const prompt = DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters.mira,
    content: CONTENT,
    characterId: 'mira',
    threadId: 'main'
  });
  assert.match(prompt, /MOVE\/ACTION\/BONUS\/INTENT/);
  assert.match(prompt, /桌边交谈只是参考/);
  assert.match(prompt, /不要使用任何工具/);
});

test('battle: AI INTENT appears for the current AI actor', () => {
  const { game } = battleGame();
  DnD.roundDeclare(game, 'main', 'kael', { action: 'Attack.' });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'character:kael' }, { threadId: 'main', settings: {} });
  DnD.executeTool(game, 'round', { action: 'next', actor: 'npc:goblin', note: 'Goblin attacks.' }, { threadId: 'main', settings: {} });
  DnD.roundDeclare(game, 'main', 'mira', { action: 'Mira casts a bolt.', intent: 'Keep the goblin pinned.' });
  assert.match(DnD.roundSummary(game, 'main'), /INTENT: Keep the goblin pinned\./);
});
