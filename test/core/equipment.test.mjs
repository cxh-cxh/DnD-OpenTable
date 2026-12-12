import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';

const { DnD } = loadCore();
const { sampleGame, threadGame } = createFixtures(DnD);
const CONTENT = { files: {} };

function add(game, characterId, args) {
  return DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: characterId,
    ...args
  }, { content: CONTENT });
}

function equip(game, characterId, itemId, extra = {}) {
  return DnD.executeTool(game, 'inventory', {
    action: 'equip',
    character_id: characterId,
    item_id: itemId,
    ...extra
  }, { content: CONTENT });
}

test('equipment: normalizes tier, weapon fields, requirements and effects', () => {
  const item = DnD.normalizeInventoryItem({
    name: 'Ember Greatsword',
    slot: 'weapon',
    tier: 9,
    weaponType: 'greatsword',
    damage: '2d6',
    damageType: 'slashing',
    weaponProperties: ['Heavy', 'two-handed', 'heavy'],
    range: 'melee',
    requirements: { attributes: { str: 13, str2: 0 }, classes: ['wizard'] },
    effects: [
      { kind: 'attack', value: '+1' },
      { kind: 'damage', value: '+1d6', condition: '对亡灵' },
      { kind: 'nonsense', value: 'x' }
    ],
    price: 400
  });
  assert.equal(item.tier, 5);
  assert.equal(item.weaponType, 'greatsword');
  assert.equal(item.damage, '2d6');
  assert.equal(item.weaponProperties.join(','), 'heavy,two-handed');
  assert.equal(JSON.stringify(item.requirements), JSON.stringify({ attributes: { str: 13 } }));
  assert.equal(item.effects.length, 3);
  assert.equal(item.effects[2].kind, 'other');
  assert.equal(item.price, 400);
  assert.equal(item.source, 'legacy');

  const zh = DnD.normalizeInventoryItem({
    name: 'Chinese Aliases',
    damageType: '挥砍',
    weaponProperties: ['双手', '重型', 'heavy']
  });
  assert.equal(zh.damageType, 'slashing');
  assert.equal(zh.weaponProperties.join(','), 'two-handed,heavy');
});

test('equipment: invalid damage is rejected on add and degrades on load', () => {
  const game = sampleGame();
  const res = add(game, 'kael', { name: 'Broken Sword', slot: 'weapon', damage: 'sharp' });
  assert.equal(res.ok, false);
  assert.match(res.result, /damage must be a dice expression/);
  assert.equal(DnD.normalizeInventoryItem({ name: 'Old', damage: 'sharp' }).damage, '');
});

test('equipment: equip checks attributes only; class fields are discarded', () => {
  const game = threadGame();
  const weapon = add(game, 'mira', {
    name: 'Heavy Maul',
    slot: 'weapon',
    damage: '2d6',
    damageType: 'bludgeoning',
    requirements: { attributes: { str: 13 }, classes: ['fighter'] }
  });
  assert.equal(weapon.ok, true, weapon.result);
  const item = game.characters.mira.inventory.find((entry) => entry.name === 'Heavy Maul');
  assert.equal(JSON.stringify(item.requirements), JSON.stringify({ attributes: { str: 13 } }));
  assert.equal(item.requirements.classes, undefined);

  const rejected = equip(game, 'mira', item.id);
  assert.equal(rejected.ok, false);
  assert.match(rejected.result, /STR 8 < 13/);

  const forcedWithoutNote = equip(game, 'mira', item.id, { force: true });
  assert.equal(forcedWithoutNote.ok, false);
  assert.match(forcedWithoutNote.result, /note/);

  const forced = equip(game, 'mira', item.id, { force: true, note: '剧情：祖传武器认可了她' });
  assert.equal(forced.ok, true, forced.result);
  assert.equal(item.equipped, true);
  assert.ok((game.worldLog || []).some((entry) => /强制装备/.test(entry.summary)));
});

test('equipment: requirements only keep numeric attribute keys', () => {
  const bare = DnD.normalizeInventoryItem({ name: 'Class Only', requirements: { classes: ['wizard'] } });
  assert.equal(JSON.stringify(bare.requirements), '{}');

  const aliased = DnD.normalizeInventoryItem({
    name: 'Aliased',
    requirements: { attributes: { '力量': 13, strength: 14, luck: 10 } }
  });
  assert.equal(JSON.stringify(aliased.requirements), JSON.stringify({ attributes: { str: 14, luck: 10 } }));
});

test('equipment: strict requirement input rejects malformed or unknown keys', () => {
  const game = sampleGame();
  const notObject = add(game, 'kael', { name: 'Bad Requirements', requirements: 'STR 30' });
  assert.equal(notObject.ok, false);
  assert.match(notObject.result, /requirements 必须是对象/);

  const unknown = add(game, 'kael', { name: 'Unknown Key', requirements: { attributes: { luck: 10 } } });
  assert.equal(unknown.ok, false);
  assert.match(unknown.result, /未知属性需求键/);

  const chinese = add(game, 'kael', { name: 'Chinese Key', requirements: { attributes: { '力量': 13 } } });
  assert.equal(chinese.ok, true, chinese.result);
  const stored = game.characters.kael.inventory.find((item) => item.name === 'Chinese Key');
  assert.equal(JSON.stringify(stored.requirements), JSON.stringify({ attributes: { str: 13 } }));
});

test('equipment: spaced damage keeps flat modifiers and strips trailing types', () => {
  assert.equal(DnD.normalizeInventoryItem({ name: 'Spaced', damage: '1d8 + 1' }).damage, '1d8 + 1');
  assert.equal(DnD.normalizeInventoryItem({ name: 'Typed', damage: '1d8 + 1 slashing' }).damage, '1d8 + 1');
  assert.equal(DnD.normalizeInventoryItem({ name: 'Chinese', damage: '2d6 + 3 挥砍' }).damage, '2d6 + 3');
  assert.equal(DnD.normalizeInventoryItem({ name: 'Damage Word', damage: '1d8 + 1 slashing damage' }).damage, '1d8 + 1');
  assert.equal(DnD.normalizeInventoryItem({ name: 'Paren', damage: '1d8 + 1 (slashing)' }).damage, '1d8 + 1');
  assert.equal(DnD.normalizeInventoryItem({ name: 'Clause', damage: '1d8+1 slashing, versatile' }).damage, '1d8+1');
});

test('equipment: multiple equipped weapons each produce a profile', () => {
  const game = sampleGame();
  const ch = game.characters.kael;
  for (const [name, damage] of [['Sword', '1d8'], ['Bow', '1d8']]) {
    add(game, 'kael', {
      name,
      slot: 'weapon',
      damage,
      damage_type: name === 'Bow' ? 'piercing' : 'slashing',
      weapon_properties: name === 'Bow' ? ['ranged', 'ammunition'] : []
    });
  }
  for (const item of ch.inventory.filter((entry) => entry.slot === 'weapon')) equip(game, 'kael', item.id);
  const profiles = DnD.characterAttackProfiles(ch);
  assert.equal(profiles.length, 2);
  assert.equal(profiles.find((profile) => profile.name === 'Bow').ability, 'dex');
  assert.equal(profiles.find((profile) => profile.name === 'Sword').ability, 'str');
});

test('equipment: tier pacing warnings are audited on add and update', () => {
  const game = sampleGame();
  const res = add(game, 'kael', { name: 'Legendary Blade', slot: 'weapon', tier: 5, damage: '1d8' });
  assert.equal(res.ok, true, res.result);
  assert.match(res.result, /节奏提示/);
  assert.ok((game.worldLog || []).some((entry) => /\[装备节奏\]/.test(entry.summary)));

  const item = game.characters.kael.inventory.find((entry) => entry.name === 'Legendary Blade');
  const updated = DnD.executeTool(game, 'inventory', {
    action: 'update',
    character_id: 'kael',
    item_id: item.id,
    tier: 4
  }, { content: CONTENT });
  assert.equal(updated.ok, true, updated.result);
  assert.match(updated.result, /节奏提示/);
  assert.ok((game.worldLog || []).filter((entry) => /\[装备节奏\]/.test(entry.summary)).length >= 2);
});

test('equipment: character set cannot write inventory or equipment paths', () => {
  const game = sampleGame();
  add(game, 'kael', { name: 'Sword', slot: 'weapon', damage: '1d8', damageType: 'slashing' });
  const item = game.characters.kael.inventory.find((entry) => entry.name === 'Sword');
  const result = DnD.executeTool(game, 'character', {
    action: 'set',
    id: 'kael',
    path: `inventory.0.equipped`,
    value: true
  }, { content: CONTENT });
  assert.equal(result.ok, false);
  assert.match(result.result, /inventory and equipment changes must go through the inventory tool/);
  assert.equal(item.equipped, false);
});

test('equipment: high-STR wizard can equip a greatsword (no class gate)', () => {
  const game = sampleGame();
  const ch = game.characters.kael;
  ch.class = 'Wizard';
  ch.abilities.str = 16;
  const res = add(game, 'kael', {
    name: 'Greatsword',
    slot: 'weapon',
    damage: '2d6',
    requirements: { attributes: { str: 13 } }
  });
  const item = ch.inventory.find((entry) => entry.name === 'Greatsword');
  const equipped = equip(game, 'kael', item.id);
  assert.equal(res.ok, true, res.result);
  assert.equal(equipped.ok, true, equipped.result);
});

test('equipment: attack profiles follow equipped weapons and hide tier by default', () => {
  const game = sampleGame();
  const ch = game.characters.kael;
  add(game, 'kael', {
    name: 'Ember Greatsword',
    slot: 'weapon',
    tier: 2,
    weapon_type: 'greatsword',
    damage: '2d6',
    damage_type: 'slashing',
    weapon_properties: ['heavy', 'two-handed'],
    range: 'melee',
    requirements: { attributes: { str: 13 } },
    effects: [{ kind: 'attack', value: '+1' }]
  });
  const item = ch.inventory.find((entry) => entry.name === 'Ember Greatsword');
  equip(game, 'kael', item.id);

  const profiles = DnD.characterAttackProfiles(ch);
  assert.equal(profiles.length, 1);
  assert.equal(profiles[0].name, 'Ember Greatsword');
  assert.equal(profiles[0].damage, '2d6');
  assert.equal(profiles[0].damageType, 'slashing');
  assert.equal(profiles[0].weaponType, 'greatsword');
  assert.equal(profiles[0].properties.join(','), 'heavy,two-handed');
  assert.equal(profiles[0].tier, undefined);
  assert.equal(profiles[0].ability, 'str');
  assert.equal(profiles[0].effects[0].value, '+1');

  const dmProfiles = DnD.characterAttackProfiles(ch, { showTier: true });
  assert.equal(dmProfiles[0].tier, 2);

  const lines = DnD.characterAttackLines(ch);
  assert.match(lines, /Ember Greatsword/);
  assert.match(lines, /需求 STR 13/);
  assert.doesNotMatch(lines, /DM tier/);
  const dmLines = DnD.characterAttackLines(ch, { showTier: true });
  assert.match(dmLines, /DM tier 2/);

  const packet = DnD.characterPacket(ch);
  assert.match(packet, /Ember Greatsword/);
  assert.doesNotMatch(packet, /tier/i);
});

test('equipment: unarmed and legacy attacks remain readable', () => {
  const game = sampleGame();
  const ch = game.characters.kael;
  const unarmed = DnD.characterAttackProfiles(ch);
  assert.equal(unarmed[0].name, 'Unarmed');
  assert.equal(unarmed[0].damage, '1');

  ch.attacks = [{ name: 'Claw', bonus: 4, damage: '1d6+2 slashing', notes: '天生武器' }];
  const lines = DnD.characterAttackLines(ch);
  assert.match(lines, /Unarmed/);
  assert.match(lines, /旧攻击\/天生攻击/);
  assert.match(lines, /Claw/);
});

test('equipment: character form merge preserves structured fields', () => {
  const old = DnD.normalizeInventoryItem({
    id: 'item-1',
    name: 'Ember Greatsword',
    slot: 'weapon',
    tier: 3,
    damage: '2d6',
    damageType: 'slashing',
    weaponProperties: ['heavy'],
    requirements: { attributes: { str: 13 } },
    effects: [{ kind: 'attack', value: '+1' }],
    price: 400,
    presetId: 'ember',
    source: 'scenario'
  });
  const merged = DnD.mergeInventoryMeta(
    [{ name: 'Ember Greatsword', quantity: 1, tags: ['武器'], description: '改过的描述' }],
    [old]
  );
  assert.equal(merged[0].id, 'item-1');
  assert.equal(merged[0].tier, 3);
  assert.equal(merged[0].damage, '2d6');
  assert.equal(merged[0].weaponProperties.join(','), 'heavy');
  assert.equal(JSON.stringify(merged[0].requirements), JSON.stringify({ attributes: { str: 13 } }));
  assert.equal(merged[0].effects.length, 1);
  assert.equal(merged[0].presetId, 'ember');
  assert.equal(merged[0].source, 'scenario');
});
