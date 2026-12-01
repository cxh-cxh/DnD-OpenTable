import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RENDER = fs.readFileSync(path.join(ROOT, 'web', 'js', 'app', '10-render.js'), 'utf8');

function loadRender() {
  const { context } = loadCore();
  context.APP = { game: null };
  context.$ = () => null;
  vm.runInContext(RENDER, context, { filename: '10-render.js' });
  return context;
}

function scene(id, ts) {
  return { id: `scene-${id}`, role: 'dm', ts, text: `Round ${id}`, meta: { roundId: id, roundScene: true } };
}

function line(id, role, ts, extra = {}) {
  return { id: `${role}-${id}`, role, ts, text: 'line', meta: { roundId: id }, ...extra };
}

test('chat history: groups messages by round and labels the prelude', () => {
  const { groupChatRounds } = loadRender();
  const groups = groupChatRounds([
    { id: 'intro', role: 'system', text: 'intro' },
    scene('r1', '2026-01-01T00:00:00Z'),
    line('r1', 'player', '2026-01-01T00:01:00Z'),
    scene('r2', '2026-01-01T00:02:00Z'),
    line('r2', 'dm', '2026-01-01T00:03:00Z'),
    { id: 'roll', role: 'roll', text: 'roll' }
  ]);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].label, '开场');
  assert.equal(groups[0].messages.length, 1);
  assert.equal(groups[1].label, '第 1 轮');
  assert.equal(groups[1].roundId, 'r1');
  assert.equal(groups[1].messages.length, 2);
  assert.equal(groups[2].label, '第 2 轮');
  assert.equal(groups[2].messages.length, 3);
});

test('chat history: a handoff stays in its round group', () => {
  const { groupChatRounds } = loadRender();
  const groups = groupChatRounds([
    scene('r1', '2026-01-01T00:00:00Z'),
    { id: 'handoff-r1', role: 'dm', ts: '2026-01-01T00:00:30Z', text: 'HANDOFF', meta: { roundId: 'r1', handoff: true } },
    line('r1', 'ai-player', '2026-01-01T00:01:00Z')
  ]);
  assert.equal(groups[0].label, '第 1 轮');
  assert.equal(groups[0].messages.length, 3);
});

test('chat history: recent view keeps the last three round groups', () => {
  const { recentChatRounds } = loadRender();
  const messages = [];
  for (let round = 1; round <= 7; round += 1) {
    messages.push(scene(`r${round}`, `2026-01-01T00:0${round}:00Z`));
    messages.push(line(`r${round}`, 'dm', `2026-01-01T00:0${round}:30Z`));
  }
  const result = recentChatRounds(messages, 3);
  assert.equal(result.groups.length, 7);
  assert.equal(result.visible.length, 3);
  assert.equal(result.hidden, 4);
  assert.equal(result.visible[0].label, '第 5 轮');
  assert.equal(result.visible.at(-1).label, '第 7 轮');
});

test('chat history: a game without rounds stays one prelude group', () => {
  const { recentChatRounds } = loadRender();
  const result = recentChatRounds([{ id: 'intro', role: 'system', text: 'intro' }], 3);
  assert.equal(result.groups.length, 1);
  assert.equal(result.visible.length, 1);
  assert.equal(result.hidden, 0);
  assert.equal(result.visible[0].label, '开场');
});
