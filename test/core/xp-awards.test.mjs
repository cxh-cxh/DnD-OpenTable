import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
const { DnD } = loadCore();

function gameWithPlan() {
  const kael = DnD.newCharacter('kael', { name: 'Kael', class: 'Fighter', level: 1 });
  const mira = DnD.newCharacter('mira', { name: 'Mira', class: 'Wizard', level: 1 });
  const maro = DnD.newCharacter('maro', { name: 'Maro', class: 'Rogue', level: 1 });
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'XP' }),
    characters: [kael, mira, maro],
    players: {
      kael: { controller: 'human', enabled: false, api: null },
      mira: { controller: 'ai', enabled: true, api: null },
      maro: { controller: 'ai', enabled: false, api: null }
    },
    scenario: {
      sessionPlan: [{
        id: 's1', number: 1, title: 'Gate', xpBudget: 300,
        keyEvents: [{ id: 'gate', label: 'Gate', description: 'A gate at dusk.', xp: 25, once: true }],
        fallback: { xp: { combat_minor: 25 } }
      }]
    }
  });
  game.state.session.planId = 's1';
  const main = game.state.threads.find((thread) => thread.id === 'main');
  main.present = ['kael', 'mira'];
  DnD.executeTool(game, 'quest', {
    action: 'add', id: 'q1', title: 'Quest', status: 'completed', xp: 150, xpScope: 'party'
  }, { threadId: 'main' });
  const quest = game.state.quests.find((entry) => entry.id === 'q1');
  quest.status = 'completed';
  return game;
}

test('xp: event XP goes to participants; party quest XP includes an absent character', () => {
  const game = gameWithPlan();
  const round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ event_id: 'gate' }, { quest_id: 'q1', scope: 'party' }]
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.xp, 175);
  assert.equal(game.characters.mira.xp, 175);
  assert.equal(game.characters.maro.xp, 150);
  assert.deepEqual(JSON.parse(JSON.stringify(game.state.session.xpAwarded)), { kael: 175, mira: 175, maro: 150 });
  assert.equal(game.xpAwards.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(game.xpAwards[0].totals)), { kael: 175, mira: 175, maro: 150 });
  const notice = game.chat.find((message) => message.meta?.xp);
  assert.ok(notice, 'XP award should leave a visible system notice');
  assert.equal(notice.role, 'system');
  assert.match(notice.text, /Kael 获得 175 XP/);
  assert.deepEqual(JSON.parse(JSON.stringify(notice.meta.totals)), { kael: 175, mira: 175, maro: 150 });
});

test('xp: an invalid award rejects the whole resolve before the clock moves', () => {
  const game = gameWithPlan();
  const round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  const before = game.state.world.minute;
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ event_id: 'missing' }]
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.equal(game.state.world.minute, before);
  assert.equal(DnD.roundForThread(game, 'main').phase, 'review');
});

test('xp: a kind award uses fallback.xp and targets participants', () => {
  const game = gameWithPlan();
  const round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ kind: 'combat_minor' }]
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.xp, 25);
  assert.equal(game.characters.mira.xp, 25);
  assert.equal(game.characters.maro.xp, 0);
});

test('xp: a pure xp award targets participants', () => {
  const game = gameWithPlan();
  const round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ xp: 40 }]
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.xp, 40);
  assert.equal(game.characters.mira.xp, 40);
  assert.equal(game.characters.maro.xp, 0);
});

test('xp: quest ids scope awards only the named party members', () => {
  const game = gameWithPlan();
  const round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ quest_id: 'q1', scope: 'ids', ids: ['mira', 'maro'] }]
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.xp, 0);
  assert.equal(game.characters.mira.xp, 150);
  assert.equal(game.characters.maro.xp, 150);
});

test('xp: quest participants scope excludes absent characters', () => {
  const game = gameWithPlan();
  const round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ quest_id: 'q1', scope: 'participants' }]
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.xp, 150);
  assert.equal(game.characters.mira.xp, 150);
  assert.equal(game.characters.maro.xp, 0);
});

test('xp: an event is claimable once per session', () => {
  const game = gameWithPlan();
  let round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ event_id: 'gate' }]
  }, { threadId: 'main' });
  DnD.roundClose(game, 'main');
  round = DnD.roundOpen(game, 'main', { scene: 'Gate again.' });
  round.phase = 'review';
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ event_id: 'gate' }]
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /already claimed/);
});

test('xp: a quest is claimable once per root', () => {
  const game = gameWithPlan();
  let round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ quest_id: 'q1' }]
  }, { threadId: 'main' });
  DnD.roundClose(game, 'main');
  round = DnD.roundOpen(game, 'main', { scene: 'Gate again.' });
  round.phase = 'review';
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ quest_id: 'q1' }]
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /already claimed/);
});

test('xp: negative XP is rejected', () => {
  const game = gameWithPlan();
  const round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ xp: -5 }]
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /negative/);
});

test('xp: duplicate event ids in one resolve are rejected', () => {
  const game = gameWithPlan();
  const round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ event_id: 'gate' }, { event_id: 'gate' }]
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /duplicate event/);
});

test('xp: quest ids scope rejects ids outside the party', () => {
  const game = gameWithPlan();
  const round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ quest_id: 'q1', scope: 'ids', ids: ['stranger'] }]
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /party members/);
});

test('xp: an explicit xp overrides the source value, including zero', () => {
  const game = gameWithPlan();
  const round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ event_id: 'gate', xp: 0 }]
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.xp, 0);
  assert.equal(game.characters.mira.xp, 0);
  assert.equal(game.characters.maro.xp, 0);
});

test('xp: an award naming two sources is rejected', () => {
  const game = gameWithPlan();
  const round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ event_id: 'gate', quest_id: 'q1' }]
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /exactly one/);
});

test('xp: quest ids scope with an empty ids list is rejected and does not claim the quest', () => {
  const game = gameWithPlan();
  const round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  const before = game.state.world.minute;
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: [{ quest_id: 'q1', scope: 'ids', ids: [] }]
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /at least one party member/);
  assert.equal(game.state.world.minute, before);
  assert.equal(DnD.roundForThread(game, 'main').phase, 'review');
  assert.deepEqual(JSON.parse(JSON.stringify(game.questXpClaims)), {});
});

test('xp: non-array xp_awards is rejected before the clock moves', () => {
  const game = gameWithPlan();
  const round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.phase = 'review';
  const before = game.state.world.minute;
  const res = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 10,
    xp_awards: { kind: 'combat_minor' }
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /xp_awards.*array|array.*xp_awards/i);
  assert.equal(game.state.world.minute, before);
  assert.equal(DnD.roundForThread(game, 'main').phase, 'review');
});

test('xp: quest participants scope with no participants is rejected before writing a claim', () => {
  const game = gameWithPlan();
  const before = game.state.world.minute;
  assert.throws(
    () => DnD.validateXpAwards(game, {
      threadId: 'main',
      round: { participants: [] },
      awards: [{ quest_id: 'q1', scope: 'participants' }]
    }),
    /at least one round participant/
  );
  assert.equal(game.state.world.minute, before);
  assert.deepEqual(JSON.parse(JSON.stringify(game.questXpClaims)), {});
});

test('character xp: event source requires explicit ids and writes a claim', () => {
  const game = gameWithPlan();
  const res = DnD.executeTool(game, 'character', {
    action: 'xp', ids: ['kael', 'mira'], event_id: 'gate'
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.xp, 25);
  assert.equal(game.characters.mira.xp, 25);
  assert.equal(game.sessionEventClaims['1'].gate.recipientIds.length, 2);
  const again = DnD.executeTool(game, 'character', {
    action: 'xp', ids: ['kael'], event_id: 'gate'
  }, { threadId: 'main' });
  assert.equal(again.ok, false);
});

test('character xp: quest participants scope is rejected without a round', () => {
  const game = gameWithPlan();
  const res = DnD.executeTool(game, 'character', {
    action: 'xp', quest_id: 'q1', scope: 'participants'
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
});

test('character xp: quest participants scope with no round recipients is rejected before a claim', () => {
  const game = gameWithPlan();
  const round = DnD.roundOpen(game, 'main', { scene: 'Gate.' });
  round.participants = [];
  const res = DnD.executeTool(game, 'character', {
    action: 'xp', quest_id: 'q1', scope: 'participants'
  }, { threadId: 'main' });
  assert.equal(res.ok, false);
  assert.match(res.result, /at least one round participant/);
  assert.deepEqual(JSON.parse(JSON.stringify(game.questXpClaims)), {});
});

test('character xp: manual XP does not write a claim or session total', () => {
  const game = gameWithPlan();
  const res = DnD.executeTool(game, 'character', {
    action: 'xp', id: 'kael', amount: 10
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.xp, 10);
  assert.deepEqual(JSON.parse(JSON.stringify(game.questXpClaims)), {});
  assert.deepEqual(JSON.parse(JSON.stringify(game.state.session.xpAwarded)), {});
});

test('character xp: quest party scope writes a claim and session totals', () => {
  const game = gameWithPlan();
  const res = DnD.executeTool(game, 'character', {
    action: 'xp', quest_id: 'q1'
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.xp, 150);
  assert.equal(game.characters.mira.xp, 150);
  assert.equal(game.characters.maro.xp, 150);
  assert.equal(res.claim.rootId, 'q1');
  assert.equal(res.claim.recipientIds.length, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(game.state.session.xpAwarded)), { kael: 150, mira: 150, maro: 150 });
});

test('character xp: all_present event targets present non-waiting characters', () => {
  const game = gameWithPlan();
  const res = DnD.executeTool(game, 'character', {
    action: 'xp', all_present: true, event_id: 'gate'
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.xp, 25);
  assert.equal(game.characters.mira.xp, 25);
  assert.equal(game.characters.maro.xp, 0);
});

test('character xp: amount overrides the quest source value', () => {
  const game = gameWithPlan();
  const res = DnD.executeTool(game, 'character', {
    action: 'xp', quest_id: 'q1', scope: 'ids', ids: ['kael'], amount: 10
  }, { threadId: 'main' });
  assert.equal(res.ok, true);
  assert.equal(game.characters.kael.xp, 10);
  assert.equal(game.characters.mira.xp, 0);
  assert.equal(game.characters.maro.xp, 0);
});

test('character xp: result reports the current level next threshold (manual/event/quest)', () => {
  const manual = gameWithPlan();
  const manualRes = DnD.executeTool(manual, 'character', {
    action: 'xp', id: 'kael', amount: 300
  }, { threadId: 'main' });
  assert.equal(manualRes.ok, true);
  assert.equal(manual.characters.kael.xp, 300);
  assert.equal(manualRes.results[0].nextThreshold, 300);
  assert.equal(manualRes.results[0].canLevelUp, true);

  const event = gameWithPlan();
  const eventRes = DnD.executeTool(event, 'character', {
    action: 'xp', ids: ['kael'], event_id: 'gate', amount: 300
  }, { threadId: 'main' });
  assert.equal(eventRes.ok, true);
  assert.equal(event.characters.kael.xp, 300);
  assert.equal(eventRes.results[0].nextThreshold, 300);
  assert.equal(eventRes.results[0].canLevelUp, true);

  const quest = gameWithPlan();
  const questRes = DnD.executeTool(quest, 'character', {
    action: 'xp', quest_id: 'q1', scope: 'ids', ids: ['kael'], amount: 300
  }, { threadId: 'main' });
  assert.equal(questRes.ok, true);
  assert.equal(quest.characters.kael.xp, 300);
  assert.equal(questRes.results[0].nextThreshold, 300);
  assert.equal(questRes.results[0].canLevelUp, true);
});
