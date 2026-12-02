/**
 * tools/library-http.mjs — HTTP adapter for the file-backed library store.
 *
 *   handleLibrary(req, res, { root }) -> Promise<boolean>
 *
 * Returns false for anything outside `/api/library`, so server.mjs can keep
 * routing. The caller is responsible for the loopback + same-origin guard;
 * this module only validates paths, bodies and maps store errors to statuses.
 *
 * Routes:
 *   GET    /api/library/:kind           list one kind
 *   GET    /api/library/:kind/:id       read one item (404 when missing)
 *   PUT    /api/library/:kind/:id       write one item (never creates the marker)
 *   DELETE /api/library/:kind/:id       delete one item (removed:false when missing)
 *   POST   /api/library/:kind/init      create the `.initialized` marker
 */

import {
  KINDS,
  LibraryError,
  safeId,
  listKind,
  readItem,
  writeItem,
  deleteItem,
  initKind
} from './library-store.mjs';

export const MAX_LIBRARY_BODY = 10 * 1024 * 1024;

const PREFIX = '/api/library';
const JSON_TYPE = 'application/json; charset=utf-8';
const ALLOWED_STATUS = new Set([400, 404, 405, 413, 415, 422, 500]);

/**
 * The file library writes to disk, so it never follows DND_ALLOW_REMOTE.
 * Pure and exported so server.mjs and the tests use one predicate.
 */
export function isLibraryLoopback(req) {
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

function decodeSegment(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new LibraryError('invalid percent-encoding in library path', 400);
  }
}

/**
 * Reads and parses a JSON request body without buffering past `limit` bytes.
 * Content-length is checked up front; a streaming body is dropped once the
 * limit is crossed and answered with 413 after the stream ends.
 */
function readJsonBody(req, limit) {
  const declared = Number(req.headers?.['content-length']);
  if (Number.isFinite(declared) && declared > limit) {
    return Promise.reject(new LibraryError('request body exceeds the 10MB limit', 413));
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
        reject(new LibraryError('request body exceeds the 10MB limit', 413));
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
  if (err instanceof LibraryError) {
    return ALLOWED_STATUS.has(err.status) ? err.status : 400;
  }
  return 500;
}

async function route(req, res, root, pathname) {
  const segments = pathname.slice(PREFIX.length).split('/').filter(Boolean).map(decodeSegment);
  const method = String(req.method || 'GET').toUpperCase();

  if (!segments.length) throw new LibraryError('library kind is required', 400);

  const kind = segments[0];
  if (!KINDS.includes(kind)) {
    throw new LibraryError(`unknown library kind: ${kind.slice(0, 40)}`, 400);
  }
  if (segments.length > 2) throw new LibraryError('invalid library path', 400);

  if (segments.length === 1) {
    if (method !== 'GET') throw new LibraryError('GET only', 405);
    const result = await listKind(root, kind);
    // The UI says skipped files are in the server log; log only kind/file,
    // never the absolute library path.
    for (const warning of result.warnings) {
      console.warn(`library: skipped ${kind}/${warning.file}: ${warning.error}`);
    }
    return sendJson(res, 200, result);
  }

  const rawId = segments[1];
  // `/init` is reserved for the marker and is not a valid item id.
  if (rawId === 'init') {
    if (method !== 'POST') throw new LibraryError('POST only', 405);
    requireJsonType(req);
    return sendJson(res, 200, await initKind(root, kind));
  }

  const id = safeId(rawId);
  if (!id) throw new LibraryError('invalid library id', 400);

  if (method === 'GET') {
    const found = await readItem(root, kind, id);
    if (!found) throw new LibraryError(`library item not found: ${id}`, 404);
    return sendJson(res, 200, found);
  }
  if (method === 'PUT') {
    requireJsonType(req);
    const data = await readJsonBody(req, MAX_LIBRARY_BODY);
    const written = await writeItem(root, kind, id, data);
    return sendJson(res, 200, { ok: true, id: written.id });
  }
  if (method === 'DELETE') {
    requireJsonType(req);
    const deleted = await deleteItem(root, kind, id);
    return sendJson(res, 200, { ok: true, removed: deleted.removed });
  }
  throw new LibraryError('GET, PUT or DELETE only', 405);
}

/**
 * Handles `/api/library*`. Returns true when the path was ours (including
 * error responses), false when another route should handle it.
 */
export async function handleLibrary(req, res, options = {}) {
  let pathname;
  try {
    pathname = new URL(req.url || '/', 'http://localhost').pathname;
  } catch {
    return false;
  }
  if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) return false;

  try {
    await route(req, res, options.root, pathname);
  } catch (err) {
    const status = errorStatus(err);
    if (status === 500) {
      // Keep internal paths and filesystem details out of the response.
      console.error(`library: request failed: ${err?.message || err}`);
      sendError(res, 500, 'library request failed');
    } else {
      sendError(res, status, err.message);
    }
  }
  return true;
}
