import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELUP_APP = fs.readFileSync(path.join(ROOT, 'web', 'js', 'app', '84-levelup.js'), 'utf8');

function loadLevelUpApp(game, expert) {
  const { DnD, context } = loadCore();
  DnD.API = { friendlyError: (error) => String(error?.message || error) };
  context.APP = { game, pendingLevelUp: null };
  context.renderLive = () => {};
  context.saveGameNow = async () => {};
  context.toast = () => {};
  context.resolveLevelUpEntryWithExpert = expert;
  vm.runInContext(LEVELUP_APP, context, { filename: '84-levelup.js' });
  return context;
}

test('level-up AI fallback: a non-subclass choice stays pending when the expert fails', async () => {
  const { DnD } = loadCore();
  const ch = DnD.newCharacter('kael', { name: 'Kael', class: 'Fighter', level: 1 });
  ch.xp = 300;
  ch.progression = DnD.normalizeProgression({
    2: {
      hp: 7,
      choices: [{ id: 'fighting-style', label: 'Fighting style', options: ['Defense', 'Dueling'], default: 'Defense' }]
    }
  });
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Fallback' }),
    characters: [ch],
    players: { kael: { controller: 'ai', enabled: true, api: null } }
  });
  const created = DnD.levelUpCharacter(game, 'kael');
  assert.equal(created.applied, false);
  assert.equal(created.levelUp.status, 'pending');

  const context = loadLevelUpApp(game, async () => {
    throw new Error('expert offline');
  });
  const results = await context.runLevelUpRequests([{ levelUpId: created.levelUp.id }], undefined);

  assert.equal(results[0].status, 'pending');
  assert.equal(created.levelUp.status, 'pending');
  assert.equal(game.characters.kael.level, 1);
  assert.equal(created.levelUp.choices.length, 1);
  const note = game.chat.find((message) => message.role === 'system' && /需要角色专家或玩家确认/.test(message.text));
  assert.ok(note, 'a clear pending note is posted');
  assert.doesNotMatch(game.chat.map((message) => message.text).join('\n'), /已按默认选择结算/);
});

test('level-up AI fallback: a subclass-only choice resolves its default without the expert', async () => {
  const { DnD } = loadCore();
  const ch = DnD.newCharacter('kael', { name: 'Kael', class: 'Fighter', level: 1 });
  ch.xp = 300;
  ch.progression = DnD.normalizeProgression({
    2: {
      hp: 7,
      choices: [{ id: 'subclass', label: 'Subclass', options: ['Champion', 'Battle Master'], default: 'Champion' }]
    }
  });
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Fallback' }),
    characters: [ch],
    players: { kael: { controller: 'ai', enabled: true, api: null } }
  });
  const created = DnD.levelUpCharacter(game, 'kael');
  let expertCalls = 0;
  const context = loadLevelUpApp(game, async () => {
    expertCalls += 1;
    throw new Error('should not be called');
  });
  const results = await context.runLevelUpRequests([{ levelUpId: created.levelUp.id }], undefined);

  assert.equal(results[0].status, 'applied');
  assert.equal(expertCalls, 0);
  assert.equal(game.characters.kael.level, 2);
  assert.equal(game.characters.kael.subclass, 'Champion');
});

test('level-up deferred message names choices and the confirmation owner', () => {
  const { DnD } = loadCore();
  const ch = DnD.newCharacter('kael', { name: 'Kael', class: 'Fighter', level: 3 });
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Deferred' }),
    characters: [ch],
    players: { kael: { controller: 'ai', enabled: true, api: null } }
  });
  const context = loadLevelUpApp(game, async () => {});

  const fixed = context.levelUpDeferredMessage('Kael 升到 4 级（待确认）', {
    characterId: 'kael',
    choices: []
  }, 'human');
  assert.match(fixed, /无需选择/);
  assert.match(fixed, /等待玩家确认/);

  const choice = context.levelUpDeferredMessage('Kael 升到 4 级（待确认）', {
    characterId: 'kael',
    choices: [{
      id: 'asi',
      label: '属性提升（ASI）',
      options: ['+2 STR', '+2 CON'],
      default: '+2 STR'
    }]
  }, 'ai');
  assert.match(choice, /需要选择：属性提升（ASI）\s*—\s*\+2 STR \/ \+2 CON，默认 \+2 STR/);
  assert.match(choice, /等待角色专家处理/);

  const fallback = context.levelUpDeferredMessage('Kael 升到 4 级（待确认）', {
    characterId: 'kael',
    entry: {
      choices: [{
        id: 'subclass',
        label: '选择子职',
        options: ['Champion', 'Battle Master'],
        default: 'Champion'
      }]
    }
  }, 'dm');
  assert.match(fallback, /需要选择：选择子职/);
  assert.match(fallback, /等待系统处理/);

  const humanChoice = context.levelUpDeferredMessage('Kael 升到 4 级（待确认）', {
    characterId: 'kael',
    choices: [{
      id: 'asi',
      label: '属性提升（ASI）',
      options: ['+2 STR', '+2 CON'],
      default: '+2 STR'
    }]
  }, 'human');
  assert.match(humanChoice, /等待玩家确认/);
});
