/**
 * test/helpers/fixtures.mjs — shared campaign fixtures for core domain tests.
 *
 * Fixtures are built against the loaded bundle's `DnD` export, so each test
 * file calls `createFixtures(loadCore().DnD)` once and destructures the helpers
 * it needs. Content maps stay local to the test files that assert on them.
 */

export function createFixtures(DnD) {
  function sampleGame() {
    const ch = DnD.newCharacter('kael', {
      name: 'Kael',
      race: 'Human',
      class: 'Fighter',
      level: 1,
      abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
      ac: 18
    });
    return DnD.createGame({
      state: DnD.createCampaign({ name: 'Test Campaign', currentLocation: 'Stonebridge' }),
      characters: [ch],
      players: { kael: { controller: 'human', enabled: false, api: null } }
    });
  }

  function threadGame() {
    const game = sampleGame();
    const mira = DnD.newCharacter('mira', {
      name: 'Mira',
      race: 'Elf',
      class: 'Wizard',
      level: 1,
      abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 12, cha: 10 }
    });
    game.characters.mira = mira;
    game.players.mira = { controller: 'ai', enabled: true, api: null };
    game.state.party.push('mira');
    const main = game.state.threads.find((thread) => thread.kind === 'main');
    if (main && !main.present.includes('mira')) main.present.push('mira');
    return game;
  }

  function addAi(game, id, name, klass) {
    const ch = DnD.newCharacter(id, {
      name,
      race: 'Human',
      class: klass || 'Rogue',
      level: 1,
      abilities: { str: 10, dex: 14, con: 12, int: 12, wis: 10, cha: 13 }
    });
    game.characters[id] = ch;
    game.players[id] = { controller: 'ai', enabled: true, api: null };
    game.state.party.push(id);
    const main = game.state.threads.find((thread) => thread.kind === 'main');
    if (main && !main.present.includes(id)) main.present.push(id);
    return ch;
  }

  function at(day, minute) {
    return { day, minute };
  }

  return { sampleGame, threadGame, addAi, at };
}
