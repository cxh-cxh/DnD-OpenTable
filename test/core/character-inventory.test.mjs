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

const { sampleGame, threadGame } = createFixtures(DnD);

test('character: derived stats and HP math', () => {
  const ch = DnD.newCharacter('test', {
    name: 'Test',
    race: 'Elf',
    class: 'Wizard',
    level: 1,
    abilities: { str: 8, dex: 16, con: 13, int: 16, wis: 12, cha: 10 },
    ac: 13
  });
  assert.equal(DnD.abilityMod(16), 3);
  assert.equal(DnD.abilityMod(8), -1);
  assert.equal(ch.combat.initiative, 3);
  assert.equal(ch.combat.hp.max, 7); // d6 + 1
  assert.equal(ch.proficiency.bonus, 2);
  assert.equal(DnD.characterSkillBonus(ch, 'arcana'), 3); // INT +3, not proficient
  assert.equal(ch.senses.passivePerception, 11);
});

test('inventory: consuming a healing item applies its heal effect', () => {
  const game = threadGame();
  const kael = game.characters.kael;
  kael.combat.hp.current = 5;
  let res = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    name: 'Test Potion',
    tags: ['consumable', 'healing'],
    heal: '4',
    description: 'Heals 4 HP.'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const potion = kael.inventory.find((item) => item.name === 'Test Potion');
  assert.equal(potion.heal, '4');

  res = DnD.executeTool(game, 'inventory', {
    action: 'consume',
    character_id: 'kael',
    item_id: potion.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(kael.combat.hp.current, 9);
  assert.equal(kael.inventory.some((item) => item.id === potion.id), false);
  assert.match(res.result, /恢复 4 HP/);
  assert.match(res.result, /9\/12/);
});

test('inventory: dice-healing items require a DM roll and never roll on their own', () => {
  const game = threadGame();
  const kael = game.characters.kael;
  kael.combat.hp.current = 5;
  let res = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    name: 'Potion of Healing',
    tags: ['consumable', 'potion'],
    description: 'Heals 2d4+2 HP. One use.'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const potion = kael.inventory.find((item) => item.name === 'Potion of Healing');
  // Legacy potions without a structured effect still get the standard heal.
  assert.equal(potion.heal, '2d4+2');

  const rollsBefore = game.rolls.length;
  res = DnD.executeTool(game, 'inventory', {
    action: 'consume',
    character_id: 'kael',
    item_id: potion.id
  }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /roll_dice/);
  assert.equal(kael.combat.hp.current, 5);
  assert.equal(game.rolls.length, rollsBefore);

  res = DnD.executeTool(game, 'roll_dice', {
    expression: '2d4+2',
    reason: 'Kael 喝下治疗药水'
  }, { threadId: 'main', content: CONTENT });
  assert.equal(res.ok, true);
  const rolled = res.roll.results[0].total;
  assert.equal(game.rolls.length, rollsBefore + 1);

  res = DnD.executeTool(game, 'inventory', {
    action: 'consume',
    character_id: 'kael',
    item_id: potion.id,
    heal: rolled
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(kael.combat.hp.current, Math.min(12, 5 + rolled));
  assert.equal(game.rolls.length, rollsBefore + 1);
  const notice = game.chat.filter((message) => message.role === 'inventory').pop();
  assert.match(notice.text, /恢复 \d+ HP/);
});

test('inventory: consume accepts a pre-rolled heal amount without rolling again', () => {
  const game = threadGame();
  const kael = game.characters.kael;
  kael.combat.hp.current = 5;
  let res = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    name: 'Potion of Healing',
    tags: ['consumable', 'potion'],
    heal: '2d4+2',
    description: 'Heals 2d4+2 HP. One use.'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const potion = kael.inventory.find((item) => item.name === 'Potion of Healing');
  const rollsBefore = game.rolls.length;
  res = DnD.executeTool(game, 'inventory', {
    action: 'consume',
    character_id: 'kael',
    item_id: potion.id,
    heal: '7'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(kael.combat.hp.current, 12);
  assert.equal(game.rolls.length, rollsBefore);
  assert.match(res.result, /恢复 7 HP/);
});

test('inventory: migrates equipment, writes items and transfers between characters', () => {
  const game = sampleGame();
  game.characters.kael.equipment = ['Longsword', 'Rope'];
  game.characters.kael.inventory = undefined;
  const migrated = DnD.normalizeCharacter(game.characters.kael);
  assert.equal(migrated.inventory.length, 2);
  assert.equal(migrated.inventory[0].name, 'Longsword');
  assert.equal(migrated.equipment.join(','), 'Longsword,Rope');
  game.characters.kael = migrated;
  const playerPrompt = DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters.kael,
    content: CONTENT,
    characterId: 'kael'
  });
  assert.match(playerPrompt, /## Inventory/);
  assert.match(playerPrompt, /Longsword/);
  const sword = game.characters.kael.inventory.find((item) => item.name === 'Longsword');
  assert.equal(sword.slot, 'weapon');
  assert.equal(sword.equipped, false);
  let res = DnD.executeTool(game, 'inventory', {
    action: 'equip',
    character_id: 'kael',
    item_id: sword.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(sword.equipped, true);
  res = DnD.executeTool(game, 'inventory', {
    action: 'unequip',
    character_id: 'kael',
    item_id: sword.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(sword.equipped, false);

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

  res = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    name: 'Potion of Healing',
    tags: ['消耗品', '治疗'],
    description: '恢复 2d4+2 HP。'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.inventory.length, 3);
  const potion = game.characters.kael.inventory.find((item) => item.name === 'Potion of Healing');
  assert.ok(potion.id);
  assert.equal(potion.tags.join(','), '消耗品,治疗');
  assert.ok(game.characters.kael.equipment.includes('Potion of Healing'));
  res = DnD.executeTool(game, 'inventory', {
    action: 'equip',
    character_id: 'kael',
    item_id: potion.id
  }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /not equippable/);

  res = DnD.executeTool(game, 'inventory', {
    action: 'update',
    character_id: 'kael',
    item_id: potion.id,
    description: '恢复 2d4+2 HP，也可用于稳定伤势。'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(potion.description, /稳定伤势/);

  res = DnD.executeTool(game, 'inventory', {
    action: 'transfer',
    character_id: 'kael',
    item_id: potion.id,
    to_character_id: 'mira'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.inventory.some((item) => item.id === potion.id), false);
  assert.equal(game.characters.mira.inventory.length, 1);
  assert.equal(game.characters.mira.equipment.join(','), 'Potion of Healing');

  res = DnD.executeTool(game, 'inventory', {
    action: 'consume',
    character_id: 'mira',
    item_name: 'Potion of Healing',
    heal: 4,
    reason: '喝下药水'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.characters.mira.inventory.length, 0);
  assert.equal(game.characters.mira.equipment.length, 0);

  res = DnD.executeTool(game, 'inventory', {
    action: 'transfer',
    character_id: 'kael',
    item_name: 'Rope',
    to_npc: 'Misha'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.inventory.some((item) => item.name === 'Rope'), false);

  res = DnD.executeTool(game, 'inventory', {
    action: 'equip',
    character_id: 'kael',
    item_id: sword.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'inventory', {
    action: 'transfer',
    character_id: 'kael',
    item_id: sword.id,
    to_character_id: 'mira'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const movedSword = game.characters.mira.inventory.find((item) => item.name === 'Longsword');
  assert.ok(movedSword);
  assert.equal(movedSword.slot, 'weapon');
  assert.equal(movedSword.equipped, false);

  assert.ok(DnD.DM_TOOLS.some((tool) => tool.function.name === 'inventory'));
  assert.match(DnD.textToolCatalog(), /inventory/);
  assert.match(DnD.DM_PROTOCOL, /同一场景/);
  assert.match(DnD.DM_PROTOCOL, /equip/);
  assert.match(DnD.DM_PROTOCOL, /自包含/);
  assert.match(DnD.DM_PROTOCOL, /图例/);
  assert.match(DnD.DM_PROTOCOL, /加值/);
  assert.match(DnD.DM_PROTOCOL, /射击.*投掷.*消耗/);
  assert.match(DnD.DM_PROTOCOL, /弹药不足.*不能/);
  assert.match(DnD.DM_PROTOCOL, /回收.*检定/);
  assert.match(DnD.DM_PROTOCOL, /魔法.*自动回收/);
  const inventoryTool = DnD.DM_TOOLS.find((tool) => tool.function.name === 'inventory');
  assert.match(inventoryTool.function.description, /加值/);
  assert.match(inventoryTool.function.parameters.properties.description.description, /加值/);
});

test('inventory: equipment descriptions keep full check modifiers and mutations post chat notices', () => {
  const game = threadGame();
  const notices = () => game.chat.filter((m) => m.role === 'inventory');

  let res = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    name: 'Cloak of Protection',
    tags: ['饰品', '魔法'],
    slot: 'accessory',
    description: 'AC +1，所有豁免 +1（与同类型加值叠加，需同调）。'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const cloak = game.characters.kael.inventory.find((item) => item.name === 'Cloak of Protection');
  assert.match(cloak.description, /AC \+1/);
  assert.match(cloak.description, /豁免 \+1/);
  const playerPrompt = DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters.kael,
    content: CONTENT,
    characterId: 'kael'
  });
  assert.match(playerPrompt, /AC \+1/);
  assert.match(playerPrompt, /豁免 \+1/);

  let last = notices()[notices().length - 1];
  assert.equal(last.threadId, game.state.activeThreadId);
  assert.equal(last.author, 'inventory');
  assert.match(last.text, /Kael 获得了「Cloak of Protection」/);
  assert.ok(last.witnesses.includes('kael'));

  res = DnD.executeTool(game, 'inventory', {
    action: 'equip', character_id: 'kael', item_id: cloak.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(notices()[notices().length - 1].text, /Kael 装备了「Cloak of Protection」/);

  const noticeCount = notices().length;
  res = DnD.executeTool(game, 'inventory', {
    action: 'equip', character_id: 'kael', item_id: cloak.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(notices().length, noticeCount, 'repeated equip does not post another notice');

  res = DnD.executeTool(game, 'inventory', {
    action: 'unequip', character_id: 'kael', item_id: cloak.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(notices()[notices().length - 1].text, /Kael 卸下了「Cloak of Protection」/);

  res = DnD.executeTool(game, 'inventory', {
    action: 'update', character_id: 'kael', item_id: cloak.id, description: 'AC +2，所有豁免 +2（需同调）。'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(notices()[notices().length - 1].text, /Kael 的「Cloak of Protection」已更新/);

  const beforeNoop = notices().length;
  res = DnD.executeTool(game, 'inventory', {
    action: 'update', character_id: 'kael', item_id: cloak.id, description: 'AC +2，所有豁免 +2（需同调）。'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(notices().length, beforeNoop, 'no-op update does not post a notice');

  res = DnD.executeTool(game, 'inventory', {
    action: 'annotate', character_id: 'kael', item_id: cloak.id, kind: 'confirmed', text: '内衬绣着 Selûne 的银线。'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(notices()[notices().length - 1].text, /记录了新信息/);

  res = DnD.executeTool(game, 'inventory', {
    action: 'transfer', character_id: 'kael', item_id: cloak.id, to_character_id: 'mira'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(notices()[notices().length - 1].text, /Mira 从 Kael 处获得了「Cloak of Protection」/);

  res = DnD.executeTool(game, 'inventory', {
    action: 'consume', character_id: 'mira', item_name: 'Cloak of Protection'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(notices()[notices().length - 1].text, /Mira 消耗了「Cloak of Protection」/);

  res = DnD.executeTool(game, 'inventory', {
    action: 'add', character_id: 'kael', name: 'Rope', description: '50 尺麻绳。'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'inventory', {
    action: 'remove', character_id: 'kael', item_name: 'Rope', reason: '留在井边'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(notices()[notices().length - 1].text, /Kael 失去了「Rope」/);

  res = DnD.executeTool(game, 'inventory', {
    action: 'add', character_id: 'kael', name: 'Dagger', slot: 'weapon', description: '1d4 穿刺。'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'inventory', {
    action: 'transfer', character_id: 'kael', item_name: 'Dagger', to_npc: 'Misha'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(notices()[notices().length - 1].text, /Kael 将「Dagger」交给了 Misha/);

  const history = DnD.buildDMHistory(game, { historyLimit: 40, historyBudgetChars: 30000 }, { threadId: game.state.activeThreadId });
  assert.ok(history.some((m) => String(m.content).startsWith('[物品]')));
  assert.match(DnD.gameToMarkdown(game), /🎒 Kael 获得了「Cloak of Protection」/);
});

test('inventory: visual icons survive normalization and a rename clears the stale icon', () => {
  assert.equal(DnD.normalizeItemIcon('⚔️'), '⚔️');
  assert.equal(DnD.normalizeItemIcon('⚔️ sword'), '⚔️');
  assert.equal(DnD.normalizeItemIcon('sword'), '');
  assert.equal(DnD.normalizeItemIcon('<b>'), '');
  const game = sampleGame();
  game.characters.kael.inventory = [{
    id: 'icon-sword',
    name: 'Longsword',
    icon: '⚔️',
    tags: ['武器'],
    description: 'A well-kept blade.'
  }];
  const loaded = DnD.ensureGame(game);
  assert.equal(loaded.characters.kael.inventory[0].icon, '⚔️');
  const res = DnD.executeTool(loaded, 'inventory', {
    action: 'update', character_id: 'kael', item_id: 'icon-sword', name: 'Battleaxe'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(loaded.characters.kael.inventory[0].name, 'Battleaxe');
  assert.equal(loaded.characters.kael.inventory[0].icon, '');
});

test('inventory: multiline map descriptions preserve indentation for prompts', () => {
  const map = [
    '【蛇神神殿地下层·手绘】方位：上北。',
    '图例：B=破败中殿；C=宿舍；D=礼拜堂；E=水牢；F=蛇神之池。',
    '',
    '         B 破败中殿（主拱门）',
    '                 │',
    '   E 水牢 ──石阶──┤        D 礼拜堂'
  ].join('\n');
  const item = DnD.normalizeInventoryItem({ name: '蛇神神殿地下图', tags: ['信息', '地图'], description: map });
  assert.match(item.description, /^【蛇神神殿地下层/);
  assert.ok(item.description.includes('\n         B 破败中殿'));
  assert.ok(item.description.includes('\n                 │'));
  const ch = DnD.normalizeCharacter({ name: 'Map Keeper', inventory: [item] });
  const packet = DnD.characterPacket(ch);
  assert.match(packet, /蛇神神殿地下图/);
  assert.ok(packet.includes('\n         B 破败中殿'));
  assert.ok(packet.includes('\n                 │'));
});

test('inventory: annotate appends inferred and confirmed knowledge without overwriting the note', () => {
  const game = sampleGame();
  let res = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    name: '嫌疑人的字条',
    tags: ['信息', '线索'],
    description: '嫌疑人是 A. C。'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const note = game.characters.kael.inventory.find((item) => item.name === '嫌疑人的字条');
  assert.ok(note);

  res = DnD.executeTool(game, 'inventory', {
    action: 'annotate',
    character_id: 'kael',
    item_id: note.id,
    kind: 'inferred',
    text: 'A. C. 可能是 Alicia Crane。'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(note.description, '嫌疑人是 A. C。');
  assert.equal(note.updates.length, 1);
  assert.equal(note.updates[0].kind, 'inferred');
  assert.match(note.updates[0].text, /Alicia Crane/);

  res = DnD.executeTool(game, 'inventory', {
    action: 'annotate',
    character_id: 'kael',
    item_name: '嫌疑人的字条',
    kind: 'confirmed',
    text: '真名是 Alicia Crane Vell。'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(note.updates.length, 2);
  assert.equal(note.updates[1].kind, 'confirmed');

  const prompt = DnD.characterPacket(game.characters.kael);
  assert.match(prompt, /嫌疑人是 A\. C。/);
  assert.match(prompt, /\[推断\] A\. C\. 可能是 Alicia Crane。/);
  assert.match(prompt, /\[确认\] 真名是 Alicia Crane Vell。/);

  res = DnD.executeTool(game, 'inventory', {
    action: 'annotate',
    character_id: 'kael',
    item_id: note.id,
    kind: 'other'
  }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /requires text/);
});

test('memory: AI memories are campaign-scoped, prompt-isolated and DM-manageable', () => {
  const game = sampleGame();
  game.players.kael = { controller: 'ai', enabled: true, api: null };
  game.memories = [
    DnD.normalizeMemoryEntry({ characterId: 'kael', kind: 'observation', text: '独眼吉姆偷了玛尔塔的钱袋。', importance: 4, confidence: 'certain', source: 'ai-player', session: 1 }),
    DnD.normalizeMemoryEntry({ characterId: 'other', kind: 'goal', text: '这条属于另一个角色。', importance: 2, confidence: 'likely', source: 'ai-player', session: 1 })
  ];
  const prompt = DnD.buildPlayerSystemPrompt({ game, char: game.characters.kael, content: CONTENT, characterId: 'kael' });
  assert.match(prompt, /你的局内记忆/);
  assert.match(prompt, /独眼吉姆偷了玛尔塔的钱袋/);
  assert.doesNotMatch(prompt, /这条属于另一个角色/);

  const parsed = DnD.parsePlayerMemory('SAY: 我看见他了。\nDO: 我退后。\nINTENT: 先离开。\n\n<memory_json>[{"kind":"observation","importance":5,"text":"吉姆逃向北巷。"}]</memory_json>', { characterId: 'kael', session: 2 });
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0].characterId, 'kael');
  assert.equal(parsed.entries[0].session, 2);
  assert.doesNotMatch(parsed.text, /memory_json/);
  assert.match(parsed.text, /SAY: 我看见他了/);

  const malformed = DnD.parsePlayerMemory('SAY: 我什么都没看见。\n<memory_json>not json</memory_json>', { characterId: 'kael', session: 2 });
  assert.equal(malformed.entries.length, 0);
  assert.doesNotMatch(malformed.text, /memory_json/);

  let res = DnD.executeTool(game, 'memory', { action: 'list', character_id: 'kael' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /独眼吉姆/);

  res = DnD.executeTool(game, 'memory', {
    action: 'add',
    character_id: 'kael',
    kind: 'relationship',
    text: '吉姆装作不认识我，他在试探我。',
    importance: 3,
    confidence: 'likely'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const added = game.memories.find((memory) => memory.characterId === 'kael' && memory.text.includes('试探'));
  assert.ok(added);
  assert.equal(added.source, 'dm');

  res = DnD.executeTool(game, 'memory', { action: 'update', character_id: 'kael', memory_id: added.id, confidence: 'certain' }, { content: CONTENT });
  assert.equal(res.ok, true);
  const updated = game.memories.find((memory) => memory.id === added.id);
  assert.equal(updated.confidence, 'certain');

  res = DnD.executeTool(game, 'memory', { action: 'delete', character_id: 'kael', memory_id: added.id }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.memories.some((memory) => memory.id === added.id), false);

  game.players.kael.controller = 'human';
  res = DnD.executeTool(game, 'memory', { action: 'add', character_id: 'kael', text: '人类角色不应写自动记忆。' }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /not AI-controlled/);

  const otherGame = DnD.createGame({ state: DnD.createCampaign({ name: '另一局' }), characters: [] });
  assert.deepEqual(Array.from(otherGame.memories || []), []);
});

test('memory: compact archives old entries into one summary', () => {
  const game = threadGame();
  for (let i = 0; i < 8; i++) {
    const res = DnD.executeTool(game, 'memory', {
      action: 'add',
      character_id: 'mira',
      kind: 'observation',
      text: `memory ${i}`
    }, { content: CONTENT });
    assert.equal(res.ok, true);
  }
  let res = DnD.executeTool(game, 'memory', {
    action: 'compact',
    character_id: 'mira',
    summary: 'Mira spent the day mapping the north alley.',
    keep: 3
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const memories = game.memories.filter((memory) => memory.characterId === 'mira');
  assert.equal(memories.length, 4);
  assert.equal(memories[0].kind, 'summary');
  assert.match(memories[0].text, /mapping the north alley/);
  assert.deepEqual(Array.from(memories.slice(1)).map((memory) => memory.text), ['memory 5', 'memory 6', 'memory 7']);
});
