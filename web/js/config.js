/*
 * DnD Open Table — API provider presets and configuration.
 * MIT License. No dependencies.
 *
 * Security boundary
 * -----------------
 * - server mode (served by server.mjs): keys live only in
 *   config/providers.json on disk. This module receives sanitized provider
 *   metadata; server.mjs attaches the key when it forwards a request.
 * - browser mode (file:// or a plain static host): keys live in a dedicated
 *   localStorage vault. They are never written into game state, prompts,
 *   chat logs, diagnostics or save exports.
 * - "profile" objects returned by resolve() contain only request fields. In
 *   server mode they never contain a key at all; in browser mode the key is
 *   read from the vault at request time.
 */
(function (global) {
  'use strict';

  const DnD = global.DnD || (global.DnD = {});

  const VAULT_KEY = 'dnd-open.providers.v1';
  const LEGACY_SETTINGS_KEY = 'dnd-open.settings.v1';

  /* ------------------------------------------------------------------ */
  /* Presets                                                            */
  /* ------------------------------------------------------------------ */

  const PRESETS = [
    {
      id: 'openai',
      name: 'OpenAI',
      kind: 'openai',
      group: '国际',
      baseUrl: 'https://api.openai.com/v1',
      models: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4o-mini', 'o4-mini'],
      keyUrl: 'https://platform.openai.com/api-keys',
      note: '原生 function calling；模型名以账号可用为准。'
    },
    {
      id: 'anthropic',
      name: 'Anthropic Claude',
      kind: 'anthropic',
      group: '国际',
      baseUrl: 'https://api.anthropic.com',
      models: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-3-5-haiku-latest'],
      keyUrl: 'https://console.anthropic.com/settings/keys',
      note: 'Anthropic Messages API，原生 tool_use。'
    },
    {
      id: 'gemini',
      name: 'Google Gemini',
      kind: 'openai',
      group: '国际',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'],
      keyUrl: 'https://aistudio.google.com/app/apikey',
      note: '使用 Gemini 的 OpenAI 兼容端点。'
    },
    {
      id: 'deepseek',
      name: 'DeepSeek 深度求索',
      kind: 'openai',
      group: '中国',
      baseUrl: 'https://api.deepseek.com',
      models: ['deepseek-chat', 'deepseek-reasoner'],
      keyUrl: 'https://platform.deepseek.com/api_keys',
      note: 'OpenAI 兼容；reasoner 模型可能较慢。'
    },
    {
      id: 'openrouter',
      name: 'OpenRouter',
      kind: 'openai',
      group: '聚合',
      baseUrl: 'https://openrouter.ai/api/v1',
      models: [],
      keyUrl: 'https://openrouter.ai/keys',
      note: '一个 key 路由多家模型；模型名如 anthropic/claude-sonnet-4.5。'
    },
    {
      id: 'moonshot',
      name: 'Moonshot Kimi 月之暗面',
      kind: 'openai',
      group: '中国',
      baseUrl: 'https://api.moonshot.cn/v1',
      models: ['kimi-k2-0711-preview', 'moonshot-v1-128k', 'moonshot-v1-32k'],
      keyUrl: 'https://platform.moonshot.cn/console/api-keys',
      note: 'OpenAI 兼容。'
    },
    {
      id: 'zhipu',
      name: 'Zhipu GLM 智谱',
      kind: 'openai',
      group: '中国',
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      models: ['glm-4.5', 'glm-4.5-air', 'glm-4-plus'],
      keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
      note: 'OpenAI 兼容的 v4 端点。'
    },
    {
      id: 'qwen',
      name: 'Alibaba Qwen 通义千问',
      kind: 'openai',
      group: '中国',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      models: ['qwen-plus', 'qwen-max', 'qwen-turbo'],
      keyUrl: 'https://bailian.console.aliyun.com/',
      note: 'DashScope 的 OpenAI 兼容模式。'
    },
    {
      id: 'siliconflow',
      name: 'SiliconFlow 硅基流动',
      kind: 'openai',
      group: '中国',
      baseUrl: 'https://api.siliconflow.cn/v1',
      models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen3-235B-A22B'],
      keyUrl: 'https://cloud.siliconflow.cn/account/ak',
      note: 'OpenAI 兼容的聚合平台。'
    },
    {
      id: 'groq',
      name: 'Groq',
      kind: 'openai',
      group: '国际',
      baseUrl: 'https://api.groq.com/openai/v1',
      models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
      keyUrl: 'https://console.groq.com/keys',
      note: '低延迟推理。'
    },
    {
      id: 'xai',
      name: 'xAI Grok',
      kind: 'openai',
      group: '国际',
      baseUrl: 'https://api.x.ai/v1',
      models: ['grok-4', 'grok-3', 'grok-3-mini'],
      keyUrl: 'https://console.x.ai',
      note: 'OpenAI 兼容。'
    },
    {
      id: 'mistral',
      name: 'Mistral AI',
      kind: 'openai',
      group: '国际',
      baseUrl: 'https://api.mistral.ai/v1',
      models: ['mistral-large-latest', 'mistral-small-latest'],
      keyUrl: 'https://console.mistral.ai/api-keys',
      note: 'OpenAI 兼容。'
    },
    {
      id: 'together',
      name: 'Together AI',
      kind: 'openai',
      group: '聚合',
      baseUrl: 'https://api.together.xyz/v1',
      models: ['meta-llama/Llama-3.3-70B-Instruct-Turbo'],
      keyUrl: 'https://api.together.ai/settings/api-keys',
      note: '开源模型托管。'
    },
    {
      id: 'fireworks',
      name: 'Fireworks AI',
      kind: 'openai',
      group: '聚合',
      baseUrl: 'https://api.fireworks.ai/inference/v1',
      models: ['accounts/fireworks/models/llama-v3p3-70b-instruct'],
      keyUrl: 'https://fireworks.ai/account/api-keys',
      note: 'OpenAI 兼容。'
    },
    {
      id: 'cerebras',
      name: 'Cerebras',
      kind: 'openai',
      group: '国际',
      baseUrl: 'https://api.cerebras.ai/v1',
      models: ['llama-3.3-70b'],
      keyUrl: 'https://cloud.cerebras.ai',
      note: 'OpenAI 兼容。'
    },
    {
      id: 'mock',
      name: 'Mock API（本地测试）',
      kind: 'openai',
      group: '本地',
      baseUrl: 'http://127.0.0.1:8899/v1',
      models: ['mock-dm', 'mock-player', 'mock-text'],
      keyUrl: '',
      note: '先运行 npm run mock；无需真实 key，可测试 DM、玩家和剧本专家界面。'
    },
    {
      id: 'ollama',
      name: 'Ollama（本地）',
      kind: 'openai',
      group: '本地',
      baseUrl: 'http://localhost:11434/v1',
      models: ['qwen3', 'llama3.1', 'gemma3'],
      keyUrl: 'https://ollama.com',
      note: '本地运行，通常不需要 key；注意浏览器 CORS。'
    },
    {
      id: 'lmstudio',
      name: 'LM Studio（本地）',
      kind: 'openai',
      group: '本地',
      baseUrl: 'http://localhost:1234/v1',
      models: ['local-model'],
      keyUrl: 'https://lmstudio.ai',
      note: '本地 OpenAI 兼容服务。'
    },
    {
      id: 'vllm',
      name: 'vLLM（本地）',
      kind: 'openai',
      group: '本地',
      baseUrl: 'http://localhost:8000/v1',
      models: [],
      keyUrl: 'https://docs.vllm.ai',
      note: '本地部署的 OpenAI 兼容端点。'
    },
    {
      id: 'custom-openai',
      name: '自定义 OpenAI 兼容',
      kind: 'openai',
      group: '自定义',
      baseUrl: '',
      models: [],
      keyUrl: '',
      note: '任何实现 /chat/completions 的服务。'
    },
    {
      id: 'custom-anthropic',
      name: '自定义 Anthropic 兼容',
      kind: 'anthropic',
      group: '自定义',
      baseUrl: '',
      models: [],
      keyUrl: '',
      note: '任何实现 /v1/messages 的服务。'
    }
  ];

  const PRESET_BY_ID = new Map(PRESETS.map((p) => [p.id, p]));

  /* ------------------------------------------------------------------ */
  /* Small helpers                                                      */
  /* ------------------------------------------------------------------ */

  const state = {
    initialized: false,
    mode: 'browser',
    server: false,
    configPath: '',
    providers: [],
    error: ''
  };

  function nowId(prefix) {
    try {
      const bytes = new Uint8Array(5);
      global.crypto.getRandomValues(bytes);
      return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
    } catch {
      return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    }
  }

  function str(value, max) {
    const s = value == null ? '' : String(value).trim();
    return max ? s.slice(0, max) : s;
  }

  function clamp(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function parseHeaders(input) {
    if (!input) return {};
    const out = {};
    const add = (key, value) => {
      const k = str(key, 120);
      const lower = k.toLowerCase();
      if (!k || ['__proto__', 'constructor', 'prototype'].includes(lower)) return;
      if (typeof value !== 'string' || /[\r\n]/.test(value)) return;
      out[k] = str(value, 2000);
    };
    if (typeof input === 'object') {
      for (const [k, v] of Object.entries(input)) add(k, v);
      return out;
    }
    const text = String(input).trim();
    if (!text) return {};
    try {
      const obj = JSON.parse(text);
      if (!obj || typeof obj !== 'object') return out;
      for (const [k, v] of Object.entries(obj)) add(k, v);
      return out;
    } catch {
      for (const line of text.split(/\r?\n/)) {
        const idx = line.indexOf(':');
        if (idx > 0) add(line.slice(0, idx), line.slice(idx + 1));
      }
      return out;
    }
  }

  function uniqueModels(list) {
    const out = [];
    for (const raw of Array.isArray(list) ? list : []) {
      const value = str(raw, 160);
      if (value && !out.includes(value)) out.push(value);
      if (out.length >= 200) break;
    }
    return out;
  }

  function normalizeProvider(raw) {
    const p = raw || {};
    const kind = p.kind === 'anthropic' || p.provider === 'anthropic' ? 'anthropic' : 'openai';
    return {
      id: str(p.id, 80) || nowId('prov'),
      name: str(p.name, 80).replace(/[\r\n]/g, ' ') || '未命名供应商',
      presetId: str(p.presetId, 80),
      kind,
      baseUrl: str(p.baseUrl, 500).replace(/\/+$/, ''),
      apiKey: typeof p.apiKey === 'string' ? p.apiKey.replace(/[\r\n]/g, '').trim().slice(0, 4000) : '',
      extraHeaders: parseHeaders(p.extraHeaders),
      models: uniqueModels(p.models),
      timeoutMs: clamp(p.timeoutMs, 10000, 600000, 180000),
      proxy: !!p.proxy
    };
  }

  function sanitizeProvider(p) {
    const n = normalizeProvider(p);
    const headerNames = Object.keys(n.extraHeaders);
    const extraHeaderNames = headerNames.length
      ? headerNames
      : (Array.isArray(p?.extraHeaderNames) ? p.extraHeaderNames.map(String) : []);
    return {
      id: n.id,
      name: n.name,
      presetId: n.presetId,
      kind: n.kind,
      baseUrl: n.baseUrl,
      models: n.models.slice(),
      timeoutMs: n.timeoutMs,
      proxy: n.proxy,
      hasKey: !!n.apiKey || p?.hasKey === true,
      hasExtraHeaders: headerNames.length > 0 || !!p?.hasExtraHeaders,
      extraHeaderNames
    };
  }

  /* ------------------------------------------------------------------ */
  /* Browser vault                                                      */
  /* ------------------------------------------------------------------ */

  function readVault() {
    try {
      const raw = global.localStorage?.getItem(VAULT_KEY);
      if (!raw) return [];
      const data = JSON.parse(raw);
      const list = Array.isArray(data?.providers) ? data.providers : [];
      return list.map(normalizeProvider);
    } catch {
      return [];
    }
  }

  function writeVault(providers) {
    const data = {
      format: 'dnd-open-api-providers',
      version: 1,
      savedAt: new Date().toISOString(),
      providers: providers.map(normalizeProvider)
    };
    global.localStorage?.setItem(VAULT_KEY, JSON.stringify(data));
  }

  function secretValues() {
    // Always include the browser vault, even in server mode: stale browser
    // secrets may still exist from an earlier session, and export scrubbing
    // must remove them from text too. These values are never sent anywhere.
    const out = [];
    for (const p of readVault()) {
      if (p.apiKey) out.push(p.apiKey);
      for (const v of Object.values(p.extraHeaders || {})) if (v) out.push(v);
    }
    return out;
  }

  function redact(text) {
    let out = String(text == null ? '' : text);
    for (const secret of secretValues()) {
      if (secret && secret.length >= 6) out = out.split(secret).join('[已隐藏]');
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Server transport                                                   */
  /* ------------------------------------------------------------------ */

  function timeoutSignal(ms) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    return { signal: controller.signal, done: () => clearTimeout(timer) };
  }

  async function fetchJson(url, options, timeoutMs) {
    const t = timeoutSignal(timeoutMs || 12000);
    try {
      const res = await global.fetch(url, {
        ...(options || {}),
        cache: 'no-store',
        credentials: 'same-origin',
        signal: t.signal
      });
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (!res.ok) {
        throw new Error(data?.error || data?.message || `HTTP ${res.status}`);
      }
      return data;
    } finally {
      t.done();
    }
  }

  async function detectServer() {
    if (!global.location || global.location.protocol === 'file:') return false;
    try {
      const health = await fetchJson('/api/health', { method: 'GET' }, 1500);
      return !!(health && health.app === 'dnd-open-table' && health.config === true);
    } catch {
      return false;
    }
  }

  async function refresh() {
    if (state.mode === 'server') {
      const data = await fetchJson('/api/config', { method: 'GET' }, 12000);
      state.configPath = data?.path || state.configPath || 'config/providers.json';
      state.providers = Array.isArray(data?.providers) ? data.providers.map(sanitizeProvider) : [];
      state.error = data?.error || '';
    } else {
      state.providers = readVault().map(sanitizeProvider);
      state.error = '';
    }
    return state.providers.slice();
  }

  async function init() {
    if (state.initialized) return info();
    state.error = '';
    if (await detectServer()) {
      state.mode = 'server';
      state.server = true;
      try {
        await refresh();
      } catch (e) {
        // Stay in server mode: keys live on disk, so silently falling back to
        // browser mode would lose every provider. Surface the error instead.
        state.providers = [];
        state.error = `本地服务配置读取失败：${e?.message || e}`;
      }
    } else {
      state.mode = 'browser';
      state.server = false;
      try {
        state.providers = readVault().map(sanitizeProvider);
      } catch (e) {
        state.providers = [];
        state.error = e?.message || String(e);
      }
    }
    state.initialized = true;
    return info();
  }

  function info() {
    return {
      initialized: state.initialized,
      mode: state.mode,
      server: state.server,
      configPath: state.configPath,
      error: state.error,
      count: state.providers.length
    };
  }

  function list() {
    return state.providers.map((p) => ({ ...p, models: p.models.slice(), extraHeaderNames: (p.extraHeaderNames || []).slice() }));
  }

  function get(id) {
    return state.providers.find((p) => p.id === id) || null;
  }

  function preset(id) {
    return PRESET_BY_ID.get(id) || null;
  }

  function kindLabel(kind) {
    return kind === 'anthropic' ? 'Anthropic Messages' : 'OpenAI 兼容';
  }

  async function saveProvider(input) {
    const p = normalizeProvider(input);
    if (!p.name) throw new Error('供应商名称不能为空');
    if (!/^https?:\/\//i.test(p.baseUrl)) throw new Error('Base URL 必须是 http(s) 地址');
    try {
      if (!new URL(p.baseUrl).hostname) throw new Error('empty host');
    } catch {
      throw new Error('Base URL 不是有效地址');
    }
    if (state.mode === 'server') {
      const current = await refresh();
      const payload = current.map((x) => ({
        id: x.id,
        name: x.name,
        presetId: x.presetId,
        kind: x.kind,
        baseUrl: x.baseUrl,
        models: x.models,
        timeoutMs: x.timeoutMs,
        proxy: x.proxy
      }));
      const idx = payload.findIndex((x) => x.id === p.id);
      const edited = {
        id: p.id,
        name: p.name,
        presetId: p.presetId,
        kind: p.kind,
        baseUrl: p.baseUrl,
        models: p.models,
        timeoutMs: p.timeoutMs,
        proxy: p.proxy
      };
      if (typeof input.apiKey === 'string' && input.apiKey.trim()) edited.apiKey = input.apiKey.trim();
      if (input.clearKey) edited.clearKey = true;
      if (input.extraHeaders !== undefined) edited.extraHeaders = parseHeaders(input.extraHeaders);
      if (input.clearHeaders) edited.clearHeaders = true;
      if (idx >= 0) payload[idx] = edited;
      else payload.push(edited);
      const data = await fetchJson('/api/config', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ providers: payload })
      }, 15000);
      state.configPath = data?.path || state.configPath;
      state.providers = Array.isArray(data?.providers) ? data.providers.map(sanitizeProvider) : [];
      state.error = data?.error || '';
      return get(p.id);
    }

    const raw = readVault();
    const idx = raw.findIndex((x) => x.id === p.id);
    const old = idx >= 0 ? raw[idx] : null;
    const next = {
      ...p,
      apiKey: typeof input.apiKey === 'string' && input.apiKey.trim()
        ? input.apiKey.trim()
        : (old?.apiKey || ''),
      extraHeaders: input.clearHeaders
        ? {}
        : (input.extraHeaders !== undefined ? parseHeaders(input.extraHeaders) : (old?.extraHeaders || {}))
    };
    if (input.clearKey) next.apiKey = '';
    if (idx >= 0) raw[idx] = next;
    else raw.push(next);
    writeVault(raw);
    state.providers = readVault().map(sanitizeProvider);
    return get(p.id);
  }

  async function deleteProvider(id) {
    if (state.mode === 'server') {
      const current = await refresh();
      const payload = current.filter((p) => p.id !== id).map((p) => ({
        id: p.id,
        name: p.name,
        presetId: p.presetId,
        kind: p.kind,
        baseUrl: p.baseUrl,
        models: p.models,
        timeoutMs: p.timeoutMs,
        proxy: p.proxy
      }));
      const data = await fetchJson('/api/config', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ providers: payload })
      }, 15000);
      state.providers = Array.isArray(data?.providers) ? data.providers.map(sanitizeProvider) : [];
      state.error = data?.error || '';
    } else {
      writeVault(readVault().filter((p) => p.id !== id));
      state.providers = readVault().map(sanitizeProvider);
    }
    return true;
  }

  async function fetchModels(id) {
    const provider = get(id);
    if (!provider) throw new Error('供应商不存在');
    let models = [];
    if (state.mode === 'server') {
      const data = await fetchJson(`/api/models?providerId=${encodeURIComponent(id)}`, { method: 'GET' }, 45000);
      models = uniqueModels(data?.models);
    } else {
      const profile = resolve({ providerId: id, model: 'model-list' });
      if (!profile) throw new Error('供应商不存在');
      models = uniqueModels(await DnD.API.listModels(profile));
    }
    if (models.length) await saveProvider({ ...provider, models });
    return models;
  }

  /* ------------------------------------------------------------------ */
  /* Bindings / request profiles                                        */
  /* ------------------------------------------------------------------ */

  function bindingModel(binding, provider) {
    const explicit = str(binding?.model, 160);
    if (explicit) return explicit;
    return provider?.models?.[0] || '';
  }

  function resolve(binding) {
    const provider = get(binding?.providerId);
    if (!provider) return null;
    const profile = {
      provider: provider.kind,
      kind: provider.kind,
      providerId: provider.id,
      providerName: provider.name,
      baseUrl: provider.baseUrl,
      model: bindingModel(binding, provider),
      temperature: clamp(binding?.temperature, 0, 2, 0.8),
      maxTokens: clamp(binding?.maxTokens, 1, 32000, 1600),
      toolMode: ['native', 'text', 'auto', 'none'].includes(binding?.toolMode) ? binding.toolMode : 'auto',
      timeoutMs: clamp(binding?.timeoutMs, 10000, 600000, provider.timeoutMs || 180000),
      transport: state.mode === 'server' ? 'server' : 'direct',
      proxy: false,
      extraHeaders: {}
    };
    if (state.mode === 'browser') {
      const raw = readVault().find((p) => p.id === provider.id);
      if (raw) {
        profile.apiKey = raw.apiKey;
        profile.extraHeaders = raw.extraHeaders || {};
        profile.proxy = !!raw.proxy;
      }
    }
    return profile;
  }

  function isReady(binding) {
    const provider = get(binding?.providerId);
    if (!provider) return false;
    return !!(provider.baseUrl && bindingModel(binding, provider));
  }

  function hasKey(id) {
    const provider = get(id);
    return !!(provider && provider.hasKey);
  }

  function modelSuggestions() {
    const out = [];
    for (const p of state.providers) {
      for (const m of p.models || []) {
        if (!out.includes(m)) out.push(m);
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Legacy migration                                                   */
  /* ------------------------------------------------------------------ */

  function legacyCandidate(profile, role) {
    if (!profile || !profile.baseUrl) return null;
    const kind = profile.provider === 'anthropic' ? 'anthropic' : 'openai';
    const baseUrl = str(profile.baseUrl, 500).replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(baseUrl)) return null;
    try {
      if (!new URL(baseUrl).hostname) return null;
    } catch {
      return null;
    }
    return {
      id: '',
      name: role === 'dm' ? '旧版 DM API' : '旧版玩家 API',
      presetId: '',
      kind,
      baseUrl,
      apiKey: str(profile.apiKey, 2000),
      extraHeaders: parseHeaders(profile.extraHeaders),
      models: profile.model ? [str(profile.model, 160)] : [],
      timeoutMs: clamp(profile.timeoutMs, 10000, 600000, 180000),
      proxy: !!profile.proxy,
      legacyRole: role
    };
  }

  async function importLegacy(legacyApi) {
    if (!legacyApi || typeof legacyApi !== 'object') return null;
    const candidates = [legacyCandidate(legacyApi.dm, 'dm'), legacyCandidate(legacyApi.player, 'player')].filter(Boolean);
    if (!candidates.length) return null;
    const current = await refresh();
    const mapping = { dm: null, player: null };
    const toAdd = [];
    for (const cand of candidates) {
      const match = current.find((p) => p.kind === cand.kind
        && p.baseUrl.replace(/\/+$/, '') === cand.baseUrl
        && (p.hasKey || !cand.apiKey));
      if (match) {
        mapping[cand.legacyRole] = { providerId: match.id, model: cand.models[0] || '' };
        continue;
      }
      const existingAdd = toAdd.find((p) => p.kind === cand.kind && p.baseUrl === cand.baseUrl);
      if (existingAdd) {
        for (const model of cand.models) {
          if (model && !existingAdd.models.includes(model)) existingAdd.models.push(model);
        }
        mapping[cand.legacyRole] = { providerId: existingAdd.id, model: cand.models[0] || '' };
        continue;
      }
      cand.id = nowId('prov');
      toAdd.push(cand);
      mapping[cand.legacyRole] = { providerId: cand.id, model: cand.models[0] || '' };
    }
    if (toAdd.length) {
      if (state.mode === 'server') {
        const payload = current.map((p) => ({
          id: p.id, name: p.name, presetId: p.presetId, kind: p.kind,
          baseUrl: p.baseUrl, models: p.models, timeoutMs: p.timeoutMs, proxy: p.proxy
        }));
        for (const p of toAdd) payload.push({ ...p, legacyRole: undefined });
        const data = await fetchJson('/api/config', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ providers: payload })
        }, 15000);
        state.providers = Array.isArray(data?.providers) ? data.providers.map(sanitizeProvider) : state.providers;
        state.configPath = data?.path || state.configPath;
      } else {
        const raw = readVault();
        raw.push(...toAdd);
        writeVault(raw);
        state.providers = readVault().map(sanitizeProvider);
      }
    }
    return mapping;
  }

  /* ------------------------------------------------------------------ */
  /* Misc                                                               */
  /* ------------------------------------------------------------------ */

  function clearBrowserVault() {
    try {
      global.localStorage?.removeItem(VAULT_KEY);
    } catch {
      /* ignore */
    }
    if (state.mode === 'browser') state.providers = [];
  }

  function legacySettingsKey() {
    return LEGACY_SETTINGS_KEY;
  }

  DnD.ApiConfig = {
    PRESETS,
    preset,
    kindLabel,
    init,
    info,
    list,
    get,
    refresh,
    saveProvider,
    deleteProvider,
    fetchModels,
    resolve,
    isReady,
    hasKey,
    modelSuggestions,
    importLegacy,
    clearBrowserVault,
    redact,
    secretValues,
    normalizeProvider,
    sanitizeProvider,
    parseHeaders,
    legacySettingsKey,
    VAULT_KEY
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
