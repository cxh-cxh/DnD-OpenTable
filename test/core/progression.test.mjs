import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from '../helpers/core-harness.mjs';
const { DnD } = loadCore();

test('progression: XP helpers use 5e thresholds and 20 cap', () => {
  assert.equal(DnD.levelForXp(0), 1);
  assert.equal(DnD.levelForXp(299), 1);
  assert.equal(DnD.levelForXp(300), 2);
  assert.equal(DnD.xpForLevel(3), 900);
  assert.equal(DnD.nextLevelXp(1), 300);
  assert.equal(DnD.nextLevelXp(19), 355000);
  assert.equal(DnD.nextLevelXp(20), null);
});

test('progression: normalize keeps valid entries and drops invalid levels', () => {
  const p = DnD.normalizeProgression({
    2: {
      hp: 7,
      features: ['Action Surge'],
      spells: { cantrips: ['Light'], known: ['Shield'], slots: { '1': 3 } },
      choices: []
    },
    3: {
      hp: 6,
      features: ['Martial Archetype'],
      choices: [{ id: 'subclass', label: '选择范型', options: ['Champion', 'Battle Master'], default: 'Champion' }]
    },
    21: { hp: 10 },
    x: { hp: 10 }
  });
  assert.equal(p['2'].hp, 7);
  assert.deepEqual(Array.from(p['2'].features), ['Action Surge']);
  assert.deepEqual(Array.from(p['2'].spells.known), ['Shield']);
  assert.equal(p['2'].spells.slots['1'], 3);
  assert.equal(p['3'].choices[0].default, 'Champion');
  assert.equal(p['21'], undefined);
  assert.equal(p.x, undefined);
});

test('progression: basic progression gives a route without inventing content', () => {
  const five = DnD.basicProgression(5);
  assert.deepEqual(Object.keys(five), ['2', '3', '4', '5']);
  for (const level of ['2', '3', '4', '5']) {
    assert.equal(Object.keys(five[level]).length, 0);
  }
  assert.equal(Object.keys(DnD.basicProgression(1)).length, 0);
  assert.deepEqual(Object.keys(DnD.basicProgression(99)), Array.from({ length: 19 }, (_, i) => String(i + 2)));

  const hero = DnD.newCharacter('hero', {
    name: 'Hero',
    class: 'Fighter',
    level: 1,
    progression: DnD.basicProgression(5)
  });
  assert.ok(DnD.progressionEntryFor(hero, 2));
  assert.equal(DnD.progressionEntryFor(hero, 2).features.length, 0);
  assert.equal(DnD.progressionEntryFor(hero, 6), null);
});

test('progression: boundary hint names ready characters and pending cards', () => {
  const game = {
    state: { party: ['a', 'b', 'c'] },
    characters: {
      a: { id: 'a', name: 'Aelira', level: 1, xp: 300 },
      b: { id: 'b', name: 'Torvald', level: 1, xp: 335 },
      c: { id: 'c', name: 'Maro', level: 1, xp: 290 }
    },
    levelUps: []
  };
  const hint = DnD.partyLevelUpBoundaryHint(game);
  assert.match(hint, /升级边界/);
  assert.match(hint, /Aelira、Torvald/);
  assert.doesNotMatch(hint, /Maro/);

  game.levelUps.push({ characterId: 'a', status: 'pending' });
  const pending = DnD.partyLevelUpBoundaryHint(game);
  assert.match(pending, /已有待确认升级卡：Aelira/);
  assert.match(pending, /升级边界：Torvald/);
  assert.doesNotMatch(pending, /升级边界：Aelira/);
});

test('progression: level helpers clamp bad input and cap at 20', () => {
  assert.equal(DnD.levelForXp(-5), 1);
  assert.equal(DnD.levelForXp(354999), 19);
  assert.equal(DnD.levelForXp(355000), 20);
  assert.equal(DnD.levelForXp(9999999), 20);
  assert.equal(DnD.xpForLevel(1), 0);
  assert.equal(DnD.xpForLevel(20), 355000);
  assert.equal(DnD.xpForLevel(99), 355000);
  assert.equal(DnD.nextLevelXp(0), 300);
  assert.equal(DnD.nextLevelXp(21), null);
  assert.equal(DnD.canLevelUp(null), false);
  assert.equal(DnD.canLevelUp({ level: 1, xp: 299 }), false);
  assert.equal(DnD.canLevelUp({ level: 1, xp: 300 }), true);
  assert.equal(DnD.canLevelUp({ level: 19, xp: 355000 }), true);
  assert.equal(DnD.canLevelUp({ level: 20, xp: 9999999 }), false);
});

test('progression: entries normalize features, spells, ASI, subclass and choices', () => {
  const entry = DnD.normalizeProgressionEntry({
    hp: '9',
    features: ['Action Surge', 'Action Surge', 7],
    spells: {
      cantrips: ['Light', 'Light'],
      known: ['Shield'],
      slots: { 1: 3, 10: 4, zero: 2, 0: 5, 2: 0 }
    },
    asi: { str: 2, dex: 0, luck: 5 },
    subclass: ' Champion ',
    choices: [
      { id: 'subclass', label: 'Choose', options: ['Champion', 'Battle Master', 'Champion'], default: 'Rogue' },
      { id: 'subclass', label: 'Duplicate', options: ['A', 'B'], default: 'A' },
      { id: 'bad', label: 'Bad', options: ['Only'], default: 'Only' }
    ]
  }, 3);
  assert.equal(entry.hp, 9);
  assert.deepEqual(Array.from(entry.features), ['Action Surge', '7']);
  assert.deepEqual(JSON.parse(JSON.stringify(entry.spells)), { cantrips: ['Light'], known: ['Shield'], slots: { '1': 3 } });
  assert.deepEqual(JSON.parse(JSON.stringify(entry.asi)), { str: 2 });
  assert.equal(entry.subclass, 'Champion');
  assert.equal(entry.choices.length, 1);
  assert.equal(entry.choices[0].id, 'subclass');
  assert.deepEqual(Array.from(entry.choices[0].options), ['Champion', 'Battle Master']);
  assert.equal(entry.choices[0].default, 'Champion');
});

test('progression: invalid entries are dropped and omitted hp stays omitted', () => {
  assert.equal(DnD.normalizeProgressionEntry({ hp: 5 }, 1), null);
  assert.equal(DnD.normalizeProgressionEntry({ hp: 5 }, 21), null);
  assert.equal(DnD.normalizeProgressionEntry('bad', 2), null);
  const entry = DnD.normalizeProgressionEntry({ features: ['Second Wind'] }, 2);
  assert.equal(Object.hasOwn(entry, 'hp'), false);
  assert.equal(entry.asi, null);
  assert.equal(Object.keys(DnD.normalizeProgression({ 2: 'bad', 3: null })).length, 0);
  assert.equal(Object.keys(DnD.normalizeProgression('bad')).length, 0);
});

test('progression: characters keep a normalized route and resolve hit dice', () => {
  const fresh = DnD.newCharacter('hero', {
    class: 'Fighter',
    level: 1,
    progression: {
      2: { hp: 7, features: ['Action Surge'] },
      21: { hp: 9 },
      bad: {}
    }
  });
  assert.equal(fresh.progression['2'].hp, 7);
  assert.equal(fresh.progression['21'], undefined);
  assert.equal(fresh.progression.bad, undefined);
  assert.equal(DnD.progressionEntryFor(fresh, 2).features[0], 'Action Surge');
  assert.equal(DnD.progressionEntryFor(fresh, 3), null);
  assert.equal(DnD.progressionEntryFor(fresh, 21), null);
  assert.equal(DnD.characterHitDie(fresh), 10);

  const repaired = DnD.normalizeCharacter({ name: 'Old Wizard', class: 'Wizard', progression: { 2: 'bad' } });
  assert.equal(Object.keys(repaired.progression).length, 0);
  assert.equal(DnD.characterHitDie(repaired), 6);
  assert.equal(DnD.characterHitDie({ class: 'homebrew' }), 8);
  assert.equal(DnD.characterHitDie(null), 8);
});
