import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RENDER = fs.readFileSync(path.join(ROOT, 'web', 'js', 'app', '10-render.js'), 'utf8');
const SHOP_RENDER = fs.readFileSync(path.join(ROOT, 'web', 'js', 'app', '11-shop-render.js'), 'utf8');
const MODALS = fs.readFileSync(path.join(ROOT, 'web', 'js', 'app', '34-modals.js'), 'utf8');

function loadRender() {
  const { context } = loadCore();
  context.APP = { game: null };
  context.$ = () => null;
  context.esc = context.DnD.escapeHtml;
  context.attr = context.DnD.escapeAttr;
  context.initials = (name) => String(name || '').slice(0, 2);
  context.formatMsgTime = () => '';
  context.questCategoryLabel = (category) => String(category || '');
  context.questCategoryClass = () => '';
  context.questCategoryBadge = () => '';
  context.questStatusLabel = (status) => String(status || '');
  context.questStatusBadge = (status) => `<span>${context.DnD.escapeHtml(status || '')}</span>`;
  context.questEventLabel = (event) => String(event || '');
  context.questEventIcon = () => '';
  context.questStageMark = () => '';
  context.questEventStagesHtml = () => '';
  vm.runInContext(RENDER, context, { filename: '10-render.js' });
  vm.runInContext(SHOP_RENDER, context, { filename: '11-shop-render.js' });
  vm.runInContext(MODALS, context, { filename: '34-modals.js' });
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

test('chat history: thread labels show location and state', () => {
  const { historyThreadLabel } = loadRender();
  assert.equal(historyThreadLabel({ id: 'main', name: '主线', location: '铜砧镇' }, 'main'), '主线 · 铜砧镇（当前）');
  assert.equal(historyThreadLabel({ id: 'side', name: '北巷', location: 'North Alley', status: 'closed' }, 'main'), '北巷 · North Alley（已结束）');
  assert.equal(historyThreadLabel({ id: 'side', name: '北巷', location: '', status: 'closed', mergedInto: 'main' }, 'main'), '北巷（已汇合）');
});

test('chat history: historical quest cards use their snapshot, not live state', () => {
  const { APP, historyRoundHtml } = loadRender();
  APP.game = {
    state: {
      quests: [{
        id: 'q1',
        title: 'Live title',
        status: 'active',
        category: 'main',
        giver: 'Live giver',
        stages: [{ text: 'live stage', status: 'done' }]
      }],
      dispatches: []
    },
    characters: {},
    activeCharacterId: 'kael'
  };
  const message = {
    id: 'qmsg',
    role: 'quest',
    ts: '2026-01-01T00:00:00Z',
    text: '',
    meta: {
      event: 'offered',
      questId: 'q1',
      quest: {
        id: 'q1',
        title: 'Snapshot title',
        status: 'offered',
        category: 'main',
        giver: 'Snapshot giver',
        stages: [{ text: 'snapshot stage', status: 'open' }]
      }
    }
  };
  const html = historyRoundHtml({ label: '第 1 轮', scene: null, messages: [message] });
  assert.match(html, /Snapshot title/);
  assert.doesNotMatch(html, /Live title/);
  assert.doesNotMatch(html, /已接受/);
  assert.doesNotMatch(html, /quest-offer-fill/);
});

test('chat history: shop cards render items, prices and escaped descriptions', () => {
  const { APP, messageHtml } = loadRender();
  APP.game = { state: { quests: [], dispatches: [] }, characters: {}, activeCharacterId: 'kael' };
  const message = {
    id: 'shop-1',
    role: 'shop',
    ts: '2026-01-01T00:00:00Z',
    text: 'Emberhand Smithy（Dagna Emberhand）的出售目录（2 项）',
    meta: {
      vendor: 'Dagna Emberhand',
      store: 'Emberhand Smithy',
      location: 'Greyford',
      kind: 'sells',
      items: [
        { name: 'Greyford Watch Spear', description: '民兵制式长矛', price: '2 gp' },
        { name: 'Potion of Healing', description: '<b>red</b> flask', price: '50 gp' }
      ],
      note: '围城时可能涨价。'
    }
  };
  const html = messageHtml(APP.game, message);
  assert.match(html, /msg-shop/);
  assert.match(html, /Emberhand Smithy（Dagna Emberhand）/);
  assert.match(html, /Greyford/);
  assert.match(html, /2 gp/);
  assert.match(html, /50 gp/);
  assert.match(html, /&lt;b&gt;red&lt;\/b&gt; flask/);
  assert.doesNotMatch(html, /<b>red<\/b>/);
  assert.match(html, /围城时可能涨价/);
});

test('chat history: historical dispatch cards use their snapshot, not live state', () => {
  const { APP, historyRoundHtml } = loadRender();
  APP.game = {
    state: {
      quests: [],
      dispatches: [{
        id: 'd1',
        body: 'live body',
        questSnapshots: [{ title: 'Live quest', status: 'active', confirmation: 'accepted' }]
      }]
    },
    characters: {},
    activeCharacterId: 'kael'
  };
  const message = {
    id: 'dmsg',
    role: 'dispatch',
    ts: '2026-01-01T00:00:00Z',
    text: '',
    meta: {
      direction: 'in',
      dispatchId: 'd1',
      fromName: 'A',
      toName: 'B',
      body: 'snapshot body',
      questSnapshots: [{ title: 'Snapshot quest', status: 'offered', confirmation: 'pending', stages: [] }]
    }
  };
  const html = historyRoundHtml({ label: '第 1 轮', scene: null, messages: [message] });
  assert.match(html, /snapshot body/);
  assert.doesNotMatch(html, /live body/);
  assert.match(html, /Snapshot quest/);
  assert.doesNotMatch(html, /Live quest/);
  assert.doesNotMatch(html, /contact-quest-fill/);
});

test('chat history: modal model prefers current line and its oldest hidden round', () => {
  const { historyModalModel } = loadRender();
  const threads = [
    { id: 'main', name: '主线', location: '铜砧镇', status: 'open' },
    { id: 'side', name: '北巷', location: 'North Alley', status: 'closed' }
  ];
  const chat = [];
  for (let i = 1; i <= 5; i += 1) {
    chat.push({
      id: `m${i}`,
      role: 'dm',
      text: `main ${i}`,
      threadId: 'main',
      witnesses: ['kael'],
      ts: `2026-01-01T00:0${i}:00Z`,
      meta: { roundId: `r${i}`, roundScene: true }
    });
  }
  chat.push({
    id: 's1',
    role: 'dm',
    text: 'side 1',
    threadId: 'side',
    witnesses: ['kael'],
    ts: '2026-01-01T00:06:00Z',
    meta: { roundId: 's1', roundScene: true }
  });
  const game = { chat, state: { threads }, activeCharacterId: 'kael' };

  const model = historyModalModel(game, 'kael', 'main', 3);
  assert.equal(model.defaultThreadId, 'main');
  assert.equal(model.threads.length, 2);
  assert.equal(model.threads[0].thread.id, 'main');
  assert.equal(model.threads[0].groups.length, 5);
  assert.equal(model.threads[0].defaultRound, 1);
  assert.equal(model.threads[1].label, '北巷 · North Alley（已结束）');
});
