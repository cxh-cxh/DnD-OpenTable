import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';

const { DnD } = loadCore();

const CONTENT = {
  files: {
    'players/PLAYER-RULES.md': '# Player Rules\n只输出 SAY/DO/INTENT。',
    'dm/adventure.md': '# Adventure\nADVENTURE_TEXT',
    'dm/screen.md': '# DM Screen\nSCREEN_TEXT',
    'dm/orlane-secrets.md': '# Secrets\nSECRET_TRUTH_DO_NOT_LEAK',
    'rules/01-core.md': '# Core\nCORE_RULES',
    'players/memory/kael.md': '# Memory\nKAEL_KNOWS_THIS',
    'players/memory/other.md': '# Memory\nOTHER_PLAYER_MEMORY'
  }
};

const { threadGame } = createFixtures(DnD);

test('contact: a category mismatch is flagged instead of silently changing the recipient task type', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'category-side', title: 'Category Side', giver: 'Mara Voss', stages: 'A'
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  const sideQuest = game.state.quests.find((quest) => quest.threadId === side.id && quest.rootId === 'category-side');
  DnD.executeTool(game, 'quest', {
    action: 'update', id: 'category-side', category: 'main'
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', { action: 'done', id: 'category-side' }, { content: CONTENT });
  DnD.executeTool(game, 'contact', {
    action: 'send', to_character_id: 'mira', kind: 'telepathy', mode: 'instant',
    body: 'Now a mainline objective.', quest_ids: ['category-side']
  }, { content: CONTENT });
  const dispatch = game.state.dispatches[0];
  const res = DnD.executeTool(game, 'contact', {
    action: 'resolve', dispatch_id: dispatch.id, decision: 'accept'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(sideQuest.category, 'side');
  assert.ok(sideQuest.mergeConflicts.some((conflict) => conflict.kind === 'category'));
});

test('contact: sends a complete quest snapshot and delivers only to the recipient line', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add',
    id: 'contact-job',
    title: 'Contact Job',
    stages: 'A\nB',
    notes: 'DM_ONLY_CONTACT_NOTE'
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  const sideQuest = game.state.quests.find((quest) => quest.threadId === side.id && quest.rootId === 'contact-job');
  assert.ok(sideQuest);
  DnD.executeTool(game, 'quest', {
    action: 'done', id: 'contact-job'
  }, { content: CONTENT });

  const res = DnD.executeTool(game, 'contact', {
    action: 'send',
    to_character_id: 'mira',
    kind: 'telepathy',
    mode: 'instant',
    privacy: 'private',
    body: 'The job is done.',
    quest_ids: ['contact-job']
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /已送达/);
  assert.equal(game.state.dispatches.length, 1);
  const dispatch = game.state.dispatches[0];
  assert.equal(dispatch.status, 'delivered');
  assert.equal(dispatch.questSnapshots.length, 1);
  const snapshot = dispatch.questSnapshots[0];
  assert.equal(snapshot.status, 'completed');
  assert.equal(snapshot.stages.length, 2);
  assert.deepEqual(Array.from(snapshot.stages, (stage) => stage.status), ['done', 'done']);
  assert.equal(snapshot.targetQuestId, sideQuest.id);
  assert.doesNotMatch(JSON.stringify(snapshot), /DM_ONLY_CONTACT_NOTE/);
  assert.equal('notes' in snapshot, false);
  assert.equal('knownTo' in snapshot, false);

  const cards = game.chat.filter((message) => message.role === 'dispatch');
  const outgoing = cards.find((message) => message.meta?.direction === 'out');
  const incoming = cards.find((message) => message.meta?.direction === 'in');
  assert.ok(outgoing);
  assert.ok(incoming);
  assert.equal(incoming.threadId, side.id);
  assert.deepEqual(Array.from(incoming.witnesses), ['mira']);
  assert.equal(DnD.visibleChatMessages(game, 'kael', main.id).some((message) => message.id === incoming.id), false);
  assert.equal(DnD.visibleChatMessages(game, 'mira', side.id).some((message) => message.id === incoming.id), true);
  assert.equal(sideQuest.status, 'active');

  const memory = game.memories.find((entry) => entry.characterId === 'mira'
    && entry.source === 'contact'
    && /The job is done/.test(entry.text)
    && /Contact Job/.test(entry.text));
  assert.ok(memory, 'recipient AI should remember the contact');

  const prompt = DnD.buildPlayerUserMessage({
    game,
    char: game.characters.mira,
    scene: 'The alley is quiet.',
    characterId: 'mira',
    threadId: side.id
  });
  assert.match(prompt, /你收到的传讯/);
  assert.match(prompt, /The job is done/);
  assert.match(prompt, /Contact Job/);
  assert.match(prompt, /1\.完成:A/);

  const digest = DnD.stateDigest(game.state);
  assert.equal(digest.dispatches.length, 1);
  assert.equal(digest.dispatches[0].quests[0].confirmation, 'pending');
});

test('contact: recipient acceptance merges the snapshot without deleting the sender branch', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'contact-merge', title: 'Contact Merge', stages: 'A\nB'
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  const sideQuest = game.state.quests.find((quest) => quest.threadId === side.id && quest.rootId === 'contact-merge');
  DnD.executeTool(game, 'quest', { action: 'done', id: 'contact-merge' }, { content: CONTENT });

  DnD.executeTool(game, 'contact', {
    action: 'send', to_character_id: 'mira', kind: 'telepathy', mode: 'instant',
    body: 'Done.', quest_ids: ['contact-merge']
  }, { content: CONTENT });
  const dispatch = game.state.dispatches[0];
  const res = DnD.executeTool(game, 'contact', {
    action: 'resolve', dispatch_id: dispatch.id, decision: 'accept'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /merged/);
  assert.equal(sideQuest.status, 'completed');
  assert.deepEqual(Array.from(sideQuest.stages, (stage) => stage.status), ['done', 'done']);
  assert.equal(dispatch.status, 'resolved');
  const senderQuest = game.state.quests.find((quest) => quest.id === 'contact-merge');
  assert.ok(senderQuest, 'sender branch must survive contact merge');
  assert.equal(senderQuest.status, 'completed');
  assert.deepEqual(Array.from(sideQuest.knownTo), ['mira']);
  assert.equal(sideQuest.knownTo.includes('kael'), false);
  assert.equal(sideQuest.contactMerges.length, 1);
  const event = game.chat.find((message) => message.role === 'quest'
    && message.meta?.event === 'contact_merged');
  assert.ok(event);
  assert.match(event.text, /任务已更新/);
  assert.match(event.text, /经 Kael/);
  const memory = game.memories.find((entry) => entry.characterId === 'mira'
    && /传讯确认/.test(entry.text)
    && /不是分线汇合/.test(entry.text));
  assert.ok(memory);
});

test('contact: declining a quest update leaves the recipient branch unchanged', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'contact-decline', title: 'Contact Decline', stages: 'A'
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  const sideQuest = game.state.quests.find((quest) => quest.threadId === side.id && quest.rootId === 'contact-decline');
  DnD.executeTool(game, 'quest', { action: 'done', id: 'contact-decline' }, { content: CONTENT });
  DnD.executeTool(game, 'contact', {
    action: 'send', to_character_id: 'mira', kind: 'telepathy', mode: 'instant',
    body: 'Done.', quest_ids: ['contact-decline']
  }, { content: CONTENT });
  const dispatch = game.state.dispatches[0];
  const res = DnD.executeTool(game, 'contact', {
    action: 'resolve', dispatch_id: dispatch.id, decision: 'decline'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(sideQuest.status, 'active');
  assert.equal(sideQuest.stages[0].status, 'active');
  assert.equal(dispatch.status, 'resolved');
  assert.equal(dispatch.questSnapshots[0].confirmation, 'declined');
  assert.equal(game.chat.some((message) => message.meta?.event === 'contact_merged'), false);
});

test('contact: multiple quest lines can be accepted and declined separately', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'multi-a', title: 'Multi A', stages: 'A'
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'multi-b', title: 'Multi B', stages: 'B'
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  const sideA = game.state.quests.find((quest) => quest.threadId === side.id && quest.rootId === 'multi-a');
  const sideB = game.state.quests.find((quest) => quest.threadId === side.id && quest.rootId === 'multi-b');
  DnD.executeTool(game, 'quest', { action: 'done', id: 'multi-a' }, { content: CONTENT });
  DnD.executeTool(game, 'quest', { action: 'done', id: 'multi-b' }, { content: CONTENT });
  DnD.executeTool(game, 'contact', {
    action: 'send', to_character_id: 'mira', kind: 'telepathy', mode: 'instant',
    body: 'Both done.', quest_ids: ['multi-a', 'multi-b']
  }, { content: CONTENT });
  const dispatch = game.state.dispatches[0];
  assert.equal(dispatch.questSnapshots.length, 2);
  assert.deepEqual(Array.from(dispatch.questSnapshots, (snapshot) => snapshot.title), ['Multi A', 'Multi B']);

  let res = DnD.executeTool(game, 'contact', {
    action: 'resolve', dispatch_id: dispatch.id, decision: 'accept',
    snapshot_ids: [dispatch.questSnapshots[0].id]
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(sideA.status, 'completed');
  assert.equal(sideB.status, 'active');
  assert.equal(dispatch.status, 'delivered');

  res = DnD.executeTool(game, 'contact', {
    action: 'resolve', dispatch_id: dispatch.id, decision: 'decline',
    snapshot_ids: [dispatch.questSnapshots[1].id]
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(sideB.status, 'active');
  assert.equal(dispatch.status, 'resolved');
  assert.deepEqual(Array.from(dispatch.questSnapshots, (snapshot) => snapshot.confirmation), ['accepted', 'declined']);
});

test('contact: accepting a completed snapshot with a divergent unfinished stage stays active and flags a conflict', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'contact-conflict', title: 'Contact Conflict', stages: 'A\nB'
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  const sideQuest = game.state.quests.find((quest) => quest.threadId === side.id && quest.rootId === 'contact-conflict');
  game.state.activeThreadId = side.id;
  DnD.executeTool(game, 'quest', {
    action: 'update', id: sideQuest.id, stages: 'A\nB\nD'
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', {
    action: 'update', id: sideQuest.id, stage: '3', stage_status: 'active'
  }, { content: CONTENT });
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', { action: 'done', id: 'contact-conflict' }, { content: CONTENT });
  DnD.executeTool(game, 'contact', {
    action: 'send', to_character_id: 'mira', kind: 'telepathy', mode: 'instant',
    body: 'Done.', quest_ids: ['contact-conflict']
  }, { content: CONTENT });
  const dispatch = game.state.dispatches[0];
  const res = DnD.executeTool(game, 'contact', {
    action: 'resolve', dispatch_id: dispatch.id, decision: 'accept'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /冲突/);
  assert.equal(sideQuest.status, 'active');
  assert.ok(sideQuest.stages.some((stage) => stage.text === 'D' && stage.status === 'active'));
  assert.ok(sideQuest.mergeConflicts.some((conflict) => conflict.kind === 'status'
    && /D/.test(conflict.note || '')));
});

test('contact: a recipient without a matching branch is not auto-adopted', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'late-contact', title: 'Late Contact', stages: 'L'
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', { action: 'done', id: 'late-contact' }, { content: CONTENT });
  DnD.executeTool(game, 'contact', {
    action: 'send', to_character_id: 'mira', kind: 'telepathy', mode: 'instant',
    body: 'Late done.', quest_ids: ['late-contact']
  }, { content: CONTENT });
  const dispatch = game.state.dispatches[0];
  assert.equal(dispatch.questSnapshots[0].confirmation, 'unmatched');
  assert.equal(dispatch.status, 'resolved');
  assert.equal(game.state.quests.some((quest) => quest.threadId === side.id && quest.rootId === 'late-contact'), false);
  const res = DnD.executeTool(game, 'contact', {
    action: 'resolve', dispatch_id: dispatch.id, decision: 'accept'
  }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /resolved/);
});

test('contact: travel messages wait for the recipient clock', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'contact-travel', title: 'Contact Travel', stages: 'A'
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  DnD.executeTool(game, 'quest', { action: 'done', id: 'contact-travel' }, { content: CONTENT });
  DnD.executeTool(game, 'contact', {
    action: 'send', to_character_id: 'mira', kind: 'courier', mode: 'travel',
    delay_minutes: 60, body: 'By courier.', quest_ids: ['contact-travel']
  }, { content: CONTENT });
  const dispatch = game.state.dispatches[0];
  assert.equal(dispatch.status, 'queued');
  assert.equal(game.chat.some((message) => message.meta?.direction === 'in'), false);
  side.clock = { day: dispatch.deliverAt.day, minute: dispatch.deliverAt.minute };
  const delivered = DnD.deliverDueDispatches(game, { threadId: side.id });
  assert.equal(delivered.length, 1);
  assert.equal(dispatch.status, 'delivered');
  assert.equal(game.chat.some((message) => message.meta?.direction === 'in'), true);
});

test('contact: a newer delivered snapshot supersedes an older pending contact for the same quest', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'contact-supersede', title: 'Contact Supersede', stages: 'A\nB'
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  const sideQuest = game.state.quests.find((quest) => quest.threadId === side.id && quest.rootId === 'contact-supersede');
  DnD.executeTool(game, 'contact', {
    action: 'send', to_character_id: 'mira', kind: 'telepathy', mode: 'instant',
    body: 'First update.', quest_ids: ['contact-supersede']
  }, { content: CONTENT });
  const first = game.state.dispatches[0];
  assert.equal(first.status, 'delivered');
  DnD.executeTool(game, 'quest', {
    action: 'update', id: 'contact-supersede', stage: '1', stage_status: 'done'
  }, { content: CONTENT });
  DnD.executeTool(game, 'contact', {
    action: 'send', to_character_id: 'mira', kind: 'telepathy', mode: 'instant',
    body: 'Second update.', quest_ids: ['contact-supersede']
  }, { content: CONTENT });
  const second = game.state.dispatches[1];
  assert.equal(first.status, 'resolved');
  assert.equal(first.questSnapshots[0].confirmation, 'superseded');
  assert.equal(second.status, 'delivered');
  assert.equal(second.questSnapshots[0].confirmation, 'pending');
  const res = DnD.executeTool(game, 'contact', {
    action: 'resolve', dispatch_id: second.id, decision: 'accept'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(sideQuest.stages.find((stage) => stage.text === 'A').status, 'done');
});

test('contact: links and queued dispatches survive a save/load round trip', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'contact-save', title: 'Contact Save', stages: 'A'
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  DnD.executeTool(game, 'quest', { action: 'done', id: 'contact-save' }, { content: CONTENT });
  DnD.executeTool(game, 'contact', {
    action: 'send', to_character_id: 'mira', kind: 'courier', mode: 'travel',
    delay_minutes: 90, body: 'Save me.', quest_ids: ['contact-save']
  }, { content: CONTENT });
  const loaded = DnD.ensureGame(game);
  assert.equal(loaded.state.links.length, 1);
  assert.equal(loaded.state.dispatches.length, 1);
  const dispatch = loaded.state.dispatches[0];
  assert.equal(dispatch.status, 'queued');
  assert.equal(dispatch.questSnapshots.length, 1);
  assert.equal(dispatch.questSnapshots[0].title, 'Contact Save');
  assert.equal(loaded.chat.filter((message) => message.role === 'dispatch').length, 1);
  const loadedSide = loaded.state.threads.find((thread) => thread.name === '北巷');
  loadedSide.clock = { day: dispatch.deliverAt.day, minute: dispatch.deliverAt.minute };
  const delivered = DnD.deliverDueDispatches(loaded, { threadId: loadedSide.id });
  assert.equal(delivered.length, 1);
  assert.equal(dispatch.status, 'delivered');
  assert.equal(loaded.chat.filter((message) => message.role === 'dispatch').length, 2);
});

test('contact: same-line sends are rejected', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  const res = DnD.executeTool(game, 'contact', {
    action: 'send',
    to_character_id: 'mira',
    kind: 'telepathy',
    mode: 'instant',
    body: 'We are standing next to each other.'
  }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /same line/);
  assert.equal(game.state.dispatches.length, 0);
  assert.equal(game.state.links.length, 0);
});
