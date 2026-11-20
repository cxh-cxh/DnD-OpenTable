import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';
import { createFixtures } from './helpers/fixtures.mjs';
import { handleSaves } from '../tools/save-http.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAVE_FILES = path.join(ROOT, 'web', 'js', 'save-files.js');

/** Minimal Response stand-in: the adapter only needs ok/status/json(). */
function json(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return payload;
    }
  };
}

/** Loads core + the adapter in one vm with an injected fetch. */
function loadAdapter(fetch) {
  const { DnD, context } = loadCore({ fetch });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', 'http-client.js'), 'utf8'), context, { filename: 'http-client.js' });
  vm.runInContext(fs.readFileSync(SAVE_FILES, 'utf8'), context, { filename: 'save-files.js' });
  return DnD;
}

function recordingFetch(handler) {
  const calls = [];
  const fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body, headers: opts.headers || {} });
    return handler(url, opts, calls.length);
  };
  return { fetch, calls };
}

const LIST_OK = { initialized: false, items: [], warnings: [], truncated: false };

test('save-files: list requests GET /api/saves without a body', async () => {
  const { fetch, calls } = recordingFetch((url) => {
    if (url === '/api/saves') return json(200, LIST_OK);
    throw new Error(`unexpected ${url}`);
  });
  const DnD = loadAdapter(fetch);
  const result = await DnD.SaveFiles.create().list();
  assert.deepEqual(JSON.parse(JSON.stringify(result)), LIST_OK);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/saves');
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].body, undefined);
  assert.equal(calls[0].headers['content-type'], undefined);
});

test('save-files: get encodes the path exactly once and sends no body', async () => {
  const { fetch, calls } = recordingFetch(() => json(200, {
    path: 'imports/reptile god.json',
    game: { id: 'reptile' }
  }));
  const DnD = loadAdapter(fetch);
  const found = await DnD.SaveFiles.create().get('imports/reptile god.json');
  assert.equal(found.path, 'imports/reptile god.json');
  assert.equal(found.game.id, 'reptile');
  assert.equal(calls[0].url, '/api/saves/item?path=imports%2Freptile%20god.json');
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].body, undefined);
  assert.equal(calls[0].headers['content-type'], undefined);
});

test('save-files: path percent signs are not double-decoded', async () => {
  const { fetch, calls } = recordingFetch(() => json(200, { path: '100%.json', game: {} }));
  const DnD = loadAdapter(fetch);
  await DnD.SaveFiles.create().get('100%.json');
  assert.equal(calls[0].url, '/api/saves/item?path=100%25.json');
  assert.equal(new URL(calls[0].url, 'http://localhost').searchParams.get('path'), '100%.json');
});

test('save-files: put sends DnD.exportLocalSave output to PUT /api/saves/item', async () => {
  const { fetch, calls } = recordingFetch(() => json(200, { ok: true, path: 'g1.json' }));
  const DnD = loadAdapter(fetch);
  const { sampleGame } = createFixtures(DnD);
  const game = sampleGame();
  game.backups = [{ id: 'b1', state: { note: 'keep sk-looking text' } }];
  game.meta = { ...(game.meta || {}), savePath: 'imports/old.json' };
  game.apiKey = 'sk-secret';

  const result = await DnD.SaveFiles.create().put('g1.json', game);
  assert.equal(result.path, 'g1.json');
  assert.equal(calls[0].url, '/api/saves/item?path=g1.json');
  assert.equal(calls[0].method, 'PUT');
  assert.match(calls[0].headers['content-type'], /application\/json/);
  const body = JSON.parse(calls[0].body);
  assert.equal(body.format, 'dnd-open-save');
  assert.equal(body.version, 1);
  assert.equal(body.game.id, game.id);
  assert.equal(body.game.backups.length, 1);
  assert.equal(body.game.backups[0].state.note, 'keep sk-looking text');
  assert.equal(body.game.meta.savePath, undefined);
  assert.equal(body.game.apiKey, undefined);
  // The caller's game must not be mutated by serializing it.
  assert.equal(game.meta.savePath, 'imports/old.json');
});

test('save-files: remove and init send JSON content-type and a JSON body', async () => {
  const { fetch, calls } = recordingFetch((url, opts = {}) => {
    if (url.endsWith('/init')) return json(200, { ok: true });
    return json(200, { ok: true, removed: true });
  });
  const DnD = loadAdapter(fetch);
  const saves = DnD.SaveFiles.create();

  const removed = await saves.remove('imports/old.json');
  assert.equal(removed.removed, true);
  assert.equal(calls[0].method, 'DELETE');
  assert.equal(calls[0].url, '/api/saves/item?path=imports%2Fold.json');
  assert.match(calls[0].headers['content-type'], /application\/json/);
  assert.equal(calls[0].body, '{}');

  const init = await saves.init();
  assert.equal(init.ok, true);
  assert.equal(calls[1].method, 'POST');
  assert.equal(calls[1].url, '/api/saves/init');
  assert.match(calls[1].headers['content-type'], /application\/json/);
  assert.equal(calls[1].body, '{}');
});

test('save-files: 403 is surfaced, not swallowed as unavailable', async () => {
  const { fetch } = recordingFetch(() => json(403, { error: 'save API is loopback only' }));
  const DnD = loadAdapter(fetch);
  await assert.rejects(
    () => DnD.SaveFiles.create().put('g1.json', { id: 'g1', state: {}, characters: {} }),
    (err) => {
      assert.equal(err.name, 'Error');
      assert.equal(err.status, 403);
      assert.match(err.message, /loopback only/);
      return true;
    }
  );
});

test('save-files: non-2xx responses throw Error with status and server text', async () => {
  for (const [status, message] of [
    [422, 'save data must include state and characters'],
    [413, 'request body exceeds the 32MB limit'],
    [500, 'save request failed']
  ]) {
    const { fetch } = recordingFetch(() => json(status, { error: message }));
    const DnD = loadAdapter(fetch);
    await assert.rejects(
      () => DnD.SaveFiles.create().put('g1.json', { id: 'g1', state: {}, characters: {} }),
      (err) => {
        // The adapter runs in a vm context, so use the cross-realm-safe name check.
        assert.equal(err.name, 'Error');
        assert.equal(err.status, status);
        assert.match(err.message, new RegExp(message.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
        return true;
      }
    );
  }
});

test('save-files: network failures throw Error with status 0', async () => {
  const fetch = async () => {
    throw new Error('Failed to fetch');
  };
  const DnD = loadAdapter(fetch);
  await assert.rejects(
    () => DnD.SaveFiles.create().list(),
    (err) => {
      assert.equal(err.name, 'Error');
      assert.equal(err.status, 0);
      assert.match(err.message, /Failed to fetch/);
      return true;
    }
  );
});

test('save-files: a hung request aborts and rejects with status 0', async () => {
  const fetch = (url, opts = {}) => new Promise((resolve, reject) => {
    if (opts.signal) {
      opts.signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      });
    }
  });
  const DnD = loadAdapter(fetch);
  const started = Date.now();
  await assert.rejects(
    () => DnD.SaveFiles.create({ timeoutMs: 20 }).list(),
    (err) => {
      assert.equal(err.name, 'Error');
      assert.equal(err.status, 0);
      assert.match(err.message, /^save request timed out$/);
      return true;
    }
  );
  assert.ok(Date.now() - started < 1000, 'the timeout settles promptly');
});

test('save-files: invalid paths are rejected before any request', async () => {
  const { fetch, calls } = recordingFetch(() => json(200, {}));
  const DnD = loadAdapter(fetch);
  const saves = DnD.SaveFiles.create();
  const bad = [
    '',
    '   ',
    '.',
    '..',
    '/absolute.json',
    'C:\\saves\\g.json',
    'a\\b.json',
    'a/../../g.json',
    'a/./g.json',
    '.hidden.json',
    'backups/g.json',
    'g.txt',
    'g.tmp-1.json',
    'g.tmp'
  ];
  for (const value of bad) {
    assert.throws(() => saves.get(value), /save path/i, `expected ${JSON.stringify(value)} to be rejected`);
  }
  assert.throws(() => saves.put('g.json', null), /JSON object/i);
  assert.throws(() => saves.put('g.json', []), /JSON object/i);
  assert.throws(() => saves.put('g.json', 'game'), /JSON object/i);
  assert.equal(calls.length, 0);
});

test('save-files: adapter round-trips put/list/get/remove through the HTTP store', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-saves-adapter-'));
  const server = http.createServer((req, res) => {
    handleSaves(req, res, { root }).then((handled) => {
      if (!handled) {
        res.statusCode = 404;
        res.end();
      }
    }).catch((err) => {
      res.statusCode = 500;
      res.end(String(err));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${server.address().port}`;
  const realFetch = globalThis.fetch;
  const fetch = (url, opts) => realFetch(new URL(url, base), opts);
  const DnD = loadAdapter(fetch);
  const { sampleGame } = createFixtures(DnD);
  const saves = DnD.SaveFiles.create();
  const game = sampleGame();
  game.backups = [{ id: 'b1' }];

  const written = await saves.put('imports/my save.json', game);
  assert.equal(written.path, 'imports/my save.json');
  const file = path.join(root, 'imports', 'my save.json');
  assert.equal(fs.existsSync(file), true);
  const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(onDisk.format, 'dnd-open-save');
  assert.equal(onDisk.game.backups.length, 1);

  const listed = await saves.list();
  assert.equal(listed.initialized, false);
  assert.deepEqual(listed.items.map((item) => item.path), ['imports/my save.json']);
  assert.equal(listed.items[0].game.id, game.id);

  const found = await saves.get('imports/my save.json');
  assert.equal(found.path, 'imports/my save.json');
  assert.equal(found.game.id, game.id);

  const removed = await saves.remove('imports/my save.json');
  assert.equal(removed.removed, true);
  assert.equal(fs.existsSync(file), false);

  const init = await saves.init();
  assert.equal(init.ok, true);
  assert.equal(fs.existsSync(path.join(root, '.initialized')), true);
});
