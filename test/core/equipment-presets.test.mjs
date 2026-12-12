import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONTENT = { files: {} };
const { DnD } = loadCore();
const { sampleGame } = createFixtures(DnD);

function itemSeed(overrides = {}) {
  return {
    id: 'ember-greatsword',
    title: 'Ember Greatsword',
    summary: '烧焦的双手剑。',
    body: 'DM 可见的来历与发现方式。',
    tags: ['weapon'],
    meta: {
      item: {
        name: 'Ember Greatsword',
        slot: 'weapon',
        tier: 2,
        weaponType: 'greatsword',
        damage: '2d6',
        damageType: 'slashing',
        weaponProperties: ['heavy', 'two-handed'],
        range: 'melee',
        requirements: { attributes: { str: 13 } },
        effects: [{ kind: 'attack', value: '+1' }],
        description: '剑身余温不散。',
        price: 400
      },
      spawn: {
        source: 'quest',
        trigger: '完成 quest-ember 后由委托人交付',
        questId: 'quest-ember',
        sessionId: 's1',
        eventId: 'event-ember',
        once: true
      },
      ...overrides
    }
  };
}

function seededGame(seed = itemSeed()) {
  const game = sampleGame();
  game.scenario = {
    id: 'scenario-equipment',
    worldSeed: { items: [seed] }
  };
  game.worldFs.seededScenarioId = '';
  const created = DnD.seedWorldFromScenario(game);
  return { game, created };
}

test('preset loot: scenario items project into world/items', () => {
  const { game, created } = seededGame();
  assert.ok(created.includes('world/items/ember-greatsword.md'));
  const file = game.worldFs.files['world/items/ember-greatsword.md'];
  assert.equal(file.kind, 'item');
  assert.equal(file.meta.item.damage, '2d6');
  assert.equal(file.meta.spawn.once, true);
});

test('preset loot: session card lists undisbursed presets and hides awarded ones', () => {
  const { game } = seededGame();
  const plan = { id: 's1', number: 1, title: 'Session 1', keyEvents: [] };
  let lines = DnD.sessionCardLines(game, plan).join('\n');
  assert.match(lines, /预设战利品/);
  assert.match(lines, /ember-greatsword/);

  const res = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    preset_id: 'ember-greatsword'
  }, { content: CONTENT });
  assert.equal(res.ok, true, res.result);

  lines = DnD.sessionCardLines(game, plan).join('\n');
  assert.doesNotMatch(lines, /ember-greatsword/);
});

test('preset loot: awarding copies preset values and blocks once-only repeats', () => {
  const { game } = seededGame();
  const res = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    preset_id: 'ember-greatsword'
  }, { content: CONTENT });
  assert.equal(res.ok, true, res.result);

  const item = game.characters.kael.inventory.find((entry) => entry.name === 'Ember Greatsword');
  assert.ok(item);
  assert.equal(item.slot, 'weapon');
  assert.equal(item.damage, '2d6');
  assert.equal(item.damageType, 'slashing');
  assert.equal(item.tier, 2);
  assert.equal(item.weaponType, 'greatsword');
  assert.equal(item.weaponProperties.join(','), 'heavy,two-handed');
  assert.equal(JSON.stringify(item.requirements), JSON.stringify({ attributes: { str: 13 } }));
  assert.equal(item.effects.length, 1);
  assert.equal(item.effects[0].value, '+1');
  assert.equal(item.price, 400);
  assert.match(item.description, /余温/);
  assert.equal(item.presetId, 'ember-greatsword');
  assert.equal(item.source, 'scenario');
  assert.equal(item.equipped, false);
  assert.equal(game.state.lootAwards['ember-greatsword'].to, 'kael');

  const again = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    preset_id: 'ember-greatsword'
  }, { content: CONTENT });
  assert.equal(again.ok, false);
  assert.match(again.result, /已发放/);
});

test('preset loot: preset equipped:true is still awarded unequipped', () => {
  const seed = itemSeed();
  seed.meta.item.equipped = true;
  const { game } = seededGame(seed);
  const res = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    preset_id: 'ember-greatsword'
  }, { content: CONTENT });
  assert.equal(res.ok, true, res.result);
  const item = game.characters.kael.inventory.find((entry) => entry.name === 'Ember Greatsword');
  assert.equal(item.equipped, false);
  assert.match(res.result, /added/);
  assert.doesNotMatch(res.result, /\(equipped\)/);
});

test('preset loot: award state survives a real world_write replace', () => {
  const { game } = seededGame();
  const first = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    preset_id: 'ember-greatsword'
  }, { content: CONTENT });
  assert.equal(first.ok, true, first.result);

  const pathValue = 'world/items/ember-greatsword.md';
  const file = game.worldFs.files[pathValue];
  DnD.worldWrite(game, {
    path: pathValue,
    kind: 'item',
    title: 'Rewritten Ember',
    summary: 'Rewritten file',
    body: 'The DM replaced this file.',
    base_rev: file.rev,
    mode: 'replace',
    meta: { item: { name: 'Other Item', slot: 'weapon' }, spawn: { once: true } }
  }, { internal: true });
  assert.equal(game.worldFs.files[pathValue].meta.item.name, 'Other Item');

  const again = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    preset_id: 'ember-greatsword'
  }, { content: CONTENT });
  assert.equal(again.ok, false);
  assert.match(again.result, /已发放/);
  assert.ok(game.state.lootAwards['ember-greatsword']);
});

test('preset loot: once:false presets can repeat and count awards', () => {
  const repeatable = itemSeed();
  repeatable.id = 'merchant-kit';
  repeatable.meta.spawn = { source: 'merchant', trigger: '商人常备', sessionId: 's1', once: false };
  const { game } = seededGame(repeatable);

  const first = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    preset_id: 'merchant-kit'
  }, { content: CONTENT });
  assert.equal(first.ok, true, first.result);
  const second = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    preset_id: 'merchant-kit'
  }, { content: CONTENT });
  assert.equal(second.ok, true, second.result);
  assert.equal(game.state.lootAwards['merchant-kit'].count, 2);
});

test('preset loot: unknown ids and archived files are rejected', () => {
  const game = sampleGame();
  const missing = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    preset_id: 'does-not-exist'
  }, { content: CONTENT });
  assert.equal(missing.ok, false);
  assert.match(missing.result, /预设物品不存在/);

  const { game: archivedGame } = seededGame();
  DnD.worldArchive(archivedGame, { path: 'world/items/ember-greatsword.md' }, { internal: true });
  const archived = DnD.executeTool(archivedGame, 'inventory', {
    action: 'add',
    character_id: 'kael',
    preset_id: 'ember-greatsword'
  }, { content: CONTENT });
  assert.equal(archived.ok, false);
  assert.match(archived.result, /已归档/);
});

test('preset loot: malformed preset requirements are rejected at award time', () => {
  const stringRequirements = itemSeed();
  stringRequirements.meta.item.requirements = 'STR 30';
  const { game } = seededGame(stringRequirements);
  const res = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'kael',
    preset_id: 'ember-greatsword'
  }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /requirements 无效/);
  assert.equal(game.characters.kael.inventory.length, 0);

  const unknownKey = itemSeed();
  unknownKey.id = 'unknown-key-item';
  unknownKey.meta.item.requirements = { attributes: { luck: 10 } };
  const { game: unknownGame } = seededGame(unknownKey);
  const unknown = DnD.executeTool(unknownGame, 'inventory', {
    action: 'add',
    character_id: 'kael',
    preset_id: 'unknown-key-item'
  }, { content: CONTENT });
  assert.equal(unknown.ok, false);
  assert.match(unknown.result, /未知属性需求键/);
});

test('preset loot: lootAwards survive campaign normalization', () => {
  const game = sampleGame();
  game.state.lootAwards = { ember: { at: '2026-12-11T00:00:00.000Z', to: 'kael', itemId: 'item-1', count: 2 } };
  const normalized = DnD.ensureCampaign(game.state);
  assert.equal(normalized.lootAwards.ember.to, 'kael');
  assert.equal(normalized.lootAwards.ember.itemId, 'item-1');
  assert.equal(normalized.lootAwards.ember.count, 2);
  assert.equal(JSON.stringify(DnD.ensureCampaign({}).lootAwards), '{}');
});

test('preset loot: scenario normalize keeps worldSeed.items', () => {
  const storage = new Map();
  const { context } = loadCore({
    Blob,
    Response,
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key)
    },
    __DND_CONTENT__: CONTENT
  });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', 'scenario.js'), 'utf8'), context);
  const scenario = context.DnD.Scenario.normalize({
    title: 'Preset Loot Scenario',
    worldSeed: { items: [itemSeed()] }
  });
  assert.equal(scenario.worldSeed.items.length, 1);
  assert.equal(scenario.worldSeed.items[0].kind, 'item');
  assert.equal(scenario.worldSeed.items[0].meta.item.damage, '2d6');

  const high = itemSeed();
  high.meta.item.tier = 5;
  high.meta.item.damage = 'sharp';
  const check = context.DnD.Scenario.validate({
    title: 'Preset Loot Scenario',
    premise: 'A test premise.',
    level: { min: 1, max: 3 },
    files: { 'dm/adventure.md': 'A'.repeat(250) },
    worldSeed: { items: [high] }
  });
  assert.equal(check.ok, true);
  assert.ok(check.warnings.some((warning) => /高于剧本等级/.test(warning)));
  assert.ok(check.warnings.some((warning) => /damage 不是合法骰式/.test(warning)));
});
