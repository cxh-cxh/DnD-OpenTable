import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';

const { DnD } = loadCore();
const { sampleGame, threadGame, addAi } = createFixtures(DnD);

function mainThread(game) {
  return game.state.threads.find((thread) => thread.kind === 'main');
}

function say(game, text, meta = {}) {
  const message = {
    role: 'player',
    text,
    threadId: mainThread(game).id,
    ts: '2026-01-01T00:01:00.000Z',
    meta
  };
  game.chat.push(message);
  return message;
}

function aiReply(game, author, text) {
  const message = {
    role: 'ai-player',
    author,
    text,
    threadId: mainThread(game).id,
    ts: '2026-01-01T00:02:00.000Z'
  };
  game.chat.push(message);
  return message;
}

function addAbsentCharacter(game, id, name) {
  const character = DnD.newCharacter(id, {
    name,
    race: 'Human',
    class: 'Rogue',
    level: 1,
    abilities: { str: 10, dex: 14, con: 12, int: 12, wis: 10, cha: 13 }
  });
  game.characters[id] = character;
  game.state.party.push(id);
  return character;
}

function addSideThread(game) {
  const main = mainThread(game);
  const side = {
    id: 'side-1',
    name: '北巷',
    kind: 'side',
    status: 'active',
    location: 'North Alley',
    present: [],
    summary: 'SECRET_SIDE_SUMMARY',
    clock: { ...main.clock }
  };
  game.state.threads.push(side);
  return side;
}

test('turn-hints: lastPlayerMessage returns the current line last player message', () => {
  const empty = sampleGame();
  assert.equal(DnD.lastPlayerMessage(empty, mainThread(empty).id), null);

  const game = threadGame();
  say(game, '我先看看门口。');
  const last = say(game, '然后我推门进去。');
  assert.equal(DnD.lastPlayerMessage(game, mainThread(game).id).text, last.text);
});

test('turn-hints: lastAddressedAi detects and clears a direct AI address', () => {
  const game = threadGame();
  say(game, '告诉 Mira 门口有人。');
  assert.deepEqual(
    { id: DnD.lastAddressedAi(game, mainThread(game).id)?.id },
    { id: 'mira' }
  );

  aiReply(game, 'Mira', '我听到了。');
  assert.equal(DnD.lastAddressedAi(game, mainThread(game).id), null);
});

test('turn-hints: lastAddressedAi detects name-first help requests', () => {
  const game = threadGame();
  addAi(game, 'maro', 'Maro Vey', 'Bard');
  say(game, 'Maro，帮我把箭取下来。');
  assert.equal(DnD.lastAddressedAi(game, mainThread(game).id)?.id, 'maro');
});

test('turn-hints: lastAddressedAis returns every unanswered AI named in one message', () => {
  const game = threadGame();
  addAi(game, 'aelira', 'Aelira Duskmere', 'Wizard');
  addAi(game, 'maro', 'Maro Vey', 'Bard');
  say(game, 'Aelira，Maro，我在前面探路，你们在后面跟着，不要暴露。');
  const hits = DnD.lastAddressedAis(game, mainThread(game).id);
  assert.deepEqual(Array.from(hits, (hit) => hit.id).sort(), ['aelira', 'maro']);
  aiReply(game, 'Aelira Duskmere', '好，我跟着。');
  const remaining = DnD.lastAddressedAis(game, mainThread(game).id);
  assert.deepEqual(Array.from(remaining, (hit) => hit.id), ['maro']);
});

test('turn-hints: lastAddressedAis treats a collective 队友 address as every present AI', () => {
  const game = threadGame();
  addAi(game, 'aelira', 'Aelira Duskmere', 'Wizard');
  addAi(game, 'maro', 'Maro Vey', 'Bard');
  say(game, '和队友说，我有盔甲，我先进去和他们交涉，情况不对我发信号，你们行动。', { mode: 'talk' });
  const hits = DnD.lastAddressedAis(game, mainThread(game).id);
  assert.deepEqual(Array.from(hits, (hit) => hit.id).sort(), ['aelira', 'maro', 'mira']);
});

test('turn-hints: aiKnowledgeHint distinguishes explicit sharing', () => {
  const shared = threadGame();
  say(shared, '告诉 Mira 门口有人。');
  assert.match(DnD.aiKnowledgeHint(shared, mainThread(shared).id), /明确分享信息/);

  const implicit = threadGame();
  say(implicit, '我对 Mira 挥了挥手。');
  assert.match(DnD.aiKnowledgeHint(implicit, mainThread(implicit).id), /没有被明确告知/);
});

test('turn-hints: metaQuestionHint covers locked and unlocked', () => {
  const game = threadGame();
  say(game, '现在什么情况？', { explicit: true });
  const unlocked = DnD.metaQuestionHint(game, mainThread(game).id);
  assert.ok(unlocked);
  assert.doesNotMatch(unlocked, /会被系统拒绝/);

  const locked = DnD.metaQuestionHint(game, mainThread(game).id, { locked: true });
  assert.match(locked, /会被系统拒绝/);
});

test('turn-hints: DM-addressed background questions and OOC table talk lock meta tools', () => {
  const game = threadGame();
  say(game, 'DM，介绍一下故事背景，以及我们3人的背景。', { mode: 'talk' });
  const state = DnD.buildTurnHintState(game, mainThread(game).id);
  assert.equal(state.metaLock, true);
  assert.match(state.metaHint, /meta/);

  const ooc = threadGame();
  say(ooc, '我想问一个和剧情无关的问题。', { mode: 'talk', ooc: true });
  const oocState = DnD.buildTurnHintState(ooc, mainThread(ooc).id);
  assert.equal(oocState.metaLock, true);
  assert.ok(oocState.metaHint);
});

test('turn-hints: a meta-looking round action cannot hard-lock the review turn', () => {
  const game = threadGame();
  say(game, 'DM，介绍一下故事背景，以及我们3人的背景。', { mode: 'action', roundId: 'round_1' });
  const state = DnD.buildTurnHintState(game, mainThread(game).id);
  assert.equal(state.metaLock, false);
  assert.equal(state.metaHint, '');
});

test('turn-hints: threadIsolationHint names the current line and hides other summaries', () => {
  const game = threadGame();
  const main = mainThread(game);
  addSideThread(game);
  const hint = DnD.threadIsolationHint(game, main.id);
  assert.match(hint, new RegExp(main.name));
  assert.match(hint, /不得出现在本回合的主线叙述/);
  assert.match(hint, /在场：Kael、Mira/);
  assert.match(hint, /只写当前线在场角色/);
  assert.match(hint, /跨线汇总/);
  assert.doesNotMatch(hint, /SECRET_SIDE_SUMMARY/);
});

test('turn-hints: sceneTransitionHint only fires on movement', () => {
  const game = threadGame();
  say(game, '我推门走进酒馆。');
  assert.match(DnD.sceneTransitionHint(game, mainThread(game).id), /set_scene/);

  const ooc = threadGame();
  say(ooc, '我推门走进酒馆。', { ooc: true });
  assert.equal(DnD.sceneTransitionHint(ooc, mainThread(ooc).id), '');
});

test('turn-hints: crossLineContactHint only fires for absent party members', () => {
  const game = threadGame();
  addAbsentCharacter(game, 'lyra', 'Lyra');
  say(game, '我写信给 Lyra。');
  assert.match(DnD.crossLineContactHint(game, mainThread(game).id), /contact/);

  const noContact = threadGame();
  addAbsentCharacter(noContact, 'lyra', 'Lyra');
  say(noContact, '我在房间里休息。');
  assert.equal(DnD.crossLineContactHint(noContact, mainThread(noContact).id), '');
});

test('turn-hints: contactQuestHint uses the explicit human id and asks to process multiple dispatches one by one', () => {
  const game = threadGame();
  game.activeCharacterId = 'kael';
  game.state.dispatches = [];
  game.state.dispatches.push({
    id: 'dispatch-a',
    toCharacterId: 'mira',
    status: 'delivered',
    questSnapshots: [{ id: 'quest-a', title: 'Task A', confirmation: 'pending' }]
  });
  game.state.dispatches.push({
    id: 'dispatch-b',
    toCharacterId: 'mira',
    status: 'delivered',
    questSnapshots: [{ id: 'quest-b', title: 'Task B', confirmation: 'pending' }]
  });
  say(game, '都更新吧。');

  const hint = DnD.contactQuestHint(game, mainThread(game).id, 'mira');
  assert.ok(hint);
  assert.match(hint, /逐个处理/);
  assert.equal(DnD.contactQuestHint(game, mainThread(game).id, ''), '');
});

test('turn-hints: questOfferHint asks for clarification when accept and decline coexist', () => {
  const game = threadGame();
  game.state.quests.push({
    id: 'offer-a',
    title: 'The Offer',
    status: 'offered',
    threadId: mainThread(game).id,
    knownTo: ['mira'],
    offeredAt: '2026-01-01T00:00:00.000Z'
  });
  say(game, '我接受，但是不接受这个条件。');

  const hint = DnD.questOfferHint(game, mainThread(game).id, 'mira');
  assert.match(hint, /先确认玩家到底选哪个/);
});

test('turn-hints: buildTurnHintState and buildTurnHints preserve meta and ordering', () => {
  const meta = threadGame();
  say(meta, '现在什么情况？', { explicit: true });
  const state = DnD.buildTurnHintState(meta, mainThread(meta).id);
  assert.equal(state.metaLock, true);
  assert.ok(state.metaHint);
  assert.equal(
    DnD.buildTurnHints(meta, mainThread(meta).id, { metaHint: state.metaHint }),
    state.metaHint
  );

  const plain = threadGame();
  say(plain, '我推门走进酒馆。');
  const plainState = DnD.buildTurnHintState(plain, mainThread(plain).id);
  assert.equal(plainState.metaLock, false);
  assert.equal(plainState.metaHint, '');
  assert.equal(DnD.buildTurnHints(plain, mainThread(plain).id, { headless: true }), '');

  const ordered = threadGame();
  addAbsentCharacter(ordered, 'lyra', 'Lyra');
  say(ordered, '告诉 Mira 我要去酒馆，顺便给 Lyra 写信。');
  const text = DnD.buildTurnHints(ordered, mainThread(ordered).id, {
    humanId: 'mira',
    offerHumanId: 'mira'
  });
  const sceneAt = text.indexOf('先 `set_scene`');
  const directAt = text.indexOf('直接指向 AI 玩家');
  const shareAt = text.indexOf('明确分享信息');
  const contactAt = text.indexOf('跨线联系必须用 `contact`');
  assert.ok(sceneAt >= 0, text);
  assert.ok(directAt > sceneAt, text);
  assert.ok(shareAt > directAt, text);
  assert.ok(contactAt > shareAt, text);
});

test('turn-hints: contact and offer use separate human ids', () => {
  const game = threadGame();
  game.state.dispatches = [{
    id: 'dispatch-a',
    toCharacterId: 'mira',
    status: 'delivered',
    questSnapshots: [{ id: 'quest-a', title: 'Task A', confirmation: 'pending' }]
  }];
  game.state.quests.push({
    id: 'offer-a',
    title: 'The Offer',
    status: 'offered',
    threadId: mainThread(game).id,
    knownTo: ['mira'],
    offeredAt: '2026-01-01T00:00:00.000Z'
  });
  say(game, '都更新，我接受。');

  const contactOnly = DnD.buildTurnHints(game, mainThread(game).id, {
    humanId: 'mira',
    offerHumanId: 'kael'
  });
  assert.match(contactOnly, /contact resolve/);
  assert.doesNotMatch(contactOnly, /The Offer/);

  const offerOnly = DnD.buildTurnHints(game, mainThread(game).id, {
    humanId: 'kael',
    offerHumanId: 'mira'
  });
  assert.doesNotMatch(offerOnly, /contact resolve/);
  assert.match(offerOnly, /The Offer/);
});

test('turn-hints: all hint helpers return strings', () => {
  const game = threadGame();
  const threadId = mainThread(game).id;
  for (const [name, value] of Object.entries({
    directAiAddressHint: DnD.directAiAddressHint(game, threadId),
    aiKnowledgeHint: DnD.aiKnowledgeHint(game, threadId),
    metaQuestionHint: DnD.metaQuestionHint(game, threadId),
    threadIsolationHint: DnD.threadIsolationHint(game, threadId),
    sceneTransitionHint: DnD.sceneTransitionHint(game, threadId),
    crossLineContactHint: DnD.crossLineContactHint(game, threadId),
    contactQuestHint: DnD.contactQuestHint(game, threadId, 'kael'),
    questOfferHint: DnD.questOfferHint(game, threadId, 'kael')
  })) {
    assert.equal(typeof value, 'string', name);
  }
});
