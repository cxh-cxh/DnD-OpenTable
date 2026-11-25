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

const { threadGame } = createFixtures(DnD);

test('dice: parses and rolls basic expressions with an injected RNG', () => {
  const r = DnD.rollDice('1d20+5', { reason: 'stealth', rng: () => 12 });
  assert.equal(r.expression, '1d20+5');
  assert.equal(r.results[0].total, 17);
  assert.equal(r.results[0].nat20, false);
});

test('dice: natural 20 and advantage', () => {
  const seq = [3, 20];
  const r = DnD.rollDice('1d20+3', { reason: 'attack', mode: 'advantage', rng: () => seq.shift() });
  assert.equal(r.mode, 'advantage');
  assert.equal(r.results[0].total, 23);
  assert.equal(r.results[0].nat20, true);
});

test('dice: outcomes are computed from DC and natural 20/1', () => {
  const success = DnD.rollDice('1d20+5', { reason: 'check DC 15', rng: () => 10 });
  assert.deepEqual({ ...DnD.rollOutcome(success, success.results[0]) }, { key: 'success', label: '成功', dc: 15, total: 15 });

  const failure = DnD.rollDice('1d20+1', { reason: 'check DC 15', rng: () => 7 });
  assert.equal(DnD.rollOutcome(failure, failure.results[0]).label, '失败');

  const critical = DnD.rollDice('1d20', { dc: 30, rng: () => 20 });
  assert.equal(DnD.rollOutcome(critical, critical.results[0]).label, '大成功');
  assert.equal(critical.dc, 30);

  const criticalFail = DnD.rollDice('1d20', { dc: 5, rng: () => 1 });
  assert.equal(DnD.rollOutcome(criticalFail, criticalFail.results[0]).label, '大失败');

  const noDc = DnD.rollDice('1d20', { reason: 'unlabelled roll', rng: () => 12 });
  assert.equal(DnD.rollOutcome(noDc, noDc.results[0]).label, '');
  assert.equal(DnD.rollDC(noDc), null);
});

test('dice: failed tool rolls remind the DM to show the declared consequence', () => {
  const game = threadGame();
  const res = DnD.executeTool(game, 'roll_dice', {
    expression: '1d4-100',
    dc: 10,
    reason: 'Pip pulls the rope (DC 10, failure makes a loud splash)'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /这次检定失败/);
  assert.match(res.result, /失败后果必须/);
});

test('dice: secret rolls stay out of chat and the player export', () => {
  const game = threadGame();
  const before = game.chat.length;
  const res = DnD.executeTool(game, 'roll_dice', {
    expression: '1d4',
    reason: 'Old Boathouse 内正在卸货的走私者人数',
    secret: true
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(res.secret, true);
  assert.equal(game.chat.length, before, 'secret rolls do not add a chat card');
  const record = game.rolls[game.rolls.length - 1];
  assert.equal(record.secret, true);
  assert.match(res.result, /幕后判定/);
  assert.equal(DnD.exportRollsJsonl(game).includes('走私者人数'), false);
});

test('dice: ranged attack consumes ammunition before rolling', () => {
  const game = threadGame();
  const ch = game.characters.kael;
  ch.inventory = [
    { id: 'item-bolts', name: 'bolts', quantity: 2, tags: ['ammunition'], equipped: false },
    { id: 'item-axe', name: 'Handaxe', quantity: 1, tags: ['weapon', 'thrown'], equipped: false }
  ];
  const res = DnD.executeTool(game, 'roll_dice', {
    expression: '1d20+4',
    reason: 'Kael fires a light crossbow',
    character_id: 'kael',
    consume_ammo: true
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(ch.inventory.find((item) => item.id === 'item-bolts').quantity, 1);
  assert.match(res.result, /消耗「bolts」×1/);
  const second = DnD.executeTool(game, 'roll_dice', {
    expression: '1d20+4',
    reason: 'Kael fires again',
    character_id: 'kael',
    consume_ammo: true
  }, { content: CONTENT });
  assert.equal(second.ok, true);
  assert.equal(ch.inventory.some((item) => item.id === 'item-bolts'), false);
  const before = game.rolls.length;
  const empty = DnD.executeTool(game, 'roll_dice', {
    expression: '1d20+4',
    reason: 'Kael fires with no bolts',
    character_id: 'kael',
    consume_ammo: true
  }, { content: CONTENT });
  assert.equal(empty.ok, false);
  assert.match(empty.result, /no ammunition/);
  assert.equal(game.rolls.length, before);
  const thrown = DnD.executeTool(game, 'roll_dice', {
    expression: '1d20+4',
    reason: 'Kael throws a handaxe',
    character_id: 'kael',
    consume_ammo: true,
    ammo_item_id: 'item-axe'
  }, { content: CONTENT });
  assert.equal(thrown.ok, true);
  assert.equal(ch.inventory.some((item) => item.id === 'item-axe'), false);
});

test('dice: a ranged-looking roll without consume_ammo gets a reminder', () => {
  const game = threadGame();
  game.characters.kael.inventory = [{ id: 'item-bolts', name: 'bolts', quantity: 3, tags: ['ammunition'], equipped: false }];
  const res = DnD.executeTool(game, 'roll_dice', {
    expression: '1d20+4',
    reason: 'Kael 的轻弩攻击',
    character_id: 'kael'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /consume_ammo:true/);
  assert.equal(game.characters.kael.inventory[0].quantity, 3);
});

test('dice: keep highest / drop lowest', () => {
  const seq = [1, 2, 3, 4];
  const r = DnD.rollDice('4d6dl1', { reason: 'stats', rng: () => seq.shift() });
  assert.equal(r.results[0].total, 9);
  assert.deepEqual(Array.from(r.results[0].parts[0].kept), [2, 3, 4]);
});

test('dice: rejects advantage on multiple d20 terms', () => {
  assert.throws(() => DnD.rollDice('2d20', { mode: 'advantage', rng: () => 1 }), /exactly one d20/);
  assert.throws(() => DnD.rollDice('1d20+1d20', { mode: 'advantage', rng: () => 1 }), /exactly one d20/);
});

test('dice: rejects invalid expressions', () => {
  assert.throws(() => DnD.parseDiceExpression('1d20+'));
  assert.throws(() => DnD.parseDiceExpression('hello'));
  assert.throws(() => DnD.parseDiceExpression('0d20'));
});

test('ids: non-Latin names get stable, distinct slugs', () => {
  const ayla = DnD.slugify('艾拉·晨歌');
  const bran = DnD.slugify('布兰·铁足');
  assert.match(ayla, /^id-[a-z0-9]+$/);
  assert.match(bran, /^id-[a-z0-9]+$/);
  assert.notEqual(ayla, bran);
  assert.equal(DnD.slugify('艾拉·晨歌'), ayla);
  assert.equal(DnD.slugify(''), 'untitled');
});
