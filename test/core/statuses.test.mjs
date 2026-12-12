import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';

const { DnD } = loadCore();
const { threadGame } = createFixtures(DnD);

const CONTENT = { files: { 'dm/screen.md': '# DM Screen\nSCREEN' } };

test('statuses: add/list/remove arbitrary character statuses', () => {
  const game = threadGame();
  let res = DnD.executeTool(game, 'character', {
    action: 'status',
    status_action: 'add',
    id: 'kael',
    status_name: 'Bless',
    status_description: '攻击与豁免 +1d4',
    status_minutes: 10,
    status_source: 'spell:bless'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const ch = game.characters.kael;
  assert.ok(ch.combat.conditions.includes('Bless'));
  assert.equal(ch.combat.statusDetails.Bless.description, '攻击与豁免 +1d4');
  assert.equal(ch.combat.statusDetails.Bless.source, 'spell:bless');
  assert.equal(ch.combat.statusDetails.Bless.expiresAt.minute, 490);
  assert.ok(game.chat.some((m) => m.role === 'system' && /状态获得/.test(m.text) && /Bless/.test(m.text)));

  res = DnD.executeTool(game, 'character', {
    action: 'status', status_action: 'list', id: 'kael'
  }, { content: CONTENT });
  assert.match(res.result, /Bless — 攻击与豁免 \+1d4/);

  res = DnD.executeTool(game, 'character', {
    action: 'status', status_action: 'remove', id: 'kael', status_name: 'Bless'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(ch.combat.conditions.includes('Bless'), false);
  assert.equal(ch.combat.statusDetails.Bless, undefined);
});

test('statuses: timed statuses expire on explore tick and are announced', () => {
  const game = threadGame();
  DnD.executeTool(game, 'character', {
    action: 'status',
    status_action: 'add',
    id: 'kael',
    status_name: '中毒',
    status_description: '每回合结束 DC 11 CON 豁免',
    status_minutes: 5
  }, { content: CONTENT });

  const res = DnD.executeTool(game, 'tick', {
    advance_minutes: 5,
    reason: '等待毒性过去'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.combat.conditions.includes('中毒'), false);
  assert.equal(game.characters.kael.combat.statusDetails['中毒'], undefined);
  assert.ok(res.expiredStatuses.some((entry) => entry.name === '中毒'));
  assert.ok(game.chat.some((m) => m.role === 'system' && /状态结束/.test(m.text) && /中毒/.test(m.text)));
});

test('statuses: a timed status survives a tick shorter than its remaining duration', () => {
  const game = threadGame();
  DnD.executeTool(game, 'character', {
    action: 'status',
    status_action: 'add',
    id: 'kael',
    status_name: 'Mage Armor',
    status_description: 'AC 16；持续 8 小时',
    status_minutes: 480
  }, { content: CONTENT });

  DnD.executeTool(game, 'tick', {
    advance_minutes: 5,
    reason: 'round resolve'
  }, { content: CONTENT });

  assert.ok(game.characters.kael.combat.conditions.includes('Mage Armor'));
  assert.equal(game.characters.kael.combat.statusDetails['Mage Armor'].expiresAt.minute, 960);
  assert.equal(
    game.chat.some((m) => m.role === 'system' && /状态结束/.test(m.text) && /Mage Armor/.test(m.text)),
    false
  );
});

test('statuses: re-adding without a duration clears a stale expiry', () => {
  const game = threadGame();
  const ch = game.characters.kael;
  ch.combat.conditions = ['湿透受寒'];
  ch.combat.statusDetails = {
    '湿透受寒': {
      description: '衣裤全湿',
      source: 'dm',
      startedAt: { day: 1, minute: 480 },
      expiresAt: { day: 1, minute: 480 }
    }
  };

  const res = DnD.executeTool(game, 'character', {
    action: 'status',
    status_action: 'add',
    id: 'kael',
    status_name: '湿透受寒',
    status_description: '衣裤全湿，夜雾里发冷'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(ch.combat.statusDetails['湿透受寒'].expiresAt, null);
  assert.match(res.result, /直到手动移除/);
  assert.ok(game.chat.some((m) => m.role === 'system' && /状态更新/.test(m.text) && /湿透受寒/.test(m.text)));

  DnD.executeTool(game, 'tick', { advance_minutes: 120, reason: '夜雾里继续走' }, { content: CONTENT });
  assert.ok(ch.combat.conditions.includes('湿透受寒'));
});

test('statuses: indefinite statuses stay until removed', () => {
  const game = threadGame();
  DnD.executeTool(game, 'character', {
    action: 'status',
    status_action: 'add',
    id: 'kael',
    status_name: 'Poisoned',
    status_description: '直到解毒'
  }, { content: CONTENT });
  DnD.executeTool(game, 'tick', { advance_minutes: 120, reason: '时间过去' }, { content: CONTENT });
  assert.ok(game.characters.kael.combat.conditions.includes('Poisoned'));
  assert.equal(game.characters.kael.combat.statusDetails.Poisoned.description, '直到解毒');
});

test('statuses: DM prompt shows status name and short description', () => {
  const game = threadGame();
  DnD.executeTool(game, 'character', {
    action: 'status',
    status_action: 'add',
    id: 'kael',
    status_name: 'Poisoned',
    status_description: '每回合结束 DC 11 CON 豁免'
  }, { content: CONTENT });
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: {} });
  assert.match(prompt, /Poisoned — 每回合结束 DC 11 CON 豁免/);
});
