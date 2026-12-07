/*
 * DnD Open Table — API adapters
 * Supports OpenAI-compatible chat completions and Anthropic Messages.
 * No SDK, no dependencies. Optional same-origin proxy for CORS.
 */
(function (global) {
  'use strict';

  const DnD = global.DnD || (global.DnD = {});
  const parseHeaders = DnD.parseHeaders;

  class APIError extends Error {
    constructor(message, options) {
      super(message);
      this.name = 'APIError';
      this.status = options?.status || 0;
      this.details = options?.details || '';
      this.url = options?.url || '';
      this.kind = options?.kind || 'api';
      this.cause = options?.cause;
    }
  }

  function textOf(content) {
    if (content == null) return '';
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      return content.map((part) => {
        if (typeof part === 'string') return part;
        if (part?.type === 'text') return part.text || '';
        if (part?.text) return part.text;
        return '';
      }).join('');
    }
    if (typeof content === 'object' && content.text) return String(content.text);
    return String(content);
  }

  function normalizeProfile(raw) {
    const p = raw || {};
    const provider = p.kind === 'anthropic' || p.provider === 'anthropic' ? 'anthropic' : 'openai';
    let baseUrl = String(p.baseUrl || '').trim().replace(/\/+$/, '');
    return {
      provider,
      kind: provider,
      providerId: String(p.providerId || '').trim(),
      transport: p.transport === 'server' ? 'server' : 'direct',
      baseUrl,
      apiKey: String(p.apiKey || '').trim(),
      model: String(p.model || '').trim(),
      temperature: Number.isFinite(Number(p.temperature)) ? Number(p.temperature) : 0.8,
      maxTokens: Number.isFinite(Number(p.maxTokens)) ? Math.max(0, Math.trunc(Number(p.maxTokens))) : 0,
      reasoningEffort: ['minimal', 'low', 'medium', 'high'].includes(p.reasoningEffort) ? p.reasoningEffort : '',
      toolMode: ['native', 'text', 'auto', 'none'].includes(p.toolMode) ? p.toolMode : 'native',
      proxy: !!p.proxy,
      proxyUrl: String(p.proxyUrl || '/api/proxy').trim() || '/api/proxy',
      extraHeaders: parseHeaders(p.extraHeaders),
      timeoutMs: Number.isFinite(Number(p.timeoutMs)) ? Math.max(10000, Math.trunc(Number(p.timeoutMs))) : 180000
    };
  }

  function openAIEndpoint(profile) {
    const base = String(profile.baseUrl || '').replace(/\/+$/, '');
    if (!base) throw new APIError('未配置 API Base URL', { kind: 'config' });
    if (/\/chat\/completions$/i.test(base)) return base;
    if (/\/responses$/i.test(base)) return base.replace(/\/responses$/i, '/chat/completions');
    return `${base}/chat/completions`;
  }

  function anthropicEndpoint(profile) {
    const base = String(profile.baseUrl || '').replace(/\/+$/, '');
    if (!base) throw new APIError('未配置 API Base URL', { kind: 'config' });
    if (/\/v1\/messages$/i.test(base) || /\/messages$/i.test(base)) return base;
    if (/\/v1$/i.test(base)) return `${base}/messages`;
    return `${base}/v1/messages`;
  }

  function modelsEndpoint(profile) {
    let base = String(profile.baseUrl || '').replace(/\/+$/, '');
    if (!base) throw new APIError('未配置 API Base URL', { kind: 'config' });
    if (profile.provider === 'anthropic') {
      base = base.replace(/\/v1\/messages$/i, '/v1').replace(/\/messages$/i, '');
      if (!/\/v\d+$/i.test(base)) base += '/v1';
      return `${base}/models`;
    }
    base = base.replace(/\/chat\/completions$/i, '').replace(/\/responses$/i, '');
    return `${base}/models`;
  }

  function providerLabel(profile) {
    if (profile.transport === 'server') return '本地服务';
    return profile.provider === 'anthropic' ? 'Anthropic' : 'OpenAI-compatible';
  }

  const errorRedactor = { fn: null };

  function setRedactor(fn) {
    errorRedactor.fn = typeof fn === 'function' ? fn : null;
  }

  function redactSecrets(text, secrets) {
    let out = String(text == null ? '' : text);
    for (const secret of secrets || []) {
      const s = String(secret || '');
      if (s.length >= 6) out = out.split(s).join('[已隐藏]');
    }
    return out;
  }

  function profileSecrets(profile) {
    const out = [];
    if (profile?.apiKey) out.push(profile.apiKey);
    for (const v of Object.values(profile?.extraHeaders || {})) {
      if (typeof v === 'string') out.push(v);
    }
    return out;
  }

  function headersFor(profile) {
    const headers = {
      'content-type': 'application/json',
      ...profile.extraHeaders
    };
    if (profile.provider === 'anthropic') {
      if (profile.apiKey) headers['x-api-key'] = profile.apiKey;
      headers['anthropic-version'] = headers['anthropic-version'] || '2023-06-01';
      // Required when calling api.anthropic.com from a browser without a proxy.
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
    } else if (profile.apiKey) {
      headers.authorization = `Bearer ${profile.apiKey}`;
    }
    return headers;
  }

  async function readJsonResponse(response) {
    const rawText = await response.text();
    let data = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = null;
    }
    return { rawText, data };
  }

  async function withRequestTimeout(profile, options, url, request) {
    const signal = options?.signal;
    const controller = new AbortController();
    const timeoutMs = profile.timeoutMs || 180000;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      return await request(controller.signal);
    } catch (e) {
      if (e instanceof APIError) throw e;
      if (e?.name === 'AbortError') {
        if (timedOut) throw new APIError(`请求超时（${Math.round(timeoutMs / 1000)} 秒）`, { kind: 'timeout', url, cause: e });
        throw new APIError('请求已取消', { kind: 'aborted', url, cause: e });
      }
      throw e;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  async function withRetry(options, url, request) {
    const retries = options?.retries ?? 2;
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (options?.signal?.aborted) throw new APIError('请求已取消', { kind: 'aborted', url });
      try {
        return await request();
      } catch (e) {
        lastError = e;
        const retryable = e?.status === 429 || (e?.status >= 500 && e?.status <= 599) || e?.kind === 'timeout';
        if (!retryable || attempt === retries) throw e;
        await new Promise((resolve) => setTimeout(resolve, 900 * (attempt + 1)));
      }
    }
    throw lastError;
  }

  async function postJson(profile, url, body, options) {
    const headers = headersFor(profile);
    const payload = JSON.stringify(body);
    try {
      const { response, rawText, data } = await withRequestTimeout(profile, options, url, async (signal) => {
        let response;
        if (profile.proxy) {
          if (typeof location !== 'undefined' && location.protocol === 'file:') {
            throw new APIError('file:// 页面无法使用相对路径的本地代理。请运行 npm start，然后从 http://127.0.0.1:8787/ 打开；或关闭代理并用支持 CORS 的 API。', { kind: 'config', url });
          }
          const proxyUrl = profile.proxyUrl || '/api/proxy';
          response = await fetch(proxyUrl, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ url, headers, body: payload }),
            signal
          });
        } else {
          response = await fetch(url, {
            method: 'POST',
            headers,
            body: payload,
            signal
          });
        }
        const parsed = await readJsonResponse(response);
        return { response, ...parsed };
      });

      if (!response.ok) {
        const secrets = profileSecrets(profile);
        const apiMessage = redactSecrets(data?.error?.message || data?.message || rawText.slice(0, 800) || response.statusText, secrets);
        throw new APIError(`${providerLabel(profile)} API ${response.status}: ${apiMessage}`, {
          status: response.status,
          details: redactSecrets(rawText.slice(0, 2000), secrets),
          url,
          kind: 'http'
        });
      }
      if (!data) {
        throw new APIError(`${providerLabel(profile)} API 返回了非 JSON 内容（可能是代理错误页）`, {
          status: response.status,
          details: redactSecrets(rawText.slice(0, 2000), profileSecrets(profile)),
          url,
          kind: 'parse'
        });
      }
      return data;
    } catch (e) {
      if (e instanceof APIError) throw e;
      throw new APIError(`网络请求失败：${e?.message || e}。如果 API 不支持浏览器 CORS，请运行 npm start 使用本地服务模式，或在 API 配置的供应商里勾选“通过 /api/proxy 转发”。`, {
        kind: 'network',
        url,
        cause: e
      });
    }
  }

  function postWithRetry(profile, url, body, options) {
    return withRetry(options, url, () => postJson(profile, url, body, options));
  }

  async function postServerJson(profile, body, options) {
    if (typeof location !== 'undefined' && location.protocol === 'file:') {
      throw new APIError('浏览器模式无法调用本地服务。请运行 npm start，并从 http://127.0.0.1:8787/ 打开。', { kind: 'config' });
    }
    if (!profile.providerId) {
      throw new APIError('请求缺少 providerId；API 配置可能已过期，请在 API 配置页重新选择供应商。', { kind: 'config' });
    }
    const url = '/api/chat';
    try {
      const { response, rawText, data } = await withRequestTimeout(profile, options, url, async (signal) => {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ providerId: profile.providerId, body }),
          signal
        });
        const parsed = await readJsonResponse(response);
        return { response, ...parsed };
      });
      if (!response.ok) {
        const apiMessage = data?.error?.message || data?.error || data?.message || rawText.slice(0, 800) || response.statusText;
        throw new APIError(`本地服务 API ${response.status}: ${apiMessage}`, {
          status: response.status,
          details: String(rawText).slice(0, 2000),
          url,
          kind: 'http'
        });
      }
      if (!data) {
        throw new APIError('本地服务返回了非 JSON 内容；检查 server.mjs 是否在运行。', {
          status: response.status,
          details: String(rawText).slice(0, 2000),
          url,
          kind: 'parse'
        });
      }
      return data;
    } catch (e) {
      if (e instanceof APIError) throw e;
      throw new APIError(`本地服务请求失败：${e?.message || e}。确认 npm start 仍在运行。`, {
        kind: 'network',
        url,
        cause: e
      });
    }
  }

  function postServerWithRetry(profile, body, options) {
    return withRetry(options, '/api/chat', () => postServerJson(profile, body, options));
  }

  function legacyFunctionCall(message) {
    if (!message?.function_call) return [];
    return [{
      id: `call_${Date.now().toString(36)}`,
      type: 'function',
      function: {
        name: message.function_call.name,
        arguments: typeof message.function_call.arguments === 'string'
          ? message.function_call.arguments
          : JSON.stringify(message.function_call.arguments || {})
      }
    }];
  }

  const PROMPT_CACHE_MARKER = '\n<!-- DND-CACHE-BREAK -->\n';

  function stripPromptCacheMarker(text) {
    return String(text || '').split(PROMPT_CACHE_MARKER).join('\n\n');
  }

  function buildOpenAIBody(profile, messages, options) {
    const maxTokens = options?.maxTokens ?? profile.maxTokens;
    const body = {
      model: profile.model,
      messages: (messages || []).map((m) => {
        if (m.role !== 'system') return m;
        const content = stripPromptCacheMarker(textOf(m.content));
        if (content === textOf(m.content)) return m;
        return { ...m, content };
      }),
      temperature: profile.temperature,
      stream: false
    };
    if (maxTokens > 0) body.max_tokens = maxTokens;
    if (profile.reasoningEffort) body.reasoning_effort = profile.reasoningEffort;
    if (options?.tools?.length) {
      body.tools = options.tools;
      body.tool_choice = options.toolChoice || 'auto';
    }
    return body;
  }

  function reasoningSegments(value, kind) {
    const out = [];
    const walk = (node, label) => {
      if (node == null) return;
      if (typeof node === 'string') {
        const text = node.trim();
        if (text) out.push({ kind: label, text });
        return;
      }
      if (Array.isArray(node)) {
        for (const item of node) walk(item, label);
        return;
      }
      if (typeof node === 'object') {
        for (const key of ['text', 'thinking', 'content', 'summary']) {
          const child = node[key];
          if (typeof child === 'string' && child.trim()) out.push({ kind: label, text: child.trim() });
          else if (child && typeof child === 'object') walk(child, label);
        }
      }
    };
    walk(value, kind);
    return out;
  }

  function dedupeReasoning(parts) {
    const seen = new Set();
    return parts.filter((part) => {
      const text = String(part?.text || '').trim();
      if (!text || seen.has(text)) return false;
      seen.add(text);
      part.text = text;
      return true;
    });
  }

  function contentReasoningSegments(text) {
    const out = [];
    const re = /<think(?:ing)?>([\s\S]*?)<\/think(?:ing)?>/gi;
    let match;
    while ((match = re.exec(String(text || '')))) {
      const value = match[1].trim();
      if (value) out.push({ kind: 'content_tag', text: value });
    }
    return out;
  }

  function parseOpenAIResponse(data, profile) {
    const choice = data?.choices?.[0];
    if (!choice) {
      const msg = data?.error?.message || data?.message || JSON.stringify(data).slice(0, 600);
      throw new APIError(`API 返回中没有 choices：${msg}`, {
        details: redactSecrets(JSON.stringify(data).slice(0, 2000), profileSecrets(profile))
      });
    }
    const message = choice.message || {};
    const content = textOf(message.content);
    const toolCalls = (Array.isArray(message.tool_calls) ? message.tool_calls : []).map((tc) => ({
      id: tc.id || `call_${Math.random().toString(36).slice(2, 10)}`,
      type: 'function',
      function: {
        name: tc.function?.name || tc.name || '',
        arguments: typeof tc.function?.arguments === 'string'
          ? tc.function.arguments
          : JSON.stringify(tc.function?.arguments ?? {})
      }
    })).filter((tc) => tc.function.name);
    if (!toolCalls.length) toolCalls.push(...legacyFunctionCall(message));
    const reasoning = dedupeReasoning([
      ...reasoningSegments(message.reasoning_content, 'reasoning_content'),
      ...reasoningSegments(message.reasoning, 'reasoning'),
      ...reasoningSegments(message.thinking, 'thinking'),
      ...reasoningSegments(message.analysis, 'analysis'),
      ...contentReasoningSegments(content)
    ]);
    return {
      content,
      toolCalls,
      reasoning,
      finishReason: choice.finish_reason || null,
      usage: data.usage || null,
      raw: data,
      provider: 'openai'
    };
  }

  async function callOpenAI(profile, messages, options) {
    const url = openAIEndpoint(profile);
    const body = buildOpenAIBody(profile, messages, options);
    const data = await postWithRetry(profile, url, body, options);
    return parseOpenAIResponse(data, profile);
  }

  function convertToAnthropic(messages) {
    const systemParts = [];
    const out = [];

    const appendText = (role, text) => {
      if (!text) return;
      const last = out[out.length - 1];
      if (last && last.role === role) {
        if (typeof last.content === 'string') last.content = `${last.content}\n\n${text}`;
        else last.content.push({ type: 'text', text });
      } else {
        out.push({ role, content: text });
      }
    };

    for (const m of messages || []) {
      if (m.role === 'system') {
        systemParts.push(textOf(m.content));
        continue;
      }      if (m.role === 'user') {
        appendText('user', textOf(m.content));
        continue;
      }
      if (m.role === 'assistant') {
        const blocks = [];
        const text = textOf(m.content);
        if (text) blocks.push({ type: 'text', text });
        for (const tc of m.tool_calls || []) {
          let input = {};
          try {
            input = typeof tc.function?.arguments === 'string' ? JSON.parse(tc.function.arguments || '{}') : (tc.function?.arguments || {});
          } catch {
            input = { _raw: tc.function?.arguments || '' };
          }
          blocks.push({
            type: 'tool_use',
            id: tc.id || `tool_${Math.random().toString(36).slice(2, 10)}`,
            name: tc.function?.name || 'unknown',
            input
          });
        }
        if (!blocks.length) blocks.push({ type: 'text', text: '(continuing)' });
        const last = out[out.length - 1];
        if (last && last.role === 'assistant') {
          if (typeof last.content === 'string') last.content = [{ type: 'text', text: last.content }, ...blocks];
          else last.content.push(...blocks);
        } else {
          out.push({ role: 'assistant', content: blocks });
        }
        continue;
      }
      if (m.role === 'tool') {
        const block = { type: 'tool_result', tool_use_id: m.tool_call_id, content: textOf(m.content) };
        const last = out[out.length - 1];
        if (last && last.role === 'user' && Array.isArray(last.content) && last.content.every((b) => b.type === 'tool_result')) {
          last.content.push(block);
        } else {
          out.push({ role: 'user', content: [block] });
        }
      }
    }

    for (const m of out) {
      if (typeof m.content === 'string' && !m.content.trim()) m.content = '(empty)';
    }
    const joined = systemParts.filter(Boolean).join('\n\n');
    const hasMarker = systemParts.some((part) => part.includes(PROMPT_CACHE_MARKER));
    if (!hasMarker) return { system: joined, messages: out };
    const system = [];
    for (const part of systemParts) {
      const pieces = String(part).split(PROMPT_CACHE_MARKER);
      pieces.forEach((piece, index) => {
        const text = piece.trim();
        if (!text) return;
        const block = { type: 'text', text };
        if (index === 0 && pieces.length > 1) block.cache_control = { type: 'ephemeral' };
        system.push(block);
      });
    }
    return { system, messages: out };
  }

  function buildAnthropicBody(profile, messages, options) {
    const converted = convertToAnthropic(messages);
    if (converted.messages[0]?.role === 'assistant') {
      converted.messages.unshift({ role: 'user', content: '(continuing)' });
    }
    const body = {
      model: profile.model,
      max_tokens: options?.maxTokens || profile.maxTokens || 8192,
      temperature: profile.temperature,
      messages: converted.messages
    };
    if (converted.system && (!Array.isArray(converted.system) || converted.system.length)) body.system = converted.system;
    if (options?.tools?.length) {
      body.tools = options.tools.map((t) => ({
        name: t.function.name,
        description: t.function.description,
        input_schema: t.function.parameters || { type: 'object', properties: {} }
      }));
      if (Array.isArray(converted.system) && converted.system.some((block) => block.cache_control)) {
        body.tools[body.tools.length - 1].cache_control = { type: 'ephemeral' };
      }
      if (options.toolChoice) body.tool_choice = { type: 'auto' };
    }
    return body;
  }

  function parseAnthropicResponse(data, profile) {
    const blocks = Array.isArray(data?.content) ? data.content : [];
    if (!blocks.length && data?.error) {
      const msg = data.error.message || JSON.stringify(data.error);
      throw new APIError(`Anthropic API 返回错误：${redactSecrets(msg, profileSecrets(profile))}`, {
        details: redactSecrets(JSON.stringify(data).slice(0, 2000), profileSecrets(profile))
      });
    }
    const content = blocks.filter((b) => b.type === 'text').map((b) => b.text || '').join('');
    const toolCalls = blocks.filter((b) => b.type === 'tool_use').map((b) => ({
      id: b.id || `call_${Math.random().toString(36).slice(2, 10)}`,
      type: 'function',
      function: {
        name: b.name,
        arguments: JSON.stringify(b.input ?? {})
      }
    }));
    const reasoning = dedupeReasoning([
      ...blocks
        .filter((block) => block.type === 'thinking' && block.thinking)
        .map((block) => ({ kind: 'anthropic_thinking', text: String(block.thinking).trim() })),
      ...blocks
        .filter((block) => block.type === 'redacted_thinking')
        .map(() => ({ kind: 'redacted_thinking', text: '[redacted]' }))
    ]);
    return {
      content,
      toolCalls,
      reasoning,
      finishReason: data?.stop_reason || null,
      usage: data?.usage || null,
      raw: data,
      provider: 'anthropic'
    };
  }

  async function callAnthropic(profile, messages, options) {
    const url = anthropicEndpoint(profile);
    const body = buildAnthropicBody(profile, messages, options);
    const data = await postWithRetry(profile, url, body, options);
    return parseAnthropicResponse(data, profile);
  }

  async function chat(profile, messages, options) {
    const p = normalizeProfile(profile);
    if (!p.model) throw new APIError('未配置模型名称（model）', { kind: 'config' });
    if (p.transport !== 'server' && !p.baseUrl) throw new APIError('未配置 API Base URL', { kind: 'config' });
    if (p.transport === 'server') {
      if (p.provider === 'anthropic') {
        const body = buildAnthropicBody(p, messages, options);
        const data = await postServerWithRetry(p, body, options);
        return parseAnthropicResponse(data, p);
      }
      const body = buildOpenAIBody(p, messages, options);
      const data = await postServerWithRetry(p, body, options);
      return parseOpenAIResponse(data, p);
    }
    if (p.provider === 'anthropic') return callAnthropic(p, messages, options);
    return callOpenAI(p, messages, options);
  }

  async function listModels(profile) {
    const p = normalizeProfile(profile);
    if (p.transport === 'server') {
      if (!p.providerId) throw new APIError('请求缺少 providerId', { kind: 'config' });
      if (typeof location !== 'undefined' && location.protocol === 'file:') {
        throw new APIError('浏览器模式无法调用本地服务。', { kind: 'config' });
      }
      const response = await fetch(`/api/models?providerId=${encodeURIComponent(p.providerId)}`, { cache: 'no-store' });
      const text = await response.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (!response.ok) {
        const msg = data?.error || data?.message || text.slice(0, 500) || response.statusText;
        throw new APIError(`获取模型列表失败（${response.status}）：${msg}`, { status: response.status, kind: 'http' });
      }
      return Array.isArray(data?.models) ? data.models.map(String) : [];
    }

    const url = modelsEndpoint(p);
    const headers = headersFor(p);
    let response;
    try {
      response = await fetch(url, { method: 'GET', headers });
    } catch (e) {
      throw new APIError(`获取模型列表失败：${e?.message || e}。若接口不支持浏览器 CORS，请改用本地服务模式。`, { kind: 'network' });
    }
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!response.ok) {
      const msg = data?.error?.message || data?.message || text.slice(0, 500) || response.statusText;
      throw new APIError(`获取模型列表失败（${response.status}）：${redactSecrets(msg, profileSecrets(p))}`, { status: response.status, kind: 'http' });
    }
    const raw = Array.isArray(data?.data) ? data.data : (Array.isArray(data?.models) ? data.models : []);
    return raw.map((m) => (typeof m === 'string' ? m : m?.id)).filter(Boolean).map(String);
  }

  // Reasoning models can spend an entire small budget on hidden reasoning and
  // return empty content. Give connection tests enough room to reach the answer.
  const TEST_MAX_TOKENS = 512;

  async function testConnection(profile) {
    const p = normalizeProfile(profile);
    const result = await chat(p, [
      { role: 'user', content: 'Reply with the single word OK. Do not add anything else.' }
    ], { tools: null, maxTokens: TEST_MAX_TOKENS });
    return {
      ok: true,
      content: (result.content || '').trim(),
      provider: result.provider,
      model: p.model,
      usage: result.usage
    };
  }

  function estimateTokens(text) {
    const s = String(text || '');
    // Rough: Latin ~4 chars/token; CJK ~1.6 chars/token. This is only a UI hint.
    let cjk = 0;
    let other = 0;
    for (const ch of s) {
      if (/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/.test(ch)) cjk++;
      else other++;
    }
    return Math.ceil(cjk / 1.6 + other / 4);
  }

  function friendlyError(error) {
    let out;
    if (!(error instanceof APIError)) out = String(error?.message || error);
    else if (error.kind === 'network') out = `${error.message}`;
    else if (error.status === 401 || error.status === 403) {
      out = `API 拒绝了凭证（${error.status}）。检查 API Key、权限和 Base URL。\n${error.message}`;
    } else if (error.status === 404) {
      out = `找不到 API 端点（404）。检查 Base URL 和模型名。\n${error.message}`;
    } else if (error.status === 429) {
      out = `API 限流或额度不足（429）。稍后重试、换模型或检查余额。\n${error.message}`;
    } else if (error.status >= 500) {
      out = `API 服务端错误（${error.status}）。可以稍后重试。\n${error.message}`;
    } else {
      out = error.message;
    }
    return errorRedactor.fn ? errorRedactor.fn(out) : out;
  }

  DnD.API = {
    APIError,
    TEST_MAX_TOKENS,
    normalizeProfile,
    openAIEndpoint,
    anthropicEndpoint,
    modelsEndpoint,
    headersFor,
    convertToAnthropic,
    buildOpenAIBody,
    buildAnthropicBody,
    stripPromptCacheMarker,
    PROMPT_CACHE_MARKER,
    parseOpenAIResponse,
    parseAnthropicResponse,
    chat,
    listModels,
    testConnection,
    estimateTokens,
    friendlyError,
    setRedactor,
    redactSecrets,
    parseHeaders,
    textOf
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
