// Slice: library storage state machine (browser IndexedDB/localStorage + files). Part of the concatenated core bundle; shared IIFE scope.
  function createLibraryEngine(config) {
    const cfg = config || {};
    const kind = cfg.kind;
    const fileRoot = cfg.fileRoot || '';
    const label = cfg.label || '库';
    const normalize = typeof cfg.normalize === 'function' ? cfg.normalize : (raw) => raw;
    const getMode = typeof cfg.getMode === 'function' ? cfg.getMode : () => '';
    const getFileLibrary = typeof cfg.getFileLibrary === 'function' ? cfg.getFileLibrary : () => null;
    const store = cfg.store || {};

    const library = DnD.createLibraryStore({
      dbName: store.dbName,
      dbVersion: store.dbVersion,
      storeName: store.storeName,
      lsKey: store.lsKey,
      lsFormat: store.lsFormat,
      lsField: store.lsField,
      version: store.version,
      label
    });

    const state = {
      initialized: false,
      storage: 'none',
      warning: '',
      user: [],
      fileMode: false,
      readOnly: false,
      fileRoot: '',
      fileBackend: null,
      warnings: [],
      truncated: false
    };

    async function readUser() {
      return (await library.readAll()).map(normalize);
    }

    async function writeUser(list) {
      const clean = list.map((item) => ({ ...normalize(item), updatedAt: DnD.nowIso() }));
      await library.writeAll(clean);
      state.storage = library.isFallback() ? 'localStorage' : 'indexedDB';
      const warning = library.warning();
      if (warning) state.warning = warning;
      return true;
    }

    function fileLibrary() {
      if (getMode() !== 'server') return null;
      const files = getFileLibrary();
      if (!files) return null;
      return files.create(kind);
    }

    // Only `updatedAt` counts; a missing/invalid stamp is 0 so an existing file
    // always wins over an untimestamped legacy record.
    function stamp(item) {
      return Date.parse(item?.updatedAt || '') || 0;
    }

    function addWarning(file, error) {
      if (!state.warnings.some((w) => w && w.file === file && w.error === error)) {
        state.warnings.push({ file, error });
      }
    }

    // Filename stem is the canonical id; the wrapper's inner id may be stale
    // after an external rename.
    function normalizeFileItems(items) {
      const out = [];
      for (const entry of Array.isArray(items) ? items : []) {
        if (!entry || typeof entry.id !== 'string' || !entry.id) continue;
        const inner = entry.item && typeof entry.item === 'object' ? entry.item : null;
        if (inner && typeof inner.id === 'string' && inner.id !== entry.id) {
          addWarning(`${entry.id}.json`, 'internal id differs from filename');
        }
        const item = inner ? { ...inner, id: entry.id } : { id: entry.id };
        out.push(normalize(item));
      }
      return out;
    }

    function fileUnavailable(e) {
      state.user = [];
      state.storage = 'files (unavailable)';
      state.fileMode = true;
      state.readOnly = true;
      state.warning = `本地文件库不可用，库暂时只读：${e?.message || e}；修复后点“刷新文件库”`;
      state.warnings = [];
      state.truncated = false;
    }

    // Loads files; on the first run (no `.initialized` marker) it also merges
    // the legacy IndexedDB library in. Reused by init() and reload() so a failed
    // migration is retried instead of being masked by a bare re-list.
    async function loadFileLibrary() {
      const backend = state.fileBackend;
      let meta;
      try {
        meta = await backend.list();
      } catch (e) {
        fileUnavailable(e);
        return false;
      }
      state.warnings = Array.isArray(meta.warnings) ? meta.warnings.slice() : [];
      state.truncated = !!meta.truncated;

      // A truncated list means some files were not returned; migrating now could
      // overwrite files we never saw, so stay read-only until the library is split.
      if (!meta.initialized && state.truncated) {
        fileUnavailable(new Error('文件库超过 500 项，列表已截断，无法安全迁移；请先拆分或归档 library/'));
        return false;
      }

      const files = new Map();
      for (const entry of Array.isArray(meta.items) ? meta.items : []) {
        if (!entry || typeof entry.id !== 'string' || !entry.id) continue;
        files.set(entry.id, entry.item);
      }

      if (!meta.initialized) {
        let legacyRaw;
        try {
          // Compare the raw legacy `updatedAt`; normalize() would fill a missing
          // timestamp with now and make an untimestamped record look newest.
          legacyRaw = await library.readAll();
        } catch (e) {
          fileUnavailable(e);
          return false;
        }
        try {
          for (const raw of legacyRaw) {
            const local = normalize(raw);
            const id = local.id;
            if (!id) continue;
            // A hand-authored file without a usable timestamp is authoritative.
            // Only replace it when both stamps are valid and local is newer.
            const fileStamp = stamp(files.get(id));
            const localStamp = stamp(raw);
            if (files.has(id) && !(localStamp > 0 && fileStamp > 0 && localStamp > fileStamp)) continue;
            await backend.put(local);
            files.set(id, local);
          }
          // Only a completed migration creates the marker; a failure above
          // leaves it absent so the next reload retries idempotently.
          await backend.init();
        } catch (e) {
          fileUnavailable(e);
          return false;
        }
      }

      const merged = [...files].map(([id, item]) => ({ id, item }));
      let items = merged;
      if (!meta.initialized) {
        try {
          const after = await backend.list();
          state.warnings = Array.isArray(after.warnings) ? after.warnings.slice() : state.warnings;
          state.truncated = !!after.truncated;
          items = Array.isArray(after.items) ? after.items : merged;
        } catch {
          // The migration already committed; fall back to the merged view and
          // let the next reload refresh from disk.
        }
      }

      state.user = normalizeFileItems(items);
      state.storage = 'files';
      state.fileMode = true;
      state.readOnly = false;
      state.warning = '';
      return true;
    }

    function requireWritable() {
      if (state.readOnly) {
        throw new Error('本地文件库不可用，库暂时只读；请修复后点“刷新文件库”再试。');
      }
    }

    function info() {
      return {
        initialized: state.initialized,
        storage: state.storage,
        warning: state.warning,
        count: state.user.length,
        fileMode: state.fileMode,
        readOnly: state.readOnly,
        fileRoot: state.fileRoot,
        warnings: state.warnings.slice(),
        truncated: state.truncated
      };
    }

    async function init() {
      if (state.initialized) return info();
      const backend = fileLibrary();
      if (backend) {
        state.fileBackend = backend;
        state.fileRoot = fileRoot;
        state.fileMode = true;
        await loadFileLibrary();
      } else {
        try {
          state.user = await readUser();
          state.storage = library.isFallback() ? 'localStorage' : 'indexedDB';
          const warning = library.warning();
          if (warning) state.warning = warning;
        } catch (e) {
          state.user = library.readLocal().map(normalize);
          state.storage = 'localStorage';
          state.warning = `读取${label}失败：${e?.message || e}`;
        }
      }
      state.initialized = true;
      return info();
    }

    async function reload() {
      if (!state.initialized) return init();
      if (state.fileBackend) {
        // Full load/migration path: retries a missing marker and clears readOnly
        // only after a successful read.
        await loadFileLibrary();
      } else {
        try {
          state.user = await readUser();
          state.storage = library.isFallback() ? 'localStorage' : 'indexedDB';
          state.warning = library.warning() || '';
        } catch (e) {
          state.user = library.readLocal().map(normalize);
          state.storage = 'localStorage';
          state.warning = `读取${label}失败：${e?.message || e}`;
        }
      }
      return info();
    }

    return {
      state,
      init,
      reload,
      info,
      readUser,
      writeUser,
      requireWritable,
      normalizeFileItems
    };
  }
