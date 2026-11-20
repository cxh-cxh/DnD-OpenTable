import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT = path.join(ROOT, 'web', 'js', 'http-client.js');

function makeError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function loadClient(extra = {}) {
  const { DnD, context } = loadCore(extra);
  vm.runInContext(fs.readFileSync(CLIENT, 'utf8'), context, { filename: 'http-client.js' });
  return DnD;
}

function jsonResponse(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return payload;
    }
  };
}

test('http-client: parses JSON and sends accept plus optional content-type', async () => {
  const calls = [];
  const DnD = loadClient({
    fetch: async (url, options) => {
      calls.push({ url, options });
      return jsonResponse(200, { ok: true });
    }
  });
  const client = DnD.createJsonClient({
    label: 'library',
    makeError,
    alwaysJsonContentType: true
  });

  const data = await client.request('GET', '/api/library');
  assert.equal(data.ok, true);
  assert.equal(calls[0].options.headers.accept, 'application/json');
  assert.equal(calls[0].options.headers['content-type'], 'application/json');

  const plain = DnD.createJsonClient({ label: 'save', makeError });
  await plain.request('GET', '/api/saves');
  assert.equal(calls[1].options.headers.accept, 'application/json');
  assert.equal(calls[1].options.headers['content-type'], undefined);
});

test('http-client: adds content-type when a body is present', async () => {
  const calls = [];
  const DnD = loadClient({
    fetch: async (url, options) => {
      calls.push({ url, options });
      return jsonResponse(200, { ok: true });
    }
  });
  const client = DnD.createJsonClient({ label: 'save', makeError });
  await client.request('PUT', '/api/saves/item', { name: 'Kael' });
  assert.equal(calls[0].options.headers['content-type'], 'application/json');
  assert.equal(calls[0].options.body, '{"name":"Kael"}');
});

test('http-client: maps non-2xx errors and preserves status', async () => {
  const DnD = loadClient({
    fetch: async () => jsonResponse(422, { error: '服务器说明' })
  });
  const client = DnD.createJsonClient({ label: 'library', makeError });
  await assert.rejects(
    () => client.request('GET', '/api/library'),
    (error) => error.status === 422 && /服务器说明/.test(error.message)
  );
});

test('http-client: rejects invalid JSON with the response status', async () => {
  const DnD = loadClient({
    fetch: async () => ({
      ok: true,
      status: 200,
      async json() {
        throw new Error('not json');
      }
    })
  });
  const client = DnD.createJsonClient({ label: 'save', makeError });
  await assert.rejects(
    () => client.request('GET', '/api/saves'),
    (error) => error.status === 200 && /save response is not valid JSON/.test(error.message)
  );
});

test('http-client: network failures use status 0 and the label prefix', async () => {
  const DnD = loadClient({
    fetch: async () => {
      throw new Error('boom');
    }
  });
  const client = DnD.createJsonClient({ label: 'library', makeError });
  await assert.rejects(
    () => client.request('GET', '/api/library'),
    (error) => error.status === 0 && /library request failed: boom/.test(error.message)
  );
});

test('http-client: timeout aborts and reports a timed-out request', async () => {
  const DnD = loadClient({
    fetch: (url, options) => new Promise((resolve, reject) => {
      if (options.signal?.aborted) return reject(new Error('aborted'));
      options.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    }),
    setTimeout: (fn) => {
      fn();
      return 1;
    },
    clearTimeout: () => {}
  });
  const client = DnD.createJsonClient({ label: 'save', makeError, timeoutMs: 50 });
  await assert.rejects(
    () => client.request('GET', '/api/saves'),
    (error) => error.status === 0 && /save request timed out/.test(error.message)
  );
});
