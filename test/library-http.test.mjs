import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { handleLibrary, MAX_LIBRARY_BODY, isLibraryLoopback } from '../tools/library-http.mjs';
import { listKind } from '../tools/library-store.mjs';

function req(method, url, body, headers = {}) {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const r = Readable.from(chunks);
  r.method = method;
  r.url = url;
  r.headers = { host: '127.0.0.1:8787', 'content-type': 'application/json', ...headers };
  return r;
}

function reqRaw(method, url, text, headers = {}) {
  const r = Readable.from([Buffer.from(text)]);
  r.method = method;
  r.url = url;
  r.headers = { host: '127.0.0.1:8787', 'content-type': 'application/json', ...headers };
  return r;
}

function res() {
  const out = { status: 0, body: '', headers: {} };
  return {
    out,
    writeHead(status, headers) {
      out.status = status;
      out.headers = headers || {};
    },
    end(body) {
      out.body = String(body || '');
    }
  };
}

function tempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-library-http-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function char(id = 'kael', name = 'Kael') {
  return { format: 'dnd-open-character', version: 1, character: { id, name, abilities: { str: 10 } } };
}

function scenario(id = 'quest', title = 'Quest') {
  return { format: 'dnd-open-scenario', version: 1, scenario: { id, title, files: {} } };
}

async function call(root, method, url, body, headers) {
  const r = res();
  const request = req(method, url, body, headers);
  const handled = await handleLibrary(request, r, { root });
  return { handled, status: r.out.status, headers: r.out.headers, json: parseJson(r.out.body), rawBody: r.out.body };
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

test('library-http: non-library paths are not handled', async (t) => {
  const root = tempRoot(t);
  for (const url of ['/', '/api/health', '/api/libraryx', '/api/config']) {
    const r = res();
    assert.equal(await handleLibrary(req('GET', url), r, { root }), false, url);
    assert.equal(r.out.status, 0, url);
  }
});

test('library-http: GET list returns the empty shape with a JSON content type', async (t) => {
  const root = tempRoot(t);
  const { handled, status, headers, json } = await call(root, 'GET', '/api/library/characters');
  assert.equal(handled, true);
  assert.equal(status, 200);
  assert.match(headers['content-type'], /application\/json/);
  assert.deepEqual(json, { initialized: false, items: [], warnings: [], truncated: false });
});

test('library-http: PUT unwraps the payload and never creates the marker', async (t) => {
  const root = tempRoot(t);
  const { status, json } = await call(root, 'PUT', '/api/library/characters/kael', char());
  assert.equal(status, 200);
  assert.deepEqual(json, { ok: true, id: 'kael' });

  const file = path.join(root, 'characters', 'kael.json');
  assert.equal(fs.existsSync(file), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { id: 'kael', name: 'Kael', abilities: { str: 10 } });
  assert.equal(fs.existsSync(path.join(root, 'characters', '.initialized')), false);

  const listed = await call(root, 'GET', '/api/library/characters');
  assert.equal(listed.json.initialized, false);
  assert.deepEqual(listed.json.items, [
    { id: 'kael', item: { id: 'kael', name: 'Kael', abilities: { str: 10 } } }
  ]);
});

test('library-http: POST init creates the marker and is idempotent', async (t) => {
  const root = tempRoot(t);
  const first = await call(root, 'POST', '/api/library/characters/init');
  assert.equal(first.status, 200);
  assert.deepEqual(first.json, { ok: true });
  assert.equal(fs.existsSync(path.join(root, 'characters', '.initialized')), true);

  const second = await call(root, 'POST', '/api/library/characters/init');
  assert.equal(second.status, 200);
  assert.deepEqual(second.json, { ok: true });

  const listed = await call(root, 'GET', '/api/library/characters');
  assert.equal(listed.json.initialized, true);
});

test('library-http: GET one item returns the item and 404 for unknown ids', async (t) => {
  const root = tempRoot(t);
  await call(root, 'PUT', '/api/library/characters/kael', char());

  const found = await call(root, 'GET', '/api/library/characters/kael');
  assert.equal(found.status, 200);
  assert.deepEqual(found.json, { id: 'kael', item: { id: 'kael', name: 'Kael', abilities: { str: 10 } } });

  const missing = await call(root, 'GET', '/api/library/characters/missing');
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.json.error, 'string');
});

test('library-http: DELETE removes an item and reports a missing one', async (t) => {
  const root = tempRoot(t);
  await call(root, 'PUT', '/api/library/characters/kael', char());

  const first = await call(root, 'DELETE', '/api/library/characters/kael');
  assert.equal(first.status, 200);
  assert.deepEqual(first.json, { ok: true, removed: true });
  assert.equal(fs.existsSync(path.join(root, 'characters', 'kael.json')), false);

  const second = await call(root, 'DELETE', '/api/library/characters/kael');
  assert.equal(second.status, 200);
  assert.deepEqual(second.json, { ok: true, removed: false });
});

test('library-http: scenarios use the same routes', async (t) => {
  const root = tempRoot(t);
  const put = await call(root, 'PUT', '/api/library/scenarios/quest', scenario());
  assert.equal(put.status, 200);

  const listed = await call(root, 'GET', '/api/library/scenarios');
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.json.items, [
    { id: 'quest', item: { id: 'quest', title: 'Quest', files: {} } }
  ]);
  assert.deepEqual(listed.json.warnings, []);
});

test('library-http: invalid kinds and ids are rejected with 400', async (t) => {
  const root = tempRoot(t);
  assert.equal((await call(root, 'GET', '/api/library/books')).status, 400);
  assert.equal((await call(root, 'GET', '/api/library/characters/%2e%2e%2fx')).status, 400);
  assert.equal((await call(root, 'GET', '/api/library/characters/a%2Fb')).status, 400);
  assert.equal((await call(root, 'PUT', '/api/library/characters/%2e%2e%2fx', char())).status, 400);
  assert.equal((await call(root, 'DELETE', '/api/library/characters/a%2Fb')).status, 400);
  // A deeper path is not a valid route.
  assert.equal((await call(root, 'GET', '/api/library/characters/a/b')).status, 400);
  // A bare collection path is handled, but has no kind.
  assert.equal((await call(root, 'GET', '/api/library')).status, 400);
});

test('library-http: invalid JSON and invalid payload shapes are distinguished', async (t) => {
  const root = tempRoot(t);
  const badJson = await call(root, 'PUT', '/api/library/characters/kael', undefined);
  // No body at all.
  assert.equal(badJson.status, 400);

  const r = res();
  const request = reqRaw('PUT', '/api/library/characters/kael', '{not json');
  assert.equal(await handleLibrary(request, r, { root }), true);
  assert.equal(r.out.status, 400);
  assert.equal(typeof parseJson(r.out.body).error, 'string');

  const wrongShape = await call(root, 'PUT', '/api/library/characters/kael', { foo: 1 });
  assert.equal(wrongShape.status, 422);
  assert.equal(typeof wrongShape.json.error, 'string');

  // Failed writes must not create files or the marker.
  assert.equal(fs.existsSync(path.join(root, 'characters', 'kael.json')), false);
  assert.equal(fs.existsSync(path.join(root, 'characters', '.initialized')), false);
});

test('library-http: bodies over the 10MB limit return 413', async (t) => {
  const root = tempRoot(t);
  assert.equal(MAX_LIBRARY_BODY, 10 * 1024 * 1024);

  const r = res();
  const request = reqRaw('PUT', '/api/library/characters/kael', 'x'.repeat(MAX_LIBRARY_BODY + 1));
  assert.equal(await handleLibrary(request, r, { root }), true);
  assert.equal(r.out.status, 413);
  assert.equal(typeof parseJson(r.out.body).error, 'string');
  assert.equal(fs.existsSync(path.join(root, 'characters', 'kael.json')), false);
});

test('library-http: unknown methods return 405', async (t) => {
  const root = tempRoot(t);
  assert.equal((await call(root, 'PATCH', '/api/library/characters')).status, 405);
  assert.equal((await call(root, 'POST', '/api/library/characters')).status, 405);
  assert.equal((await call(root, 'POST', '/api/library/characters/kael')).status, 405);
  assert.equal((await call(root, 'PUT', '/api/library/characters/init', char())).status, 405);
  assert.equal((await call(root, 'GET', '/api/library/characters/init')).status, 405);
});

test('library-http: unexpected store failures become a generic 500', async () => {
  const root = {
    toString() {
      throw new Error('boom: internal path C:\\secret');
    }
  };

  const r = res();
  assert.equal(await handleLibrary(req('GET', '/api/library/characters'), r, { root }), true);
  assert.equal(r.out.status, 500);
  const body = parseJson(r.out.body);
  assert.equal(typeof body.error, 'string');
  assert.doesNotMatch(body.error, /boom|secret/);
});

test('library-http: the list reflects files written by the store', async (t) => {
  const root = tempRoot(t);
  fs.mkdirSync(path.join(root, 'characters'), { recursive: true });
  fs.writeFileSync(path.join(root, 'characters', 'broken.json'), '{not json');
  fs.writeFileSync(path.join(root, 'characters', 'good.json'), JSON.stringify({ id: 'good', name: 'Good' }));

  const { json } = await call(root, 'GET', '/api/library/characters');
  assert.equal(json.initialized, false);
  assert.deepEqual(json.items.map((entry) => entry.id), ['good']);
  assert.equal(json.warnings.length, 1);
  assert.equal(json.warnings[0].file, 'broken.json');
  assert.equal(json.truncated, false);
  // The store itself agrees.
  const stored = await listKind(root, 'characters');
  assert.equal(stored.items.length, 1);
});

test('library-http: mutating requests require application/json', async (t) => {
  const root = tempRoot(t);
  const put = await call(root, 'PUT', '/api/library/characters/kael', char(), { 'content-type': 'text/plain' });
  assert.equal(put.status, 415);
  assert.equal(typeof put.json.error, 'string');

  const del = res();
  const delReq = req('DELETE', '/api/library/characters/kael', undefined, { 'content-type': 'text/plain' });
  assert.equal(await handleLibrary(delReq, del, { root }), true);
  assert.equal(del.out.status, 415);

  const init = res();
  const initReq = req('POST', '/api/library/characters/init', undefined, { 'content-type': '' });
  assert.equal(await handleLibrary(initReq, init, { root }), true);
  assert.equal(init.out.status, 415);

  // Nothing was written or initialized.
  assert.equal(fs.existsSync(path.join(root, 'characters', 'kael.json')), false);
  assert.equal(fs.existsSync(path.join(root, 'characters', '.initialized')), false);

  // GET still works without a JSON body type.
  const list = res();
  const listReq = req('GET', '/api/library/characters', undefined, { 'content-type': 'text/plain' });
  assert.equal(await handleLibrary(listReq, list, { root }), true);
  assert.equal(list.out.status, 200);
});

test('library-http: loopback predicate accepts only loopback addresses', () => {
  const previous = process.env.DND_ALLOW_REMOTE;
  process.env.DND_ALLOW_REMOTE = '1';
  try {
    const cases = [
      ['127.0.0.1', true],
      ['::1', true],
      ['::ffff:127.0.0.1', true],
      ['192.168.1.20', false],
      ['10.0.0.5', false],
      ['::ffff:192.168.1.20', false],
      ['', false]
    ];
    for (const [remoteAddress, expected] of cases) {
      assert.equal(
        isLibraryLoopback({ socket: { remoteAddress } }),
        expected,
        `${remoteAddress || 'empty'} with DND_ALLOW_REMOTE=1`
      );
    }
    assert.equal(isLibraryLoopback({}), false);
  } finally {
    if (previous === undefined) delete process.env.DND_ALLOW_REMOTE;
    else process.env.DND_ALLOW_REMOTE = previous;
  }
});

test('library-http: skipped files are logged without absolute paths', async (t) => {
  const root = tempRoot(t);
  fs.mkdirSync(path.join(root, 'characters'), { recursive: true });
  fs.writeFileSync(path.join(root, 'characters', 'broken.json'), '{not json');

  const logs = [];
  const original = console.warn;
  console.warn = (...args) => logs.push(args.join(' '));
  try {
    const listed = await call(root, 'GET', '/api/library/characters');
    assert.equal(listed.status, 200);
  } finally {
    console.warn = original;
  }

  assert.ok(logs.some((line) => line.includes('broken.json')), 'the skipped filename is logged');
  assert.ok(logs.every((line) => !line.includes(root)), 'absolute paths never reach the log');
});
