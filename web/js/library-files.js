/*
 * DnD Open Table — browser adapter for the local file-backed library.
 * MIT License. No dependencies.
 *
 * Only meaningful in server mode (served by server.mjs): the adapter talks to
 * `/api/library/:kind`. Browser mode keeps using IndexedDB; this file never
 * decides which storage to use, it only provides the HTTP transport.
 *
 *   DnD.FileLibrary.create('characters').put(character)
 *   DnD.FileLibrary.create('scenarios').list()
 *
 * Every method returns the parsed JSON response. Failures throw an Error with
 * `.status` (0 for network failures) and the server's `error` text.
 */
(function (global) {
  'use strict';

  const DnD = global.DnD || (global.DnD = {});

  const KINDS = Object.freeze(['characters', 'scenarios']);
  const PREFIX = '/api/library';
  const DEFAULT_TIMEOUT_MS = 20000;
  const client = DnD.createJsonClient({
    label: 'library',
    makeError: libraryError,
    alwaysJsonContentType: true
  });

  // Transfer envelopes wrap the item for PUT; the store keeps only the inner item.
  const WRAPPERS = Object.freeze({
    characters: Object.freeze({ format: 'dnd-open-character', version: 1, key: 'character' }),
    scenarios: Object.freeze({ format: 'dnd-open-scenario', version: 1, key: 'scenario' })
  });

  function libraryError(message, status) {
    const error = new Error(message);
    error.status = status;
    return error;
  }

  function requireId(id) {
    if (typeof id !== 'string' || !id.trim()) {
      throw libraryError('library item id is required', 400);
    }
    if (id === 'init') {
      throw libraryError('library item id is reserved: init', 400);
    }
    if (id === '.' || id === '..') {
      throw libraryError(`library item id is invalid: ${id}`, 400);
    }
    return id;
  }

  function encodeId(id) {
    return encodeURIComponent(requireId(id));
  }

  function create(kind, options) {
    if (!KINDS.includes(kind)) {
      throw libraryError(`unknown library kind: ${kind}`, 400);
    }
    const base = `${PREFIX}/${kind}`;
    const wrapper = WRAPPERS[kind];
    const requested = Number(options?.timeoutMs);
    const timeoutMs = Number.isFinite(requested) && requested > 0 ? requested : DEFAULT_TIMEOUT_MS;

    return {
      kind,
      list() {
        return client.request('GET', base, undefined, timeoutMs);
      },
      get(id) {
        return client.request('GET', `${base}/${encodeId(id)}`, undefined, timeoutMs);
      },
      put(item) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          throw libraryError('library item must be a JSON object', 400);
        }
        const id = encodeId(item.id);
        return client.request('PUT', `${base}/${id}`, {
          format: wrapper.format,
          version: wrapper.version,
          [wrapper.key]: item
        }, timeoutMs);
      },
      remove(id) {
        return client.request('DELETE', `${base}/${encodeId(id)}`, undefined, timeoutMs);
      },
      init() {
        return client.request('POST', `${base}/init`, undefined, timeoutMs);
      }
    };
  }

  DnD.FileLibrary = { create, KINDS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
