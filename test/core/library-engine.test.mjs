import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';

const LS_KEY = 'dnd-open.test-library.v1';

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key)
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeBackend(spec = {}) {
  const calls = [];
  let initialized = !!spec.initialized;
  let truncated = !!spec.truncated;
  let failList = !!spec.failList;
  let items = (spec.items || []).map((entry) => ({ id: entry.id, item: clone(entry.item) }));
  return {
    calls,
    get initialized() { return initialized; },
    set initialized(value) { initialized = !!value; },
    get truncated() { return truncated; },
    set truncated(value) { truncated = !!value; },
    get failList() { return failList; },
    set failList(value) { failList = !!value; },
    async list() {
      calls.push('list');
      if (failList) throw new Error('backend down');
      return {
        initialized,
        items: items.map((entry) => ({ id: entry.id, item: clone(entry.item) })),
        warnings: spec.warnings || [],
        truncated
      };
    },
    async put(item) {
      calls.push(['put', item.id]);
      items = items.filter((entry) => entry.id !== item.id);
      items.push({ id: item.id, item: clone(item) });
    },
    async remove(id) {
      calls.push(['remove', id]);
      items = items.filter((entry) => entry.id !== id);
    },
    async init() {
      calls.push('init');
      initialized = true;
    }
  };
}

function makeEngine(options = {}) {
  const storage = options.storage || makeStorage();
  const backend = options.backend || null;
  const created = [];
  const { DnD } = loadCore({ localStorage: storage });
  DnD.ApiConfig = { info: () => ({ mode: backend ? 'server' : 'browser' }) };
  DnD.FileLibrary = backend ? {
    create(kind) {
      created.push(kind);
      return backend;
    }
  } : undefined;
  const engine = DnD.createLibraryEngine({
    kind: 'test',
    fileRoot: 'library/test',
    label: '测试库',
    normalize: (raw) => ({ ...raw, id: raw.id || 'generated', name: raw.name || raw.id || '' }),
    store: {
      dbName: 'dnd-open-test',
      dbVersion: 1,
      storeName: 'items',
      lsKey: LS_KEY,
      lsFormat: 'dnd-open-test-library',
      lsField: 'items',
      version: 1
    },
    getMode: () => DnD.ApiConfig?.info?.().mode,
    getFileLibrary: () => DnD.FileLibrary
  });
  return { DnD, engine, storage, backend, created };
}

test('library engine: browser mode initializes from the local library', async () => {
  const storage = makeStorage();
  storage.setItem(LS_KEY, JSON.stringify({
    format: 'dnd-open-test-library',
    version: 1,
    items: [{ id: 'legacy', name: 'Legacy' }]
  }));
  const { engine } = makeEngine({ storage });

  const info = await engine.init();
  assert.equal(info.storage, 'localStorage');
  assert.equal(engine.state.user.length, 1);
  assert.equal(engine.state.user[0].id, 'legacy');
  assert.equal(engine.state.user[0].name, 'Legacy');
});

test('library engine: first file init migrates local items exactly once', async () => {
  const storage = makeStorage();
  storage.setItem(LS_KEY, JSON.stringify({
    format: 'dnd-open-test-library',
    version: 1,
    items: [{ id: 'legacy', name: 'Legacy' }]
  }));
  const backend = makeBackend({ initialized: false });
  const { engine, created } = makeEngine({ storage, backend });

  const info = await engine.init();
  assert.equal(info.storage, 'files');
  assert.equal(info.count, 1);
  assert.equal(engine.state.fileRoot, 'library/test');
  assert.deepEqual(created, ['test']);
  assert.equal(backend.calls.filter((call) => Array.isArray(call) && call[0] === 'put').length, 1);
  assert.equal(backend.calls.filter((call) => call === 'init').length, 1);

  const callsAfterFirst = backend.calls.length;
  await engine.init();
  assert.equal(backend.calls.length, callsAfterFirst, 'second init must not touch the backend');
});

test('library engine: truncated file list enters read-only mode and reload recovers', async () => {
  const backend = makeBackend({ initialized: false, truncated: true });
  const { engine } = makeEngine({ backend });

  const info = await engine.init();
  assert.equal(info.storage, 'files (unavailable)');
  assert.equal(engine.state.readOnly, true);
  assert.throws(() => engine.requireWritable(), /只读/);

  backend.truncated = false;
  backend.initialized = true;
  const recovered = await engine.reload();
  assert.equal(recovered.storage, 'files');
  assert.equal(engine.state.readOnly, false);
});

test('library engine: filename stem wins over an internal id and warns', async () => {
  const backend = makeBackend({
    initialized: true,
    items: [{ id: 'file-id', item: { id: 'inner-id', name: 'Named' } }]
  });
  const { engine } = makeEngine({ backend });

  const info = await engine.init();
  assert.equal(info.count, 1);
  assert.equal(engine.state.user[0].id, 'file-id');
  assert.ok(info.warnings.some((warning) => warning.file === 'file-id.json'
    && warning.error === 'internal id differs from filename'));
});

test('library engine: writeUser stamps updatedAt', async () => {
  const storage = makeStorage();
  const { engine } = makeEngine({ storage });
  await engine.init();

  await engine.writeUser([{ id: 'a', name: 'A' }]);
  const saved = JSON.parse(storage.getItem(LS_KEY));
  assert.equal(saved.items.length, 1);
  assert.equal(saved.items[0].id, 'a');
  assert.ok(saved.items[0].updatedAt);
});
