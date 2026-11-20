import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';
import { handleLibrary } from '../tools/library-http.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIBRARY_FILE = path.join(ROOT, 'web', 'js', 'library-files.js');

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

/** Loads the adapter in a vm with an injected fetch and returns DnD. */
function loadAdapter(fetch) {
  const { DnD, context } = loadCore({ fetch });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', 'http-client.js'), 'utf8'), context, { filename: 'http-client.js' });
  vm.runInContext(fs.readFileSync(LIBRARY_FILE, 'utf8'), context, { filename: 'library-files.js' });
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

test('library-files: list requests GET /api/library/characters', async () => {
  const { fetch, calls } = recordingFetch((url) => {
    if (url === '/api/library/characters') return json(200, LIST_OK);
    throw new Error(`unexpected ${url}`);
  });
  const DnD = loadAdapter(fetch);
  const result = await DnD.FileLibrary.create('characters').list();
  assert.deepEqual(JSON.parse(JSON.stringify(result)), LIST_OK);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/library/characters');
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].headers['content-type'], 'application/json');
});

test('library-files: put sends the character wrapper on PUT /api/library/characters/:id', async () => {
  const { fetch, calls } = recordingFetch(() => json(200, { ok: true, id: 'kael' }));
  const DnD = loadAdapter(fetch);
  const character = { id: 'kael', name: 'Kael', abilities: { str: 12 } };
  const result = await DnD.FileLibrary.create('characters').put(character);
  assert.equal(result.id, 'kael');
  assert.equal(calls[0].url, '/api/library/characters/kael');
  assert.equal(calls[0].method, 'PUT');
  assert.match(calls[0].headers['content-type'], /application\/json/);
  const body = JSON.parse(calls[0].body);
  assert.equal(body.format, 'dnd-open-character');
  assert.equal(body.version, 1);
  assert.deepEqual(body.character, character);
});

test('library-files: scenarios use their own wrapper and kind', async () => {
  const { fetch, calls } = recordingFetch(() => json(200, { ok: true, id: 'quest' }));
  const DnD = loadAdapter(fetch);
  const scenario = { id: 'quest', title: 'Quest', files: {} };
  await DnD.FileLibrary.create('scenarios').put(scenario);
  assert.equal(calls[0].url, '/api/library/scenarios/quest');
  const body = JSON.parse(calls[0].body);
  assert.equal(body.format, 'dnd-open-scenario');
  assert.equal(body.version, 1);
  assert.deepEqual(body.scenario, scenario);
});

test('library-files: get, remove and init hit the right paths and methods', async () => {
  const { fetch, calls } = recordingFetch((url, opts = {}) => {
    if (url.endsWith('/init')) return json(200, { ok: true });
    if ((opts.method || 'GET') === 'DELETE') return json(200, { ok: true, id: 'kael', removed: true });
    return json(200, { id: 'kael', item: { id: 'kael', name: 'Kael' } });
  });
  const DnD = loadAdapter(fetch);
  const library = DnD.FileLibrary.create('characters');

  const found = await library.get('kael');
  assert.equal(found.item.name, 'Kael');
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].url, '/api/library/characters/kael');
  assert.equal(calls[0].headers['content-type'], 'application/json');

  const removed = await library.remove('kael');
  assert.equal(removed.removed, true);
  assert.equal(calls[1].method, 'DELETE');
  assert.equal(calls[1].url, '/api/library/characters/kael');
  assert.equal(calls[1].headers['content-type'], 'application/json');

  const init = await library.init();
  assert.equal(init.ok, true);
  assert.equal(calls[2].method, 'POST');
  assert.equal(calls[2].url, '/api/library/characters/init');
  assert.equal(calls[2].headers['content-type'], 'application/json');
});

test('library-files: ids are percent-encoded in URLs', async () => {
  const { fetch, calls } = recordingFetch(() => json(200, { ok: true }));
  const DnD = loadAdapter(fetch);
  await DnD.FileLibrary.create('characters').remove('a/b c');
  assert.equal(calls[0].url, '/api/library/characters/a%2Fb%20c');
});

test('library-files: non-2xx responses throw Error with status and server text', async () => {
  for (const [status, message] of [
    [422, 'character must have a name'],
    [413, 'request body exceeds the 10MB limit'],
    [500, 'library request failed']
  ]) {
    const { fetch } = recordingFetch(() => json(status, { error: message }));
    const DnD = loadAdapter(fetch);
    await assert.rejects(
      () => DnD.FileLibrary.create('characters').put({ id: 'kael', name: 'Kael' }),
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

test('library-files: network failures throw Error with status 0', async () => {
  const fetch = async () => {
    throw new Error('Failed to fetch');
  };
  const DnD = loadAdapter(fetch);
  await assert.rejects(
    () => DnD.FileLibrary.create('characters').list(),
    (err) => {
      assert.equal(err.name, 'Error');
      assert.equal(err.status, 0);
      assert.match(err.message, /Failed to fetch/);
      return true;
    }
  );
});

test('library-files: unknown kind throws before any request', async () => {
  const { fetch, calls } = recordingFetch(() => json(200, {}));
  const DnD = loadAdapter(fetch);
  assert.throws(() => DnD.FileLibrary.create('books'), /unknown library kind/);
  assert.equal(calls.length, 0);
});

test('library-files: put rejects an item without an id', async () => {
  const { fetch, calls } = recordingFetch(() => json(200, { ok: true }));
  const DnD = loadAdapter(fetch);
  assert.throws(
    () => DnD.FileLibrary.create('characters').put({ name: 'Nameless' }),
    /id/
  );
  assert.equal(calls.length, 0);
});

test('library-files: dot ids are rejected before any request', async () => {
  const { fetch, calls } = recordingFetch(() => json(200, { ok: true }));
  const DnD = loadAdapter(fetch);
  const library = DnD.FileLibrary.create('characters');
  assert.throws(() => library.get('.'), /invalid/);
  assert.throws(() => library.remove('..'), /invalid/);
  assert.throws(() => library.put({ id: '.', name: 'Dot' }), /invalid/);
  assert.equal(calls.length, 0);
});

test('library-files: a hung request aborts and rejects with status 0', async () => {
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
    () => DnD.FileLibrary.create('characters', { timeoutMs: 20 }).list(),
    (err) => {
      assert.equal(err.name, 'Error');
      assert.equal(err.status, 0);
      assert.match(err.message, /library request timed out/);
      return true;
    }
  );
  assert.ok(Date.now() - started < 1000, 'the timeout settles promptly');
});

test('library-files: adapter round-trips put/list/get through the HTTP store', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-library-adapter-'));
  const server = http.createServer((req, res) => {
    handleLibrary(req, res, { root }).then((handled) => {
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
  const library = DnD.FileLibrary.create('characters');
  const character = { id: 'kael', name: 'Kael', abilities: { str: 12 } };

  await library.put(character);
  const file = path.join(root, 'characters', 'kael.json');
  assert.equal(fs.existsSync(file), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), character);

  const listed = await library.list();
  assert.deepEqual(listed.items, [{ id: 'kael', item: character }]);

  const found = await library.get('kael');
  assert.deepEqual(found, { id: 'kael', item: character });
});
