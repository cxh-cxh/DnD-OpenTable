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
