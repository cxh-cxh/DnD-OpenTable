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
  assert.equal(critical.critical, 'critical-success');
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
    rulesetId: 'coc7e'
  });
  assert.throws(
    () => DnD.Character.attachToGame(game, cross, { controller: 'ai' }),
    /规则包 coc7e.*当前战役是 dnd5e/
  );
});
