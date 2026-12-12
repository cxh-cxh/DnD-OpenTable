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

function loadAdapt() {
  const storage = makeStorage();
  const { DnD, context } = loadCore({
    Blob,
    Response,
    localStorage: storage,
    __DND_CONTENT__: { files: {} }
  });
  for (const file of ['scenario.js', 'character.js', 'adapt.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', file), 'utf8'), context);
  }
  return { DnD, storage };
}

function sampleScenario(overrides = {}) {
  return {
    format: 'dnd-open-scenario',
    version: 1,
    id: 'clockwork-marsh',
    title: 'The Clockwork Marsh',
    premise: 'A marsh village loses an hour every night.',
    tone: 'Cold, damp, investigative.',
    level: { min: 1, max: 3 },
    players: '3–5',
    tags: ['mystery'],
    start: { currentLocation: 'Mirewatch', region: 'The Clockwork Marsh', opening: 'The bell rings thirteen times.' },
    files: {
      'dm/secrets.md': 'THE BELLKEEPER DID IT.',
      'players/handouts/notice.md': 'The gate closes at dusk.'
    },
    ...overrides
  };
}

function sampleCard(overrides = {}) {
  return {
    name: 'Kael Thorn',
    race: 'Human',
    class: 'Fighter',
    subclass: 'Battle Master',
    level: 1,
    background: 'Soldier',
    alignment: 'Lawful Good',
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
    proficiency: { saves: ['str', 'con'], skills: ['athletics', 'perception'], expertise: [], tools: [], languages: ['Common'] },
    combat: { ac: 18, speed: 30, hp: { current: 28, max: 28, temp: 0 }, hitDice: { total: '3d10', remaining: 3 } },
    attacks: [{ name: 'Longsword', bonus: 5, damage: '1d8+3 slashing' }],
    equipment: ['Longsword', 'Shield'],
    features: ['Second Wind'],
    spells: { ability: '', saveDC: 0, attackBonus: 0, cantrips: [], known: [], slots: {} },
    personality: { traits: 'Clean gear.', ideals: 'Protect the squad.', bonds: 'Old sergeant.', flaws: 'Never retreats.' },
    notes: 'A veteran looking for a quiet job.',
    card: { mode: 'free', concept: 'Veteran fighter', tags: ['frontline'] },
    ...overrides
  };
}

test('adapt: enforces exactly one player-controlled character', () => {
  const { DnD } = loadAdapt();
  const card = DnD.Character.normalize(sampleCard());
  assert.equal(DnD.Adapt.controllerStatus([{ card, controller: 'human' }]).ok, true);
  const none = DnD.Adapt.controllerStatus([{ card, controller: 'ai' }]);
  assert.equal(none.ok, false);
  assert.equal(none.humanCount, 0);
  const two = DnD.Adapt.controllerStatus([
    { card, controller: 'human' },
    { card: DnD.Character.normalize(sampleCard({ name: 'Nira' })), controller: 'human' }
  ]);
  assert.equal(two.ok, false);
  assert.equal(two.humanCount, 2);
  assert.ok(two.problems.some((p) => p.includes('仅有')));
});

test('adapt: evaluation prompt uses player-visible scenario data only', () => {
  const { DnD } = loadAdapt();
  const card = DnD.Character.normalize(sampleCard());
  const prompt = DnD.Adapt.evaluationPrompt({
    scenario: sampleScenario(),
    team: [
      { card, controller: 'human' },
      { card: DnD.Character.normalize(sampleCard({ name: 'Nira', class: 'Wizard', level: 1, card: { mode: 'free', concept: 'Modern hacker' } })), controller: 'ai' }
    ]
  });
  assert.match(prompt, /The Clockwork Marsh/);
  assert.match(prompt, /gate closes at dusk/);
  assert.doesNotMatch(prompt, /BELLKEEPER DID IT/);
  assert.match(prompt, /Kael Thorn/);
  assert.match(prompt, /Modern hacker/);
  assert.match(prompt, /<fitting_json>/);
  assert.match(DnD.Adapt.systemPrompt(), /现代/);
});

test('adapt: parses and normalizes evaluation issues and party advice', () => {
  const { DnD } = loadAdapt();
  const parsed = DnD.Adapt.parseEvaluation(`<fitting_json>${JSON.stringify({
    score: 61,
    verdict: 'warning',
    summary: 'One character needs recontextualization.',
    issues: [{
      characterId: 'kael-thorn',
      severity: 'blocker',
      title: 'Modern hacker',
      detail: 'The character uses modern technology.',
      fixHint: 'Rewrite as a court cipher clerk.'
    }],
    partyAdvice: [{ kind: 'size', severity: 'warning', title: 'Party too small', detail: 'Add two companions.' }],
    forceStartRisk: 'The hacker will break the medieval tone.'
  })}</fitting_json>`);
  assert.equal(parsed.score, 61);
  assert.equal(parsed.verdict, 'warning');
  assert.equal(parsed.issues[0].severity, 'blocker');
  assert.equal(parsed.issues[0].characterId, 'kael-thorn');
  assert.equal(parsed.partyAdvice[0].kind, 'size');
  assert.match(parsed.forceStartRisk, /medieval/);
  assert.throws(() => DnD.Adapt.parseEvaluation('no json here'), /fitting_json/);
});

test('adapt: local advice catches level, size and role gaps', () => {
  const { DnD } = loadAdapt();
  const low = DnD.Character.normalize(sampleCard({ level: 1, class: 'Wizard', combat: { ac: 11, hp: { current: 6, max: 6, temp: 0 } } }));
  const high = DnD.Character.normalize(sampleCard({ name: 'High', level: 9 }));
  const advice = DnD.Adapt.localAdvice(sampleScenario(), [
    { card: low, controller: 'human' },
    { card: high, controller: 'ai' }
  ]);
  assert.ok(advice.issues.some((i) => i.title.includes('等级')));
  assert.ok(advice.partyAdvice.some((a) => a.kind === 'size'));
  assert.ok(advice.partyAdvice.some((a) => a.kind === 'role'));
});

test('adapt: adaptation prompt carries the original card and fit issues but no DM secrets', () => {
  const { DnD } = loadAdapt();
  const prompt = DnD.Adapt.adaptationPrompt({
    scenario: sampleScenario(),
    character: sampleCard(),
    issues: [{ severity: 'warning', title: 'Modern tone', detail: 'Uses a smartphone.', fixHint: 'Replace with a cipher device.' }]
  });
  assert.match(prompt, /<current_character>/);
  assert.match(prompt, /Kael Thorn/);
  assert.match(prompt, /smartphone/);
  assert.match(prompt, /<character_json>/);
  assert.doesNotMatch(prompt, /BELLKEEPER DID IT/);
});

test('adapt: adapted cards parse through the character schema', () => {
  const { DnD } = loadAdapt();
  const adapted = DnD.Adapt.parseAdapted(`<character_json>${JSON.stringify(sampleCard({ name: 'Kael of Mirewatch', background: 'Marsh Soldier' }))}</character_json>`);
  assert.equal(adapted.name, 'Kael of Mirewatch');
  assert.equal(adapted.background, 'Marsh Soldier');
});

test('adapt: creates a scenario game with one human and configured companions', () => {
  const { DnD } = loadAdapt();
  const human = DnD.Character.normalize(sampleCard({ name: 'Kael' }));
  const ai = DnD.Character.normalize(sampleCard({ name: 'Nira', class: 'Wizard', level: 1 }));
  const dm = DnD.Character.normalize(sampleCard({ name: 'Bram', class: 'Cleric', level: 2 }));
  const game = DnD.Adapt.toGame(sampleScenario(), [
    { card: human, controller: 'human' },
    { card: ai, controller: 'ai' },
    { card: dm, controller: 'dm' }
  ], { score: 84, verdict: 'good' });
  assert.equal(Object.keys(game.characters).length, 3);
  assert.equal(game.players['kael'].controller, 'human');
  assert.equal(game.players['nira'].controller, 'ai');
  assert.equal(game.players['bram'].controller, 'dm');
  assert.equal(game.activeCharacterId, 'kael');
  assert.equal(game.meta.source, 'adaptation');
  assert.equal(game.meta.adaptation.humanId, 'kael');
  assert.equal(game.scenario.id, 'clockwork-marsh');
  assert.deepEqual(
    Object.keys(game.scenario.files || {}).sort(),
    ['dm/secrets.md', 'players/handouts/notice.md'],
    'adaptation games keep the scenario files so the DM can read the rules'
  );
});

test('adapt: scenario start items go to the main human character', () => {
  const { DnD } = loadAdapt();
  const scenario = sampleScenario({
    start: {
      currentLocation: 'Mirewatch',
      opening: 'The gate opens.',
      items: [
        { id: 'start-letter', name: 'Commission', quantity: 1, tags: ['信息'], description: 'A sealed commission.' },
        { id: 'start-token', name: 'Ferry Token', quantity: 1, tags: ['纪念品'], description: 'An old copper coin.' }
      ]
    }
  });
  const game = DnD.Adapt.toGame(scenario, [
    { card: DnD.Character.normalize(sampleCard({ name: 'Kael' })), controller: 'human' },
    { card: DnD.Character.normalize(sampleCard({ name: 'Nira' })), controller: 'ai' }
  ]);
  const humanItems = game.characters.kael.inventory.map((item) => item.name);
  const aiItems = game.characters.nira.inventory.map((item) => item.name);
  assert.ok(humanItems.includes('Commission'));
  assert.ok(humanItems.includes('Ferry Token'));
  assert.ok(!aiItems.includes('Commission'));
  assert.ok(game.characters.kael.equipment.includes('Commission'));
});

test('adapt: itemRecipients all gives every attached character a copy', () => {
  const { DnD } = loadAdapt();
  const scenario = sampleScenario({
    start: {
      currentLocation: 'Mirewatch',
      opening: 'The gate opens.',
      itemRecipients: 'all',
      items: [
        { id: 'start-kit', name: 'Field Kit', quantity: 1, tags: ['旅行'], description: 'A basic field kit.' }
      ]
    }
  });
  const game = DnD.Adapt.toGame(scenario, [
    { card: DnD.Character.normalize(sampleCard({ name: 'Kael' })), controller: 'human' },
    { card: DnD.Character.normalize(sampleCard({ name: 'Nira' })), controller: 'ai' }
  ]);
  for (const id of ['kael', 'nira']) {
    assert.ok(game.characters[id].inventory.some((item) => item.name === 'Field Kit'), `${id} receives the start item`);
  }
});

test('adapt: toGame enables survival only when requested', () => {
  const { DnD } = loadAdapt();
  const off = DnD.Adapt.toGame(sampleScenario(), [{ card: sampleCard(), controller: 'human' }]);
  assert.equal(DnD.survivalEnabled(off), false);
  assert.equal(Object.keys(off.survival).length, 0);

  const on = DnD.Adapt.toGame(sampleScenario(), [{ card: sampleCard(), controller: 'human' }], { survival: true });
  assert.equal(DnD.survivalEnabled(on), true);
  assert.equal(Object.keys(on.survival).length, 1);
  assert.equal(Object.values(on.survival)[0].satiety, 100);
  assert.ok(DnD.characterThread(on, on.activeCharacterId), 'attached character joins a line');
});

test('adapt: basic progression satisfies readiness and adaptation repairs progression', () => {
  const { DnD } = loadAdapt();
  const card = DnD.newCharacter('basic', {
    name: 'Basic',
    class: 'Fighter',
    level: 1,
    progression: DnD.basicProgression(5)
  });
  assert.equal(DnD.Adapt.progressionProblem(card), '');
  const prompt = DnD.Adapt.adaptationPrompt({ scenario: sampleScenario(), character: card, issues: [] });
  assert.match(prompt, /progression/);
  assert.match(prompt, /生成 2–20 级/);

  const missing = sampleCard({ level: 1, progression: {} });
  const check = DnD.Adapt.adaptationProblems(missing);
  assert.equal(check.ok, false);
  assert.match(check.problems.join(' '), /升级路线|progression/);
  assert.equal(DnD.Adapt.adaptationProblems(card).ok, true);
});

test('adapt: readiness requires a session plan and next-level progression', () => {
  const { DnD } = loadAdapt();
  const scenario = sampleScenario({ sessionPlan: [{ id: 's1', number: 1, title: 'Start', keyEvents: [] }] });
  const card = sampleCard();
  card.progression = { 2: { hp: 5, features: [] } };
  assert.equal(DnD.Adapt.readiness(scenario, [{ card, controller: 'human' }]).ok, true);

  assert.equal(DnD.Adapt.readiness(sampleScenario({ sessionPlan: [] }), [{ card, controller: 'human' }]).ok, false);

  const noProgression = sampleCard();
  noProgression.progression = {};
  const result = DnD.Adapt.readiness(scenario, [{ card: noProgression, controller: 'human' }]);
  assert.equal(result.ok, false);
  assert.match(result.problems.join(' '), /progression|升级路线/);
});

test('adapt: empty campaign start and characters without a route are rejected', () => {
  const { DnD } = loadAdapt();
  const empty = DnD.Adapt.readiness(sampleScenario({ sessionPlan: [] }), []);
  assert.equal(empty.ok, false);
  assert.match(empty.problems.join(' '), /sessionPlan|剧本/);

  const card = sampleCard();
  const missing = DnD.Adapt.progressionProblem(card);
  assert.match(missing, /progression|升级路线/);
  assert.match(missing, /请先用角色专家补充升级路线/);
  card.progression = { 2: { hp: 5, features: [] } };
  assert.equal(DnD.Adapt.progressionProblem(card), '');
  assert.equal(DnD.Adapt.progressionProblem(sampleCard({ level: 20 })), '');
});
