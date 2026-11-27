import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';
import { createFixtures } from './helpers/fixtures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAVE_STORE = path.join(ROOT, 'web', 'js', 'save-store.js');

function loadStore() {
  const { DnD, context } = loadCore();
  vm.runInContext(fs.readFileSync(SAVE_STORE, 'utf8'), context, { filename: 'save-store.js' });
  return DnD;
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function plain(value) {
  return clone(value);
}

function httpError(status, message) {
  const error = new Error(message || `HTTP ${status}`);
  error.status = status;
  return error;
}

function game(DnD, id, title, updatedAt) {
  const { sampleGame } = createFixtures(DnD);
  const g = sampleGame();
  g.id = id;
  g.title = title || id;
  g.updatedAt = updatedAt || '2026-01-01T00:00:00.000Z';
  return g;
}

/* ------------------------------------------------------------------ */
/* Fake IndexedDB                                                     */
/* ------------------------------------------------------------------ */

function createFakeIndexedDB() {
  const databases = new Map();

  function createDb(name) {
    const stores = new Map();
    const db = {
      name,
      stores,
      objectStoreNames: { contains: (storeName) => stores.has(storeName) },
      createObjectStore(storeName, opts) {
        stores.set(storeName, { keyPath: opts?.keyPath, data: new Map() });
      },
      transaction(storeName) {
        const record = stores.get(storeName);
        if (!record) throw new Error(`missing object store ${storeName}`);
        return {
          objectStore() {
            return {
              getAll() {
                return request(() => Array.from(record.data.values()).map(clone));
              },
              get(id) {
                return request(() => (record.data.has(id) ? clone(record.data.get(id)) : undefined));
              },
              put(value) {
                return request(() => {
                  record.data.set(value.id, clone(value));
                  return value.id;
                });
              },
              delete(id) {
                return request(() => {
                  record.data.delete(id);
                  return undefined;
                });
              }
            };
          }
        };
      }
    };
    return db;
  }

  function request(run) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      try {
        req.result = run();
        // Wrapped in an arrow so the store can attach handlers after the call.
        req.onsuccess?.();
      } catch (error) {
        req.error = error;
        req.onerror?.();
      }
    });
    return req;
  }

  const idb = {
    failOpen: false,
    databases,
    seed(dbName, storeName, records) {
      let db = databases.get(dbName);
      if (!db) {
        db = createDb(dbName);
        databases.set(dbName, db);
      }
      if (!db.stores.has(storeName)) db.createObjectStore(storeName, { keyPath: 'id' });
      const record = db.stores.get(storeName);
      for (const item of records) record.data.set(item.id, clone(item));
    },
    records(dbName, storeName) {
      const db = databases.get(dbName);
      const record = db?.stores.get(storeName);
      return record ? Array.from(record.data.values()).map(clone) : [];
    },
    open(dbName, version) {
      const req = {};
      queueMicrotask(() => {
        if (idb.failOpen) {
          req.error = new Error('IndexedDB unavailable');
          req.onerror?.();
          return;
        }
        let db = databases.get(dbName);
        const isNew = !db;
        if (!db) {
          db = createDb(dbName);
          databases.set(dbName, db);
        }
        req.result = db;
        if (isNew) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    }
  };
  return idb;
}

/* ------------------------------------------------------------------ */
/* Fake localStorage                                                  */
/* ------------------------------------------------------------------ */

function createFakeStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null;
    },
    get length() {
      return map.size;
    },
    _map: map
  };
}

/* ------------------------------------------------------------------ */
/* Fake file backend                                                  */
/* ------------------------------------------------------------------ */

function createFakeFiles(initial = {}) {
  const api = {
    items: new Map(Object.entries(initial).map(([filePath, value]) => [filePath, clone(value)])),
    initialized: false,
    truncated: false,
    warnings: [],
    fail: { list: null, get: null, put: null, remove: null, init: null },
    failPutPaths: new Set(),
    calls: { list: 0, get: [], put: [], remove: [], init: 0 }
  };

  async function failFor(kind, filePath) {
    if (api.fail[kind]) throw api.fail[kind];
    if (kind === 'put' && filePath && api.failPutPaths.has(filePath)) {
      throw httpError(0, `network down for ${filePath}`);
    }
  }

  const files = {
    async list() {
      api.calls.list += 1;
      await failFor('list');
      return {
        initialized: api.initialized,
        items: Array.from(api.items.entries()).map(([filePath, value]) => ({
          path: filePath,
          game: clone(value)
        })),
        warnings: api.warnings.slice(),
        truncated: api.truncated
      };
    },
    async get(filePath) {
      api.calls.get.push(filePath);
      await failFor('get', filePath);
      if (!api.items.has(filePath)) throw httpError(404, 'save not found');
      return { path: filePath, game: clone(api.items.get(filePath)) };
    },
    async put(filePath, value) {
      api.calls.put.push(filePath);
      await failFor('put', filePath);
      api.items.set(filePath, clone(value));
      return { path: filePath };
    },
    async remove(filePath) {
      api.calls.remove.push(filePath);
      await failFor('remove', filePath);
      const removed = api.items.delete(filePath);
      return { removed };
    },
    async init() {
      api.calls.init += 1;
      await failFor('init');
      api.initialized = true;
      return { ok: true };
    }
  };

  return { api, files };
}

function makeStore(DnD, options = {}) {
  return DnD.createSaveStore({
    indexedDB: options.indexedDB,
    localStorage: options.localStorage,
    isServerMode: options.isServerMode,
    files: options.files,
    dbName: options.dbName,
    dbVersion: options.dbVersion,
    storeName: options.storeName,
    activeKey: options.activeKey
  });
}

/* ------------------------------------------------------------------ */
/* Browser mode                                                       */
/* ------------------------------------------------------------------ */

test('save-store: browser mode keeps IndexedDB list/get/put/remove and active id', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  const storage = createFakeStorage();
  let filesCalls = 0;
  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: storage,
    isServerMode: () => false,
    files: () => {
      filesCalls += 1;
      throw new Error('file backend must stay lazy in browser mode');
    }
  });

  await store.init();
  assert.equal(filesCalls, 0);
  assert.deepEqual(plain(store.info()), {
    mode: 'browser',
    storage: 'indexedDB',
    warning: '',
    fileMode: false,
    fallback: false
  });

  const events = [];
  const unsubscribe = store.subscribe((event) => events.push(plain(event)));
  const g = game(DnD, 'g1', 'Browser game', '2026-01-02T00:00:00.000Z');

  const key = await store.put(g);
  assert.equal(key, 'g1');
  assert.deepEqual(events.map((event) => event.type), ['saving', 'saved']);
  assert.equal(events[0].reason, 'manual');
  assert.equal(events[0].storage, 'indexedDB');
  assert.equal(events[1].storage, 'indexedDB');

  const listed = await store.list();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, 'g1');

  const loaded = await store.get('g1');
  assert.equal(loaded.title, 'Browser game');

  store.setActive('g1');
  assert.equal(store.getActive(), 'g1');
  store.setActive('');
  assert.equal(store.getActive(), '');

  const removed = await store.remove('g1');
  assert.equal(removed.removed, true);
  assert.equal((await store.list()).length, 0);
  assert.equal(filesCalls, 0);

  const before = events.length;
  unsubscribe();
  await store.put(game(DnD, 'g2', 'After unsubscribe'));
  assert.equal(events.length, before);
});

test('save-store: browser mode falls back to localStorage when IndexedDB cannot open', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  idb.failOpen = true;
  const storage = createFakeStorage();
  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: storage,
    isServerMode: () => false,
    files: () => null
  });

  await store.init();
  assert.equal(store.info().storage, 'localStorage');
  const g = game(DnD, 'local1', 'Local game');
  await store.put(g);
  assert.equal(storage.getItem('dnd-open.game.local1') !== null, true);
  const listed = await store.list();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, 'local1');
  const loaded = await store.get('local1');
  assert.equal(loaded.title, 'Local game');
  await store.remove('local1');
  assert.equal(storage.getItem('dnd-open.game.local1'), null);
});

test('save-store: a throwing subscriber never breaks a save', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => false,
    files: () => null
  });
  await store.init();
  const seen = [];
  store.subscribe(() => {
    throw new Error('listener boom');
  });
  store.subscribe((event) => seen.push(event.type));
  const g = game(DnD, 'g1', 'Still saved');
  await store.put(g);
  assert.deepEqual(seen, ['saving', 'saved']);
  assert.equal((await store.list())[0].id, 'g1');
});

/* ------------------------------------------------------------------ */
/* File mode identity                                                 */
/* ------------------------------------------------------------------ */

test('save-store: file mode uses the relative path as identity', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  const { api, files } = createFakeFiles({
    'g1.json': game(DnD, 'g1', 'First copy', '2026-01-02T00:00:00.000Z'),
    'imports/copy.json': game(DnD, 'g1', 'Second copy', '2026-01-01T00:00:00.000Z'),
    'imports/legacy.json': game(DnD, 'legacy', 'Imported')
  });
  api.initialized = true;

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();
  assert.deepEqual(plain(store.info()), {
    mode: 'server',
    storage: 'files',
    warning: '',
    fileMode: true,
    fallback: false
  });

  const listed = await store.list();
  assert.deepEqual(
    Array.from(listed, (item) => item.meta.savePath).sort(),
    ['g1.json', 'imports/copy.json', 'imports/legacy.json']
  );
  assert.equal(listed.filter((item) => item.id === 'g1').length, 2);

  const second = await store.get('imports/copy.json');
  assert.equal(second.title, 'Second copy');
  assert.equal(second.meta.savePath, 'imports/copy.json');

  await store.remove('g1.json');
  assert.equal(api.items.has('g1.json'), false);
  assert.equal(api.items.has('imports/copy.json'), true);
  const afterRemove = await store.list();
  assert.deepEqual(
    Array.from(afterRemove, (item) => item.meta.savePath).sort(),
    ['imports/copy.json', 'imports/legacy.json']
  );

  store.setActive('imports/copy.json');
  assert.equal(store.getActive(), 'imports/copy.json');
});

test('save-store: file mode lists IndexedDB-only games and can save one as a file', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  const idbGame = game(DnD, 'idb1', 'Only in browser', '2026-02-01T00:00:00.000Z');
  idb.seed('dnd-open-table', 'games', [idbGame]);
  const { api, files } = createFakeFiles({
    'g1.json': game(DnD, 'g1', 'File game')
  });
  api.initialized = true;

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  const listed = await store.list();
  assert.equal(listed.length, 2);
  const recovered = listed.find((item) => item.id === 'idb1');
  assert.equal(recovered.meta.source, 'indexeddb');
  assert.equal(recovered.meta.savePath, '');
  assert.notEqual(listed.find((item) => item.id === 'g1').meta.source, 'indexeddb');

  const loaded = await store.get('idb1');
  assert.equal(loaded.title, 'Only in browser');
  assert.equal(loaded.meta.source, 'indexeddb');

  const writtenPath = await store.put(loaded, { path: 'recovered.json', reason: 'manual' });
  assert.equal(writtenPath, 'recovered.json');
  assert.equal(api.items.has('recovered.json'), true);
  assert.equal(api.items.get('recovered.json').meta.source, undefined);
  assert.equal(api.items.get('recovered.json').meta.savePath, undefined);
  assert.equal(loaded.meta.source, undefined);
  assert.equal(loaded.meta.savePath, 'recovered.json');

  const afterSave = await store.list();
  assert.equal(afterSave.length, 2);
  assert.equal(afterSave.some((item) => item.meta.source === 'indexeddb'), false);
});

/* ------------------------------------------------------------------ */
/* Identity stability                                                 */
/* ------------------------------------------------------------------ */

test('save-store: a bare id resolves to a newer file before stale IndexedDB', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  idb.seed('dnd-open-table', 'games', [
    game(DnD, 'g1', 'Stale browser copy', '2026-01-01T00:00:00.000Z'),
    game(DnD, 'nested', 'Stale nested browser copy', '2026-01-01T00:00:00.000Z')
  ]);
  const { api, files } = createFakeFiles({
    'g1.json': game(DnD, 'g1', 'New file copy', '2026-02-01T00:00:00.000Z'),
    'imports/nested.json': game(DnD, 'nested', 'New nested file copy', '2026-02-01T00:00:00.000Z')
  });
  api.initialized = true;

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  const top = await store.get('g1');
  assert.equal(top.title, 'New file copy');
  assert.equal(top.meta.savePath, 'g1.json');

  // The id -> path index must find nested files, not only `<id>.json`.
  const nested = await store.get('nested');
  assert.equal(nested.title, 'New nested file copy');
  assert.equal(nested.meta.savePath, 'imports/nested.json');

  api.calls.put.length = 0;
  await store.put(top);
  assert.deepEqual(api.calls.put, ['g1.json']);
  assert.equal(api.items.has('g1-1.json'), false);
  assert.equal(api.items.get('g1.json').title, 'New file copy');

  const listed = await store.list();
  assert.equal(listed.filter((item) => item.id === 'g1' && item.meta.source === 'indexeddb').length, 0);
  assert.equal(listed.filter((item) => item.id === 'nested' && item.meta.source === 'indexeddb').length, 0);
});

test('save-store: fallback keeps the live savePath and recovers to the same file', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  const { api, files } = createFakeFiles({
    'imports/foo.json': game(DnD, 'foo', 'Original file', '2026-01-01T00:00:00.000Z')
  });
  api.initialized = true;

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  const live = await store.get('imports/foo.json');
  live.title = 'Edited during outage';
  live.updatedAt = '2026-02-01T00:00:00.000Z';

  const events = [];
  store.subscribe((event) => events.push(plain(event)));
  api.fail.put = httpError(500, 'server down');
  const result = await store.put(live);

  assert.equal(result, '');
  assert.equal(live.meta.savePath, 'imports/foo.json');
  assert.notEqual(live.meta.source, 'indexeddb');
  assert.equal(events.at(-1).path, '');
  assert.equal(events.at(-1).storage, 'indexedDB (fallback)');

  const record = idb.records('dnd-open-table', 'games').find((item) => item.id === 'foo');
  assert.equal(record.meta.source, 'indexeddb');
  assert.equal(record.meta.savePath, 'imports/foo.json');

  api.fail.put = null;
  await store.list();
  assert.equal(store.info().fallback, false);

  const written = await store.put(live);
  assert.equal(written, 'imports/foo.json');
  assert.equal(api.items.has('foo.json'), false);
  assert.equal(api.items.get('imports/foo.json').title, 'Edited during outage');
});

test('save-store: a newer IndexedDB recovery copy is listed beside the file and saves to top-level', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  const recovered = game(DnD, 'rec', 'Recovered edit', '2026-02-01T00:00:00.000Z');
  recovered.meta = { ...(recovered.meta || {}), savePath: 'imports/orig.json' };
  idb.seed('dnd-open-table', 'games', [recovered]);
  const { api, files } = createFakeFiles({
    'imports/orig.json': game(DnD, 'rec', 'Older file', '2026-01-01T00:00:00.000Z')
  });
  api.initialized = true;

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  const listed = await store.list();
  assert.equal(listed.length, 2);
  const fileEntry = listed.find((item) => item.meta.savePath === 'imports/orig.json');
  const recovery = listed.find((item) => item.meta.recoveryKey === 'idb:rec');
  assert.equal(fileEntry.title, 'Older file');
  assert.equal(recovery.title, 'Recovered edit');
  assert.equal(recovery.meta.savePath, '');
  assert.equal(recovery.meta.source, 'indexeddb');
  assert.equal(recovery.meta.recoveryPath, 'imports/orig.json');

  const opened = await store.get('idb:rec');
  assert.equal(opened.title, 'Recovered edit');

  // Saving an IndexedDB-only recovery entry creates a fresh top-level file; it
  // must not overwrite the original file, which may have changed externally.
  const written = await store.put(opened);
  assert.equal(written, 'rec');
  assert.equal(api.items.get('rec').title, 'Recovered edit');
  assert.equal(api.items.get('imports/orig.json').title, 'Older file');
  assert.equal(idb.records('dnd-open-table', 'games').length, 0);

  const after = await store.list();
  assert.equal(after.length, 2);
  assert.deepEqual(
    Array.from(after, (item) => item.meta.savePath).sort(),
    ['imports/orig.json', 'rec']
  );
  assert.equal(after.filter((item) => item.id === 'rec').length, 2);
  assert.equal(after.some((item) => item.meta.recoveryKey), false);
});

test('save-store: removing a file also removes its IndexedDB recovery record', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  idb.seed('dnd-open-table', 'games', [game(DnD, 'keep', 'Browser copy')]);
  const { api, files } = createFakeFiles({
    'imports/keep.json': game(DnD, 'keep', 'File copy')
  });
  api.initialized = true;

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();
  await store.remove('imports/keep.json');

  assert.equal(api.items.has('imports/keep.json'), false);
  assert.equal(idb.records('dnd-open-table', 'games').length, 0);
  assert.equal((await store.list()).length, 0);
});

test('save-store: removing a file keeps a newer IndexedDB recovery copy', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  idb.seed('dnd-open-table', 'games', [
    game(DnD, 'keep-new', 'Newer browser copy', '2026-02-01T00:00:00.000Z')
  ]);
  const { api, files } = createFakeFiles({
    'imports/keep-new.json': game(DnD, 'keep-new', 'Older file', '2026-01-01T00:00:00.000Z')
  });
  api.initialized = true;

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();
  await store.remove('imports/keep-new.json');

  assert.equal(api.items.has('imports/keep-new.json'), false);
  const rows = idb.records('dnd-open-table', 'games');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, 'Newer browser copy');

  const listed = await store.list();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].meta.recoveryKey, 'idb:keep-new');
  assert.equal(listed[0].meta.savePath, '');
  assert.equal(listed[0].title, 'Newer browser copy');
});

test('save-store: deleting a file never falls back when the file API fails', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  idb.seed('dnd-open-table', 'games', [
    game(DnD, 'gnet', 'Browser net'),
    game(DnD, 'gerr', 'Browser error')
  ]);
  const { api, files } = createFakeFiles({
    'gnet.json': game(DnD, 'gnet', 'File net'),
    'gerr.json': game(DnD, 'gerr', 'File error')
  });
  api.initialized = true;

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  api.fail.remove = httpError(0, 'network down');
  await assert.rejects(
    () => store.remove('gnet.json'),
    (error) => {
      assert.equal(error.status, 0);
      return true;
    }
  );

  api.fail.remove = httpError(500, 'server error');
  await assert.rejects(
    () => store.remove('gerr.json'),
    (error) => {
      assert.equal(error.status, 500);
      return true;
    }
  );

  assert.equal(api.items.has('gnet.json'), true);
  assert.equal(api.items.has('gerr.json'), true);
  assert.equal(idb.records('dnd-open-table', 'games').length, 2);
  assert.equal(store.info().fallback, false);
});

test('save-store: removing a bare id resolves to its file and rejects unknown ids', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  idb.seed('dnd-open-table', 'games', [game(DnD, 'g1', 'Browser copy')]);
  const { api, files } = createFakeFiles({
    'g1.json': game(DnD, 'g1', 'File copy')
  });
  api.initialized = true;

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();
  await store.remove('g1');

  assert.equal(api.items.has('g1.json'), false);
  assert.equal(idb.records('dnd-open-table', 'games').length, 0);

  await assert.rejects(
    () => store.remove('ghost'),
    (error) => {
      assert.equal(error.status, 404);
      assert.match(error.message, /not found/i);
      return true;
    }
  );
});

test('save-store: file writes preserve real origins and strip only recovery markers', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  const imported = game(DnD, 'imp', 'Imported');
  imported.meta = { ...(imported.meta || {}), source: 'import' };
  const { api, files } = createFakeFiles({ 'imports/imp.json': imported });
  api.initialized = true;

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  const loaded = await store.get('imports/imp.json');
  assert.equal(loaded.meta.source, 'import');
  await store.put(loaded);

  const onDisk = api.items.get('imports/imp.json');
  assert.equal(onDisk.meta.source, 'import');
  assert.equal(onDisk.meta.savePath, undefined);
  assert.equal(loaded.meta.source, 'import');
  assert.equal(loaded.meta.savePath, 'imports/imp.json');
});

test('save-store: list merges warnings with earlier notes and dedupes them', async () => {
  const DnD = loadStore();
  const { api, files } = createFakeFiles();
  api.initialized = true;
  api.warnings = ['w1', 'w1', 'w2'];

  const store = makeStore(DnD, {
    indexedDB: createFakeIndexedDB(),
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  api.warnings = ['w2', 'w3'];
  await store.list();
  const warning = store.info().warning;
  assert.match(warning, /w1/);
  assert.match(warning, /w2/);
  assert.match(warning, /w3/);
  assert.equal(warning.split('w2').length - 1, 1);
});

/* ------------------------------------------------------------------ */
/* Migration                                                          */
/* ------------------------------------------------------------------ */

test('save-store: first migration matches game ids across paths and writes the marker only on success', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  idb.seed('dnd-open-table', 'games', [
    game(DnD, 'imp1', 'Browser edit', '2026-02-01T00:00:00.000Z'),
    game(DnD, 'fresh', 'Fresh game', '2026-01-01T00:00:00.000Z'),
    game(DnD, 'stale', 'Older browser copy', '2025-01-01T00:00:00.000Z')
  ]);
  const { api, files } = createFakeFiles({
    'imports/reptile.json': game(DnD, 'imp1', 'File version', '2026-01-01T00:00:00.000Z'),
    'imports/legacy.json': game(DnD, 'legacy', 'Untouched file'),
    'imports/stale.json': game(DnD, 'stale', 'Newer file version', '2026-01-01T00:00:00.000Z')
  });

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  assert.equal(api.initialized, true);
  assert.equal(api.items.has('imp1.json'), false, 'must not duplicate an imported path');
  assert.equal(api.items.get('imports/reptile.json').title, 'Browser edit');
  assert.equal(api.items.get('imports/reptile.json').updatedAt, '2026-02-01T00:00:00.000Z');
  assert.equal(api.items.has('fresh'), true);
  assert.equal(api.items.get('fresh').id, 'fresh');
  assert.equal(api.items.has('stale.json'), false);
  assert.equal(api.items.get('imports/stale.json').title, 'Newer file version');
  assert.equal(api.items.has('imports/legacy.json'), true);
  assert.equal(store.info().fallback, false);

  const listed = await store.list();
  assert.equal(listed.filter((item) => item.id === 'imp1').length, 1);
  assert.equal(listed.find((item) => item.id === 'imp1').meta.savePath, 'imports/reptile.json');
});

test('save-store: migration prefers the top-level file for duplicate ids', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  idb.seed('dnd-open-table', 'games', [
    game(DnD, 'g2', 'Browser newest', '2026-03-01T00:00:00.000Z')
  ]);
  const { api, files } = createFakeFiles({
    'g2.json': game(DnD, 'g2', 'Top-level older', '2026-01-01T00:00:00.000Z'),
    'imports/g2.json': game(DnD, 'g2', 'Nested newer', '2026-02-01T00:00:00.000Z')
  });

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  assert.equal(api.items.get('g2.json').title, 'Browser newest');
  assert.equal(api.items.get('imports/g2.json').title, 'Nested newer');
  assert.equal(api.items.has('g2-1.json'), false);
});

test('save-store: migration warns when duplicate ids have no top-level file', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  idb.seed('dnd-open-table', 'games', [
    game(DnD, 'g3', 'Browser newest', '2026-03-01T00:00:00.000Z')
  ]);
  const { api, files } = createFakeFiles({
    'imports/a.json': game(DnD, 'g3', 'Older nested', '2026-01-01T00:00:00.000Z'),
    'imports/b.json': game(DnD, 'g3', 'Newer nested', '2026-02-01T00:00:00.000Z')
  });

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  assert.equal(api.items.get('imports/b.json').title, 'Browser newest');
  assert.equal(api.items.get('imports/a.json').title, 'Older nested');
  assert.match(store.info().warning, /g3/);
  assert.match(store.info().warning, /imports\/b\.json/);
});

test('save-store: migration compares parsed timestamps when formats differ', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  idb.seed('dnd-open-table', 'games', [
    game(DnD, 'g1', 'Browser newer', '2026-01-01T23:00:00-05:00')
  ]);
  const { api, files } = createFakeFiles({
    'imports/g1.json': game(DnD, 'g1', 'File older', '2026-01-02T00:00:00+00:00')
  });

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  // String comparison would treat 2026-01-01T23:00-05:00 as older than
  // 2026-01-02T00:00Z; Date.parse correctly sees it as 04:00Z the next day.
  assert.equal(api.items.get('imports/g1.json').title, 'Browser newer');
});

test('save-store: a truncated file list skips migration and keeps the marker unwritten', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  idb.seed('dnd-open-table', 'games', [game(DnD, 'g1', 'Browser game')]);
  const { api, files } = createFakeFiles();
  api.truncated = true;

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  assert.equal(api.initialized, false);
  assert.equal(api.items.size, 0);
  assert.match(store.info().warning, /迁移|整理/);
});

test('save-store: a partial migration failure falls back and retries idempotently', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  idb.seed('dnd-open-table', 'games', [
    game(DnD, 'a1', 'First', '2026-01-01T00:00:00.000Z'),
    game(DnD, 'a2', 'Second', '2026-01-02T00:00:00.000Z')
  ]);
  const { api, files } = createFakeFiles();
  api.failPutPaths.add('a2');

  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  assert.equal(api.initialized, false);
  assert.equal(api.items.has('a1'), true);
  assert.equal(api.items.has('a2'), false);
  assert.equal(store.info().fallback, true);
  assert.match(store.info().warning, /浏览器/);

  api.failPutPaths.clear();
  await store.init();

  assert.equal(api.initialized, true);
  assert.equal(store.info().fallback, false);
  assert.deepEqual(Array.from(api.items.keys()).sort(), ['a1', 'a2']);
  // a1 only had to be written once; the retry resumes with the missing file.
  assert.equal(api.calls.put.filter((item) => item === 'a1').length, 1);
  assert.equal(api.calls.put.filter((item) => item === 'a2').length, 2);
});

/* ------------------------------------------------------------------ */
/* Fallback and hard errors                                           */
/* ------------------------------------------------------------------ */

test('save-store: network, 403 and 5xx failures fall back to IndexedDB and stay recoverable', async () => {
  for (const status of [0, 403, 500]) {
    const DnD = loadStore();
    const idb = createFakeIndexedDB();
    const { api, files } = createFakeFiles();
    const store = makeStore(DnD, {
      indexedDB: idb,
      localStorage: createFakeStorage(),
      isServerMode: () => true,
      files: () => files
    });
    await store.init();

    const events = [];
    store.subscribe((event) => events.push(plain(event)));
    api.fail.put = httpError(status, `write failed ${status}`);

    const g = game(DnD, 'fallback1', 'Fallback game');
    const result = await store.put(g, { reason: 'auto' });
    assert.equal(result, '');
    assert.deepEqual(events.map((event) => event.type), ['saving', 'saved']);
    assert.equal(events[1].storage, 'indexedDB (fallback)');
    assert.equal(events[1].reason, 'auto');
    assert.equal(events[1].path, '');
    assert.equal(g.meta.source === 'indexeddb', false, 'the live game must not become a recovery entry');
    assert.equal(store.info().fallback, true);
    assert.equal(store.info().storage, 'indexedDB (fallback)');
    assert.match(store.info().warning, /浏览器/);
    assert.equal(idb.records('dnd-open-table', 'games').some((item) => item.id === 'fallback1'), true);

    api.fail.list = httpError(status, 'still down');
    const listed = await store.list();
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, 'fallback1');
    assert.equal(listed[0].meta.source, 'indexeddb');
    assert.equal(listed[0].meta.savePath, '');
    assert.equal(listed[0].meta.recoveryKey, 'idb:fallback1');
    assert.equal(store.info().fallback, true);
  }
});

test('save-store: 400/413/415/422 stay in file mode, reject and emit error', async () => {
  for (const status of [400, 413, 415, 422]) {
    const DnD = loadStore();
    const idb = createFakeIndexedDB();
    const { api, files } = createFakeFiles();
    const store = makeStore(DnD, {
      indexedDB: idb,
      localStorage: createFakeStorage(),
      isServerMode: () => true,
      files: () => files
    });
    await store.init();

    const events = [];
    store.subscribe((event) => events.push(plain(event)));
    api.fail.put = httpError(status, `bad request ${status}`);

    await assert.rejects(
      () => store.put(game(DnD, 'g1', 'Rejected')),
      (error) => {
        assert.equal(error.name, 'Error');
        assert.equal(error.status, status);
        return true;
      }
    );

    assert.equal(store.info().fallback, false);
    assert.equal(store.info().storage, 'files');
    assert.deepEqual(events.map((event) => event.type), ['saving', 'error']);
    assert.equal(events[1].error.status, status);
    assert.equal(events[1].storage, 'files');
    assert.equal(idb.records('dnd-open-table', 'games').length, 0);
  }
});

test('save-store: file mode recovers from fallback on a successful refresh list', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  const { api, files } = createFakeFiles();
  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  api.fail.put = httpError(500, 'down');
  await store.put(game(DnD, 'g1', 'Fallback game'));
  assert.equal(store.info().fallback, true);

  api.fail.put = null;
  const listed = await store.list();
  assert.equal(store.info().fallback, false);
  assert.equal(store.info().storage, 'files');
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, 'g1');
  assert.equal(listed[0].meta.source, 'indexeddb');
  assert.equal(listed[0].meta.savePath, '');

  const savedPath = await store.put(listed[0], { path: 'recovered.json' });
  assert.equal(savedPath, 'recovered.json');
  assert.equal(api.items.has('recovered.json'), true);
});

/* ------------------------------------------------------------------ */
/* Extension points                                                   */
/* ------------------------------------------------------------------ */

test('save-store: put ignores future options and still writes exactly once', async () => {
  const DnD = loadStore();
  const idb = createFakeIndexedDB();
  const { api, files } = createFakeFiles();
  api.initialized = true;
  const store = makeStore(DnD, {
    indexedDB: idb,
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  const controller = new AbortController();
  controller.abort();
  const g = game(DnD, 'future1', 'Future game');
  const written = await store.put(g, {
    path: 'future1.json',
    reason: 'turn',
    snapshot: true,
    baseUpdatedAt: '2026-01-01T00:00:00.000Z',
    signal: controller.signal
  });

  assert.equal(written, 'future1.json');
  assert.deepEqual(api.calls.put, ['future1.json']);
  assert.equal(api.items.get('future1.json').id, 'future1');
  assert.equal(g.meta.savePath, 'future1.json');
});

test('save-store: put adopts the server package path after a legacy migration', async () => {
  const DnD = loadStore();
  let stored = null;
  const files = {
    async list() {
      return { initialized: true, items: [], warnings: [], truncated: false };
    },
    async get() {
      throw httpError(404, 'save not found');
    },
    async put(pathValue, value) {
      stored = { pathValue, value };
      return { ok: true, path: pathValue.replace(/\.json$/i, '') };
    },
    async remove() {
      return { removed: true };
    },
    async init() {
      return { ok: true };
    }
  };
  const store = makeStore(DnD, {
    indexedDB: createFakeIndexedDB(),
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  const value = game(DnD, 'g1', 'Legacy', '2026-01-02T00:00:00.000Z');
  value.meta = { ...(value.meta || {}), savePath: 'g1.json' };
  const written = await store.put(value);
  assert.equal(written, 'g1');
  assert.equal(value.meta.savePath, 'g1');
  assert.equal(stored.pathValue, 'g1.json');
});

test('save-store: get surfaces package read warnings in info()', async () => {
  const DnD = loadStore();
  const files = {
    async list() {
      return { initialized: true, items: [], warnings: [], truncated: false };
    },
    async get() {
      return {
        path: 'g1',
        game: game(DnD, 'g1', 'Game', '2026-01-02T00:00:00.000Z'),
        warnings: [{ path: 'g1/scenario/dm/adventure.md', error: 'missing scenario file' }]
      };
    },
    async put() { return { ok: true, path: 'g1' }; },
    async remove() { return { removed: true }; },
    async init() { return { ok: true }; }
  };
  const store = makeStore(DnD, {
    indexedDB: createFakeIndexedDB(),
    localStorage: createFakeStorage(),
    isServerMode: () => true,
    files: () => files
  });
  await store.init();

  const loaded = await store.get('g1');
  assert.equal(loaded.id, 'g1');
  assert.equal(store.info().lastWarnings.length, 1);
  assert.match(store.info().warning, /missing scenario file/);
});

test('save-store: defaultSavePolicy exposes the documented defaults', () => {
  const DnD = loadStore();
  assert.deepEqual(plain(DnD.defaultSavePolicy), {
    mode: 'debounced',
    debounceMs: 450,
    intervalMs: 0,
    snapshotEvery: 0,
    maxSnapshots: 0
  });
});
