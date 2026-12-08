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
  const out = DnD.ensureGame(game);
  assert.equal(out.offstageCharacters.kael, undefined);
  assert.equal(out.offstageCharacters.ghost.character.name, 'Ghost');
  assert.equal(out.offstageCharacters.ghost.player.api, null);
  assert.equal(out.offstageCharacters.ghost.offstage.location, 'Docks');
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
