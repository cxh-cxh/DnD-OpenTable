/*
 * DnD Open Table — campaign save store.
 * MIT License. No dependencies.
 *
 * Browser mode keeps the historical IndexedDB store (`dnd-open-table` /
 * `games`) with a localStorage fallback when IndexedDB cannot open.
 *
 * Server mode treats `saves/<path>/save.json` + `saves/<path>/scenario/`
 * directory packages as the canonical store. A save is identified by its
 * directory path relative to `saves/`, not by `game.id`, so the same game id
 * can live in several packages (for example a hand-made copy). Legacy
 * `saves/<path>.json` files remain readable and migrate on write. IndexedDB is
 * still used for the first migration and as a recoverable fallback when the
 * file API is unreachable.
 *
 *   const store = DnD.createSaveStore({
 *     isServerMode: () => DnD.ApiConfig.info().mode === 'server',
 *     files: () => DnD.SaveFiles.create()
 *   });
 *   await store.init();
 *   await store.put(game, { path: game.meta.savePath, reason: 'auto' });
 *
 * Everything persistent is written through this module. `subscribe()` exposes
 * save lifecycle events so a UI can show indicators without owning the store.
 */
(function (global) {
  'use strict';

  const DnD = global.DnD || (global.DnD = {});
  const isPlainObject = DnD.isPlainObject;

  const DEFAULTS = {
    dbName: 'dnd-open-table',
    dbVersion: 1,
    storeName: 'games',
    activeKey: 'dnd-open.active',
    gameKeyPrefix: 'dnd-open.game.'
  };
  const STORAGE_FILES = 'files';
  const STORAGE_INDEXEDDB = 'indexedDB';
  const STORAGE_LOCAL = 'localStorage';
  const STORAGE_FALLBACK = 'indexedDB (fallback)';
  const FALLBACK_TEXT = '本地存档服务不可用，当前存档只写入浏览器；服务恢复后请刷新本地存档，并把恢复条目保存为目录。';

  function clone(value) {
    if (value === undefined) return undefined;
    if (typeof DnD.deepClone === 'function') return DnD.deepClone(value);
    return JSON.parse(JSON.stringify(value));
  }

  function errorStatus(error) {
    const status = Number(error && error.status);
    return Number.isFinite(status) ? status : 0;
  }

  // A local server that is down, unreachable or broken must not lose progress:
  // keep writing to IndexedDB and show a warning. Client errors (bad path, too
  // large, wrong shape) are hard errors because repeatedly saving would never
  // succeed. `403` is a server refusal (loopback/same-origin guard), not a
  // malformed request, so it uses the recoverable path.
  function isFallbackError(error) {
    const status = errorStatus(error);
    return status === 0 || status === 403 || status >= 500;
  }

  function recoveryKeyFor(id) {
    return `idb:${id}`;
  }

  function recoveryIdFromKey(key) {
    return typeof key === 'string' && key.startsWith('idb:') ? key.slice(4) : '';
  }

  function isRecoveryKey(key) {
    return !!recoveryIdFromKey(key);
  }

  function updatedMs(value) {
    if (!value) return null;
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) ? parsed : null;
  }

  // Prefer parseable timestamps and fall back to string ordering so legacy
  // saves without an ISO date still have deterministic behaviour.
  function compareUpdated(a, b) {
    const am = updatedMs(a);
    const bm = updatedMs(b);
    if (am !== null && bm !== null) return am - bm;
    return String(a || '').localeCompare(String(b || ''));
  }

  function isNewer(a, b) {
    return compareUpdated(a, b) > 0;
  }

  function idFromPath(filePath) {
    const base = String(filePath || '').split('/').pop() || '';
    return base.replace(/\.json$/i, '');
  }

  function memoryStorage() {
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
      }
    };
  }

  function normalizeGame(raw) {
    if (!isPlainObject(raw)) throw new Error('save data must be a JSON object');
    const value = raw.format === 'dnd-open-save' && isPlainObject(raw.game) ? raw.game : raw;
    if (typeof DnD.readSaveGame === 'function') return DnD.readSaveGame(value);
    return DnD.ensureGame(value);
  }

  function stampFile(filePath, raw) {
    const game = normalizeGame(raw);
    const meta = isPlainObject(game.meta) ? { ...game.meta } : {};
    // The path in a file is never trusted: copied/imported files can carry a
    // stale meta.savePath that would otherwise overwrite another save.
    if (meta.source === 'indexeddb') delete meta.source;
    delete meta.recoveryKey;
    delete meta.recoveryPath;
    meta.savePath = filePath;
    game.meta = meta;
    return game;
  }

  function stampIndexedDb(raw) {
    const rawMeta = isPlainObject(raw?.meta) ? raw.meta : {};
    // Keep the original file path as recovery metadata, but never expose it as
    // the recovery entry's live savePath (that would overwrite the file).
    const recoveryPath = rawMeta.recoveryPath || rawMeta.savePath || '';
    const game = normalizeGame(raw);
    const meta = {
      ...(isPlainObject(game.meta) ? game.meta : {}),
      savePath: '',
      source: 'indexeddb',
      recoveryKey: recoveryKeyFor(game.id)
    };
    if (recoveryPath) meta.recoveryPath = recoveryPath;
    else delete meta.recoveryPath;
    game.meta = meta;
    return game;
  }

  function migrationCopy(raw) {
    const copy = clone(raw);
    if (isPlainObject(copy.meta)) {
      if (copy.meta.source === 'indexeddb') delete copy.meta.source;
      delete copy.meta.savePath;
      delete copy.meta.recoveryKey;
      delete copy.meta.recoveryPath;
    }
    return copy;
  }

  // What actually reaches a save file. The HTTP adapter runs exportLocalSave,
  // which removes meta.savePath; recovery markers must not be persisted either.
  // Keep real origins (`seed`, `scenario`, `import`) so they survive edits.
  function fileWriteCopy(game) {
    if (!isPlainObject(game.meta)) return game;
    const meta = { ...game.meta };
    if (meta.source === 'indexeddb') delete meta.source;
    delete meta.savePath;
    delete meta.recoveryKey;
    delete meta.recoveryPath;
    return { ...game, meta };
  }

  function createSaveStore(options) {
    const opts = options || {};
    const dbName = opts.dbName || DEFAULTS.dbName;
    const dbVersion = Number.isFinite(Number(opts.dbVersion)) ? Number(opts.dbVersion) : DEFAULTS.dbVersion;
    const storeName = opts.storeName || DEFAULTS.storeName;
    const activeKey = opts.activeKey || DEFAULTS.activeKey;
    const gameKeyPrefix = opts.gameKeyPrefix || DEFAULTS.gameKeyPrefix;
    const idb = opts.indexedDB || global.indexedDB || null;
    const storage = opts.localStorage || global.localStorage || memoryStorage();
    const isServerMode = typeof opts.isServerMode === 'function' ? opts.isServerMode : () => false;
    const filesFactory = typeof opts.files === 'function' ? opts.files : () => null;

    let dbPromise = null;
    let dbFailed = false;
    let fileMode = false;
    let fileFallback = false;
    let fallbackMessage = '';
    let filesBackend = null;
    let notes = [];
    let fileIndex = new Map();
    let fileNewest = new Map();
    let filePathSet = new Set();
    let fileIndexed = false;
    let lastWarnings = [];
    const listeners = new Set();

    // A save key is a path when it contains a separator, ends in `.json`
    // (legacy), or was returned by the last list as a package directory.
    // Top-level package names (e.g. `g1`) need the set because they are not
    // distinguishable from a bare game id otherwise.
    function isPathKey(key) {
      return typeof key === 'string' && (
        key.includes('/') ||
        /\.json$/i.test(key) ||
        filePathSet.has(key)
      );
    }

    function serverMode() {
      try {
        return !!isServerMode();
      } catch {
        return false;
      }
    }

    function addNote(text) {
      const value = String(text || '').trim();
      if (value && !notes.includes(value)) notes.push(value);
    }

    function noteFileWarnings(found) {
      const warnings = Array.isArray(found?.warnings) ? found.warnings : [];
      lastWarnings = warnings.slice();
      for (const warning of warnings) {
        const text = warning && typeof warning === 'object'
          ? [warning.path, warning.error].filter(Boolean).join(': ')
          : String(warning || '');
        addNote(text);
      }
    }

    function enterFallback(error) {
      fileFallback = true;
      fallbackMessage = String((error && error.message) || error || '').trim();
    }

    function exitFallback() {
      fileFallback = false;
      fallbackMessage = '';
    }

    function getFiles() {
      if (!filesBackend) {
        filesBackend = filesFactory();
        if (!filesBackend) throw new Error('save file backend is unavailable');
      }
      return filesBackend;
    }

    function storageName() {
      if (!fileMode) return dbFailed ? STORAGE_LOCAL : STORAGE_INDEXEDDB;
      return fileFallback ? STORAGE_FALLBACK : STORAGE_FILES;
    }

    function info() {
      const parts = [];
      if (fileFallback) {
        parts.push(FALLBACK_TEXT + (fallbackMessage ? `（${fallbackMessage}）` : ''));
      }
      parts.push(...notes);
      const info = {
        mode: serverMode() ? 'server' : 'browser',
        storage: storageName(),
        warning: parts.join('；'),
        fileMode,
        fallback: fileFallback
      };
      if (lastWarnings.length) info.lastWarnings = lastWarnings.slice();
      return info;
    }

    function emit(event) {
      for (const listener of Array.from(listeners)) {
        try {
          listener(event);
        } catch (error) {
          // A UI listener must never make a successful save look failed.
          console.warn('save listener failed:', error);
        }
      }
    }

    function subscribe(listener) {
      if (typeof listener !== 'function') return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    }

    /* -------------------------------------------------------------- */
    /* IndexedDB / localStorage                                       */
    /* -------------------------------------------------------------- */

    function openDb() {
      if (dbPromise) return dbPromise;
      if (!idb || typeof idb.open !== 'function') {
        return Promise.reject(new Error('IndexedDB unavailable'));
      }
      dbPromise = new Promise((resolve, reject) => {
        let request;
        try {
          request = idb.open(dbName, dbVersion);
        } catch (error) {
          reject(error);
          return;
        }
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName, { keyPath: 'id' });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('IndexedDB open failed'));
      });
      // Keep a failed open retryable without producing an unhandled rejection.
      dbPromise.catch(() => {
        dbPromise = null;
      });
      return dbPromise;
    }

    async function initDb() {
      try {
        await openDb();
        dbFailed = false;
        return true;
      } catch {
        dbFailed = true;
        return false;
      }
    }

    function tx(mode, fn) {
      return openDb().then((db) => new Promise((resolve, reject) => {
        let result;
        try {
          const store = db.transaction(storeName, mode).objectStore(storeName);
          result = fn(store);
        } catch (error) {
          reject(error);
          return;
        }
        if (result && typeof result.then === 'function') {
          result.then(resolve, reject);
        } else if (result && result.onsuccess !== undefined) {
          result.onsuccess = () => resolve(result.result);
          result.onerror = () => reject(result.error || new Error('IndexedDB request failed'));
        } else {
          resolve(result);
        }
      }));
    }

    function localList() {
      const games = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key || !key.startsWith(gameKeyPrefix)) continue;
        try {
          const parsed = JSON.parse(storage.getItem(key));
          if (parsed) games.push(parsed);
        } catch {
          /* skip a corrupt localStorage record */
        }
      }
      return games;
    }

    function localGet(id) {
      const raw = storage.getItem(gameKeyPrefix + id);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    }

    function localPut(game) {
      storage.setItem(gameKeyPrefix + game.id, JSON.stringify(game));
      return game.id;
    }

    function localRemove(id) {
      storage.removeItem(gameKeyPrefix + id);
    }

    async function listIdb() {
      if (dbFailed) return localList();
      try {
        const rows = await tx('readonly', (store) => store.getAll());
        return (rows || []).filter(Boolean);
      } catch {
        dbFailed = true;
        return localList();
      }
    }

    async function getRecord(id) {
      if (dbFailed) return localGet(id);
      try {
        const row = await tx('readonly', (store) => store.get(id));
        return row || null;
      } catch {
        dbFailed = true;
        return localGet(id);
      }
    }

    async function putRecord(game) {
      if (dbFailed) return localPut(game);
      await tx('readwrite', (store) => store.put(game));
      return game.id;
    }

    async function removeRecord(id) {
      if (dbFailed) {
        localRemove(id);
        return;
      }
      await tx('readwrite', (store) => store.delete(id));
    }

    /* -------------------------------------------------------------- */
    /* File-backed mode                                               */
    /* -------------------------------------------------------------- */

    function chooseMigrationFile(id, candidates) {
      if (!candidates.length) return null;
      let chosen = candidates.find((item) => item.path === id) ||
        candidates.find((item) => item.path === `${id}.json`);
      if (!chosen) {
        chosen = candidates
          .slice()
          .sort((a, b) => compareUpdated(b.game?.updatedAt, a.game?.updatedAt))[0];
      }
      if (candidates.length > 1) {
        addNote(`存档 ${id} 在多个存档中重复，首次迁移使用 ${chosen.path}。`);
      }
      return chosen;
    }

    function readFileItems(items) {
      const entries = [];
      for (const item of items || []) {
        if (!item || typeof item.path !== 'string') continue;
        try {
          entries.push({ path: item.path, game: normalizeGame(item.game) });
        } catch {
          /* skip an unreadable file entry */
        }
      }
      return entries;
    }

    function chooseIndexedEntry(id, entries) {
      const top = entries.find((entry) => entry.path === id) ||
        entries.find((entry) => entry.path === `${id}.json`);
      if (top) return top;
      return entries
        .slice()
        .sort((a, b) => compareUpdated(b.game?.updatedAt, a.game?.updatedAt))[0];
    }

    // The id -> path index lets `get(id)` find a nested file (imports/foo.json)
    // without guessing a top-level path. It also records the newest file per id so
    // recovery entries are only shown when they actually carry newer progress.
    function indexFileMeta(meta) {
      const entries = readFileItems(meta?.items);
      const byId = new Map();
      for (const entry of entries) {
        const id = entry.game?.id;
        if (!id) continue;
        if (!byId.has(id)) byId.set(id, []);
        byId.get(id).push(entry);
      }
      fileIndex = new Map();
      fileNewest = new Map();
      filePathSet = new Set(entries.map((entry) => entry.path));
      for (const [id, list] of byId) {
        fileIndex.set(id, chooseIndexedEntry(id, list));
        fileNewest.set(
          id,
          list.reduce((best, entry) => (isNewer(entry.game?.updatedAt, best.game?.updatedAt) ? entry : best))
        );
      }
      fileIndexed = true;
      return { entries, byId };
    }

    async function ensureFileIndex() {
      if (fileIndexed) return;
      const meta = await getFiles().list();
      for (const warning of Array.isArray(meta.warnings) ? meta.warnings : []) addNote(warning);
      if (meta.truncated) addNote('本地存档过多，只列出了前一部分。');
      indexFileMeta(meta);
    }

    async function migrate(meta) {
      const files = getFiles();
      const byId = new Map();
      for (const item of meta.items || []) {
        if (!item || typeof item.path !== 'string') continue;
        let game;
        try {
          game = normalizeGame(item.game);
        } catch {
          continue;
        }
        if (!game.id) continue;
        if (!byId.has(game.id)) byId.set(game.id, []);
        byId.get(game.id).push({ path: item.path, game });
      }

      const legacy = await listIdb();
      for (const raw of legacy) {
        if (!isPlainObject(raw) || !raw.id) continue;
        const candidates = byId.get(raw.id) || [];
        const chosen = chooseMigrationFile(raw.id, candidates);
        if (chosen) {
          if (isNewer(raw.updatedAt, chosen.game?.updatedAt)) {
            await files.put(chosen.path, migrationCopy(raw));
          }
        } else {
          const written = await files.put(String(raw.id), migrationCopy(raw));
          const filePath = written?.path || String(raw.id);
          byId.set(raw.id, [{ path: filePath, game: raw }]);
        }
      }

      const result = await files.init();
      if (result && result.ok === false) throw new Error('save marker was not created');
    }

    async function mergeFileMeta(meta) {
      for (const warning of Array.isArray(meta.warnings) ? meta.warnings : []) addNote(warning);
      if (meta.truncated) addNote('本地存档过多，只列出了前一部分。');

      const { entries } = indexFileMeta(meta);
      const games = entries.map((entry) => stampFile(entry.path, entry.game));

      // Recovery entries: games that exist only in IndexedDB (a fallback save
      // from a crashed server, or a pre-migration browser save) must stay
      // visible after restart so the player can save them back to a file. If a
      // file shares the id but the browser copy is newer, list both: hiding the
      // newer copy would silently lose progress from a crashed fallback save.
      for (const raw of await listIdb()) {
        let game;
        try {
          game = stampIndexedDb(raw);
        } catch {
          continue;
        }
        if (!game.id) continue;
        const newestFile = fileNewest.get(game.id);
        if (newestFile && !isNewer(game.updatedAt, newestFile.game?.updatedAt)) continue;
        games.push(game);
      }
      return games;
    }

    async function listFiles() {
      return mergeFileMeta(await getFiles().list());
    }

    async function listFallback() {
      const rows = await listIdb();
      const games = [];
      for (const raw of rows) {
        try {
          games.push(stampIndexedDb(raw));
        } catch {
          /* skip a corrupt record */
        }
      }
      return games;
    }

    async function resolveFallbackId(key) {
      const recoveryId = recoveryIdFromKey(key);
      if (recoveryId) return recoveryId;
      if (!isPathKey(key)) return String(key);
      const id = idFromPath(key);
      if (await getRecord(id)) return id;
      for (const raw of await listIdb()) {
        if ((raw?.meta?.savePath === key || raw?.meta?.recoveryPath === key) && raw.id) return raw.id;
      }
      for (const [entryId, entry] of fileIndex) {
        if (entry.path === key) return entryId;
      }
      return id;
    }

    async function getFallback(key) {
      const id = await resolveFallbackId(key);
      const raw = await getRecord(id);
      return raw ? stampIndexedDb(raw) : null;
    }

    // Only the stored record is marked: the live game must keep meta.savePath
    // so a recovered session writes back to imports/foo.json instead of forking
    // to foo.json.
    async function writeFallback(game) {
      const record = clone(game);
      record.meta = {
        ...(isPlainObject(record.meta) ? record.meta : {}),
        source: 'indexeddb'
      };
      await putRecord(record);
    }

    /* -------------------------------------------------------------- */
    /* Public API                                                     */
    /* -------------------------------------------------------------- */

    async function init() {
      fileMode = serverMode();
      notes = [];
      fileIndex = new Map();
      fileNewest = new Map();
      filePathSet = new Set();
      fileIndexed = false;
      lastWarnings = [];
      exitFallback();

      if (!fileMode) {
        await initDb();
        return info();
      }

      // IndexedDB stays available in file mode for migration and recovery.
      await initDb();

      let meta;
      try {
        meta = await getFiles().list();
      } catch (error) {
        if (!isFallbackError(error)) throw error;
        enterFallback(error);
        return info();
      }

      for (const warning of Array.isArray(meta.warnings) ? meta.warnings : []) addNote(warning);
      if (meta.truncated) addNote('本地存档过多，只列出了前一部分。');
      indexFileMeta(meta);

      if (meta.truncated && !meta.initialized) {
        addNote('本地存档过多，已跳过首次迁移；请先整理 saves/ 后重启。');
        return info();
      }

      if (!meta.initialized) {
        try {
          await migrate(meta);
          // Migration may have created new files; resolve ids lazily on the
          // next get()/list() instead of trusting the pre-migration index.
          fileIndexed = false;
        } catch (error) {
          if (isFallbackError(error)) enterFallback(error);
          else addNote(`首次迁移失败：${error?.message || error}`);
          return info();
        }
      }

      return info();
    }

    async function list() {
      if (!fileMode) {
        if (dbFailed) return localList();
        try {
          const rows = await tx('readonly', (store) => store.getAll());
          return (rows || []).filter(Boolean);
        } catch {
          dbFailed = true;
          return localList();
        }
      }

      if (fileFallback) {
        // A successful list is the explicit "refresh local saves" retry: the
        // file API is reachable again, so switch back to files. Fallback-only
        // changes stay as IndexedDB recovery entries until the user saves them.
        try {
          const games = await listFiles();
          exitFallback();
          return games;
        } catch (error) {
          if (!isFallbackError(error)) throw error;
          enterFallback(error);
          return listFallback();
        }
      }

      try {
        return await listFiles();
      } catch (error) {
        if (!isFallbackError(error)) throw error;
        enterFallback(error);
        return listFallback();
      }
    }

    async function get(key) {
      if (!key) return null;
      if (!fileMode) {
        if (dbFailed) {
          const raw = localGet(String(key));
          return raw ? normalizeGame(raw) : null;
        }
        try {
          const row = await getRecord(String(key));
          return row ? normalizeGame(row) : null;
        } catch (error) {
          if (!isFallbackError(error)) throw error;
          dbFailed = true;
          const raw = localGet(String(key));
          return raw ? normalizeGame(raw) : null;
        }
      }

      if (fileFallback) return getFallback(key);

      if (isRecoveryKey(key)) {
        const raw = await getRecord(recoveryIdFromKey(key)).catch(() => null);
        return raw ? stampIndexedDb(raw) : null;
      }

      if (isPathKey(key)) {
        try {
          const found = await getFiles().get(key);
          noteFileWarnings(found);
          return stampFile(found.path || key, found.game);
        } catch (error) {
          if (errorStatus(error) === 404) return null;
          if (!isFallbackError(error)) throw error;
          enterFallback(error);
          return getFallback(key);
        }
      }

      const id = String(key);
      try {
        await ensureFileIndex();
      } catch (error) {
        if (!isFallbackError(error)) throw error;
        enterFallback(error);
        return getFallback(id);
      }

      // A file is canonical: never return a stale IndexedDB row over a file
      // that shares the id. Nested paths come from the id -> path index.
      const indexed = fileIndex.get(id);
      if (indexed) {
        try {
          const found = await getFiles().get(indexed.path);
          noteFileWarnings(found);
          return stampFile(found.path || indexed.path, found.game);
        } catch (error) {
          if (errorStatus(error) === 404) {
            fileIndex.delete(id);
          } else if (isFallbackError(error)) {
            enterFallback(error);
            return getFallback(id);
          } else {
            throw error;
          }
        }
      }

      // Compatibility with a bare id: try the package directory first, then a
      // legacy `<id>.json` file.
      for (const candidate of [id, `${id}.json`]) {
        try {
          const found = await getFiles().get(candidate);
          noteFileWarnings(found);
          return stampFile(found.path || candidate, found.game);
        } catch (error) {
          if (errorStatus(error) !== 404) {
            if (!isFallbackError(error)) throw error;
            enterFallback(error);
            return getFallback(id);
          }
        }
      }

      const row = await getRecord(id).catch(() => null);
      return row ? stampIndexedDb(row) : null;
    }

    async function put(game, putOptions) {
      if (!isPlainObject(game)) throw new Error('save data must be a JSON object');
      const putOpts = putOptions || {};
      const reason = putOpts.reason || 'manual';
      const liveMeta = isPlainObject(game.meta) ? game.meta : {};
      // An IndexedDB-only recovery entry has savePath='' on purpose: saving it
      // must create a new top-level `<id>/` package instead of overwriting the
      // original file (which may have changed externally). The live game from
      // a fallback write keeps meta.savePath, so that flow still writes back.
      const requested = putOpts.path || liveMeta.savePath || '';
      const filePath = requested || String(game.id);
      const wasRecovery = liveMeta.source === 'indexeddb' || !!liveMeta.recoveryKey || !!liveMeta.recoveryPath;
      const eventPath = fileMode ? (fileFallback ? '' : filePath) : requested;
      emit({ type: 'saving', reason, path: eventPath, storage: storageName() });

      try {
        if (!fileMode) {
          const key = await putRecord(game);
          emit({ type: 'saved', reason, path: eventPath, storage: storageName() });
          return key;
        }

        if (fileFallback) {
          await writeFallback(game);
          emit({ type: 'saved', reason, path: '', storage: STORAGE_FALLBACK });
          return '';
        }

        let written;
        try {
          written = await getFiles().put(filePath, fileWriteCopy(game));
        } catch (error) {
          if (!isFallbackError(error)) throw error;
          enterFallback(error);
          await writeFallback(game);
          emit({ type: 'saved', reason, path: '', storage: STORAGE_FALLBACK });
          return '';
        }
        const savedPath = typeof written?.path === 'string' && written.path ? written.path : filePath;
        for (const warning of Array.isArray(written?.warnings) ? written.warnings : []) {
          const text = warning && typeof warning === 'object'
            ? [warning.path, warning.error].filter(Boolean).join(': ')
            : String(warning || '');
          addNote(text);
        }

        const nextMeta = {
          ...(isPlainObject(game.meta) ? game.meta : {}),
          savePath: savedPath
        };
        if (nextMeta.source === 'indexeddb') delete nextMeta.source;
        delete nextMeta.recoveryKey;
        delete nextMeta.recoveryPath;
        game.meta = nextMeta;

        if (fileIndexed) {
          filePathSet.delete(filePath);
          filePathSet.add(savedPath);
          fileIndex.set(game.id, { path: savedPath, game });
          const newest = fileNewest.get(game.id);
          if (!newest || isNewer(game.updatedAt, newest.game?.updatedAt)) {
            fileNewest.set(game.id, { path: savedPath, game });
          }
        }

        // A recovery entry has now landed in a file; remove the browser copy
        // so it cannot be listed or resurrected as a stale duplicate.
        if (wasRecovery) {
          try {
            await removeRecord(game.id);
          } catch {
            addNote(`已写入 ${savedPath}，但浏览器恢复副本未能删除。`);
          }
        }

        emit({ type: 'saved', reason, path: savedPath, storage: STORAGE_FILES });
        return savedPath;
      } catch (error) {
        emit({ type: 'error', reason, path: eventPath, storage: storageName(), error });
        throw error;
      }
    }

    async function fileMetaForPath(filePath) {
      for (const entry of fileIndex.values()) {
        if (entry.path === filePath) {
          return { id: entry.game?.id || idFromPath(filePath), game: entry.game || null };
        }
      }
      try {
        const found = await getFiles().get(filePath);
        if (found?.game) return { id: found.game.id || idFromPath(filePath), game: found.game };
      } catch {
        /* fall back to the filename stem */
      }
      return { id: idFromPath(filePath), game: null };
    }

    async function removeFilePath(filePath, reason) {
      const meta = await fileMetaForPath(filePath);
      const id = meta.id;
      const result = await getFiles().remove(filePath);
      const removed = result?.removed !== false;
      // Deleting a file must also delete an older fallback record with the same
      // id, or list() would resurrect the deleted save. A newer browser copy is
      // a separate recovery entry: keep it so deleting the old file cannot
      // silently destroy newer progress.
      if (removed) {
        const row = await getRecord(id).catch(() => null);
        const keepRecovery = !!row && isNewer(row.updatedAt, meta.game?.updatedAt);
        if (keepRecovery) {
          addNote(`已删除 ${filePath}；较新的浏览器恢复副本已保留。`);
        } else {
          try {
            await removeRecord(id);
          } catch {
            addNote(`已删除 ${filePath}，但浏览器恢复副本未能删除。`);
          }
        }
        if (fileIndex.get(id)?.path === filePath) fileIndex.delete(id);
        if (fileNewest.get(id)?.path === filePath) fileNewest.delete(id);
        filePathSet.delete(filePath);
      }
      emit({ type: 'saved', reason, path: filePath, storage: STORAGE_FILES });
      return { removed };
    }

    async function remove(key, removeOptions) {
      const removeOpts = removeOptions || {};
      const reason = removeOpts.reason || 'manual';
      emit({ type: 'saving', reason, path: String(key || ''), storage: storageName() });

      try {
        if (!fileMode) {
          await removeRecord(String(key));
          emit({ type: 'saved', reason, path: String(key || ''), storage: storageName() });
          return { removed: true };
        }

        const recoveryId = recoveryIdFromKey(key);
        if (recoveryId) {
          await removeRecord(recoveryId);
          emit({ type: 'saved', reason, path: String(key), storage: STORAGE_FILES });
          return { removed: true };
        }

        // A delete is not a save: falling back to IndexedDB cannot remove the
        // file on disk. Refuse instead of reporting success for an operation
        // that only removed a browser copy.
        if (fileFallback) {
          const offline = new Error('本地存档服务不可用，不能删除存档目录；请恢复后重试。');
          offline.status = 503;
          throw offline;
        }

        if (isPathKey(key)) {
          try {
            return await removeFilePath(key, reason);
          } catch (error) {
            if (!isFallbackError(error)) throw error;
            const offline = new Error('本地存档服务不可用，不能删除存档目录；请恢复后重试。');
            offline.status = error.status || 0;
            offline.cause = error;
            throw offline;
          }
        }

        const id = String(key);
        try {
          await ensureFileIndex();
        } catch (error) {
          if (!isFallbackError(error)) throw error;
          const offline = new Error('本地存档服务不可用，不能删除存档目录；请恢复后重试。');
          offline.status = error.status || 0;
          offline.cause = error;
          throw offline;
        }

        // A bare id must resolve to its file when one exists; deleting only the
        // IndexedDB copy would leave the file behind.
        const indexed = fileIndex.get(id);
        if (indexed) return await removeFilePath(indexed.path, reason);

        const row = await getRecord(id).catch(() => null);
        if (row) {
          await removeRecord(id);
          emit({ type: 'saved', reason, path: String(key), storage: STORAGE_FILES });
          return { removed: true };
        }

        const missing = new Error(`save not found: ${id}`);
        missing.status = 404;
        throw missing;
      } catch (error) {
        emit({ type: 'error', reason, path: String(key || ''), storage: storageName(), error });
        throw error;
      }
    }

    function getActive() {
      return storage.getItem(activeKey) || '';
    }

    function setActive(key) {
      if (key) storage.setItem(activeKey, String(key));
      else storage.removeItem(activeKey);
    }

    return { init, list, get, put, remove, getActive, setActive, subscribe, info };
  }

  DnD.createSaveStore = createSaveStore;

  // Automatic-save extension point. v1 only uses the app's 450ms debounce;
  // future settings can replace this object without touching the store.
  DnD.defaultSavePolicy = {
    mode: 'debounced',
    debounceMs: 450,
    intervalMs: 0,
    snapshotEvery: 0,
    maxSnapshots: 0
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
