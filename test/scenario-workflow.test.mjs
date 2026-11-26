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

// Builds a draft whose outline/world/details stages are valid under stage-3
// rules. Tests mutate the returned draft to provoke specific failures.
function buildDetailsDraft(W, mutate) {
  const draft = W.createDraft({ mode: 'create' });
  draft.stages.outline.data = W.normalizeOutline({
    meta: { title: 'Mill Marsh', premise: 'A bell rings.', level: { min: 1, max: 3 } },
    sessions: [{ id: 's1', number: 1, title: 'Arrival', nextId: '' }],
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
    bookDetails: [{ id: 'b1', description: 'A mill ledger of debts.', possible_effects: 'Reveals who owes the mill.' }],
    dmNotes: 'Secret detail notes',
    start: { opening: 'Detail opening' }
  });
  if (mutate) mutate(draft);
  return draft;
}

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
