import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    dump: () => Object.fromEntries(map)
  };
}

function loadConfig(options = {}) {
  const storage = makeStorage();
  const calls = [];
  const { DnD, context } = loadCore({
    localStorage: storage,
    location: { protocol: options.protocol || 'file:' },
    fetch: options.fetch || (() => Promise.reject(new Error('network disabled')))
  });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', 'config.js'), 'utf8'), context);
  return { DnD, storage, calls, sandbox: context };
}

test('config: every preset has a unique id and a usable shape', () => {
  const { DnD } = loadConfig();
  const ids = new Set();
  for (const p of DnD.ApiConfig.PRESETS) {
    assert.ok(p.id);
    assert.ok(!ids.has(p.id), `duplicate preset ${p.id}`);
    ids.add(p.id);
    assert.ok(p.name);
    assert.ok(['openai', 'anthropic'].includes(p.kind));
    assert.ok(p.group);
    if (p.baseUrl) {
      assert.match(p.baseUrl, /^https?:\/\//);
      if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(p.baseUrl)) {
        assert.match(p.baseUrl, /^https:\/\//, `${p.id} should use https`);
      }
    }
    assert.ok(Array.isArray(p.models));
  }
});

test('config: browser mode keeps keys out of sanitized provider objects', async () => {
  const { DnD, storage } = loadConfig({ protocol: 'file:' });
  const info = await DnD.ApiConfig.init();
  assert.equal(info.mode, 'browser');

  const saved = await DnD.ApiConfig.saveProvider({
    id: 'prov_browser',
    name: 'Browser Provider',
    kind: 'openai',
    baseUrl: 'https://example.test/v1',
    apiKey: 'sk-browser-secret',
    models: ['model-a'],
    extraHeaders: { 'x-extra': 'header-secret' }
  });
  assert.equal(saved.id, 'prov_browser');

  const listed = DnD.ApiConfig.list()[0];
  assert.equal(listed.hasKey, true);
  assert.equal(listed.apiKey, undefined);
  assert.equal(listed.extraHeaders, undefined);
  assert.equal(listed.extraHeaderNames.join(','), 'x-extra');
  assert.match(JSON.stringify(DnD.ApiConfig.list()), /"hasKey":true/);
  assert.doesNotMatch(JSON.stringify(DnD.ApiConfig.list()), /sk-browser-secret|header-secret/);

  const profile = DnD.ApiConfig.resolve({ providerId: 'prov_browser', model: 'model-a' });
  assert.equal(profile.transport, 'direct');
  assert.equal(profile.apiKey, 'sk-browser-secret');
  assert.equal(profile.extraHeaders['x-extra'], 'header-secret');

  DnD.API = { listModels: async () => [] };
  DnD.API.setRedactor = () => {};
  assert.equal(DnD.ApiConfig.redact('error sk-browser-secret header-secret'), 'error [已隐藏] [已隐藏]');

  const raw = JSON.parse(storage.getItem(DnD.ApiConfig.VAULT_KEY));
  assert.equal(raw.providers[0].apiKey, 'sk-browser-secret');
});

test('config: server mode only receives sanitized metadata and forwards ids', async () => {
  const requests = [];
  const fetchMock = async (url, options = {}) => {
    requests.push({ url, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null });
    if (url === '/api/health') {
      return new Response(JSON.stringify({ ok: true, app: 'dnd-open-table', config: true }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url === '/api/config' && (!options.method || options.method === 'GET')) {
      return new Response(JSON.stringify({
        path: 'config/providers.json',
        providers: [{
          id: 'prov_server',
          name: 'Server Provider',
          presetId: 'deepseek',
          kind: 'openai',
          baseUrl: 'https://api.deepseek.com',
          models: ['deepseek-chat'],
          timeoutMs: 180000,
          hasKey: true,
          hasExtraHeaders: false,
          extraHeaderNames: []
        }]
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url === '/api/config' && options.method === 'PUT') {
      const body = JSON.parse(options.body);
      requests.at(-1).put = body;
      return new Response(JSON.stringify({
        path: 'config/providers.json',
        providers: body.providers.map((p) => ({
          id: p.id,
          name: p.name,
          kind: p.kind,
          baseUrl: p.baseUrl,
          models: p.models || [],
          timeoutMs: p.timeoutMs || 180000,
          hasKey: !!(p.apiKey || (p.id === 'prov_server')),
          hasExtraHeaders: false,
          extraHeaderNames: []
        }))
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    throw new Error(`unexpected fetch ${url}`);
  };

  const { DnD } = loadConfig({ protocol: 'http:', fetch: fetchMock });
  const info = await DnD.ApiConfig.init();
  assert.equal(info.mode, 'server');
  assert.equal(info.configPath, 'config/providers.json');

  const listed = DnD.ApiConfig.list()[0];
  assert.equal(listed.hasKey, true);
  assert.equal(listed.apiKey, undefined);

  const profile = DnD.ApiConfig.resolve({ providerId: 'prov_server', model: 'deepseek-chat' });
  assert.equal(profile.transport, 'server');
  assert.equal(profile.providerId, 'prov_server');
  assert.equal(profile.apiKey, undefined);
  assert.equal(profile.extraHeaders && Object.keys(profile.extraHeaders).length, 0);
  assert.equal(profile.timeoutMs, 180000);
  assert.equal(profile.maxTokens, 0);
  const tuned = DnD.ApiConfig.resolve({
    providerId: 'prov_server',
    model: 'deepseek-chat',
    maxTokens: 0,
    reasoningEffort: 'high'
  });
  assert.equal(tuned.reasoningEffort, 'high');

  const longProfile = DnD.ApiConfig.resolve({ providerId: 'prov_server', model: 'deepseek-chat', timeoutMs: 600000 });
  assert.equal(longProfile.timeoutMs, 600000);

  await DnD.ApiConfig.saveProvider({
    id: 'prov_server',
    name: 'Server Provider',
    presetId: 'deepseek',
    kind: 'openai',
    baseUrl: 'https://api.deepseek.com',
    apiKey: 'sk-new-server-key',
    models: ['deepseek-chat', 'deepseek-reasoner']
  });
  const put = requests.find((r) => r.method === 'PUT').put;
  const edited = put.providers.find((p) => p.id === 'prov_server');
  assert.equal(edited.apiKey, 'sk-new-server-key');

  // The sanitized view never contains the key.
  assert.doesNotMatch(JSON.stringify(DnD.ApiConfig.list()), /sk-new-server-key/);
});

test('config: parseHeaders caps keys and values and rejects CRLF', () => {
  const { DnD } = loadConfig();
  const key = 'k'.repeat(200);
  const value = 'v'.repeat(3000);
  const capped = DnD.ApiConfig.parseHeaders({ [key]: value });
  const cappedKey = Object.keys(capped)[0];
  assert.equal(cappedKey.length, 120);
  assert.equal(capped[cappedKey].length, 2000);

  const crlf = DnD.ApiConfig.parseHeaders({ A: 'a\r\nb' });
  assert.equal(crlf.A, undefined);
});

test('config: core parseHeaders preserves shape and drops unsafe names', () => {
  const { DnD } = loadConfig();
  const parsed = DnD.parseHeaders({ A: '1', 'X-Key': 'v' });
  assert.equal(parsed.A, '1');
  assert.equal(parsed['X-Key'], 'v');

  const unsafe = DnD.parseHeaders(JSON.parse('{"__proto__":"x","constructor":"y","prototype":"z"}'));
  assert.equal(Object.prototype.hasOwnProperty.call(unsafe, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(unsafe, 'constructor'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(unsafe, 'prototype'), false);

  const lines = DnD.parseHeaders('A: 1\nB: 2');
  assert.equal(lines.A, '1');
  assert.equal(lines.B, '2');
  assert.equal(DnD.parseHeaders({ A: 'a\r\nb' }).A, undefined);
});
