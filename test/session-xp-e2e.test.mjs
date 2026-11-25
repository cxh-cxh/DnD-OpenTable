import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './helpers/core-harness.mjs';
const { DnD } = loadCore();

test('e2e: session XP, pending level-up, confirm, advance', () => {
  const ch = DnD.newCharacter('kael', { name: 'Kael', class: 'Fighter', level: 1 });
  ch.progression = DnD.normalizeProgression({ 2: { hp: 7, features: ['Action Surge'] } });
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'E2E' }),
    characters: [ch],
    players: { kael: { controller: 'human', enabled: false, api: null } },
    scenario: {
      sessionPlan: [
        { id: 's1', number: 1, title: 'Arrival', keyEvents: [{ id: 'arrive', label: 'Arrive', description: 'The gate opens at dusk.', xp: 300 }] },
        { id: 's2', number: 2, title: 'Temple', keyEvents: [] }
      ]
    }
  });
  game.state.session.planId = 's1';
  const round = DnD.roundOpen(game, 'main', { scene: 'A gate.' });
  round.phase = 'review';
  const resolved = DnD.executeTool(game, 'round', {
    action: 'resolve', duration_minutes: 5,
    xp_awards: [{ event_id: 'arrive' }]
  }, { threadId: 'main' });
  assert.equal(resolved.ok, true);
  assert.equal(game.characters.kael.xp, 300);
  const level = DnD.executeTool(game, 'character', { action: 'levelup', id: 'kael' }, {});
  assert.equal(level.deferred.type, 'levelup');
  const advanced = DnD.executeTool(game, 'advance_session', { summary: 'The gate opened.' }, {});
  assert.equal(advanced.ok, true);
  assert.equal(game.state.session.number, 2);
  const applied = DnD.applyLevelUp(game, level.deferred.payload.levelUpId);
  assert.equal(applied.character.level, 2);
});
