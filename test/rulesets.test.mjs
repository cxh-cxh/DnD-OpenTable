import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key)
  };
}

function loadModules() {
  const storage = makeStorage();
  const { DnD, context } = loadCore({
    Blob,
    Response,
    DecompressionStream,
    localStorage: storage,
    __DND_CONTENT__: { files: {} }
  });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', 'scenario.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', 'character.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', 'adapt.js'), 'utf8'), context);
  return { DnD, context };
}

const { DnD } = loadModules();

test('rulesets: the dnd5e pack supplies the legacy 5e constants', () => {
  const pack = DnD.Ruleset.get('dnd5e');
  assert.ok(pack);
  assert.equal(DnD.Ruleset.default().id, 'dnd5e');
  assert.equal(DnD.ABILITY_KEYS.join(','), pack.attributes.map((attr) => attr.key).join(','));
  assert.equal(DnD.SKILLS.join(','), Object.keys(pack.skills).join(','));
  assert.equal(DnD.CLASS_HIT_DICE.fighter, 10);
  assert.equal(DnD.XP_THRESHOLDS.length, 20);
  assert.equal(DnD.DM_PROTOCOL, pack.prompts.dm);
  assert.match(DnD.Ruleset.agentBrief('dnd5e'), /D&D 5e SRD/);
});

test('rulesets: dnd5e carries an original global worldview prompt', () => {
  const { DnD } = loadCore();
  const pack = DnD.Ruleset.get('dnd5e');
  assert.ok(pack.prompts.worldview);
  assert.match(pack.prompts.worldview, /黑沼|Blackmarsh/);
  assert.match(pack.prompts.worldview, /陨星山|丘陵/);
  assert.match(pack.prompts.worldview, /帝国/);
  assert.match(pack.prompts.worldview, /硬通货|商队|viz/);
  assert.match(pack.prompts.worldview, /Robert Conley/);
  assert.match(pack.prompts.worldview, /CC BY 4\.0/);
  assert.ok(pack.prompts.worldview.length >= 250);
  assert.ok(pack.prompts.worldview.length <= 350);
  assert.doesNotMatch(pack.prompts.worldview, /Faerûn|Forgotten Realms|Waterdeep/);
});

test('rulesets: ids default to dnd5e and unknown ids stay visible for validation', () => {
  assert.equal(DnD.Ruleset.normalizeId(''), 'dnd5e');
  assert.equal(DnD.Ruleset.normalizeId('CoC7e'), 'coc7e');
  assert.equal(DnD.Ruleset.get('coc7e'), null);
  assert.throws(() => DnD.Ruleset.assert('coc7e'), /unknown ruleset/);
  assert.equal(DnD.Ruleset.forGame({}).id, 'dnd5e');
});

test('rulesets: characters and campaigns carry a ruleset id', () => {
  const ch = DnD.newCharacter('kael', {
    name: 'Kael',
    class: 'Fighter',
    level: 1,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 }
  });
  assert.equal(ch.rulesetId, 'dnd5e');
  assert.equal(DnD.normalizeCharacter({ ...ch, rulesetId: 'coc7e' }).rulesetId, 'coc7e');

  const campaign = DnD.createCampaign({ name: 'Test', rulesetId: 'coc7e' });
  assert.equal(campaign.campaign.rulesetId, 'coc7e');
  assert.equal(campaign.campaign.system, 'D&D 5e SRD');

  const cocCharacter = DnD.newCharacter('investigator', {
    name: 'Investigator',
    class: 'Antiquarian',
    level: 1,
    abilities: { str: 10, dex: 10, con: 10, int: 14, wis: 12, cha: 10 },
    rulesetId: 'coc7e'
  });
  const game = DnD.createGame({
    state: campaign,
    scenario: { rulesetId: 'coc7e', title: 'Test' },
    characters: [cocCharacter]
  });
  assert.equal(game.rulesetId, 'coc7e');
  assert.equal(game.state.campaign.rulesetId, 'coc7e');
  assert.equal(game.characters.investigator.rulesetId, 'coc7e');
});

test('rulesets: DM prompt uses the active pack prompt', () => {
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Prompt Test' }),
    characters: []
  });
  const prompt = DnD.buildDMSystemPrompt({
    game,
    content: { files: {} },
    settings: { contextMode: 'compact', contentInjection: 'retrieval' }
  });
  assert.match(prompt, /# 规则包/);
  assert.match(prompt, /D&D 5e SRD（dnd5e v1）/);
  assert.ok(prompt.includes(DnD.DM_PROTOCOL));
});

test('rulesets: character and scenario validation expose unknown packs', () => {
  const card = {
    name: 'Kael',
    rulesetId: 'coc7e',
    race: 'Human',
    class: 'Fighter',
    level: 1,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 }
  };
  const character = DnD.Character.validate(card);
  assert.equal(character.character.rulesetId, 'coc7e');
  assert.ok(character.problems.some((problem) => /未知规则包/.test(problem)));

  const scenario = DnD.Scenario.validate({
    title: 'Test',
    premise: 'A test premise.',
    rulesetId: 'coc7e',
    files: { 'dm/adventure.md': `# Adventure\n\n${'A'.repeat(220)}` }
  });
  assert.equal(scenario.scenario.rulesetId, 'coc7e');
  assert.ok(scenario.problems.some((problem) => /未知规则包/.test(problem)));
});

test('rulesets: d20 checks use the pack modifier and DC', () => {
  const ch = DnD.newCharacter('kael', {
    name: 'Kael',
    class: 'Fighter',
    level: 1,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
    skills: ['athletics']
  });
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Check Test' }),
    characters: [ch]
  });
  const success = DnD.resolveCheck(game, game.characters.kael, {
    skill: 'athletics',
    dc: 15,
    reason: 'Athletics check',
    rng: () => 10
  });
  assert.equal(success.kind, 'd20_vs_dc');
  assert.equal(success.modifier, 5);
  assert.equal(success.total, 15);
  assert.equal(success.success, true);

  const failure = DnD.resolveCheck(game, game.characters.kael, {
    skill: 'athletics',
    dc: 15,
    reason: 'Athletics check',
    rng: () => 5
  });
  assert.equal(failure.total, 10);
  assert.equal(failure.success, false);

  const critical = DnD.resolveCheck(game, game.characters.kael, {
    skill: 'athletics',
    dc: 15,
    reason: 'Athletics check',
    rng: () => 20
  });
  assert.equal(critical.critical, 'natural-20');
  assert.equal(critical.success, true);
});

test('rulesets: d100 roll-under checks use the pack target and difficulty', () => {
  DnD.Ruleset.register({
    id: 'test-d100',
    name: 'Test d100',
    version: 1,
    attributes: [{ key: 'str', label: 'STR' }],
    check: {
      kind: 'd100_under',
      dice: '1d100',
      difficulty: { regular: 1, hard: 0.5, extreme: 0.2 },
      critical: { low: 1, high: 96 }
    }
  });
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'd100 Test', rulesetId: 'test-d100' }),
    characters: []
  });
  const investigator = DnD.normalizeCharacter({
    id: 'ivy',
    rulesetId: 'test-d100',
    name: 'Ivy',
    skills: { spot_hidden: 60 },
    abilities: { str: 50, dex: 50, con: 50, int: 50, wis: 50, cha: 50 }
  });
  game.characters.ivy = investigator;
  game.state.party.push('ivy');

  const regular = DnD.resolveCheck(game, investigator, { skill: 'spot_hidden', rng: () => 30 });
  assert.equal(regular.kind, 'd100_under');
  assert.equal(regular.effectiveTarget, 60);
  assert.equal(regular.success, true);

  const hard = DnD.resolveCheck(game, investigator, { skill: 'spot_hidden', difficulty: 'hard', rng: () => 30 });
  assert.equal(hard.effectiveTarget, 30);
  assert.equal(hard.success, true);

  const extreme = DnD.resolveCheck(game, investigator, { skill: 'spot_hidden', difficulty: 'extreme', rng: () => 30 });
  assert.equal(extreme.effectiveTarget, 12);
  assert.equal(extreme.success, false);
});

test('rulesets: natural 20/1 are narrative tags for d20 checks', () => {
  const ch = DnD.newCharacter('kael', {
    name: 'Kael',
    class: 'Fighter',
    level: 1,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
    skills: ['athletics']
  });
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Nat Test' }),
    characters: [ch]
  });
  const nat20 = DnD.resolveCheck(game, game.characters.kael, {
    skill: 'athletics',
    dc: 30,
    reason: 'Nat 20 below DC',
    rng: () => 20
  });
  assert.equal(nat20.success, false);
  assert.equal(nat20.critical, 'natural-20');
  assert.equal(nat20.label, '失败');
  assert.equal(DnD.rollOutcome(nat20.record, nat20.result).label, '失败');

  const nat1 = DnD.resolveCheck(game, game.characters.kael, {
    skill: 'athletics',
    dc: 1,
    reason: 'Nat 1 above DC',
    rng: () => 1
  });
  assert.equal(nat1.success, true);
  assert.equal(nat1.critical, 'natural-1');
  assert.equal(nat1.label, '成功');
  assert.equal(DnD.rollOutcome(nat1.record, nat1.result).label, '成功');
});

test('rulesets: d20 checks require a DC and use the pack skill map', () => {
  DnD.Ruleset.register({
    id: 'test-d20',
    name: 'Test d20',
    version: 1,
    attributes: [
      { key: 'str', label: 'STR' },
      { key: 'int', label: 'INT' }
    ],
    skills: { lore: 'int' },
    check: {
      kind: 'd20_vs_dc',
      dice: '1d20',
      attributeModifier: 'ability',
      difficulty: { medium: 15 }
    }
  });
  const sage = DnD.newCharacter('sage', {
    name: 'Sage',
    rulesetId: 'test-d20',
    class: 'Scholar',
    level: 1,
    abilities: { str: 10, dex: 10, con: 10, int: 20, wis: 10, cha: 10 }
  });
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'd20 Pack', rulesetId: 'test-d20' }),
    characters: [sage]
  });
  const check = DnD.resolveCheck(game, game.characters.sage, {
    skill: 'lore',
    dc: 15,
    reason: 'Lore check',
    rng: () => 10
  });
  assert.equal(check.modifier, 5);
  assert.equal(check.total, 15);
  assert.equal(check.success, true);

  const noDc = DnD.resolveCheck(game, game.characters.sage, { skill: 'lore', reason: 'No DC' });
  assert.equal(noDc.success, null);
  assert.equal(noDc.label, '');
  assert.throws(
    () => DnD.resolveCheck(game, game.characters.sage, { skill: 'missing', dc: 15 }),
    /unknown skill/
  );
  assert.throws(
    () => DnD.resolveCheck(game, game.characters.sage, { skill: 'lore', attribute: 'int', dc: 15 }),
    /only one/
  );

  const blocked = DnD.executeTool(game, 'roll_check', {
    character_id: 'sage',
    skill: 'lore',
    reason: 'No DC'
  }, { rng: () => 10 });
  assert.equal(blocked.ok, false);
  assert.match(blocked.result, /dc|difficulty/i);
});

test('rulesets: meta and table-talk locks block roll_check', () => {
  assert.equal(DnD.metaBlockedTool('roll_check'), 'roll_check');
  assert.equal(DnD.tableTalkBlockedTool('roll_check'), 'roll_check');
});

test('rulesets: createGame and Scenario.createState propagate the ruleset', () => {
  DnD.Ruleset.register({
    id: 'test-propagate',
    name: 'Test Propagate',
    version: 1,
    attributes: [{ key: 'str', label: 'STR' }]
  });
  const state = DnD.createCampaign({ name: 'Propagation' });
  const game = DnD.createGame({ state, rulesetId: 'test-propagate', characters: [] });
  assert.equal(game.rulesetId, 'test-propagate');
  assert.equal(game.state.campaign.rulesetId, 'test-propagate');
  assert.equal(game.state.campaign.system, 'Test Propagate');

  const fromScenario = DnD.createGame({
    scenario: { rulesetId: 'test-propagate' },
    characters: []
  });
  assert.equal(fromScenario.rulesetId, 'test-propagate');
  assert.equal(fromScenario.state.campaign.rulesetId, 'test-propagate');
  assert.equal(fromScenario.state.campaign.system, 'Test Propagate');

  const scenarioState = DnD.Scenario.createState({
    title: 'Ruleset scenario',
    premise: 'A test premise.',
    rulesetId: 'test-propagate'
  });
  assert.equal(scenarioState.campaign.rulesetId, 'test-propagate');
  assert.equal(scenarioState.campaign.system, 'Test Propagate');

  const legacy = DnD.createGame({
    state: DnD.createCampaign({ name: 'Legacy' }),
    characters: []
  });
  legacy.rulesetId = 'test-propagate';
  legacy.state.campaign.rulesetId = 'dnd5e';
  legacy.state.campaign.system = 'D&D 5e SRD';
  const loaded = DnD.ensureGame(legacy);
  assert.equal(loaded.rulesetId, 'test-propagate');
  assert.equal(loaded.state.campaign.rulesetId, 'test-propagate');
  assert.equal(loaded.state.campaign.system, 'Test Propagate');
});

test('rulesets: game creation and tools refuse ruleset mutation', () => {
  const dnd = DnD.newCharacter('kael', {
    name: 'Kael',
    class: 'Fighter',
    level: 1,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 }
  });
  assert.throws(
    () => DnD.createGame({
      state: DnD.createCampaign({ name: 'Mismatch', rulesetId: 'test-propagate' }),
      characters: [dnd]
    }),
    /规则包/
  );

  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Guarded' }),
    characters: [dnd]
  });
  const stateWrite = DnD.executeTool(game, 'set_state', {
    path: 'campaign.rulesetId',
    value: 'test-propagate'
  });
  assert.equal(stateWrite.ok, false);
  assert.match(stateWrite.result, /rulesetId/);

  const characterWrite = DnD.executeTool(game, 'character', {
    action: 'set',
    id: 'kael',
    path: 'rulesetId',
    value: 'test-propagate'
  });
  assert.equal(characterWrite.ok, false);
  assert.match(characterWrite.result, /rulesetId/);

  game.characters.kael.rulesetId = 'test-propagate';
  const loaded = DnD.ensureGame(game);
  assert.equal(loaded.meta.rulesetMismatches.join(','), 'kael:test-propagate');

  const ghostGame = DnD.createGame({
    state: DnD.createCampaign({ name: 'Ghost', rulesetId: 'ghost' }),
    characters: []
  });
  assert.throws(
    () => DnD.Character.attachToGame(ghostGame, dnd, { controller: 'human' }),
    /未知规则包/
  );
});

test('rulesets: roll_check tool and DM protocol are wired', () => {
  assert.match(DnD.DM_PROTOCOL, /roll_check/);
  const ch = DnD.newCharacter('kael', {
    name: 'Kael',
    class: 'Fighter',
    level: 1,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
    skills: ['athletics']
  });
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Tool Test' }),
    characters: [ch]
  });
  const result = DnD.executeTool(game, 'roll_check', {
    character_id: 'kael',
    skill: 'athletics',
    dc: 15,
    reason: 'Athletics check'
  }, { rng: () => 10 });
  assert.equal(result.ok, true);
  assert.match(result.result, /成功/);
  assert.equal(result.check.modifier, 5);
});

test('rulesets: generic character attributes, resources and skills stay decoupled', () => {
  DnD.Ruleset.register({
    id: 'test-generic',
    name: 'Generic Modern',
    version: 1,
    attributes: [
      { key: 'str', label: 'STR', min: 1, max: 100, default: 50 },
      { key: 'sanity', label: 'SAN', min: 0, max: 100, default: 50 }
    ],
    resources: [
      { key: 'hp', label: 'HP', min: 0 },
      { key: 'sanity', label: 'SAN', min: 0, max: 100 }
    ]
  });
  const ch = DnD.newCharacter('investigator', {
    name: 'Investigator',
    rulesetId: 'test-generic',
    attributes: { str: 60, sanity: 70 },
    resources: { sanity: { current: 5, max: 10 } },
    skills: { spot_hidden: 60 }
  });
  assert.equal(ch.rulesetId, 'test-generic');
  assert.equal(ch.attributes.str, 60);
  assert.equal(ch.attributes.sanity, 70);
  assert.deepEqual({ ...ch.resources.sanity }, { current: 5, max: 10, temp: 0 });
  assert.equal(ch.skills.spot_hidden, 60);

  const packet = DnD.characterPacket(ch);
  assert.match(packet, /SAN 5\/10/);
  assert.match(packet, /Spot_hidden 60/);
  assert.doesNotMatch(packet, /AC \?/);

  const before = ch.resources.hp.current;
  DnD.applyDamage(ch, 2);
  assert.equal(ch.resources.hp.current, Math.max(0, before - 2));
  assert.equal(ch.combat.hp.current, ch.resources.hp.current);

  const validated = DnD.Character.validate({
    name: 'Investigator',
    rulesetId: 'test-generic',
    attributes: { str: 60, sanity: 70 },
    resources: { hp: { current: 5, max: 5 }, sanity: { current: 5, max: 10 } },
    skills: { spot_hidden: 60 }
  });
  assert.equal(validated.ok, true);
  const missing = DnD.Character.validate({
    name: 'Missing',
    rulesetId: 'test-generic',
    attributes: { str: 60 },
    resources: { hp: { current: 5, max: 5 } }
  });
  assert.ok(missing.problems.some((problem) => /sanity/.test(problem)));
});

test('rulesets: generic HP survives normalize and fresh attachment', () => {
  const raw = {
    name: 'Ivy',
    rulesetId: 'test-generic',
    attributes: { str: 60, sanity: 70 },
    resources: { hp: { current: 5, max: 20 }, sanity: { current: 5, max: 10 } },
    skills: { spot_hidden: 60 }
  };
  const card = DnD.Character.normalize(raw);
  assert.equal(card.resources.hp.current, 5);
  assert.equal(card.resources.hp.max, 20);
  assert.equal(card.combat.hp.current, 5);
  assert.equal(card.combat.hp.max, 20);

  const fresh = DnD.Character.toGameCharacter(card, { fresh: true });
  assert.equal(fresh.combat.hp.current, 20);
  assert.equal(fresh.combat.hp.max, 20);
  assert.equal(fresh.resources.hp.current, 20);
  assert.equal(fresh.resources.hp.max, 20);

  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Generic table', rulesetId: 'test-generic' }),
    characters: []
  });
  const attached = DnD.Character.attachToGame(game, card, { controller: 'human' });
  assert.equal(attached.resources.hp.max, 20);
  assert.equal(attached.resources.hp.current, 20);
  assert.equal(DnD.Adapt.progressionProblem(card), '');
});

test('rulesets: generic set paths normalize resources and keep mirrors in sync', () => {
  const ch = DnD.newCharacter('probe', {
    name: 'Probe',
    rulesetId: 'test-generic',
    attributes: { str: 60, sanity: 70 },
    resources: { sanity: { current: 5, max: 10 } }
  });
  DnD.setCharacterPath(ch, 'abilities.str', 55);
  assert.equal(ch.attributes.str, 55);
  DnD.setCharacterPath(ch, 'resources.sanity.current', 99);
  assert.equal(ch.resources.sanity.current, 10);
  assert.equal(ch.resources.sanity.max, 10);
  DnD.setCharacterPath(ch, 'resources', { ...ch.resources, hp: { current: 2, max: 7, temp: 0 } });
  assert.equal(ch.resources.hp.current, 2);
  assert.equal(ch.combat.hp.current, 2);
  assert.equal(ch.combat.hp.max, 7);
});

test('rulesets: generic level-up applies ASI to attributes', () => {
  const ch = DnD.newCharacter('ivy', {
    name: 'Ivy',
    rulesetId: 'test-generic',
    attributes: { str: 15, sanity: 70 },
    resources: { hp: { current: 10, max: 10 }, sanity: { current: 5, max: 10 } },
    skills: { spot_hidden: 60 },
    progression: {
      '2': {
        hp: 5,
        features: [],
        spells: { cantrips: [], known: [], slots: {} },
        asi: { str: 2 },
        subclass: '',
        choices: []
      }
    }
  });
  ch.xp = 300;
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Level table', rulesetId: 'test-generic' }),
    characters: [ch]
  });
  game.levelUps = [{
    id: 'lu-generic',
    characterId: 'ivy',
    status: 'pending',
    fromLevel: 1,
    toLevel: 2,
    choices: [],
    entry: { hp: 5, features: [], asi: { str: 2 } }
  }];
  DnD.applyLevelUp(game, 'lu-generic');
  assert.equal(game.characters.ivy.attributes.str, 17);
  assert.equal(game.characters.ivy.abilities.str, 17);
  assert.equal(game.characters.ivy.resources.hp.max, 15);
  assert.equal(game.characters.ivy.combat.hp.max, 15);
  assert.equal(game.characters.ivy.resources.hp.current, game.characters.ivy.combat.hp.current);
});

test('rulesets: generic prompts and concept survive parsing', () => {
  const card = DnD.Character.normalize({
    name: 'Ivy',
    rulesetId: 'test-generic',
    concept: 'A field researcher',
    attributes: { str: 60, sanity: 70 },
    resources: { hp: { current: 5, max: 5 } },
    skills: { spot_hidden: 60 }
  });
  assert.equal(card.card.concept, 'A field researcher');
  const review = DnD.Character.reviewPrompt(card, []);
  assert.match(review, /Generic Modern/);
  assert.doesNotMatch(review, /六项属性/);
  const interview = DnD.Character.interviewPrompt({
    session: { mode: 'scenario', scenario: { rulesetId: 'test-generic' }, preferences: {}, transcript: [], draft: {} },
    answer: 'A researcher'
  });
  assert.match(interview, /Generic Modern/);
  assert.doesNotMatch(interview, /种族与职业/);

  const legacy = DnD.Character.validate({
    name: 'Legacy generic',
    rulesetId: 'test-generic',
    abilities: { str: 60, sanity: 70 },
    resources: { hp: { current: 5, max: 5 } }
  });
  assert.equal(legacy.ok, true);
});

test('rulesets: character expert prompt follows the active pack', () => {
  const generic = DnD.Character.systemPrompt({ rulesetId: 'test-generic' });
  assert.match(generic, /Generic Modern/);
  assert.match(generic, /attributes/);
  assert.match(generic, /resources/);
  assert.doesNotMatch(generic, /六项属性/);
  const dnd = DnD.Character.systemPrompt({ rulesetId: 'dnd5e' });
  assert.match(dnd, /D&D 5e/);
});

test('rulesets: 5e compatibility mirrors attributes and hp resources', () => {
  const ch = DnD.newCharacter('kael', {
    name: 'Kael',
    class: 'Fighter',
    level: 1,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 }
  });
  assert.equal(ch.attributes.str, ch.abilities.str);
  assert.equal(ch.resources.hp.current, ch.combat.hp.current);
  DnD.setCharacterPath(ch, 'abilities.str', 18);
  assert.equal(ch.attributes.str, 18);
  DnD.setCharacterPath(ch, 'attributes', { ...ch.attributes, str: 20 });
  assert.equal(ch.attributes.str, 20);
  assert.equal(ch.abilities.str, 20);
  DnD.setCharacterPath(ch, 'resources.hp', { current: 3, max: 11, temp: 0 });
  assert.equal(ch.combat.hp.current, 3);
  assert.equal(ch.combat.hp.max, 11);
});

test('rulesets: adaptation readiness and game creation require matching packs', () => {
  const generic = DnD.Character.normalize({
    id: 'ivy',
    name: 'Ivy',
    rulesetId: 'test-generic',
    attributes: { str: 60, sanity: 70 },
    resources: { hp: { current: 5, max: 5 } },
    skills: { spot_hidden: 60 }
  });
  const dnd = DnD.newCharacter('kael', {
    name: 'Kael',
    class: 'Fighter',
    level: 1,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 }
  });
  const scenario = {
    id: 'ruleset-flow',
    title: 'Ruleset Flow',
    premise: 'A test.',
    rulesetId: 'test-generic',
    sessionPlan: [{ id: 's1', number: 1, title: 'S1' }]
  };
  const mismatchAdvice = DnD.Adapt.localAdvice(scenario, [{ card: dnd, controller: 'human' }]);
  assert.ok(mismatchAdvice.issues.some((issue) => issue.severity === 'blocker' && /规则包/.test(issue.title)));
  const readiness = DnD.Adapt.readiness(scenario, [{ card: dnd, controller: 'human' }]);
  assert.equal(readiness.ok, false);
  assert.ok(readiness.problems.some((problem) => /规则包/.test(problem) || /适配/.test(problem)));
  assert.throws(
    () => DnD.Adapt.toGame(scenario, [{ card: dnd, controller: 'human' }]),
    /规则包/
  );

  const game = DnD.Adapt.toGame(scenario, [{ card: generic, controller: 'human' }]);
  assert.equal(game.rulesetId, 'test-generic');
  assert.equal(game.meta.ruleset.id, 'test-generic');
  assert.equal(game.characters.ivy.rulesetId, 'test-generic');
});

test('rulesets: attaching a cross-ruleset character is rejected', () => {
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Table' }),
    characters: []
  });
  const matching = DnD.newCharacter('kael', {
    name: 'Kael',
    class: 'Fighter',
    level: 1,
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 }
  });
  const added = DnD.Character.attachToGame(game, matching, { controller: 'human' });
  assert.equal(added.rulesetId, 'dnd5e');

  const cross = DnD.newCharacter('mira', {
    name: 'Mira',
    class: 'Wizard',
    level: 1,
    abilities: { str: 8, dex: 12, con: 12, int: 16, wis: 12, cha: 10 },
    rulesetId: 'test-propagate'
  });
  assert.throws(
    () => DnD.Character.attachToGame(game, cross, { controller: 'ai' }),
    /规则包 test-propagate.*当前战役是 dnd5e/
  );
});
