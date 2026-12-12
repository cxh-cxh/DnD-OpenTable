import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readScenarioPackage } from '../tools/scenario-package.mjs';
import { loadWebModules } from './helpers/js-modules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'library', 'scenarios', 'siege');

function storage() {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key)
  };
}

test('siege: package validates and maps into the workflow', async () => {
  const { scenario, warnings } = await readScenarioPackage(DIR);
  const ctx = loadWebModules({ localStorage: storage() });
  const result = ctx.DnD.Scenario.validate(scenario);
  assert.equal(result.ok, true, result.problems.join('\n'));
  assert.equal(result.scenario.level.min, 1);
  assert.equal(result.scenario.level.max, 8);
  assert.match(result.scenario.playerIdentity, /自由人/);
  assert.match(result.scenario.playerIdentity, /Oswin Tarr 同级/);
  assert.match(result.scenario.playerIdentity, /不能强行安排/);
  assert.match(result.scenario.start.currentLocation, /South Gate/);
  assert.match(result.scenario.start.opening, /南门/);
  assert.doesNotMatch(result.scenario.start.opening, /Greyford Hall 的桌上/);
  assert.match(scenario.seed.dmNotes, /开场固定在 South Gate/);
  assert.match(scenario.files['dm/adventure.md'], /开场硬规定/);
  assert.match(scenario.files['dm/screen.md'], /第一幕固定在 South Gate/);
  assert.match(scenario.files['dm/screen.md'], /Greyford 自由人/);
  assert.match(scenario.files['dm/screen.md'], /与守备队长 Oswin Tarr \*\*同级\*\*/);
  assert.match(scenario.files['dm/screen.md'], /不能强行安排/);
  assert.match(scenario.files['players/commission.md'], /Greyford 自由人/);
  assert.match(scenario.files['players/commission.md'], /同级/);
  assert.match(scenario.files['players/commission.md'], /不得强行安排/);
  assert.match(scenario.seed.dmNotes, /自由人/);
  assert.match(scenario.files['dm/screen.md'], /玩家节奏/);
  assert.match(scenario.files['dm/screen.md'], /接下来你们想去哪里/);
  assert.match(scenario.files['dm/screen.md'], /事件 → 完成 → 收束 → 下一事件/);
  assert.match(scenario.files['dm/screen.md'], /背景描写暗示威胁/);
  assert.match(scenario.files['dm/screen.md'], /不要把下一个事件直接推到玩家面前/);
  assert.match(scenario.files['dm/adventure.md'], /每场收束后回到 hub/);
  assert.match(scenario.files['dm/adventure.md'], /叙事节奏/);
  assert.ok(scenario.files['dm/world.md'], 'dm/world.md exists');
  assert.match(scenario.files['dm/world.md'], /第 1 天结束时 `siege` 应在 1–3/);
  assert.match(scenario.files['dm/world.md'], /单次桥头冲突/);
  assert.match(scenario.files['dm/screen.md'], /单次桥头冲突/);
  assert.match(scenario.files['dm/adventure.md'], /单次桥头冲突/);
  assert.equal(result.scenario.sessionPlan.length, 1);
  assert.equal(result.scenario.sessionPlan[0].id, 's1-siege');
  assert.equal(result.scenario.sessionPlan[0].nextId, '');
  assert.ok(Object.keys(scenario.files).some((p) => p.startsWith('dm/sites/')));
  assert.equal(warnings.length, 0);

  // Structural contract: hub + 10 sites in outline; town facilities stay in
  // worldSeed and are filtered out by draftFromScenario.
  assert.equal(result.scenario.worldSeed.locations.length, 24);
  assert.ok(result.scenario.worldSeed.routes.length >= 8);
  assert.ok(result.scenario.worldSeed.items.length >= 10);
  assert.ok(result.scenario.seed.books.length >= 10);
  assert.equal(Object.keys(result.scenario.seed.clocks).length, 4);
  assert.equal(result.scenario.seed.clocks.siege.max, 20);
  assert.equal(
    result.scenario.seed.quests.map((q) => q.id).sort().join(','),
    'defend-greyford,reforge-dawnbreak',
    'only the two main quests are published at start'
  );
  assert.equal(result.scenario.seed.quests.some((q) => q.id === 'blacksmith-star-iron'), false);
  assert.equal(result.scenario.seed.quests.some((q) => q.id === 'break-morkan-ash'), false);
  assert.match(scenario.files['dm/side-quests.md'], /不在 `seed\.quests` 里/);
  assert.match(scenario.files['dm/side-quests.md'], /quest add/);
  assert.equal(
    result.scenario.start.items.map((item) => item.id).sort().join(','),
    'start-commission,start-council-credit,start-ferry-token'
  );
  assert.equal(result.scenario.start.itemRecipients, 'human');
  assert.match(result.scenario.start.items.find((item) => item.id === 'start-commission').description, /Ironcliff Council/);
  assert.match(result.scenario.start.items.find((item) => item.id === 'start-council-credit').description, /50 gp/);
  assert.equal(
    result.scenario.seed.quests.some((q) => /护命匣/.test(`${q.title} ${q.objective}`)),
    false,
    'initial player-visible quests must not reveal the phylactery'
  );

  const handouts = result.scenario.worldSeed.handouts;
  const handoutText = handouts.map((h) => h.body).join('\n');
  assert.doesNotMatch(handoutText, /（假）|（危险）/);
  assert.match(handoutText, /不矜[\s\S]{0,20}护民/);
  assert.doesNotMatch(handoutText, /守土[\s\S]{0,20}护民[\s\S]{0,20}不矜/);
  for (const handout of handouts) {
    const playerFile = scenario.files[`players/${handout.id}.md`];
    if (playerFile) assert.equal(handout.body.trim(), playerFile.trim(), `${handout.id} handout matches its player file`);
  }

  const spawnQuestIds = result.scenario.worldSeed.items
    .map((item) => item.meta?.spawn?.questId)
    .filter(Boolean);
  for (const id of spawnQuestIds) {
    assert.ok(result.scenario.seed.quests.some((q) => q.id === id), `spawn quest ${id} resolves`);
  }
  const blade = result.scenario.worldSeed.items.find((item) => item.id === 'star-iron-blade');
  assert.equal(blade.meta.spawn.questId, '');
  assert.match(blade.meta.spawn.trigger, /Dagna/);
  assert.equal(blade.meta.item.damage, '1d8+1');

  assert.equal(
    result.scenario.worldSeed.items.length,
    scenario.worldSeed.items.length,
    'validation keeps every preset item (worldSeed per-kind cap is not exceeded)'
  );
  assert.equal(
    result.scenario.worldSeed.handouts.length,
    scenario.worldSeed.handouts.length,
    'validation keeps every handout'
  );
  const worldSeedTotal = (seed) => Object.values(seed).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0);
  assert.equal(
    worldSeedTotal(result.scenario.worldSeed),
    worldSeedTotal(scenario.worldSeed),
    'worldSeed total cap is not exceeded'
  );
  const itemById = new Map(result.scenario.worldSeed.items.map((item) => [item.id, item]));
  const gearTiers = new Set(
    result.scenario.worldSeed.items
      .filter((item) => item.meta?.item?.slot)
      .map((item) => item.meta.item.tier)
  );
  assert.deepEqual([...gearTiers].sort((a, b) => a - b), [1, 2, 3, 4], 'equipment spans tier 1–4');
  for (const id of [
    'greyford-watch-spear',
    'boiled-leather-cuirass',
    'militia-shield',
    'silvered-longsword',
    'potion-of-healing',
    'oathsworn-chain',
    'dagnas-battleaxe',
    'star-iron-warblade',
    'silver-birch-warbow',
    'oathkeeper-plate',
    'dawnbreak-false'
  ]) {
    assert.ok(itemById.has(id), `${id} is a preset item`);
  }
  assert.equal(itemById.get('potion-of-healing').meta.item.heal, '2d4+2');
  assert.equal(itemById.get('potion-of-healing').meta.spawn.once, false);
  assert.equal(itemById.get('star-iron-warblade').meta.item.damage, '1d8+2');
  assert.equal(itemById.get('silver-birch-warbow').meta.item.damage, '1d8+2');
  assert.equal(itemById.get('oathkeeper-plate').meta.item.requirements.attributes.str, 15);
  assert.equal(itemById.get('dawnbreak-false').meta.item.damage, '1d8+1');

  const dawnbreak = itemById.get('dawnbreak-reforged');
  assert.ok(dawnbreak, 'Dawnbreak is a preset item');
  assert.equal(dawnbreak.meta.item.slot, 'weapon');
  assert.equal(dawnbreak.meta.item.weaponType, 'longsword');
  assert.equal(dawnbreak.meta.item.damage, '1d8+2');
  assert.ok(dawnbreak.meta.item.effects.some((effect) => effect.kind === 'attack' && effect.value === '+2'));
  assert.ok(dawnbreak.meta.item.effects.some((effect) => /\+1d8 radiant/.test(effect.value) && /亡灵/.test(effect.note)));
  assert.ok(dawnbreak.meta.item.effects.some((effect) => effect.kind === 'save' && effect.target === 'fear'));
  assert.ok(
    dawnbreak.meta.item.effects.some(
      (effect) => effect.value === 'Dawnbrand vs Morkan Ash' && /Morkan Ash/.test(effect.note)
    ),
    'Dawnbreak has a unique effect against Morkan Ash'
  );
  const normalizedDawnbreak = ctx.DnD.normalizeInventoryItem(dawnbreak.meta.item);
  assert.ok(normalizedDawnbreak, 'Dawnbreak normalizes as a real inventory item');
  assert.equal(normalizedDawnbreak.slot, 'weapon');
  assert.equal(normalizedDawnbreak.damage, '1d8+2');
  assert.equal(normalizedDawnbreak.damageType, 'radiant');
  assert.ok(normalizedDawnbreak.effects.length >= 4);
  assert.ok(scenario.files['dm/equipment.md'], 'equipment ladder is included');
  assert.match(scenario.files['dm/equipment.md'], /tier 1–4/);
  assert.match(scenario.files['dm/equipment.md'], /DAWNBREAK|Dawnbreak/);
  assert.match(scenario.files['dm/equipment.md'], /Dawnbrand/);
  assert.match(scenario.files['dm/reforging.md'], /\+2 longsword/);
  assert.match(scenario.files['dm/reforging.md'], /九块拼图/);
  assert.match(scenario.files['dm/reforging.md'], /隐喻/);
  assert.ok(scenario.files['dm/economy.md'], 'economy rules are included');
  assert.match(scenario.files['dm/economy.md'], /50 gp\/人/);
  assert.match(scenario.files['dm/economy.md'], /打工/);
  assert.match(scenario.files['dm/economy.md'], /反刷钱/);
  assert.match(scenario.files['dm/economy.md'], /不是完整职业列表/);
  assert.match(scenario.seed.dmNotes, /剧本没有覆盖到的玩家行为/);
  assert.match(scenario.seed.dmNotes, /自行添加合理的装备/);
  assert.match(scenario.seed.dmNotes, /玩家明确接受 NPC 的具体委托/);
  assert.match(scenario.files['dm/side-quests.md'], /立即 `quest add` 为 `active`/);
  assert.match(scenario.files['dm/adventure.md'], /剧本没有覆盖到的行为/);
  assert.match(scenario.files['dm/screen.md'], /按常识和世界设定自行裁决/);
  assert.equal(result.scenario.seed.flags.councilStipend.perMember, 50);
  assert.equal(result.scenario.seed.flags.councilStipend.periodDays, 5);
  assert.equal(result.scenario.seed.flags.greyfordDefenseFund, 100);
  for (const id of ['job-board', 'forge-rubbing']) {
    assert.ok(result.scenario.worldSeed.handouts.some((handout) => handout.id === id), `${id} handout is included`);
    assert.ok(scenario.files[`players/${id}.md`], `${id} player file is included`);
  }
  const birchHunt = result.scenario.seed.books.find((book) => book.id === 'silver-birch-hunt');
  assert.ok(birchHunt.discoveries.some((discovery) => discovery.id === 'metaphor-decoding'));
  const forgeLedger = result.scenario.seed.books.find((book) => book.id === 'beacon-forge-ledger');
  assert.ok(forgeLedger.discoveries.some((discovery) => discovery.id === 'oath-ring-clue'));
  const assaultEvents = result.scenario.sessionPlan[0].keyEvents.filter((event) => event.id.startsWith('s1-assault') || event.id === 's1-final-assault');
  assert.equal(assaultEvents.length, 6);
  for (const event of assaultEvents) assert.doesNotMatch(event.trigger, /远征/);
  assert.ok(scenario.files['dm/enemy-operations.md'], 'enemy operations rules are included');
  assert.match(scenario.files['dm/enemy-operations.md'], /自然增长/);
  assert.match(scenario.files['dm/enemy-operations.md'], /2–3 天/);
  assert.match(scenario.files['dm/enemy-operations.md'], /4–5 天/);
  assert.match(scenario.files['dm/adventure.md'], /自然增长/);
  const final = assaultEvents.find((event) => event.id === 's1-final-assault');
  assert.doesNotMatch(final.trigger, /重铸[^。]{0,20}(后|压上)/);
  assert.match(final.trigger, /siege 20|ritual 6/);
  const reforging = result.scenario.sessionPlan[0].keyEvents.find((event) => event.id === 's1-reforging');
  assert.match(reforging.description, /不会触发总攻/);
  const scroll = result.scenario.worldSeed.items.find((item) => item.id === 'revivify-scroll');
  assert.ok(scroll, 'revivify scroll is a preset item');
  assert.equal(scroll.meta.spawn.source, 'exploration');
  assert.match(scroll.meta.spawn.trigger, /99/);
  assert.equal(scroll.meta.spawn.once, true);
  assert.ok(scenario.files['dm/resurrection.md'], 'resurrection rules are included');
  assert.ok(scenario.files['dm/militia.md'], 'militia abstraction rules are included');
  const wardenShield = result.scenario.worldSeed.items.find((item) => item.id === 'wardens-shield');
  assert.ok(wardenShield, "Warden's Shield is a preset item");
  assert.equal(wardenShield.meta.spawn.location, 'mist-barrows');
  assert.doesNotMatch(
    scenario.files['dm/sites/old-mine.md'],
    /星铁匣需要星铁钥匙/,
    'the deep-vault chest does not require a key that is inside it'
  );
  assert.doesNotMatch(
    scenario.files['dm/lock-key.md'],
    /Warden's Bone[^\n]*炉心封印/,
    "Warden's Bone is a sword/ritual component, not the forge lock"
  );

  const workflow = ctx.DnD.ScenarioWorkflow;
  const draft = workflow.draftFromScenario(scenario);
  assert.equal(draft.brief.structure, 'open');
  assert.equal(draft.stages.outline.data.locations.length, 11);
  assert.equal(draft.stages.outline.data.npcs.length, 24);
  assert.ok(draft.stages.outline.data.npcs.some((n) => n.id === 'mara-vane' && n.locationId === 'greyford'));
  assert.ok(draft.stages.world.data.worldSeed.locations.some((l) => l.id === 'greyford-hall'));
  assert.ok(!draft.stages.outline.data.locations.some((l) => l.id === 'greyford-hall'));

  const review = workflow.validateDraft(draft);
  assert.equal(review.ok, true, review.problems.join('\n'));

  for (const [file, body] of Object.entries(scenario.files)) {
    if (!file.startsWith('players/')) continue;
    assert.doesNotMatch(body, /【DM】|<secret>/, `${file} leaks a DM marker`);
  }

  const game = ctx.DnD.Scenario.toGame(scenario);
  assert.match(game.state.world.currentLocation, /South Gate/);
  assert.equal(game.state.quests.map((quest) => quest.id).sort().join(','), 'defend-greyford,reforge-dawnbreak');
  assert.equal(game.state.flags.councilStipend.perMember, 50);
  assert.equal(game.state.flags.greyfordDefenseFund, 100);
  const mara = game.state.npcs.find((npc) => npc.id === 'mara-vane');
  assert.ok(mara, 'Mara Vane is seeded as an NPC');
  assert.ok(mara.location, 'seeded NPC location is non-empty');
  assert.match(mara.location, /Greyford/i);
});

test('siege: opening items land in the main human inventory', async () => {
  const { scenario } = await readScenarioPackage(DIR);
  const ctx = loadWebModules({ localStorage: storage() });
  const card = ctx.DnD.Character.normalize({
    name: 'Kael',
    race: 'Human',
    class: 'Fighter',
    level: 1,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
    combat: { ac: 16, speed: 30, hp: { current: 12, max: 12, temp: 0 }, hitDice: { total: '1d10', remaining: 1 } },
    equipment: []
  });
  const game = ctx.DnD.Adapt.toGame(scenario, [{ card, controller: 'human' }]);
  const human = game.characters[game.activeCharacterId];
  const names = human.inventory.map((item) => item.name);
  assert.ok(names.includes('Ironcliff Council Commission'));
  assert.ok(names.includes('Council Letter of Credit'));
  assert.ok(names.includes('Greyford Ferry Token'));
  assert.ok(human.equipment.includes('Ironcliff Council Commission'));
});
