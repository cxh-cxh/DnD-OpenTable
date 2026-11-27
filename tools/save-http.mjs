/**
 * tools/save-http.mjs — HTTP adapter for the file-backed save store.
 *
 *   handleSaves(req, res, { root }) -> Promise<boolean>
 *
 * Returns false for anything outside `/api/saves`, so server.mjs can keep
 * routing. The caller is responsible for the loopback + same-origin guard;
 * this module only validates paths, bodies and maps store errors to statuses.
 *
 * Routes:
 *   GET    /api/saves                    list every save
 *   GET    /api/saves/item?path=<rel>    read one save (404 when missing)
 *   PUT    /api/saves/item?path=<rel>    write one save (never creates the marker)
 *   DELETE /api/saves/item?path=<rel>    delete one save (removed:false when missing)
 *   POST   /api/saves/init               create the `.initialized` marker
 *
 * The save path is a query parameter because it may contain `/`. A malformed
 * percent escape is rejected instead of being passed through to the store.
 */

import {
  LibraryError,
  MAX_SAVE_BODY,
  listSaves,
  readSave,
  writeSave,
  deleteSave,
  initSaves
} from './save-store.mjs';

export { MAX_SAVE_BODY };

const PREFIX = '/api/saves';
const JSON_TYPE = 'application/json; charset=utf-8';
const MAX_MB = Math.round(MAX_SAVE_BODY / (1024 * 1024));
const ALLOWED_STATUS = new Set([400, 404, 405, 413, 415, 422]);
const MALFORMED_ESCAPE_RE = /%(?![0-9a-fA-F]{2})/;

/**
 * The save API writes to disk, so it never follows DND_ALLOW_REMOTE.
 * Pure and exported so server.mjs and the tests use one predicate.
 */
export function isSaveLoopback(req) {
  const addr = req?.socket?.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function requireJsonType(req) {
  const type = String(req.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') {
    throw new LibraryError('content-type must be application/json', 415);
  }
}

function sendJson(res, status, payload) {
  if (res.headersSent) return;
  res.writeHead(status, {
    'content-type': JSON_TYPE,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  res.end(JSON.stringify(payload));
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

/**
 * Reads `path` from the raw query string. `URLSearchParams` alone silently
 * keeps malformed escapes such as `%zz`, so the raw pair is checked first.
 */
function savePathFromQuery(url) {
  const raw = url.search.startsWith('?') ? url.search.slice(1) : '';
  const match = /(?:^|&)path=([^&]*)/.exec(raw);
  if (!match) throw new LibraryError('path query is required', 400);

  const encoded = match[1];
  if (MALFORMED_ESCAPE_RE.test(encoded)) {
    throw new LibraryError('invalid percent-encoding in save path', 400);
  }
  let value;
  try {
    value = decodeURIComponent(encoded.replace(/\+/g, ' '));
  } catch {
    throw new LibraryError('invalid percent-encoding in save path', 400);
  }
  if (!value) throw new LibraryError('path query is required', 400);
  return value;
}

/**
 * Reads and parses a JSON request body without buffering past `limit` bytes.
 * Content-length is checked up front; a streaming body is dropped once the
 * limit is crossed and answered with 413 after the stream ends.
 */
function readJsonBody(req, limit) {
  const declared = Number(req.headers?.['content-length']);
  if (Number.isFinite(declared) && declared > limit) {
    return Promise.reject(new LibraryError(`request body exceeds the ${MAX_MB}MB limit`, 413));
  }

  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks = [];

    req.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', reject);
    req.on('end', () => {
      if (tooLarge) {
        reject(new LibraryError(`request body exceeds the ${MAX_MB}MB limit`, 413));
        return;
      }
      const text = Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '');
      if (!text.trim()) {
        reject(new LibraryError('request body is empty', 400));
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new LibraryError('request body is not valid JSON', 400));
      }
    });
  });
}

function errorStatus(err) {
  if (!(err instanceof LibraryError)) return 500;
  if (err.status === 500) return 500;
  return ALLOWED_STATUS.has(err.status) ? err.status : 400;
}

async function route(req, res, root, url) {
  const method = String(req.method || 'GET').toUpperCase();
  // `/api/saves/` is the same as `/api/saves`.
  const rest = url.pathname.slice(PREFIX.length).replace(/\/+$/, '');

  if (!rest) {
    if (method !== 'GET') throw new LibraryError('GET only', 405);
    const result = await listSaves(root);
    // The UI says skipped files are in the server log; log only the relative
    // path, never the absolute saves root.
    for (const warning of result.warnings) {
      console.warn(`saves: skipped ${warning.path}: ${warning.error}`);
    }
    return sendJson(res, 200, result);
  }

  if (rest === '/item') {
    if (method !== 'GET' && method !== 'PUT' && method !== 'DELETE') {
      throw new LibraryError('GET, PUT or DELETE only', 405);
    }
    const rel = savePathFromQuery(url);

    if (method === 'GET') {
      const found = await readSave(root, rel);
      if (!found) throw new LibraryError(`save not found: ${rel}`, 404);
      return sendJson(res, 200, found);
    }
    if (method === 'PUT') {
      requireJsonType(req);
      const data = await readJsonBody(req, MAX_SAVE_BODY);
      const written = await writeSave(root, rel, data);
      for (const warning of written.warnings || []) {
        console.warn(`saves: ${warning.path}: ${warning.error}`);
      }
      const payload = { ok: true, path: written.path };
      if (written.warnings?.length) payload.warnings = written.warnings;
      return sendJson(res, 200, payload);
    }
    requireJsonType(req);
    const deleted = await deleteSave(root, rel);
    return sendJson(res, 200, { ok: true, removed: deleted.removed });
  }

  if (rest === '/init') {
    if (method !== 'POST') throw new LibraryError('POST only', 405);
    requireJsonType(req);
    return sendJson(res, 200, await initSaves(root));
  }

  throw new LibraryError('invalid saves route', 400);
}

/**
 * Handles `/api/saves*`. Returns true when the path was ours (including error
 * responses), false when another route should handle it.
 */
export async function handleSaves(req, res, options = {}) {
  let url;
  try {
    url = new URL(req.url || '/', 'http://localhost');
  } catch {
    return false;
  }
  if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`)) return false;

  try {
    await route(req, res, options.root, url);
  } catch (err) {
    const status = errorStatus(err);
    if (status === 500) {
      // Keep internal paths and filesystem details out of the response.
      console.error(`saves: request failed: ${err?.message || err}`);
      sendError(res, 500, 'save request failed');
    } else {
      sendError(res, status, err.message);
    }
  }
  return true;
}
