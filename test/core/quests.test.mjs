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

const { sampleGame, threadGame, at } = createFixtures(DnD);

test('quests: stages advance without extra tool calls and auto-archive', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  let res = DnD.executeTool(game, 'quest', {
    action: 'add',
    title: 'Find Tam',
    giver: 'Misha Vorn',
    objective: 'Bring Tam home',
    stages: 'Search the toll house\nQuestion Tam\nReturn to Misha',
    reward: '50 gp'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const q = game.state.quests.find((quest) => quest.id === 'find-tam');
  assert.equal(q.giver, 'Misha Vorn');
  assert.equal(q.stages.length, 3);
  assert.equal(q.stages[0].status, 'active');
  assert.equal(q.stages[1].status, 'pending');
  assert.ok(q.knownTo.includes('kael'));

  let log = DnD.playerQuestLog(game, 'kael', main.id);
  assert.deepEqual(Array.from(log.active).map((quest) => quest.id), ['find-tam']);
  assert.equal(log.archived.length, 0);
  assert.equal(DnD.questProgress(q).done, 0);
  assert.equal(DnD.questProgress(q).total, 3);

  res = DnD.executeTool(game, 'quest', {
    action: 'update', id: 'find-tam', stage: '1', stage_status: 'done'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(q.stages[0].status, 'done');
  assert.equal(q.stages[1].status, 'active');
  assert.equal(q.status, 'active');
  assert.equal(DnD.questProgress(q).done, 1);

  DnD.executeTool(game, 'quest', {
    action: 'update', id: 'find-tam', stage: '2', stage_status: 'done'
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', {
    action: 'update', id: 'find-tam', stage: '3', stage_status: 'done'
  }, { content: CONTENT });
  assert.equal(q.status, 'completed');
  assert.ok(q.resolvedAt);
  assert.equal(DnD.questProgress(q).complete, true);

  log = DnD.playerQuestLog(game, 'kael', main.id);
  assert.equal(log.active.length, 0);
  assert.deepEqual(Array.from(log.archived).map((quest) => quest.id), ['find-tam']);
});

test('quests: targets expand repeated subobjectives into one stage per target', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  let res = DnD.executeTool(game, 'quest', {
    action: 'add',
    id: 'find-three',
    title: 'Find Three',
    stages: '找到 {target}',
    targets: 'Ned Pike、Tomm Brack、Elias Crane'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  let q = game.state.quests.find((quest) => quest.id === 'find-three');
  assert.deepEqual(Array.from(q.stages).map((stage) => stage.text), [
    '找到 Ned Pike',
    '找到 Tomm Brack',
    '找到 Elias Crane'
  ]);
  assert.equal(q.parallel, true);
  assert.equal(q.stages[0].status, 'active');
  assert.equal(q.stages[1].status, 'active');
  assert.equal(q.stages[2].status, 'active');

  DnD.executeTool(game, 'quest', {
    action: 'update', id: 'find-three', stage: '1', stage_status: 'done'
  }, { content: CONTENT });
  assert.equal(q.stages[0].status, 'done');
  assert.equal(q.stages[1].status, 'active');
  assert.equal(q.stages[2].status, 'active');
  const reloaded = DnD.ensureGame(game);
  const reloadedQuest = reloaded.state.quests.find((quest) => quest.id === 'find-three');
  assert.equal(reloadedQuest.parallel, true);
  assert.deepEqual(Array.from(reloadedQuest.stages).map((stage) => stage.status), ['done', 'active', 'active']);

  res = DnD.executeTool(game, 'quest', {
    action: 'add',
    id: 'find-three-generic',
    title: 'Find Three Generic',
    stages: '找3个人',
    targets: 'A,B,C'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  q = game.state.quests.find((quest) => quest.id === 'find-three-generic');
  assert.deepEqual(Array.from(q.stages).map((stage) => stage.text), [
    '找3个人：A',
    '找3个人：B',
    '找3个人：C'
  ]);

  res = DnD.executeTool(game, 'quest', {
    action: 'add',
    id: 'pipe-three',
    title: 'Pipe Three',
    stages: '找到 A | 找到 B | 找到 C'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  q = game.state.quests.find((quest) => quest.id === 'pipe-three');
  assert.equal(q.stages.length, 3);
});

test('quests: offers become chat cards and accept/decline update the log', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  let res = DnD.executeTool(game, 'quest', {
    action: 'add',
    id: 'help-fishers',
    title: 'Help the fishers',
    giver: 'Mara Voss',
    stages: 'Search the dock\nReturn to Mara',
    notes: 'DM secret: the dock is trapped',
    offer: true
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(res.deferred, undefined);
  let q = game.state.quests.find((quest) => quest.id === 'help-fishers');
  assert.equal(q.status, 'offered');
  assert.ok(q.offeredAt);
  assert.equal(q.stages.every((stage) => stage.status === 'pending'), true);

  const offerCard = game.chat.at(-1);
  assert.equal(offerCard.role, 'quest');
  assert.equal(offerCard.meta.event, 'offered');
  assert.equal(offerCard.meta.quest.notes, undefined);
  assert.doesNotMatch(offerCard.text, /trapped/);
  let log = DnD.playerQuestLog(game, 'kael', main.id);
  assert.equal(log.active.length, 0);
  assert.deepEqual(Array.from(log.offered).map((quest) => quest.id), ['help-fishers']);

  res = DnD.executeTool(game, 'quest', {
    action: 'update', id: 'help-fishers', status: 'active'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  q = game.state.quests.find((quest) => quest.id === 'help-fishers');
  assert.equal(q.status, 'active');
  assert.equal(q.stages[0].status, 'active');
  assert.equal(q.respondedBy, 'kael');
  assert.ok(q.respondedAt);
  assert.equal(game.chat.at(-1).meta.event, 'accepted');
  log = DnD.playerQuestLog(game, 'kael', main.id);
  assert.deepEqual(Array.from(log.active).map((quest) => quest.id), ['help-fishers']);
  assert.equal(log.offered.length, 0);

  res = DnD.executeTool(game, 'quest', {
    action: 'add', id: 'decline-me', title: 'Decline Me', offer: true
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'quest', {
    action: 'update', id: 'decline-me', status: 'declined'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const declined = game.state.quests.find((quest) => quest.id === 'decline-me');
  assert.equal(declined.status, 'declined');
  assert.ok(declined.resolvedAt);
  assert.equal(declined.respondedBy, 'kael');
  assert.equal(game.chat.at(-1).meta.event, 'declined');
  log = DnD.playerQuestLog(game, 'kael', main.id);
  assert.equal(log.offered.length, 0);
  assert.ok(log.archived.some((quest) => quest.id === 'decline-me'));
});

test('quests: offers cannot block a side line without the human', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  game.state.activeThreadId = side.id;
  const res = DnD.executeTool(game, 'quest', {
    action: 'add', id: 'side-offer', title: 'Side Offer', offer: true
  }, { content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /human player/);
  assert.equal(game.state.quests.some((quest) => quest.id === 'side-offer'), false);
  assert.equal(main.kind, 'main');
});

test('quests: stage and final status changes emit chat cards', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'event-job', title: 'Event Job', stages: 'A\nB'
  }, { content: CONTENT });
  assert.equal(game.chat.at(-1).meta.event, 'created');

  DnD.executeTool(game, 'quest', {
    action: 'update', id: 'event-job', stage: '1', stage_status: 'done'
  }, { content: CONTENT });
  assert.equal(game.chat.at(-1).meta.event, 'stage_done');
  assert.equal(game.chat.at(-1).meta.stage.text, 'A');
  const q = game.state.quests.find((quest) => quest.id === 'event-job');
  assert.equal(q.stages[1].status, 'active');

  DnD.executeTool(game, 'quest', {
    action: 'update', id: 'event-job', stages: 'A\nB\nC'
  }, { content: CONTENT });
  assert.equal(game.chat.at(-1).meta.event, 'stage_added');
  assert.deepEqual(Array.from(game.chat.at(-1).meta.added), ['C']);
  assert.equal(q.stages[0].status, 'done');
  assert.equal(q.stages[1].status, 'active');
  assert.equal(q.stages[2].status, 'pending');

  DnD.executeTool(game, 'quest', { action: 'done', id: 'event-job' }, { content: CONTENT });
  assert.equal(game.chat.at(-1).meta.event, 'completed');
  assert.equal(q.status, 'completed');

  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'fail-event', title: 'Fail Event', stages: 'One\nTwo'
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', { action: 'fail', id: 'fail-event' }, { content: CONTENT });
  assert.equal(game.chat.at(-1).meta.event, 'failed');
});

test('quests: split branches auto-merge into one shared conflict-aware quest', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'shared-job', title: 'Shared Job', stages: 'A\nB'
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', {
    action: 'update', id: 'shared-job', stage: '1', stage_status: 'done'
  }, { content: CONTENT });

  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  const mainQuest = game.state.quests.find((quest) => quest.id === 'shared-job');
  const branch = game.state.quests.find((quest) => quest.threadId === side.id && quest.rootId === 'shared-job');
  assert.ok(branch, 'split should fork the shared quest');
  assert.deepEqual(Array.from(mainQuest.knownTo), ['kael']);
  assert.deepEqual(Array.from(branch.knownTo), ['mira']);

  game.state.activeThreadId = side.id;
  DnD.executeTool(game, 'quest', {
    action: 'update', id: branch.id, stages: 'A\nB\nD'
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', {
    action: 'update', id: branch.id, stage: '3', stage_status: 'active'
  }, { content: CONTENT });

  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'update', id: mainQuest.id, stages: 'A\nB\nE'
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', {
    action: 'update', id: mainQuest.id, stage: '3', stage_status: 'active'
  }, { content: CONTENT });

  const res = DnD.executeTool(game, 'thread', {
    action: 'merge', from_thread_id: side.id, into_thread_id: main.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /任务同步/);
  assert.match(res.result, /剧情冲突/);
  assert.equal(game.state.quests.some((quest) => quest.id === branch.id), false);
  assert.ok(mainQuest.stages.some((stage) => stage.text === 'D'));
  assert.ok(mainQuest.stages.some((stage) => stage.text === 'E'));
  assert.equal(mainQuest.parallel, true);
  assert.ok(mainQuest.mergeConflicts.some((conflict) => conflict.stage === '后续子目标'));
  assert.ok(mainQuest.knownTo.includes('mira'));
  const mergedCard = [...game.chat].reverse().find((message) => message.role === 'quest' && message.meta?.event === 'merged');
  assert.ok(mergedCard);
  const humanLog = DnD.playerQuestLog(game, 'kael', main.id);
  const visibleMerged = humanLog.active.find((quest) => quest.id === mainQuest.id);
  assert.ok(visibleMerged?.stages.some((stage) => stage.text === 'D'));
  const memory = game.memories.find((entry) => entry.characterId === 'mira'
    && entry.source === 'system'
    && /系统同步/.test(entry.text)
    && /Shared Job/.test(entry.text));
  assert.ok(memory, 'AI should get a system merge memory');
});

test('quests: thread merge auto-merges branches known to the human', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'auto-job', title: 'Auto Job', stages: 'A\nB'
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  const mainQuest = game.state.quests.find((quest) => quest.id === 'auto-job');
  const branch = game.state.quests.find((quest) => quest.threadId === side.id && quest.rootId === 'auto-job');
  assert.ok(branch);
  branch.knownTo = ['kael'];
  game.state.activeThreadId = side.id;
  DnD.executeTool(game, 'quest', {
    action: 'update', id: branch.id, stages: 'A\nB\nD'
  }, { content: CONTENT });
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'update', id: mainQuest.id, stages: 'A\nB\nE'
  }, { content: CONTENT });

  const res = DnD.executeTool(game, 'thread', {
    action: 'merge', from_thread_id: side.id, into_thread_id: main.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /任务同步/);
  assert.equal(game.state.quests.some((quest) => quest.id === branch.id), false);
  assert.ok(mainQuest.stages.some((stage) => stage.text === 'D'));
  assert.ok(mainQuest.stages.some((stage) => stage.text === 'E'));
  assert.equal(mainQuest.pendingMerge, false);
  assert.ok(mainQuest.knownTo.includes('mira'));
  assert.ok([...game.chat].reverse().some((message) => message.role === 'quest' && message.meta?.event === 'merged'));
});

test('quests: auto merge keeps done over failed and flags the conflict for DM review', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'conflict-job', title: 'Conflict Job', stages: 'A'
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  const mainQuest = game.state.quests.find((quest) => quest.id === 'conflict-job');
  const branch = game.state.quests.find((quest) => quest.threadId === side.id && quest.rootId === 'conflict-job');
  assert.ok(branch);

  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'update', id: mainQuest.id, stage: '1', stage_status: 'done'
  }, { content: CONTENT });
  game.state.activeThreadId = side.id;
  DnD.executeTool(game, 'quest', {
    action: 'update', id: branch.id, stage: '1', stage_status: 'failed'
  }, { content: CONTENT });

  const res = DnD.executeTool(game, 'thread', {
    action: 'merge', from_thread_id: side.id, into_thread_id: main.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /任务同步/);
  assert.equal(game.state.quests.some((quest) => quest.id === branch.id), false);
  assert.equal(mainQuest.stages.length, 1);
  assert.equal(mainQuest.stages[0].text, 'A');
  assert.equal(mainQuest.stages[0].status, 'done');
  assert.ok(mainQuest.mergeConflicts.some((conflict) => conflict.stage === 'A'));
  const mergedCard = [...game.chat].reverse().find((message) => message.role === 'quest' && message.meta?.event === 'merged');
  assert.ok(mergedCard);
  assert.doesNotMatch(mergedCard.text, /冲突/);

  DnD.executeTool(game, 'quest', {
    action: 'update', id: mainQuest.id, stage: '1', stage_status: 'done'
  }, { content: CONTENT });
  assert.equal(mainQuest.mergeConflicts.length, 0);
});

test('quests: new side-line quests auto-merge into the shared list', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  game.state.activeThreadId = side.id;
  const res = DnD.executeTool(game, 'quest', {
    action: 'add',
    id: 'alley-job',
    title: 'Alley Job',
    giver: 'Willem',
    stages: 'Check the alley\nReport back'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  const q = game.state.quests.find((quest) => quest.id === 'alley-job');
  assert.equal(q.threadId, side.id);
  assert.deepEqual(Array.from(q.knownTo), ['mira']);
  assert.equal(DnD.playerQuestLog(game, 'kael', side.id).active.length, 0);

  const merge = DnD.executeTool(game, 'thread', {
    action: 'merge', from_thread_id: side.id, into_thread_id: main.id
  }, { content: CONTENT });
  assert.equal(merge.ok, true);
  assert.match(merge.result, /任务同步/);
  assert.equal(q.threadId, main.id);
  assert.ok(q.knownTo.includes('kael'));
  assert.equal(DnD.playerQuestLog(game, 'kael', main.id).active.length, 1);
  const mergedCard = [...game.chat].reverse().find((message) => message.role === 'quest' && message.meta?.event === 'merged');
  assert.equal(mergedCard.meta.merge.newQuest, true);
  const memory = game.memories.find((entry) => entry.characterId === 'mira'
    && entry.source === 'system'
    && /新任务/.test(entry.text)
    && /Alley Job/.test(entry.text));
  assert.ok(memory);
});

test('quests: AI-AI line merges use the same automatic quest merge', () => {
  const game = threadGame();
  const pip = DnD.newCharacter('pip', {
    name: 'Pip', race: 'Halfling', class: 'Rogue', level: 1,
    abilities: { str: 8, dex: 16, con: 12, int: 12, wis: 10, cha: 14 }
  });
  game.characters.pip = pip;
  game.players.pip = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('pip');
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  if (main && !main.present.includes('pip')) main.present.push('pip');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'ai-shared', title: 'AI Shared', stages: 'A'
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '南巷', character_ids: ['pip'], location: 'South Alley'
  }, { content: CONTENT });
  const north = game.state.threads.find((thread) => thread.name === '北巷');
  const south = game.state.threads.find((thread) => thread.name === '南巷');
  const northQuest = game.state.quests.find((quest) => quest.threadId === north.id && quest.rootId === 'ai-shared');
  const southQuest = game.state.quests.find((quest) => quest.threadId === south.id && quest.rootId === 'ai-shared');
  assert.ok(northQuest);
  assert.ok(southQuest);
  game.state.activeThreadId = north.id;
  DnD.executeTool(game, 'quest', {
    action: 'update', id: northQuest.id, stage: '1', stage_status: 'done'
  }, { content: CONTENT });
  game.state.activeThreadId = south.id;
  DnD.executeTool(game, 'quest', {
    action: 'update', id: southQuest.id, stage: '1', stage_status: 'active'
  }, { content: CONTENT });

  const res = DnD.executeTool(game, 'thread', {
    action: 'merge', from_thread_id: south.id, into_thread_id: north.id
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /任务同步/);
  assert.equal(game.state.quests.some((quest) => quest.id === southQuest.id), false);
  assert.ok(northQuest.knownTo.includes('mira'));
  assert.ok(northQuest.knownTo.includes('pip'));
  assert.ok(game.memories.some((entry) => entry.characterId === 'mira' && entry.source === 'system' && /AI Shared/.test(entry.text)));
  assert.ok(game.memories.some((entry) => entry.characterId === 'pip' && entry.source === 'system' && /AI Shared/.test(entry.text)));
  assert.equal(northQuest.stages[0].status, 'done');
});

test('quests: legacy pending branches auto-merge on load', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'legacy-branch', title: 'Legacy Branch', stages: 'A'
  }, { content: CONTENT });
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  const mainQuest = game.state.quests.find((quest) => quest.id === 'legacy-branch');
  const branch = game.state.quests.find((quest) => quest.threadId === side.id && quest.rootId === 'legacy-branch');
  assert.ok(branch);
  branch.pendingMerge = true;
  branch.mergeTargetId = mainQuest.id;
  branch.knownTo = ['mira'];
  const loaded = DnD.ensureGame(game);
  assert.equal(loaded.state.quests.some((quest) => quest.id === branch.id), false);
  const merged = loaded.state.quests.find((quest) => quest.id === mainQuest.id);
  assert.ok(merged.knownTo.includes('mira'));
  assert.equal(merged.pendingMerge, false);
});

test('quests: category separates mainline plot from NPC side quests and can be corrected', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'main-plot', title: 'Main Plot', stages: 'A'
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'npc-side', title: 'NPC Side', giver: 'Mara Voss', stages: 'A'
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'explicit-side', title: 'Explicit Side', category: 'side', stages: 'A'
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'explicit-main', title: 'Explicit Main', category: 'main', giver: 'The King', stages: 'A'
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'offered-side', title: 'Offered Side', offer: true
  }, { content: CONTENT });
  const byId = (id) => game.state.quests.find((quest) => quest.id === id);
  assert.equal(byId('main-plot').category, 'main');
  assert.equal(byId('npc-side').category, 'side');
  assert.equal(byId('explicit-side').category, 'side');
  assert.equal(byId('explicit-main').category, 'main');
  assert.equal(byId('offered-side').category, 'side');

  const list = DnD.executeTool(game, 'quest', { action: 'list' }, { content: CONTENT });
  assert.match(list.result, /类别：主线/);
  assert.match(list.result, /类别：支线/);

  let res = DnD.executeTool(game, 'quest', {
    action: 'update', id: 'npc-side', category: 'main'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(byId('npc-side').category, 'main');
  res = DnD.executeTool(game, 'quest', {
    action: 'update', id: 'npc-side', category: 'side'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(byId('npc-side').category, 'side');

  const log = DnD.playerQuestLog(game, 'kael', main.id);
  assert.equal(log.active.find((quest) => quest.id === 'main-plot').category, 'main');
  assert.equal(log.active.find((quest) => quest.id === 'npc-side').category, 'side');
  assert.equal(log.offered.find((quest) => quest.id === 'offered-side').category, 'side');
  const digest = DnD.stateDigest(game.state);
  assert.equal(digest.quests.find((quest) => quest.id === 'main-plot').category, 'main');
  assert.equal(digest.quests.find((quest) => quest.id === 'npc-side').category, 'side');
});

test('quests: legacy quests infer category from giver and offer status', () => {
  const game = sampleGame();
  game.state.quests.push(
    { id: 'legacy-main', title: 'Legacy Main', status: 'active', stages: 'A' },
    { id: 'legacy-side', title: 'Legacy Side', status: 'active', giver: 'Mara Voss', stages: 'A' },
    { id: 'legacy-offer', title: 'Legacy Offer', status: 'offered' }
  );
  const loaded = DnD.ensureGame(game);
  const byId = (id) => loaded.state.quests.find((quest) => quest.id === id);
  assert.equal(byId('legacy-main').category, 'main');
  assert.equal(byId('legacy-side').category, 'side');
  assert.equal(byId('legacy-offer').category, 'side');
});

test('quests: moving characters carries only quests whose witnesses all moved', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.executeTool(game, 'thread', {
    action: 'split', name: '北巷', character_ids: ['mira'], location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === '北巷');
  game.state.activeThreadId = side.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'mira-only', title: 'Mira Only', known_to: ['mira']
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'shared-with-kael', title: 'Shared With Kael', known_to: ['mira', 'kael']
  }, { content: CONTENT });

  const res = DnD.executeTool(game, 'thread', {
    action: 'move', thread_id: main.id, character_ids: ['mira']
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.quests.find((quest) => quest.id === 'mira-only').threadId, main.id);
  assert.equal(game.state.quests.find((quest) => quest.id === 'shared-with-kael').threadId, side.id);
});

test('quests: stages and witnesses survive export/import', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add',
    id: 'export-job',
    title: 'Export Job',
    giver: 'Mara Voss',
    stages: 'Find the key\nOpen the vault',
    notes: 'DM only'
  }, { content: CONTENT });
  DnD.executeTool(game, 'quest', {
    action: 'update', id: 'export-job', stage: '1', stage_status: 'done'
  }, { content: CONTENT });

  const imported = DnD.importSave(DnD.exportSave(game));
  const q = imported.state.quests.find((quest) => quest.id === 'export-job');
  assert.equal(q.giver, 'Mara Voss');
  assert.equal(q.stages.length, 2);
  assert.equal(q.stages[0].status, 'done');
  assert.equal(q.stages[1].status, 'active');
  assert.ok(q.knownTo.includes('kael'));
  assert.equal(q.notes, 'DM only');
});

test('quests: legacy records gain a stage and default witnesses on load', () => {
  const game = sampleGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.quests.push({
    id: 'legacy-job',
    title: 'Legacy Job',
    status: 'active',
    objective: 'Do the old thing',
    threadId: main.id
  });
  const loaded = DnD.ensureGame(game);
  const q = loaded.state.quests.find((quest) => quest.id === 'legacy-job');
  assert.equal(q.stages.length, 1);
  assert.equal(q.stages[0].text, 'Do the old thing');
  assert.equal(q.stages[0].status, 'active');
  assert.ok(q.knownTo.includes('kael'));
  assert.equal(q.resolvedAt, null);
});

test('quests: explicit failure archives the quest and marks open stages failed', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;
  DnD.executeTool(game, 'quest', {
    action: 'add', title: 'Save the boat', stages: 'Reach the dock\nCut the rope'
  }, { content: CONTENT });
  const q = game.state.quests.find((quest) => quest.id === 'save-the-boat');
  DnD.executeTool(game, 'quest', {
    action: 'update', id: 'save-the-boat', stage: '1', stage_status: 'done'
  }, { content: CONTENT });
  const res = DnD.executeTool(game, 'quest', { action: 'fail', id: 'save-the-boat' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(q.status, 'failed');
  assert.equal(q.stages[0].status, 'done');
  assert.equal(q.stages[1].status, 'failed');
  assert.ok(q.resolvedAt);
  assert.equal(DnD.playerQuestLog(game, 'kael', main.id).active.length, 0);
  assert.equal(DnD.playerQuestLog(game, 'kael', main.id).archived.length, 1);

  const reloaded = DnD.ensureGame(game);
  const stored = reloaded.state.quests.find((quest) => quest.id === 'save-the-boat');
  assert.equal(stored.status, 'failed');
  assert.equal(stored.stages[0].status, 'done');
  assert.equal(stored.stages[1].status, 'failed');
});
