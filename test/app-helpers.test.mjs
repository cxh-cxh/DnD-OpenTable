import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'web', 'js', 'app');

const files = Object.fromEntries(fs.readdirSync(APP)
  .filter((name) => name.endsWith('.js'))
  .map((name) => [name, fs.readFileSync(path.join(APP, name), 'utf8')]));

function declares(source, name) {
  return new RegExp(`function\\s+${name}\\s*\\(`).test(source || '');
}

function owners(name) {
  return Object.entries(files)
    .filter(([, source]) => declares(source, name))
    .map(([file]) => file);
}

test('app helpers: shared expert workshop helpers live in 25-expert-workshop.js', () => {
  assert.ok(files['25-expert-workshop.js'], '25-expert-workshop.js is missing');

  assert.deepEqual(owners('requestParsed'), ['25-expert-workshop.js']);
  for (const name of ['agentChatMessageHtml', 'agentChatHtml', 'appendAgentChatMessage', 'setJobStatus', 'pushBoundedVersion']) {
    assert.deepEqual(owners(name), ['25-expert-workshop.js'], `${name} owner`);
  }

  assert.match(files['40-scenario.js'], /setJobStatus\('#scenarioJobStatus'/);
  assert.match(files['54-character-wizard.js'], /setJobStatus\('#characterJobStatus'/);
  assert.match(files['40-scenario.js'], /appendAgentChatMessage\('#scenarioChatLog'/);
});
