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

test('session: an active journey keeps arrival events marked as not yet triggered', () => {
  const game = planGame();
  game.scenario.sessionPlan[0].keyEvents = [{
    id: 'grey-sail', label: 'Grey Sail', description: 'Arrive at the post.', xp: 25,
    trigger: '第一段驿路抵达灰桅驿站时'
  }];
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Grey Sail', duration_minutes: 600, danger: 'unsafe' });
  const card = DnD.sessionCardLines(game).join('\n');
  assert.match(card, /当前旅程仍有/);
  assert.match(card, /尚未触发/);
  assert.match(card, /不要为了发放事件提前把队伍写进目的地/);
});

test('session: an arrival event cannot be awarded before the journey arrives', () => {
  const game = planGame();
  game.scenario.sessionPlan[0].keyEvents = [{
    id: 'grey-sail', label: 'Grey Sail', description: '抵达 Grey Sail。', trigger: '抵达 Grey Sail 时',
    kind: 'social', xp: 25
  }];
  DnD.executeTool(game, 'travel', { action: 'start', to: 'Grey Sail', duration_minutes: 600, danger: 'unsafe' });
  assert.throws(
    () => DnD.validateXpAwards(game, { threadId: 'main', awards: [{ event_id: 'grey-sail' }] }),
    /still has.*left/
  );

  const journey = DnD.journeyForThread(game, 'main');
  journey.status = 'arrived';
  journey.remainingMinutes = 0;
  const resolved = DnD.validateXpAwards(game, { threadId: 'main', awards: [{ event_id: 'grey-sail' }] });
  assert.equal(resolved.awards[0].eventId, 'grey-sail');
});

test('session: the prompt card caps descriptions, lines and total characters', () => {
  const game = planGame();
  const long = '渐暗的南门与盘问的卫兵。'.repeat(300);
  const events = Array.from({ length: 50 }, (_, i) => ({
    id: `event-${i}`, label: `Event ${i}`, description: long, kind: 'investigation', xp: 25
  }));
  const checks = Array.from({ length: 50 }, (_, i) => ({
    id: `check-${i}`, label: `Check ${i}`, type: 'check', ability: 'wis', skill: 'insight', dc: 15, eventId: 'event-0'
  }));
  const enemies = Array.from({ length: 50 }, (_, i) => ({
    id: `enemy-${i}`, label: `Enemy ${i}`, eventId: 'event-0', trigger: 'When forced.', count: 2,
    role: 'standard', hp: 13, ac: 13
  }));
  game.scenario.sessionPlan[0].keyEvents = events;
  game.scenario.sessionPlan[0].keyChecks = checks;
  game.scenario.sessionPlan[0].keyEnemies = enemies;
  game.scenario.sessionPlan[0].summary = long;
  const lines = DnD.sessionCardLines(game);
  assert.ok(lines.length <= 80, `lines: ${lines.length}`);
  assert.ok(lines.join('\n').length <= 6000, `chars: ${lines.join('\n').length}`);
  assert.ok(lines.some((line) => line.includes('session 卡片已截断')));
  const descriptions = lines.filter((line) => line.startsWith('  '));
  assert.ok(descriptions.length > 0);
  for (const line of descriptions) assert.ok(line.length <= 302, `description line: ${line.length}`);
});
