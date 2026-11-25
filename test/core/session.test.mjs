import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
const { DnD } = loadCore();

// planGame carries a single human character so the open-round rejection test can
// actually open a round (roundOpen needs at least one able participant).
function planGame() {
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Sessions' }),
    characters: [DnD.newCharacter('kael', { name: 'Kael' })],
    players: { kael: { controller: 'human', enabled: false, api: null } },
    scenario: {
      sessionPlan: [
        { id: 's1', number: 1, title: 'Arrival', summary: 'Arrive', keyEvents: [] },
        { id: 's2', number: 2, title: 'Temple', summary: 'Descend', keyEvents: [] }
      ]
    }
  });
  game.state.session.planId = 's1';
  game.state.session.title = 'Arrival';
  return game;
}

test('session: advance archives the old session and resets XP', () => {
  const game = planGame();
  game.state.session.xpAwarded = { kael: 100 };
  const res = DnD.advanceSession(game, { summary: 'The gate opened.' });
  assert.equal(res.session.number, 2);
  assert.equal(res.session.planId, 's2');
  assert.deepEqual(JSON.parse(JSON.stringify(res.session.xpAwarded)), {});
  const archived = game.sessions.find((s) => s.number === 1);
  assert.equal(archived.summary, 'The gate opened.');
  assert.ok(archived.endedAt);
  assert.deepEqual(JSON.parse(JSON.stringify(archived.xpAwarded)), { kael: 100 });
});

test('session: no plan, last session, and open rounds are rejected', () => {
  const noPlan = DnD.createGame({ state: DnD.createCampaign({ name: 'No plan' }), characters: [], players: {} });
  assert.throws(() => DnD.advanceSession(noPlan, {}), /sessionPlan|计划/);
  const game = planGame();
  DnD.advanceSession(game, {});
  assert.throws(() => DnD.advanceSession(game, {}), /最后一个|last/);
  const open = planGame();
  DnD.roundOpen(open, 'main', { scene: 'A door.' });
  assert.throws(() => DnD.advanceSession(open, {}), /round|review|declare/);
});

test('session: new_session remains an alias', () => {
  const game = planGame();
  const res = DnD.executeTool(game, 'new_session', { title: 'Ignored' }, {});
  assert.equal(res.ok, true);
  assert.match(res.result, /session 2/);
});

test('session: skipped key events do not warn or block', () => {
  const game = planGame();
  game.scenario.sessionPlan[0].keyEvents = [{ id: 'gate', label: 'Gate', description: 'A gate at dusk.', xp: 25 }];
  const res = DnD.executeTool(game, 'advance_session', {}, {});
  assert.equal(res.ok, true);
  assert.doesNotMatch(res.result, /关键事件.*未领取/);
  assert.equal(game.sessionEventClaims['1'], undefined);
});
