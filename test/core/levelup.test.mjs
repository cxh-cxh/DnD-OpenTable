import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
import { createFixtures } from '../helpers/fixtures.mjs';
const { DnD } = loadCore();
const { sampleGame } = createFixtures(DnD);

function ready(game) {
  const ch = game.characters.kael;
  ch.xp = 300;
  ch.progression = DnD.normalizeProgression({
    2: { hp: 7, features: ['Action Surge'], spells: { cantrips: [], known: [], slots: { '1': 1 } } }
  });
  return ch;
}

test('levelup: a human always gets a pending card, even without choices', () => {
  const game = sampleGame();
  const ch = ready(game);
  const before = ch.level;
  const result = DnD.levelUpCharacter(game, 'kael', { note: 'long rest' });
  assert.equal(result.applied, false);
  assert.equal(ch.level, before);
  assert.equal(game.levelUps.length, 1);
  assert.equal(game.levelUps[0].status, 'pending');
  assert.equal(game.levelUps[0].toLevel, 2);
});

test('levelup: apply re-checks HP and XP and keeps a transiently ineligible card pending', () => {
  const game = sampleGame();
  const ch = ready(game);
  const pending = DnD.levelUpCharacter(game, 'kael').levelUp;
  ch.combat.hp.current = 0;
  assert.throws(() => DnD.applyLevelUp(game, pending.id), /HP|unconscious|dead/i);
  assert.equal(game.levelUps[0].status, 'pending');
  ch.combat.hp.current = ch.combat.hp.max;
  DnD.applyLevelUp(game, pending.id);
  assert.equal(ch.level, 2);
  assert.equal(game.levelUps[0].status, 'applied');
  assert.equal(ch.combat.hitDice.total, '2d10');
  assert.equal(ch.combat.hitDice.remaining, 2);
  assert.ok(ch.features.includes('Action Surge'));
});

test('levelup: CON ASI raises HP retroactively and the current level uses the new CON', () => {
  const game = sampleGame();
  const ch = ready(game);
  ch.progression['2'].asi = { con: 2 };
  const beforeMax = ch.combat.hp.max;
  const pending = DnD.levelUpCharacter(game, 'kael').levelUp;
  DnD.applyLevelUp(game, pending.id);
  assert.ok(ch.combat.hp.max > beforeMax + 7);
  assert.equal(ch.abilities.con, 16);
});

test('levelup: only one level is allowed per boundary', () => {
  const game = sampleGame();
  const ch = ready(game);
  ch.progression['3'] = DnD.normalizeProgression({ 3: { hp: 6 } })['3'];
  const pending = DnD.levelUpCharacter(game, 'kael').levelUp;
  DnD.applyLevelUp(game, pending.id);
  ch.xp = 900;
  assert.throws(() => DnD.levelUpCharacter(game, 'kael'), /boundary|边界|already|已/);
});

test('levelup: cancel marks a pending card cancelled and it can no longer be applied or cancelled again', () => {
  const game = sampleGame();
  const ch = ready(game);
  const pending = DnD.levelUpCharacter(game, 'kael').levelUp;
  const cancelled = DnD.cancelLevelUp(game, pending.id);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(game.levelUps[0].status, 'cancelled');
  assert.equal(ch.level, 1);
  assert.throws(() => DnD.applyLevelUp(game, pending.id), /pending/);
  assert.throws(() => DnD.cancelLevelUp(game, pending.id), /pending/);
});

test('levelup: a resolved round on the character line is the level-up boundary', () => {
  const game = sampleGame();
  const ch = ready(game);
  const thread = game.state.threads.find((entry) => entry.kind === 'main');
  DnD.roundOpen(game, thread.id);
  DnD.roundResolve(game, thread.id);
  const roundId = thread.round.id;
  assert.equal(DnD.levelUpBoundaryKey(game, 'kael'), `round:${roundId}`);
  const pending = DnD.levelUpCharacter(game, 'kael').levelUp;
  assert.equal(pending.boundaryKey, `round:${roundId}`);
  assert.equal(pending.roundId, roundId);
  DnD.applyLevelUp(game, pending.id);
  assert.equal(ch.level, 2);
  ch.xp = 900;
  ch.progression['3'] = DnD.normalizeProgression({ 3: { hp: 6 } })['3'];
  assert.throws(() => DnD.levelUpCharacter(game, 'kael'), /boundary|边界|already|已/);
});
