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
