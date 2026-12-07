import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { DnD, context } = loadCore({
  AbortController,
  fetch: () => Promise.reject(new Error('network disabled in this test')),
});
vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', 'api.js'), 'utf8'), context);

test('api: normalizes profiles and endpoints', () => {
  const openai = DnD.API.normalizeProfile({
    provider: 'openai',
    baseUrl: 'https://example.test/v1/',
    model: 'mock',
    temperature: '0.5',
    maxTokens: '123',
    extraHeaders: '{"HTTP-Referer":"https://table.test"}'
  });
  assert.equal(openai.baseUrl, 'https://example.test/v1');
  assert.equal(openai.temperature, 0.5);
  assert.equal(openai.maxTokens, 123);
  assert.equal(openai.extraHeaders['HTTP-Referer'], 'https://table.test');
  assert.equal(DnD.API.openAIEndpoint(openai), 'https://example.test/v1/chat/completions');
  assert.equal(DnD.API.openAIEndpoint({ ...openai, baseUrl: 'https://x.test/chat/completions' }), 'https://x.test/chat/completions');

  const anthropic = DnD.API.normalizeProfile({ provider: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude' });
  assert.equal(DnD.API.anthropicEndpoint(anthropic), 'https://api.anthropic.com/v1/messages');
  assert.equal(DnD.API.anthropicEndpoint({ ...anthropic, baseUrl: 'https://api.anthropic.com/v1' }), 'https://api.anthropic.com/v1/messages');
  assert.equal(DnD.API.anthropicEndpoint({ ...anthropic, baseUrl: 'https://proxy.test/v1/messages' }), 'https://proxy.test/v1/messages');
});

test('api: converts OpenAI-shaped tool messages to Anthropic blocks', () => {
  const converted = DnD.API.convertToAnthropic([
    { role: 'system', content: 'You are a DM.' },
    { role: 'user', content: 'Roll.' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'roll_dice', arguments: '{"expression":"1d20"}' } }] },
    { role: 'tool', tool_call_id: 'call_1', content: '1d20 12 => 12' }
  ]);
  assert.equal(converted.system, 'You are a DM.');
  assert.equal(converted.messages[0].role, 'user');
  assert.equal(converted.messages[1].role, 'assistant');
  assert.equal(converted.messages[1].content[0].type, 'tool_use');
  assert.equal(converted.messages[1].content[0].name, 'roll_dice');
  assert.deepEqual(JSON.parse(JSON.stringify(converted.messages[1].content[0].input)), { expression: '1d20' });
  assert.equal(converted.messages[2].role, 'user');
  assert.equal(converted.messages[2].content[0].type, 'tool_result');
  assert.equal(converted.messages[2].content[0].tool_use_id, 'call_1');
});

test('api: cache marker splits Anthropic system blocks and is stripped for OpenAI', () => {
  const marker = DnD.PROMPT_CACHE_MARKER;
  const converted = DnD.API.convertToAnthropic([
    { role: 'system', content: `STABLE_PROMPT${marker}DYNAMIC_STATE` },
    { role: 'user', content: 'Hello' }
  ]);
  assert.ok(Array.isArray(converted.system));
  assert.equal(converted.system.length, 2);
  assert.match(converted.system[0].text, /STABLE_PROMPT/);
  assert.deepEqual(JSON.parse(JSON.stringify(converted.system[0].cache_control)), { type: 'ephemeral' });
  assert.match(converted.system[1].text, /DYNAMIC_STATE/);
  assert.equal(converted.system[1].cache_control, undefined);

  const anthropicBody = DnD.API.buildAnthropicBody(
    { model: 'claude', maxTokens: 100, temperature: 0.2 },
    [{ role: 'system', content: `STABLE_PROMPT${marker}DYNAMIC_STATE` }, { role: 'user', content: 'Hello' }],
    { tools: [{ function: { name: 'roll_dice', description: 'roll', parameters: { type: 'object', properties: {} } } }] }
  );
  assert.ok(Array.isArray(anthropicBody.system));
  assert.deepEqual(JSON.parse(JSON.stringify(anthropicBody.tools.at(-1).cache_control)), { type: 'ephemeral' });

  const openaiBody = DnD.API.buildOpenAIBody(
    { model: 'gpt', maxTokens: 100, temperature: 0.2 },
    [{ role: 'system', content: `STABLE_PROMPT${marker}DYNAMIC_STATE` }],
    {}
  );
  assert.doesNotMatch(openaiBody.messages[0].content, /DND-CACHE-BREAK/);
  assert.match(openaiBody.messages[0].content, /STABLE_PROMPT/);
  assert.match(openaiBody.messages[0].content, /DYNAMIC_STATE/);
});

test('api: zero max tokens is omitted and reasoning effort is forwarded', () => {
  const openai = DnD.API.buildOpenAIBody(
    { model: 'gpt', maxTokens: 0, temperature: 0.2, reasoningEffort: 'high' },
    [{ role: 'user', content: 'Hello' }],
    {}
  );
  assert.equal(openai.max_tokens, undefined);
  assert.equal(openai.reasoning_effort, 'high');

  const anthropic = DnD.API.buildAnthropicBody(
    { model: 'claude', maxTokens: 0, temperature: 0.2 },
    [{ role: 'user', content: 'Hello' }],
    {}
  );
  assert.equal(anthropic.max_tokens, 8192);
  assert.equal(anthropic.reasoning_effort, undefined);
});

test('api: friendly errors do not leak stack traces', () => {
  const err = new DnD.API.APIError('API 401: bad key', { status: 401, details: 'x' });
  const message = DnD.API.friendlyError(err);
  assert.match(message, /401/);
  assert.match(message, /API Key/);
  assert.doesNotMatch(message, /at Object/);
});

test('api: estimates tokens for mixed CJK/Latin text', () => {
  assert.ok(DnD.API.estimateTokens('hello world') >= 2);
  assert.ok(DnD.API.estimateTokens('你好世界') >= 2);
  assert.ok(DnD.API.estimateTokens('') === 0);
});

test('api: server transport sends providerId and no credentials', async () => {
  const calls = [];
  const { context: ctx } = loadCore({
    location: { protocol: 'http:' },
    fetch: async (url, options = {}) => {
      calls.push({ url, options });
      if (url === '/api/chat') {
        return new Response(JSON.stringify({
          choices: [{ message: { content: 'hello from server' }, finish_reason: 'stop' }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url === '/api/models?providerId=prov_1') {
        return new Response(JSON.stringify({ models: ['model-a', 'model-b'] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      throw new Error(`unexpected ${url}`);
    }
  });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', 'api.js'), 'utf8'), ctx);
  const API = ctx.DnD.API;
  const result = await API.chat({
    provider: 'openai',
    providerId: 'prov_1',
    transport: 'server',
    model: 'model-a',
    temperature: 0.4,
    maxTokens: 100
  }, [{ role: 'user', content: 'hi' }]);
  assert.equal(result.content, 'hello from server');
  assert.equal(calls[0].url, '/api/chat');
  const sent = JSON.parse(calls[0].options.body);
  assert.equal(sent.providerId, 'prov_1');
  assert.equal(sent.body.model, 'model-a');
  assert.equal(sent.body.messages[0].content, 'hi');
  assert.equal(calls[0].options.headers.authorization, undefined);
  assert.equal(calls[0].options.headers['x-api-key'], undefined);

  const models = await API.listModels({ provider: 'openai', providerId: 'prov_1', transport: 'server', model: 'x' });
  assert.deepEqual(models, ['model-a', 'model-b']);
});

test('api: connection test budgets enough tokens for reasoning models', async () => {
  let sentBody = null;
  const { context: ctx } = loadCore({
    fetch: async (url, options = {}) => {
      sentBody = JSON.parse(options.body);
      return new Response(JSON.stringify({
        choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }]
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
  });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', 'api.js'), 'utf8'), ctx);
  const API = ctx.DnD.API;
  assert.ok(API.TEST_MAX_TOKENS >= 256);
  const result = await API.testConnection({
    provider: 'openai',
    baseUrl: 'https://example.test/v1',
    model: 'a-reasoning-model',
    temperature: 0.5,
    maxTokens: 20
  });
  assert.equal(result.content, 'OK');
  assert.equal(sentBody.max_tokens, API.TEST_MAX_TOKENS);
});

test('api: redacts secrets from error text', () => {
  const text = 'bad key sk-1234567890 and header-secret';
  const out = DnD.API.redactSecrets(text, ['sk-1234567890', 'header-secret']);
  assert.equal(out, 'bad key [已隐藏] and [已隐藏]');
  DnD.API.setRedactor((s) => DnD.API.redactSecrets(s, ['sk-1234567890']));
  assert.doesNotMatch(DnD.API.friendlyError(new Error('sk-1234567890 leaked')), /sk-1234567890/);
  DnD.API.setRedactor(null);
});

test('api: parses OpenAI reasoning fields and content tags', () => {
  const result = DnD.API.parseOpenAIResponse({
    choices: [{
      message: {
        content: '<thinking>first plan</thinking>Visible answer',
        reasoning_content: 'second plan',
        reasoning: [{ text: 'third plan' }]
      },
      finish_reason: 'stop'
    }]
  }, { provider: 'openai', model: 'mock' });
  assert.deepEqual(Array.from(result.reasoning, (part) => part.text), ['second plan', 'third plan', 'first plan']);
  assert.ok(Array.from(result.reasoning).every((part) => part.text));
});

test('api: dedupes identical reasoning and recurses nested objects', () => {
  const result = DnD.API.parseOpenAIResponse({
    choices: [{
      message: {
        content: '<thinking>same</thinking>',
        reasoning_content: 'same',
        reasoning: { text: '', content: [{ text: 'nested' }] }
      },
      finish_reason: 'stop'
    }]
  }, { provider: 'openai', model: 'mock' });
  assert.deepEqual(Array.from(result.reasoning, (part) => part.text), ['same', 'nested']);
});

test('api: parses Anthropic thinking blocks and redacted markers', () => {
  const result = DnD.API.parseAnthropicResponse({
    content: [
      { type: 'thinking', thinking: 'step one' },
      { type: 'redacted_thinking', data: 'encrypted' },
      { type: 'text', text: 'Visible answer' }
    ],
    stop_reason: 'end_turn'
  }, { provider: 'anthropic', model: 'mock' });
  assert.deepEqual(Array.from(result.reasoning, (part) => part.kind), ['anthropic_thinking', 'redacted_thinking']);
  assert.deepEqual(Array.from(result.reasoning, (part) => part.text), ['step one', '[redacted]']);
});

test('api: parseHeaders does not truncate long provider headers', () => {
  const key = 'k'.repeat(200);
  const value = 'v'.repeat(3000);
  const parsed = DnD.API.parseHeaders({ [key]: value });
  const parsedKey = Object.keys(parsed)[0];
  assert.equal(parsedKey.length, 200);
  assert.equal(parsed[parsedKey].length, 3000);
});
