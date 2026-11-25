import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './helpers/core-harness.mjs';

const { DnD } = loadCore();

function sampleGame() {
  const pc = DnD.newCharacter('pc', { name: 'PC', class: 'Fighter', level: 1 });
  const ally = DnD.newCharacter('ally', { name: 'Ally', class: 'Rogue', level: 1 });
  return DnD.createGame({
    state: DnD.createCampaign({ name: 'Survival Test', currentLocation: 'Camp' }),
    characters: [pc, ally],
    players: {
      pc: { controller: 'human', enabled: false, api: null },
      ally: { controller: 'ai', enabled: true, api: null }
    }
  });
}

test('survival: old saves are off and expose no survival key', () => {
  const game = sampleGame();
  assert.equal(DnD.survivalEnabled(game), false);
  assert.equal(game.state.campaign.rules?.survival, undefined);
  assert.equal(Object.keys(game.survival).length, 0);
  assert.doesNotMatch(JSON.stringify(DnD.compactState(game.state)), /"survival"/);
});

test('survival: enabling initializes every character at the current line clock', () => {
  const game = sampleGame();
  assert.equal(DnD.setSurvivalEnabled(game, true), true);
  const mainClock = DnD.characterThread(game, 'pc').clock;
  assert.equal(game.state.campaign.rules.survival.enabled, true);
  for (const id of ['pc', 'ally']) {
    assert.equal(game.survival[id].satiety, 100);
    assert.equal(game.survival[id].energy, 100);
    assert.deepEqual(game.survival[id].lastSettledAt, mainClock);
    assert.equal(game.survival[id].satietyRate, 2);
  }
});

test('survival: disabling removes both the rules key and the ledger', () => {
  const game = sampleGame();
  DnD.setSurvivalEnabled(game, true);
  assert.equal(DnD.setSurvivalEnabled(game, false), false);
  assert.equal(game.state.campaign.rules.survival, undefined);
  assert.equal(Object.keys(game.survival).length, 0);
});

test('survival: the toggle locks after the campaign starts', () => {
  const game = sampleGame();
  game.chat.push({ role: 'dm', text: 'The adventure begins.', threadId: 'main' });
  assert.throws(() => DnD.setSurvivalEnabled(game, true), /already started/i);
});

test('survival: sync adds new characters and drops removed ones', () => {
  const game = sampleGame();
  DnD.setSurvivalEnabled(game, true);
  const late = DnD.newCharacter('late', { name: 'Late', class: 'Wizard', level: 1 });
  game.characters.late = late;
  game.players.late = { controller: 'ai', enabled: true, api: null };
  game.state.party.push('late');
  DnD.syncSurvivalState(game);
  assert.equal(game.survival.late.satiety, 100);
  delete game.characters.late;
  delete game.players.late;
  game.state.party = game.state.party.filter((id) => id !== 'late');
  DnD.syncSurvivalState(game);
  assert.equal(game.survival.late, undefined);
});

test('survival: backup and restore preserve the ledger', () => {
  const game = sampleGame();
  DnD.setSurvivalEnabled(game, true);
  game.survival.pc.satiety = 42;
  const backup = DnD.backupGame(game, 'survival check');
  game.survival.pc.satiety = 10;
  DnD.restoreBackup(game, backup.id);
  assert.equal(game.survival.pc.satiety, 42);
});

test('survival: export/import round-trip keeps the ledger', () => {
  const game = sampleGame();
  DnD.setSurvivalEnabled(game, true);
  game.survival.pc.satiety = 42;
  const imported = DnD.importSave(DnD.exportSave(game));
  assert.equal(imported.survival.pc.satiety, 42);
});

function enabledGame() {
  const game = sampleGame();
  DnD.setSurvivalEnabled(game, true);
  return game;
}

function clockAfter(game, id, minutes) {
  return DnD.addWorldMinutes(DnD.characterThread(game, id).clock, minutes);
}

test('survival: decay uses 2 points per hour with float precision', () => {
  const game = enabledGame();
  const start = DnD.characterThread(game, 'pc').clock;
  DnD.settleCharacterSurvival(game, 'pc', DnD.addWorldMinutes(start, 60));
  assert.equal(game.survival.pc.satiety, 98);
  assert.equal(game.survival.pc.energy, 98);

  const carryGame = enabledGame();
  const carryStart = DnD.characterThread(carryGame, 'pc').clock;
  for (let i = 1; i <= 4; i++) {
    DnD.settleCharacterSurvival(carryGame, 'pc', DnD.addWorldMinutes(carryStart, i * 15));
  }
  assert.equal(carryGame.survival.pc.satiety, 98);
});

test('survival: 25h is 50 and 50h is zero', () => {
  const game = enabledGame();
  DnD.settleCharacterSurvival(game, 'pc', clockAfter(game, 'pc', 25 * 60));
  assert.equal(game.survival.pc.satiety, 50);
  DnD.settleCharacterSurvival(game, 'pc', clockAfter(game, 'pc', 50 * 60));
  assert.equal(game.survival.pc.satiety, 0);
});

test('survival: per-character rate overrides work', () => {
  const game = enabledGame();
  game.survival.pc.satietyRate = 4;
  DnD.settleCharacterSurvival(game, 'pc', clockAfter(game, 'pc', 60));
  assert.equal(game.survival.pc.satiety, 96);

  const stopped = enabledGame();
  stopped.survival.pc.satietyRate = 0;
  DnD.settleCharacterSurvival(stopped, 'pc', clockAfter(stopped, 'pc', 600));
  assert.equal(stopped.survival.pc.satiety, 100);
});

test('survival: low and zero timers point at the crossing', () => {
  const game = enabledGame();
  const start = DnD.characterThread(game, 'pc').clock;
  DnD.settleCharacterSurvival(game, 'pc', DnD.addWorldMinutes(start, 37 * 60));
  assert.equal(game.survival.pc.satiety, 26);
  assert.equal(game.survival.pc.satietyLowSince, null);

  DnD.settleCharacterSurvival(game, 'pc', DnD.addWorldMinutes(start, 38 * 60));
  assert.equal(game.survival.pc.satiety, 24);
  assert.deepEqual(game.survival.pc.satietyLowSince, DnD.addWorldMinutes(start, 37 * 60 + 30));

  DnD.settleCharacterSurvival(game, 'pc', DnD.addWorldMinutes(start, 50 * 60));
  assert.equal(game.survival.pc.satiety, 0);
  assert.deepEqual(game.survival.pc.satietyZeroSince, DnD.addWorldMinutes(start, 50 * 60));

  DnD.settleCharacterSurvival(game, 'pc', DnD.addWorldMinutes(start, 52 * 60));
  assert.deepEqual(game.survival.pc.satietyZeroSince, DnD.addWorldMinutes(start, 50 * 60));
});

test('survival: recovery clamps and clears timers', () => {
  const game = enabledGame();
  game.survival.pc.satiety = 0;
  game.survival.pc.satietyZeroSince = DnD.characterThread(game, 'pc').clock;
  DnD.recoverSurvival(game, 'pc', { satiety: 30 }, DnD.characterThread(game, 'pc').clock);
  assert.equal(game.survival.pc.satiety, 30);
  assert.equal(game.survival.pc.satietyZeroSince, null);

  DnD.recoverSurvival(game, 'pc', { satiety: 80 }, DnD.characterThread(game, 'pc').clock);
  assert.equal(game.survival.pc.satiety, 100);
});

test('survival: manual deltas stamp timers at the current clock', () => {
  const game = enabledGame();
  const at = DnD.characterThread(game, 'pc').clock;
  const entry = game.survival.pc;
  DnD.applySurvivalDelta(entry, 'satiety', -80, at, 25);
  assert.equal(entry.satiety, 20);
  assert.deepEqual(entry.satietyLowSince, at);
  DnD.applySurvivalDelta(entry, 'satiety', -25, at, 25);
  assert.equal(entry.satiety, 0);
  assert.deepEqual(entry.satietyZeroSince, at);
});

test('survival: settleAllSurvival is idempotent', () => {
  const game = enabledGame();
  const main = DnD.characterThread(game, 'pc');
  main.clock = DnD.addWorldMinutes(main.clock, 120);
  DnD.settleAllSurvival(game);
  const after = game.survival.pc.satiety;
  DnD.settleAllSurvival(game);
  assert.equal(game.survival.pc.satiety, after);
});

const CONTENT = { files: {} };

function buildPrompt(game) {
  return DnD.buildDMSystemPrompt({
    game,
    content: CONTENT,
    settings: { contextMode: 'compact', contentInjection: 'retrieval' },
    textMode: false
  });
}

test('survival: disabled tool catalog has no survival fields', () => {
  const game = sampleGame();
  const tools = DnD.dmToolsFor(game);
  assert.equal(tools.length, 37);
  assert.equal(tools.some((tool) => tool.function.name === 'survival'), false);
  const tick = tools.find((tool) => tool.function.name === 'tick');
  const thread = tools.find((tool) => tool.function.name === 'thread');
  const inventory = tools.find((tool) => tool.function.name === 'inventory');
  assert.equal(tick.function.parameters.properties.rest, undefined);
  assert.equal(thread.function.parameters.properties.rest, undefined);
  assert.equal(inventory.function.parameters.properties.satiety, undefined);
  assert.doesNotMatch(DnD.textToolCatalog(tools), /survival/);
});

test('survival: enabled tool catalog injects the survival tool and fields', () => {
  const game = enabledGame();
  const tools = DnD.dmToolsFor(game);
  assert.equal(tools.length, 38);
  assert.ok(tools.some((tool) => tool.function.name === 'survival'));
  const tick = tools.find((tool) => tool.function.name === 'tick');
  const thread = tools.find((tool) => tool.function.name === 'thread');
  const inventory = tools.find((tool) => tool.function.name === 'inventory');
  const skip = tools.find((tool) => tool.function.name === 'request_time_skip');
  assert.ok(tick.function.parameters.properties.rest);
  assert.ok(thread.function.parameters.properties.energy_recovery);
  assert.ok(inventory.function.parameters.properties.satiety);
  assert.ok(skip.function.parameters.properties.survival);
  assert.match(DnD.textToolCatalog(tools), /survival\(/);
});

test('survival: DM prompt gating and table', () => {
  const off = buildPrompt(sampleGame());
  assert.doesNotMatch(off, /饱腹|精力|生存资源|satiety|energy/i);

  const on = buildPrompt(enabledGame());
  assert.match(on, /生存资源/);
  assert.match(on, /饱腹/);
  assert.match(on, /精力/);
  assert.match(on, /pc/);
  assert.match(on, /力竭|正常|饥饿/);
});

function playerPrompt(game, id) {
  return DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters[id],
    content: { files: { 'players/PLAYER-RULES.md': '' } },
    characterId: id
  });
}

test('survival: player prompt shows own values only', () => {
  const game = enabledGame();
  game.survival.pc.satiety = 73;
  game.survival.ally.satiety = 41;
  const prompt = playerPrompt(game, 'pc');
  assert.match(prompt, /生存状态/);
  assert.match(prompt, /饱腹 73\/100/);
  assert.doesNotMatch(prompt, /饱腹 41\/100/);
});

test('survival: player prompt is clean when disabled', () => {
  const game = sampleGame();
  assert.doesNotMatch(playerPrompt(game, 'pc'), /生存状态|饱腹|精力|satiety|energy/i);
});

test('survival: world prompt never leaks thresholds when enabled', () => {
  const game = enabledGame();
  const prompt = DnD.buildWorldDMSystemPrompt({
    game,
    content: { files: {} },
    settings: {},
    textMode: false
  });
  assert.doesNotMatch(prompt, /ratePerHour|lowThreshold|satietyRate|energyRate/);
});

test('survival: tool rejects a disabled campaign', () => {
  const game = sampleGame();
  const res = DnD.executeTool(game, 'survival', { action: 'list' });
  assert.equal(res.ok, false);
  assert.match(res.result, /disabled/i);
});

test('survival: list, adjust, set, and rate', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'pc', satiety: 50, energy: 50 });
  const adjusted = DnD.executeTool(game, 'survival', { action: 'adjust', character_id: 'pc', satiety: 25 });
  assert.equal(adjusted.ok, true);
  assert.equal(game.survival.pc.satiety, 75);

  const clock = DnD.characterThread(game, 'pc').clock;
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'pc', satiety: 10 });
  assert.equal(game.survival.pc.satiety, 10);
  assert.deepEqual(game.survival.pc.satietyLowSince, clock);

  DnD.executeTool(game, 'survival', { action: 'rate', character_id: 'pc', satiety_rate: 4 });
  DnD.settleCharacterSurvival(game, 'pc', DnD.addWorldMinutes(clock, 60));
  assert.equal(game.survival.pc.satiety, 6);

  const list = DnD.executeTool(game, 'survival', { action: 'list' });
  assert.equal(list.ok, true);
  assert.match(list.result, /pc/);
  assert.match(list.result, /饱腹/);
});

test('survival: character list/show expose current values', () => {
  const game = enabledGame();
  game.survival.pc.satiety = 72;
  game.survival.pc.energy = 18;
  const list = DnD.executeTool(game, 'character', { action: 'list' });
  assert.match(list.result, /饱腹 72/);
  assert.match(list.result, /精力 18/);

  const show = DnD.executeTool(game, 'character', { action: 'show', id: 'pc' });
  const parsed = JSON.parse(show.result);
  assert.equal(parsed.survival.satiety, 72);
  assert.equal(parsed.survival.energy, 18);
});

test('survival: consuming food applies its effects', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'pc', satiety: 50 });
  const added = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'pc',
    name: 'Ration',
    quantity: 2,
    satiety: 30
  });
  assert.equal(added.ok, true);
  const item = game.characters.pc.inventory.find((entry) => entry.name === 'Ration');
  assert.equal(item.satiety, 30);

  const consumed = DnD.executeTool(game, 'inventory', {
    action: 'consume',
    character_id: 'pc',
    item_id: item.id,
    count: 2
  });
  assert.equal(consumed.ok, true);
  assert.equal(game.survival.pc.satiety, 100);
  assert.match(consumed.result, /饱腹/);
});

test('survival: item effects appear in the AI player inventory line', () => {
  const game = enabledGame();
  const res = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'pc',
    name: 'Ration',
    satiety: 30,
    energy: 10
  });
  assert.equal(res.ok, true);
  const prompt = playerPrompt(game, 'pc');
  assert.match(prompt, /Ration/);
  assert.match(prompt, /饱腹 \+30/);
  assert.match(prompt, /精力 \+10/);
});

test('survival: item effects do not apply when the campaign is off', () => {
  const game = sampleGame();
  const added = DnD.executeTool(game, 'inventory', {
    action: 'add',
    character_id: 'pc',
    name: 'Ration',
    satiety: 30
  });
  assert.equal(added.ok, true);
  const item = game.characters.pc.inventory.find((entry) => entry.name === 'Ration');
  const consumed = DnD.executeTool(game, 'inventory', {
    action: 'consume',
    character_id: 'pc',
    item_id: item.id
  });
  assert.equal(consumed.ok, true);
  assert.equal(Object.keys(game.survival).length, 0);
});

test('survival: differently-effective foods do not stack', () => {
  const game = enabledGame();
  for (const amount of [10, 20]) {
    const res = DnD.executeTool(game, 'inventory', {
      action: 'add',
      character_id: 'pc',
      name: 'Travel bread',
      satiety: amount
    });
    assert.equal(res.ok, true);
  }
  assert.equal(game.characters.pc.inventory.filter((entry) => entry.name === 'Travel bread').length, 2);
});

test('survival: tick decays current-line characters', () => {
  const game = enabledGame();
  const res = DnD.executeTool(game, 'tick', { advance_minutes: 60, reason: 'wait' });
  assert.equal(res.ok, true);
  assert.equal(game.survival.pc.satiety, 98);
  assert.equal(game.survival.ally.satiety, 98);
});

test('survival: tick short rest scales by minutes', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'pc', energy: 20 });
  const res = DnD.executeTool(game, 'tick', { advance_minutes: 120, reason: 'short rest', rest: 'short' });
  assert.equal(res.ok, true);
  assert.equal(game.survival.pc.energy, 36); // 20 - 4 + 20
});

test('survival: tick long rest restores energy', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'pc', energy: 10 });
  const res = DnD.executeTool(game, 'tick', { advance_minutes: 480, reason: 'sleep', rest: 'long' });
  assert.equal(res.ok, true);
  assert.equal(game.survival.pc.energy, 100); // 10 - 16 clamps at 0, then +100
});

test('survival: explicit tick recovery overrides defaults', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'pc', energy: 20 });
  const res = DnD.executeTool(game, 'tick', {
    advance_minutes: 120,
    reason: 'short rest',
    rest: 'short',
    energy_recovery: 5
  });
  assert.equal(res.ok, true);
  assert.equal(game.survival.pc.energy, 21); // 20 - 4 + 5
});

test('survival: invalid tick rest is rejected', () => {
  const game = enabledGame();
  const res = DnD.executeTool(game, 'tick', { advance_minutes: 60, reason: 'rest', rest: 'nap' });
  assert.equal(res.ok, false);
});

function wait(game, characterId, minutes, rest) {
  return DnD.executeTool(game, 'thread', {
    action: 'wait',
    character_ids: [characterId],
    activity: rest === 'long' ? 'sleep' : 'short rest',
    advance_minutes: minutes,
    rest
  });
}

test('survival: a completed short rest restores 10 per hour', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', energy: 50 });
  assert.equal(wait(game, 'ally', 60, 'short').ok, true);
  DnD.executeTool(game, 'tick', { advance_minutes: 60, reason: 'short rest' });
  assert.equal(game.survival.ally.energy, 58); // 50 - 2 + 10
});

test('survival: a completed long rest restores 100', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', energy: 10 });
  assert.equal(wait(game, 'ally', 480, 'long').ok, true);
  DnD.executeTool(game, 'tick', { advance_minutes: 480, reason: 'sleep' });
  assert.equal(game.survival.ally.energy, 100); // 10 - 16 clamps at 0, then +100
});

test('survival: interrupting a rest prorates recovery', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', energy: 50 });
  assert.equal(wait(game, 'ally', 120, 'short').ok, true);
  DnD.executeTool(game, 'tick', { advance_minutes: 60, reason: 'half rest' });
  assert.equal(game.survival.ally.energy, 48);
  DnD.executeTool(game, 'thread', { action: 'wake', character_ids: ['ally'], reason: 'interrupted' });
  assert.equal(game.survival.ally.energy, 58); // 48 + 10 (half of 20)
});

test('survival: overwriting with a new rest starts at the current clock', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', energy: 50 });
  assert.equal(wait(game, 'ally', 60, 'short').ok, true);
  DnD.executeTool(game, 'tick', { advance_minutes: 30, reason: 'half rest' });
  assert.equal(game.survival.ally.energy, 49);
  assert.equal(wait(game, 'ally', 60, 'short').ok, true);
  const clock = DnD.characterThread(game, 'ally').clock;
  assert.equal(game.waits.ally.startedAt.day, clock.day);
  assert.equal(game.waits.ally.startedAt.minute, clock.minute);
  assert.equal(game.survival.ally.energy, 54); // 49 + 5 from the old half-rest
});

test('survival: clearing a wait gives prorated recovery', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', energy: 50 });
  assert.equal(wait(game, 'ally', 60, 'short').ok, true);
  DnD.executeTool(game, 'tick', { advance_minutes: 30, reason: 'half rest' });
  DnD.executeTool(game, 'thread', { action: 'wait', character_ids: ['ally'], clear: true });
  assert.equal(game.survival.ally.energy, 54);
});

test('survival: finalizeMainWait applies the human rest', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'pc', energy: 50 });
  assert.equal(wait(game, 'pc', 60, 'short').ok, true);
  DnD.finalizeMainWait(game);
  assert.equal(game.survival.pc.energy, 58);
});

test('survival: settleAllSurvival catches up a clock advanced outside tick', () => {
  const game = enabledGame();
  const main = DnD.characterThread(game, 'pc');
  main.clock = DnD.addWorldMinutes(main.clock, 120);
  DnD.settleAllSurvival(game);
  assert.equal(game.survival.pc.satiety, 96);
  DnD.settleAllSurvival(game);
  assert.equal(game.survival.pc.satiety, 96);
});

function requestSkip(game, days, survival) {
  const from = DnD.worldClockSnapshot(game.state.world);
  const to = DnD.addWorldMinutes(from, days * 1440);
  const res = DnD.executeTool(game, 'request_time_skip', {
    to_day: to.day,
    to_minute: to.minute,
    reason: 'downtime',
    survival
  });
  assert.equal(res.ok, true);
  return { from, to, request: game.timeSkips[game.timeSkips.length - 1] };
}

function approveSkip(game, request, to) {
  return DnD.executeWorldTool(game, 'time_skip_result', {
    time_skip_id: request.id,
    status: 'approved',
    actual_day: to.day,
    actual_minute: to.minute,
    summary: 'Downtime passes.'
  });
}

test('survival: time skip applies decay and declared upkeep', () => {
  const game = enabledGame();
  const { to, request } = requestSkip(game, 2, [{ character_id: 'pc', satiety: 100, energy: 100 }]);
  assert.equal(request.survivalUpkeep.length, 1);
  const res = approveSkip(game, request, to);
  assert.equal(res.ok, true);
  assert.equal(game.survival.pc.satiety, 100);
  assert.equal(game.survival.pc.energy, 100);
});

test('survival: time skip without upkeep leaves the characters depleted', () => {
  const game = enabledGame();
  const { to, request } = requestSkip(game, 2, []);
  const res = approveSkip(game, request, to);
  assert.equal(res.ok, true);
  assert.equal(game.survival.pc.satiety, 4);
  assert.equal(game.survival.pc.energy, 4);
});

test('survival: time skip clears main-line waits once', () => {
  const game = enabledGame();
  assert.equal(wait(game, 'ally', 480, 'short').ok, true);
  const { to, request } = requestSkip(game, 2, [{ character_id: 'ally', satiety: 100, energy: 100 }]);
  const res = approveSkip(game, request, to);
  assert.equal(res.ok, true);
  assert.equal(game.waits.ally, undefined);
  assert.ok(game.lastWakes.ally);
  assert.equal(game.survival.ally.energy, 100);
  DnD.settleAllSurvival(game);
  assert.equal(game.survival.ally.energy, 100);
});

test('survival: disabled time skip stores no survival metadata', () => {
  const game = sampleGame();
  const { request } = requestSkip(game, 2, [{ character_id: 'pc', satiety: 100 }]);
  assert.equal('survivalUpkeep' in request, false);
  assert.equal('survivalUpkeep' in game.timeSkips[0], false);
});

test('survival: rejected time skip does not settle', () => {
  const game = enabledGame();
  const { request } = requestSkip(game, 2, [{ character_id: 'pc', satiety: 100 }]);
  const res = DnD.executeWorldTool(game, 'time_skip_result', {
    time_skip_id: request.id,
    status: 'rejected',
    summary: 'No.'
  });
  assert.equal(res.ok, true);
  assert.equal(game.survival.pc.satiety, 100);
});

test('survival: post-rest decay applies after a completed long rest', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', energy: 50 });
  assert.equal(wait(game, 'ally', 480, 'long').ok, true);
  const res = DnD.executeTool(game, 'tick', { advance_minutes: 720, reason: 'rest then travel' });
  assert.equal(res.ok, true);
  assert.equal(game.survival.ally.energy, 92); // 50 - 16 + 100 clamps, then 4h decay
});

test('survival: post-rest decay applies after a completed short rest', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', energy: 5 });
  assert.equal(wait(game, 'ally', 60, 'short').ok, true);
  const res = DnD.executeTool(game, 'tick', { advance_minutes: 600, reason: 'rest then long travel' });
  assert.equal(res.ok, true);
  assert.equal(game.survival.ally.energy, 0); // 5 - 2 + 10, then 9h decay
});

test('survival: finalizeMainWait recovers an AI wait before post-wait decay', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', energy: 50 });
  assert.equal(wait(game, 'ally', 480, 'long').ok, true);
  assert.equal(wait(game, 'pc', 720, 'short').ok, true);
  DnD.finalizeMainWait(game);
  assert.equal(game.survival.ally.energy, 92); // long rest at 8h, then 4h to the human wait end
});

test('survival: a modified time skip prorates declared upkeep', () => {
  const game = enabledGame();
  const { from, request } = requestSkip(game, 2, [{ character_id: 'pc', satiety: 40, energy: 40 }]);
  const actual = DnD.addWorldMinutes(from, 1440);
  const res = DnD.executeWorldTool(game, 'time_skip_result', {
    time_skip_id: request.id,
    status: 'modified',
    actual_day: actual.day,
    actual_minute: actual.minute,
    summary: 'Cut short.'
  });
  assert.equal(res.ok, true);
  assert.equal(game.survival.pc.satiety, 72); // -48 decay, +20 (half of 40)
  assert.equal(game.survival.pc.energy, 72);
});

test('survival: character list settles before reading values', () => {
  const game = enabledGame();
  const main = DnD.characterThread(game, 'pc');
  main.clock = DnD.addWorldMinutes(main.clock, 120);
  const list = DnD.executeTool(game, 'character', { action: 'list' });
  assert.match(list.result, /饱腹 96/);
  assert.match(list.result, /精力 96/);
});

test('survival: character form merge preserves item effects', () => {
  const merged = DnD.mergeInventoryMeta([
    { id: 'ration', name: 'Ration', quantity: 1, satiety: 0, energy: 0 }
  ], [
    { id: 'ration', name: 'Ration', quantity: 1, satiety: 30, energy: 10 }
  ]);
  assert.equal(merged[0].satiety, 30);
  assert.equal(merged[0].energy, 10);
});

test('survival: set_state cannot change survival rules', () => {
  const game = enabledGame();
  const res = DnD.executeTool(game, 'set_state', {
    path: 'campaign.rules.survival',
    value: { enabled: false }
  });
  assert.equal(res.ok, false);
});

test('survival: character set cannot write a survival field', () => {
  const game = enabledGame();
  const res = DnD.executeTool(game, 'character', {
    action: 'set',
    id: 'pc',
    path: 'survival',
    value: { satiety: 1 }
  });
  assert.equal(res.ok, false);
});

test('survival: wakeDueWaits settles after the wait end', () => {
  const game = enabledGame();
  DnD.executeTool(game, 'survival', { action: 'set', character_id: 'ally', energy: 5 });
  assert.equal(wait(game, 'ally', 60, 'short').ok, true);
  const main = DnD.characterThread(game, 'ally');
  main.clock = DnD.addWorldMinutes(main.clock, 600);
  DnD.wakeDueWaits(game, main);
  assert.equal(game.survival.ally.energy, 0); // 5 - 2 + 10, then 9h decay
});

test('survival: system values are floats and display as ints', () => {
  const game = enabledGame();
  const start = DnD.characterThread(game, 'pc').clock;
  DnD.settleCharacterSurvival(game, 'pc', DnD.addWorldMinutes(start, 15));
  assert.equal(game.survival.pc.satiety, 99.5);
  assert.equal(game.survival.pc.energy, 99.5);
  assert.equal(DnD.survivalEntrySummary(game, 'pc').satiety, 100);

  DnD.settleCharacterSurvival(game, 'pc', DnD.addWorldMinutes(start, 45));
  assert.equal(game.survival.pc.satiety, 98.5);
  assert.equal(DnD.survivalEntrySummary(game, 'pc').satiety, 99);
  assert.match(buildPrompt(game), /99\/100 饱足/);
  const list = DnD.executeTool(game, 'survival', { action: 'list' });
  assert.match(list.result, /饱腹 99\/100/);
});

test('survival: closing a forward side line settles the main line', () => {
  const game = enabledGame();
  const split = DnD.executeTool(game, 'thread', {
    action: 'split',
    character_ids: ['ally'],
    name: 'Scout',
    location: 'Road'
  });
  assert.equal(split.ok, true);
  const side = game.state.threads.find((thread) => thread.name === 'Scout');
  side.clock = DnD.addWorldMinutes(side.clock, 720);
  const close = DnD.executeTool(game, 'thread', { action: 'close', thread_id: side.id });
  assert.equal(close.ok, true);
  const list = DnD.executeTool(game, 'character', { action: 'list' });
  assert.match(list.result, /饱腹 76/);
});
