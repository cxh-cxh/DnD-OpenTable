import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './helpers/core-harness.mjs';
import { createFixtures } from './helpers/fixtures.mjs';

const { DnD } = loadCore();
const { threadGame } = createFixtures(DnD);

const CONTENT = { files: {} };

function withCombatSession(game, xp = { combat_minor: 25, combat_major: 75 }) {
  game.scenario = {
    ...(game.scenario || {}),
    sessionPlan: [{
      id: 's1',
      number: 1,
      title: 'Combat test',
      fallback: { xp }
    }]
  };
  game.state.session.planId = 's1';
  game.state.session.number = 1;
}

function openCombat(game, scene = 'Goblins rush the road, blades drawn.') {
  return DnD.executeTool(game, 'round', { action: 'open', scene }, {
    threadId: 'main',
    settings: {}
  });
}

function declareBoth(game, miraAction = 'ACTION: Fire Bolt at the lead goblin.', kaelAction = 'Kael swings his longsword at the lead goblin.') {
  DnD.roundDeclare(game, 'main', 'mira', {
    status: 'declared',
    action: miraAction,
    intent: 'Keep the goblins off Kael.',
    target: 'kael'
  });
  DnD.roundDeclare(game, 'main', 'kael', {
    status: 'submitted',
    action: kaelAction
  });
}

test('combat: a combat round reuses the explore round and keeps MOVE/ACTION/BONUS in the action', () => {
  const game = threadGame();
  const mira = game.characters.mira;
  mira.attacks = [{ name: 'Fire Bolt', bonus: 5, damage: '1d10' }];
  mira.inventory = [{ name: 'Dagger' }];

  const opened = openCombat(game);
  assert.equal(opened.ok, true);
  assert.equal(DnD.roundForThread(game, 'main').mode, 'explore');

  const reply = DnD.parsePlayerReply([
    'SAY: 别让它靠近！',
    'MOVE: 退到马车后面。',
    'ACTION: 向领头的地精发射火焰箭。',
    'BONUS: none',
    'TARGET: kael',
    'INTENT: 保持距离，掩护 Kael。'
  ].join('\n'));
  DnD.roundDeclare(game, 'main', 'mira', {
    status: 'declared',
    action: reply.do,
    intent: reply.intent,
    target: reply.target
  });
  DnD.roundDeclare(game, 'main', 'kael', {
    status: 'submitted',
    action: 'Kael 举盾上前，挥剑砍向领头的地精。'
  });

  const summary = DnD.roundSummary(game, 'main');
  assert.match(summary, /MOVE: 退到马车后面/);
  assert.match(summary, /ACTION: 向领头的地精发射火焰箭/);
  assert.doesNotMatch(summary, /BONUS/);
  assert.match(summary, /INTENT: 保持距离，掩护 Kael/);
  assert.match(summary, /TARGET: kael/);
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), true);
});

test('combat: resolve advances the line clock once and awards combat XP to the round participants', () => {
  const game = threadGame();
  withCombatSession(game);
  const main = game.state.threads.find((thread) => thread.id === 'main');
  const before = { day: main.clock.day, minute: main.clock.minute };

  openCombat(game);
  declareBoth(game);
  DnD.roundMarkReview(game, 'main');

  const res = DnD.executeTool(game, 'round', {
    action: 'resolve',
    duration_minutes: 1,
    note: 'one combat round',
    xp_awards: [{ kind: 'combat_minor' }]
  }, { threadId: 'main', settings: {} });

  assert.equal(res.ok, true);
  assert.equal(main.clock.day, before.day);
  assert.equal(main.clock.minute, before.minute + 1);
  assert.equal(DnD.roundForThread(game, 'main').phase, 'resolved');
  assert.equal(game.characters.kael.xp, 25);
  assert.equal(game.characters.mira.xp, 25);
  assert.match(DnD.roundSummary(game, 'main'), /本轮耗时：1 分钟/);
  assert.match(game.worldLog.map((entry) => entry.summary).join('\n'), /Kael 获得 25 XP、Mira 获得 25 XP/);
});

test('combat: a character downed before declaring is excluded and gets no combat XP', () => {
  const game = threadGame();
  withCombatSession(game);
  openCombat(game);

  const downed = DnD.executeTool(game, 'character', {
    action: 'damage',
    id: 'mira',
    amount: 999
  }, { content: CONTENT });
  assert.equal(downed.ok, true);
  assert.match(downed.result, /death saves/);

  DnD.roundDeclare(game, 'main', 'kael', {
    status: 'submitted',
    action: 'Kael 挡在 Mira 前面。'
  });
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), true);
  const round = DnD.roundForThread(game, 'main');
  assert.equal(round.participants.find((entry) => entry.id === 'mira').status, 'excluded');

  DnD.roundMarkReview(game, 'main');
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve',
    duration_minutes: 1,
    xp_awards: [{ kind: 'combat_minor' }]
  }, { threadId: 'main', settings: {} });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.xp, 25);
  assert.equal(game.characters.mira.xp, 0);
});

test('combat: a downed participant rejoins the next round after healing above 0 HP', () => {
  const game = threadGame();
  DnD.executeTool(game, 'character', { action: 'damage', id: 'mira', amount: 999 }, { content: CONTENT });

  const first = DnD.roundOpen(game, 'main', { scene: 'The goblins close in.' });
  assert.deepEqual(Array.from(first.participants, (entry) => entry.id), ['kael']);
  DnD.roundResolve(game, 'main', { durationMinutes: 1 });

  DnD.executeTool(game, 'character', { action: 'heal', id: 'mira', amount: 1 }, { content: CONTENT });
  const second = DnD.roundOpen(game, 'main', { scene: 'Mira pushes herself up.' });
  assert.deepEqual(Array.from(second.participants, (entry) => entry.id).sort(), ['kael', 'mira']);
});

test('combat: disabling conditions exclude a character at positive HP; prone does not', () => {
  const game = threadGame();
  const kael = game.characters.kael;

  kael.combat.conditions = ['unconscious'];
  assert.equal(DnD.roundCanAct(game, 'kael'), false);
  assert.equal(DnD.roundCanAct(game, 'mira'), true);

  kael.combat.conditions = ['昏迷'];
  assert.equal(DnD.roundCanAct(game, 'kael'), false);

  kael.combat.conditions = ['prone'];
  assert.equal(DnD.roundCanAct(game, 'kael'), true);
});

test('combat: temporary HP absorbs damage before current HP and healing cannot exceed max', () => {
  const game = threadGame();
  const kael = game.characters.kael;
  kael.combat.hp = { current: 10, max: 12, temp: 3 };

  const damaged = DnD.executeTool(game, 'character', {
    action: 'damage',
    id: 'kael',
    amount: 5
  }, { content: CONTENT });
  assert.equal(damaged.ok, true);
  assert.deepEqual({ ...kael.combat.hp }, { current: 8, max: 12, temp: 0 });

  const healed = DnD.executeTool(game, 'character', {
    action: 'heal',
    id: 'kael',
    amount: 99
  }, { content: CONTENT });
  assert.equal(healed.ok, true);
  assert.equal(kael.combat.hp.current, 12);
});

test('combat: a defeated combat enemy leaves the NPC list', () => {
  const game = threadGame();
  const added = DnD.executeTool(game, 'npc', {
    action: 'add',
    id: 'goblin',
    name: 'Goblin',
    hp: 7,
    ac: 13,
    attacks: [{ name: 'Scimitar', bonus: 4, damage: '1d6+2' }],
    in_scene: true
  }, { threadId: 'main', content: CONTENT });
  assert.equal(added.ok, true);
  assert.equal(game.state.npcs.find((entry) => entry.id === 'goblin').combatant, true);

  const damaged = DnD.executeTool(game, 'npc', {
    action: 'damage',
    id: 'goblin',
    amount: 7
  }, { threadId: 'main', content: CONTENT });
  assert.equal(damaged.ok, true);
  assert.equal(game.state.npcs.some((entry) => entry.id === 'goblin'), false);
  assert.match(damaged.result, /从 NPC 列表移除/);
});

test('combat: persistent combat NPCs stay in the list after defeat', () => {
  const game = threadGame();
  DnD.executeTool(game, 'npc', {
    action: 'add',
    id: 'boss',
    name: 'Boss',
    hp: 7,
    ac: 15,
    attacks: [{ name: 'Claw', bonus: 5, damage: '1d8+3' }],
    persistent: true,
    in_scene: true
  }, { threadId: 'main', content: CONTENT });
  const damaged = DnD.executeTool(game, 'npc', {
    action: 'damage',
    id: 'boss',
    amount: 7
  }, { threadId: 'main', content: CONTENT });
  assert.equal(damaged.ok, true);
  const boss = game.state.npcs.find((entry) => entry.id === 'boss');
  assert.ok(boss);
  assert.equal(boss.hp.current, 0);

  const marked = DnD.executeTool(game, 'npc', {
    action: 'set',
    id: 'boss',
    status: 'dead'
  }, { threadId: 'main', content: CONTENT });
  assert.equal(marked.ok, true);
  assert.equal(game.state.npcs.find((entry) => entry.id === 'boss').status, 'dead');
});

test('combat: invalid combat XP leaves the round in review and the clock unchanged', () => {
  const game = threadGame();
  withCombatSession(game, { combat_minor: 25 });
  const main = game.state.threads.find((thread) => thread.id === 'main');
  const before = { day: main.clock.day, minute: main.clock.minute };

  openCombat(game);
  declareBoth(game);
  DnD.roundMarkReview(game, 'main');

  const res = DnD.executeTool(game, 'round', {
    action: 'resolve',
    duration_minutes: 1,
    xp_awards: [{ kind: 'combat_major' }]
  }, { threadId: 'main', settings: {} });

  assert.equal(res.ok, false);
  assert.match(res.result, /kind not in the current session fallback\.xp/);
  assert.equal(DnD.roundForThread(game, 'main').phase, 'review');
  assert.deepEqual({ day: main.clock.day, minute: main.clock.minute }, before);
});

test('combat: resolve is rejected before the review phase', () => {
  const game = threadGame();
  openCombat(game);

  const res = DnD.executeTool(game, 'round', {
    action: 'resolve',
    duration_minutes: 1
  }, { threadId: 'main', settings: {} });

  assert.equal(res.ok, false);
  assert.match(res.result, /only available during review/);
  assert.equal(DnD.roundForThread(game, 'main').phase, 'declare');
});

test('combat: NPC damage and healing cannot cross lines', () => {
  const game = threadGame();
  DnD.executeTool(game, 'thread', {
    action: 'split',
    name: 'North Alley',
    character_ids: ['mira'],
    location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === 'North Alley');
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  DnD.executeTool(game, 'npc', {
    action: 'add',
    id: 'goblin',
    name: 'Goblin',
    hp: 7,
    ac: 13,
    in_scene: true
  }, { threadId: side.id, content: CONTENT });
  const goblin = game.state.npcs.find((entry) => entry.id === 'goblin');
  game.state.activeThreadId = main.id;

  let res = DnD.executeTool(game, 'npc', {
    action: 'damage',
    id: 'goblin',
    amount: 1
  }, { threadId: main.id, content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /another line/);
  assert.equal(goblin.hp.current, 7);

  res = DnD.executeTool(game, 'npc', {
    action: 'heal',
    id: 'goblin',
    amount: 1
  }, { threadId: main.id, content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /another line/);
  assert.equal(goblin.hp.current, 7);

  game.state.activeThreadId = side.id;
  res = DnD.executeTool(game, 'npc', {
    action: 'damage',
    id: 'goblin',
    amount: 1
  }, { threadId: side.id, content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(goblin.hp.current, 6);
});

test('combat: a character-attributed roll cannot cross lines or consume their ammo', () => {
  const game = threadGame();
  DnD.executeTool(game, 'thread', {
    action: 'split',
    name: 'North Alley',
    character_ids: ['mira'],
    location: 'North Alley'
  }, { content: CONTENT });
  const side = game.state.threads.find((thread) => thread.name === 'North Alley');
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.characters.mira.inventory = [
    { id: 'bolts', name: 'bolts', quantity: 2, tags: ['ammunition'], equipped: false }
  ];
  game.state.activeThreadId = main.id;
  const beforeRolls = game.rolls.length;

  let res = DnD.executeTool(game, 'roll_dice', {
    expression: '1d20+4',
    reason: 'Mira fires from the wrong line',
    character_id: 'mira',
    consume_ammo: true
  }, { threadId: main.id, content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /current line/);
  assert.equal(game.characters.mira.inventory[0].quantity, 2);
  assert.equal(game.rolls.length, beforeRolls);

  res = DnD.executeTool(game, 'roll_dice', {
    expression: '1d20+4',
    reason: 'Mira fires from the side line',
    character_id: 'mira',
    consume_ammo: true
  }, { headlessThreadId: side.id, content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.characters.mira.inventory[0].quantity, 1);
});

test('combat: a character-attributed roll is line-scoped even without ammo', () => {
  const game = threadGame();
  DnD.executeTool(game, 'thread', {
    action: 'split',
    name: 'North Alley',
    character_ids: ['mira'],
    location: 'North Alley'
  }, { content: CONTENT });
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  game.state.activeThreadId = main.id;

  const res = DnD.executeTool(game, 'roll_dice', {
    expression: '1d20+2',
    reason: 'Mira checks the alley from the wrong line',
    character_id: 'mira'
  }, { threadId: main.id, content: CONTENT });
  assert.equal(res.ok, false);
  assert.match(res.result, /current line/);
});
