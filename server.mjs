#!/usr/bin/env node
/**
 * server.mjs — zero-dependency local server for DnD Open Table.
 *
 *   node server.mjs            # http://127.0.0.1:8787
 *   node server.mjs --open    # also open the browser
 *   PORT=9000 node server.mjs
 *
 * It does three things:
 *   1. Serves dist/index.html.
 *   2. Stores API providers in config/providers.json (gitignored, mode 0600)
 *      and forwards chat/model requests with the key attached server-side.
 *      GET /api/config only returns sanitized metadata; keys never reach the
 *      browser in this mode.
 *   3. Provides /api/proxy for browser-mode chat APIs that lack CORS headers.
 *      The proxy is a dumb forwarder: it does not store keys or log bodies.
 *   4. Provides /api/search and /api/fetch for the scenario research agent.
 *      Only public http(s) pages on 80/443; private/reserved addresses and
 *      redirects into them are rejected. Keys are never involved.
 *
 * Bind address defaults to 127.0.0.1. Config/chat/model/proxy endpoints only
 * accept loopback + same-origin requests unless DND_ALLOW_REMOTE=1 is set
 * explicitly (not recommended: the proxy can reach arbitrary http(s) URLs).
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { handleLibrary, isLibraryLoopback } from './tools/library-http.mjs';
import { handleSaves, isSaveLoopback } from './tools/save-http.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist');
const INDEX = path.join(DIST, 'index.html');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const OPEN = process.argv.includes('--open');
const MAX_BODY = 4 * 1024 * 1024;
const MAX_RESPONSE = 12 * 1024 * 1024;
const TIMEOUT_MS = 180_000;
const ALLOW_REMOTE = process.env.DND_ALLOW_REMOTE === '1';
const CONFIG_FILE = process.env.DND_CONFIG
  ? path.resolve(ROOT, process.env.DND_CONFIG)
  : path.join(ROOT, 'config', 'providers.json');
const LIBRARY_ROOT = process.env.DND_LIBRARY_ROOT
  ? path.resolve(ROOT, process.env.DND_LIBRARY_ROOT)
  : path.join(ROOT, 'library');
const SAVE_ROOT = process.env.DND_SAVE_ROOT
  ? path.resolve(ROOT, process.env.DND_SAVE_ROOT)
  : path.join(ROOT, 'saves');
const MAX_PROVIDERS = 50;
const MAX_RESEARCH_BYTES = 2 * 1024 * 1024;
const RESEARCH_TIMEOUT_MS = 20000;
const SEARCH_RESULT_LIMIT = 8;

function ensureBuild() {
  if (fs.existsSync(INDEX)) return;
  console.log('server: dist/index.html missing — building first…');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'build.mjs')], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0 || !fs.existsSync(INDEX)) {
    console.error('server: build failed; run "node build.mjs" manually.');
    process.exit(1);
  }
}

function send(res, status, body, type = 'text/plain; charset=utf-8', extra = {}) {
  if (res.headersSent) return;
  res.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extra
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '')));
    req.on('error', reject);
  });
}

function cors(res) {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'content-type, authorization, x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access');
  res.setHeader('access-control-allow-methods', 'POST, GET, OPTIONS');
}

/* ------------------------------------------------------------------ */
/* API provider config + server-side chat forwarding                  */
/* ------------------------------------------------------------------ */

function isLoopback(req) {
  if (ALLOW_REMOTE) return true;
  const addr = req.socket.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function isSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // curl / non-browser clients
  try {
    const u = new URL(origin);
    return u.host.toLowerCase() === String(req.headers.host || '').toLowerCase();
  } catch {
    return false;
  }
}

function localApiGuard(req, res) {
  if (!isLoopback(req)) {
    send(res, 403, JSON.stringify({ error: 'local requests only' }), 'application/json');
    return false;
  }
  if (!isSameOrigin(req)) {
    send(res, 403, JSON.stringify({ error: 'cross-origin request refused' }), 'application/json');
    return false;
  }
  return true;
}

function normalizeHeaders(input) {
  const out = {};
  if (!input) return out;
  let source = input;
  if (typeof input === 'string') {
    const text = input.trim();
    if (!text) return out;
    try {
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return out;
      source = parsed;
    } catch {
      source = {};
      for (const line of text.split(/\r?\n/)) {
        const idx = line.indexOf(':');
        if (idx > 0) source[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
    }
  }
  if (typeof source !== 'object' || Array.isArray(source)) return out;
  let n = 0;
  for (const [rawKey, rawValue] of Object.entries(source)) {
    if (typeof rawValue !== 'string') continue;
    const key = rawKey.trim().slice(0, 120);
    const value = rawValue.trim().slice(0, 2000);
    const lower = key.toLowerCase();
    if (!key || /[\r\n]/.test(key) || /[\r\n]/.test(value)) continue;
    if (['host', 'content-length', 'connection', '__proto__', 'constructor', 'prototype'].includes(lower)) continue;
    out[key] = value;
    if (++n >= 30) break;
  }
  return out;
}

function normalizeProvider(raw, existing) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  if (!/^[A-Za-z0-9_.-]{1,80}$/.test(id)) return null;
  const baseUrl = String(raw.baseUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(baseUrl)) return null;
  try {
    const u = new URL(baseUrl);
    if (!u.hostname) return null;
  } catch {
    return null;
  }
  const kind = raw.kind === 'anthropic' ? 'anthropic' : 'openai';
  const name = (String(raw.name || id).replace(/[\r\n]/g, ' ').trim() || id).slice(0, 80);
  let apiKey = typeof raw.apiKey === 'string' ? raw.apiKey.replace(/[\r\n]/g, '').trim().slice(0, 4000) : '';
  if (!apiKey && !raw.clearKey && existing?.apiKey) apiKey = existing.apiKey;
  if (raw.clearKey) apiKey = '';
  let extraHeaders = existing?.extraHeaders || {};
  if (raw.extraHeaders !== undefined) extraHeaders = normalizeHeaders(raw.extraHeaders);
  if (raw.clearHeaders) extraHeaders = {};
  const models = [];
  for (const m of Array.isArray(raw.models) ? raw.models : []) {
    const value = String(m).trim().slice(0, 160);
    if (value && !models.includes(value)) models.push(value);
    if (models.length >= 200) break;
  }
  const timeout = Number(raw.timeoutMs);
  return {
    id,
    name,
    presetId: String(raw.presetId || '').slice(0, 80),
    kind,
    baseUrl,
    apiKey,
    extraHeaders,
    models,
    timeoutMs: Number.isFinite(timeout) ? Math.min(600000, Math.max(10000, Math.trunc(timeout))) : 180000,
    proxy: !!raw.proxy
  };
}

function sanitizeProvider(p) {
  return {
    id: p.id,
    name: p.name,
    presetId: p.presetId,
    kind: p.kind,
    baseUrl: p.baseUrl,
    models: p.models.slice(),
    timeoutMs: p.timeoutMs,
    proxy: p.proxy,
    hasKey: !!p.apiKey,
    hasExtraHeaders: Object.keys(p.extraHeaders || {}).length > 0,
    extraHeaderNames: Object.keys(p.extraHeaders || {})
  };
}

function loadProviders() {
  try {
    if (!fs.existsSync(CONFIG_FILE)) return { providers: [], error: null };
    const raw = fs.readFileSync(CONFIG_FILE, 'utf8').replace(/^\uFEFF/, '');
    const data = JSON.parse(raw);
    const list = Array.isArray(data?.providers) ? data.providers : (Array.isArray(data) ? data : []);
    return { providers: list.map((p) => normalizeProvider(p)).filter(Boolean), error: null };
  } catch (e) {
    return { providers: [], error: `读取 API 配置失败：${e.message}` };
  }
}

function saveProviders(providers) {
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true, mode: 0o700 });
  const tmp = `${CONFIG_FILE}.${process.pid}.tmp`;
  const body = JSON.stringify({
    format: 'dnd-open-api-config',
    version: 1,
    savedAt: new Date().toISOString(),
    providers
  }, null, 2) + '\n';
  fs.writeFileSync(tmp, body, { mode: 0o600 });
  fs.renameSync(tmp, CONFIG_FILE);
  try {
    fs.chmodSync(CONFIG_FILE, 0o600);
  } catch {
    // Windows does not implement POSIX modes.
  }
}

function configPayload() {
  const loaded = loadProviders();
  return {
    path: path.relative(ROOT, CONFIG_FILE).split(path.sep).join('/') || CONFIG_FILE,
    providers: loaded.providers.map(sanitizeProvider),
    error: loaded.error
  };
}

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return 'upstream';
  }
}

function providerSecrets(provider) {
  const out = [];
  if (provider?.apiKey) out.push(provider.apiKey);
  for (const value of Object.values(provider?.extraHeaders || {})) {
    if (typeof value === 'string') out.push(value);
  }
  return out.filter((s) => s.length >= 6);
}

function redactText(text, secrets) {
  let out = String(text == null ? '' : text);
  for (const secret of secrets || []) out = out.split(secret).join('[已隐藏]');
  return out;
}

function providerEndpoint(provider) {
  const base = provider.baseUrl.replace(/\/+$/, '');
  if (provider.kind === 'anthropic') {
    if (/\/v1\/messages$/i.test(base) || /\/messages$/i.test(base)) return base;
    if (/\/v1$/i.test(base)) return `${base}/messages`;
    return `${base}/v1/messages`;
  }
  if (/\/chat\/completions$/i.test(base)) return base;
  if (/\/responses$/i.test(base)) return base.replace(/\/responses$/i, '/chat/completions');
  return `${base}/chat/completions`;
}

function providerModelsUrl(provider) {
  let base = provider.baseUrl.replace(/\/+$/, '');
  if (provider.kind === 'anthropic') {
    base = base.replace(/\/v1\/messages$/i, '/v1').replace(/\/messages$/i, '');
    if (!/\/v\d+$/i.test(base)) base += '/v1';
    return `${base}/models`;
  }
  base = base.replace(/\/chat\/completions$/i, '').replace(/\/responses$/i, '');
  return `${base}/models`;
}

function providerHeaders(provider, withBody) {
  const headers = {
    ...(withBody ? { 'content-type': 'application/json' } : {}),
    ...(provider.extraHeaders || {})
  };
  if (provider.kind === 'anthropic') {
    if (provider.apiKey) headers['x-api-key'] = provider.apiKey;
    headers['anthropic-version'] = headers['anthropic-version'] || '2023-06-01';
  } else if (provider.apiKey) {
    headers.authorization = `Bearer ${provider.apiKey}`;
  }
  headers['user-agent'] = headers['user-agent'] || 'dnd-open-table-server/0.2';
  return headers;
}

async function handleConfig(req, res) {
  if (!localApiGuard(req, res)) return;
  if (req.method === 'GET') {
    return send(res, 200, JSON.stringify(configPayload()), 'application/json');
  }
  if (req.method !== 'PUT') {
    return send(res, 405, JSON.stringify({ error: 'GET or PUT only' }), 'application/json');
  }
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch (e) {
    return send(res, 400, JSON.stringify({ error: e.message }), 'application/json');
  }
  if (!Array.isArray(body?.providers)) {
    return send(res, 400, JSON.stringify({ error: 'providers must be an array' }), 'application/json');
  }
  if (body.providers.length > MAX_PROVIDERS) {
    return send(res, 400, JSON.stringify({ error: `too many providers (max ${MAX_PROVIDERS})` }), 'application/json');
  }
  const existing = new Map(loadProviders().providers.map((p) => [p.id, p]));
  const next = [];
  const ids = new Set();
  for (const raw of body.providers) {
    const provider = normalizeProvider(raw, existing.get(String(raw?.id || '')));
    if (!provider) {
      return send(res, 400, JSON.stringify({ error: 'invalid provider (id, baseUrl and kind are required)' }), 'application/json');
    }
    if (ids.has(provider.id)) {
      return send(res, 400, JSON.stringify({ error: `duplicate provider id: ${provider.id}` }), 'application/json');
    }
    ids.add(provider.id);
    next.push(provider);
  }
  try {
    saveProviders(next);
  } catch (e) {
    console.error(`config: write failed: ${e.message}`);
    return send(res, 500, JSON.stringify({ error: `cannot write config: ${e.message}` }), 'application/json');
  }
  console.log(`config: saved ${next.length} provider(s)`);
  return send(res, 200, JSON.stringify(configPayload()), 'application/json');
}

async function handleChat(req, res) {
  if (!localApiGuard(req, res)) return;
  if (req.method !== 'POST') {
    return send(res, 405, JSON.stringify({ error: 'POST only' }), 'application/json');
  }
  let payload;
  try {
    payload = JSON.parse(await readBody(req));
  } catch (e) {
    return send(res, 400, JSON.stringify({ error: e.message }), 'application/json');
  }
  const providerId = String(payload?.providerId || '');
  const body = payload?.body;
  if (!providerId || !body || typeof body !== 'object') {
    return send(res, 400, JSON.stringify({ error: 'providerId and body are required' }), 'application/json');
  }
  const { providers, error } = loadProviders();
  if (error) return send(res, 500, JSON.stringify({ error }), 'application/json');
  const provider = providers.find((p) => p.id === providerId);
  if (!provider) return send(res, 404, JSON.stringify({ error: 'provider not found' }), 'application/json');

  let url;
  try {
    url = providerEndpoint(provider);
  } catch (e) {
    return send(res, 400, JSON.stringify({ error: e.message }), 'application/json');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('upstream timeout')), provider.timeoutMs || TIMEOUT_MS);
  const started = Date.now();
  try {
    const upstream = await fetch(url, {
      method: 'POST',
      headers: providerHeaders(provider, true),
      body: JSON.stringify(body),
      signal: controller.signal
    });
    let buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.length > MAX_RESPONSE) {
      return send(res, 502, JSON.stringify({ error: 'upstream response too large' }), 'application/json');
    }
    const type = upstream.headers.get('content-type') || 'application/json';
    const secrets = providerSecrets(provider);
    if (secrets.length && /json|text|html|xml/i.test(type)) {
      // Defence in depth: some gateways echo request headers in error bodies.
      // Never let a server-side key come back to the browser.
      buf = Buffer.from(redactText(buf.toString('utf8'), secrets), 'utf8');
    }
    console.log(`chat: ${upstream.status} ${hostOf(url)} ${Date.now() - started}ms`);
    send(res, upstream.status, buf, type);
  } catch (e) {
    const msg = e?.name === 'AbortError' ? 'upstream timeout' : (e?.message || String(e));
    console.error(`chat: error ${hostOf(url)}: ${redactText(msg, providerSecrets(provider))}`);
    send(res, 502, JSON.stringify({ error: redactText(`upstream request failed: ${msg}`, providerSecrets(provider)) }), 'application/json');
  } finally {
    clearTimeout(timer);
  }
}

async function handleModels(req, res) {
  if (!localApiGuard(req, res)) return;
  if (req.method !== 'GET') {
    return send(res, 405, JSON.stringify({ error: 'GET only' }), 'application/json');
  }
  const url = new URL(req.url || '/', 'http://localhost');
  const providerId = url.searchParams.get('providerId') || '';
  const { providers, error } = loadProviders();
  if (error) return send(res, 500, JSON.stringify({ error }), 'application/json');
  const provider = providers.find((p) => p.id === providerId);
  if (!provider) return send(res, 404, JSON.stringify({ error: 'provider not found' }), 'application/json');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('upstream timeout')), 45000);
  try {
    const upstream = await fetch(providerModelsUrl(provider), {
      method: 'GET',
      headers: providerHeaders(provider, false),
      signal: controller.signal
    });
    const text = await upstream.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!upstream.ok) {
      const msg = data?.error?.message || data?.error || text.slice(0, 500) || upstream.statusText;
      return send(res, upstream.status, JSON.stringify({ error: redactText(`upstream ${upstream.status}: ${msg}`, providerSecrets(provider)) }), 'application/json');
    }
    const list = Array.isArray(data?.data) ? data.data : (Array.isArray(data?.models) ? data.models : []);
    const models = [];
    for (const item of list) {
      const id = typeof item === 'string' ? item : item?.id;
      if (id && !models.includes(String(id))) models.push(String(id));
      if (models.length >= 500) break;
    }
    console.log(`models: ${models.length} from ${hostOf(provider.baseUrl)}`);
    send(res, 200, JSON.stringify({ models }), 'application/json');
  } catch (e) {
    const msg = e?.name === 'AbortError' ? 'upstream timeout' : (e?.message || String(e));
    send(res, 502, JSON.stringify({ error: redactText(`models request failed: ${msg}`, providerSecrets(provider)) }), 'application/json');
  } finally {
    clearTimeout(timer);
  }
}

async function proxy(req, res) {
  if (!localApiGuard(req, res)) return;
  cors(res);
  if (req.method === 'OPTIONS') return send(res, 204, '');
  if (req.method !== 'POST') return send(res, 405, JSON.stringify({ error: 'POST only' }), 'application/json');

  let payload;
  try {
    payload = JSON.parse(await readBody(req));
  } catch (e) {
    return send(res, 400, JSON.stringify({ error: e.message }), 'application/json');
  }

  const { url, headers = {}, body } = payload || {};
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    return send(res, 400, JSON.stringify({ error: 'url must be an http(s) URL' }), 'application/json');
  }

  const outHeaders = {};
  for (const [k, v] of Object.entries(headers)) {
    if (typeof v !== 'string') continue;
    const key = k.toLowerCase();
    if (['host', 'content-length', 'connection', 'origin', 'referer'].includes(key)) continue;
    outHeaders[k] = v;
  }
  outHeaders['user-agent'] = outHeaders['user-agent'] || 'dnd-open-table-proxy/0.1';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('upstream timeout')), TIMEOUT_MS);
  const started = Date.now();

  try {
    const upstream = await fetch(url, {
      method: 'POST',
      headers: outHeaders,
      body: typeof body === 'string' ? body : JSON.stringify(body ?? {}),
      signal: controller.signal
    });
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.length > MAX_RESPONSE) {
      return send(res, 502, JSON.stringify({ error: 'upstream response too large' }), 'application/json');
    }
    const type = upstream.headers.get('content-type') || 'application/json';
    console.log(`proxy: ${upstream.status} ${hostOf(url)} ${Date.now() - started}ms`);
    send(res, upstream.status, buf, type);
  } catch (e) {
    const msg = e?.name === 'AbortError' ? 'upstream timeout' : (e?.message || String(e));
    console.error(`proxy: error ${hostOf(url)}: ${msg}`);
    send(res, 502, JSON.stringify({ error: `proxy: ${msg}` }), 'application/json');
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/* Scenario research: search + public page fetch                      */
/* ------------------------------------------------------------------ */

function ipv4Value(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function isPrivateIp(ip) {
  const kind = net.isIP(ip);
  if (kind === 4) {
    const value = ipv4Value(ip);
    if (value == null) return true;
    const inRange = (base, bits) => {
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      return (value & mask) === (ipv4Value(base) & mask);
    };
    return inRange('0.0.0.0', 8)
      || inRange('10.0.0.0', 8)
      || inRange('100.64.0.0', 10)
      || inRange('127.0.0.0', 8)
      || inRange('169.254.0.0', 16)
      || inRange('172.16.0.0', 12)
      || inRange('192.0.0.0', 24)
      || inRange('192.0.2.0', 24)
      || inRange('192.168.0.0', 16)
      || inRange('198.18.0.0', 15)
      || inRange('198.51.100.0', 24)
      || inRange('203.0.113.0', 24)
      || inRange('224.0.0.0', 4)
      || inRange('240.0.0.0', 4);
  }
  if (kind === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('::ffff:')) return isPrivateIp(lower.slice(7));
    return false;
  }
  return true;
}

async function validatePublicUrl(raw) {
  let url;
  try {
    url = new URL(String(raw || '').trim());
  } catch {
    throw new Error('URL 格式无效');
  }
  if (!/^https?:$/.test(url.protocol)) throw new Error('只允许 http(s) URL');
  if (url.username || url.password) throw new Error('URL 不能包含用户名或密码');
  const port = url.port ? Number(url.port) : (url.protocol === 'https:' ? 443 : 80);
  if (![80, 443].includes(port)) throw new Error('只允许 80/443 端口');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) throw new Error('URL 缺少主机名');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')
    || host.endsWith('.internal') || host === 'metadata.google.internal') {
    throw new Error('不允许访问本机或内网地址');
  }
  let addresses;
  try {
    addresses = await dns.lookup(host, { all: true, verbatim: true });
  } catch (e) {
    throw new Error(`无法解析主机名：${e?.code || e?.message || e}`);
  }
  if (!addresses.length) throw new Error('主机名没有解析结果');
  for (const item of addresses) {
    if (isPrivateIp(item.address)) throw new Error('不允许访问内网或保留地址');
  }
  url.hash = '';
  return url;
}

async function readLimitedBody(response, maxBytes) {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared && declared > maxBytes) throw new Error('响应体过大');
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('响应体过大');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

async function safeFetch(rawUrl, options = {}) {
  let current = await validatePublicUrl(rawUrl);
  const headers = {
    'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    'accept': 'text/html,application/xhtml+xml,text/plain,text/markdown;q=0.9,*/*;q=0.8',
    'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
    ...(options.headers || {})
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('research timeout')), options.timeoutMs || RESEARCH_TIMEOUT_MS);
  try {
    for (let hop = 0; hop < 4; hop++) {
      const response = await fetch(current, {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: controller.signal,
        // Some Windows/Node setups resolve IPv6 first and then time out even
        // though the host is reachable over IPv4.
        family: 4
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel().catch(() => {});
        const location = response.headers.get('location');
        if (!location) throw new Error('上游返回了没有 Location 的重定向');
        current = await validatePublicUrl(new URL(location, current).toString());
        continue;
      }
      if (!response.ok) throw new Error(`上游 HTTP ${response.status}`);
      const buffer = await readLimitedBody(response, options.maxBytes || MAX_RESEARCH_BYTES);
      return {
        url: current.toString(),
        contentType: (response.headers.get('content-type') || '').toLowerCase(),
        buffer
      };
    }
  } finally {
    clearTimeout(timer);
  }
  throw new Error('重定向次数过多');
}

function decodeEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'");
}

function stripTags(html) {
  return decodeEntities(String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function htmlToText(html) {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? stripTags(titleMatch[1]) : '';
  let text = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '\n')
    .replace(/<footer[\s\S]*?<\/footer>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|li|tr|h[1-6]|blockquote|pre)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ');
  text = decodeEntities(text)
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title, text };
}

function unwrapDuckDuckGo(url) {
  try {
    if (url.startsWith('//')) url = `https:${url}`;
    const parsed = new URL(url, 'https://duckduckgo.com');
    const target = parsed.searchParams.get('uddg');
    if (target) return decodeURIComponent(target);
    if (parsed.hostname.endsWith('duckduckgo.com') && parsed.pathname === '/l/') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function parseDuckDuckGo(html) {
  const results = [];
  const linkRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = linkRe.exec(html))) {
    const attrs = match[1];
    if (!/result__a|result-link/i.test(attrs)) continue;
    const hrefMatch = /\bhref\s*=\s*"([^"]+)"/i.exec(attrs) || /\bhref\s*=\s*'([^']+)'/i.exec(attrs);
    if (!hrefMatch) continue;
    const url = unwrapDuckDuckGo(decodeEntities(hrefMatch[1]));
    const title = stripTags(match[2]);
    if (!url || !title) continue;
    if (!/^https?:\/\//i.test(url)) continue;
    if (!results.some((r) => r.url === url)) results.push({ title, url, snippet: '' });
    if (results.length >= SEARCH_RESULT_LIMIT) break;
  }
  const snippetRe = /<(?:a|div|td)\b([^>]*(?:result__snippet|result-snippet)[^>]*)>([\s\S]*?)<\/(?:a|div|td)>/gi;
  let index = 0;
  while ((match = snippetRe.exec(html)) && index < results.length) {
    const snippet = stripTags(match[2]);
    if (snippet) results[index].snippet = snippet.slice(0, 500);
    index++;
  }
  return results;
}

async function searchWikipedia(query) {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=5&srsearch=${encodeURIComponent(query)}`;
  const fetched = await safeFetch(url, { maxBytes: 512 * 1024, timeoutMs: 12000 });
  const data = JSON.parse(fetched.buffer.toString('utf8'));
  const list = Array.isArray(data?.query?.search) ? data.query.search : [];
  return list.map((item) => ({
    title: item.title,
    url: `https://en.wikipedia.org/?curid=${item.pageid}`,
    snippet: stripTags(item.snippet || '').slice(0, 400),
    source: 'Wikipedia'
  }));
}

async function searchGitHub(query) {
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=5`;
  const fetched = await safeFetch(url, {
    maxBytes: 512 * 1024,
    timeoutMs: 12000,
    headers: { accept: 'application/vnd.github+json' }
  });
  const data = JSON.parse(fetched.buffer.toString('utf8'));
  const list = Array.isArray(data?.items) ? data.items : [];
  return list.map((item) => ({
    title: item.full_name || item.name || 'GitHub repository',
    url: item.html_url || '',
    snippet: [item.description || '', item.license?.spdx_id ? `License: ${item.license.spdx_id}` : ''].filter(Boolean).join(' · ').slice(0, 400),
    source: 'GitHub'
  })).filter((item) => item.url);
}

async function handleSearch(req, res) {
  if (!localApiGuard(req, res)) return;
  if (req.method !== 'GET') {
    return send(res, 405, JSON.stringify({ error: 'GET only' }), 'application/json');
  }
  const url = new URL(req.url || '/', 'http://localhost');
  const query = String(url.searchParams.get('q') || '').trim().slice(0, 200);
  if (query.length < 2) {
    return send(res, 400, JSON.stringify({ error: 'query too short' }), 'application/json');
  }
  const engines = [
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
    `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`
  ];
  let lastError = '';
  for (const target of engines) {
    try {
      const fetched = await safeFetch(target, { maxBytes: 2 * 1024 * 1024, timeoutMs: RESEARCH_TIMEOUT_MS });
      const text = fetched.buffer.toString('utf8');
      const results = parseDuckDuckGo(text);
      if (results.length) {
        console.log(`search: ${results.length} results for "${query.slice(0, 40)}"`);
        return send(res, 200, JSON.stringify({ query, results }), 'application/json');
      }
    } catch (e) {
      lastError = e?.message || String(e);
    }
  }
  const fallback = [];
  for (const search of [searchWikipedia, searchGitHub]) {
    try {
      const results = await search(query);
      for (const item of results) {
        if (!fallback.some((r) => r.url === item.url)) fallback.push(item);
        if (fallback.length >= SEARCH_RESULT_LIMIT) break;
      }
    } catch (e) {
      lastError = lastError || e?.message || String(e);
    }
    if (fallback.length >= SEARCH_RESULT_LIMIT) break;
  }
  if (fallback.length) {
    console.log(`search: ${fallback.length} fallback results for "${query.slice(0, 40)}"`);
    return send(res, 200, JSON.stringify({
      query,
      results: fallback,
      note: 'DuckDuckGo 不可用，已改用 Wikipedia / GitHub 公开搜索。'
    }), 'application/json');
  }
  console.log(`search: no results for "${query.slice(0, 40)}"${lastError ? ` (${lastError})` : ''}`);
  return send(res, 200, JSON.stringify({
    query,
    results: [],
    note: lastError ? `搜索服务暂时不可用：${lastError}` : '没有找到结果。'
  }), 'application/json');
}

async function handleFetchPage(req, res) {
  if (!localApiGuard(req, res)) return;
  if (req.method !== 'GET') {
    return send(res, 405, JSON.stringify({ error: 'GET only' }), 'application/json');
  }
  const url = new URL(req.url || '/', 'http://localhost');
  const target = String(url.searchParams.get('url') || '').trim();
  if (!target) return send(res, 400, JSON.stringify({ error: 'url is required' }), 'application/json');
  try {
    const fetched = await safeFetch(target, { maxBytes: MAX_RESEARCH_BYTES, timeoutMs: RESEARCH_TIMEOUT_MS });
    const type = fetched.contentType;
    if (/application\/pdf/i.test(type)) {
      return send(res, 415, JSON.stringify({ error: '服务端不解析 PDF；请下载后作为文件上传。' }), 'application/json');
    }
    if (!/text\/|html|xml|json|markdown/i.test(type)) {
      return send(res, 415, JSON.stringify({ error: `不支持的内容类型：${type || 'unknown'}` }), 'application/json');
    }
    const raw = fetched.buffer.toString('utf8');
    const isHtml = /html|xml/i.test(type);
    const parsed = isHtml ? htmlToText(raw) : { title: '', text: raw };
    const text = parsed.text.slice(0, 60000);
    console.log(`fetch: ${fetched.url} ${text.length} chars`);
    return send(res, 200, JSON.stringify({
      url: fetched.url,
      title: parsed.title,
      text,
      truncated: parsed.text.length > text.length
    }), 'application/json');
  } catch (e) {
    const msg = e?.name === 'AbortError' ? '请求超时' : (e?.message || String(e));
    return send(res, 502, JSON.stringify({ error: `读取页面失败：${msg}` }), 'application/json');
  }
}

function serveIndex(res) {
  try {
    const html = fs.readFileSync(INDEX);
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'self' 'unsafe-inline' data: blob:; connect-src *; img-src * data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; font-src 'self' data:"
    });
    res.end(html);
  } catch (e) {
    send(res, 500, `Cannot read dist/index.html: ${e.message}`);
  }
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    // non-fatal
  }
}

ensureBuild();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');

  if (url.pathname === '/api/health') {
    return send(res, 200, JSON.stringify({
      ok: true,
      app: 'dnd-open-table',
      version: JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version,
      proxy: true,
      config: true,
      research: true,
      library: true,
      saves: true
    }), 'application/json');
  }
  if (url.pathname === '/api/config') {
    return handleConfig(req, res);
  }
  if (url.pathname === '/api/search') {
    return handleSearch(req, res);
  }
  if (url.pathname === '/api/fetch') {
    return handleFetchPage(req, res);
  }
  if (url.pathname === '/api/chat') {
    return handleChat(req, res);
  }
  if (url.pathname === '/api/models') {
    return handleModels(req, res);
  }
  if (url.pathname === '/api/proxy') {
    return proxy(req, res);
  }
  if (url.pathname === '/api/library' || url.pathname.startsWith('/api/library/')) {
    if (!isLibraryLoopback(req)) {
      return send(res, 403, JSON.stringify({ error: 'library is local-only' }), 'application/json');
    }
    if (!localApiGuard(req, res)) return;
    return handleLibrary(req, res, { root: LIBRARY_ROOT });
  }
  if (url.pathname === '/api/saves' || url.pathname.startsWith('/api/saves/')) {
    if (!isSaveLoopback(req)) {
      return send(res, 403, JSON.stringify({ error: 'saves are local-only' }), 'application/json');
    }
    if (!localApiGuard(req, res)) return;
    return handleSaves(req, res, { root: SAVE_ROOT });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, 'Method not allowed');
  }
  if (url.pathname === '/favicon.ico') {
    res.writeHead(204);
    return res.end();
  }
  if (url.pathname === '/' || url.pathname === '/index.html') {
    return serveIndex(res);
  }
  // Single-file app: everything else is the app shell too. This keeps deep
  // links working if the HTML is served by a static host.
  return serveIndex(res);
});

server.listen(PORT, HOST, () => {
  const shownHost = HOST === '0.0.0.0' ? 'localhost' : HOST;
  const shown = `http://${shownHost}:${PORT}/`;
  console.log(`DnD Open Table running at ${shown}`);
  console.log('  proxy: POST /api/proxy (enabled)');
  console.log(`  api config: ${CONFIG_FILE}${fs.existsSync(CONFIG_FILE) ? '' : ' (not created yet)'}`);
  console.log('  stop: Ctrl+C');
  if (OPEN) openBrowser(shown);
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`server: port ${PORT} is already in use. Try: $env:PORT=8788; node server.mjs`);
  } else {
    console.error(`server: ${e.message}`);
  }
  process.exit(1);
});
