import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';

const { DnD } = loadCore();
const { sampleGame } = createFixtures(DnD);

const CONTENT = { files: {} };

function add(game, name, quantity, extra = {}, characterId = 'kael') {
  return DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: characterId,
    name,
    tags: ['消耗品'],
    description: '测试物品',
    quantity,
    ...extra
  }, { content: CONTENT });
}

function inventoryAction(game, action, extra = {}) {
  return DnD.executeTool(game, 'inventory', {
    action,
    character_id: 'kael',
    ...extra
  }, { content: CONTENT });
}

function addMira(game) {
  const mira = DnD.newCharacter('mira', {
    name: 'Mira',
    race: 'Elf',
    class: 'Wizard',
    level: 1,
    abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 12, cha: 10 }
  });
  game.characters.mira = mira;
  game.players.mira = { controller: 'ai', enabled: false, api: null };
  game.state.party.push('mira');
  return mira;
}

function inventoryChat(game) {
  return (game.chat || []).filter((message) => message.role === 'inventory');
}

test('inventory: quantity defaults to one and identical legacy entries stack', () => {
  const item = DnD.normalizeInventoryItem({ name: 'Rope' });
  assert.equal(item.quantity, 1);

  const rope = DnD.normalizeInventory(['Rope'])[0];
  assert.equal(rope.quantity, 1);

  const stacked = DnD.normalizeInventory([
    { name: 'Potion', description: 'heals' },
    { name: 'Potion', description: 'heals' }
  ]);
  assert.equal(stacked.length, 1);
  assert.equal(stacked[0].quantity, 2);

  const equipment = DnD.normalizeInventory([
    { name: 'Longsword', slot: 'weapon' },
    { name: 'Longsword', slot: 'weapon' }
  ]);
  assert.equal(equipment.length, 2);
  assert.equal(equipment[0].quantity, 1);
  assert.equal(equipment[1].quantity, 1);
});

test('inventory: legacy count-prefixed names migrate for non-equipment items', () => {
  const arrows = DnD.normalizeInventoryItem({ name: '20 支箭' });
  assert.equal(arrows.name, '箭');
  assert.equal(arrows.quantity, 20);

  const potion = DnD.normalizeInventoryItem({ name: '2 药水' });
  assert.equal(potion.name, '药水');
  assert.equal(potion.quantity, 2);

  const bolts = DnD.normalizeInventoryItem({ name: '20 bolts', tags: ['弹药'] });
  assert.equal(bolts.name, 'bolts');
  assert.equal(bolts.quantity, 20);

  const axes = DnD.normalizeInventoryItem({ name: '2 handaxes', tags: ['武器'] });
  assert.equal(axes.name, '2 handaxes');
  assert.equal(axes.quantity, 1);

  const game = sampleGame();
  game.characters.kael.inventory = [];
  assert.equal(add(game, '20 支箭').ok, true);
  assert.equal(game.characters.kael.inventory[0].name, '箭');
  assert.equal(game.characters.kael.inventory[0].quantity, 20);
  assert.equal(inventoryAction(game, 'consume', { item_name: '箭', count: 1 }).ok, true);
  assert.equal(game.characters.kael.inventory[0].quantity, 19);
});

test('inventory: adding the same stack merges quantity; equipment stays separate', () => {
  const game = sampleGame();
  game.characters.kael.inventory = [];

  assert.equal(add(game, '药水', 2).ok, true);
  assert.equal(add(game, '药水', 3).ok, true);
  assert.equal(game.characters.kael.inventory.length, 1);
  assert.equal(game.characters.kael.inventory[0].quantity, 5);

  assert.equal(add(game, 'Longsword', undefined, { tags: ['武器'] }).ok, true);
  assert.equal(add(game, 'Longsword', undefined, { tags: ['武器'] }).ok, true);
  assert.equal(game.characters.kael.inventory.filter((item) => item.name === 'Longsword').length, 2);
  assert.equal(game.characters.kael.inventory.find((item) => item.name === 'Longsword').quantity, 1);
});

test('inventory: same-name information items need an explicit duplicate', () => {
  const game = sampleGame();
  game.characters.kael.inventory = [];

  assert.equal(add(game, '柜印提单', 1, { tags: ['信息'], description: '柜台开出的提单' }).ok, true);
  const rejected = add(game, '柜印提单', 1, { tags: ['信息', '文书'], description: '同一张提单的补充描述' });
  assert.equal(rejected.ok, false);
  assert.match(rejected.result, /already has the information item/);
  assert.equal(game.characters.kael.inventory.length, 1);

  const copy = add(game, '柜印提单', 1, { tags: ['信息'], description: '另一份实体副本', duplicate: true });
  assert.equal(copy.ok, true);
  assert.equal(game.characters.kael.inventory.length, 2);
});

test('inventory: parenthetical information variants count as the same item', () => {
  const game = sampleGame();
  game.characters.kael.inventory = [];

  assert.equal(add(game, '柜印提单', 1, { tags: ['信息'], description: '柜台开出的提单' }).ok, true);
  const rejected = add(game, '柜印提单（驮骡）', 1, { tags: ['信息', '票据'], description: '同一张提单的骡马附页' });
  assert.equal(rejected.ok, false);
  assert.match(rejected.result, /already has the information item/);
  assert.equal(game.characters.kael.inventory.length, 1);

  const copy = add(game, '柜印提单（驮骡）', 1, { tags: ['信息'], description: '另一份实体副本', duplicate: true });
  assert.equal(copy.ok, true);
  assert.equal(game.characters.kael.inventory.length, 2);
});

test('inventory: consume decrements a stack and only removes it at zero', () => {
  const game = sampleGame();
  game.characters.kael.inventory = [];
  add(game, '箭', 20);

  let res = inventoryAction(game, 'consume', { item_name: '箭', count: 1 });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.inventory.length, 1);
  assert.equal(game.characters.kael.inventory[0].quantity, 19);

  res = inventoryAction(game, 'consume', { item_name: '箭', count: 19 });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.inventory.length, 0);

  res = inventoryAction(game, 'consume', { item_name: '箭', count: 1 });
  assert.equal(res.ok, false);
});

test('inventory: consuming more than the stack rejects without changing it', () => {
  const game = sampleGame();
  game.characters.kael.inventory = [];
  add(game, '药水', 2);

  const res = inventoryAction(game, 'consume', { item_name: '药水', count: 3 });
  assert.equal(res.ok, false);
  assert.match(res.result, /only 2/i);
  assert.equal(game.characters.kael.inventory[0].quantity, 2);
});

test('inventory: remove defaults to the whole stack and supports a partial count', () => {
  const game = sampleGame();
  game.characters.kael.inventory = [];
  add(game, '药水', 2);

  let res = inventoryAction(game, 'remove', { item_name: '药水', count: 1 });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.inventory[0].quantity, 1);

  res = inventoryAction(game, 'remove', { item_name: '药水' });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.inventory.length, 0);
});

test('inventory: transfer moves a partial stack and merges at the target', () => {
  const game = sampleGame();
  game.characters.kael.inventory = [];
  const mira = addMira(game);

  add(game, '药水', 3);
  add(game, '药水', 1, {}, 'mira');

  let res = inventoryAction(game, 'transfer', {
    item_name: '药水',
    to_character_id: 'mira',
    count: 2
  });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.inventory[0].quantity, 1);
  assert.equal(mira.inventory.length, 1);
  assert.equal(mira.inventory[0].quantity, 3);

  res = inventoryAction(game, 'transfer', {
    item_name: '药水',
    to_character_id: 'mira'
  });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.inventory.length, 0);
  assert.equal(mira.inventory[0].quantity, 4);
});

test('inventory: list, prompts and chat notices expose stack counts', () => {
  const game = sampleGame();
  game.characters.kael.inventory = [];
  add(game, '药水', 2);

  const listed = inventoryAction(game, 'list', {});
  assert.equal(listed.ok, true);
  assert.match(listed.result, /药水 ×2/);

  const prompt = DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters.kael,
    content: CONTENT,
    characterId: 'kael'
  });
  assert.match(prompt, /药水 ×2/);

  const lastAdd = inventoryChat(game).at(-1);
  assert.match(lastAdd.text, /药水」×2/);

  inventoryAction(game, 'consume', { item_name: '药水', count: 1 });
  const lastConsume = inventoryChat(game).at(-1);
  assert.match(lastConsume.text, /药水」×1（剩余 1）/);
});
