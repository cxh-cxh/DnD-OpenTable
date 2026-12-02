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

  async function parseJson(res) {
    try {
      return await res.json();
    } catch {
      return null;
    }
  }

  async function request(method, path, body, timeoutMs) {
    const fn = typeof global.fetch === 'function' ? global.fetch : null;
    if (!fn) throw libraryError('fetch is not available', 0);

    const options = {
      method,
      headers: {
        accept: 'application/json',
        'content-type': 'application/json'
      }
    };
    if (body !== undefined) options.body = JSON.stringify(body);

    // Bound every library call so a hung server cannot block boot forever.
    const controller = typeof global.AbortController === 'function' ? new global.AbortController() : null;
    let timer = null;
    let timedOut = false;
    if (controller) {
      options.signal = controller.signal;
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
    }

    let res;
    try {
      res = await fn(path, options);
    } catch (cause) {
      if (timedOut) throw libraryError('library request timed out', 0);
      throw libraryError(`library request failed: ${cause && cause.message ? cause.message : cause}`, 0);
    } finally {
      if (timer !== null) clearTimeout(timer);
    }

    const data = await parseJson(res);
    if (!res.ok) {
      const message = data && typeof data.error === 'string' && data.error
        ? data.error
        : `library request failed with HTTP ${res.status}`;
      throw libraryError(message, res.status);
    }
    if (data === null) throw libraryError('library response is not valid JSON', res.status);
    return data;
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
        return request('GET', base, undefined, timeoutMs);
      },
      get(id) {
        return request('GET', `${base}/${encodeId(id)}`, undefined, timeoutMs);
      },
      put(item) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          throw libraryError('library item must be a JSON object', 400);
        }
        const id = encodeId(item.id);
        return request('PUT', `${base}/${id}`, {
          format: wrapper.format,
          version: wrapper.version,
          [wrapper.key]: item
        }, timeoutMs);
      },
      remove(id) {
        return request('DELETE', `${base}/${encodeId(id)}`, undefined, timeoutMs);
      },
      init() {
        return request('POST', `${base}/init`, undefined, timeoutMs);
      }
    };
  }

  DnD.FileLibrary = { create, KINDS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
