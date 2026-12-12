import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWebModules } from './helpers/js-modules.mjs';

function loadWorkflow() {
  const context = loadWebModules({ localStorage: storage() });
  return context.DnD.ScenarioWorkflow;
}
function storage() {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}

// A saved `dnd-open-scenario` package shaped exactly like
// `DnD.Scenario.normalize(...)` returns it: flat meta fields, normalized
// worldSeed entities, a sessionPlan carrying events/checks/enemies/fallback.
function sampleScenario() {
  const fallback = {
    xp: {
      none: 0, flavor: 5, dialogue_minor: 10, dialogue_key: 20, investigation: 15,
      confrontation: 20, combat_minor: 20, combat_major: 40, side_quest_event: 25, main_quest_event: 50
    },
    dc: { very_easy: 5, easy: 10, medium: 15, hard: 20, very_hard: 25 },
    enemy: Object.fromEntries(['minion', 'standard', 'elite', 'boss'].map((role) => [role, {
      cr: { min: 0, max: 1 },
      xp: { min: 0, max: 100 },
      hp: { min: 1, max: 20 },
      ac: { min: 10, max: 15 },
      attacks: [{ name: 'Claw', bonus: 2, damage: '1d6' }]
    }]))
  };
  return {
    format: 'dnd-open-scenario',
    version: 1,
    id: 'sample-scenario',
    worldviewId: 'blackmarsh',
    title: 'Sample Scenario',
    subtitle: 'A mill mystery',
    author: 'Test Author',
    license: 'CC-BY-4.0',
    sourceUrl: '',
    tags: ['mystery'],
    level: { min: 1, max: 3 },
    players: '3–5',
    sessions: '2',
    language: '中文',
    tone: 'quiet mystery',
    premise: 'A bell rings under the old mill.',
    start: {
      currentLocation: 'Old Mill',
      region: 'Marsh',
      inWorldDate: '1st of Spring',
      timeOfDay: 'dusk',
      weather: 'mist',
      sessionTitle: 'Arrival',
      opening: 'The road ends at the mill.'
    },
    seed: {
      quests: [{
        id: 'find-bell',
        title: 'Find the Bell',
        status: 'active',
        category: 'main',
        objective: 'Find who rings the bell.',
        reward: 'The mill',
        notes: 'The miller lies.',
        xp: 300,
        xpScope: 'party',
        sessions: ['s1', 's2']
      }],
      npcs: [],
      books: [{
        id: 'ledger',
        title: 'Ledger',
        language: '中文',
        locations: ['old-mill'],
        repeatable: true,
        description: 'A water-stained ledger.',
        possible_effects: 'Names of the missing.',
        check: { ability: 'int', skill: 'investigation', dc: 12 },
        save: null,
        on_complete: {
          xp: 25,
          abilities: { int: 1 },
          spells: [],
          features: ['bell-toll'],
          tags: ['ledger'],
          notes: 'The last page is torn.'
        }
      }],
      clocks: { 'bell-ringing': { value: 1, max: 6, label: 'Bell ringing' } },
      flags: {},
      dmNotes: 'The bell is a warning, not a summon.'
    },
    worldSeed: {
      locations: [{
        id: 'old-mill',
        title: 'Old Mill',
        summary: 'A mill by the marsh.',
        aliases: [],
        tags: ['mill'],
        body: 'The mill wheel has not turned in years.',
        meta: { region: 'Marsh', type: 'mill', threat: 'easy', level: 2 },
        visibility: 'dm',
        secret: false
      }],
      routes: [],
      npcs: [{
        id: 'nessa',
        title: 'Nessa Grey',
        summary: 'The miller.',
        aliases: [],
        tags: [],
        body: 'Nessa keeps the mill key on a string.',
        meta: { locationId: 'old-mill' },
        visibility: 'dm',
        secret: false
      }],
      factions: [{
        id: 'guild',
        title: 'The Guild',
        summary: 'Buyers of grain.',
        aliases: [],
        tags: [],
        body: 'The guild wants the mill.',
        meta: { goal: 'Own the mill', stance: 'hostile' },
        visibility: 'dm',
        secret: false
      }],
      books: [{
        id: 'ledger-entry',
        title: 'Mill Ledger',
        summary: '',
        aliases: [],
        tags: [],
        body: 'Entries stop on the day the bell first rang.',
        meta: {},
        visibility: 'dm',
        secret: false
      }],
      lore: [],
      handouts: [{
        id: 'notice',
        title: 'Wanted Notice',
        summary: '',
        aliases: [],
        tags: [],
        body: 'A reward for news of the missing.',
        meta: {},
        visibility: 'players',
        secret: false
      }]
    },
    sessionPlan: [
      {
        id: 's1',
        number: 1,
        title: 'Arrival',
        summary: 'The party reaches the mill.',
        nextId: 's2',
        xpBudget: 100,
        keyEvents: [{
          id: 'e1',
          label: 'The gate',
          description: 'A guard stops the party.',
          kind: 'social',
          xp: 25,
          once: true,
          questId: 'find-bell'
        }],
        keyChecks: [{
          id: 'c1',
          label: 'Read the ledger',
          type: 'check',
          ability: 'int',
          skill: 'investigation',
          dc: 12,
          eventId: 'e1',
          success: 'You spot the torn page.',
          failure: 'The ink runs.',
          note: ''
        }],
        keyEnemies: [{
          id: 'x1',
          label: 'Marsh hound',
          eventId: 'e1',
          trigger: 'If the party lingers.',
          count: 1,
          role: 'minion',
          cr: 0.125,
          xp: 25,
          hp: 5,
          ac: 11,
          attacks: [{ name: 'Bite', bonus: 2, damage: '1d4' }],
          notes: ''
        }],
        fallback,
        questIds: ['find-bell']
      },
      {
        id: 's2',
        number: 2,
        title: 'The Bell',
        summary: 'The bell rings.',
        nextId: '',
        xpBudget: 100,
        keyEvents: [{
          id: 'e2',
          label: 'The bell',
          description: 'The bell rings under the mill.',
          kind: 'exploration',
          xp: 50,
          once: true,
          questId: 'find-bell'
        }],
        keyChecks: [],
        keyEnemies: [],
        fallback,
        questIds: ['find-bell']
      }
    ],
    files: {
      'dm/adventure.md': `# Adventure\n\n${'The mill stands by the marsh. '.repeat(50)}`,
      'dm/secrets.md': 'Nessa is the one ringing the bell.',
      'players/notice.md': 'A reward is offered for news of the missing.'
    },
    origin: {
      kind: 'agent',
      model: 'test-model',
      providerId: 'test-provider',
      fileName: '',
      sourceUrls: ['https://example.com/mill'],
      notes: '',
      createdAt: ''
    },
    createdAt: '',
    updatedAt: ''
  };
}

test('workflow: saved scenario maps into outline/world/details/stats', () => {
  const W = loadWorkflow();
  const raw = sampleScenario();
  const snapshot = JSON.stringify(raw);
  const draft = W.draftFromScenario(raw);
  assert.equal(draft.stages.outline.data.sessions.length, 2);
  assert.equal(draft.stages.world.data.worldSeed.locations.length, 1);
  assert.equal(draft.stages.details.data.files['dm/secrets.md'].length > 0, true);
  assert.equal(draft.stages.stats.data.sessionPlan.length, 2);
  assert.equal(draft.baseScenarioId, 'sample-scenario');
  assert.equal(draft.currentStage, 'review');
  assert.equal(draft.worldviewId, 'blackmarsh');
  assert.match(W.stagePrompt('outline', draft).system, /黑沼|Blackmarsh/);

  // seed.quests.sessions is the quest→session truth.
  assert.deepEqual([...draft.stages.outline.data.quests[0].sessionIds], ['s1', 's2']);
  assert.deepEqual([...draft.stages.outline.data.sessions[0].questIds], ['find-bell']);
  // Saved key events live in the outline only, so Stage 5 cannot duplicate ids.
  assert.equal(draft.stages.outline.data.events.length, 2);
  assert.equal(draft.stages.world.data.events.length, 0);
  assert.equal(draft.stages.details.data.eventDetails.length, 2);
  assert.equal(draft.stages.world.data.seed.quests[0].sessions.join(','), 's1,s2');
  assert.equal(draft.stages.details.data.worldDetails.find((d) => d.kind === 'npc').body.includes('Nessa'), true);
  assert.deepEqual([...draft.stages.details.data.bookDetails[0].onComplete.features], ['bell-toll']);
  assert.equal(draft.stages.stats.data.quests[0].xp, 300);
  assert.equal(draft.stages.stats.data.books[0].minutes > 0, true);
  assert.equal(draft.stages.stats.data.locations[0].threat, 'easy');
  assert.equal(draft.mode, 'revise');
  assert.equal(draft.sources[0].url, 'https://example.com/mill');

  // Mapping must not mutate the saved package.
  assert.equal(JSON.stringify(raw), snapshot);

  // Assembly must not lose the mapped files, notes, stats or book mechanics.
  const assembled = W.assembleScenario(draft);
  assert.equal(assembled.baseScenarioId, undefined);
  assert.equal(assembled.worldviewId, 'blackmarsh');
  assert.equal(assembled.files['dm/secrets.md'], draft.stages.details.data.files['dm/secrets.md']);
  assert.equal(Object.keys(assembled.files).length, 3);
  assert.equal(assembled.seed.dmNotes, 'The bell is a warning, not a summon.');
  assert.equal(assembled.sessionPlan.length, 2);
  assert.equal(assembled.sessionPlan[0].xpBudget, 100);
  assert.equal(assembled.sessionPlan[0].keyEvents[0].id, 'e1');
  assert.equal(assembled.sessionPlan[1].keyEvents[0].id, 'e2');
  assert.equal(assembled.seed.books[0].id, 'ledger');
  assert.equal(assembled.seed.books[0].minutes > 0, true);
  assert.equal(assembled.seed.books[0].onComplete.xp, 25);
  assert.deepEqual([...assembled.seed.books[0].onComplete.features], ['bell-toll']);
});

test('workflow: max-length scenario ids survive draft round-trips', async () => {
  const W = loadWorkflow();
  const id = 'a'.repeat(121);
  const scenario = sampleScenario();
  scenario.id = id;
  const draft = W.draftFromScenario(scenario);
  assert.equal(draft.baseScenarioId, id);
  assert.equal(draft.baseScenarioId.length, 121);

  const store = W.createDraftStore();
  await store.save(draft);
  const loaded = await store.get(draft.id);
  assert.equal(loaded.baseScenarioId, id);

  assert.equal(W.assembleScenario(draft).baseScenarioId, undefined);
});

test('workflow: empty world bodies do not create detail rows', () => {
  const W = loadWorkflow();
  const scenario = sampleScenario();
  scenario.worldSeed.routes = [{ id: 'empty-route', title: 'Empty Route', summary: '', body: '   ', meta: {} }];
  const draft = W.draftFromScenario(scenario);
  assert.equal(draft.stages.details.data.worldDetails.some((row) => row.id === 'empty-route'), false);
  assert.equal(draft.stages.details.data.worldDetails.some((row) => row.id === 'old-mill'), true);
});

test('workflow: stale sessionPlan questIds surface a review warning', () => {
  const W = loadWorkflow();
  const scenario = sampleScenario();
  scenario.sessionPlan[0].questIds = [];
  const draft = W.draftFromScenario(scenario);
  // Seed truth still wins; the correction is visible rather than silent.
  assert.deepEqual([...draft.stages.outline.data.sessions[0].questIds], ['find-bell']);
  assert.equal(
    draft.stages.review.validation.warnings.some(
      (w) => w.includes("session 's1'") && w.includes('seed.quests.sessions')
    ),
    true
  );
});

test('workflow: createDraft initializes five stages', () => {
  const W = loadWorkflow();
  const draft = W.createDraft({ mode: 'create', title: 'T', premise: 'P' });
  // Spread into a host-realm array: the module runs in a vm context, so a raw
  // cross-realm array fails deepStrictEqual on the prototype alone.
  assert.deepEqual([...W.STAGES], ['outline', 'world', 'details', 'stats', 'review']);
  assert.equal(draft.currentStage, 'outline');
  assert.equal(draft.summaryMode, 'player');
  for (const stage of W.STAGES) assert.equal(draft.stages[stage].status, 'pending');
});

test('workflow: normalizeDraft caps chat, versions and audit', () => {
  const W = loadWorkflow();
  const raw = W.createDraft({ mode: 'create' });
  raw.chat.outline = Array.from({ length: 60 }, (_, i) => ({ role: 'user', text: String(i) }));
  raw.versions.outline = Array.from({ length: 15 }, () => ({ copy: true }));
  raw.audit = Array.from({ length: 250 }, () => ({ tool: 'x' }));
  const draft = W.normalizeDraft(raw);
  assert.equal(draft.chat.outline.length, 40);
  assert.equal(draft.versions.outline.length, 10);
  assert.equal(draft.audit.length, 200);
});

test('workflow: draft store round-trips through localStorage fallback', async () => {
  const W = loadWorkflow();
  const store = W.createDraftStore();
  const draft = W.createDraft({ mode: 'create', title: 'Stored' });
  await store.save(draft);
  const loaded = await store.get(draft.id);
  assert.equal(loaded.brief.title, 'Stored');
  assert.equal((await store.list()).length, 1);
  assert.equal(await store.remove(draft.id), true);
  assert.equal(await store.get(draft.id), null);
});

test('workflow: outline normalizes ids and links', () => {
  const W = loadWorkflow();
  const outline = W.normalizeOutline({
    meta: { title: 'Marsh', premise: 'A bell rings.', level: { min: 1, max: 3 } },
    sessions: [{ number: 1, title: 'Arrival', nextId: 's2' }, { number: 2, title: 'Bell', nextId: '' }],
    locations: [{ id: 'Old Mill', title: 'Old Mill', region: 'Marsh' }],
    npcs: [{ id: 'Nessa Grey', name: 'Nessa', locationId: 'old-mill' }],
    events: [{ id: 'Gate', sessionId: 's1', label: 'Gate', description: 'Guards stop the party.' }],
    quests: [{ id: 'Find Bell', title: 'Find the bell', category: 'main', sessionIds: ['s1'] }]
  });
  assert.equal(outline.sessions[0].id, 's1');
  assert.equal(outline.locations[0].id, 'old-mill');
  assert.equal(outline.npcs[0].id, 'nessa-grey');
  assert.equal(outline.events[0].id, 'gate');
  assert.equal(outline.quests[0].category, 'main');
});

test('workflow: world entities keep visibility and secret', () => {
  const W = loadWorkflow();
  const world = W.normalizeWorld({
    worldSeed: {
      locations: [{ id: 'mill', title: 'Mill', visibility: 'players', secret: false }],
      npcs: [{ id: 'nessa', title: 'Nessa', secret: true }]
    }
  });
  assert.equal(world.worldSeed.locations[0].visibility, 'players');
  assert.equal(world.worldSeed.locations[0].secret, false);
  assert.equal(world.worldSeed.npcs[0].visibility, 'dm');
  assert.equal(world.worldSeed.npcs[0].secret, true);
});

test('workflow: stage 1 rejects missing event session and bad links', () => {
  const W = loadWorkflow();
  const draft = W.createDraft({ mode: 'create' });
  draft.stages.outline.data = W.normalizeOutline({
    meta: { title: 'T', premise: 'P' },
    sessions: [{ id: 's1', number: 1, title: 'One' }],
    events: [{ id: 'e1', sessionId: 's9', label: 'E', description: 'D' }]
  });
  const result = W.validateStage(draft, 'outline');
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('sessionId')));
});

test('workflow: stage 2 seeds stubs from outline and keeps ids', () => {
  const W = loadWorkflow();
  const draft = W.createDraft({ mode: 'create' });
  draft.stages.outline.data = W.normalizeOutline({
    meta: { title: 'T', premise: 'P' },
    sessions: [{ id: 's1', number: 1, title: 'One' }],
    locations: [{ id: 'mill', title: 'Mill' }],
    npcs: [{ id: 'nessa', name: 'Nessa' }],
    factions: [{ id: 'guild', title: 'Guild' }],
    quests: [{ id: 'q1', title: 'Q', category: 'main', sessionIds: ['s1'] }]
  });
  draft.stages.outline.status = 'approved';
  const seeded = W.seedStage2(draft);
  assert.equal(seeded.stages.world.data.worldSeed.locations[0].id, 'mill');
  assert.equal(seeded.stages.world.data.worldSeed.npcs[0].id, 'nessa');
  assert.equal(seeded.stages.world.data.worldSeed.factions[0].id, 'guild');
  assert.deepEqual([...seeded.stages.world.data.seed.quests[0].sessions], ['s1']);
});

test('workflow: stage 2 coverage requires every outline entity and quest', () => {
  const W = loadWorkflow();
  const draft = W.createDraft({ mode: 'create' });
  draft.stages.outline.data = W.normalizeOutline({
    meta: { title: 'T', premise: 'P' },
    sessions: [{ id: 's1', number: 1, title: 'One' }],
    locations: [{ id: 'mill', title: 'Mill' }],
    npcs: [{ id: 'nessa', name: 'Nessa' }],
    factions: [{ id: 'guild', title: 'Guild' }],
    quests: [{ id: 'q1', title: 'Q', category: 'main', sessionIds: ['s1'] }]
  });
  draft.stages.world.data = W.normalizeWorld({});
  const result = W.validateStage(draft, 'world');
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('location')));
  assert.ok(result.problems.some((p) => p.includes('quest')));
});

test('workflow: stage validation reports coverage counts and missing ids', () => {
  const W = loadWorkflow();
  const draft = W.createDraft({ mode: 'create' });
  draft.stages.outline.data = W.normalizeOutline({
    meta: { title: 'T', premise: 'P' },
    sessions: [{ id: 's1', number: 1, title: 'One' }],
    locations: [{ id: 'mill', title: 'Mill' }],
    npcs: [{ id: 'nessa', name: 'Nessa' }],
    factions: [{ id: 'guild', title: 'Guild' }],
    quests: [{ id: 'q1', title: 'Q', category: 'main', sessionIds: ['s1'] }]
  });
  draft.stages.world.data = W.normalizeWorld({});
  const world = W.validateStage(draft, 'world');
  assert.equal(typeof world.coverage.locations.expected, 'number');
  assert.ok(Array.isArray(world.coverage.locations.missing));
  assert.equal(world.coverage.locations.expected, 1);
  assert.deepEqual([...world.coverage.locations.missing], ['mill']);
  assert.equal(typeof world.coverage.events.outline, 'number');

  const outline = W.validateStage(draft, 'outline');
  assert.equal(typeof outline.coverage.sessions, 'number');
  assert.equal(outline.coverage.locations, 1);
});

// Builds a draft whose outline/world/details stages are valid under stage-3
// rules. Tests mutate the returned draft to provoke specific failures.
function buildDetailsDraft(W, mutate) {
  const draft = W.createDraft({ mode: 'create' });
  draft.stages.outline.data = W.normalizeOutline({
    meta: { title: 'Mill Marsh', premise: 'A bell rings.', level: { min: 1, max: 3 } },
    sessions: [{ id: 's1', number: 1, title: 'Arrival', nextId: '', questIds: ['q1'] }],
    locations: [{ id: 'mill', title: 'Mill' }],
    npcs: [{ id: 'nessa', name: 'Nessa' }],
    events: [{ id: 'e1', sessionId: 's1', label: 'Gate', description: 'Guards stop the party.' }],
    quests: [{ id: 'q1', title: 'Find the bell', category: 'main', sessionIds: ['s1'] }]
  });
  draft.stages.outline.status = 'approved';
  draft.stages.world.data = W.normalizeWorld({
    worldSeed: {
      locations: [{ id: 'mill', title: 'Mill', visibility: 'players', secret: false }],
      npcs: [{ id: 'nessa', title: 'Nessa', visibility: 'dm', secret: false }]
    },
    seed: {
      quests: [{ id: 'q1', title: 'Find the bell', category: 'main', sessions: ['s1'] }],
      books: [{ id: 'b1', title: 'Mill Ledger', language: 'en' }]
    },
    events: [],
    start: { currentLocation: 'Mill', opening: 'You arrive at the mill.' }
  });
  draft.stages.details.data = W.normalizeDetails({
    files: { 'dm/adventure.md': '# Adventure\n\n' + 'x'.repeat(1200) },
    worldDetails: [
      { kind: 'location', id: 'mill', body: 'The old mill stands by the marsh.' },
      { kind: 'npc', id: 'nessa', body: 'Nessa keeps the mill.' }
    ],
    eventDetails: [{
      sessionId: 's1',
      eventId: 'e1',
      description: 'Guards stop you.',
      clues: ['C1'],
      alternatives: 'Sneak past the guards.',
      failureForward: 'The bell rings.'
    }],
    checkDetails: [{ sessionId: 's1', eventId: 'e1', checkId: 'c1', label: 'Cross the yard', success: 'You cross.', failure: 'You fall.' }],
    enemyDetails: [{ sessionId: 's1', eventId: 'e1', enemyId: 'g1', label: 'Guard', trigger: 'On alarm' }],
    bookDetails: [{
      id: 'b1',
      description: 'A mill ledger of debts.',
      possible_effects: 'Reveals who owes the mill.',
      onComplete: {
        spells: ['Light'],
        features: ['Ledger Sense'],
        tags: ['lore'],
        notes: 'Authored by stage 3'
      }
    }],
    dmNotes: 'Secret detail notes',
    start: { opening: 'Detail opening' }
  });
  if (mutate) mutate(draft);
  return draft;
}

// Reuses the stage-3 fixture and attaches a stage-4 stats payload. A route
// entity is added in stage 2 because stats may fill route values but never
// creates entities.
function buildStatsDraft(W) {
  const draft = buildDetailsDraft(W, (d) => {
    d.stages.world.data.worldSeed.routes = W.normalizeWorld({
      worldSeed: { routes: [{ id: 'r1', title: 'Ford Road', meta: { from: 'Mill', to: 'Mill' } }] }
    }).worldSeed.routes;
  });
  draft.stages.stats.data = W.normalizeStats({
    sessionPlan: [{
      id: 's1',
      xpBudget: 300,
      keyEvents: [{ id: 'e1', xp: 25 }],
      keyChecks: [{ id: 'c1', type: 'check', ability: 'wis', skill: 'insight', dc: 14 }],
      keyEnemies: [{
        id: 'g1', count: 2, role: 'standard', cr: 0.5, xp: 100,
        hp: 13, ac: 13, attacks: [{ name: 'Spear', bonus: 4, damage: '1d6+2' }]
      }],
      fallback: {
        xp: { none: 0, flavor: 0, dialogue_minor: 5, dialogue_key: 20, investigation: 10, confrontation: 30, combat_minor: 25, combat_major: 75, side_quest_event: 15, main_quest_event: 30 },
        dc: { very_easy: 5, easy: 10, medium: 15, hard: 20, very_hard: 25 },
        enemy: {
          minion: { cr: { min: 0, max: 0.25 }, xp: { min: 10, max: 25 }, hp: { min: 4, max: 9 }, ac: { min: 10, max: 12 }, attacks: [] },
          standard: { cr: { min: 0.5, max: 1 }, xp: { min: 50, max: 200 }, hp: { min: 9, max: 18 }, ac: { min: 11, max: 14 }, attacks: [] },
          elite: { cr: { min: 2, max: 4 }, xp: { min: 450, max: 1100 }, hp: { min: 30, max: 60 }, ac: { min: 14, max: 17 }, attacks: [] },
          boss: { cr: { min: 5, max: 8 }, xp: { min: 1800, max: 3900 }, hp: { min: 60, max: 120 }, ac: { min: 15, max: 18 }, attacks: [] }
        }
      }
    }],
    quests: [{ id: 'q1', xp: 450, xpScope: 'participants' }],
    books: [{
      id: 'b1',
      minutes: 120,
      check: {
        ability: 'int',
        dc: 12,
        timing: 'completion',
        scope: 'each',
        fail: { wasteMinutes: 10, progressMinutes: 0, result: 'You close the ledger.' }
      },
      save: { ability: 'wis', dc: 11 },
      onComplete: { xp: 50, abilities: { int: 1 } }
    }],
    routes: [{ id: 'r1', minutes: 600, danger: 'safe', encounterChance: 20, waypoints: [{ atTravelMinute: 360, name: 'Ford', stop: true }] }],
    locations: [{ id: 'mill', threat: 'hard', level: 3 }]
  });
  return draft;
}

// Reuses the stats fixture and adds DM-only material: a secret file, a hidden
// NPC, a visible NPC and a 【DM】 marker in a player-visible location summary.
function buildSummaryDraft(W) {
  const draft = buildStatsDraft(W);
  draft.stages.details.data.files['dm/secrets.md'] = 'THE BELLKEEPER DID IT';
  const extraNpcs = W.normalizeWorld({
    worldSeed: {
      npcs: [
        { id: 'hidden-npc', title: 'Hidden NPC', summary: 'The hidden one.', visibility: 'dm', secret: true },
        { id: 'visible-npc', title: 'Visible NPC', summary: 'The visible one.', visibility: 'players', secret: false }
      ]
    }
  }).worldSeed.npcs;
  draft.stages.world.data.worldSeed.npcs.push(...extraNpcs);
  // Distinct stage-2/stage-3 texts make the precedence assertions unambiguous.
  draft.stages.world.data.start.opening = 'STAGE TWO OPENING';
  draft.stages.details.data.start.opening = 'STAGE THREE OPENING';
  const visibleNpc = draft.stages.world.data.worldSeed.npcs.find((npc) => npc.id === 'visible-npc');
  const hiddenNpc = draft.stages.world.data.worldSeed.npcs.find((npc) => npc.id === 'hidden-npc');
  visibleNpc.body = 'STAGE TWO VISIBLE NPC BODY';
  hiddenNpc.body = 'STAGE TWO HIDDEN NPC BODY';
  draft.stages.details.data.worldDetails.push(
    { kind: 'npc', id: 'visible-npc', body: 'STAGE THREE VISIBLE NPC BODY' },
    { kind: 'npc', id: 'hidden-npc', body: 'STAGE THREE HIDDEN NPC BODY' }
  );
  // Player-visible routes/books only appear in the DM view.
  draft.stages.world.data.worldSeed.routes[0].visibility = 'players';
  draft.stages.details.data.worldDetails.push(
    { kind: 'route', id: 'r1', body: 'STAGE THREE ROUTE BODY' }
  );
  draft.stages.world.data.worldSeed.books = W.normalizeWorld({
    worldSeed: {
      books: [{ id: 'visible-book', title: 'Visible Tome', summary: 'A visible tome.', visibility: 'players' }]
    }
  }).worldSeed.books;
  draft.stages.details.data.worldDetails.push(
    { kind: 'book', id: 'visible-book', body: 'STAGE THREE BOOK BODY' }
  );
  draft.stages.world.data.worldSeed.locations[0].summary = 'A visible mill 【DM】 note.';
  return draft;
}

test('workflow: normalizeStats keeps session, quest, book, route and location values', () => {
  const W = loadWorkflow();
  const stats = W.normalizeStats({
    sessionPlan: [{
      id: 's1',
      xpBudget: 300,
      keyEvents: [{ id: 'e1', xp: 25 }],
      keyChecks: [{ id: 'c1', type: 'check', ability: 'wis', skill: 'insight', dc: 14 }],
      keyEnemies: [{
        id: 'g1', count: 2, role: 'standard', cr: 0.5, xp: 100,
        hp: 13, ac: 13, attacks: [{ name: 'Spear', bonus: 4, damage: '1d6+2' }]
      }],
      fallback: {
        xp: { none: 0, flavor: 0, dialogue_minor: 5, dialogue_key: 20, investigation: 10, confrontation: 30, combat_minor: 25, combat_major: 75, side_quest_event: 15, main_quest_event: 30 },
        dc: { very_easy: 5, easy: 10, medium: 15, hard: 20, very_hard: 25 },
        enemy: {
          minion: { cr: { min: 0, max: 0.25 }, xp: { min: 10, max: 25 }, hp: { min: 4, max: 9 }, ac: { min: 10, max: 12 }, attacks: [] },
          standard: { cr: { min: 0.5, max: 1 }, xp: { min: 50, max: 200 }, hp: { min: 9, max: 18 }, ac: { min: 11, max: 14 }, attacks: [] },
          elite: { cr: { min: 2, max: 4 }, xp: { min: 450, max: 1100 }, hp: { min: 30, max: 60 }, ac: { min: 14, max: 17 }, attacks: [] },
          boss: { cr: { min: 5, max: 8 }, xp: { min: 1800, max: 3900 }, hp: { min: 60, max: 120 }, ac: { min: 15, max: 18 }, attacks: [] }
        }
      }
    }],
    quests: [{ id: 'q1', xp: 450, xpScope: 'party' }],
    books: [{ id: 'b1', minutes: 120, check: null, save: null, onComplete: { xp: 50, abilities: { int: 1 } } }],
    routes: [{ id: 'r1', minutes: 600, danger: 'unsafe', encounterChance: 20, waypoints: [{ atTravelMinute: 360, name: 'Ford', stop: true }] }],
    locations: [{ id: 'mill', threat: 'hard', level: 3 }]
  });
  assert.equal(stats.sessionPlan[0].keyChecks[0].dc, 14);
  assert.equal(stats.sessionPlan[0].keyEnemies[0].hp, 13);
  assert.equal(stats.routes[0].minutes, 600);
  assert.equal(stats.locations[0].threat, 'hard');
  // Stage 4 normalizes only the onComplete fields it owns.
  assert.deepEqual(Object.keys(stats.books[0].onComplete).sort(), ['abilities', 'xp']);
  assert.equal(stats.books[0].onComplete.xp, 50);
  assert.equal(stats.books[0].onComplete.abilities.int, 1);
});

test('workflow: assembly merges stats into sessionPlan, quests, books, routes and locations', () => {
  const W = loadWorkflow();
  const scenario = W.assembleScenario(buildStatsDraft(W));
  const plan = scenario.sessionPlan[0];
  const enemy = plan.keyEnemies[0];
  const book = scenario.seed.books[0];
  assert.equal(plan.xpBudget, 300);
  assert.equal(plan.keyEvents[0].xp, 25);
  assert.equal(plan.keyChecks[0].dc, 14);
  assert.equal(plan.keyChecks[0].success, 'You cross.');
  assert.equal(enemy.hp, 13);
  assert.equal(enemy.count, 2);
  assert.equal(enemy.role, 'standard');
  assert.equal(enemy.cr, 0.5);
  assert.equal(enemy.xp, 100);
  assert.equal(enemy.ac, 13);
  assert.equal(enemy.attacks[0].name, 'Spear');
  assert.equal(enemy.trigger, 'On alarm');
  assert.equal(plan.fallback.xp.none, 0);
  assert.equal(plan.fallback.xp.combat_major, 75);
  assert.equal(plan.questIds[0], 'q1');
  assert.equal(scenario.seed.quests[0].xp, 450);
  assert.equal(scenario.seed.quests[0].xpScope, 'participants');
  assert.equal(book.minutes, 120);
  assert.equal(book.check.dc, 12);
  assert.equal(book.save.ability, 'wis');
  // Stage 4 owns only onComplete.xp/abilities; stage-3 book content survives.
  assert.deepEqual([...book.onComplete.spells], ['Light']);
  assert.deepEqual([...book.onComplete.features], ['Ledger Sense']);
  assert.deepEqual([...book.onComplete.tags], ['lore']);
  assert.equal(book.onComplete.notes, 'Authored by stage 3');
  assert.equal(book.onComplete.xp, 50);
  assert.equal(book.onComplete.abilities.int, 1);
  const routeMeta = scenario.worldSeed.routes[0].meta;
  assert.equal(routeMeta.minutes, 600);
  assert.equal(routeMeta.danger, 'safe');
  assert.equal(routeMeta.encounterChance, 20);
  assert.equal(routeMeta.checkinMinutes, undefined);
  assert.equal(routeMeta.waypoints[0].atTravelMinute, 360);
  assert.equal(routeMeta.waypoints[0].name, 'Ford');
  assert.equal(scenario.worldSeed.locations[0].meta.threat, 'hard');
  assert.equal(scenario.worldSeed.locations[0].meta.level, 3);
  assert.equal(scenario.origin.kind, 'agent');
});

test('workflow: stage 4 updates preset item stats and assembly applies them', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  draft.stages.world.data.worldSeed.items = W.normalizeWorld({
    worldSeed: {
      items: [{
        id: 'ember',
        title: 'Ember',
        meta: {
          item: { name: 'Ember', slot: 'weapon', tier: 1 },
          spawn: { source: 'quest', trigger: 'after the forge', sessionId: 's1', once: true }
        }
      }]
    }
  }).worldSeed.items;
  const res = W.executeTool('scenario_set_stats', {
    target: 'item',
    items: [{
      id: 'ember',
      tier: 2,
      damage: '2d6',
      damageType: 'slashing',
      effects: [{ kind: 'attack', value: '+1' }],
      price: 400
    }]
  }, draft, 'stats');
  assert.equal(res.ok, true, JSON.stringify(res.problems || []));
  assert.equal(res.draft.stages.stats.data.items[0].tier, 2);
  const scenario = W.assembleScenario(res.draft);
  const item = scenario.worldSeed.items[0];
  assert.equal(item.meta.item.tier, 2);
  assert.equal(item.meta.item.damage, '2d6');
  assert.equal(item.meta.item.effects[0].value, '+1');
  assert.equal(item.meta.spawn.trigger, 'after the forge');

  const bad = W.executeTool('scenario_set_stats', {
    target: 'item',
    items: [{ id: 'ember', requirements: { attributes: { luck: 10 } } }]
  }, res.draft, 'stats');
  assert.equal(bad.ok, false);
  assert.match(bad.problems[0], /未知属性需求键/);
});

test('workflow: stage 4 requires complete fallback and valid refs', () => {
  const W = loadWorkflow();
  const bad = buildStatsDraft(W);
  delete bad.stages.stats.data.sessionPlan[0].fallback.enemy.boss;
  const result = W.validateStage(bad, 'stats');
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('fallback')));
});

test('workflow: stage 4 accepts a complete stats object', () => {
  const W = loadWorkflow();
  const good = W.validateStage(buildStatsDraft(W), 'stats');
  assert.equal(good.ok, true, good.problems.join(' '));
  assert.equal(good.coverage.sessionPlan, 1);
});

test('workflow: stage 4 requires a stats row for every outline session', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  draft.stages.stats.data.sessionPlan = [];
  const result = W.validateStage(draft, 'stats');
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('sessionPlan') && p.includes('s1')));
  assert.equal(W.validateDraft(draft).ok, false);
});

test('workflow: stage 4 requires a threat for every main location', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  draft.stages.stats.data.locations = [];
  const result = W.validateStage(draft, 'stats');
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('threat') && p.includes('mill')));
});

test('workflow: stage 4 requires a stats row for every world route', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  draft.stages.stats.data.routes = [];
  const result = W.validateStage(draft, 'stats');
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('routes') && p.includes('r1')));
  assert.equal(W.validateDraft(draft).ok, false);
});

test('workflow: stage 4 rejects a negative xp budget', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  draft.stages.stats.data.sessionPlan[0].xpBudget = -10;
  const result = W.validateStage(draft, 'stats');
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('xpBudget')));
});

test('workflow: a complete draft passes final validation', () => {
  const W = loadWorkflow();
  const result = W.validateDraft(buildStatsDraft(W));
  assert.equal(result.ok, true, result.problems.join(' '));
});

test('workflow: final validation requires dm notes for world/notes/dm.md', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  draft.stages.details.data.dmNotes = '';
  draft.stages.world.data.seed.dmNotes = '';
  const result = W.validateDraft(draft);
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((problem) => problem.includes('dmNotes')));
});

test('workflow: final validation requires title and premise for campaign-card.md', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  draft.stages.outline.data.meta.title = '';
  draft.stages.outline.data.meta.premise = '';
  const result = W.validateDraft(draft);
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((problem) => problem.includes('campaign-card.md')));
});

test('workflow: quest.sessions is the single source of truth', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  assert.deepEqual([...draft.stages.world.data.seed.quests[0].sessions], ['s1']);
  draft.stages.outline.data.sessions[0].questIds = [];
  const result = W.validateDraft(draft);
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('questIds')));
});

test('workflow: details normalize files and detail records', () => {
  const W = loadWorkflow();
  const details = W.normalizeDetails({
    files: { '../evil.md': 'x', 'dm/adventure.md': '# A\n\n' + 'x'.repeat(1200) },
    worldDetails: [{ kind: 'location', id: 'mill', body: 'Mill body' }],
    eventDetails: [{ sessionId: 's1', eventId: 'e1', description: 'D', clues: ['C'] }],
    checkDetails: [{ sessionId: 's1', eventId: 'e1', checkId: 'c1', label: 'L', success: 'S', failure: 'F', note: '' }],
    enemyDetails: [{ sessionId: 's1', eventId: 'e1', enemyId: 'g1', label: 'G', trigger: 'T', notes: '' }],
    bookDetails: [{ id: 'b1', description: 'Book', possible_effects: 'Effect', discoveries: [] }],
    dmNotes: 'Secret',
    start: { opening: 'Opening' }
  });
  assert.equal(details.files['../evil.md'], undefined);
  assert.equal(details.files['dm/adventure.md'].length >= 1200, true);
  assert.equal(details.checkDetails[0].eventId, 'e1');
});

test('workflow: stage 3 requires adventure length and event coverage', () => {
  const W = loadWorkflow();

  const short = buildDetailsDraft(W, (draft) => {
    draft.stages.details.data = W.normalizeDetails({ files: { 'dm/adventure.md': 'too short' } });
  });
  const shortResult = W.validateStage(short, 'details');
  assert.equal(shortResult.ok, false);
  assert.ok(shortResult.problems.some((p) => p.includes('adventure')));

  const missingEvent = buildDetailsDraft(W);
  missingEvent.stages.outline.data.events.push({
    id: 'e2', sessionId: 's1', label: 'Bell', kind: '', once: true, questId: '', description: 'The bell tolls.'
  });
  const result = W.validateStage(missingEvent, 'details');
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('eventDetails')));
});

test('workflow: assembly maps stages into dnd-open-scenario', () => {
  const W = loadWorkflow();
  const draft = buildDetailsDraft(W, (d) => {
    d.stages.world.data.start.opening = 'Stage 2 opening.';
    d.stages.world.data.seed.dmNotes = 'Stage 2 notes.';
  });
  const scenario = W.assembleScenario(draft);
  assert.equal(scenario.format, 'dnd-open-scenario');
  assert.equal(scenario.start.currentLocation, 'Mill');
  assert.equal(scenario.start.opening, 'Detail opening');
  assert.equal(scenario.files['dm/adventure.md'].length >= 1200, true);

  // worldSeed bodies merge, preserving stage 2 visibility/secret.
  assert.equal(scenario.worldSeed.locations[0].id, 'mill');
  assert.equal(scenario.worldSeed.locations[0].body, 'The old mill stands by the marsh.');
  assert.equal(scenario.worldSeed.locations[0].visibility, 'players');
  assert.equal(scenario.worldSeed.locations[0].secret, false);
  assert.equal(scenario.worldSeed.npcs[0].visibility, 'dm');

  // details win over stage 2 high-level notes, and book details patch books.
  assert.equal(scenario.seed.dmNotes, 'Secret detail notes');
  const book = scenario.seed.books.find((b) => b.id === 'b1');
  assert.ok(book);
  assert.equal(book.description, 'A mill ledger of debts.');
  assert.equal(book.possibleEffects, 'Reveals who owes the mill.');

  // sessionPlan binds checks/enemies/quests and composes key-event text.
  const session = scenario.sessionPlan[0];
  assert.deepEqual([...session.questIds], ['q1']);
  assert.equal(session.keyChecks[0].eventId, 'e1');
  assert.equal(session.keyEnemies[0].eventId, 'e1');
  const keyEvent = session.keyEvents.find((e) => e.id === 'e1');
  assert.ok(keyEvent.description.includes('Guards stop you.'));
  assert.ok(keyEvent.description.includes('线索：C1'));
  assert.ok(keyEvent.description.includes('替代路径：Sneak past the guards.'));
  assert.ok(keyEvent.description.includes('失败推进：The bell rings.'));
});

test('workflow: assembly keeps stage 2 body when a detail body is empty', () => {
  const W = loadWorkflow();
  const draft = buildDetailsDraft(W, (d) => {
    d.stages.world.data.worldSeed.npcs[0].body = 'Seeded NPC body.';
    d.stages.details.data.worldDetails = W.normalizeDetails({
      worldDetails: [{ kind: 'npc', id: 'nessa', body: '' }]
    }).worldDetails;
  });
  const scenario = W.assembleScenario(draft);
  assert.equal(scenario.worldSeed.npcs[0].body, 'Seeded NPC body.');
});

test('workflow: stage 3 rejects unsafe detail files and size overflows', () => {
  const W = loadWorkflow();

  for (const path of ['../evil.md', 'players/memory/x.md', 'dm\\adventure.md', 'dm/con.md']) {
    const draft = buildDetailsDraft(W);
    draft.stages.details.data.files[path] = 'payload';
    const result = W.validateStage(draft, 'details');
    assert.equal(result.ok, false, `expected ${path} to fail`);
    assert.ok(result.problems.some((p) => p.includes('非法文件路径')), `expected ${path} to be reported`);
  }

  const tooMany = buildDetailsDraft(W);
  for (let i = 0; i < 48; i++) tooMany.stages.details.data.files[`dm/extra-${i}.md`] = 'x';
  const manyResult = W.validateStage(tooMany, 'details');
  assert.equal(manyResult.ok, false);
  assert.ok(manyResult.problems.some((p) => p.includes('文件数量')));

  const tooBig = buildDetailsDraft(W);
  tooBig.stages.details.data.files['dm/huge.md'] = 'x'.repeat(200001);
  const bigResult = W.validateStage(tooBig, 'details');
  assert.equal(bigResult.ok, false);
  assert.ok(bigResult.problems.some((p) => p.includes('单文件上限')));

  const tooTotal = buildDetailsDraft(W);
  for (let i = 0; i < 3; i++) tooTotal.stages.details.data.files[`dm/big-${i}.md`] = 'x'.repeat(200000);
  const totalResult = W.validateStage(tooTotal, 'details');
  assert.equal(totalResult.ok, false);
  assert.ok(totalResult.problems.some((p) => p.includes('总字数')));
});

test('workflow: stage 3 warns per session without a non-combat path', () => {
  const W = loadWorkflow();
  const draft = buildDetailsDraft(W, (d) => {
    d.stages.details.data.eventDetails[0].alternatives = '';
  });
  const result = W.validateStage(draft, 'details');
  assert.ok(result.warnings.some((w) => w.includes('session s1') && w.includes('非战斗')));
});

test('workflow: stage 3 warns on orphan book details', () => {
  const W = loadWorkflow();
  const draft = buildDetailsDraft(W, (d) => {
    d.stages.details.data.bookDetails.push({
      id: 'orphan', description: 'No matching book.', possible_effects: '', discoveries: [], onComplete: {}
    });
  });
  const result = W.validateStage(draft, 'details');
  assert.ok(result.warnings.some((w) => w.includes('orphan') && w.includes('seed.books')));
});

test('workflow: stage 3 rejects structured player characters', () => {
  const W = loadWorkflow();
  const draft = buildDetailsDraft(W, (d) => {
    d.stages.world.data.seed.characters = [];
  });
  const result = W.validateStage(draft, 'details');
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('characters')));
});

test('workflow: stage 3 rejects session-level structured characters', () => {
  const W = loadWorkflow();
  const draft = buildDetailsDraft(W, (d) => {
    d.stages.outline.data.sessions[0].characters = [];
  });
  const result = W.validateStage(draft, 'details');
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('sessions[0].characters')));
});

test('workflow: player summary hides secrets, dm files and stats', () => {
  const W = loadWorkflow();
  const summary = W.buildSummary(buildSummaryDraft(W), 'player');
  assert.equal(summary.mode, 'player');
  assert.equal(summary.markdown.includes('THE BELLKEEPER DID IT'), false);
  assert.equal(summary.markdown.includes('Hidden NPC'), false);
  assert.equal(summary.markdown.includes('Visible NPC'), true);
  assert.equal(summary.markdown.includes('DC 14'), false);
  assert.equal(summary.sections.some((s) => s.id === 'stats'), false);
});

test('workflow: dm summary includes secrets and stats', () => {
  const W = loadWorkflow();
  const draft = buildSummaryDraft(W);
  const before = JSON.stringify(draft.stages);
  const summary = W.buildSummary(draft, 'dm');
  assert.equal(summary.mode, 'dm');
  assert.equal(summary.markdown.includes('THE BELLKEEPER DID IT'), true);
  assert.equal(summary.markdown.includes('Hidden NPC'), true);
  assert.equal(summary.markdown.includes('DC 14'), true);
  // Deriving a summary — including the DM stats view — must not touch the draft.
  assert.equal(JSON.stringify(draft.stages), before);
});

test('workflow: player summary flags secret markers in visible fields', () => {
  const W = loadWorkflow();
  const summary = W.buildSummary(buildSummaryDraft(W), 'player');
  assert.equal(summary.secretProblems.length > 0, true);
  assert.ok(summary.secretProblems.some((p) => p.includes('【DM】')));
});

test('workflow: dm summary renders stage-3 entity bodies instead of stage 2', () => {
  const W = loadWorkflow();
  const draft = buildSummaryDraft(W);
  const player = W.buildSummary(draft, 'player');
  const dm = W.buildSummary(draft, 'dm');
  // Player-visible entity body: authoritative stage 3 wins in the DM view.
  assert.equal(dm.markdown.includes('STAGE THREE VISIBLE NPC BODY'), true);
  assert.equal(dm.markdown.includes('STAGE TWO VISIBLE NPC BODY'), false);
  // Hidden entity body follows the same precedence.
  assert.equal(dm.markdown.includes('STAGE THREE HIDDEN NPC BODY'), true);
  assert.equal(dm.markdown.includes('STAGE TWO HIDDEN NPC BODY'), false);
  // The player view still carries no entity bodies at all.
  assert.equal(player.markdown.includes('STAGE THREE VISIBLE NPC BODY'), false);
  assert.equal(player.markdown.includes('STAGE TWO VISIBLE NPC BODY'), false);
});

test('workflow: summaries prefer the stage-3 opening', () => {
  const W = loadWorkflow();
  const draft = buildSummaryDraft(W);
  const player = W.buildSummary(draft, 'player');
  const dm = W.buildSummary(draft, 'dm');
  assert.equal(player.markdown.includes('STAGE THREE OPENING'), true);
  assert.equal(dm.markdown.includes('STAGE THREE OPENING'), true);
  assert.equal(player.markdown.includes('STAGE TWO OPENING'), false);
  assert.equal(dm.markdown.includes('STAGE TWO OPENING'), false);
});

test('workflow: dm summary lists player-visible routes and books', () => {
  const W = loadWorkflow();
  const draft = buildSummaryDraft(W);
  const player = W.buildSummary(draft, 'player');
  const dm = W.buildSummary(draft, 'dm');
  assert.equal(dm.markdown.includes('Ford Road'), true);
  assert.equal(dm.markdown.includes('STAGE THREE ROUTE BODY'), true);
  assert.equal(dm.markdown.includes('Visible Tome'), true);
  assert.equal(dm.markdown.includes('STAGE THREE BOOK BODY'), true);
  assert.equal(player.markdown.includes('Ford Road'), false);
  assert.equal(player.markdown.includes('Visible Tome'), false);
});

test('workflow: context window precedence and clamping', () => {
  const W = loadWorkflow();
  assert.equal(W.resolveContextWindow({ assignment: { contextWindow: 128000 } }), 128000);
  assert.equal(W.resolveContextWindow({ assignment: { contextWindow: 0 }, provider: { modelMeta: { m: { contextWindow: 1000000 } } }, model: 'm' }), 1000000);
  assert.equal(W.resolveContextWindow({ assignment: { contextWindow: 0 }, provider: { models: ['unknown'] }, model: 'unknown' }), 200000);
  assert.equal(W.resolveContextWindow({ assignment: { contextWindow: 9999999 } }), 2000000);
});

test('workflow: stage token limits and tool caps', () => {
  const W = loadWorkflow();
  assert.equal(W.stageMaxTokens('outline', 24000), 8000);
  assert.equal(W.stageMaxTokens('details', 24000), 16000);
  assert.deepEqual({ ...W.toolResultLimits('outline', 200000) }, { single: 40000, cumulative: 300000 });
  assert.equal(W.toolResultLimits('review', 1000000).single, 125000);
});

// Stage-1 outline input used by the tool tests. It passes `validateOutline`:
// one linear session, an event bound to it, and a quest linked both ways.
function validOutlineInput() {
  return {
    meta: { title: 'T', premise: 'P', level: { min: 1, max: 3 } },
    sessions: [{ id: 's1', number: 1, title: 'One', nextId: '', questIds: ['q1'] }],
    locations: [{ id: 'mill', title: 'Mill' }],
    npcs: [{ id: 'nessa', name: 'Nessa' }],
    events: [{ id: 'e1', sessionId: 's1', label: 'Gate', description: 'Guards stop the party.' }],
    quests: [{ id: 'q1', title: 'Q', category: 'main', sessionIds: ['s1'] }]
  };
}

function buildOutlineDraft(W, mutate) {
  const draft = W.createDraft({ mode: 'create' });
  draft.stages.outline.data = W.normalizeOutline(validOutlineInput());
  if (mutate) mutate(draft);
  return draft;
}

// A two-session outline whose events have no stage-3/4 references. Stage-5
// tests use it to delete a session or remove an unreferenced outline event.
function buildTwoSessionOutlineDraft(W) {
  const draft = W.createDraft({ mode: 'create' });
  draft.stages.outline.data = W.normalizeOutline({
    meta: { title: 'T', premise: 'P', level: { min: 1, max: 3 } },
    sessions: [
      { id: 's1', number: 1, title: 'One', nextId: 's2' },
      { id: 's2', number: 2, title: 'Two', nextId: '' }
    ],
    locations: [{ id: 'mill', title: 'Mill' }],
    npcs: [{ id: 'nessa', name: 'Nessa' }],
    events: [
      { id: 'e1', sessionId: 's2', label: 'Gate', description: 'Guards stop the party.' },
      { id: 'e2', sessionId: 's2', label: 'Bell', description: 'The bell tolls.' }
    ],
    quests: []
  });
  return draft;
}

// A file-mode draft with line-numbered source text so offset/limit is visible.
function buildSourceDraft(W) {
  const draft = W.createDraft({ mode: 'file', title: 'T', premise: 'P' });
  draft.brief.sourceText = Array.from({ length: 10 }, (_, i) => `source line ${i + 1}`).join('\n');
  return draft;
}

test('workflow tools: stage 1 exposes only stage 1 tools', () => {
  const W = loadWorkflow();
  const names = W.toolsFor('outline').map((t) => t.function.name);
  assert.deepEqual([...names].sort(), ['scenario_finish', 'scenario_read', 'scenario_search', 'scenario_write_outline']);
});

test('workflow tools: read summary and search current draft', () => {
  const W = loadWorkflow();
  const draft = buildOutlineDraft(W);
  const result = W.executeTool('scenario_read', { target: 'summary' }, draft, 'outline');
  assert.equal(result.ok, true);
  assert.equal(result.result.outline.npcs.length, 1);
  const found = W.executeTool('scenario_search', { query: 'Nessa' }, draft, 'outline');
  assert.equal(found.ok, true);
  assert.equal(found.result[0].id, 'nessa');
});

test('workflow tools: read file, source and problems targets', () => {
  const W = loadWorkflow();
  const details = buildDetailsDraft(W);
  const file = W.executeTool('scenario_read', { target: 'file', path: 'dm/adventure.md', limit: 5 }, details, 'details');
  assert.equal(file.ok, true);
  assert.equal(file.result.path, 'dm/adventure.md');
  assert.equal(file.result.content.split('\n').length <= 5, true);
  const source = W.executeTool('scenario_read', { target: 'source', limit: 5 }, buildSourceDraft(W), 'outline');
  assert.equal(source.ok, true);
  assert.equal(source.result.content.startsWith('source line 1'), true);
  const problems = W.executeTool('scenario_read', { target: 'problems' }, buildOutlineDraft(W), 'outline');
  assert.equal(problems.ok, true);
  assert.equal(problems.result.ok, true);
});

test('workflow tools: outline write is atomic and validates', () => {
  const W = loadWorkflow();
  const draft = W.createDraft({ mode: 'create' });
  const ok = W.executeTool('scenario_write_outline', validOutlineInput(), draft, 'outline');
  assert.equal(ok.ok, true);
  assert.equal(ok.draft.stages.outline.data.sessions[0].id, 's1');
  assert.equal(ok.draft.stages.outline.status, 'draft');
  const duplicateSessions = validOutlineInput();
  duplicateSessions.sessions = [
    { id: 's1', number: 1, title: 'One', nextId: 's1' },
    { id: 's1', number: 2, title: 'Two', nextId: '' }
  ];
  const bad = W.executeTool('scenario_write_outline', duplicateSessions, draft, 'outline');
  assert.equal(bad.ok, false);
  assert.ok(bad.result.problems.some((p) => p.includes('重复')));
  assert.deepEqual(bad.draft, draft);
});

test('workflow tools: stage 1 finish returns ready and problems', () => {
  const W = loadWorkflow();
  const ok = W.executeTool('scenario_finish', {}, buildOutlineDraft(W), 'outline');
  assert.equal(ok.result.ok, true);
  assert.equal(ok.draft.stages.outline.status, 'ready');
  const bad = W.executeTool('scenario_finish', {}, W.createDraft({ mode: 'create' }), 'outline');
  assert.equal(bad.result.ok, false);
  assert.ok(bad.result.problems.length > 0);
  assert.notEqual(bad.draft.stages.outline.status, 'ready');
});

test('workflow tools: failed finish leaves the draft untouched', () => {
  const W = loadWorkflow();
  const written = W.executeTool('scenario_write_outline', validOutlineInput(), W.createDraft({ mode: 'create' }), 'outline');
  assert.equal(written.ok, true);
  const outlineBefore = JSON.stringify(written.draft.stages.outline);
  const auditBefore = written.draft.audit.length;

  // Wrong-stage finish: the world stage has no data yet.
  const wrongStage = W.executeTool('scenario_finish', {}, written.draft, 'world');
  assert.equal(wrongStage.result.ok, false);
  assert.deepEqual(wrongStage.draft, written.draft);
  assert.equal(JSON.stringify(wrongStage.draft.stages.outline), outlineBefore);
  assert.equal(wrongStage.draft.audit.length, auditBefore);
  assert.equal(wrongStage.result.nextStage, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(wrongStage.result, 'nextStage'), false);

  // Invalid current-stage draft: same no-op contract.
  const broken = buildOutlineDraft(W, (draft) => {
    draft.stages.outline.data.sessions = [];
  });
  const brokenBefore = JSON.stringify(broken);
  const failed = W.executeTool('scenario_finish', {}, broken, 'outline');
  assert.equal(failed.result.ok, false);
  assert.ok(failed.result.problems.length > 0);
  assert.deepEqual(failed.draft, broken);
  assert.equal(JSON.stringify(failed.draft), brokenBefore);
  assert.equal(failed.result.nextStage, undefined);
});

test('workflow tools: source and file reads are capped by characters', () => {
  const W = loadWorkflow();
  const sourceDraft = buildSourceDraft(W);
  sourceDraft.brief.sourceText = 'x'.repeat(50000);
  const source = W.executeTool('scenario_read', { target: 'source' }, sourceDraft, 'outline');
  assert.equal(source.ok, true);
  assert.equal(source.result.truncated, true);
  assert.ok(source.result.content.length <= 40000);

  const details = buildDetailsDraft(W, (draft) => {
    draft.stages.details.data.files['dm/long.md'] = 'y'.repeat(50000);
  });
  const file = W.executeTool('scenario_read', { target: 'file', path: 'dm/long.md' }, details, 'details');
  assert.equal(file.ok, true);
  assert.equal(file.result.truncated, true);
  assert.ok(file.result.content.length <= 40000);

  // Multi-line files resume at a line boundary instead of skipping lines.
  const lineDraft = buildDetailsDraft(W, (draft) => {
    draft.stages.details.data.files['dm/lines.md'] = Array.from({ length: 400 }, (_, i) => `${i}:`.padEnd(200, 'z')).join('\n');
  });
  const lines = W.executeTool('scenario_read', { target: 'file', path: 'dm/lines.md' }, lineDraft, 'details');
  assert.equal(lines.ok, true);
  assert.equal(lines.result.truncated, true);
  assert.ok(lines.result.content.length <= 40000);
  assert.ok(lines.result.nextOffset > 0 && lines.result.nextOffset < 400);
});

test('workflow tools: failures carry message and hint', () => {
  const W = loadWorkflow();
  const denied = W.executeTool('scenario_write_outline', {}, W.createDraft({ mode: 'create' }), 'world');
  assert.equal(denied.ok, false);
  assert.equal(denied.result.message, denied.result.error);
  assert.equal(typeof denied.result.hint, 'string');
  assert.ok(denied.result.hint.length > 0);
});

test('workflow tools: entity read finds seed npcs and books', () => {
  const W = loadWorkflow();
  const draft = W.createDraft({ mode: 'create' });
  draft.stages.world.data = W.normalizeWorld({
    seed: {
      npcs: [{ id: 'nessa', name: 'Nessa', attitude: 'friendly' }],
      books: [{ id: 'b1', title: 'Mill Ledger', language: 'en' }]
    }
  });
  const npc = W.executeTool('scenario_read', { target: 'entity', kind: 'npc', id: 'nessa' }, draft, 'outline');
  assert.equal(npc.ok, true);
  assert.equal(npc.result.seed.name, 'Nessa');
  const book = W.executeTool('scenario_read', { target: 'entity', kind: 'book', id: 'b1' }, draft, 'outline');
  assert.equal(book.ok, true);
  assert.equal(book.result.seed.title, 'Mill Ledger');
});

test('workflow tools: audit stays capped after a write', () => {
  const W = loadWorkflow();
  const draft = W.createDraft({ mode: 'create' });
  for (let i = 0; i < W.MAX_AUDIT; i++) {
    draft.audit.push({ at: '2026-01-01T00:00:00.000Z', stage: 'outline', tool: 'seed', summary: String(i), ok: true });
  }
  const written = W.executeTool('scenario_write_outline', validOutlineInput(), draft, 'outline');
  assert.equal(written.ok, true);
  assert.equal(written.draft.audit.length, W.MAX_AUDIT);
  assert.equal(written.draft.audit[W.MAX_AUDIT - 1].tool, 'scenario_write_outline');
});

// A seeded stage-2 draft: the valid 1-session outline (mill/nessa/e1/q1) plus
// the world-stage stubs created by seedStage2.
function buildWorldDraft(W) {
  const draft = W.createDraft({ mode: 'create' });
  draft.stages.outline.data = W.normalizeOutline(validOutlineInput());
  draft.stages.outline.status = 'approved';
  return W.seedStage2(draft);
}

test('workflow tools: stage 2 exposes world tools', () => {
  const W = loadWorkflow();
  const names = W.toolsFor('world').map((t) => t.function.name);
  assert.deepEqual([...names].sort(), [
    'scenario_finish', 'scenario_read', 'scenario_search',
    'scenario_update_seed', 'scenario_upsert_events', 'scenario_upsert_world'
  ]);
});

test('workflow tools: stage 2 upserts world, seed and events', () => {
  const W = loadWorkflow();
  const draft = buildWorldDraft(W);
  const world = W.executeTool('scenario_upsert_world', {
    kind: 'locations',
    items: [{ id: 'mill', title: 'Mill', summary: 'A mill', body: 'Mill body' }]
  }, draft, 'world');
  assert.equal(world.ok, true);
  assert.equal(world.draft.stages.world.data.worldSeed.locations[0].body, 'Mill body');

  const seed = W.executeTool('scenario_update_seed', {
    quests: [{ id: 'q1', title: 'Find the bell', sessions: ['s1'], category: 'main' }],
    flags: { bellFound: false }
  }, world.draft, 'world');
  assert.equal(seed.ok, true);
  assert.equal(seed.draft.stages.world.data.seed.flags.bellFound, false);

  const events = W.executeTool('scenario_upsert_events', {
    events: [{ id: 'e2', sessionId: 's1', label: 'Bell', description: 'The bell tolls.' }]
  }, seed.draft, 'world');
  assert.equal(events.ok, true);
  assert.equal(events.draft.stages.world.data.events[0].id, 'e2');
});

test('workflow tools: stage 2 cannot edit outline events', () => {
  const W = loadWorkflow();
  const draft = buildWorldDraft(W);
  const result = W.executeTool('scenario_upsert_events', {
    events: [{ id: 'e1', sessionId: 's1', label: 'Changed', description: 'X' }]
  }, draft, 'world');
  assert.equal(result.ok, false);
  assert.deepEqual(result.draft, draft);
});

test('workflow tools: stage 2 failing write is atomic', () => {
  const W = loadWorkflow();
  const draft = buildWorldDraft(W);
  const result = W.executeTool('scenario_update_seed', {
    removeIds: [{ kind: 'quest', id: 'q1' }]
  }, draft, 'world');
  assert.equal(result.ok, false);
  assert.deepEqual(result.draft, draft);
  assert.ok(result.problems.some((p) => p.includes('quest') || p.includes('缺少')));
});

test('workflow tools: id-less event upserts merge instead of duplicating', () => {
  const W = loadWorkflow();
  const draft = buildWorldDraft(W);

  const first = W.executeTool('scenario_upsert_events', {
    events: [{ sessionId: 's1', label: 'Bell', description: 'First toll.' }]
  }, draft, 'world');
  assert.equal(first.ok, true);
  assert.equal(first.draft.stages.world.data.events.length, 1);
  assert.equal(first.draft.stages.world.data.events[0].id, 'bell');

  // Same id-less call again: the title-derived key must resolve to the record
  // the first call created.
  const second = W.executeTool('scenario_upsert_events', {
    events: [{ sessionId: 's1', label: 'Bell', description: 'Second toll.' }]
  }, first.draft, 'world');
  assert.equal(second.ok, true);
  assert.equal(second.draft.stages.world.data.events.length, 1);
  assert.equal(second.draft.stages.world.data.events[0].description, 'Second toll.');

  // Without id or label there is no stable key, so the write fails locally.
  const before = JSON.stringify(second.draft.stages.world);
  const noKey = W.executeTool('scenario_upsert_events', {
    events: [{ sessionId: 's1', description: 'No label.' }]
  }, second.draft, 'world');
  assert.equal(noKey.ok, false);
  assert.deepEqual(noKey.draft, second.draft);
  assert.equal(JSON.stringify(noKey.draft.stages.world), before);
});

test('workflow tools: id-less quest upserts merge instead of duplicating', () => {
  const W = loadWorkflow();
  const draft = buildWorldDraft(W);

  const first = W.executeTool('scenario_update_seed', {
    quests: [{ title: 'Side errand', sessions: ['s1'] }]
  }, draft, 'world');
  assert.equal(first.ok, true);
  assert.equal(first.draft.stages.world.data.seed.quests.length, 2);
  const firstQuest = first.draft.stages.world.data.seed.quests.find((q) => q.id === 'side-errand');
  assert.ok(firstQuest);

  const second = W.executeTool('scenario_update_seed', {
    quests: [{ title: 'Side errand', objective: 'Fetch water' }]
  }, first.draft, 'world');
  assert.equal(second.ok, true);
  const quests = second.draft.stages.world.data.seed.quests;
  assert.equal(quests.length, 2);
  const merged = quests.filter((q) => q.id === 'side-errand');
  assert.equal(merged.length, 1);
  assert.equal(merged[0].objective, 'Fetch water');
  // Omitted fields keep the first write's value.
  assert.deepEqual([...merged[0].sessions], ['s1']);
});

test('workflow tools: stage 2 quest sessions sync the outline preview', () => {
  const W = loadWorkflow();
  const draft = buildWorldDraft(W);
  assert.deepEqual([...draft.stages.outline.data.sessions[0].questIds], ['q1']);

  const added = W.executeTool('scenario_update_seed', {
    quests: [{ id: 'q2', title: 'Second bell', sessions: ['s1'], category: 'side' }]
  }, draft, 'world');
  assert.equal(added.ok, true);
  const outlineQuests = added.draft.stages.outline.data.quests;
  const q2 = outlineQuests.find((q) => q.id === 'q2');
  assert.ok(q2, 'outline.quests should include the stage-2 quest');
  assert.equal(q2.title, 'Second bell');
  assert.equal(q2.category, 'side');
  assert.equal(q2.derived, true);
  assert.deepEqual([...q2.sessionIds], ['s1']);
  const q1 = outlineQuests.find((q) => q.id === 'q1');
  assert.equal(q1.derived, false);
  const questIds = [...added.draft.stages.outline.data.sessions[0].questIds];
  assert.ok(questIds.includes('q2'));
  assert.deepEqual(questIds, ['q1', 'q2']);
  assert.equal(W.validateStage(added.draft, 'world').ok, true);
  assert.equal(W.validateStage(added.draft, 'outline').ok, true);

  // Derived stage-2 quests stay removable; authored outline quests do not.
  const removed = W.executeTool('scenario_update_seed', {
    removeIds: [{ kind: 'quest', id: 'q2' }]
  }, added.draft, 'world');
  assert.equal(removed.ok, true);
  assert.equal(removed.draft.stages.outline.data.quests.some((q) => q.id === 'q2'), false);
  assert.deepEqual([...removed.draft.stages.outline.data.sessions[0].questIds], ['q1']);
  assert.equal(W.validateStage(removed.draft, 'outline').ok, true);

  const blocked = W.executeTool('scenario_update_seed', {
    removeIds: [{ kind: 'quest', id: 'q1' }]
  }, removed.draft, 'world');
  assert.equal(blocked.ok, false);
  assert.deepEqual(blocked.draft, removed.draft);
});

test('workflow tools: stage 2 validation failure leaves the draft untouched', () => {
  const W = loadWorkflow();
  const draft = buildWorldDraft(W);
  const result = W.executeTool('scenario_upsert_world', {
    kind: 'routes',
    items: [{
      id: 'bad-road',
      title: 'Bad Road',
      summary: 'A road to nowhere.',
      meta: { from: 'Missing', to: 'Mill' }
    }]
  }, draft, 'world');
  assert.equal(result.ok, false);
  assert.deepEqual(result.draft, draft);
  assert.ok(result.problems.some((p) => p.includes('Missing')));
});

test('workflow tools: stage 3 exposes file/detail tools', () => {
  const W = loadWorkflow();
  const names = W.toolsFor('details').map((t) => t.function.name);
  assert.deepEqual([...names].sort(), [
    'scenario_finish', 'scenario_read', 'scenario_search',
    'scenario_update_detail', 'scenario_write_file'
  ]);
});

test('workflow tools: stage 3 writes and appends files safely', () => {
  const W = loadWorkflow();
  const draft = buildDetailsDraft(W);
  const file = W.executeTool('scenario_write_file', {
    path: 'dm/adventure.md',
    content: '# Adventure\n\n' + 'x'.repeat(1200)
  }, draft, 'details');
  assert.equal(file.ok, true);
  const append = W.executeTool('scenario_write_file', {
    path: 'dm/adventure.md', mode: 'append', content: '\nMore.'
  }, file.draft, 'details');
  assert.equal(append.ok, true);
  assert.ok(append.draft.stages.details.data.files['dm/adventure.md'].endsWith('More.'));
  const evil = W.executeTool('scenario_write_file', { path: '../evil.md', content: 'x' }, draft, 'details');
  assert.equal(evil.ok, false);
  const del = W.executeTool('scenario_write_file', { path: 'dm/adventure.md', mode: 'delete' }, append.draft, 'details');
  assert.equal(del.ok, false);
});

test('workflow tools: stage 3 upserts detail records', () => {
  const W = loadWorkflow();
  const draft = buildDetailsDraft(W);
  const check = W.executeTool('scenario_update_detail', {
    target: 'check',
    items: [{ sessionId: 's1', eventId: 'e1', checkId: 'c1', label: 'Look', success: 'S', failure: 'F', note: '' }]
  }, draft, 'details');
  assert.equal(check.ok, true);
  const enemy = W.executeTool('scenario_update_detail', {
    target: 'enemy',
    items: [{ sessionId: 's1', eventId: 'e1', enemyId: 'g1', label: 'Guard', trigger: 'On alarm', notes: '' }]
  }, check.draft, 'details');
  assert.equal(enemy.ok, true);
  const notes = W.executeTool('scenario_update_detail', { target: 'dmNotes', items: [{ text: 'Full DM notes' }] }, enemy.draft, 'details');
  assert.equal(notes.ok, true);
  const opening = W.executeTool('scenario_update_detail', { target: 'start', items: [{ opening: 'Opening' }] }, notes.draft, 'details');
  assert.equal(opening.ok, true);
});

test('workflow tools: stage 3 bad detail ref is atomic', () => {
  const W = loadWorkflow();
  const draft = buildDetailsDraft(W);
  const result = W.executeTool('scenario_update_detail', {
    target: 'check',
    items: [{ sessionId: 's1', eventId: 'missing', checkId: 'c1', label: 'L', success: 'S', failure: 'F', note: '' }]
  }, draft, 'details');
  assert.equal(result.ok, false);
  assert.deepEqual(result.draft, draft);
});

test('workflow tools: stage 4 exposes stats tools', () => {
  const W = loadWorkflow();
  const names = W.toolsFor('stats').map((t) => t.function.name);
  assert.deepEqual([...names].sort(), ['scenario_finish', 'scenario_read', 'scenario_search', 'scenario_set_stats']);
});

test('workflow tools: stage 4 sets check/enemy/fallback and rejects bad ranges', () => {
  const W = loadWorkflow();
  // A cleared stats stage: stage 4 must be able to fill it incrementally.
  const draft = buildStatsDraft(W);
  draft.stages.stats.data = null;
  const check = W.executeTool('scenario_set_stats', {
    target: 'check',
    items: [{ sessionId: 's1', checkId: 'c1', type: 'check', ability: 'wis', skill: 'insight', dc: 14 }]
  }, draft, 'stats');
  assert.equal(check.ok, true);
  assert.equal(check.draft.stages.stats.status, 'draft');
  assert.equal(check.draft.stages.stats.data.sessionPlan[0].keyChecks[0].dc, 14);
  const enemy = W.executeTool('scenario_set_stats', {
    target: 'enemy',
    items: [{ sessionId: 's1', enemyId: 'g1', count: 2, role: 'standard', cr: 0.5, xp: 100, hp: 13, ac: 13, attacks: [{ name: 'Spear', bonus: 4, damage: '1d6+2' }] }]
  }, check.draft, 'stats');
  assert.equal(enemy.ok, true);
  assert.equal(enemy.draft.stages.stats.data.sessionPlan[0].keyEnemies[0].hp, 13);
  const bad = W.executeTool('scenario_set_stats', {
    target: 'check',
    items: [{ sessionId: 's1', checkId: 'c1', type: 'check', ability: 'wis', skill: 'insight', dc: 99 }]
  }, enemy.draft, 'stats');
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.draft, enemy.draft);
});

test('workflow tools: stage 4 sets quest/book/route/location values', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  const quest = W.executeTool('scenario_set_stats', { target: 'quest', items: [{ id: 'q1', xp: 450, xpScope: 'party' }] }, draft, 'stats');
  assert.equal(quest.ok, true);
  assert.equal(quest.draft.stages.stats.data.quests[0].xpScope, 'party');
  const book = W.executeTool('scenario_set_stats', { target: 'book', items: [{ id: 'b1', minutes: 120, check: null, save: null, onComplete: { xp: 50, abilities: { int: 1 } } }] }, quest.draft, 'stats');
  assert.equal(book.ok, true);
  assert.equal(book.draft.stages.stats.data.books[0].onComplete.xp, 50);
  const route = W.executeTool('scenario_set_stats', { target: 'route', items: [{ id: 'r1', minutes: 600, danger: 'unsafe', encounterChance: 20, waypoints: [{ atTravelMinute: 360, name: 'Ford', stop: true }] }] }, book.draft, 'stats');
  assert.equal(route.ok, true);
  assert.equal(route.draft.stages.stats.data.routes[0].danger, 'unsafe');
  const location = W.executeTool('scenario_set_stats', { target: 'location', items: [{ id: 'mill', threat: 'hard', level: 3 }] }, route.draft, 'stats');
  assert.equal(location.ok, true);
  assert.equal(location.draft.stages.stats.data.locations[0].threat, 'hard');
});

test('workflow tools: stage 4 writes session, event and a complete fallback', () => {
  const W = loadWorkflow();
  const fallback = JSON.parse(JSON.stringify(buildStatsDraft(W).stages.stats.data.sessionPlan[0].fallback));
  const draft = buildStatsDraft(W);
  draft.stages.stats.data = null;
  const session = W.executeTool('scenario_set_stats', {
    target: 'session',
    items: [{ id: 's1', xpBudget: 300 }]
  }, draft, 'stats');
  assert.equal(session.ok, true);
  assert.equal(session.draft.stages.stats.data.sessionPlan[0].xpBudget, 300);
  const event = W.executeTool('scenario_set_stats', {
    target: 'event',
    items: [{ sessionId: 's1', eventId: 'e1', xp: 25 }]
  }, session.draft, 'stats');
  assert.equal(event.ok, true);
  assert.equal(event.draft.stages.stats.data.sessionPlan[0].keyEvents[0].xp, 25);
  const written = W.executeTool('scenario_set_stats', {
    target: 'fallback',
    items: [Object.assign({ sessionId: 's1' }, fallback)]
  }, event.draft, 'stats');
  assert.equal(written.ok, true);
  assert.equal(written.draft.stages.stats.data.sessionPlan[0].fallback.xp.combat_major, 75);
  assert.equal(written.draft.stages.stats.data.sessionPlan[0].fallback.enemy.elite.hp.min, 30);
});

test('workflow tools: stage 4 rejects partial fallbacks atomically', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  const complete = JSON.parse(JSON.stringify(draft.stages.stats.data.sessionPlan[0].fallback));
  const partial = (mutate) => {
    const copy = JSON.parse(JSON.stringify(complete));
    mutate(copy);
    return Object.assign({ sessionId: 's1' }, copy);
  };

  const missingXp = W.executeTool('scenario_set_stats', {
    target: 'fallback',
    items: [partial((copy) => { delete copy.xp.side_quest_event; })]
  }, draft, 'stats');
  assert.equal(missingXp.ok, false);
  assert.deepEqual(missingXp.draft, draft);
  assert.ok(missingXp.problems.some((p) => p.includes('fallback') && p.includes('side_quest_event')));

  const missingRole = W.executeTool('scenario_set_stats', {
    target: 'fallback',
    items: [partial((copy) => { delete copy.enemy.boss; })]
  }, draft, 'stats');
  assert.equal(missingRole.ok, false);
  assert.deepEqual(missingRole.draft, draft);
  assert.ok(missingRole.problems.some((p) => p.includes('enemy.boss')));

  const missingMin = W.executeTool('scenario_set_stats', {
    target: 'fallback',
    items: [partial((copy) => { delete copy.enemy.standard.hp.min; })]
  }, draft, 'stats');
  assert.equal(missingMin.ok, false);
  assert.deepEqual(missingMin.draft, draft);
  assert.ok(missingMin.problems.some((p) => p.includes('hp.min')));
});

test('workflow tools: a stats write without fallback stays invalid', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  draft.stages.stats.data = null;
  const check = W.executeTool('scenario_set_stats', {
    target: 'check',
    items: [{ sessionId: 's1', checkId: 'c1', type: 'check', ability: 'wis', skill: 'insight', dc: 14 }]
  }, draft, 'stats');
  assert.equal(check.ok, true);
  assert.equal(check.draft.stages.stats.data.sessionPlan[0].fallback, null);
  const validation = W.validateStage(check.draft, 'stats');
  assert.equal(validation.ok, false);
  assert.ok(validation.problems.some((p) => p.includes('fallback')));
});

test('workflow tools: stage 5 exposes all script tools', () => {
  const W = loadWorkflow();
  const names = W.toolsFor('review').map((t) => t.function.name);
  for (const name of [
    'scenario_read', 'scenario_search', 'scenario_write_outline', 'scenario_upsert_world',
    'scenario_update_seed', 'scenario_upsert_events', 'scenario_write_file',
    'scenario_update_detail', 'scenario_set_stats', 'scenario_delete', 'scenario_finish'
  ]) assert.ok(names.includes(name), name);
});

test('workflow tools: stage 5 can edit an outline event in full mode', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  const result = W.executeTool('scenario_upsert_events', {
    events: [{ id: 'e1', sessionId: 's1', label: 'Changed', description: 'Changed event.' }]
  }, draft, 'review');
  assert.equal(result.ok, true, result.problems.join(' '));
  const event = result.draft.stages.outline.data.events.find((e) => e.id === 'e1');
  assert.equal(event.label, 'Changed');
  assert.equal(event.description, 'Changed event.');
  // Full mode must keep the existing session binding and must not duplicate the
  // outline event into world.events.
  assert.equal(event.sessionId, 's1');
  assert.equal(result.draft.stages.world.data.events.some((e) => e.id === 'e1'), false);
  assert.equal(W.validateDraft(result.draft).ok, true);
});

test('workflow tools: delete refuses referenced records', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  const before = JSON.stringify(draft);
  const result = W.executeTool('scenario_delete', {
    target: 'worldEntity', kind: 'npc', id: 'nessa'
  }, draft, 'review');
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('引用')));
  assert.deepEqual(result.draft, draft);
  assert.equal(JSON.stringify(result.draft), before);
});

test('workflow tools: delete removes an unreferenced stage-2 entity', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  const lore = W.normalizeWorld({
    worldSeed: { lore: [{ id: 'old-legend', title: 'Old Legend', summary: 'A local tale.' }] }
  }).worldSeed.lore[0];
  draft.stages.world.data.worldSeed.lore.push(lore);
  const result = W.executeTool('scenario_delete', {
    target: 'worldEntity', kind: 'lore', id: 'old-legend'
  }, draft, 'review');
  assert.equal(result.ok, true, result.problems.join(' '));
  assert.equal(result.draft.stages.world.data.worldSeed.lore.some((e) => e.id === 'old-legend'), false);
  assert.equal(result.draft.stages.world.status, 'draft');
  assert.equal(result.draft.audit[result.draft.audit.length - 1].tool, 'scenario_delete');
  assert.equal(W.validateDraft(result.draft).ok, true);
});

test('workflow tools: stage 5 finish runs full validation and summary safety', () => {
  const W = loadWorkflow();
  const finish = W.executeTool('scenario_finish', {}, buildStatsDraft(W), 'review');
  assert.equal(finish.result.ok, true, finish.problems.join(' '));
  assert.equal(finish.draft.stages.review.status, 'ready');
  assert.equal(finish.result.nextStage, '');

  const brokenQuest = buildStatsDraft(W);
  brokenQuest.stages.outline.data.sessions[0].questIds = [];
  const questFinish = W.executeTool('scenario_finish', {}, brokenQuest, 'review');
  assert.equal(questFinish.result.ok, false);
  assert.ok(questFinish.result.problems.some((p) => p.includes('questIds')));
  assert.notEqual(questFinish.draft.stages.review.status, 'ready');

  const noPremise = buildStatsDraft(W);
  noPremise.stages.outline.data.meta.premise = '';
  const premiseFinish = W.executeTool('scenario_finish', {}, noPremise, 'review');
  assert.equal(premiseFinish.result.ok, false);
  assert.ok(premiseFinish.result.problems.some((p) => p.includes('premise')));

  const leaky = buildStatsDraft(W);
  leaky.stages.world.data.worldSeed.locations[0].summary = 'A visible mill 【DM】 note.';
  const leakyFinish = W.executeTool('scenario_finish', {}, leaky, 'review');
  assert.equal(leakyFinish.result.ok, false);
  assert.ok(leakyFinish.result.problems.some((p) => p.includes('【DM】')));
});

test('workflow tools: stage 5 tool descriptions are full-mode aware', () => {
  const W = loadWorkflow();
  const descriptions = new Map(
    W.toolsFor('review').map((tool) => [tool.function.name, tool.function.description])
  );
  for (const name of ['scenario_upsert_world', 'scenario_update_seed', 'scenario_upsert_events']) {
    assert.match(descriptions.get(name), /第五阶段/, name);
  }
  assert.match(descriptions.get('scenario_upsert_events'), /大纲事件/);
  assert.match(descriptions.get('scenario_finish'), /第五阶段/);
  assert.match(descriptions.get('scenario_finish'), /不返回下一阶段/);
});

test('workflow tools: deleting a session renumbers and relinks the outline', () => {
  const W = loadWorkflow();
  const draft = buildTwoSessionOutlineDraft(W);
  const result = W.executeTool('scenario_delete', {
    target: 'session', id: 's1'
  }, draft, 'review');
  assert.equal(result.ok, true, result.problems.join(' '));
  const sessions = result.draft.stages.outline.data.sessions;
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].id, 's2');
  assert.equal(sessions[0].number, 1);
  assert.equal(sessions[0].nextId, '');
  assert.equal(W.validateStage(result.draft, 'outline').ok, true);
});

test('workflow tools: deleting a session with a referencing event fails atomically', () => {
  const W = loadWorkflow();
  const draft = buildTwoSessionOutlineDraft(W);
  const before = JSON.stringify(draft);
  const result = W.executeTool('scenario_delete', {
    target: 'session', id: 's2'
  }, draft, 'review');
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('引用')));
  assert.deepEqual(result.draft, draft);
  assert.equal(JSON.stringify(result.draft), before);
  assert.equal(result.draft.stages.outline.data.sessions.length, 2);
});

test('workflow tools: review removes an unreferenced outline event', () => {
  const W = loadWorkflow();
  const draft = buildTwoSessionOutlineDraft(W);
  const result = W.executeTool('scenario_upsert_events', {
    removeIds: ['e1']
  }, draft, 'review');
  assert.equal(result.ok, true, result.problems.join(' '));
  assert.equal(result.draft.stages.outline.data.events.some((e) => e.id === 'e1'), false);
  assert.equal(result.draft.stages.outline.data.events.some((e) => e.id === 'e2'), true);
  assert.equal(result.draft.stages.outline.status, 'draft');
  assert.equal(W.validateStage(result.draft, 'outline').ok, true);
});

test('workflow tools: review refuses a referenced outline event removal', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  const before = JSON.stringify(draft);
  const result = W.executeTool('scenario_upsert_events', {
    removeIds: ['e1']
  }, draft, 'review');
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes('引用')));
  assert.deepEqual(result.draft, draft);
  assert.equal(JSON.stringify(result.draft), before);
});

test('workflow tools: stage 5 deletes unreferenced files, checks and enemies', () => {
  const W = loadWorkflow();
  const fileDraft = buildDetailsDraft(W, (draft) => {
    draft.stages.details.data.files['players/handout.md'] = 'A player handout.';
  });
  const file = W.executeTool('scenario_delete', {
    target: 'file', path: 'players/handout.md'
  }, fileDraft, 'review');
  assert.equal(file.ok, true, file.problems.join(' '));
  assert.equal(file.draft.stages.details.data.files['players/handout.md'], undefined);
  assert.equal(typeof file.draft.stages.details.data.files['dm/adventure.md'], 'string');

  const draft = buildDetailsDraft(W);
  const check = W.executeTool('scenario_delete', {
    target: 'check', id: 'c1'
  }, draft, 'review');
  assert.equal(check.ok, true, check.problems.join(' '));
  assert.equal(check.draft.stages.details.data.checkDetails.some((entry) => entry.checkId === 'c1'), false);

  const enemy = W.executeTool('scenario_delete', {
    target: 'enemy', id: 'g1'
  }, draft, 'review');
  assert.equal(enemy.ok, true, enemy.problems.join(' '));
  assert.equal(enemy.draft.stages.details.data.enemyDetails.some((entry) => entry.enemyId === 'g1'), false);
});

// A seeded stage-2 draft: the outline is approved and its stubs exist, but the
// world agent has not written anything yet.
function buildStage2PromptDraft(W) {
  const draft = buildOutlineDraft(W);
  draft.stages.outline.status = 'approved';
  return W.seedStage2(draft);
}

test('workflow prompt: stage boundaries are explicit', () => {
  const W = loadWorkflow();
  const outline = W.stagePrompt('outline', buildOutlineDraft(W));
  assert.match(outline.system, /不写.*数值|阶段 1/);
  assert.doesNotMatch(outline.user, /scenario_set_stats/);
  assert.match(outline.user, /scenario_write_outline/);
  assert.match(outline.system, /# 全局世界观/);
  assert.match(outline.system, /断脊大陆/);
  assert.match(outline.system, /用户 brief 与剧本内部设定优先/);
  const blackmarshDraft = buildOutlineDraft(W);
  blackmarshDraft.worldviewId = 'blackmarsh';
  const blackmarsh = W.stagePrompt('outline', blackmarshDraft);
  assert.match(blackmarsh.system, /黑沼|Blackmarsh/);
  assert.doesNotMatch(blackmarsh.system, /断脊大陆/);

  const world = W.stagePrompt('world', buildStage2PromptDraft(W));
  assert.match(world.system, /阶段 2|世界/);
  assert.match(world.user, /scenario_upsert_world/);

  const details = W.stagePrompt('details', buildDetailsDraft(W));
  assert.match(details.system, /阶段 3|细节/);

  const stats = W.stagePrompt('stats', buildStatsDraft(W));
  assert.match(stats.system, /阶段 4|数值/);

  const review = W.stagePrompt('review', buildStatsDraft(W));
  assert.match(review.system, /全权限|跨阶段/);
  assert.match(review.user, /scenario_delete/);
});

test('workflow prompt: user block is compact and carries validation and feedback', () => {
  const W = loadWorkflow();
  const draft = buildDetailsDraft(W);
  const before = JSON.stringify(draft);
  const prompt = W.stagePrompt('details', draft, { feedback: '把磨坊主人写得更可疑。' });

  assert.match(prompt.user, /Mill Marsh/);
  assert.match(prompt.user, /dm\/adventure\.md/);
  assert.match(prompt.user, /scenario_write_file/);
  assert.match(prompt.user, /scenario_update_detail/);
  assert.match(prompt.user, /建议 dm\/secrets\.md 至少 600 字/);
  assert.match(prompt.user, /用户补充要求/);
  assert.match(prompt.user, /把磨坊主人写得更可疑/);
  // The dynamic block lists ids, titles and counts, never full bodies/files.
  assert.ok(!prompt.user.includes('x'.repeat(1200)));
  assert.ok(!prompt.user.includes('The old mill stands by the marsh.'));
  // Building a prompt derives validation but never mutates the draft.
  assert.equal(JSON.stringify(draft), before);
});

test('workflow prompt: system blocks are stable and carry the hard rules', () => {
  const W = loadWorkflow();
  const outline = W.stagePrompt('outline', buildOutlineDraft(W));
  const withFeedback = W.stagePrompt('outline', buildStatsDraft(W), { feedback: '改变标题。' });

  assert.equal(outline.system, withFeedback.system);
  assert.match(outline.system, /剧本专家/);
  assert.match(outline.system, /玩家角色/);
  assert.match(outline.system, /SRD/);
  assert.doesNotMatch(outline.system, /Mill Marsh/);
  assert.doesNotMatch(outline.system, /改变标题/);
  assert.match(withFeedback.user, /改变标题/);
  assert.notEqual(outline.user, withFeedback.user);
});

test('workflow prompt: review surfaces full-validation problems', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  draft.stages.outline.data.meta.premise = '';
  const prompt = W.stagePrompt('review', draft);
  assert.match(prompt.user, /premise/);
});

// --- Stage run loop -------------------------------------------------------

test('workflow run: executes tool calls then finish', async () => {
  const W = loadWorkflow();
  const calls = [
    { content: '', toolCalls: [{ id: '1', type: 'function', function: { name: 'scenario_write_outline', arguments: JSON.stringify(validOutlineInput()) } }] },
    { content: '', toolCalls: [{ id: '2', type: 'function', function: { name: 'scenario_finish', arguments: '{}' } }] }
  ];
  const events = [];
  const out = await W.runStage({
    draft: W.createDraft({ mode: 'create' }),
    stage: 'outline',
    profile: { maxTokens: 24000 },
    call: async () => calls.shift(),
    maxRounds: 5,
    onEvent: (event) => events.push(event)
  });
  assert.equal(out.draft.stages.outline.status, 'ready');
  assert.equal(out.aborted, false);
  assert.deepEqual([...events.map((e) => e.name)], ['scenario_write_outline', 'scenario_finish']);
  assert.equal(events[0].type, 'tool');
  // Progress events carry the result, never the whole draft.
  assert.equal(events[0].draft, undefined);
  assert.equal(events[0].ok, true);
  assert.equal(events[0].result.ok, true);
  assert.deepEqual([...events[0].problems], []);
});

test('workflow run: forwards the abort signal and keeps prior writes', async () => {
  const W = loadWorkflow();
  const controller = new AbortController();
  const seen = [];
  let turn = 0;
  const out = await W.runStage({
    draft: W.createDraft({ mode: 'create' }),
    stage: 'outline',
    profile: { maxTokens: 24000 },
    signal: controller.signal,
    call: async (messages, options) => {
      seen.push(options);
      turn += 1;
      if (turn === 1) {
        return {
          content: '',
          toolCalls: [{
            id: '1',
            type: 'function',
            function: { name: 'scenario_write_outline', arguments: JSON.stringify(validOutlineInput()) }
          }]
        };
      }
      assert.equal(options.signal, controller.signal);
      controller.abort();
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    },
    maxRounds: 5
  });
  assert.equal(seen[0].signal, controller.signal);
  assert.equal(out.aborted, true);
  assert.equal(out.result, null);
  // The write from the first turn must survive the abort.
  assert.equal(out.draft.stages.outline.status, 'draft');
  assert.equal(out.draft.stages.outline.data.sessions[0].id, 's1');
});

test('workflow run: history precedes the current brief with feedback', async () => {
  const W = loadWorkflow();
  let captured = null;
  const out = await W.runStage({
    draft: W.createDraft({ mode: 'create' }),
    stage: 'outline',
    profile: { maxTokens: 24000 },
    feedback: '把标题改得更阴森。',
    history: [
      { role: 'user', text: '先谈谈风格。' },
      { role: 'assistant', text: '可以更阴森。' }
    ],
    call: async (messages) => {
      captured = messages;
      return { content: `<scenario_json>${JSON.stringify(validOutlineInput())}</scenario_json>`, toolCalls: [] };
    },
    maxRounds: 2
  });
  assert.equal(out.draft.stages.outline.status, 'ready');
  assert.equal(captured.length, 4);
  assert.equal(captured[0].role, 'system');
  assert.equal(captured[1].content, '先谈谈风格。');
  assert.equal(captured[2].role, 'assistant');
  const last = captured[captured.length - 1];
  assert.equal(last.role, 'user');
  assert.match(last.content, /把标题改得更阴森/);
  // The current brief, not history, closes the prompt.
  assert.equal(captured.filter((m) => m.role === 'user').pop(), last);
});

test('workflow run: aborts cleanly and keeps last good draft', async () => {
  const W = loadWorkflow();
  const controller = new AbortController();
  controller.abort();
  const out = await W.runStage({
    draft: W.createDraft({ mode: 'create' }),
    stage: 'outline',
    profile: { maxTokens: 24000 },
    call: async () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }); },
    signal: controller.signal
  });
  assert.equal(out.aborted, true);
  assert.equal(out.result, null);
});

test('workflow run: accepts a full stage JSON without tool calls', async () => {
  const W = loadWorkflow();
  const out = await W.runStage({
    draft: W.createDraft({ mode: 'create' }),
    stage: 'outline',
    profile: { maxTokens: 24000 },
    call: async () => ({ content: `<scenario_json>${JSON.stringify(validOutlineInput())}</scenario_json>`, toolCalls: [] }),
    maxRounds: 2
  });
  assert.equal(out.draft.stages.outline.status, 'ready');
});

test('workflow run: repairs an invalid reply before finishing', async () => {
  const W = loadWorkflow();
  let seen = 0;
  const out = await W.runStage({
    draft: W.createDraft({ mode: 'create' }),
    stage: 'outline',
    profile: { maxTokens: 24000 },
    call: async (messages) => {
      seen += 1;
      if (seen === 1) {
        assert.equal(messages.some((m) => m.role === 'user' && m.content.includes('没有通过校验')), false);
        return { content: '我先想想。', toolCalls: [] };
      }
      const repair = messages.filter((m) => m.role === 'user').pop();
      assert.match(repair.content, /大纲/);
      return { content: `<scenario_json>${JSON.stringify(validOutlineInput())}</scenario_json>`, toolCalls: [] };
    },
    maxRounds: 4
  });
  assert.equal(seen, 2);
  assert.equal(out.draft.stages.outline.status, 'ready');
});

test('workflow run: stops with an error after too many tool calls', async () => {
  const W = loadWorkflow();
  const draft = buildOutlineDraft(W);
  let rounds = 0;
  const out = await W.runStage({
    draft,
    stage: 'outline',
    profile: { maxTokens: 24000 },
    call: async () => {
      rounds += 1;
      // Four full rounds exhaust the 40-call budget with harmless reads. The
      // 41st call would write a valid outline, so the draft status proves the
      // over-budget call was never executed.
      if (rounds <= 4) {
        return {
          content: '',
          toolCalls: Array.from({ length: 10 }, (_, i) => ({
            id: `r${rounds}-${i}`,
            type: 'function',
            function: { name: 'scenario_read', arguments: JSON.stringify({ target: 'summary' }) }
          }))
        };
      }
      return {
        content: '',
        toolCalls: [{
          id: 'over-budget',
          type: 'function',
          function: { name: 'scenario_write_outline', arguments: JSON.stringify(validOutlineInput()) }
        }]
      };
    },
    maxRounds: 12
  });
  assert.equal(out.aborted, false);
  assert.equal(out.result.ok, false);
  assert.match(out.result.error, /40/);
  // The 41st call was refused before execution: the outline was never written.
  assert.equal(out.draft.stages.outline.status, 'pending');
  assert.equal(JSON.stringify(out.draft), JSON.stringify(draft));
});

test('workflow run: echoes tool arguments as JSON strings', async () => {
  const W = loadWorkflow();
  let echoed = null;
  let turn = 0;
  const out = await W.runStage({
    draft: buildOutlineDraft(W),
    stage: 'outline',
    profile: { maxTokens: 24000 },
    call: async (messages) => {
      turn += 1;
      if (turn === 1) {
        return {
          content: '',
          toolCalls: [{
            id: 'a',
            type: 'function',
            // Adapters may hand us parsed arguments; the echoed call must
            // still carry a JSON string.
            function: { name: 'scenario_read', arguments: { target: 'summary' } }
          }]
        };
      }
      const assistant = messages.find((m) => m.role === 'assistant' && m.tool_calls);
      echoed = assistant.tool_calls[0];
      return {
        content: '',
        toolCalls: [{ id: 'b', type: 'function', function: { name: 'scenario_finish', arguments: '{}' } }]
      };
    },
    maxRounds: 4
  });
  assert.equal(out.draft.stages.outline.status, 'ready');
  assert.equal(echoed.type, 'function');
  assert.equal(typeof echoed.function.arguments, 'string');
  assert.equal(JSON.parse(echoed.function.arguments).target, 'summary');
});

test('workflow run: stops when cumulative tool output exceeds its budget', async () => {
  const W = loadWorkflow();
  const draft = buildDetailsDraft(W, (d) => {
    // Each read stays under the 40k single-result cap, so only the 240k
    // cumulative budget can stop the run.
    d.stages.details.data.files['dm/long.md'] = 'y'.repeat(30000);
  });
  const out = await W.runStage({
    draft,
    stage: 'details',
    profile: { maxTokens: 24000 },
    call: async () => ({
      content: '',
      toolCalls: [{ id: 'x', type: 'function', function: { name: 'scenario_read', arguments: JSON.stringify({ target: 'file', path: 'dm/long.md' }) } }]
    }),
    maxRounds: 12
  });
  assert.equal(out.result.ok, false);
  assert.match(out.result.error, /240000/);
});

test('workflow run: review stage gets the wider round and tool budgets', async () => {
  const W = loadWorkflow();
  let scheduled = 0;
  const out = await W.runStage({
    draft: buildStatsDraft(W),
    stage: 'review',
    profile: { maxTokens: 24000 },
    call: async () => {
      scheduled += 1;
      // 13 rounds x 4 calls = 52 calls: over the stages 1-4 caps (12 rounds,
      // 40 calls) but inside the review caps (20 rounds, 80 calls).
      if (scheduled <= 13) {
        return {
          content: '',
          toolCalls: Array.from({ length: 4 }, (_, i) => ({
            id: `r${scheduled}-${i}`,
            type: 'function',
            function: { name: 'scenario_read', arguments: JSON.stringify({ target: 'summary' }) }
          }))
        };
      }
      return {
        content: '',
        toolCalls: [{ id: 'finish', type: 'function', function: { name: 'scenario_finish', arguments: '{}' } }]
      };
    }
  });
  assert.equal(scheduled, 14);
  assert.equal(out.aborted, false);
  assert.equal(out.result.ok, true, out.result.error);
  assert.equal(out.draft.stages.review.status, 'ready');
});

test('workflow run: review cumulative budget and window-scaled single cap', async () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  // 7 reads of a 40k file: above the stages 1-4 240k cumulative cap, below the
  // review 480k cap. The 640k window raises the review single-result cap to
  // 80k so each 40k payload is accepted.
  draft.stages.details.data.files['dm/slice.md'] = 'q'.repeat(40000);
  let turn = 0;
  const out = await W.runStage({
    draft,
    stage: 'review',
    profile: { maxTokens: 24000 },
    contextWindow: 640000,
    call: async () => {
      turn += 1;
      if (turn <= 7) {
        return {
          content: '',
          toolCalls: [{
            id: `read-${turn}`,
            type: 'function',
            function: { name: 'scenario_read', arguments: JSON.stringify({ target: 'file', path: 'dm/slice.md' }) }
          }]
        };
      }
      return {
        content: '',
        toolCalls: [{ id: 'finish', type: 'function', function: { name: 'scenario_finish', arguments: '{}' } }]
      };
    }
  });
  assert.equal(turn, 8);
  assert.equal(out.result.ok, true, out.result.error);
  assert.equal(out.draft.stages.review.status, 'ready');
});

test('workflow run: a 40k+ file read stays under the single-result guard', async () => {
  const W = loadWorkflow();
  const draft = buildDetailsDraft(W, (d) => {
    d.stages.details.data.files['dm/big.md'] = 'w'.repeat(45000);
  });
  const events = [];
  let turn = 0;
  const out = await W.runStage({
    draft,
    stage: 'details',
    profile: { maxTokens: 24000 },
    maxRounds: 4,
    onEvent: (event) => events.push(event),
    call: async () => {
      turn += 1;
      if (turn === 1) {
        return {
          content: '',
          toolCalls: [{
            id: 'read',
            type: 'function',
            // Ask for everything: the read caps to 39k content so the
            // serialized result still fits the 40k single-result floor.
            function: { name: 'scenario_read', arguments: JSON.stringify({ target: 'file', path: 'dm/big.md', limit: 400 }) }
          }]
        };
      }
      return {
        content: '',
        toolCalls: [{ id: 'finish', type: 'function', function: { name: 'scenario_finish', arguments: '{}' } }]
      };
    }
  });
  assert.equal(turn, 2);
  assert.equal(out.result.ok, true, out.result.error);
  assert.equal(out.draft.stages.details.status, 'ready');
  assert.equal(events.length, 2);
  assert.equal(events[0].name, 'scenario_read');
  assert.equal(events[0].ok, true);
  assert.equal(events[0].result.truncated, true);
  assert.equal(events[0].result.content.length, 39000);
});

test('workflow run: discards a tool result above the single-result cap', async () => {
  const W = loadWorkflow();
  const draft = W.createDraft({ mode: 'create' });
  // `scenario_read target=problems` has no content cap; enough broken event
  // references produce a serialized payload well above the 40k floor.
  draft.stages.outline.data = {
    meta: {},
    sessions: [{ id: 's1', number: 1, title: 'One', nextId: '', questIds: [] }],
    events: Array.from({ length: 600 }, (_, i) => ({
      id: `e${i}`,
      sessionId: 'missing-'.repeat(15),
      label: `Event ${i}`,
      once: true,
      questId: '',
      description: ''
    }))
  };
  const before = JSON.stringify(draft);
  const out = await W.runStage({
    draft,
    stage: 'outline',
    profile: { maxTokens: 24000 },
    call: async () => ({
      content: '',
      toolCalls: [{ id: 'x', type: 'function', function: { name: 'scenario_read', arguments: JSON.stringify({ target: 'problems' }) } }]
    }),
    maxRounds: 2
  });
  assert.equal(out.aborted, false);
  assert.equal(out.result.ok, false);
  assert.match(out.result.error, /单次工具结果/);
  assert.match(out.result.error, /40000/);
  assert.match(out.result.hint, /limit|entity|file/);
  // The oversized result is discarded: the draft is the pre-call draft.
  assert.equal(JSON.stringify(out.draft), before);
});

test('workflow run: the silent-turn counter resets after a tool round', async () => {
  const W = loadWorkflow();
  let turns = 0;
  const out = await W.runStage({
    draft: W.createDraft({ mode: 'create' }),
    stage: 'outline',
    profile: { maxTokens: 24000 },
    call: async () => {
      turns += 1;
      if (turns === 2) {
        return {
          content: '',
          toolCalls: [{ id: 'read', type: 'function', function: { name: 'scenario_read', arguments: JSON.stringify({ target: 'summary' }) } }]
        };
      }
      if (turns === 4) {
        return { content: `<scenario_json>${JSON.stringify(validOutlineInput())}</scenario_json>`, toolCalls: [] };
      }
      return { content: '我先叙述一下，没有 JSON。', toolCalls: [] };
    },
    maxRounds: 8
  });
  // Silent -> tool -> silent must not trip the two-consecutive diagnostic.
  assert.equal(turns, 4);
  assert.equal(out.result.ok, true);
  assert.equal(out.draft.stages.outline.status, 'ready');
});

test('workflow run: the internal outline write respects the call budget', async () => {
  const W = loadWorkflow();
  let turns = 0;
  const out = await W.runStage({
    draft: W.createDraft({ mode: 'create' }),
    stage: 'outline',
    profile: { maxTokens: 24000 },
    call: async () => {
      turns += 1;
      if (turns <= 10) {
        return {
          content: '',
          toolCalls: Array.from({ length: 4 }, (_, i) => ({
            id: `t${turns}-${i}`,
            type: 'function',
            function: { name: 'scenario_read', arguments: JSON.stringify({ target: 'summary' }) }
          }))
        };
      }
      return { content: `<scenario_json>${JSON.stringify(validOutlineInput())}</scenario_json>`, toolCalls: [] };
    },
    maxRounds: 12
  });
  // 10 x 4 reads exhaust the 40-call budget; the inline write must be refused
  // before it mutates the draft.
  assert.equal(turns, 11);
  assert.equal(out.result.ok, false);
  assert.match(out.result.error, /40/);
  assert.equal(out.draft.stages.outline.status, 'pending');
  assert.equal(out.draft.stages.outline.data, null);
});

test('workflow run: reports unsupported tool calling after two silent turns', async () => {
  const W = loadWorkflow();
  let turns = 0;
  const out = await W.runStage({
    draft: W.createDraft({ mode: 'create' }),
    stage: 'outline',
    profile: { maxTokens: 24000 },
    call: async () => {
      turns += 1;
      return { content: '我先叙述一下，没有 JSON。', toolCalls: [] };
    },
    maxRounds: 12
  });
  assert.equal(turns, 2);
  assert.equal(out.aborted, false);
  assert.match(out.result.error, /当前模型不支持分阶段工具调用/);
  assert.match(out.result.error, /快速生成/);
});

test('workflow: event trigger survives outline normalization and assembly', () => {
  const W = loadWorkflow();
  const outline = W.normalizeOutline({
    events: [{ id: 'e1', sessionId: 's1', label: 'Gate', trigger: 'Session 1；磨坊；Nessa；谈判' }]
  });
  assert.equal(outline.events[0].trigger, 'Session 1；磨坊；Nessa；谈判');
  const world = W.normalizeWorld({
    events: [{ id: 'e2', sessionId: 's1', label: 'World event', trigger: 'Session 1；村口；守卫；盘查' }]
  });
  assert.equal(world.events[0].trigger, 'Session 1；村口；守卫；盘查');
  const draft = buildStatsDraft(W);
  draft.stages.outline.data.events[0].trigger = 'Session 1；磨坊；Nessa；谈判';
  draft.stages.world.data.events = W.normalizeWorld({
    events: [{ id: 'e2', sessionId: 's1', label: 'World event', trigger: 'Session 1；村口；守卫；盘查' }]
  }).events;
  const assembled = W.assembleScenario(draft);
  assert.equal(assembled.sessionPlan[0].keyEvents[0].trigger, 'Session 1；磨坊；Nessa；谈判');
  assert.equal(assembled.sessionPlan[0].keyEvents[1].trigger, 'Session 1；村口；守卫；盘查');
});

test('workflow: missing or long event trigger is a warning', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  draft.stages.outline.data.events[0].trigger = '';
  let result = W.validateStage(draft, 'outline');
  assert.ok(result.warnings.some((warning) => warning.includes('trigger')));
  assert.equal(result.ok, true);
  assert.equal(result.problems.some((problem) => problem.includes('trigger')), false);
  draft.stages.outline.data.events[0].trigger = 'x'.repeat(101);
  result = W.validateStage(draft, 'outline');
  assert.ok(result.warnings.some((warning) => warning.includes('100')));
  assert.equal(result.ok, true);
  assert.equal(result.problems.some((problem) => problem.includes('100')), false);
});

test('workflow: brief.structure defaults linear and preserves open', () => {
  const W = loadWorkflow();
  assert.equal(W.createDraft({ mode: 'create' }).brief.structure, 'linear');
  assert.equal(W.createDraft({ mode: 'create', structure: 'open' }).brief.structure, 'open');
  assert.equal(W.normalizeDraft({ brief: { structure: 'open' } }).brief.structure, 'open');
  assert.equal(W.normalizeDraft({ brief: {} }).brief.structure, 'linear');
});

test('workflow: draftFromScenario infers open from tags and allows override', () => {
  const W = loadWorkflow();
  const raw = sampleScenario();
  raw.tags = [...raw.tags, 'open-world'];
  const open = W.draftFromScenario(raw);
  assert.equal(open.brief.structure, 'open');
  const forced = W.draftFromScenario(raw, { structure: 'linear' });
  assert.equal(forced.brief.structure, 'linear');
});

test('workflow: open stage prompt includes open-world guidance', () => {
  const W = loadWorkflow();
  const open = W.createDraft({ mode: 'create', structure: 'open' });
  const linear = W.createDraft({ mode: 'create' });
  assert.match(W.stagePrompt('outline', open).system, /开放世界/);
  assert.match(W.stagePrompt('outline', open).system, /路线网/);
  assert.doesNotMatch(W.stagePrompt('outline', linear).system, /开放世界模式/);
});

test('workflow: open outline and world emit deterministic warnings', () => {
  const W = loadWorkflow();
  const draft = W.createDraft({ mode: 'create', structure: 'open' });
  draft.stages.outline.data = W.normalizeOutline({
    meta: { title: 'T', premise: 'P', level: { min: 1, max: 3 } },
    sessions: [{ id: 's1', number: 1, title: 'One', nextId: '' }],
    locations: [{ id: 'mill', title: 'Mill' }],
    events: [{ id: 'e1', sessionId: 's1', label: 'E', description: 'D' }],
    quests: [{ id: 'q1', title: 'Q', category: 'main', sessionIds: ['s1'] }],
    factions: [{ id: 'f1', title: 'F' }]
  });
  const outline = W.validateStage(draft, 'outline');
  assert.ok(outline.warnings.some((w) => w.includes('至少 6 个地点')));
  assert.ok(outline.warnings.some((w) => w.includes('没有支线')));

  draft.stages.world.data = W.normalizeWorld({
    worldSeed: { locations: [{ id: 'mill', title: 'Mill', visibility: 'dm', secret: false }] },
    seed: { quests: [{ id: 'q1', title: 'Q', category: 'main', sessions: ['s1'] }] },
    start: { currentLocation: 'Mill' }
  });
  const world = W.validateStage(draft, 'world');
  assert.ok(world.warnings.some((w) => w.includes('路线')));
  assert.ok(world.warnings.some((w) => w.includes('时钟')));
  assert.ok(world.warnings.some((w) => w.includes('预设物品')));
});

test('workflow: open stats warns when high-level boss reference is too low', () => {
  const W = loadWorkflow();
  const draft = buildStatsDraft(W);
  draft.brief.structure = 'open';
  draft.stages.outline.data.meta.level.max = 8;
  draft.stages.stats.data.sessionPlan[0].fallback.enemy.boss.cr = { min: 2, max: 4 };
  const stats = W.validateStage(draft, 'stats');
  assert.ok(stats.warnings.some((w) => w.includes('高 CR Boss')));
});

test('workflow: draftFromScenario keeps facility locations out but keeps their NPCs', () => {
  const W = loadWorkflow();
  const raw = sampleScenario();
  raw.worldSeed.locations.push({
    id: 'inn', title: 'Inn', summary: '', body: 'Inn body',
    meta: { facility: true, parent: 'old-mill' }, visibility: 'players', secret: false
  });
  raw.worldSeed.npcs.push({
    id: 'innkeeper', title: 'Innkeeper', summary: '', body: 'Innkeeper body',
    meta: { facility: true, locationId: 'inn' }, visibility: 'dm', secret: false
  });
  raw.worldSeed.npcs.push({
    id: 'cook', title: 'Cook', summary: '', body: 'Cook body',
    meta: { locationId: 'inn' }, visibility: 'dm', secret: false
  });
  const draft = W.draftFromScenario(raw);
  assert.equal(draft.stages.outline.data.locations.some((l) => l.id === 'inn'), false);
  assert.equal(draft.stages.outline.data.npcs.find((n) => n.id === 'innkeeper').locationId, 'old-mill');
  assert.equal(draft.stages.outline.data.npcs.find((n) => n.id === 'cook').locationId, 'old-mill');
  assert.equal(draft.stages.world.data.worldSeed.locations.some((l) => l.id === 'inn'), true);
  assert.equal(draft.stages.world.data.worldSeed.npcs.some((n) => n.id === 'innkeeper'), true);
});

test('workflow: draftFromScenario parses composed event details', () => {
  const W = loadWorkflow();
  const raw = sampleScenario();
  raw.sessionPlan[0].keyEvents[0].description = 'The gate is watched.\n\n线索：C1；C2\n\n替代路径：Sneak through the culvert.\n\n失败推进：The bell rings.';
  const draft = W.draftFromScenario(raw);
  const detail = draft.stages.details.data.eventDetails.find((d) => d.eventId === 'e1');
  assert.equal(detail.description, 'The gate is watched.');
  assert.deepEqual([...detail.clues], ['C1', 'C2']);
  assert.equal(detail.alternatives, 'Sneak through the culvert.');
  assert.equal(detail.failureForward, 'The bell rings.');
});

test('workflow: event trigger is capped at 120 characters', () => {
  const W = loadWorkflow();
  const long = 'x'.repeat(200);
  const outline = W.normalizeOutline({ events: [{ id: 'e1', sessionId: 's1', label: 'Gate', trigger: long }] });
  assert.equal(outline.events[0].trigger.length, 120);
  const world = W.normalizeWorld({ events: [{ id: 'e2', sessionId: 's1', label: 'World event', trigger: long }] });
  assert.equal(world.events[0].trigger.length, 120);
});

test('workflow: draftFromScenario keeps event triggers for revision', () => {
  const W = loadWorkflow();
  const raw = sampleScenario();
  raw.sessionPlan[0].keyEvents[0].trigger = 'Session 1；磨坊；Nessa；谈判';
  const draft = W.draftFromScenario(raw);
  assert.equal(draft.stages.outline.data.events[0].trigger, 'Session 1；磨坊；Nessa；谈判');
  assert.equal(
    W.assembleScenario(draft).sessionPlan[0].keyEvents[0].trigger,
    'Session 1；磨坊；Nessa；谈判'
  );
});
