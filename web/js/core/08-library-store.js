// Slice: shared IndexedDB/localStorage library store. Part of the concatenated core bundle; shared IIFE scope.
  /**
   * Shared IndexedDB + localStorage library persistence.
   *
   * Both the scenario and character libraries store a full list in one object
   * store and fall back to localStorage when IndexedDB is unavailable. The
   * caller owns normalization and list semantics; this factory only persists.
   */
  function createLibraryStore(options) {
    const opts = options || {};
    const dbName = opts.dbName;
    const dbVersion = opts.dbVersion || 1;
    const storeName = opts.storeName || 'items';
    const lsKey = opts.lsKey;
    const lsFormat = opts.lsFormat || 'dnd-open-library';
    const lsField = opts.lsField || 'items';
    const lsVersion = opts.version || 1;
    const label = opts.label || '资料库';
    let dbPromise = null;
    let fallback = false;
    let warning = '';

    function openDb() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve, reject) => {
        if (!global.indexedDB) return reject(new Error('IndexedDB unavailable'));
        const req = global.indexedDB.open(dbName, dbVersion);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
      });
      return dbPromise;
    }

    function readLocal() {
      try {
        const raw = global.localStorage?.getItem(lsKey);
        const data = raw ? JSON.parse(raw) : null;
        return Array.isArray(data) ? data : (Array.isArray(data?.[lsField]) ? data[lsField] : []);
      } catch {
        return [];
      }
    }

    function writeLocal(list) {
      global.localStorage?.setItem(lsKey, JSON.stringify({
        format: lsFormat,
        version: lsVersion,
        [lsField]: list
      }));
    }

    async function readAll() {
      if (!fallback) {
        try {
          const db = await openDb();
          const rows = await new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readonly');
            const req = tx.objectStore(storeName).getAll();
            req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
            req.onerror = () => reject(req.error);
          });
          return rows;
        } catch {
          fallback = true;
          warning = `IndexedDB 不可用，${label}已退回 localStorage。`;
        }
      }
      return readLocal();
    }

    async function writeAll(list) {
      if (!fallback) {
        try {
          const db = await openDb();
          await new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readwrite');
            const store = tx.objectStore(storeName);
            store.clear();
            for (const item of list) store.put(item);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => reject(tx.error);
          });
          return true;
        } catch {
          fallback = true;
          warning = `IndexedDB 写入失败，${label}已退回 localStorage。`;
        }
      }
      writeLocal(list);
      return true;
    }

    return {
      readAll,
      writeAll,
      readLocal,
      writeLocal,
      isFallback: () => fallback,
      warning: () => warning
    };
  }
