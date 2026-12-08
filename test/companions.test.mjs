import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadCore } from './helpers/core-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key)
  };
}

const { DnD, context } = loadCore({
  localStorage: makeStorage(),
  __DND_CONTENT__: { files: {} }
});
vm.runInContext(fs.readFileSync(path.join(ROOT, 'web', 'js', 'character.js'), 'utf8'), context);

function startedGame(characters, options = {}) {
  const state = DnD.createCampaign({ name: 'Companions' });
  const list = characters || [
    DnD.newCharacter('kael', {
      name: 'Kael',
      class: 'Fighter',
      level: 1,
      abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
      player: 'You'
    })
  ];
  const game = DnD.createGame({
    state,
    characters: list,
    players: { kael: { controller: 'human', enabled: false, api: null } }
  });
  if (options.survival) DnD.setSurvivalEnabled(game, true);
  game.chat.push({ role: 'dm', author: 'DM', text: 'start', threadId: 'main' });
  return game;
}

function addNpc(game, overrides = {}) {
  const res = DnD.executeTool(game, 'npc', {
    action: 'add',
    id: 'mira',
    name: 'Mira',
    hp: { current: 8, max: 8 },
    ac: 13,
    attacks: [{ name: 'Spear', bonus: 3, damage: '1d6+1' }],
    notes: 'secret note',
    ...overrides
  });
  assert.equal(res.ok, true, res.result);
  return game.state.npcs.find((npc) => npc.id === (overrides.id || 'mira'));
}

function joinNpc(game, args = {}) {
  const res = DnD.executeTool(game, 'companion', { action: 'join', npc_id: 'mira', ...args });
  assert.equal(res.ok, true, res.result);
  return game.characters.mira;
}

function companionAction(game, args) {
  return DnD.executeTool(game, 'companion', args);
}

test('companions: metadata normalizes loyalty, quests and history', () => {
  const meta = DnD.normalizeCompanionMeta({
    loyalty: 'bogus',
    bond: 'x'.repeat(700),
    questIds: ['q1', 'q1', 'q2'],
    publicNote: 'p',
    dmNote: 'd',
    source: 'bogus',
    joinedAt: { day: 2, minute: 90 },
    history: Array.from({ length: 25 }, (_, i) => ({
      kind: 'note',
      text: `n${i}`,
      at: { day: 1, minute: i }
    }))
  }, { day: 2, minute: 90 });
  assert.equal(meta.loyalty, 'steady');
  assert.equal(meta.bond.length, 600);
  assert.deepEqual(Array.from(meta.questIds), ['q1', 'q2']);
  assert.equal(meta.source, 'created');
  assert.equal(meta.history.length, 20);
  assert.equal(meta.history[0].text, 'n5');
  assert.equal(meta.history[19].text, 'n24');
});

test('companions: normalizeCharacter keeps a normalized companion block', () => {
  const ch = DnD.normalizeCharacter({
    id: 'mira',
    name: 'Mira',
    companion: { loyalty: 'wavering', bond: 'guard the caravan' }
  });
  assert.equal(ch.companion.loyalty, 'wavering');
  assert.equal(ch.companion.bond, 'guard the caravan');
});

test('companions: ensureGame keeps archives and drops active duplicates', () => {
  const game = startedGame();
  game.offstageCharacters = {
    kael: {
      character: DnD.newCharacter('kael', { name: 'Kael' }),
      player: { controller: 'dm', enabled: false, api: { apiKey: 'leak' } },
      offstage: { reason: 'fled', at: { day: 1, minute: 480 } }
    },
    ghost: {
      character: DnD.newCharacter('ghost', { name: 'Ghost' }),
      player: { controller: 'dm', enabled: false, api: null },
      offstage: { reason: 'dismissed', location: 'Docks', at: { day: 1, minute: 480 } }
    }
  };
  game.state.party.push('ghost');
  const out = DnD.ensureGame(game);
  assert.equal(out.offstageCharacters.kael, undefined);
  assert.equal(out.offstageCharacters.ghost.character.name, 'Ghost');
  assert.equal(out.offstageCharacters.ghost.player.api, null);
  assert.equal(out.offstageCharacters.ghost.offstage.location, 'Docks');
  assert.equal(out.state.party.includes('ghost'), false);
});

test('companions: join promotes an npc into a full dm-controlled party member', () => {
  const game = startedGame();
  addNpc(game);
  const mira = joinNpc(game, { loyalty: 'wavering', bond: 'escort the caravan' });
  assert.equal(mira.companion.loyalty, 'wavering');
  assert.equal(mira.companion.bond, 'escort the caravan');
  assert.equal(mira.companion.dmNote, 'secret note');
  assert.equal(mira.notes, '');
  assert.equal(mira.combat.hp.current, 8);
  assert.equal(mira.combat.ac, 13);
  assert.equal(mira.attacks.length, 1);
  assert.equal(game.players.mira.controller, 'dm');
  assert.equal(game.players.mira.enabled, false);
  assert.ok(game.state.party.includes('mira'));
  assert.ok(DnD.threadById(game, 'main').present.includes('mira'));
  assert.equal(game.state.npcs.some((npc) => npc.id === 'mira'), false);
  assert.equal(mira.companion.history[0].kind, 'join');
});

test('companions: join creates a new companion with defaults', () => {
  const game = startedGame();
  const res = companionAction(game, {
    action: 'join',
    id: 'ren',
    name: 'Ren',
    class: 'Rogue',
    level: 1
  });
  assert.equal(res.ok, true, res.result);
  assert.equal(game.characters.ren.companion.loyalty, 'steady');
  assert.equal(game.players.ren.controller, 'dm');
  assert.ok(game.state.party.includes('ren'));
});

test('companions: join requires a started campaign and a valid target line', () => {
  const fresh = DnD.createGame({ state: DnD.createCampaign({ name: 'Fresh' }), characters: [] });
  const before = DnD.executeTool(fresh, 'companion', { action: 'join', id: 'ren', name: 'Ren' });
  assert.equal(before.ok, false);
  assert.match(before.result, /campaign has not started/i);

  const game = startedGame();
  addNpc(game);
  const badLine = DnD.executeTool(game, 'companion', { action: 'join', npc_id: 'mira', thread_id: 'nope' });
  assert.equal(badLine.ok, false);
  assert.match(badLine.result, /thread/i);
});

test('companions: join can target another open line', () => {
  const scout = DnD.newCharacter('scout', { name: 'Scout' });
  const game = startedGame([
    DnD.newCharacter('kael', { name: 'Kael', class: 'Fighter', level: 1, player: 'You' }),
    scout
  ]);
  const created = DnD.executeTool(game, 'thread', {
    action: 'create',
    name: 'Side',
    character_ids: ['scout'],
    location: 'Docks'
  });
  assert.equal(created.ok, true, created.result);
  const side = game.state.threads.find((thread) => thread.name === 'Side');
  const res = companionAction(game, { action: 'join', id: 'ren', name: 'Ren', thread_id: side.id });
  assert.equal(res.ok, true, res.result);
  assert.ok(side.present.includes('ren'));
  assert.equal(DnD.threadById(game, 'main').present.includes('ren'), false);
});

test('companions: leave archives per-character state and writes a lightweight npc', () => {
  const game = startedGame(undefined, { survival: true });
  addNpc(game);
  const mira = joinNpc(game, { bond: 'escort the caravan' });
  mira.combat.hp.current = 3;
  game.plans.mira = { characterId: 'mira', goal: 'protect the wagon', next: 'watch the road', status: 'active' };
  game.readings.mira = { b1: { progressMinutes: 5 } };
  game.memories.push({ id: 'm1', characterId: 'mira', text: 'shared watch', session: 1 });
  game.waits.mira = { activity: 'resting', startedAt: { day: 1, minute: 480 }, until: { day: 2, minute: 600 } };

  const res = companionAction(game, {
    action: 'leave',
    id: 'mira',
    reason: 'betrayed',
    note: 'took the map',
    location: 'Docks'
  });
  assert.equal(res.ok, true, res.result);
  assert.equal(game.characters.mira, undefined);
  assert.equal(game.state.party.includes('mira'), false);
  assert.equal(game.state.threads.some((thread) => thread.present.includes('mira')), false);
  assert.equal(game.waits.mira, undefined);

  const archive = game.offstageCharacters.mira;
  assert.equal(archive.character.name, 'Mira');
  assert.equal(archive.character.combat.hp.current, 3);
  assert.equal(archive.survival.satiety, 100);
  assert.equal(archive.readings.b1.progressMinutes, 5);
  assert.equal(archive.plan.goal, 'protect the wagon');
  assert.equal(archive.memories.length, 1);
  assert.equal(archive.offstage.reason, 'betrayed');
  assert.equal(archive.offstage.note, 'took the map');
  assert.equal(archive.character.companion.history.some((entry) => entry.kind === 'leave'), true);

  const npc = game.state.npcs.find((entry) => entry.id === 'mira');
  assert.ok(npc);
  assert.equal(npc.companion.characterId, 'mira');
  assert.equal(npc.attitude, 'hostile');
  assert.equal(npc.inScene, true);
  assert.equal(npc.threadId, 'main');
  assert.equal(npc.location, 'Docks');
  assert.equal(npc.companion.history.some((entry) => entry.kind === 'leave'), true);
  assert.ok(DnD.worldFileByPath(game, 'world/npcs/mira.md'));
});

test('companions: leave dead zeroes hp and refuses rejoin until revived', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  const res = companionAction(game, { action: 'leave', id: 'mira', reason: 'dead' });
  assert.equal(res.ok, true, res.result);
  const archive = game.offstageCharacters.mira;
  const npc = game.state.npcs.find((entry) => entry.id === 'mira');
  assert.equal(archive.character.combat.hp.current, 0);
  assert.equal(npc.hp.current, 0);
  assert.equal(npc.status, 'dead');
  const rejoin = companionAction(game, { action: 'join', id: 'mira' });
  assert.equal(rejoin.ok, false);
  assert.match(rejoin.result, /dead/i);
});

test('companions: leaving the last character closes an empty side line and demotes in-scene npcs', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  const created = DnD.executeTool(game, 'thread', {
    action: 'create',
    name: 'Side',
    character_ids: ['mira'],
    location: 'Road'
  });
  assert.equal(created.ok, true, created.result);
  const side = game.state.threads.find((thread) => thread.name === 'Side');
  const res = companionAction(game, {
    action: 'leave',
    id: 'mira',
    reason: 'betrayed',
    stay_in_scene: true
  });
  assert.equal(res.ok, true, res.result);
  assert.equal(side.status, 'closed');
  const npc = game.state.npcs.find((entry) => entry.id === 'mira');
  assert.equal(npc.inScene, false);
  assert.equal(npc.location, 'Road');
});

test('companions: leave is blocked during an open round', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  const opened = DnD.executeTool(game, 'round', { action: 'open', scene: 'The road narrows.' });
  assert.equal(opened.ok, true, opened.result);
  const res = companionAction(game, { action: 'leave', id: 'mira', reason: 'dismissed' });
  assert.equal(res.ok, false);
  assert.match(res.result, /round/i);
});

test('companions: npc add refuses an active companion id', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  const res = DnD.executeTool(game, 'npc', { action: 'add', id: 'mira', name: 'Mira' });
  assert.equal(res.ok, false);
  assert.match(res.result, /companion/i);
});

test('companions: leave rejects a non-dm controller even with companion metadata', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  game.players.mira.controller = 'human';
  const res = companionAction(game, { action: 'leave', id: 'mira' });
  assert.equal(res.ok, false);
  assert.match(res.result, /DM-controlled/i);
});

test('companions: rejoin restores the archived card and syncs npc hp/ac/conditions', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game, { bond: 'escort the caravan' });
  companionAction(game, { action: 'leave', id: 'mira', reason: 'fled', note: 'ran at dawn' });
  const npc = game.state.npcs.find((entry) => entry.id === 'mira');
  npc.hp.current = 3;
  npc.ac = 15;
  npc.conditions = ['Wounded'];
  npc.location = 'Docks';
  const res = companionAction(game, { action: 'join', id: 'mira' });
  assert.equal(res.ok, true, res.result);
  const mira = game.characters.mira;
  assert.equal(mira.combat.hp.current, 3);
  assert.equal(mira.combat.hp.max, 8);
  assert.equal(mira.combat.ac, 15);
  assert.deepEqual(Array.from(mira.combat.conditions), ['Wounded']);
  assert.equal(mira.companion.bond, 'escort the caravan');
  assert.equal(game.offstageCharacters.mira, undefined);
  assert.equal(game.state.npcs.some((entry) => entry.id === 'mira'), false);
  assert.equal(mira.companion.history.some((entry) => entry.kind === 'join'), true);
});

test('companions: update changes loyalty and quest hooks, and list reads npc location', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  const quest = DnD.executeTool(game, 'quest', {
    action: 'add',
    title: 'Escort Mira',
    category: 'side',
    giver: 'Mira'
  });
  assert.equal(quest.ok, true, quest.result);
  const questId = game.state.quests[0].id;
  const active = companionAction(game, {
    action: 'update',
    id: 'mira',
    loyalty: 'loyal',
    bond: ' repay the rescue ',
    quest_ids: [questId],
    public_note: 'She owes the party a debt.'
  });
  assert.equal(active.ok, true, active.result);
  assert.equal(game.characters.mira.companion.loyalty, 'loyal');
  assert.equal(game.characters.mira.companion.bond, 'repay the rescue');
  assert.deepEqual(Array.from(game.characters.mira.companion.questIds), [questId]);
  assert.equal(game.characters.mira.companion.publicNote, 'She owes the party a debt.');

  companionAction(game, { action: 'leave', id: 'mira', reason: 'fled' });
  const npc = game.state.npcs.find((entry) => entry.id === 'mira');
  npc.location = 'Docks';
  const listed = companionAction(game, { action: 'list', offstage: true });
  assert.equal(listed.ok, true, listed.result);
  assert.match(listed.result, /Docks/);
  assert.match(listed.result, /Mira/);
  assert.match(listed.result, /Escort Mira/);
});

test('companions: offstage update writes notes back to the world file', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  companionAction(game, { action: 'leave', id: 'mira', reason: 'fled' });
  const update = companionAction(game, {
    action: 'update',
    id: 'mira',
    dm_note: 'She now works for the harbor master.'
  });
  assert.equal(update.ok, true, update.result);
  const file = DnD.worldFileByPath(game, 'world/npcs/mira.md');
  assert.ok(file);
  assert.match(file.body, /harbor master/);
});

test('companions: battle start records one history entry keyed by battle id', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  DnD.executeTool(game, 'npc', {
    action: 'add',
    id: 'goblin',
    name: 'Goblin',
    hp: { current: 5, max: 5 },
    ac: 12,
    in_scene: true
  });
  const res = DnD.executeTool(game, 'round', {
    action: 'open',
    mode: 'battle',
    scene: 'Goblins attack.',
    order: [
      { kind: 'character', id: 'mira', side: 'party' },
      { kind: 'character', id: 'kael', side: 'party' },
      { kind: 'npc', id: 'goblin', side: 'enemy' }
    ]
  });
  assert.equal(res.ok, true, res.result);
  const round = game.state.threads.find((thread) => thread.id === 'main').round;
  assert.ok(round.battle.id);
  const battleHistory = game.characters.mira.companion.history.filter((entry) => entry.kind === 'battle');
  assert.equal(battleHistory.length, 1);
  assert.equal(battleHistory[0].key, round.battle.id);
});

test('companions: a battle join uses the same battle id and does not duplicate', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  DnD.executeTool(game, 'npc', {
    action: 'add',
    id: 'goblin',
    name: 'Goblin',
    hp: { current: 5, max: 5 },
    ac: 12,
    in_scene: true
  });
  const opened = DnD.executeTool(game, 'round', {
    action: 'open',
    mode: 'battle',
    scene: 'Goblins attack.',
    order: [
      { kind: 'character', id: 'kael', side: 'party' },
      { kind: 'npc', id: 'goblin', side: 'enemy' }
    ]
  });
  assert.equal(opened.ok, true, opened.result);
  const join = DnD.executeTool(game, 'round', {
    action: 'join',
    kind: 'character',
    id: 'mira',
    side: 'party',
    position: 'last'
  });
  assert.equal(join.ok, true, join.result);
  const round = game.state.threads.find((thread) => thread.id === 'main').round;
  const battleHistory = game.characters.mira.companion.history.filter((entry) => entry.kind === 'battle');
  assert.equal(battleHistory.length, 1);
  assert.equal(battleHistory[0].key, round.battle.id);
});

test('companions: a closed encounter starts a new battle id', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  DnD.executeTool(game, 'npc', {
    action: 'add',
    id: 'goblin',
    name: 'Goblin',
    hp: { current: 5, max: 5 },
    ac: 12,
    in_scene: true
  });
  const opened = DnD.executeTool(game, 'round', {
    action: 'open',
    mode: 'battle',
    scene: 'Goblins attack.',
    order: [
      { kind: 'character', id: 'mira', side: 'party' },
      { kind: 'npc', id: 'goblin', side: 'enemy' }
    ]
  });
  assert.equal(opened.ok, true, opened.result);
  const firstId = game.state.threads.find((thread) => thread.id === 'main').round.battle.id;
  const closed = DnD.executeTool(game, 'round', { action: 'close', reason: 'victory' });
  assert.equal(closed.ok, true, closed.result);
  const second = DnD.executeTool(game, 'round', {
    action: 'open',
    mode: 'battle',
    scene: 'Another goblin.',
    order: [
      { kind: 'character', id: 'mira', side: 'party' },
      { kind: 'npc', id: 'goblin', side: 'enemy' }
    ]
  });
  assert.equal(second.ok, true, second.result);
  const secondId = game.state.threads.find((thread) => thread.id === 'main').round.battle.id;
  assert.notEqual(secondId, firstId);
});

test('companions: dm prompt exposes hooks but player prompt does not expose dmNote', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game, {
    loyalty: 'wavering',
    bond: 'avenge her brother',
    public_note: 'She travels with the party.',
    dm_note: 'She is planning to betray them.'
  });
  const quest = DnD.executeTool(game, 'quest', {
    action: 'add',
    title: 'Mira’s Revenge',
    category: 'side',
    giver: 'Mira'
  });
  assert.equal(quest.ok, true, quest.result);
  const questId = game.state.quests[0].id;
  companionAction(game, { action: 'update', id: 'mira', quest_ids: [questId] });

  const dm = DnD.buildDMSystemPrompt({ game, content: { files: {} }, settings: {} });
  assert.match(dm, /## NPC 队友/);
  assert.match(dm, /She is planning to betray them\./);
  assert.match(dm, /avenge her brother/);
  assert.match(dm, /Mira’s Revenge/);

  const player = DnD.buildPlayerSystemPrompt({
    game,
    char: game.characters.kael,
    content: { files: {} },
    settings: {}
  });
  assert.doesNotMatch(player, /She is planning to betray them\./);
  assert.doesNotMatch(player, /avenge her brother/);
});

test('companions: offstage prompt reads the npc mirror location', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  companionAction(game, { action: 'leave', id: 'mira', reason: 'fled' });
  const npc = game.state.npcs.find((entry) => entry.id === 'mira');
  npc.location = 'Docks';
  const prompt = DnD.buildDMSystemPrompt({ game, content: { files: {} }, settings: {} });
  assert.match(prompt, /## 离队 NPC/);
  assert.match(prompt, /Docks/);
});

test('companions: backup and restore keep the offstage archive', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  companionAction(game, { action: 'leave', id: 'mira', reason: 'fled' });
  const snapshot = DnD.backupGame(game, 'before travel');
  game.offstageCharacters = {};
  DnD.restoreBackup(game, snapshot.id);
  assert.ok(game.offstageCharacters.mira);
  assert.equal(game.characters.mira, undefined);
});

test('companions: restore drops an archive whose id is also active', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  companionAction(game, { action: 'leave', id: 'mira', reason: 'fled' });
  const archive = game.offstageCharacters.mira;
  game.characters.mira = DnD.normalizeCharacter(archive.character);
  game.players.mira = { controller: 'dm', enabled: false, api: null };
  game.state.party.push('mira');
  const snapshot = DnD.backupGame(game, 'duplicate');
  DnD.restoreBackup(game, snapshot.id);
  assert.ok(game.characters.mira);
  assert.equal(game.offstageCharacters.mira, undefined);
});

test('companions: player export removes companion metadata', () => {
  const game = startedGame();
  addNpc(game);
  const mira = joinNpc(game);
  const clean = DnD.Character.sanitizePlayerCharacter(mira);
  assert.equal(clean.companion, undefined);
  assert.equal(clean.name, 'Mira');
  const card = DnD.Character.fromCharacter(mira);
  assert.equal(card.companion, undefined);
});

test('companions: join refuses an npc that is in another line', () => {
  const scout = DnD.newCharacter('scout', { name: 'Scout' });
  const game = startedGame([
    DnD.newCharacter('kael', { name: 'Kael', class: 'Fighter', level: 1, player: 'You' }),
    scout
  ]);
  const created = DnD.executeTool(game, 'thread', {
    action: 'create',
    name: 'Side',
    character_ids: ['scout'],
    location: 'Docks'
  });
  assert.equal(created.ok, true, created.result);
  const side = game.state.threads.find((thread) => thread.name === 'Side');
  game.state.activeThreadId = side.id;
  const added = DnD.executeTool(game, 'npc', { action: 'add', id: 'mira', name: 'Mira', in_scene: true });
  assert.equal(added.ok, true, added.result);
  game.state.activeThreadId = 'main';
  const res = companionAction(game, { action: 'join', npc_id: 'mira' });
  assert.equal(res.ok, false);
  assert.match(res.result, /another line/i);
});

test('companions: name-only join works and unknown npc_id is rejected', () => {
  const game = startedGame();
  const named = companionAction(game, { action: 'join', name: 'Ren' });
  assert.equal(named.ok, true, named.result);
  assert.ok(game.characters.ren);
  const missing = companionAction(game, { action: 'join', npc_id: 'ghost-npc' });
  assert.equal(missing.ok, false);
  assert.match(missing.result, /NPC not found/i);
});

test('companions: join and leave respect declare/review boundaries and allow resolved', () => {
  const game = startedGame();
  addNpc(game);
  const opened = DnD.executeTool(game, 'round', { action: 'open', scene: 'The road narrows.' });
  assert.equal(opened.ok, true, opened.result);
  const blockedJoin = companionAction(game, { action: 'join', npc_id: 'mira' });
  assert.equal(blockedJoin.ok, false);
  assert.match(blockedJoin.result, /round/i);
  const round = game.state.threads.find((thread) => thread.id === 'main').round;
  round.phase = 'review';
  const blockedLeave = companionAction(game, { action: 'join', npc_id: 'mira' });
  assert.equal(blockedLeave.ok, false);
  round.phase = 'resolved';
  const joined = companionAction(game, { action: 'join', npc_id: 'mira' });
  assert.equal(joined.ok, true, joined.result);
});

test('companions: leave is blocked during declare/review and allowed at resolved', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  const opened = DnD.executeTool(game, 'round', { action: 'open', scene: 'The road narrows.' });
  assert.equal(opened.ok, true, opened.result);
  const declare = companionAction(game, { action: 'leave', id: 'mira' });
  assert.equal(declare.ok, false);
  assert.match(declare.result, /round/i);
  const round = game.state.threads.find((thread) => thread.id === 'main').round;
  round.phase = 'review';
  const review = companionAction(game, { action: 'leave', id: 'mira' });
  assert.equal(review.ok, false);
  round.phase = 'resolved';
  const resolved = companionAction(game, { action: 'leave', id: 'mira', reason: 'dismissed' });
  assert.equal(resolved.ok, true, resolved.result);
});

test('companions: dead archive without an npc mirror still refuses rejoin', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  companionAction(game, { action: 'leave', id: 'mira', reason: 'dead' });
  game.state.npcs = [];
  const rejoin = companionAction(game, { action: 'join', id: 'mira' });
  assert.equal(rejoin.ok, false);
  assert.match(rejoin.result, /dead/i);
});

test('companions: restore merges offstage npc notes into the active dm note', () => {
  const game = startedGame();
  addNpc(game);
  joinNpc(game);
  companionAction(game, { action: 'leave', id: 'mira', reason: 'fled' });
  const set = DnD.executeTool(game, 'npc', {
    action: 'set',
    id: 'mira',
    notes: 'She learned the party was framed.'
  });
  assert.equal(set.ok, true, set.result);
  const rejoin = companionAction(game, { action: 'join', id: 'mira' });
  assert.equal(rejoin.ok, true, rejoin.result);
  assert.match(game.characters.mira.companion.dmNote, /learned the party was framed/);
});

test('companions: closing a line demotes its in-scene npcs', () => {
  const scout = DnD.newCharacter('scout', { name: 'Scout' });
  const game = startedGame([
    DnD.newCharacter('kael', { name: 'Kael', class: 'Fighter', level: 1, player: 'You' }),
    scout
  ]);
  const created = DnD.executeTool(game, 'thread', {
    action: 'create',
    name: 'Side',
    character_ids: ['scout'],
    location: 'Road'
  });
  assert.equal(created.ok, true, created.result);
  const side = game.state.threads.find((thread) => thread.name === 'Side');
  game.state.activeThreadId = side.id;
  const added = DnD.executeTool(game, 'npc', { action: 'add', id: 'guide', name: 'Guide', in_scene: true });
  assert.equal(added.ok, true, added.result);
  const split = DnD.executeTool(game, 'thread', {
    action: 'split',
    name: 'Scout line',
    character_ids: ['scout']
  });
  assert.equal(split.ok, true, split.result);
  assert.equal(game.state.threads.find((thread) => thread.id === side.id).status, 'closed');
  const guide = game.state.npcs.find((entry) => entry.id === 'guide');
  assert.equal(guide.inScene, false);
});

test('companions: splitting the last character out of a side line lets a former companion rejoin', () => {
  const scout = DnD.newCharacter('scout', { name: 'Scout' });
  const game = startedGame([
    DnD.newCharacter('kael', { name: 'Kael', class: 'Fighter', level: 1, player: 'You' }),
    scout
  ]);
  addNpc(game);
  joinNpc(game);
  const created = DnD.executeTool(game, 'thread', {
    action: 'create',
    name: 'Side',
    character_ids: ['mira', 'scout'],
    location: 'Road'
  });
  assert.equal(created.ok, true, created.result);
  const side = game.state.threads.find((thread) => thread.name === 'Side');
  const left = companionAction(game, { action: 'leave', id: 'mira', reason: 'fled', stay_in_scene: true });
  assert.equal(left.ok, true, left.result);
  game.state.activeThreadId = side.id;
  const split = DnD.executeTool(game, 'thread', {
    action: 'split',
    name: 'Scout line',
    character_ids: ['scout']
  });
  assert.equal(split.ok, true, split.result);
  assert.equal(game.state.threads.find((thread) => thread.id === side.id).status, 'closed');
  const npc = game.state.npcs.find((entry) => entry.id === 'mira');
  assert.equal(npc.inScene, false);
  assert.equal(game.offstageCharacters.mira.offstage.inScene, false);
  const rejoin = companionAction(game, { action: 'join', id: 'mira', thread_id: 'main' });
  assert.equal(rejoin.ok, true, rejoin.result);
});
