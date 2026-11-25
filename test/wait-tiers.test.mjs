import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './helpers/core-harness.mjs';

const { DnD } = loadCore();

function enabledGame() {
  const game = DnD.createGame({
    state: DnD.createCampaign({ name: 'Wait Tiers', currentLocation: 'Camp' }),
    characters: [
      DnD.newCharacter('pc', { name: 'PC', class: 'Fighter', level: 1 }),
      DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 })
    ],
    players: {
      pc: { controller: 'human', enabled: false, api: null },
      ally: { controller: 'ai', enabled: true, api: null }
    }
  });
  DnD.setSurvivalEnabled(game, true);
  return game;
}

function wait(game, characterId, minutes, rest) {
  return DnD.executeTool(game, 'thread', {
    action: 'wait',
    character_ids: [characterId],
    activity: rest === 'long' ? 'sleep' : 'rest',
    advance_minutes: minutes,
    rest
  });
}

test('wait tiers: old short rest normalizes to medium/normal with a recovery ledger', () => {
  const clock = { day: 1, minute: 480 };
  const w = DnD.normalizeCharacterWait({
    activity: 'rest',
    startedAt: clock,
    until: { day: 1, minute: 540 },
    rest: 'short'
  }, clock);
  assert.equal(w.tier, 'medium');
  assert.equal(w.selfSufficient, false);
  assert.equal(w.survivalMode, 'normal');
  assert.equal(w.totalMinutes, 60);
  assert.equal(w.recoveryTotal.satiety, 0);
  assert.equal(w.recoveryTotal.energy, 10);
  assert.equal(w.recoveryApplied.satiety, 0);
  assert.equal(w.recoveryApplied.energy, 0);
  assert.equal(w.interruptAt, null);
  assert.equal(w.travel, null);
});

test('wait tiers: 24h+ self-sufficient wait normalizes to long/paused', () => {
  const clock = { day: 1, minute: 480 };
  const w = DnD.normalizeCharacterWait({
    activity: 'inn',
    startedAt: clock,
    until: { day: 3, minute: 480 },
    selfSufficient: true
  }, clock);
  assert.equal(w.tier, 'long');
  assert.equal(w.survivalMode, 'paused');
  assert.equal(w.selfSufficient, true);
});

test('paused waits: old saves get an empty map and invalid entries are dropped', () => {
  const game = enabledGame();
  assert.equal(Object.keys(game.pausedWaits).length, 0);
  const paused = DnD.normalizePausedWaits({
    missing: { activity: 'rest', remainingMinutes: 10 },
    ally: { activity: 'rest', remainingMinutes: 10, totalMinutes: 20, tier: 'medium' }
  }, game);
  assert.equal(paused.missing, undefined);
  assert.equal(paused.ally.activity, 'rest');
  assert.equal(paused.ally.remainingMinutes, 10);
  assert.equal(paused.ally.totalMinutes, 20);
  assert.equal(paused.ally.tier, 'medium');
  assert.equal(paused.ally.recoveryTotal.energy, 0);
});

test('paused waits: backup and restore preserve the plan', () => {
  const game = enabledGame();
  game.pausedWaits.ally = DnD.normalizePausedWaits({
    ally: { activity: 'rest', remainingMinutes: 30, totalMinutes: 60, tier: 'medium' }
  }, game).ally;
  const backup = DnD.backupGame(game, 'paused');
  game.pausedWaits = {};
  DnD.restoreBackup(game, backup.id);
  assert.equal(game.pausedWaits.ally.remainingMinutes, 30);
});

test('wait effective: interruptAt wins over until', () => {
  const w = { until: { day: 1, minute: 720 }, interruptAt: { day: 1, minute: 600 }, travel: null };
  const effective = DnD.waitEffectiveUntil(w);
  assert.equal(effective.minute, 600);
  assert.equal(DnD.waitEffectiveUntil({ ...w, interruptAt: null }).minute, 720);
});

test('interrupt projection: net recovery prevents a long-rest interrupt', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', satiety: 100, energy: 30 });
  const clock = DnD.characterThread(game, 'ally').clock;
  const w = DnD.normalizeCharacterWait({
    activity: 'sleep', startedAt: clock, until: DnD.addWorldMinutes(clock, 480), rest: 'long'
  }, clock);
  assert.equal(DnD.waitSurvivalInterruptAt(game, 'ally', w), null);
});

test('interrupt projection: low satiety interrupts after 2.5 hours', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', satiety: 30, energy: 100 });
  const clock = DnD.characterThread(game, 'ally').clock;
  const w = DnD.normalizeCharacterWait({
    activity: 'march', startedAt: clock, until: DnD.addWorldMinutes(clock, 240)
  }, clock);
  const at = DnD.waitSurvivalInterruptAt(game, 'ally', w);
  assert.equal(DnD.diffWorldClock(clock, at), 150);
  w.interruptAt = at;
  assert.equal(DnD.waitEffectiveUntil(w).minute, DnD.addWorldMinutes(clock, 150).minute);
});

test('settlement: paused wait advances lastSettledAt without decay', () => {
  const game = enabledGame();
  const clock = DnD.characterThread(game, 'ally').clock;
  game.waits.ally = DnD.normalizeCharacterWait({
    activity: 'inn', startedAt: clock, until: DnD.addWorldMinutes(clock, 1440), selfSufficient: true
  }, clock);
  game.survival.ally.lastSettledAt = clock;
  const thread = DnD.characterThread(game, 'ally');
  thread.clock = DnD.addWorldMinutes(clock, 720);
  DnD.settleAllSurvival(game);
  assert.equal(game.survival.ally.satiety, 100);
  assert.equal(game.survival.ally.lastSettledAt.day, thread.clock.day);
  assert.equal(game.survival.ally.lastSettledAt.minute, thread.clock.minute);
});

test('settlement: a wait is capped at interruptAt', () => {
  const game = enabledGame();
  const clock = DnD.characterThread(game, 'ally').clock;
  game.waits.ally = DnD.normalizeCharacterWait({
    activity: 'march', startedAt: clock, until: DnD.addWorldMinutes(clock, 240)
  }, clock);
  game.waits.ally.interruptAt = DnD.addWorldMinutes(clock, 120);
  const thread = DnD.characterThread(game, 'ally');
  thread.clock = DnD.addWorldMinutes(clock, 240);
  DnD.settleAllSurvival(game);
  assert.equal(game.survival.ally.satiety, 96);
});

test('recovery: a half-finished rest gives half and leaves half', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', energy: 50 });
  const clock = DnD.characterThread(game, 'ally').clock;
  const w = DnD.normalizeCharacterWait({
    activity: 'rest', startedAt: clock, until: DnD.addWorldMinutes(clock, 120), rest: 'short'
  }, clock);
  const result = DnD.settleWaitSegment(game, 'ally', w, DnD.addWorldMinutes(clock, 60));
  assert.equal(Math.round(result.energy), 10);
  assert.equal(w.recoveryApplied.energy, 10);
});

test('recovery: a completed rest gives the full ledger once', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', energy: 50 });
  const clock = DnD.characterThread(game, 'ally').clock;
  const w = DnD.normalizeCharacterWait({
    activity: 'rest', startedAt: clock, until: DnD.addWorldMinutes(clock, 120), rest: 'short'
  }, clock);
  DnD.settleWaitSegment(game, 'ally', w, DnD.addWorldMinutes(clock, 120));
  assert.equal(w.recoveryApplied.energy, 20);
  const again = DnD.settleWaitSegment(game, 'ally', w, DnD.addWorldMinutes(clock, 120));
  assert.equal(Math.round(again.energy), 0);
});

test('interrupt projection is anchored at the current clock, not an old startedAt', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', satiety: 30, energy: 100 });
  const clock = DnD.characterThread(game, 'ally').clock;
  game.waits.ally = DnD.normalizeCharacterWait({
    activity: 'rest',
    startedAt: clock,
    until: DnD.addWorldMinutes(clock, 180)
  }, clock);
  DnD.characterThread(game, 'ally').clock = DnD.addWorldMinutes(clock, 120);
  DnD.refreshWaitInterruptAt(game, 'ally');
  assert.ok(DnD.diffWorldClock(DnD.characterThread(game, 'ally').clock, game.waits.ally.interruptAt) >= 30);
});

test('interrupt projection refreshes after feeding', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', satiety: 30, energy: 100 });
  assert.equal(wait(game, 'ally', 240, '').ok, true);
  const first = game.waits.ally.interruptAt;
  assert.ok(first);
  DnD.executeTool(game, 'survival', { action: 'adjust', character_id: 'ally', satiety: 50 });
  assert.notEqual(game.waits.ally.interruptAt, first);
});

test('scheduler: low satiety interrupts at the projected clock', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', satiety: 30, energy: 100 });
  assert.equal(wait(game, 'ally', 240, '').ok, true);
  const start = game.waits.ally.startedAt;
  assert.equal(DnD.diffWorldClock(start, game.waits.ally.interruptAt), 150);
  const thread = DnD.characterThread(game, 'ally');
  thread.clock = DnD.addWorldMinutes(start, 150);
  DnD.wakeDueWaits(game, thread);
  assert.equal(game.waits.ally, undefined);
  assert.equal(game.pausedWaits.ally.remainingMinutes, 90);
  assert.equal(game.lastWakes.ally.reason, 'survival');
  assert.equal(Math.round(game.survival.ally.satiety), 25);
});

test('scheduler: main finalize stops at interruptAt, not until', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'pc', satiety: 30, energy: 100 });
  assert.equal(wait(game, 'pc', 240, '').ok, true);
  DnD.finalizeMainWait(game);
  assert.equal(game.pausedWaits.pc.remainingMinutes, 90);
  assert.equal(DnD.mainThreadClock(game).minute, 630);
});

test('continue: restores remaining time and clears the paused plan', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', satiety: 80, energy: 50 });
  assert.equal(wait(game, 'ally', 120, 'short').ok, true);
  const thread = DnD.characterThread(game, 'ally');
  thread.clock = DnD.addWorldMinutes(thread.clock, 60);
  DnD.executeTool(game, 'thread', { action: 'wake', character_ids: ['ally'], reason: 'interrupt' });
  assert.equal(game.pausedWaits.ally.remainingMinutes, 60);
  const out = DnD.executeTool(game, 'thread', { action: 'continue', character_ids: ['ally'] });
  assert.equal(out.ok, true);
  assert.equal(game.waits.ally.totalMinutes, 60);
  assert.equal(game.pausedWaits.ally, undefined);
});

test('continue: a short recovery wait does not delete the paused plan', () => {
  const game = enabledGame();
  game.pausedWaits.ally = DnD.normalizePausedWaits({
    ally: { activity: 'sleep', remainingMinutes: 60, totalMinutes: 120, tier: 'medium' }
  }, game).ally;
  assert.equal(wait(game, 'ally', 30, 'short').ok, true);
  assert.ok(game.pausedWaits.ally);
});

test('clear: clears an active wait and a paused plan', () => {
  const game = enabledGame();
  game.pausedWaits.ally = DnD.normalizePausedWaits({
    ally: { activity: 'sleep', remainingMinutes: 30, totalMinutes: 60, tier: 'medium' }
  }, game).ally;
  assert.equal(wait(game, 'ally', 60, 'short').ok, true);
  DnD.executeTool(game, 'thread', { action: 'wait', character_ids: ['ally'], clear: true });
  assert.equal(game.waits.ally, undefined);
  assert.equal(game.pausedWaits.ally, undefined);
});

test('long wait: requires self-sufficient and creates a wait time skip on the main line', () => {
  const game = enabledGame();
  const bad = DnD.executeTool(game, 'thread', {
    action: 'wait', character_ids: ['pc'], activity: 'inn', advance_minutes: 2880
  });
  assert.equal(bad.ok, false);
  assert.match(bad.result, /自给自足/);

  const good = DnD.executeTool(game, 'thread', {
    action: 'wait', character_ids: ['pc'], activity: 'inn', advance_minutes: 2880, self_sufficient: true
  });
  assert.equal(good.ok, true);
  assert.equal(good.deferred.type, 'time_skip');
  assert.equal(game.timeSkips.at(-1).kind, 'wait');
  assert.equal(game.timeSkips.at(-1).survivalMode, 'paused');
});

test('long wait: side line creates a persistent paused wait', () => {
  const game = enabledGame();
  const split = DnD.executeTool(game, 'thread', { action: 'split', character_ids: ['ally'], name: 'Camp' });
  assert.equal(split.ok, true);
  const side = DnD.characterThread(game, 'ally');
  const out = DnD.executeTool(game, 'thread', {
    action: 'wait', thread_id: side.id, character_ids: ['ally'],
    activity: 'inn', advance_minutes: 2880, self_sufficient: true
  });
  assert.equal(out.ok, true);
  assert.equal(game.waits.ally.survivalMode, 'paused');
  assert.equal(game.waits.ally.tier, 'long');
});

test('prompt: paused wait is visible to the DM and the character', () => {
  const game = enabledGame();
  game.pausedWaits.pc = DnD.normalizePausedWaits({
    pc: { activity: 'sleep', remainingMinutes: 120, totalMinutes: 240, tier: 'medium' }
  }, game).pc;
  const dm = DnD.buildDMSystemPrompt({ game, content: {}, settings: {} });
  assert.match(dm, /暂停等待/);
  const player = DnD.buildPlayerUserMessage({
    game, char: game.characters.pc, scene: 'You wake.', characterId: 'pc'
  });
  assert.match(player, /暂停的等待/);
});

test('movement: moving a character clears the paused plan', () => {
  const game = enabledGame();
  game.pausedWaits.ally = DnD.normalizePausedWaits({
    ally: { activity: 'rest', remainingMinutes: 30, totalMinutes: 60, tier: 'medium' }
  }, game).ally;
  const out = DnD.executeTool(game, 'thread', { action: 'split', character_ids: ['ally'], name: 'Elsewhere' });
  assert.equal(out.ok, true);
  assert.equal(game.pausedWaits.ally, undefined);
});

test('time skip outcome: a wait skip does not decay', () => {
  const game = enabledGame();
  const res = DnD.executeTool(game, 'thread', {
    action: 'wait', character_ids: ['pc'], activity: 'inn', advance_minutes: 2880, self_sufficient: true
  });
  assert.equal(res.ok, true);
  const request = game.timeSkips.at(-1);
  const to = DnD.addWorldMinutes(request.from, 2880);
  const out = DnD.executeWorldTool(game, 'time_skip_result', {
    time_skip_id: request.id,
    status: 'approved',
    actual_day: to.day,
    actual_minute: to.minute,
    summary: 'Inn stay.'
  });
  assert.equal(out.ok, true);
  assert.equal(game.survival.pc.satiety, 100);
  assert.equal(game.survival.pc.energy, 100);
  assert.equal(game.survival.pc.lastSettledAt.day, to.day);
  assert.equal(game.survival.pc.lastSettledAt.minute, to.minute);
});
