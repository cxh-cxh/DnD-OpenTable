import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './helpers/core-harness.mjs';
import { createFixtures } from './helpers/fixtures.mjs';

const { DnD } = loadCore();
const { threadGame, addAi } = createFixtures(DnD);

function mainThread(game) {
  return game.state.threads.find((thread) => thread.kind === 'main');
}

function addCharacter(game, id, controller) {
  const ch = DnD.newCharacter(id, {
    name: id,
    race: 'Human',
    class: 'Rogue',
    level: 1,
    abilities: { str: 10, dex: 14, con: 12, int: 12, wis: 10, cha: 13 }
  });
  game.characters[id] = ch;
  game.players[id] = { controller, enabled: controller === 'ai', api: null };
  game.state.party.push(id);
  mainThread(game).present.push(id);
  return ch;
}

test('round tool: public time/location in the scene stays in chat', () => {
  const game = threadGame();
  const scene = '时间：霜月 12 日，08:21，冷雨。地点：老磨坊。\n\n门半开着。';
  DnD.executeTool(game, 'round', { action: 'open', scene }, { threadId: 'main' });
  const message = game.chat.find((entry) => entry.meta?.roundScene);
  assert.equal(message?.text, scene);
});

test('round: open stores handoff and posts it after the scene', () => {
  const game = threadGame();
  const res = DnD.executeTool(game, 'round', {
    action: 'open',
    scene: '门开着。屋里很暗。',
    handoff: '桌上有一盏还亮着的灯。'
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(res.deferred.payload.handoff, '桌上有一盏还亮着的灯。');
  const scene = game.chat.find((m) => m.meta?.roundScene);
  const handoff = game.chat.find((m) => m.meta?.handoff);
  assert.equal(scene.text, '门开着。屋里很暗。');
  assert.equal(handoff.text, '桌上有一盏还亮着的灯。');
  assert.equal(handoff.meta.roundId, DnD.roundForThread(game, 'main').id);
  assert.equal(DnD.roundForThread(game, 'main').handoff, '桌上有一盏还亮着的灯。');
});

test('round: open posts a question card for the human', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', {
    action: 'open',
    scene: '门开着。',
    handoff: '灯还亮着。',
    question: '你做什么？',
    options: ['推门', '先听动静']
  }, { threadId: 'main' });
  const round = DnD.roundForThread(game, 'main');
  const card = game.chat.find((m) => m.role === 'round-question');
  assert.ok(card);
  assert.equal(card.meta.roundId, round.id);
  assert.equal(card.meta.question, '你做什么？');
  assert.deepEqual(Array.from(card.meta.options), ['推门', '先听动静']);
  assert.equal(card.meta.includeInHistory, false);
});

test('round: legacy open rounds get a question card after the handoff', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', {
    action: 'open',
    scene: '门开着。',
    handoff: '灯还亮着。',
    question: '你做什么？',
    options: ['推门', '先听动静']
  }, { threadId: 'main' });
  const handoffIndex = game.chat.findIndex((m) => m.meta?.handoff);
  game.chat = game.chat.filter((m) => m.role !== 'round-question');
  assert.equal(DnD.ensureRoundQuestionCards(game), 1);
  const cardIndex = game.chat.findIndex((m) => m.role === 'round-question');
  assert.equal(cardIndex, handoffIndex + 1);
  assert.equal(DnD.ensureRoundQuestionCards(game), 0);
});

test('round: handoff is capped and drops sentences already in scene', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', {
    action: 'open',
    scene: '门开着。屋里很暗。',
    handoff: '门开着。桌上有一盏还亮着的灯。'
  }, { threadId: 'main' });
  assert.equal(game.chat.find((m) => m.meta?.handoff).text, '桌上有一盏还亮着的灯。');

  const second = threadGame();
  const round = DnD.roundOpen(second, 'main', {
    scene: 'A door.',
    handoff: 'x'.repeat(700)
  });
  assert.equal(round.handoff.length, 600);
});

test('round: handoff requires scene', () => {
  const game = threadGame();
  const res = DnD.executeTool(game, 'round', {
    action: 'open',
    handoff: 'Only a handoff.'
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /scene/);
});

test('round: review-handled actions include reject, reference, conflict and warn', () => {
  for (const action of ['resolve', 'reject', 'reference', 'conflict', 'warn', 'close']) {
    assert.equal(DnD.roundReviewActionHandled(action), true, action);
  }
  for (const action of ['open', 'status', 'join', 'next', '', 'nonsense']) {
    assert.equal(DnD.roundReviewActionHandled(action), false, action);
  }
});

test('round: tool action normalizes case and unknown values to open', () => {
  assert.equal(DnD.roundToolAction({ action: 'Open' }), 'open');
  assert.equal(DnD.roundToolAction({ action: ' status ' }), 'status');
  assert.equal(DnD.roundToolAction({ action: 'nonsense' }), 'open');
  assert.equal(DnD.roundToolAction({}), 'open');
});

test('round: a handoff that only repeats scene is rejected when required', () => {
  const game = threadGame();
  const res = DnD.executeTool(game, 'round', {
    action: 'open',
    scene: '门开着。',
    handoff: '门开着。'
  }, { threadId: 'main', requireHandoff: true });
  assert.equal(res.ok, false);
  assert.match(res.result, /handoff/);
  assert.equal(DnD.roundForThread(game, 'main'), null);
  assert.equal(game.chat.some((m) => m.meta?.roundScene), false);
});

test('round: short new handoff sentences survive scene dedupe', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', {
    action: 'open',
    scene: '走廊尽头有一扇门。',
    handoff: '走。'
  }, { threadId: 'main' });
  assert.equal(game.chat.find((m) => m.meta?.handoff).text, '走。');

  const mixed = threadGame();
  DnD.executeTool(mixed, 'round', {
    action: 'open',
    scene: 'A door.',
    handoff: 'He nods. 门开了。'
  }, { threadId: 'main' });
  assert.equal(mixed.chat.find((m) => m.meta?.handoff).text, 'He nods. 门开了。');
});

test('round: chat scene is capped with the stored round scene', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', {
    action: 'open',
    scene: 'x'.repeat(4001),
    handoff: 'HANDOFF'
  }, { threadId: 'main' });
  assert.equal(game.chat.find((m) => m.meta?.roundScene).text.length, 4000);
  assert.equal(DnD.roundForThread(game, 'main').scene.length, 4000);
});

test('round: opening text combines scene, handoff and extra exactly once', () => {
  const game = threadGame();
  const round = DnD.roundOpen(game, 'main', { scene: 'SCENE', handoff: 'HANDOFF' });
  assert.equal(DnD.roundOpeningText(round), 'SCENE\n\nHANDOFF');
  assert.equal(DnD.roundOpeningText(round, 'HANDOFF'), 'SCENE\n\nHANDOFF');
  assert.equal(DnD.roundOpeningText(round, 'EXTRA'), 'SCENE\n\nHANDOFF\n\nEXTRA');
  assert.equal(DnD.roundOpeningText(null, 'ONLY'), 'ONLY');
});

test('round: opening args require scene and handoff', () => {
  assert.match(DnD.roundOpeningArgsError({ scene: '', handoff: 'H' }), /scene/);
  assert.match(DnD.roundOpeningArgsError({ scene: 'S', handoff: '' }), /handoff/);
  assert.equal(DnD.roundOpeningArgsError({ scene: 'S', handoff: 'H' }), '');
});

test('round: equipment summary gives the DM each participant attacks and inventory', () => {
  const game = threadGame();
  const aelira = addAi(game, 'aelira', 'Aelira Duskmere', 'Wizard');
  aelira.inventory = [{ name: 'Quarterstaff' }, { name: 'Dagger' }];
  aelira.attacks = [
    { name: 'Fire Bolt (cantrip)' },
    { name: 'Quarterstaff' },
    { name: 'Dagger' }
  ];
  const torvald = addAi(game, 'torvald', 'Torvald Rusk', 'Fighter');
  torvald.inventory = [{ name: 'Light crossbow' }, { name: 'bolts' }];
  torvald.attacks = [{ name: 'Light crossbow' }];
  DnD.roundOpen(game, 'main', { scene: 'A door.' });

  const summary = DnD.roundEquipmentSummary(game, 'main');
  const aeliraLine = summary.split('\n').find((line) => line.includes('Aelira Duskmere'));
  const torvaldLine = summary.split('\n').find((line) => line.includes('Torvald Rusk'));
  assert.match(aeliraLine, /Quarterstaff/);
  assert.match(aeliraLine, /Dagger/);
  assert.doesNotMatch(aeliraLine, /Light crossbow/);
  assert.match(torvaldLine, /Light crossbow/);
});

test('round: only the scheduled line may open, and resolve re-schedules', () => {
  const game = threadGame();
  const main = mainThread(game);
  const side = DnD.normalizeThread({
    id: 'side-early',
    name: '北巷',
    kind: 'side',
    location: 'North Alley',
    present: ['mira'],
    clock: DnD.addWorldMinutes(main.clock, -10)
  });
  game.state.threads.push(side);

  assert.equal(DnD.scheduledLineThread(game).id, side.id);
  assert.throws(() => DnD.roundOpen(game, main.id, { scene: 'A door.' }), /还没轮到/);

  DnD.roundOpen(game, side.id, { scene: 'A window.' });
  assert.equal(DnD.openRoundThread(game).id, side.id);
  assert.throws(() => DnD.roundOpen(game, main.id, { scene: 'A door.' }), /未结算的 round/);

  side.clock = DnD.addWorldMinutes(main.clock, 10);
  DnD.roundResolve(game, side.id, { durationMinutes: 20 });
  assert.equal(DnD.scheduledLineThread(game).id, main.id);
  DnD.roundOpen(game, main.id, { scene: 'A door.' });
  assert.equal(DnD.openRoundThread(game).id, main.id);
  assert.throws(() => DnD.roundOpen(game, side.id, { scene: 'A window.' }), /未结算的 round/);
});

test('round: side resolve uses the DM duration and may pass the main frontier', () => {
  const game = threadGame();
  const main = mainThread(game);
  const side = DnD.normalizeThread({
    id: 'side-early',
    name: '北巷',
    kind: 'side',
    location: 'North Alley',
    present: ['mira'],
    clock: DnD.addWorldMinutes(main.clock, -10)
  });
  game.state.threads.push(side);
  DnD.roundOpen(game, side.id, { scene: 'A window.' });
  DnD.roundMarkReview(game, side.id);
  game.state.activeThreadId = side.id;

  const res = DnD.executeTool(game, 'round', {
    action: 'resolve',
    duration_minutes: 20
  }, { threadId: side.id, settings: {} });
  assert.equal(res.ok, true);
  assert.equal(side.clock.day, main.clock.day);
  assert.equal(side.clock.minute, main.clock.minute + 10);
  assert.equal(DnD.scheduledLineThread(game).id, main.id);
});

test('round: open without question preserves the DM narration as-is', () => {
  const game = threadGame();
  const round = DnD.roundOpen(game, 'main', { scene: 'A door.' });
  assert.equal(round.question, '');
  assert.equal(DnD.roundForThread(game, 'main').question, '');
});

test('round: normalizeRound fills defaults and caps', () => {
  const round = DnD.normalizeRound({
    mode: 'bogus',
    phase: 'bogus',
    participants: Array(30).fill({ id: 'pc', status: 'bogus', action: 'x'.repeat(5000), talk: 'y'.repeat(5000) }),
    options: Array.from({ length: 20 }, (_, index) => `option-${index}-${'x'.repeat(500)}`),
    reference: { from: 'a', to: 'b', text: 'x'.repeat(5000) },
    maxRevisions: 99
  }, { day: 1, minute: 480 });
  assert.equal(round.mode, 'explore');
  assert.equal(round.phase, 'declare');
  assert.equal(round.maxRevisions, 3);
  assert.equal(round.participants.length, 1);
  assert.equal(round.options.length, 8);
  assert.ok(round.participants[0].action.length <= 2000);
  assert.ok(round.participants[0].talk.length <= 500);
  assert.ok(round.reference.text.length <= 500);
});

test('round: normalizeRound defaults a missing round to null', () => {
  assert.equal(DnD.normalizeRound(undefined), null);
  assert.equal(DnD.normalizeRound('nope'), null);
});

test('round: normalizeThread preserves a round', () => {
  const game = threadGame();
  const main = mainThread(game);
  main.round = DnD.normalizeRound({
    mode: 'explore',
    phase: 'declare',
    participants: [{ id: 'kael', status: 'pending' }]
  });
  const again = DnD.ensureGame(game);
  const round = mainThread(again).round;
  assert.ok(round);
  assert.equal(round.participants[0].id, 'kael');
  assert.equal(round.participants[0].status, 'pending');
});

test('round: participant ids exclude waits, downed, resting and absent characters', () => {
  const game = threadGame();
  const main = mainThread(game);
  const down = addCharacter(game, 'down', 'ai');
  down.combat.hp.current = 0;
  const busy = addCharacter(game, 'busy', 'ai');
  game.waits.busy = DnD.normalizeCharacterWait({
    activity: 'reading',
    startedAt: main.clock,
    until: { day: main.clock.day, minute: main.clock.minute + 30 }
  }, main.clock);
  const resting = addCharacter(game, 'resting', 'ai');
  resting.combat.conditions = ['resting'];
  const absent = DnD.newCharacter('absent', { name: 'absent', class: 'Rogue', level: 1 });
  game.characters.absent = absent;
  game.players.absent = { controller: 'ai', enabled: true, api: null };

  const ids = DnD.roundParticipantIds(game, main);
  assert.equal(ids.sort().join(','), 'kael,mira');
  assert.equal(DnD.roundCanAct(game, 'down'), false);
  assert.equal(DnD.roundCanAct(game, 'busy'), false);
  assert.equal(DnD.roundCanAct(game, 'resting'), false);
  assert.equal(DnD.roundCanAct(game, 'mira'), true);
});

test('round: open assigns pending, thinking and dm statuses', () => {
  const game = threadGame();
  addCharacter(game, 'kael2', 'dm');
  const round = DnD.roundOpen(game, 'main', {
    scene: 'A door.',
    question: 'What do you do?',
    mode: 'explore'
  });
  assert.equal(round.participants.find((p) => p.id === 'kael').status, 'pending');
  assert.equal(round.participants.find((p) => p.id === 'mira').status, 'thinking');
  assert.equal(round.participants.find((p) => p.id === 'kael2').status, 'declared');
  assert.equal(round.phase, 'declare');
  assert.equal(mainThread(game).round.id, round.id);
});

test('round: open fails when no participant can act', () => {
  const game = threadGame();
  const main = mainThread(game);
  for (const id of ['kael', 'mira']) {
    game.waits[id] = DnD.normalizeCharacterWait({
      activity: 'resting',
      startedAt: main.clock,
      until: { day: main.clock.day, minute: main.clock.minute + 30 }
    }, main.clock);
  }
  assert.throws(() => DnD.roundOpen(game, 'main', { scene: 'A door.' }), /participant/i);
});

test('round: declare and reference update status', () => {
  const game = threadGame();
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'Aim at the door.', intent: 'Cover Kael.' });
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'Raise the lamp.' });
  DnD.roundMarkReview(game, 'main');
  DnD.roundReference(game, 'main', 'mira', 'kael', 'Hold the lamp higher.');
  const round = DnD.roundForThread(game, 'main');
  assert.equal(round.participants.find((p) => p.id === 'mira').status, 'declared');
  assert.equal(round.participants.find((p) => p.id === 'kael').status, 'referenced');
  assert.equal(round.reference.to, 'kael');
  assert.equal(round.reference.text, 'Hold the lamp higher.');
});

test('round: auto resolve only when all actions are in and no reference or conflict', () => {
  const game = threadGame();
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), false);
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'Aim.' });
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), false);
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'Raise the lamp.' });
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), true);
  DnD.roundMarkReview(game, 'main');
  DnD.roundReference(game, 'main', 'mira', 'kael', 'Higher.');
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), false);
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'Raise the lamp.' });
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), true);
  DnD.roundConflict(game, 'main', 'Two people grab the same rope.', 'kael');
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), false);
  DnD.roundClearConflict(game, 'main');
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), false);
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'Raise the lamp.' });
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), true);
});

test('round: a participant who becomes unable is excluded and does not block auto-resolve', () => {
  const game = threadGame();
  const main = mainThread(game);
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'Aim.' });
  game.waits.mira = DnD.normalizeCharacterWait({
    activity: 'reading',
    startedAt: main.clock,
    until: { day: main.clock.day, minute: main.clock.minute + 30 }
  }, main.clock);
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), true);
  assert.equal(DnD.roundForThread(game, 'main').participants.find((entry) => entry.id === 'mira').status, 'excluded');
});

test('round: timeout still counts as an action', () => {
  const game = threadGame();
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  DnD.roundDeclare(game, 'main', 'mira', { status: 'timeout', action: 'Follow the party.' });
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'Raise the lamp.' });
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), true);
});

test('round: summary includes actions, AI intent and timeout fallback', () => {
  const game = threadGame();
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'Aim at the door.', intent: 'Cover Kael.' });
  DnD.roundDeclare(game, 'main', 'kael', { status: 'timeout', action: 'Follow the party.' });
  const summary = DnD.roundSummary(game, 'main');
  assert.match(summary, /第 1 轮/);
  assert.match(summary, /Aim at the door\./);
  assert.match(summary, /INTENT: Cover Kael\./);
  assert.match(summary, /超时回退/);
});

test('round: summary includes the AI TARGET hint', () => {
  const game = threadGame();
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'Aim at the door.', target: 'kael' });
  const summary = DnD.roundSummary(game, 'main');
  assert.match(summary, /TARGET: kael/);
  assert.match(summary, /mira/);
});

test('round: resolve and close set phases and are idempotent', () => {
  const game = threadGame();
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'Aim.' });
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'Lamp.' });
  DnD.roundResolve(game, 'main');
  assert.equal(DnD.roundForThread(game, 'main').phase, 'resolved');
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), false);
  DnD.roundClose(game, 'main');
  assert.equal(DnD.roundForThread(game, 'main').phase, 'closed');
  DnD.roundClose(game, 'main');
  assert.equal(DnD.roundForThread(game, 'main').phase, 'closed');
});

test('round: resolve stores the DM duration and note', () => {
  const game = threadGame();
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  DnD.roundMarkReview(game, 'main');
  const round = DnD.roundResolve(game, 'main', { durationMinutes: 10, note: 'searching the room' });
  assert.equal(round.phase, 'resolved');
  assert.equal(round.durationMinutes, 10);
  assert.equal(round.resolveNote, 'searching the room');
  assert.match(DnD.roundSummary(game, 'main'), /耗时：10 分钟/);
});

test('round: numbers increment after a closed round', () => {
  const game = threadGame();
  let round = DnD.roundOpen(game, 'main', { scene: 'A door.' });
  assert.equal(round.number, 1);
  DnD.roundResolve(game, 'main');
  DnD.roundClose(game, 'main');
  round = DnD.roundOpen(game, 'main', { scene: 'The next door.' });
  assert.equal(round.number, 2);
});

test('round: review phase is explicit and a second open is rejected', () => {
  const game = threadGame();
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  DnD.roundMarkReview(game, 'main');
  assert.equal(DnD.roundForThread(game, 'main').phase, 'review');
  assert.throws(() => DnD.roundOpen(game, 'main', { scene: 'Another door.' }), /already open/);
});

test('round: explicit ids do not drop able participants on a party round', () => {
  const game = threadGame();
  const round = DnD.roundOpen(game, 'main', { scene: 'A door.', character_ids: ['mira'] });
  assert.deepEqual(Array.from(round.participants, (entry) => entry.id).sort(), ['kael', 'mira']);
});

test('round: explore rounds ignore partial subsets', () => {
  const game = threadGame();
  const round = DnD.roundOpen(game, 'main', { scene: 'A door.', character_ids: ['mira'], partial: true });
  assert.deepEqual(Array.from(round.participants, (entry) => entry.id).sort(), ['kael', 'mira']);
});

test('round: travel checkpoints include every able actor and can span rounds', () => {
  const game = threadGame();
  const main = mainThread(game);
  game.journeys.main = DnD.normalizeJourney({
    threadId: 'main',
    participantIds: ['mira'],
    from: 'A',
    to: 'B',
    startedAt: main.clock,
    lastProgressAt: main.clock,
    remainingMinutes: 600,
    legMinutes: 9,
    checkinMinutes: 9999,
    danger: 'unsafe',
    status: 'paused',
    checkpoint: { reasons: ['checkin'] }
  }, main.clock);
  const round = DnD.roundOpen(game, 'main', { scene: 'A checkpoint.', mode: 'travel' });
  assert.deepEqual(Array.from(round.participants, (entry) => entry.id).sort(), ['kael', 'mira']);
  assert.equal(game.journeys.main.checkpoint.roundCount, 1);
  DnD.roundMarkReview(game, 'main');
  DnD.roundResolve(game, 'main', { durationMinutes: 1 });
  assert.equal(game.journeys.main.status, 'paused');
  const second = DnD.roundOpen(game, 'main', { scene: 'Another checkpoint round.', mode: 'travel' });
  assert.deepEqual(Array.from(second.participants, (entry) => entry.id).sort(), ['kael', 'mira']);
  assert.equal(game.journeys.main.checkpoint.roundCount, 2);
});

test('round tool: a travel checkpoint can resolve multiple decision rounds before resume', () => {
  const game = threadGame();
  const main = mainThread(game);
  game.journeys.main = DnD.normalizeJourney({
    threadId: 'main',
    participantIds: ['kael', 'mira'],
    from: 'A',
    to: 'B',
    startedAt: main.clock,
    lastProgressAt: main.clock,
    remainingMinutes: 600,
    legMinutes: 9,
    checkinMinutes: 9999,
    danger: 'unsafe',
    status: 'paused',
    checkpoint: { reasons: ['checkin'] }
  }, main.clock);
  DnD.executeTool(game, 'round', { action: 'open', mode: 'travel', scene: 'A checkpoint.' }, { threadId: 'main' });
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'Scout ahead.' });
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'Guard the wagon.' });
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), true);
  DnD.roundMarkReview(game, 'main');
  let res = DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 1 }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(game.journeys.main.status, 'paused');
  assert.equal(game.journeys.main.checkpoint.roundCount, 1);
  DnD.executeTool(game, 'round', { action: 'open', mode: 'travel', scene: 'Second checkpoint round.' }, { threadId: 'main' });
  assert.equal(game.journeys.main.checkpoint.roundCount, 2);
});

test('round: explicit ids are intersected with the current line', () => {
  const game = threadGame();
  const away = DnD.newCharacter('away', { name: 'away', class: 'Rogue', level: 1 });
  game.characters.away = away;
  game.players.away = { controller: 'ai', enabled: true, api: null };
  const round = DnD.roundOpen(game, 'main', { scene: 'A door.', character_ids: ['mira', 'away'] });
  assert.equal(round.participants.some((entry) => entry.id === 'away'), false);
  assert.equal(round.participants.some((entry) => entry.id === 'mira'), true);
  assert.equal(round.participants.some((entry) => entry.id === 'kael'), true);
});

test('round: dm companion actions can be supplied at open', () => {
  const game = threadGame();
  addCharacter(game, 'kael2', 'dm');
  const round = DnD.roundOpen(game, 'main', {
    scene: 'A door.',
    dmActions: { kael2: 'Kael 把盾顶在门前。' }
  });
  const entry = round.participants.find((value) => value.id === 'kael2');
  assert.equal(entry.status, 'declared');
  assert.equal(entry.action, 'Kael 把盾顶在门前。');
  assert.match(DnD.roundSummary(game, 'main'), /Kael 把盾顶在门前/);
});

test('round: conflict requires a valid target and rejects dm companions', () => {
  const game = threadGame();
  addCharacter(game, 'kael2', 'dm');
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  DnD.roundMarkReview(game, 'main');
  assert.throws(() => DnD.roundConflict(game, 'main', 'A collision.'), /target/);
  assert.throws(() => DnD.roundConflict(game, 'main', 'A collision.', 'kael2'), /companions/);
});

test('round: a second reference is rejected until the first resolves', () => {
  const game = threadGame();
  addCharacter(game, 'nera', 'ai');
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  DnD.roundMarkReview(game, 'main');
  DnD.roundReference(game, 'main', 'mira', 'kael', 'Hold the lamp.');
  assert.throws(() => DnD.roundReference(game, 'main', 'kael', 'nera', 'Cover me.'), /another reference/);
});

test('round: a second conflict is rejected until the first resolves', () => {
  const game = threadGame();
  addCharacter(game, 'nera', 'ai');
  DnD.roundOpen(game, 'main', { scene: 'A door.' });
  DnD.roundMarkReview(game, 'main');
  DnD.roundConflict(game, 'main', 'First collision.', 'kael');
  assert.throws(() => DnD.roundConflict(game, 'main', 'Second collision.', 'nera'), /already open/);
});

test('round tool: open returns a deferred round payload', () => {
  const game = threadGame();
  const res = DnD.executeTool(game, 'round', { action: 'open', scene: 'A door.' }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(res.deferred.type, 'round');
  assert.equal(res.deferred.action, 'open');
  assert.equal(res.deferred.payload.scene, 'A door.');
  assert.ok(res.deferred.payload.ids.includes('kael'));
});

test('round tool: resolve advances the clock once and stores the duration', () => {
  const game = threadGame();
  const main = mainThread(game);
  const before = { day: main.clock.day, minute: main.clock.minute };
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A door.' }, { threadId: 'main' });
  DnD.roundMarkReview(game, 'main');
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve',
    duration_minutes: 10,
    note: 'search'
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(main.clock.day, before.day);
  assert.equal(main.clock.minute, before.minute + 10);
  assert.equal(DnD.roundForThread(game, 'main').phase, 'resolved');
  assert.equal(DnD.roundForThread(game, 'main').durationMinutes, 10);
  assert.match(game.worldLog.at(-1).summary, /耗时 10 分钟/);
  assert.match(res.result, /若本轮有人离场/);
  assert.match(res.result, /主回合叙述只写离场和留下的人/);
  assert.match(res.result, /不要写他们到新地点后的场景、购物、检定或物品/);
  assert.match(res.result, /note 也只写本线和离场/);
});

test('round tool: set_scene is locked during review until resolve', () => {
  const game = threadGame();
  const main = mainThread(game);
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A door.' }, { threadId: 'main' });
  DnD.roundMarkReview(game, 'main');
  const blocked = DnD.executeTool(game, 'set_scene', { location: 'Stable' }, { threadId: 'main' });
  assert.equal(blocked.ok, false);
  assert.match(blocked.result, /round review/);
  assert.notEqual(main.location, 'Stable');

  DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 1 }, { threadId: 'main' });
  const after = DnD.executeTool(game, 'set_scene', { location: 'Stable' }, { threadId: 'main' });
  assert.equal(after.ok, true);
  assert.equal(main.location, 'Stable');
});

test('round tool: resolve can advance an AI-only round while the human waits', () => {
  const game = threadGame();
  const main = mainThread(game);
  game.waits.kael = DnD.normalizeCharacterWait({
    activity: 'sleeping',
    startedAt: main.clock,
    until: { day: main.clock.day, minute: main.clock.minute + 30 }
  }, main.clock);
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A door.' }, { threadId: 'main' });
  DnD.roundMarkReview(game, 'main');
  const before = main.clock.minute;
  const res = DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 10 }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(main.clock.minute, before + 10);
  assert.equal(DnD.roundForThread(game, 'main').participants.some((entry) => entry.id === 'kael'), false);
});

test('round tool: an invalid resolve duration keeps the round in review', () => {
  const game = threadGame();
  const main = mainThread(game);
  const before = { day: main.clock.day, minute: main.clock.minute };
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A door.' }, { threadId: 'main' });
  DnD.roundMarkReview(game, 'main');
  const res = DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 1440 }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /round resolve failed/);
  assert.equal(DnD.roundForThread(game, 'main').phase, 'review');
  assert.deepEqual({ day: main.clock.day, minute: main.clock.minute }, before);
});

test('round tool: resolve rejects while a reference or conflict is open', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A door.' }, { threadId: 'main' });
  DnD.roundMarkReview(game, 'main');
  DnD.roundReference(game, 'main', 'mira', 'kael', 'Hold the lamp.');
  let res = DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 1 }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /reference\/conflict/);
  assert.equal(DnD.roundForThread(game, 'main').phase, 'review');
});

test('round tool: reject returns invalid human and AI actions to pending/re-poll without resolving', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A door.' }, { threadId: 'main' });
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'DM，介绍一下故事背景。' });
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'I fly over the wall.' });
  DnD.roundMarkReview(game, 'main');
  let res = DnD.executeTool(game, 'round', { action: 'reject', target: 'kael', text: '这是 OOC 问题，不是本轮行动。' }, { threadId: 'main' });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'round', { action: 'reject', target: 'mira', text: '这个角色不会飞。' }, { threadId: 'main' });
  assert.equal(res.ok, true);
  const round = DnD.roundForThread(game, 'main');
  assert.equal(round.phase, 'review');
  assert.equal(round.rejections.length, 2);
  assert.equal(round.rejections.find((entry) => entry.target === 'kael').text, '这是 OOC 问题，不是本轮行动。');
  assert.match(round.rejections.find((entry) => entry.target === 'mira').originalAction, /fly/);
  const human = round.participants.find((entry) => entry.id === 'kael');
  const ai = round.participants.find((entry) => entry.id === 'mira');
  assert.equal(human.status, 'pending');
  assert.equal(human.action, '');
  assert.equal(ai.status, 'thinking');
  assert.equal(ai.action, '');
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), false);
  assert.equal(res.deferred?.action, 'reject');
  const blocked = DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 1 }, { threadId: 'main' });
  assert.equal(blocked.ok, false);
  assert.match(blocked.result, /rejection/);
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: '我推门出去。' });
  assert.equal(DnD.roundForThread(game, 'main').rejections.length, 1);
  assert.equal(DnD.roundForThread(game, 'main').rejections[0].target, 'mira');
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'I climb the wall.' });
  assert.equal(DnD.roundForThread(game, 'main').rejections.length, 0);
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), true);
});

test('round tool: reject waits for an existing rejection for the same target', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A door.' }, { threadId: 'main' });
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'A.' });
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'B.' });
  DnD.roundMarkReview(game, 'main');
  DnD.executeTool(game, 'round', { action: 'reject', target: 'kael', text: 'Not valid.' }, { threadId: 'main' });
  const res = DnD.executeTool(game, 'round', { action: 'reject', target: 'kael', text: 'Still not valid.' }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /already/);
});

test('round tool: warn keeps a risky action pending confirmation without resolving', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A tavern.' }, { threadId: 'main' });
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'I attack Alden.' });
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'I watch the door.' });
  DnD.roundMarkReview(game, 'main');
  const res = DnD.executeTool(game, 'round', {
    action: 'warn', target: 'kael', text: 'Alden is a neutral villager; the whole inn will turn on you.'
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  const round = DnD.roundForThread(game, 'main');
  assert.equal(round.warnings.length, 1);
  assert.equal(round.warnings[0].target, 'kael');
  assert.match(round.warnings[0].originalAction, /Alden/);
  const human = round.participants.find((entry) => entry.id === 'kael');
  assert.equal(human.status, 'pending');
  assert.match(human.action, /Alden/);
  assert.equal(human.confirmedAction, '');
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), false);
  const blocked = DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 1 }, { threadId: 'main' });
  assert.equal(blocked.ok, false);
  assert.match(blocked.result, /warning/);
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'I attack Alden.', confirmed: true });
  const confirmed = DnD.roundForThread(game, 'main');
  assert.equal(confirmed.warnings.length, 0);
  assert.equal(confirmed.participants.find((entry) => entry.id === 'kael').confirmedAction, 'I attack Alden.');
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), true);
});

test('round tool: reject replaces a pending warning and clears the risky action', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A tavern.' }, { threadId: 'main' });
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'I attack Alden.' });
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'I watch the door.' });
  DnD.roundMarkReview(game, 'main');
  DnD.executeTool(game, 'round', { action: 'warn', target: 'kael', text: 'Alden is neutral.' }, { threadId: 'main' });
  const res = DnD.executeTool(game, 'round', { action: 'reject', target: 'kael', text: 'Attacking is not allowed in this test.' }, { threadId: 'main' });
  assert.equal(res.ok, true);
  const round = DnD.roundForThread(game, 'main');
  assert.equal(round.warnings.length, 0);
  assert.equal(round.rejections.length, 1);
  assert.equal(round.participants.find((entry) => entry.id === 'kael').action, '');
});

test('round tool: reject and conflict can target different participants in one review', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A tavern.' }, { threadId: 'main' });
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'I attack Maro.' });
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'I grab the ledger.' });
  DnD.roundMarkReview(game, 'main');
  const conflict = DnD.executeTool(game, 'round', { action: 'conflict', target: 'mira', text: 'The ledger is already taken.' }, { threadId: 'main' });
  assert.equal(conflict.ok, true);
  const reject = DnD.executeTool(game, 'round', { action: 'reject', target: 'kael', text: 'PvP needs consent.' }, { threadId: 'main' });
  assert.equal(reject.ok, true);
  const round = DnD.roundForThread(game, 'main');
  assert.equal(round.rejections.length, 1);
  assert.equal(round.conflictTarget, 'mira');
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), false);
});

test('round tool: reference/conflict cannot target an already rejected participant', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A tavern.' }, { threadId: 'main' });
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'I attack Maro.' });
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'I grab the ledger.' });
  DnD.roundMarkReview(game, 'main');
  DnD.executeTool(game, 'round', { action: 'reject', target: 'kael', text: 'PvP needs consent.' }, { threadId: 'main' });
  const conflict = DnD.executeTool(game, 'round', { action: 'conflict', target: 'kael', text: 'Change your action.' }, { threadId: 'main' });
  assert.equal(conflict.ok, false);
  assert.match(conflict.result, /rejected\/warned/);
});

test('round tool: close is only allowed after resolve', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A door.' }, { threadId: 'main' });
  let res = DnD.executeTool(game, 'round', { action: 'close' }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /after round resolve/);
  DnD.roundMarkReview(game, 'main');
  res = DnD.executeTool(game, 'round', { action: 'close' }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /after round resolve/);
  res = DnD.executeTool(game, 'round', { action: 'resolve', duration_minutes: 1 }, { threadId: 'main' });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'round', { action: 'close' }, { threadId: 'main' });
  assert.equal(res.ok, true);
});

test('round tool: status returns the summary', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A door.' }, { threadId: 'main' });
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'Aim.' });
  const res = DnD.executeTool(game, 'round', { action: 'status' }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.match(res.result, /Aim\./);
});

test('round tool: open fails with no able participant', () => {
  const game = threadGame();
  const main = mainThread(game);
  for (const id of ['kael', 'mira']) {
    game.waits[id] = DnD.normalizeCharacterWait({
      activity: 'resting',
      startedAt: main.clock,
      until: { day: main.clock.day, minute: main.clock.minute + 30 }
    }, main.clock);
  }
  const res = DnD.executeTool(game, 'round', { action: 'open', scene: 'A door.' }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /participant/i);
});

test('round tool: reference queues a targeted re-poll', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A door.' }, { threadId: 'main' });
  DnD.roundMarkReview(game, 'main');
  const res = DnD.executeTool(game, 'round', {
    action: 'reference',
    from: 'mira',
    to: 'kael',
    text: 'Hold the lamp higher.'
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(res.deferred.type, 'round');
  assert.equal(res.deferred.action, 'reference');
  assert.equal(res.deferred.payload.to, 'kael');
  assert.equal(DnD.roundForThread(game, 'main').reference.to, 'kael');
  assert.equal(DnD.roundForThread(game, 'main').participants.find((p) => p.id === 'kael').status, 'referenced');
});

test('round tool: conflict reopens the target and blocks auto resolve', () => {
  const game = threadGame();
  DnD.executeTool(game, 'round', { action: 'open', scene: 'A door.' }, { threadId: 'main' });
  DnD.roundDeclare(game, 'main', 'mira', { status: 'declared', action: 'Aim.' });
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'Lamp.' });
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), true);
  DnD.roundMarkReview(game, 'main');
  const res = DnD.executeTool(game, 'round', {
    action: 'conflict',
    target: 'kael',
    text: 'Elowen also grabs the door.'
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(res.deferred.action, 'conflict');
  assert.equal(DnD.roundForThread(game, 'main').conflictTarget, 'kael');
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), false);
  DnD.roundClearConflict(game, 'main');
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), false);
  DnD.roundDeclare(game, 'main', 'kael', { status: 'submitted', action: 'Lamp.' });
  assert.equal(DnD.roundCanAutoResolve(game, 'main'), true);
});
