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
