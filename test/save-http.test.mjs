import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { handleSaves, isSaveLoopback } from '../tools/save-http.mjs';
import { MAX_SAVE_BODY } from '../tools/save-store.mjs';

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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-saves-http-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function bareGame(over = {}) {
  return {
    format: 'dnd-open-game',
    version: 1,
    id: 'g1',
    title: 'Game One',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    state: { day: 1, minute: 600 },
    characters: { kael: { id: 'kael', name: 'Kael' } },
    ...over
  };
}

function wrapper(game = bareGame()) {
  return {
    format: 'dnd-open-save',
    version: 1,
    exportedAt: '2026-01-03T00:00:00.000Z',
    app: { name: 'DnD Open Table', version: '0.31.0' },
    game
  };
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function call(root, method, url, body, headers) {
  const r = res();
  const request = req(method, url, body, headers);
  const handled = await handleSaves(request, r, { root });
  return { handled, status: r.out.status, headers: r.out.headers, json: parseJson(r.out.body), rawBody: r.out.body };
}

test('save-http: non-saves paths are not handled', async (t) => {
  const root = tempRoot(t);
  for (const url of ['/', '/api/health', '/api/savesx', '/api/library/characters', '/api/config']) {
    const r = res();
    assert.equal(await handleSaves(req('GET', url), r, { root }), false, url);
    assert.equal(r.out.status, 0, url);
  }
});

test('save-http: GET list returns the empty shape with a JSON content type', async (t) => {
  const root = tempRoot(t);
  const { handled, status, headers, json } = await call(root, 'GET', '/api/saves');
  assert.equal(handled, true);
  assert.equal(status, 200);
  assert.match(headers['content-type'], /application\/json/);
  assert.deepEqual(json, { initialized: false, items: [], warnings: [], truncated: false });
});

test('save-http: PUT writes a package without the marker, GET reads it back, list sees it', async (t) => {
  const root = tempRoot(t);
  const put = await call(root, 'PUT', '/api/saves/item?path=g1', wrapper());
  assert.equal(put.status, 200);
  assert.deepEqual(put.json, { ok: true, path: 'g1' });

  assert.equal(fs.existsSync(path.join(root, 'g1', 'save.json')), true);
  assert.equal(fs.existsSync(path.join(root, '.initialized')), false);

  const got = await call(root, 'GET', '/api/saves/item?path=g1');
  assert.equal(got.status, 200);
  assert.equal(got.json.path, 'g1');
  assert.deepEqual(got.json.game, bareGame());

  const listed = await call(root, 'GET', '/api/saves');
  assert.equal(listed.status, 200);
  assert.equal(listed.json.initialized, false);
  assert.deepEqual(listed.json.items, [{ path: 'g1', game: bareGame() }]);
  assert.deepEqual(listed.json.warnings, []);
  assert.equal(listed.json.truncated, false);
});

test('save-http: PUT accepts a bare game and creates nested package directories', async (t) => {
  const root = tempRoot(t);
  const put = await call(root, 'PUT', '/api/saves/item?path=imports%2Freptile', bareGame({ id: 'reptile' }));
  assert.equal(put.status, 200);
  assert.deepEqual(put.json, { ok: true, path: 'imports/reptile' });
  assert.equal(fs.existsSync(path.join(root, 'imports', 'reptile', 'save.json')), true);

  const got = await call(root, 'GET', '/api/saves/item?path=imports%2Freptile');
  assert.equal(got.status, 200);
  assert.equal(got.json.path, 'imports/reptile');
  assert.equal(got.json.game.id, 'reptile');
  assert.equal(fs.existsSync(path.join(root, '.initialized')), false);
});

test('save-http: path query encoding is decoded once', async (t) => {
  const root = tempRoot(t);
  const put = await call(root, 'PUT', '/api/saves/item?path=my%20save', bareGame());
  assert.equal(put.status, 200);
  assert.equal(put.json.path, 'my save');
  assert.equal(fs.existsSync(path.join(root, 'my save', 'save.json')), true);

  const got = await call(root, 'GET', '/api/saves/item?path=my%20save');
  assert.equal(got.status, 200);
  assert.equal(got.json.path, 'my save');

  const missing = await call(root, 'GET', '/api/saves/item?path=my%2520save');
  assert.equal(missing.status, 404);
});

test('save-http: malformed or missing path queries are rejected with 400', async (t) => {
  const root = tempRoot(t);
  assert.equal((await call(root, 'GET', '/api/saves/item')).status, 400);
  assert.equal((await call(root, 'GET', '/api/saves/item?path=')).status, 400);
  assert.equal((await call(root, 'GET', '/api/saves/item?path=%zz')).status, 400);
  assert.equal((await call(root, 'GET', '/api/saves/item?path=%E0%A4%A')).status, 400);
});

test('save-http: unsafe save paths are rejected with 400 and nothing is written', async (t) => {
  const root = tempRoot(t);
  const unsafe = [
    '../escape.json',
    'a/../escape.json',
    '/abs.json',
    'C:/abs.json',
    'a\\b.json',
    'backups/x.json',
    '.hidden.json',
    'imports/.hidden.json',
    'x.json.tmp'
  ];
  for (const rel of unsafe) {
    const url = `/api/saves/item?path=${encodeURIComponent(rel)}`;
    assert.equal((await call(root, 'PUT', url, bareGame())).status, 400, rel);
    assert.equal((await call(root, 'GET', url)).status, 400, rel);
    assert.equal((await call(root, 'DELETE', url)).status, 400, rel);
  }
  assert.deepEqual(fs.readdirSync(root), []);
});

test('save-http: GET one item returns 404 when missing', async (t) => {
  const root = tempRoot(t);
  const missing = await call(root, 'GET', '/api/saves/item?path=missing');
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.json.error, 'string');
});

test('save-http: DELETE removes a package and reports a missing one', async (t) => {
  const root = tempRoot(t);
  await call(root, 'PUT', '/api/saves/item?path=g1', bareGame());

  const first = await call(root, 'DELETE', '/api/saves/item?path=g1');
  assert.equal(first.status, 200);
  assert.deepEqual(first.json, { ok: true, removed: true });
  assert.equal(fs.existsSync(path.join(root, 'g1')), false);

  const second = await call(root, 'DELETE', '/api/saves/item?path=g1');
  assert.equal(second.status, 200);
  assert.deepEqual(second.json, { ok: true, removed: false });
});

test('save-http: legacy path migrates and aliases to the package', async (t) => {
  const root = tempRoot(t);
  fs.writeFileSync(path.join(root, 'g1.json'), JSON.stringify(wrapper(bareGame({ title: 'Legacy' }))));

  const before = await call(root, 'GET', '/api/saves/item?path=g1.json');
  assert.equal(before.status, 200);
  assert.equal(before.json.path, 'g1.json');

  const put = await call(root, 'PUT', '/api/saves/item?path=g1.json', wrapper(bareGame({ title: 'Migrated' })));
  assert.equal(put.status, 200);
  assert.deepEqual(put.json, { ok: true, path: 'g1' });
  assert.equal(fs.existsSync(path.join(root, 'g1.json')), false);
  assert.equal(fs.existsSync(path.join(root, 'g1', 'save.json')), true);

  const alias = await call(root, 'GET', '/api/saves/item?path=g1.json');
  assert.equal(alias.status, 200);
  assert.equal(alias.json.path, 'g1');
  assert.equal(alias.json.game.title, 'Migrated');
});

test('save-http: POST init creates the marker and is idempotent', async (t) => {
  const root = tempRoot(t);
  const first = await call(root, 'POST', '/api/saves/init');
  assert.equal(first.status, 200);
  assert.deepEqual(first.json, { ok: true });
  assert.equal(fs.existsSync(path.join(root, '.initialized')), true);

  const second = await call(root, 'POST', '/api/saves/init');
  assert.equal(second.status, 200);
  assert.deepEqual(second.json, { ok: true });

  const listed = await call(root, 'GET', '/api/saves');
  assert.equal(listed.json.initialized, true);
});

test('save-http: unknown methods return 405', async (t) => {
  const root = tempRoot(t);
  assert.equal((await call(root, 'PATCH', '/api/saves')).status, 405);
  assert.equal((await call(root, 'POST', '/api/saves')).status, 405);
  assert.equal((await call(root, 'POST', '/api/saves/item?path=g1', bareGame())).status, 405);
  assert.equal((await call(root, 'PATCH', '/api/saves/item?path=g1')).status, 405);
  assert.equal((await call(root, 'GET', '/api/saves/init')).status, 405);
  assert.equal((await call(root, 'PUT', '/api/saves/init', {})).status, 405);
  assert.equal((await call(root, 'GET', '/api/saves/other')).status, 400);
});

test('save-http: mutating requests require application/json', async (t) => {
  const root = tempRoot(t);
  const put = await call(root, 'PUT', '/api/saves/item?path=g1', bareGame(), { 'content-type': 'text/plain' });
  assert.equal(put.status, 415);
  assert.equal(typeof put.json.error, 'string');

  const del = await call(root, 'DELETE', '/api/saves/item?path=g1', undefined, { 'content-type': 'text/plain' });
  assert.equal(del.status, 415);

  const init = await call(root, 'POST', '/api/saves/init', undefined, { 'content-type': '' });
  assert.equal(init.status, 415);

  // Missing content-type is not JSON either.
  const none = await call(root, 'PUT', '/api/saves/item?path=g1', bareGame(), { 'content-type': undefined });
  assert.equal(none.status, 415);

  assert.equal(fs.existsSync(path.join(root, 'g1')), false);
  assert.equal(fs.existsSync(path.join(root, '.initialized')), false);

  // GET needs no JSON body type.
  const list = await call(root, 'GET', '/api/saves', undefined, { 'content-type': 'text/plain' });
  assert.equal(list.status, 200);
});

test('save-http: invalid JSON is 400 and a wrong shape is 422', async (t) => {
  const root = tempRoot(t);
  const r = res();
  const request = reqRaw('PUT', '/api/saves/item?path=g1', '{not json');
  assert.equal(await handleSaves(request, r, { root }), true);
  assert.equal(r.out.status, 400);
  assert.equal(typeof parseJson(r.out.body).error, 'string');

  const empty = await call(root, 'PUT', '/api/saves/item?path=g1', undefined);
  assert.equal(empty.status, 400);

  const wrongShape = await call(root, 'PUT', '/api/saves/item?path=g1', { foo: 1 });
  assert.equal(wrongShape.status, 422);
  assert.equal(typeof wrongShape.json.error, 'string');

  assert.equal(fs.existsSync(path.join(root, 'g1')), false);
  assert.equal(fs.existsSync(path.join(root, '.initialized')), false);
});

test('save-http: bodies over the 32MB limit return 413', async (t) => {
  const root = tempRoot(t);
  assert.equal(MAX_SAVE_BODY, 32 * 1024 * 1024);

  // Declared content-length is rejected before buffering.
  const r = res();
  const request = reqRaw('PUT', '/api/saves/item?path=big.json', '{}', {
    'content-length': String(MAX_SAVE_BODY + 1)
  });
  assert.equal(await handleSaves(request, r, { root }), true);
  assert.equal(r.out.status, 413);
  assert.equal(typeof parseJson(r.out.body).error, 'string');
  assert.equal(fs.existsSync(path.join(root, 'big.json')), false);

  // A streamed body that grows past the limit is also rejected.
  const streamed = res();
  const chunk = Buffer.alloc(MAX_SAVE_BODY + 1, 0x20);
  const growing = Readable.from((async function* () {
    yield chunk;
  })());
  growing.method = 'PUT';
  growing.url = '/api/saves/item?path=big2.json';
  growing.headers = { host: '127.0.0.1:8787', 'content-type': 'application/json' };
  assert.equal(await handleSaves(growing, streamed, { root }), true);
  assert.equal(streamed.out.status, 413);
  assert.equal(fs.existsSync(path.join(root, 'big2.json')), false);
});

test('save-http: unexpected store failures become a generic 500 without paths', async (t) => {
  const root = {
    toString() {
      throw new Error('boom: internal path C:\\secret');
    }
  };

  const r = res();
  const logs = [];
  const original = console.error;
  console.error = (...args) => logs.push(args.join(' '));
  try {
    assert.equal(await handleSaves(req('GET', '/api/saves'), r, { root }), true);
  } finally {
    console.error = original;
  }
  assert.equal(r.out.status, 500);
  const body = parseJson(r.out.body);
  assert.equal(typeof body.error, 'string');
  assert.doesNotMatch(body.error, /boom|secret/i);
  assert.doesNotMatch(r.out.body, /boom|secret/i);
  // The server log may know the cause, but the browser never does.
  assert.ok(logs.length >= 1);
});
test('save-http: loopback predicate ignores DND_ALLOW_REMOTE', () => {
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
        isSaveLoopback({ socket: { remoteAddress } }),
        expected,
        `${remoteAddress || 'empty'} with DND_ALLOW_REMOTE=1`
      );
    }
    assert.equal(isSaveLoopback({}), false);
  } finally {
    if (previous === undefined) delete process.env.DND_ALLOW_REMOTE;
    else process.env.DND_ALLOW_REMOTE = previous;
  }
});

test('save-http: skipped files are logged without absolute paths', async (t) => {
  const root = tempRoot(t);
  fs.writeFileSync(path.join(root, 'broken.json'), '{not json');

  const logs = [];
  const original = console.warn;
  console.warn = (...args) => logs.push(args.join(' '));
  try {
    const listed = await call(root, 'GET', '/api/saves');
    assert.equal(listed.status, 200);
    assert.equal(listed.json.warnings.length, 1);
    assert.equal(listed.json.warnings[0].path, 'broken.json');
  } finally {
    console.warn = original;
  }

  assert.ok(logs.some((line) => line.includes('broken.json')), 'the skipped filename is logged');
  assert.ok(logs.every((line) => !line.includes(root)), 'absolute paths never reach the log');
});

test('save-http: list skips backups and dotfiles', async (t) => {
  const root = tempRoot(t);
  fs.mkdirSync(path.join(root, 'backups'), { recursive: true });
  fs.writeFileSync(path.join(root, 'backups', 'old.json'), JSON.stringify(bareGame()));
  fs.writeFileSync(path.join(root, '.hidden.json'), JSON.stringify(bareGame()));
  fs.writeFileSync(path.join(root, 'current.json'), JSON.stringify(bareGame()));

  const listed = await call(root, 'GET', '/api/saves');
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.json.items.map((item) => item.path), ['current.json']);
});
