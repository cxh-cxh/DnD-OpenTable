/*
 * DnD Open Table — browser adapter for the local file-backed save store.
 * MIT License. No dependencies.
 *
 * Only meaningful in server mode (served by server.mjs): the adapter talks to
 * `/api/saves`. Browser mode keeps using IndexedDB; this file never decides
 * which storage to use, it only provides the HTTP transport.
 *
 *   const saves = DnD.SaveFiles.create();
 *   await saves.list();
 *   await saves.put('imports/reptile.json', game);
 *
 * A save is identified by its path relative to the `saves/` root, so the path
 * is percent-encoded exactly once as the `path` query parameter. Every method
 * returns the parsed JSON response. Failures throw an Error with `.status`
 * (0 for network failures / timeouts) and the server's `error` text.
 */
(function (global) {
  'use strict';

  const DnD = global.DnD || (global.DnD = {});
  const isPlainObject = DnD.isPlainObject;

  const PREFIX = '/api/saves';
  const ITEM = `${PREFIX}/item`;
  const DEFAULT_TIMEOUT_MS = 20000;
  const client = DnD.createJsonClient({ label: 'save', makeError: saveError });
  const MAX_PATH_LENGTH = 512;
  const JSON_EXT = '.json';
  const CONTROL_RE = /[\u0000-\u001f\u007f]/;
  const DEVICE_NAMES = new Set([
    'con', 'prn', 'aux', 'nul',
    'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
    'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9'
  ]);

  function saveError(message, status) {
    const error = new Error(message);
    error.status = status;
    return error;
  }

  /**
   * Mirrors the server's path rules so obviously bad paths fail before a
   * request. The server still validates; this is a fast, actionable guard.
   */
  function requirePath(value) {
    if (typeof value !== 'string' || !value || !value.trim()) {
      throw saveError('save path is required', 400);
    }
    if (value.length > MAX_PATH_LENGTH) {
      throw saveError('save path is too long', 400);
    }
    if (CONTROL_RE.test(value)) {
      throw saveError('save path contains control characters', 400);
    }
    if (value.includes('\\') || value.includes(':')) {
      throw saveError('save path must be a relative path', 400);
    }
    if (value.startsWith('/')) {
      throw saveError('save path must be a relative path', 400);
    }

    const segments = value.split('/');
    for (const segment of segments) {
      if (!segment || segment === '.' || segment === '..') {
        throw saveError('save path has an invalid segment', 400);
      }
      if (segment.startsWith('.')) {
        throw saveError('save path must not reference hidden files', 400);
      }
      if (segment.toLowerCase() === 'backups') {
        throw saveError('save path must not reference backups', 400);
      }
      // Windows drops trailing dots/spaces, which would let two spellings alias.
      if (segment.endsWith('.') || segment.endsWith(' ')) {
        throw saveError('save path has an invalid segment', 400);
      }
      const stem = segment.split('.')[0].toLowerCase();
      if (DEVICE_NAMES.has(stem)) {
        throw saveError('save path has a reserved device name', 400);
      }
    }

    const file = segments[segments.length - 1];
    if (!file.endsWith(JSON_EXT) || file.length <= JSON_EXT.length) {
      throw saveError('save path must end with .json', 400);
    }
    if (file.includes('.tmp-') || file.endsWith('.tmp')) {
      throw saveError('save path must not be a temporary file', 400);
    }
    return value;
  }

  function itemUrl(path) {
    return `${ITEM}?path=${encodeURIComponent(requirePath(path))}`;
  }

  function create(options) {
    const requested = Number(options?.timeoutMs);
    const timeoutMs = Number.isFinite(requested) && requested > 0 ? requested : DEFAULT_TIMEOUT_MS;

    return {
      list() {
        return client.request('GET', PREFIX, undefined, timeoutMs);
      },
      get(path) {
        return client.request('GET', itemUrl(path), undefined, timeoutMs);
      },
      put(path, game) {
        const url = itemUrl(path);
        if (!isPlainObject(game)) {
          throw saveError('save data must be a JSON object', 400);
        }
        if (typeof DnD.exportLocalSave !== 'function') {
          throw saveError('save serializer is not available', 0);
        }
        return client.request('PUT', url, DnD.exportLocalSave(game), timeoutMs);
      },
      remove(path) {
        return client.request('DELETE', itemUrl(path), {}, timeoutMs);
      },
      init() {
        return client.request('POST', `${PREFIX}/init`, {}, timeoutMs);
      }
    };
  }

  DnD.SaveFiles = { create };
})(typeof globalThis !== 'undefined' ? globalThis : this);
