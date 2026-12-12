import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';
import { readScenarioPackage } from '../tools/scenario-package.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLE_SCENARIO_DIR = path.join(ROOT, 'library', 'scenarios');
const SAMPLE_SCENARIO_NAMES = ['five-days-post-road', 'siege', 'reptile-god-of-orlane', 'thornbury-thieves'];

async function readSampleScenario(id) {
  const dir = path.join(SAMPLE_SCENARIO_DIR, id);
  if (!fs.existsSync(dir)) return null;
  const result = await readScenarioPackage(dir);
  return result.scenario;
}

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key)
  };
}

const LS_KEY = 'dnd-open.scenarios.v1';

function loadScenario(options = {}) {
  const storage = makeStorage();
  if (options.legacy) {
    storage.setItem(LS_KEY, JSON.stringify({
      format: 'dnd-open-scenario-library',
      version: 1,
      scenarios: options.legacy
    }));
  }
  const content = options.content || {
    files: {
      'dm/adventure.md': '# Base adventure\n\nThis is the upstream Orlane adventure.',
      'dm/orlane.md': '# Orlane\n\nUpstream village material.',
      'players/PLAYER-RULES.md': '# Player rules\n\nBe nice.',
      'players/scene.md': '# Upstream scene\n\nOld scene.',
      'players/memory/kael.md': '# Kael memory\n\nOld memory.',
      'rules/01-core.md': '# Core rules\n\nRoll dice.'
    }
  };
  const { DnD, context } = loadCore({
    Blob,
    Response,
    DecompressionStream,
    localStorage: storage,
    __DND_CONTENT__: content
  });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', 'scenario.js'), 'utf8'), context);
  const created = [];
  if (options.backend) {
    DnD.ApiConfig = { info: () => ({ mode: 'server' }) };
    DnD.FileLibrary = {
      create(kind) {
        created.push(kind);
        return options.backend;
      }
    };
  }
  return { DnD, storage, content, created };
}

// Minimal stand-in for DnD.FileLibrary.create(kind) that records every call.
function fakeBackend(spec = {}) {
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const backend = {
    initialized: !!spec.initialized,
    items: (spec.items || []).map((entry) => ({ id: entry.id, item: clone(entry.item) })),
    warnings: spec.warnings || [],
    truncated: !!spec.truncated,
    failList: !!spec.failList,
    failPut: !!spec.failPut,
    failPutAt: spec.failPutAt || 0,
    failRemove: !!spec.failRemove,
    calls: []
  };
  backend.list = async () => {
    backend.calls.push(['list']);
    if (backend.failList) throw new Error('library offline');
    return {
      initialized: backend.initialized,
      items: backend.items.map((entry) => ({ id: entry.id, item: clone(entry.item) })),
      warnings: backend.warnings.slice(),
      truncated: backend.truncated
    };
  };
  backend.put = async (item) => {
    backend.calls.push(['put', item.id]);
    if (backend.failPut) throw new Error('disk full');
    if (backend.failPutAt && backend.calls.filter((call) => call[0] === 'put').length === backend.failPutAt) {
      throw new Error('disk full');
    }
    const record = { id: item.id, item: clone(item) };
    const idx = backend.items.findIndex((entry) => entry.id === item.id);
    if (idx >= 0) backend.items[idx] = record;
    else backend.items.push(record);
    return { ok: true, id: item.id };
  };
  backend.remove = async (id) => {
    backend.calls.push(['remove', id]);
    if (backend.failRemove) throw new Error('delete failed');
    backend.items = backend.items.filter((entry) => entry.id !== id);
    return { ok: true, removed: true };
  };
  backend.init = async () => {
    backend.calls.push(['init']);
    backend.initialized = true;
    return { ok: true };
  };
  return backend;
}

function callsOf(backend, name) {
  return backend.calls.filter((call) => call[0] === name);
}

function sampleScenario(overrides = {}) {
  return {
    format: 'dnd-open-scenario',
    version: 1,
    id: 'test-scenario',
    title: 'The Clockwork Marsh',
    subtitle: 'A short mystery',
    tags: ['mystery', 'marsh'],
    level: { min: 1, max: 3 },
    players: '3–5',
    sessions: '1–2',
    tone: 'Cold, damp, investigative.',
    premise: 'A marsh village loses an hour every night.',
    playerIdentity: 'The party are free agents of the marsh village: they answer to the road warden, not the village council, and cannot be conscripted into village chores.',
    start: {
      currentLocation: 'Mirewatch',
      region: 'The Clockwork Marsh',
      inWorldDate: '1st of Reed, 1147',
      timeOfDay: 'evening',
      weather: 'fog',
      sessionTitle: 'The Missing Hour',
      opening: 'The bell rings thirteen times.'
    },
    seed: {
      quests: [{ id: 'find-the-hour', title: 'Find the missing hour', status: 'active', objective: 'Stop the clock.' }],
      npcs: [{ id: 'bellkeeper', name: 'The Bellkeeper', attitude: 'suspicious', location: 'Bell tower', notes: 'Knows the truth.' }],
      clocks: { doom: { label: 'The hour returns', value: 1, max: 6 } },
      flags: { bellRung: true },
      dmNotes: 'The swamp is a clock.'
    },
    files: {
      'dm/adventure.md': '# The Clockwork Marsh\n\n' + 'The village is caught in a loop. '.repeat(80),
      'dm/secrets.md': '# Secrets\n\nThe bellkeeper is the hour.',
      'players/handouts/notice.md': '# Notice\n\nThe gate closes at dusk.'
    },
    ...overrides
  };
}

function sampleFallback() {
  const enemy = (role, min, max) => ({
    role, cr: { min: 0, max: 1 }, xp: { min, max },
    hp: { min: 4, max: 18 }, ac: { min: 11, max: 14 },
    attacks: [{ name: 'Weapon', bonus: { min: 2, max: 5 }, damage: ['1d4', '1d8+2'] }]
  });
  return {
    xp: {
      none: 0, flavor: 0, dialogue_minor: 5, dialogue_key: 20, investigation: 10,
      confrontation: 30, combat_minor: 25, combat_major: 75,
      side_quest_event: 15, main_quest_event: 30
    },
    dc: { very_easy: 5, easy: 10, medium: 15, hard: 20, very_hard: 25 },
    enemy: {
      minion: enemy('minion', 10, 25),
      standard: enemy('standard', 50, 200),
      elite: enemy('elite', 200, 700),
      boss: enemy('boss', 700, 2300)
    }
  };
}

test('scenario: player identity is a first-class scenario field', () => {
  const { DnD } = loadScenario();
  const raw = sampleScenario({
    playerIdentity: 'The party are free agents: they answer to the road warden, not the village council.'
  });
  const scenario = DnD.Scenario.normalize(raw);
  assert.equal(scenario.playerIdentity, raw.playerIdentity);
  assert.equal(DnD.Scenario.metadata(raw).playerIdentity, raw.playerIdentity);
  const state = DnD.Scenario.createState(raw);
  assert.equal(state.campaign.playerIdentity, raw.playerIdentity);
});

test('scenario: sessionPlan normalizes events, checks and enemy links', () => {
  const { DnD } = loadScenario();
  const s = DnD.Scenario.normalize(sampleScenario({
    sessionPlan: [{
      id: 's1', number: 1, title: 'Gate', summary: 'Arrive', xpBudget: 300,
      keyEvents: [{
        id: 's1-gate', label: 'Gate', description: 'The guard stops the party at dusk; location: south gate.',
        kind: 'exploration', xp: 25, once: true
      }],
      keyChecks: [{
        id: 's1-insight', label: 'Read the guard', type: 'check',
        ability: 'wis', skill: 'insight', dc: 14, eventId: 's1-gate',
        success: 'She is afraid.', failure: 'She hides it.'
      }],
      keyEnemies: [{
        id: 's1-guards', label: 'Gate guards', eventId: 's1-gate',
        trigger: 'If the party forces the gate, the guards draw steel.',
        count: 2, role: 'standard', cr: 0.5, xp: 100, hp: 13, ac: 13,
        attacks: [{ name: 'Spear', bonus: 4, damage: '1d6+2' }]
      }],
      fallback: sampleFallback(),
      questIds: ['find-the-hour']
    }]
  }));
  assert.equal(s.sessionPlan[0].keyEvents[0].description, 'The guard stops the party at dusk; location: south gate.');
  assert.equal(s.sessionPlan[0].keyEnemies[0].eventId, 's1-gate');
  assert.equal(s.sessionPlan[0].keyEnemies[0].trigger.length > 0, true);
});

test('scenario: normalize keeps quest category and giver', () => {
  const { DnD } = loadScenario();
  const scenario = DnD.Scenario.normalize({
    title: 'T', premise: 'P',
    files: { 'dm/adventure.md': 'x'.repeat(200) },
    seed: { quests: [{ id: 'q1', title: 'Q', category: 'side', giver: 'npc-1' }] }
  });
  assert.equal(scenario.seed.quests[0].category, 'side');
  assert.equal(scenario.seed.quests[0].giver, 'npc-1');
});

test('scenario: invalid key event descriptions and enemy event ids are rejected', () => {
  const { DnD } = loadScenario();
  const missingDescription = sampleScenario({
    sessionPlan: [{ id: 's1', number: 1, title: 'Gate', keyEvents: [{ id: 'e1', label: 'Gate', description: '' }] }]
  });
  assert.equal(DnD.Scenario.validate(missingDescription).ok, false);
  const missingEvent = sampleScenario({
    sessionPlan: [{
      id: 's1', number: 1, title: 'Gate',
      keyEvents: [{ id: 'e1', label: 'Gate', description: 'A gate at dusk.' }],
      keyEnemies: [{ id: 'g1', label: 'Guard', eventId: 'missing', trigger: 'Attack.', count: 1, role: 'minion', hp: 7, ac: 12, attacks: [] }]
    }]
  });
  assert.equal(DnD.Scenario.validate(missingEvent).ok, false);
});

test('scenario: a new sessionPlan must carry every fallback key and enemy role', () => {
  const { DnD } = loadScenario();
  const fallback = sampleFallback();
  delete fallback.xp.combat_major;
  delete fallback.dc.hard;
  delete fallback.enemy.boss;
  const plan = [{ id: 's1', number: 1, title: 'Gate', fallback }];
  const missing = DnD.Scenario.validate(sampleScenario({ sessionPlan: plan }));
  assert.equal(missing.ok, false);
  const joined = missing.problems.join(' ');
  assert.match(joined, /fallback\.xp\.combat_major 缺失/);
  assert.match(joined, /fallback\.dc\.hard 缺失/);
  assert.match(joined, /fallback\.enemy\.boss 缺失/);

  const noFallback = DnD.Scenario.validate(sampleScenario({
    sessionPlan: [{ id: 's1', number: 1, title: 'Gate' }]
  }));
  assert.equal(noFallback.ok, false);
  assert.match(noFallback.problems.join(' '), /fallback\.xp\.main_quest_event 缺失/);
});

test('scenario: the expert schema example shows a complete fallback', () => {
  const { DnD } = loadScenario();
  const prompt = DnD.Scenario.systemPrompt();
  for (const key of ['flavor', 'dialogue_key', 'confrontation', 'side_quest_event', 'main_quest_event']) {
    assert.match(prompt, new RegExp(`"${key}"`), key);
  }
  for (const key of ['very_easy', 'very_hard']) assert.match(prompt, new RegExp(`"${key}"`), key);
  for (const role of ['"minion"', '"standard"', '"elite"', '"boss"']) assert.ok(prompt.includes(role), role);
  assert.match(prompt, /中心戏剧冲突必须明确/);
  assert.match(prompt, /避免同功能重复/);
  assert.match(prompt, /障碍来源要多样/);
  assert.match(prompt, /# 全局世界观/);
  assert.match(prompt, /断脊大陆/);
  assert.match(prompt, /用户 brief 与剧本内部设定优先/);
  const blackmarshPrompt = DnD.Scenario.systemPrompt('blackmarsh');
  assert.match(blackmarshPrompt, /黑沼|Blackmarsh/);
  assert.doesNotMatch(blackmarshPrompt, /断脊大陆/);
});

test('scenario: a scenario with a sessionPlan wires planId and title into state and log', () => {
  const { DnD } = loadScenario();
  const plan = [{
    id: 's1', number: 1, title: 'Gate', summary: 'Arrive', xpBudget: 300,
    keyEvents: [{
      id: 's1-gate', label: 'Gate', description: 'The guard stops the party at dusk.',
      kind: 'exploration', xp: 25, once: true
    }]
  }];
  const game = DnD.Scenario.toGame(sampleScenario({ sessionPlan: plan }));
  assert.equal(game.state.session.planId, 's1');
  assert.equal(game.state.session.title, 'Gate');
  assert.equal(game.sessions[0].title, 'Gate');
  assert.equal(game.sessions[0].number, 1);
  assert.equal(game.sessions[0].planId, 's1');
});

test('scenario: runtime no longer exposes built-in scenario storage', async () => {
  const { DnD } = loadScenario();
  await DnD.Scenario.init();
  const info = DnD.Scenario.info();
  assert.equal('builtin' in info, false);
  assert.equal(DnD.Scenario.expand, undefined);
  assert.equal(DnD.Scenario.list().length, 0);
});

test('scenario: sample library packages are self-contained', async (t) => {
  const { DnD } = loadScenario();
  if (!fs.existsSync(SAMPLE_SCENARIO_DIR)) return t.skip('library/scenarios is not present');
  let checked = 0;
  for (const name of SAMPLE_SCENARIO_NAMES) {
    const raw = await readSampleScenario(name);
    if (!raw) {
      t.diagnostic(`sample scenario missing: ${name}`);
      continue;
    }
    checked++;
    assert.equal(raw.include, undefined, `${name}: include must be absent`);
    assert.equal(raw.builtin, undefined, `${name}: builtin is no longer a file property`);
    assert.ok(Object.keys(raw.files || {}).length > 0, `${name}: no inline files`);
    const result = DnD.Scenario.validate(raw);
    assert.equal(result.ok, true, `${name}: ${result.problems.join(' ')}`);
    assert.equal(result.scenario.origin.kind, 'sample', `${name}: origin.kind`);
  }
  if (!checked) return t.skip('no sample scenarios present');

  const reptile = await readSampleScenario('reptile-god-of-orlane');
  if (reptile) {
    const expected = [
      'dm/adventure.md',
      'dm/orlane.md',
      'dm/orlane-secrets.md',
      'dm/orlane-dungeon.md',
      'dm/screen.md',
      'dm/threads.md',
      'dm/world-events.md',
      'dm/handouts/letter-from-elsbeth.md'
    ];
    assert.deepEqual(Object.keys(reptile.files).sort(), expected.sort());
    assert.match(reptile.files['dm/adventure.md'], /Orlane/i);
  }
});

test('scenario: validate requires an adventure file and parses agent sentinels', () => {
  const { DnD } = loadScenario();
  const ok = DnD.Scenario.validate(sampleScenario());
  assert.equal(ok.ok, true);

  const bad = DnD.Scenario.validate(sampleScenario({ files: {}, premise: '' }));
  assert.equal(bad.ok, false);
  assert.ok(bad.problems.some((p) => p.includes('dm/adventure.md')));

  const parsed = DnD.Scenario.parseJson(`Here you go:\n<scenario_json>\n${JSON.stringify(sampleScenario())}\n</scenario_json>\nDone.`);
  assert.equal(parsed.title, 'The Clockwork Marsh');
});

test('scenario: seed.books become campaign books', () => {
  const { DnD } = loadScenario();
  const base = sampleScenario();
  const scenario = DnD.Scenario.normalize({
    ...base,
    seed: {
      ...base.seed,
      books: [{ id: 'field-notes', title: 'Field Notes', minutes: 120, language: 'Common' }]
    }
  });
  assert.equal(scenario.seed.books.length, 1);
  const game = DnD.Scenario.toGame(scenario);
  assert.equal(game.state.books.length, 1);
  assert.equal(game.state.books[0].title, 'Field Notes');
});

test('scenario: contentForGame removes upstream adventure material', () => {
  const { DnD, content } = loadScenario();
  const scenario = DnD.Scenario.normalize(sampleScenario());
  const merged = DnD.Scenario.contentForGame(content, { scenario });
  assert.equal(merged.files['dm/orlane.md'], undefined);
  assert.equal(merged.files['players/scene.md'], undefined);
  assert.equal(merged.files['players/memory/kael.md'], undefined);
  assert.match(merged.files['dm/adventure.md'], /Clockwork Marsh/);
  assert.match(merged.files['players/PLAYER-RULES.md'], /Player rules/);
  assert.match(merged.files['rules/01-core.md'], /Core rules/);
});

test('scenario: creates a campaign with zero characters and seeded state', () => {
  const { DnD } = loadScenario();
  const game = DnD.Scenario.toGame(sampleScenario());
  assert.equal(Object.keys(game.characters).length, 0);
  assert.equal(game.state.party.length, 0);
  assert.equal(game.title, 'The Clockwork Marsh');
  assert.equal(game.state.world.currentLocation, 'Mirewatch');
  assert.equal(game.state.quests.length, 1);
  assert.equal(game.state.npcs[0].name, 'The Bellkeeper');
  assert.equal(game.state.clocks.doom.value, 1);
  assert.equal(game.scenario.id, 'test-scenario');
  assert.match(game.scenario.files['dm/adventure.md'], /Clockwork Marsh/);
  assert.equal(game.meta.source, 'scenario');
  const card = DnD.worldFileByPath(game, 'world/notes/campaign-card.md');
  assert.ok(card);
  assert.match(card.body, /The Clockwork Marsh/);
  const dm = DnD.worldFileByPath(game, 'world/notes/dm.md');
  assert.ok(dm);
  assert.equal(dm.kind, 'note');
  assert.equal(dm.visibility, 'dm');
});

test('scenario: save, export and import round trip', async () => {
  const { DnD, storage } = loadScenario();
  await DnD.Scenario.init();
  const saved = await DnD.Scenario.save(sampleScenario());
  assert.equal(saved.id, 'test-scenario');
  assert.equal(DnD.Scenario.list().length, 1);
  assert.equal('builtin' in DnD.Scenario.list()[0], false);

  const exported = DnD.Scenario.exportJson(saved);
  const imported = DnD.Scenario.importJson(exported);
  assert.equal(imported.title, 'The Clockwork Marsh');
  assert.match(imported.files['dm/adventure.md'], /Clockwork Marsh/);

  const copy = await DnD.Scenario.duplicate(saved.id);
  assert.notEqual(copy.id, saved.id);
  assert.equal(DnD.Scenario.list().length, 2);
  await DnD.Scenario.remove(copy.id);
  assert.equal(DnD.Scenario.list().length, 1);
  assert.ok(storage.getItem('dnd-open.scenarios.v1'));
});

test('scenario: extracts text from a simple PDF stream', async () => {
  const { DnD } = loadScenario();
  const pdf = [
    '%PDF-1.4',
    '1 0 obj',
    '<< /Type /Catalog /Pages 2 0 R >>',
    'endobj',
    '2 0 obj',
    '<< /Length 60 >>',
    'stream',
    'BT /F1 12 Tf 72 720 Td (Hello from a test PDF) Tj ET',
    'endstream',
    'endobj',
    '%%EOF'
  ].join('\n');
  const bytes = new TextEncoder().encode(pdf);
  const text = await DnD.Scenario.extractPdfText(bytes.buffer);
  assert.match(text, /Hello from a test PDF/);
});

test('scenario: revision prompt carries the current package and feedback', () => {
  const { DnD } = loadScenario();
  const prompt = DnD.Scenario.revisionPrompt(sampleScenario(), '增加两条调查线索，并让反派更有动机。');
  assert.match(prompt, /增加两条调查线索/);
  assert.match(prompt, /<current_scenario>/);
  assert.match(prompt, /The Clockwork Marsh/);
  assert.match(prompt, /<scenario_json>/);
});

test('scenario: strips unsafe source URLs', () => {
  const { DnD } = loadScenario();
  const scenario = DnD.Scenario.normalize(sampleScenario({
    sourceUrl: 'javascript:alert(1)',
    origin: {
      kind: 'research',
      sourceUrls: ['javascript:alert(2)', 'https://example.com/page', 'data:text/html,x']
    }
  }));
  assert.equal(scenario.sourceUrl, '');
  assert.deepEqual(scenario.origin.sourceUrls, ['https://example.com/page']);
});

test('scenario: rejects unsafe file paths', () => {
  const { DnD } = loadScenario();
  const scenario = DnD.Scenario.normalize(sampleScenario({
    files: {
      'dm/adventure.md': '# Good\n\n' + 'content '.repeat(80),
      'config/providers.json': '{"apiKey":"secret"}',
      '../secret.md': 'nope',
      'players/../../secret.md': 'nope'
    }
  }));
  assert.ok(scenario.files['dm/adventure.md']);
  assert.equal(scenario.files['config/providers.json'], undefined);
  assert.equal(scenario.files['../secret.md'], undefined);
  assert.equal(Object.keys(scenario.files).length, 1);
});

test('scenario: worldSeed pre-fills World files and links NPCs', () => {
  const { DnD } = loadScenario();
  const scenario = sampleScenario({
    worldSeed: {
      locations: [{ id: 'bell-tower', title: 'Bell Tower', summary: 'The bell tower.', aliases: ['tower'], body: '## Bell Tower\\n\\nCold stone.' }],
      npcs: [{ id: 'bellkeeper', title: 'The Bellkeeper', summary: 'Knows the truth.', body: '## Bellkeeper\\n\\nWatches the hour.', meta: { npcId: 'bellkeeper', attitude: 'suspicious', location: 'bell-tower' } }],
      handouts: [{ id: 'notice', title: 'Notice', summary: 'Gate closes at dusk.', body: '# Notice\\n\\nThe gate closes at dusk.' }]
    }
  });
  const game = DnD.Scenario.toGame(scenario);
  assert.ok(DnD.worldFileByPath(game, 'world/locations/bell-tower.md'));
  assert.ok(DnD.worldFileByPath(game, 'world/npcs/bellkeeper.md'));
  assert.ok(DnD.worldFileByPath(game, 'world/handouts/notice.md'));
  assert.equal(DnD.worldFileByPath(game, 'world/handouts/notice.md').visibility, 'players');
  assert.equal(game.state.npcs.find((npc) => npc.id === 'bellkeeper').file, 'world/npcs/bellkeeper.md');
  const before = Object.keys(game.worldFs.files).length;
  DnD.ensureGame(game);
  assert.equal(Object.keys(game.worldFs.files).length, before);
});

test('scenario: worldSeed routes seed route files', () => {
  const { DnD } = loadScenario();
  const scenario = DnD.Scenario.normalize(sampleScenario({
    worldSeed: {
      routes: [{
        id: 'mirewatch-bell-tower',
        title: 'Mirewatch Bell Road',
        summary: 'A day of mud and stones.',
        aliases: ['bell road'],
        body: '## Mirewatch Bell Road\n\nA day of mud, stones and old waymarks.',
        meta: {
          from: 'Mirewatch',
          to: 'Bell Tower',
          minutes: 600,
          danger: 'unsafe',
          encounterChance: 15,
          waypoints: [{ atTravelMinute: 360, name: 'Old Bridge', stop: true }]
        }
      }]
    }
  }));
  assert.equal(scenario.worldSeed.routes.length, 1);
  assert.equal(scenario.worldSeed.routes[0].kind, 'route');
  assert.equal(scenario.worldSeed.routes[0].meta.from, 'Mirewatch');

  const game = DnD.Scenario.toGame(scenario);
  assert.ok(DnD.worldFileByPath(game, 'world/routes/mirewatch-bell-tower.md'));
  const route = DnD.worldFindRoute(game, 'mirewatch-bell-tower', 'main');
  assert.ok(route);
  assert.equal(route.meta.minutes, 600);
  assert.equal(route.meta.waypoints[0].name, 'Old Bridge');
  assert.match(DnD.Scenario.systemPrompt(), /"routes"/);
  assert.match(DnD.Scenario.systemPrompt(), /waypoints/);
  assert.doesNotMatch(DnD.Scenario.systemPrompt(), /checkinMinutes/);
  assert.match(DnD.Scenario.systemPrompt(), /atTravelMinute/);
});

test('scenario: five-days-post-road route chain is coherent', async (t) => {
  const { DnD } = loadScenario();
  const raw = await readSampleScenario('five-days-post-road');
  if (!raw) return t.skip('library/scenarios/five-days-post-road is not present');
  const result = DnD.Scenario.validate(raw);
  assert.equal(result.ok, true, result.problems.join(' '));

  const s = result.scenario;
  assert.equal(s.start.currentLocation, '铜砧镇');
  assert.equal(s.start.timeOfDay, 'dawn');
  assert.match(s.start.inWorldDate, /丰获月 3 日/);
  assert.equal(s.worldSeed.routes.length, 3);

  const routes = s.worldSeed.routes.map((route) => route.meta);
  assert.deepEqual(routes.map((route) => [route.from, route.to]), [
    ['铜砧镇', '灰桅驿站'],
    ['灰桅驿站', '断牙隘口'],
    ['断牙隘口', '银炉城']
  ]);
  assert.deepEqual(routes.map((route) => route.minutes), [600, 600, 600]);
  assert.deepEqual(routes.map((route) => route.danger), ['unsafe', 'unsafe', 'unsafe']);
  assert.deepEqual(routes.map((route) => route.waypoints[0].atTravelMinute), [360, 480, 480]);
  assert.deepEqual(routes.map((route) => route.encounterChance), [5, 30, 5]);
  assert.deepEqual(routes.map((route) => route.legMinutes), [180, 90, 180]);
  assert.deepEqual(routes.map((route) => route.checkinMinutes), [undefined, undefined, undefined]);
  assert.match(s.seed.quests[0].objective, /7 日 18:00/);

  const game = DnD.Scenario.toGame(s);
  for (const route of s.worldSeed.routes) {
    assert.ok(DnD.worldFindLocation(game, route.meta.from, 'main'), `missing from location: ${route.meta.from}`);
    assert.ok(DnD.worldFindLocation(game, route.meta.to, 'main'), `missing to location: ${route.meta.to}`);
  }

  const playerFiles = [
    ...Object.entries(s.files)
      .filter(([name]) => name.startsWith('players/'))
      .map(([, body]) => body),
    ...s.worldSeed.handouts.map((handout) => handout.body)
  ].join('\n');
  assert.doesNotMatch(playerFiles, /【秘密】|DM-only|真相是/);
  assert.doesNotMatch(playerFiles, /三名|3 名|三人/);
  assert.doesNotMatch(s.start.opening, /你们三|三名冒险者|三名角色/);
});

test('scenario: five-days-post-road seeds routes and starts travel', async (t) => {
  const { DnD } = loadScenario();
  const raw = await readSampleScenario('five-days-post-road');
  if (!raw) return t.skip('library/scenarios/five-days-post-road is not present');
  const game = DnD.Scenario.toGame(raw);

  const pc = DnD.newCharacter('pc', { name: 'Test Walker', class: 'Fighter', level: 1 });
  game.characters.pc = pc;
  game.players.pc = { controller: 'human', enabled: false, api: null };
  game.state.party.push('pc');
  DnD.ensureThreads(game);
  const main = DnD.mainThreadOf(game);

  assert.ok(DnD.worldFindRoute(game, 'copper-anvil-grey-sail', main.id));
  const res = DnD.executeTool(game, 'travel', {
    action: 'start',
    to: '灰桅驿站',
    route_id: 'copper-anvil-grey-sail',
    encounter_chance: 0
  });
  assert.equal(res.ok, true);
  const journey = DnD.journeyForThread(game, main.id);
  assert.equal(journey.remainingMinutes, 600);
  assert.equal(journey.danger, 'unsafe');
  assert.equal(journey.waypoints[0].name, '白蜡溪浅滩');

  let event = null;
  for (let i = 0; i < 6; i++) {
    ({ event } = DnD.advanceJourneyOnRoundResolve(game, main, 60));
  }
  assert.equal(event?.type, 'waypoint');
  assert.equal(journey.travelElapsedMinutes, 360);
  assert.equal(journey.status, 'traveling');
});

test('scenario: five-days-post-road planned checkpoints match route metadata', async (t) => {
  const { DnD } = loadScenario();
  const raw = await readSampleScenario('five-days-post-road');
  if (!raw) return t.skip('library/scenarios/five-days-post-road is not present');
  // Only route waypoints stop a journey now; the old 360-minute checkin on
  // grey-sail-broken-tooth no longer creates a checkpoint.
  const expected = {
    'copper-anvil-grey-sail': [360],
    'grey-sail-broken-tooth': [480],
    'broken-tooth-silverforge': [480]
  };

  for (const route of raw.worldSeed.routes) {
    const game = DnD.Scenario.toGame(raw);
    const pc = DnD.newCharacter('pc', { name: 'Test Walker', class: 'Fighter', level: 1 });
    game.characters.pc = pc;
    game.players.pc = { controller: 'human', enabled: false, api: null };
    game.state.party.push('pc');
    game.state.world.currentLocation = route.meta.from;
    DnD.ensureThreads(game);
    const main = DnD.mainThreadOf(game);
    main.location = route.meta.from;

    const start = DnD.executeTool(game, 'travel', {
      action: 'start',
      to: route.meta.to,
      route_id: route.id,
      encounter_chance: 0
    });
    assert.equal(start.ok, true, `${route.id}: ${start.result}`);

    const pauses = [];
    for (let i = 0; i < 10; i++) {
      const current = DnD.journeyForThread(game, main.id);
      if (!current || current.status === 'arrived') break;
      const { event } = DnD.advanceJourneyOnRoundResolve(game, main, 60);
      if (event?.type === 'waypoint') pauses.push(current.travelElapsedMinutes);
    }
    assert.deepEqual(pauses, expected[route.id], route.id);
    const finalJourney = DnD.journeyForThread(game, main.id);
    assert.equal(finalJourney.status, 'arrived', route.id);
    assert.equal(finalJourney.remainingMinutes, 0, route.id);
    assert.equal(main.location, route.meta.to, route.id);
  }
});

test('scenario: worldSeed budget constants and limits', () => {
  const { DnD } = loadScenario();
  assert.equal(DnD.Scenario.MAX_SOURCE_CHARS, 150000);
  assert.equal(DnD.Scenario.DEFAULT_SCENARIO_CONTEXT_BUDGET_TOKENS, 96000);
  const seed = DnD.Scenario.normalizeWorldSeed({
    locations: Array.from({ length: 35 }, (_, i) => ({ id: `l${i}`, title: `L${i}`, body: 'x'.repeat(9000) })),
    handouts: [{ id: 'notice', title: 'Notice', body: 'public' }]
  });
  assert.equal(seed.locations.length, 30);
  assert.equal(seed.locations[0].body.length, 8000);
  assert.equal(seed.handouts[0].visibility, 'players');
});
// ---------------------------------------------------------------------------
// File-backed library (server mode)
// ---------------------------------------------------------------------------

test('scenario: file mode migrates legacy scenarios into an empty library on first init', async () => {
  const backend = fakeBackend();
  const { DnD, storage, created } = loadScenario({ backend, legacy: [sampleScenario()] });
  await DnD.Scenario.init();
  const info = DnD.Scenario.info();
  assert.deepEqual(created, ['scenarios']);
  assert.equal(info.fileMode, true);
  assert.equal(info.readOnly, false);
  assert.equal(info.storage, 'files');
  assert.equal(info.fileRoot, 'library/scenarios');
  assert.deepEqual(callsOf(backend, 'put').map((call) => call[1]), ['test-scenario']);
  assert.equal(callsOf(backend, 'init').length, 1);
  assert.equal(backend.initialized, true);
  assert.equal(DnD.Scenario.list().length, 1);
  assert.equal(DnD.Scenario.list()[0].id, 'test-scenario');
  assert.ok(storage.getItem(LS_KEY), 'legacy scenarios stay in IndexedDB as a migration source');
});

test('scenario: migration keeps the newer copy per updatedAt and preserves file-only scenarios', async () => {
  const backend = fakeBackend({
    items: [
      { id: 'equal-scenario', item: { ...sampleScenario({ id: 'equal-scenario', title: 'Equal File' }), updatedAt: '2024-01-01T00:00:00.000Z' } },
      { id: 'file-scenario', item: { ...sampleScenario({ id: 'file-scenario', title: 'File Newer' }), updatedAt: '2031-01-01T00:00:00.000Z' } },
      { id: 'file-only', item: { ...sampleScenario({ id: 'file-only', title: 'File Only' }), updatedAt: '2020-01-01T00:00:00.000Z' } }
    ]
  });
  const { DnD } = loadScenario({
    backend,
    legacy: [
      { ...sampleScenario({ id: 'local-scenario', title: 'Local Newer' }), updatedAt: '2030-01-01T00:00:00.000Z' },
      { ...sampleScenario({ id: 'equal-scenario', title: 'Equal Local' }), updatedAt: '2024-01-01T00:00:00.000Z' },
      { ...sampleScenario({ id: 'file-scenario', title: 'Local Older' }), updatedAt: '2029-01-01T00:00:00.000Z' }
    ]
  });
  await DnD.Scenario.init();
  assert.deepEqual(callsOf(backend, 'put').map((call) => call[1]), ['local-scenario']);
  const list = [...DnD.Scenario.list()];
  assert.deepEqual(list.map((item) => item.id).sort(), ['equal-scenario', 'file-only', 'file-scenario', 'local-scenario']);
  const byId = new Map(list.map((item) => [item.id, item]));
  assert.equal(byId.get('equal-scenario').title, 'Equal File');
  assert.equal(byId.get('file-scenario').title, 'File Newer');
  assert.equal(backend.initialized, true);
});

test('scenario: untimestamped or invalid file stamps are authoritative over local timestamps', async () => {
  const backend = fakeBackend({
    items: [
      { id: 'no-stamp', item: { ...sampleScenario({ id: 'no-stamp', title: 'File No Stamp' }) } },
      { id: 'bad-stamp', item: { ...sampleScenario({ id: 'bad-stamp', title: 'File Bad Stamp' }), updatedAt: 'not-a-date' } }
    ]
  });
  const { DnD } = loadScenario({
    backend,
    legacy: [
      { ...sampleScenario({ id: 'no-stamp', title: 'Local No Stamp' }), updatedAt: '2030-01-01T00:00:00.000Z' },
      { ...sampleScenario({ id: 'bad-stamp', title: 'Local Bad Stamp' }), updatedAt: '2030-01-01T00:00:00.000Z' }
    ]
  });
  await DnD.Scenario.init();

  assert.deepEqual(callsOf(backend, 'put'), []);
  const byId = new Map([...DnD.Scenario.list()].map((item) => [item.id, item]));
  assert.equal(byId.get('no-stamp').title, 'File No Stamp');
  assert.equal(byId.get('bad-stamp').title, 'File Bad Stamp');
  assert.equal(backend.initialized, true);
});

test('scenario: a partial migration failure keeps the marker absent and reload retries', async () => {
  const backend = fakeBackend({ failPutAt: 3 });
  const { DnD } = loadScenario({
    backend,
    legacy: [
      sampleScenario({ id: 'alpha', title: 'Alpha' }),
      sampleScenario({ id: 'beta', title: 'Beta' }),
      sampleScenario({ id: 'gamma', title: 'Gamma' })
    ]
  });
  await DnD.Scenario.init();
  let info = DnD.Scenario.info();
  assert.equal(info.fileMode, true);
  assert.equal(info.readOnly, true);
  assert.equal(info.storage, 'files (unavailable)');
  assert.match(info.warning, /只读/);
  assert.equal(DnD.Scenario.list().length, 0);
  assert.equal(backend.initialized, false);
  assert.equal(callsOf(backend, 'init').length, 0);
  await assert.rejects(DnD.Scenario.save(sampleScenario({ id: 'delta', title: 'Delta' })), /只读/);
  await assert.rejects(DnD.Scenario.remove('alpha'), /只读/);

  backend.failPutAt = 0;
  await DnD.Scenario.reload();
  info = DnD.Scenario.info();
  assert.equal(info.readOnly, false);
  assert.equal(info.storage, 'files');
  assert.equal(info.warning, '');
  assert.equal(DnD.Scenario.list().length, 3);
  assert.equal(backend.initialized, true);
  assert.equal(callsOf(backend, 'init').length, 1);
  assert.deepEqual([...DnD.Scenario.list()].map((item) => item.id).sort(), ['alpha', 'beta', 'gamma']);
});

test('scenario: an initialized library is the only truth and uses the filename as id', async () => {
  const backend = fakeBackend({
    initialized: true,
    items: [{ id: 'renamed-scenario', item: { ...sampleScenario({ title: 'Renamed File' }), id: 'test-scenario' } }]
  });
  const { DnD } = loadScenario({ backend, legacy: [sampleScenario({ title: 'Stale Local' })] });
  await DnD.Scenario.init();
  const info = DnD.Scenario.info();
  assert.equal(info.storage, 'files');
  assert.deepEqual(callsOf(backend, 'put'), []);
  assert.deepEqual(callsOf(backend, 'init'), []);
  assert.equal(callsOf(backend, 'list').length, 1, 'no extra re-list when already initialized');
  assert.equal(DnD.Scenario.list().length, 1);
  assert.equal(DnD.Scenario.list()[0].id, 'renamed-scenario');
  assert.equal(DnD.Scenario.list()[0].title, 'Renamed File');
});

test('scenario: file mode saves and removes only through the backend', async () => {
  const backend = fakeBackend({ initialized: true });
  const { DnD, storage } = loadScenario({ backend });
  await DnD.Scenario.init();
  const saved = await DnD.Scenario.save(sampleScenario());
  assert.equal(saved.id, 'test-scenario');
  assert.deepEqual(callsOf(backend, 'put').map((call) => call[1]), ['test-scenario']);
  assert.equal(storage.getItem(LS_KEY), null, 'file mode never writes IndexedDB/localStorage');
  assert.equal(backend.items.length, 1);

  await DnD.Scenario.remove('test-scenario');
  assert.deepEqual(callsOf(backend, 'remove').map((call) => call[1]), ['test-scenario']);
  assert.equal(DnD.Scenario.list().length, 0);
  assert.equal(storage.getItem(LS_KEY), null);
});

test('scenario: file mode write failures throw and leave state unchanged', async () => {
  const backend = fakeBackend({ initialized: true });
  const { DnD } = loadScenario({ backend });
  await DnD.Scenario.init();
  await DnD.Scenario.save(sampleScenario({ subtitle: 'Original subtitle' }));
  backend.failPut = true;
  await assert.rejects(
    DnD.Scenario.save(sampleScenario({ subtitle: 'Changed subtitle' })),
    /保存到本地文件库失败/
  );
  assert.equal(DnD.Scenario.list().length, 1);
  assert.equal(backend.items[0].item.subtitle, 'Original subtitle', 'failed save must not touch the stored file');
  assert.equal(DnD.Scenario.list()[0].subtitle, 'Original subtitle');
  backend.failPut = false;
  backend.failRemove = true;
  await assert.rejects(DnD.Scenario.remove('test-scenario'), /删除本地文件库条目失败/);
  assert.equal(DnD.Scenario.list().length, 1);
  assert.equal(backend.items.length, 1, 'failed remove must keep the stored file');
});

test('scenario: an unavailable file API enters read-only mode and reload recovers', async () => {
  const backend = fakeBackend({ failList: true });
  const { DnD } = loadScenario({ backend, legacy: [sampleScenario()] });
  await DnD.Scenario.init();
  let info = DnD.Scenario.info();
  assert.equal(info.fileMode, true);
  assert.equal(info.readOnly, true);
  assert.equal(info.storage, 'files (unavailable)');
  assert.match(info.warning, /本地文件库不可用/);
  assert.equal(DnD.Scenario.list().length, 0, 'legacy scenarios are not shown as if they were files');
  await assert.rejects(DnD.Scenario.save(sampleScenario()), /只读/);
  await assert.rejects(DnD.Scenario.remove('test-scenario'), /只读/);
  assert.deepEqual(callsOf(backend, 'put'), [], 'readOnly save must not call the backend');
  assert.deepEqual(callsOf(backend, 'remove'), [], 'readOnly remove must not call the backend');

  backend.failList = false;
  await DnD.Scenario.reload();
  info = DnD.Scenario.info();
  assert.equal(info.readOnly, false);
  assert.equal(info.storage, 'files');
  assert.equal(DnD.Scenario.list().length, 1);
});

test('scenario: backend warnings and truncation surface through info()', async () => {
  const backend = fakeBackend({
    initialized: true,
    warnings: [{ file: 'broken.json', error: 'Unexpected token' }],
    truncated: true
  });
  const { DnD } = loadScenario({ backend });
  await DnD.Scenario.init();
  const info = DnD.Scenario.info();
  assert.deepEqual([...info.warnings], [{ file: 'broken.json', error: 'Unexpected token' }]);
  assert.equal(info.truncated, true);
  assert.equal(info.storage, 'files');
});

test('scenario: browser mode keeps the existing IndexedDB/localStorage behavior', async () => {
  const { DnD, storage } = loadScenario();
  await DnD.Scenario.init();
  const info = DnD.Scenario.info();
  assert.equal(info.fileMode, false);
  assert.equal(info.readOnly, false);
  assert.equal(info.storage, 'localStorage');
  assert.equal(info.fileRoot, '');
  assert.deepEqual([...info.warnings], []);
  assert.equal(info.truncated, false);
  await DnD.Scenario.save(sampleScenario());
  assert.ok(storage.getItem(LS_KEY));
  assert.equal(DnD.Scenario.list().length, 1);
});
test('scenario: stable ids preserve valid server stems and prefix reserved names', () => {
  const { DnD } = loadScenario();
  const longId = `a${'b'.repeat(120)}`;
  assert.equal(DnD.Scenario.normalize({ ...sampleScenario(), id: 'my.card' }).id, 'my.card');
  assert.equal(DnD.Scenario.normalize({ ...sampleScenario(), id: 'my_card' }).id, 'my_card');
  assert.equal(DnD.Scenario.normalize({ ...sampleScenario(), id: longId }).id, longId);
  assert.equal(DnD.Scenario.normalize({ ...sampleScenario(), id: 'CON' }).id, 'id-con');
  assert.equal(DnD.Scenario.normalize({ ...sampleScenario(), id: 'nul' }).id, 'id-nul');
  assert.equal(DnD.Scenario.normalize({ ...sampleScenario(), id: 'nul.txt' }).id, 'nul-txt');
  assert.equal(DnD.Scenario.normalize({ ...sampleScenario(), id: 'com1.backup' }).id, 'com1-backup');
  assert.equal(DnD.Scenario.normalize({ ...sampleScenario({ title: 'Init' }), id: '' }).id, 'id-init');
  assert.equal(DnD.Scenario.normalize({ ...sampleScenario(), id: 'My Card' }).id, 'my-card');
});

test('scenario: duplicate keeps generated ids within the 121-character server limit', async () => {
  const { DnD } = loadScenario();
  await DnD.Scenario.init();
  const longId = `a${'b'.repeat(120)}`;
  const saved = await DnD.Scenario.save({ ...sampleScenario(), id: longId });
  assert.equal(saved.id, longId);

  const copy = await DnD.Scenario.duplicate(saved.id);
  assert.ok(copy.id.length <= 121, `${copy.id} is ${copy.id.length} chars`);
  assert.match(copy.id, /^[a-z0-9][a-z0-9._-]{0,120}$/);
  assert.notEqual(copy.id, saved.id);
});

test('scenario: dotted and underscored stems survive load, save and remove without duplicates', async () => {
  const backend = fakeBackend({
    initialized: true,
    items: [
      { id: 'my.card', item: { ...sampleScenario({ title: 'Dotted' }), id: 'stale-id' } },
      { id: 'my_card', item: { ...sampleScenario({ title: 'Underscored' }), id: 'my_card' } }
    ]
  });
  const { DnD } = loadScenario({ backend });
  await DnD.Scenario.init();
  const info = DnD.Scenario.info();
  assert.deepEqual([...DnD.Scenario.list()].map((item) => item.id).sort(), ['my.card', 'my_card']);
  assert.ok(
    [...info.warnings].some((w) => w.file === 'my.card.json' && w.error === 'internal id differs from filename'),
    'a stem override is reported as a warning'
  );

  const scenario = await DnD.Scenario.get('my.card');
  await DnD.Scenario.save({ ...scenario, title: 'Dotted Edited' });
  assert.deepEqual(callsOf(backend, 'put').map((call) => call[1]), ['my.card']);
  assert.deepEqual(backend.items.map((entry) => entry.id).sort(), ['my.card', 'my_card'], 'no duplicate file');
  assert.equal(backend.items.find((entry) => entry.id === 'my.card').item.title, 'Dotted Edited');

  await DnD.Scenario.remove('my.card');
  assert.deepEqual(callsOf(backend, 'remove').map((call) => call[1]), ['my.card']);
  assert.deepEqual(backend.items.map((entry) => entry.id), ['my_card']);
  assert.deepEqual([...DnD.Scenario.list()].map((item) => item.id), ['my_card']);
});

test('scenario: an untimestamped legacy scenario never overwrites a newer file', async () => {
  const backend = fakeBackend({
    items: [{ id: 'test-scenario', item: { ...sampleScenario({ title: 'File Copy' }), id: 'test-scenario', updatedAt: '2020-01-01T00:00:00.000Z' } }]
  });
  const { DnD } = loadScenario({
    backend,
    legacy: [{ ...sampleScenario({ title: 'Legacy Copy' }), id: 'test-scenario' }]
  });
  await DnD.Scenario.init();
  assert.deepEqual(callsOf(backend, 'put'), []);
  assert.equal(backend.items.length, 1);
  assert.equal(backend.items[0].item.title, 'File Copy');
  assert.equal(DnD.Scenario.list()[0].title, 'File Copy');
  assert.equal(backend.initialized, true);
});

test('scenario: a truncated uninitialized library refuses to migrate', async () => {
  const backend = fakeBackend({
    truncated: true,
    items: [{ id: 'file-a', item: { ...sampleScenario({ id: 'file-a', title: 'File A' }), id: 'file-a' } }]
  });
  const { DnD } = loadScenario({ backend, legacy: [sampleScenario()] });
  await DnD.Scenario.init();
  const info = DnD.Scenario.info();
  assert.equal(info.readOnly, true);
  assert.equal(info.storage, 'files (unavailable)');
  assert.match(info.warning, /500|截断/);
  assert.equal(DnD.Scenario.list().length, 0);
  assert.deepEqual(callsOf(backend, 'put'), [], 'no writes while the list is truncated');
  assert.deepEqual(callsOf(backend, 'init'), [], 'no marker while the list is truncated');
});

test('scenario: sample library session plans validate', async (t) => {
  const { DnD } = loadScenario();
  const expectedXp = {
    'reptile-god-of-orlane': 300,
    'five-days-post-road': 450
  };
  let checked = 0;
  for (const name of Object.keys(expectedXp)) {
    const raw = await readSampleScenario(name);
    if (!raw) {
      t.diagnostic(`sample scenario missing: ${name}`);
      continue;
    }
    checked++;
    const result = DnD.Scenario.validate(raw);
    assert.equal(result.ok, true, `${name}: ${result.problems.join(' ')}`);
    assert.equal(result.scenario.sessionPlan.length, 3);
    const quest = result.scenario.seed.quests[0];
    assert.equal(quest.xp, expectedXp[name]);
    assert.equal(quest.xpScope, 'party');
    assert.equal(
      JSON.stringify(quest.sessions),
      JSON.stringify(result.scenario.sessionPlan.map((session) => session.id))
    );
  }
  if (!checked) return t.skip('no sample scenarios present');
});

test('scenario: an imported include-only scenario is rejected', async (t) => {
  const { DnD } = loadScenario();
  const raw = await readSampleScenario('reptile-god-of-orlane');
  if (!raw) return t.skip('library/scenarios/reptile-god-of-orlane is not present');
  const imported = { ...raw, files: {}, include: ['dm/adventure.md'], builtin: true };
  assert.throws(() => DnD.Scenario.importJson(JSON.stringify(imported)), /dm\/adventure\.md/);
});

test('scenario: a short inline adventure is rejected', async (t) => {
  const { DnD } = loadScenario();
  const raw = await readSampleScenario('reptile-god-of-orlane');
  if (!raw) return t.skip('library/scenarios/reptile-god-of-orlane is not present');
  const result = DnD.Scenario.validate({
    ...raw,
    files: { 'dm/adventure.md': '# 太短' }
  });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((problem) => problem.includes('dm/adventure.md')));
});

test('scenario: key event trigger is preserved and capped', () => {
  const { DnD } = loadScenario();
  const scenario = DnD.Scenario.normalize({
    id: 'trigger-test',
    title: 'Trigger Test',
    premise: 'A test.',
    start: { currentLocation: 'Mill', opening: 'Opening' },
    files: { 'dm/adventure.md': 'x'.repeat(1200) },
    seed: { quests: [], books: [], clocks: {}, flags: {}, dmNotes: '' },
    worldSeed: {},
    sessionPlan: [{
      id: 's1',
      number: 1,
      title: 'Session 1',
      summary: '',
      nextId: '',
      xpBudget: 100,
      keyEvents: [
        { id: 'e1', label: 'Gate', description: 'Full event', trigger: 'Session 1；磨坊；Nessa；谈判' },
        { id: 'e2', label: 'Long', description: 'Full event', trigger: 'x'.repeat(200) }
      ],
      keyChecks: [],
      keyEnemies: [],
      fallback: null,
      questIds: []
    }]
  });
  assert.equal(scenario.sessionPlan[0].keyEvents[0].trigger, 'Session 1；磨坊；Nessa；谈判');
  assert.equal(scenario.sessionPlan[0].keyEvents[1].trigger.length, 120);
});

test('scenario: quick generation prompt asks for an event trigger', () => {
  const { DnD } = loadScenario();
  const prompt = DnD.Scenario.generationPrompt({ title: 'Trigger Test', premise: 'A test.' });
  assert.match(prompt, /trigger/);
  assert.match(prompt, /≤100 字/);
  assert.match(prompt, /何时\/何地\/谁\/为什么/);
});
