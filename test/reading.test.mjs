import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './helpers/core-harness.mjs';

const { DnD } = loadCore();

const CONTENT = {
  files: {
    'players/PLAYER-RULES.md': '# Player Rules\n只输出 SAY/DO/INTENT。',
    'dm/adventure.md': '# Adventure\nADVENTURE_TEXT',
    'dm/screen.md': '# DM Screen\nSCREEN_TEXT',
    'dm/orlane-secrets.md': '# Secrets\nSECRET_TRUTH_DO_NOT_LEAK',
    'rules/01-core.md': '# Core\nCORE_RULES',
    'players/memory/kael.md': '# Memory\nKAEL_KNOWS_THIS',
    'players/memory/other.md': '# Memory\nOTHER_PLAYER_MEMORY'
  }
};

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

function addBookItem(game, characterId, overrides = {}) {
  const book = DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 100, ...overrides });
  if (!game.state.books.some((entry) => entry.id === book.id)) game.state.books.push(book);
  const res = DnD.executeTool(game, 'inventory', { action: 'add', character_id: characterId, book_id: book.id }, { content: CONTENT });
  assert.equal(res.ok, true);
  return { book, item: game.characters[characterId].inventory.find((entry) => entry.bookId === book.id) };
}

function startBook(game, args) {
  return DnD.executeTool(game, 'book', { action: 'start', book_id: 'b1', ...args }, { content: CONTENT });
}

function aiGame() {
  const game = threadGame();
  game.players.kael = { controller: 'ai', enabled: true, api: null };
  return game;
}

test('books: normalize a work with defaults and mechanics', () => {
  const book = DnD.normalizeBook({
    title: 'Spellbook',
    language: 'Elvish',
    minutes: 240,
    check: { ability: 'int', dc: 13, timing: 'start', fail: { waste_minutes: 60 } },
    save: { ability: 'wis', dc: 15, on_fail: { conditions: ['cursed'] } },
    on_complete: { spells: ['Detect Magic'], abilities: { int: 1 } },
    discoveries: [{ id: 'map', label: 'Map', kind: 'confirmed', prompt: 'Describe' }],
    repeatable: true
  }, 0);
  assert.equal(book.id, 'spellbook');
  assert.equal(book.minutes, 240);
  assert.equal(book.check.scope, 'group');
  assert.equal(book.check.fail.wasteMinutes, 60);
  assert.equal(book.save.onFail.conditions[0], 'cursed');
  assert.equal(book.onComplete.spells[0], 'Detect Magic');
  assert.equal(book.discoveries[0].text, '');
  assert.equal(book.repeatable, true);
  assert.equal(DnD.formatReadingMinutes(240), '4 小时');
  assert.equal(DnD.formatReadingMinutes(270), '4 小时 30 分钟');
  assert.equal(DnD.normalizeLanguageKey('通用语'), 'common');
  assert.equal(DnD.characterKnowsLanguage({ proficiency: { languages: ['通用语'] } }, 'Common'), true);
});

test('books: normalizeBooks dedupes ids and caps the catalog', () => {
  const list = DnD.normalizeBooks(Array.from({ length: 205 }, (_, i) => ({
    id: 'same',
    title: `Book ${i}`,
    minutes: 10
  })));
  assert.equal(list.length, 200);
  assert.equal(list[0].id, 'same');
  assert.equal(list[1].id, 'same-2');
  assert.equal(list[2].id, 'same-3');
});

test('books: campaign state owns a normalized global book list', () => {
  const state = DnD.ensureCampaign({ books: [{ title: 'Tome', minutes: 0 }] });
  assert.equal(state.books.length, 1);
  assert.equal(state.books[0].id, 'tome');
  assert.equal(state.books[0].minutes, 1);
});

test('books: set_state cannot bypass the book tool', () => {
  const game = sampleGame();
  const res = DnD.executeTool(game, 'set_state', { path: 'books.0.title', value: 'Hacked' }, {});
  assert.equal(res.ok, false);
  assert.match(res.result, /book/i);
});

test('readings: normalize and prune records', () => {
  const game = threadGame();
  game.state.books = [DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 100 })];
  const readings = DnD.normalizeReadings({
    kael: { b1: { progressMinutes: 140, results: ['x'], attempts: 2 } },
    ghost: { b1: { progressMinutes: 10 } }
  }, game.characters, game.state.books);
  assert.equal(readings.kael.b1.progressMinutes, 100);
  assert.equal(readings.kael.b1.results.join(','), 'x');
  assert.equal(readings.ghost, undefined);
  assert.equal(DnD.readingRecordFor({ ...game, readings }, 'kael', 'b1').progressMinutes, 100);
  assert.equal(DnD.readingRecordFor({ ...game, readings }, 'mira', 'b1'), null);
});

test('inventory: bookId survives normalization and add/update', () => {
  const game = threadGame();
  game.state.books = [DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 60, description: 'Old.' })];
  let res = DnD.executeTool(game, 'inventory', { action: 'add', character_id: 'kael', book_id: 'b1' }, { content: CONTENT });
  assert.equal(res.ok, true);
  const item = game.characters.kael.inventory.find((entry) => entry.bookId === 'b1');
  assert.equal(item.name, 'Tome');
  assert.equal(item.description, 'Old.');
  assert.ok(item.tags.includes('书籍'));
  res = DnD.executeTool(game, 'inventory', { action: 'update', character_id: 'kael', item_id: item.id, book_id: '' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(item.bookId, '');
});

test('book tool: define, list, status and meta guard', () => {
  const game = threadGame();
  let res = DnD.executeTool(game, 'book', {
    action: 'define',
    book_id: 'b1',
    book: { title: 'Tome', minutes: 60, description: 'Old.', possible_effects: 'Maybe.' }
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.books.length, 1);
  assert.equal(game.state.books[0].possibleEffects, 'Maybe.');

  res = DnD.executeTool(game, 'book', { action: 'define', book_id: 'b1', book: { title: 'Tome II', minutes: 90 } }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.state.books[0].title, 'Tome II');

  DnD.executeTool(game, 'inventory', { action: 'add', character_id: 'kael', book_id: 'b1' }, { content: CONTENT });
  game.readings = { kael: { b1: { progressMinutes: 30 } } };
  res = DnD.executeTool(game, 'book', { action: 'list' }, { content: CONTENT });
  assert.match(res.result, /Tome II/);
  res = DnD.executeTool(game, 'book', { action: 'status', book_id: 'b1' }, { content: CONTENT });
  assert.match(res.result, /30/);

  assert.equal(DnD.metaBlockedTool('book', { action: 'list' }), '');
  assert.equal(DnD.metaBlockedTool('book', { action: 'define' }), 'book define');
  assert.ok(DnD.DM_TOOLS.some((tool) => tool.function.name === 'book'));
  assert.match(DnD.textToolCatalog(), /book/);
});

test('book start: item source creates reading waits', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', { minutes: 100 });
  const res = startBook(game, {
    character_ids: ['kael'], source: 'item', item_id: item.id,
    session_minutes: 30, progress_mode: 'shared'
  });
  assert.equal(res.ok, true);
  const wait = game.waits.kael;
  assert.equal(wait.reading.bookId, 'b1');
  assert.equal(wait.reading.baseProgress, 0);
  assert.equal(wait.reading.progressMode, 'shared');
  assert.equal(wait.until.minute, 630);
});

test('book start: language gate requires a reader or translator', () => {
  const game = threadGame();
  game.characters.kael.proficiency.languages = ['Common'];
  const { item } = addBookItem(game, 'kael', { language: 'Elvish' });
  let res = startBook(game, { character_ids: ['kael'], source: 'item', item_id: item.id });
  assert.equal(res.ok, false);
  assert.match(res.result, /no reader or translator/i);
  game.characters.mira.proficiency.languages = ['Elvish'];
  res = startBook(game, { character_ids: ['kael', 'mira'], source: 'item', item_id: item.id });
  assert.equal(res.ok, true);
  assert.ok(game.waits.kael && game.waits.mira);
});

test('book start: a character translator enables reading without gaining progress', () => {
  const game = threadGame();
  game.characters.kael.proficiency.languages = ['Common'];
  game.characters.mira.proficiency.languages = ['Elvish'];
  const { item } = addBookItem(game, 'kael', { language: 'Elvish' });
  const res = startBook(game, {
    character_ids: ['kael'], source: 'item', item_id: item.id, translator_id: 'mira'
  });
  assert.equal(res.ok, true);
  assert.ok(game.waits.kael);
  assert.equal(game.waits.mira, undefined);
  assert.equal(game.waits.kael.reading.translatorId, 'mira');
});

test('book start: group check failure wastes time without progress', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', {
    minutes: 100,
    check: { ability: 'int', dc: 15, timing: 'start', scope: 'group', fail: { waste_minutes: 60 } }
  });
  const res = startBook(game, {
    character_ids: ['kael'], source: 'item', item_id: item.id, check_result: 'failure'
  });
  assert.equal(res.ok, true);
  assert.equal(game.waits.kael.reading.failed, true);
  assert.equal(game.waits.kael.until.minute, 660);
  assert.equal(DnD.readingRecordFor(game, 'kael', 'b1').progressMinutes, 0);
  assert.equal(DnD.readingRecordFor(game, 'kael', 'b1').failures, 1);
});

test('book start: each check can split failed and successful readers', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', {
    minutes: 100,
    check: { ability: 'int', dc: 15, timing: 'start', scope: 'each', fail: { waste_minutes: 60 } }
  });
  const res = startBook(game, {
    character_ids: ['kael', 'mira'], source: 'item', item_id: item.id,
    overrides: { check_results: { kael: 'success', mira: 'failure' } }
  });
  assert.equal(res.ok, true);
  assert.equal(game.waits.kael.reading.failed, false);
  assert.equal(game.waits.kael.reading.participants.join(','), 'kael');
  assert.equal(game.waits.mira.reading.failed, true);
  assert.equal(game.waits.mira.until.minute, 660);
});

test('book start: shared and own modes compute different waits', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  game.state.books = [DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 100 })];
  DnD.executeTool(game, 'inventory', { action: 'add', character_id: 'kael', book_id: 'b1' }, { content: CONTENT });
  game.readings = {
    kael: { b1: { progressMinutes: 40 } },
    mira: { b1: { progressMinutes: 20 } }
  };
  let res = startBook(game, {
    character_ids: ['kael', 'mira'], source: 'item', item_id: game.characters.kael.inventory[0].id,
    session_minutes: 10
  });
  assert.equal(res.ok, true);
  assert.equal(game.waits.kael.reading.progressMode, 'shared');
  assert.equal(game.waits.kael.reading.groupBaseProgress, 20);
  assert.equal(game.waits.kael.until.minute, 610);
  assert.equal(game.waits.mira.until.minute, 610);

  DnD.executeTool(game, 'thread', { action: 'wake', thread_id: main.id, character_ids: ['kael', 'mira'] }, { content: CONTENT });
  res = startBook(game, {
    character_ids: ['kael', 'mira'], source: 'item', item_id: game.characters.kael.inventory[0].id,
    progress_mode: 'own'
  });
  assert.equal(res.ok, true);
  assert.equal(game.waits.kael.until.minute, 660);
  assert.equal(game.waits.mira.until.minute, 680);
});

test('book start: main-line sessions are capped under 24 hours', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', { minutes: 5000 });
  const res = startBook(game, { character_ids: ['kael'], source: 'item', item_id: item.id });
  assert.equal(res.ok, true);
  assert.equal(DnD.diffWorldClock({ day: 1, minute: 600 }, game.waits.kael.until), 1439);
  assert.match(res.result, /剩余/);
});

test('reading: shared progress uses lowest base and max', () => {
  const game = aiGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  game.state.books = [DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 100 })];
  DnD.executeTool(game, 'inventory', { action: 'add', character_id: 'kael', book_id: 'b1' }, { content: CONTENT });
  game.readings = { kael: { b1: { progressMinutes: 40 } }, mira: { b1: { progressMinutes: 20 } } };
  startBook(game, { character_ids: ['kael', 'mira'], source: 'item', item_id: game.characters.kael.inventory[0].id, session_minutes: 10, progress_mode: 'shared' });
  main.clock = at(1, 610);
  DnD.wakeDueWaits(game, main);
  assert.equal(DnD.readingRecordFor(game, 'kael', 'b1').progressMinutes, 40);
  assert.equal(DnD.readingRecordFor(game, 'mira', 'b1').progressMinutes, 30);
  startBook(game, { character_ids: ['kael', 'mira'], source: 'item', item_id: game.characters.kael.inventory[0].id, session_minutes: 10, progress_mode: 'shared' });
  main.clock = at(1, 620);
  DnD.wakeDueWaits(game, main);
  assert.equal(DnD.readingRecordFor(game, 'kael', 'b1').progressMinutes, 40);
  assert.equal(DnD.readingRecordFor(game, 'mira', 'b1').progressMinutes, 40);
});

test('reading: own mode advances each reader independently', () => {
  const game = aiGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  game.state.books = [DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 100 })];
  DnD.executeTool(game, 'inventory', { action: 'add', character_id: 'kael', book_id: 'b1' }, { content: CONTENT });
  game.readings = { kael: { b1: { progressMinutes: 40 } }, mira: { b1: { progressMinutes: 20 } } };
  startBook(game, { character_ids: ['kael', 'mira'], source: 'item', item_id: game.characters.kael.inventory[0].id, progress_mode: 'own' });
  main.clock = at(1, 660);
  DnD.wakeDueWaits(game, main);
  assert.equal(DnD.readingRecordFor(game, 'kael', 'b1').progressMinutes, 100);
  assert.equal(DnD.readingRecordFor(game, 'mira', 'b1').progressMinutes, 20);
  main.clock = at(1, 680);
  DnD.wakeDueWaits(game, main);
  assert.equal(DnD.readingRecordFor(game, 'mira', 'b1').progressMinutes, 100);
});

test('reading: completion applies fixed effects once', () => {
  const game = aiGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', {
    minutes: 10,
    repeatable: true,
    on_complete: { spells: ['Detect Magic'], features: ['Reader'], abilities: { int: 1 }, xp: 100, conditions: ['blessed'], tags: ['读完了'] }
  });
  startBook(game, { character_ids: ['kael'], source: 'item', item_id: item.id, session_minutes: 10 });
  main.clock = at(1, 610);
  DnD.wakeDueWaits(game, main);
  const ch = game.characters.kael;
  const record = DnD.readingRecordFor(game, 'kael', 'b1');
  assert.ok(ch.spells.known.includes('Detect Magic'));
  assert.ok(ch.features.includes('Reader'));
  assert.equal(ch.abilities.int, 11);
  assert.equal(ch.xp, 100);
  assert.ok(ch.combat.conditions.includes('blessed'));
  assert.ok(record.results.includes('读完了'));
  startBook(game, { character_ids: ['kael'], source: 'item', item_id: item.id });
  main.clock = at(1, 620);
  DnD.wakeDueWaits(game, main);
  assert.equal(DnD.readingRecordFor(game, 'kael', 'b1').completionCount, 2);
  assert.equal(ch.spells.known.filter((s) => s === 'Detect Magic').length, 1);
});

test('reading: curse save failure and success apply per character', () => {
  const game = aiGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', {
    minutes: 10,
    save: { ability: 'wis', dc: 20, on_fail: { conditions: ['cursed'], tags: ['被诅咒'] }, on_success: { tags: ['抵抗了诅咒'] } }
  });
  startBook(game, {
    character_ids: ['kael', 'mira'], source: 'item', item_id: item.id, session_minutes: 10,
    overrides: { save_results: { kael: 'failure', mira: 'success' } }
  });
  main.clock = at(1, 610);
  DnD.wakeDueWaits(game, main);
  assert.ok(game.characters.kael.combat.conditions.includes('cursed'));
  assert.ok(DnD.readingRecordFor(game, 'kael', 'b1').results.includes('被诅咒'));
  assert.equal(game.characters.mira.combat.conditions.includes('cursed'), false);
  assert.ok(DnD.readingRecordFor(game, 'mira', 'b1').results.includes('抵抗了诅咒'));
});

test('reading: completion check failure resets progress and withholds effects', () => {
  const game = aiGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', {
    minutes: 10,
    check: { ability: 'int', dc: 20, timing: 'completion', fail: { progress_minutes: 0, result: '没读懂' } },
    on_complete: { spells: ['Detect Magic'] }
  });
  startBook(game, {
    character_ids: ['kael'], source: 'item', item_id: item.id, session_minutes: 10,
    overrides: { check_results: { kael: 'failure' } }
  });
  main.clock = at(1, 610);
  DnD.wakeDueWaits(game, main);
  assert.equal(DnD.readingRecordFor(game, 'kael', 'b1').progressMinutes, 0);
  assert.ok(DnD.readingRecordFor(game, 'kael', 'b1').results.includes('没读懂'));
  assert.equal(game.characters.kael.spells.known.includes('Detect Magic'), false);
});

test('reading: completed readers do not become the shared baseline', () => {
  const game = aiGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', { minutes: 100, repeatable: true });
  game.readings = {
    kael: { b1: { progressMinutes: 100, completedAt: '2026-11-19T00:00:00.000Z', completionCount: 1, effectsApplied: true } },
    mira: { b1: { progressMinutes: 20 } }
  };
  const res = startBook(game, {
    character_ids: ['kael', 'mira'], source: 'item', item_id: item.id
  });
  assert.equal(res.ok, true);
  assert.equal(game.waits.kael.reading.reRead, true);
  assert.equal(game.waits.kael.reading.groupBaseProgress, 20);
  main.clock = at(1, 680);
  DnD.wakeDueWaits(game, main);
  assert.equal(DnD.readingRecordFor(game, 'kael', 'b1').completionCount, 2);
  assert.equal(DnD.readingRecordFor(game, 'mira', 'b1').progressMinutes, 100);
});

test('reading: thread wake and wait overwrite settle progress', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', { minutes: 100 });
  startBook(game, { character_ids: ['kael'], source: 'item', item_id: item.id, session_minutes: 30 });
  main.clock = at(1, 605);
  DnD.executeTool(game, 'thread', { action: 'wake', thread_id: main.id, character_ids: ['kael'] }, { content: CONTENT });
  assert.equal(game.waits.kael, undefined);
  assert.equal(DnD.readingRecordFor(game, 'kael', 'b1').progressMinutes, 5);
  startBook(game, { character_ids: ['kael'], source: 'item', item_id: item.id, session_minutes: 30 });
  main.clock = at(1, 610);
  DnD.executeTool(game, 'thread', { action: 'wait', character_ids: ['kael'], activity: '改去休息', to_day: 1, to_minute: 700 }, { content: CONTENT });
  assert.equal(DnD.readingRecordFor(game, 'kael', 'b1').progressMinutes, 10);
});

test('reading: discoveries are book-level and DM-filled', () => {
  const game = aiGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', {
    minutes: 10,
    discoveries: [{ id: 'map', label: '夹页地图', kind: 'confirmed', prompt: '描述地图内容', text: '' }]
  });
  startBook(game, { character_ids: ['kael'], source: 'item', item_id: item.id, session_minutes: 10 });
  main.clock = at(1, 610);
  DnD.wakeDueWaits(game, main);
  const book = game.state.books[0];
  assert.equal(book.discoveries[0].text, '');
  let res = DnD.executeTool(game, 'book', {
    action: 'resolve', book_id: 'b1', discovery_id: 'map', discovery_text: '北门 → 钟楼。', discovery_kind: 'confirmed'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(book.discoveries[0].text, '北门 → 钟楼。');
  assert.ok(DnD.readingRecordFor(game, 'kael', 'b1').results.includes('揭示：夹页地图'));
  assert.equal(DnD.readingRecordFor(game, 'mira', 'b1'), null);
});

test('reading: chat event witnesses only participants', () => {
  const game = aiGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', { minutes: 10 });
  startBook(game, { character_ids: ['kael'], source: 'item', item_id: item.id, session_minutes: 10 });
  main.clock = at(1, 610);
  DnD.wakeDueWaits(game, main);
  const event = game.chat.filter((m) => m.role === 'reading').at(-1);
  assert.ok(event);
  assert.equal(event.witnesses.join(','), 'kael');
  assert.match(event.text, /Tome/);
  assert.doesNotMatch(event.text, /prompt/i);
  const history = DnD.buildDMHistory(game, {}, { threadId: main.id });
  assert.ok(history.some((m) => /\[阅读\]/.test(m.content)));
});

test('reading: transfer interrupts the whole session and saves elapsed progress', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', { minutes: 100 });
  startBook(game, { character_ids: ['kael', 'mira'], source: 'item', item_id: item.id, session_minutes: 30 });
  main.clock = at(1, 610);
  const res = DnD.executeTool(game, 'inventory', {
    action: 'transfer', character_id: 'kael', item_id: item.id, to_character_id: 'mira'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.waits.kael, undefined);
  assert.equal(game.waits.mira, undefined);
  assert.equal(DnD.readingRecordFor(game, 'kael', 'b1').progressMinutes, 10);
  assert.equal(DnD.readingRecordFor(game, 'mira', 'b1').progressMinutes, 10);
});

test('reading: clearing bookId or removing the item interrupts', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', { minutes: 100 });
  startBook(game, { character_ids: ['kael'], source: 'item', item_id: item.id, session_minutes: 30 });
  DnD.executeTool(game, 'inventory', { action: 'update', character_id: 'kael', item_id: item.id, book_id: '' }, { content: CONTENT });
  assert.equal(game.waits.kael, undefined);

  DnD.executeTool(game, 'inventory', { action: 'update', character_id: 'kael', item_id: item.id, book_id: 'b1' }, { content: CONTENT });
  startBook(game, { character_ids: ['kael'], source: 'item', item_id: item.id, session_minutes: 30 });
  DnD.executeTool(game, 'inventory', { action: 'remove', character_id: 'kael', item_id: item.id }, { content: CONTENT });
  assert.equal(game.waits.kael, undefined);
});

test('reading: set_scene interrupts library/npc sources but not item sources', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  game.state.books = [DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 100 })];
  let res = DnD.executeTool(game, 'book', {
    action: 'start', book_id: 'b1', character_ids: ['kael'], source: 'library', location: 'Library', session_minutes: 30
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'set_scene', { location: 'Market' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.waits.kael, undefined);

  DnD.executeTool(game, 'inventory', { action: 'add', character_id: 'kael', book_id: 'b1' }, { content: CONTENT });
  const item = game.characters.kael.inventory.find((entry) => entry.bookId === 'b1');
  res = DnD.executeTool(game, 'book', {
    action: 'start', book_id: 'b1', character_ids: ['kael'], source: 'item', item_id: item.id, session_minutes: 30
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  DnD.executeTool(game, 'set_scene', { location: 'Inn' }, { content: CONTENT });
  assert.ok(game.waits.kael);
});

test('reading: moving the holder interrupts all participants', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', { minutes: 100 });
  startBook(game, { character_ids: ['kael', 'mira'], source: 'item', item_id: item.id, session_minutes: 30 });
  DnD.executeTool(game, 'thread', { action: 'split', name: 'Alley', character_ids: ['kael'], location: 'Alley' }, { content: CONTENT });
  assert.equal(game.waits.kael, undefined);
  assert.equal(game.waits.mira, undefined);
});

test('reading: npc leaving interrupts a session using that npc', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  game.state.books = [DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 100, language: 'Elvish' })];
  DnD.executeTool(game, 'npc', { action: 'add', id: 'librarian', name: 'Librarian', attitude: 'neutral', in_scene: true }, { content: CONTENT });
  game.state.npcs[0].threadId = main.id;
  game.characters.kael.proficiency.languages = ['Common'];
  let res = DnD.executeTool(game, 'book', {
    action: 'start', book_id: 'b1', character_ids: ['kael'], source: 'library', location: 'Library',
    translator_name: 'Librarian', translator_npc_id: 'librarian', session_minutes: 30
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  res = DnD.executeTool(game, 'npc', { action: 'set', id: 'librarian', in_scene: false }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(game.waits.kael, undefined);
});

test('prompts: player packet shows only own reading and never discovery prompts', () => {
  const game = threadGame();
  game.state.books = [DnD.normalizeBook({
    id: 'b1', title: 'Tome', minutes: 100, language: 'Elvish',
    discoveries: [{ id: 'map', label: 'Map', kind: 'confirmed', prompt: 'SECRET_DM_PROMPT', text: '北门。' }]
  })];
  DnD.executeTool(game, 'inventory', { action: 'add', character_id: 'kael', book_id: 'b1' }, { content: CONTENT });
  game.readings = {
    kael: { b1: { progressMinutes: 40, results: ['已读完'] } },
    mira: { b1: { progressMinutes: 20, results: ['MIRA_ONLY'] } }
  };
  const packet = DnD.characterPacket(game.characters.kael, { game, characterId: 'kael' });
  assert.match(packet, /## Reading/);
  assert.match(packet, /Tome/);
  assert.match(packet, /40/);
  assert.doesNotMatch(packet, /MIRA_ONLY/);
  assert.doesNotMatch(packet, /SECRET_DM_PROMPT/);
  const playerPrompt = DnD.buildPlayerSystemPrompt({ game, char: game.characters.kael, characterId: 'kael', content: CONTENT });
  assert.match(playerPrompt, /## Reading/);
  assert.doesNotMatch(playerPrompt, /MIRA_ONLY/);
  assert.doesNotMatch(playerPrompt, /SECRET_DM_PROMPT/);
});

test('prompts: DM prompt includes current-line books and blocks meta mutations', () => {
  const game = threadGame();
  game.state.books = [DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 100, discoveries: [{ id: 'map', label: 'Map', prompt: 'SECRET_DM_PROMPT' }] })];
  DnD.executeTool(game, 'inventory', { action: 'add', character_id: 'kael', book_id: 'b1' }, { content: CONTENT });
  game.readings = { kael: { b1: { progressMinutes: 100, completedAt: '2026-11-19T00:00:00.000Z' } } };
  const prompt = DnD.buildDMSystemPrompt({ game, content: CONTENT, settings: {} });
  assert.match(prompt, /# 书籍与阅读/);
  assert.match(prompt, /Tome/);
  assert.match(prompt, /SECRET_DM_PROMPT/);
  assert.match(DnD.DM_PROTOCOL, /book start/);
  assert.match(DnD.DM_PROTOCOL, /语言/);
  assert.match(DnD.DM_PROTOCOL, /进度/);
  assert.equal(DnD.metaBlockedTool('book', { action: 'start' }), 'book start');
  assert.equal(DnD.metaBlockedTool('book', { action: 'status' }), '');
});

test('reading: backup and export round-trips keep books and readings', () => {
  const game = threadGame();
  game.state.books = [DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 60 })];
  game.readings = { kael: { b1: { progressMinutes: 20, results: ['x'] } } };
  DnD.backupGame(game, 'reading');
  game.readings = {};
  DnD.restoreBackup(game, game.backups[0].id);
  assert.equal(game.readings.kael.b1.progressMinutes, 20);

  const saved = DnD.exportSave(game);
  const loaded = DnD.importSave(saved);
  assert.equal(loaded.state.books[0].title, 'Tome');
  assert.equal(loaded.readings.kael.b1.progressMinutes, 20);

  const old = DnD.importSave({ state: DnD.createCampaign({ name: 'Old' }), characters: {} });
  assert.equal(old.state.books.length, 0);
  assert.equal(Object.keys(old.readings).length, 0);
});

test('reading: resolved discoveries stay hidden until completion', () => {
  const game = aiGame();
  addBookItem(game, 'kael', {
    minutes: 100,
    discoveries: [{ id: 'map', label: 'Map', kind: 'confirmed', prompt: 'SECRET_PROMPT', text: 'SECRET_RESOLVED_TEXT' }]
  });
  game.readings = { kael: { b1: { progressMinutes: 1 } } };
  const partial = DnD.characterPacket(game.characters.kael, { game, characterId: 'kael' });
  assert.doesNotMatch(partial, /SECRET_RESOLVED_TEXT/);
  game.readings.kael.b1.completedAt = '2026-11-19T00:00:00.000Z';
  const completed = DnD.characterPacket(game.characters.kael, { game, characterId: 'kael' });
  assert.match(completed, /SECRET_RESOLVED_TEXT/);
});

test('character form: mergeInventoryMeta preserves bookId and icon', () => {
  const merged = DnD.mergeInventoryMeta(
    [{ name: 'Tome', tags: [], description: '' }],
    [{ name: 'Tome', id: 'item-1', icon: '📖', bookId: 'b1', slot: '', equipped: false, updates: [] }]
  );
  assert.equal(merged[0].bookId, 'b1');
  assert.equal(merged[0].icon, '📖');
});

test('reading: group completion check shares one session result', () => {
  const game = aiGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', {
    minutes: 10,
    check: { ability: 'int', dc: 40, timing: 'completion', scope: 'group', fail: { progress_minutes: 0, result: '没读懂' } }
  });
  startBook(game, { character_ids: ['kael', 'mira'], source: 'item', item_id: item.id, session_minutes: 10 });
  game.waits.kael.reading.check.groupResult = { success: true, total: 20, dc: 40 };
  main.clock = at(1, 610);
  DnD.wakeDueWaits(game, main);
  assert.equal(DnD.readingRecordFor(game, 'kael', 'b1').progressMinutes, 10);
  assert.equal(DnD.readingRecordFor(game, 'mira', 'b1').progressMinutes, 10);
  assert.ok(game.chat.some((m) => m.role === 'reading' && m.meta?.kind === 'complete' && (m.witnesses || []).length === 2));
});

test('reading: resolve note requires a character target', () => {
  const game = aiGame();
  game.state.books = [DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 1, discoveries: [{ id: 'map', label: 'Map', prompt: 'P' }] })];
  game.readings = {
    kael: { b1: { progressMinutes: 1, completedAt: '2026-11-19T00:00:00.000Z' } },
    mira: { b1: { progressMinutes: 1, completedAt: '2026-11-19T00:00:00.000Z' } }
  };
  let res = DnD.executeTool(game, 'book', {
    action: 'resolve', book_id: 'b1', discovery_id: 'map', discovery_text: 'X', note: 'PRIVATE_NOTE'
  }, { content: CONTENT });
  assert.equal(res.ok, false);
  res = DnD.executeTool(game, 'book', {
    action: 'resolve', book_id: 'b1', discovery_id: 'map', discovery_text: 'X', note: 'PRIVATE_NOTE', character_id: 'kael'
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(DnD.readingRecordFor(game, 'kael', 'b1').notes, /PRIVATE_NOTE/);
  assert.doesNotMatch(DnD.readingRecordFor(game, 'mira', 'b1').notes, /PRIVATE_NOTE/);
});

test('book start: single-value check override applies to all readers', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', {
    minutes: 10,
    check: { ability: 'int', dc: 1, timing: 'start', scope: 'group', fail: { waste_minutes: 10 } }
  });
  const res = startBook(game, {
    character_ids: ['kael', 'mira'], source: 'item', item_id: item.id,
    overrides: { check_results: 'failure' }
  });
  assert.equal(res.ok, true);
  assert.equal(game.waits.kael.reading.failed, true);
  assert.equal(game.waits.mira.reading.failed, true);
});

test('book start: single-value save override applies at completion', () => {
  const game = aiGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', {
    minutes: 10,
    save: { ability: 'wis', dc: 1, on_fail: { conditions: ['cursed'], tags: ['被诅咒'] } }
  });
  startBook(game, {
    character_ids: ['kael'], source: 'item', item_id: item.id, session_minutes: 10,
    overrides: { save_results: 'failure' }
  });
  main.clock = at(1, 610);
  DnD.wakeDueWaits(game, main);
  assert.ok(game.characters.kael.combat.conditions.includes('cursed'));
});

test('book start: force requires a note and overrides write an audit log', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  game.characters.kael.combat.hp.current = 0;
  const { item } = addBookItem(game, 'kael', { minutes: 10, check: { ability: 'int', dc: 1, timing: 'start', scope: 'group' } });
  let res = startBook(game, { character_ids: ['kael'], source: 'item', item_id: item.id, force: true });
  assert.equal(res.ok, false);
  res = startBook(game, {
    character_ids: ['kael'], source: 'item', item_id: item.id, force: true,
    note: 'DM allowed it', overrides: { check_results: 'success', note: 'DM allowed it' }
  });
  assert.equal(res.ok, true);
  assert.ok(game.worldLog.some((entry) => entry.secret && (entry.tags || []).includes('reading')));
});

test('book status: shows audit fields and honors character_id', () => {
  const game = threadGame();
  game.state.books = [DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 60 })];
  game.readings = {
    kael: { b1: { progressMinutes: 20, completedAt: '2026-11-19T00:00:00.000Z', completionCount: 2, effectsApplied: true, attempts: 3, failures: 1, notes: 'KAEL_NOTE' } },
    mira: { b1: { progressMinutes: 5, notes: 'MIRA_NOTE' } }
  };
  const res = DnD.executeTool(game, 'book', { action: 'status', book_id: 'b1', character_id: 'kael' }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.match(res.result, /KAEL_NOTE/);
  assert.match(res.result, /完成 2|完成次数 2|完成：2/);
  assert.match(res.result, /尝试 3|尝试：3/);
  assert.doesNotMatch(res.result, /MIRA_NOTE/);
});

test('reading: failed completion and resolved discoveries emit reading events', () => {
  const game = aiGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', {
    minutes: 10,
    check: { ability: 'int', dc: 40, timing: 'completion', scope: 'group', fail: { progress_minutes: 0, result: '没读懂' } }
  });
  startBook(game, { character_ids: ['kael'], source: 'item', item_id: item.id, session_minutes: 10, check_result: 'failure' });
  main.clock = at(1, 610);
  DnD.wakeDueWaits(game, main);
  assert.ok(game.chat.some((m) => m.role === 'reading' && m.meta?.kind === 'failed' && (m.witnesses || []).includes('kael')));

  const second = aiGame();
  const secondMain = second.state.threads.find((thread) => thread.kind === 'main');
  secondMain.clock = at(1, 600);
  const book = DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 10, discoveries: [{ id: 'map', label: 'Map', prompt: 'P' }] });
  second.state.books = [book];
  second.readings = { kael: { b1: { progressMinutes: 10, completedAt: '2026-11-19T00:00:00.000Z' } } };
  const resolved = DnD.executeTool(second, 'book', {
    action: 'resolve', book_id: 'b1', discovery_id: 'map', discovery_text: 'X'
  }, { content: CONTENT });
  assert.equal(resolved.ok, true);
  assert.ok(second.chat.some((m) => m.role === 'reading' && m.meta?.kind === 'resolved' && (m.witnesses || []).includes('kael')));
});

test('reading: snapshots keep ability and secret after a book edit', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', {
    minutes: 10,
    check: { ability: 'int', dc: 10, timing: 'completion', scope: 'group', secret: true },
    save: { ability: 'wis', dc: 10, secret: true }
  });
  startBook(game, { character_ids: ['kael'], source: 'item', item_id: item.id, session_minutes: 10 });
  const book = game.state.books[0];
  book.check.ability = 'str';
  book.check.secret = false;
  book.save.ability = 'cha';
  book.save.secret = false;
  assert.equal(game.waits.kael.reading.check.ability, 'int');
  assert.equal(game.waits.kael.reading.check.secret, true);
  assert.equal(game.waits.kael.reading.save.ability, 'wis');
  assert.equal(game.waits.kael.reading.save.secret, true);
});

test('reading: moving to a later line settles at the source clock', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  const { item } = addBookItem(game, 'kael', { minutes: 100 });
  startBook(game, { character_ids: ['kael'], source: 'item', item_id: item.id, session_minutes: 30 });
  let res = DnD.executeTool(game, 'thread', { action: 'split', name: 'Side', character_ids: ['mira'], location: 'Side' }, { content: CONTENT });
  assert.equal(res.ok, true);
  const side = game.state.threads.find((thread) => thread.name === 'Side');
  side.clock = at(1, 780);
  main.clock = at(1, 610);
  res = DnD.executeTool(game, 'thread', { action: 'move', thread_id: side.id, character_ids: ['kael'] }, { content: CONTENT });
  assert.equal(res.ok, true);
  assert.equal(DnD.readingRecordFor(game, 'kael', 'b1').progressMinutes, 10);
});

test('reading: translator leaving and NPC delete interrupt the session', () => {
  const game = threadGame();
  const main = game.state.threads.find((thread) => thread.kind === 'main');
  main.clock = at(1, 600);
  game.characters.kael.proficiency.languages = ['Common'];
  game.characters.mira.proficiency.languages = ['Elvish'];
  game.state.books = [DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 100, language: 'Elvish' })];
  DnD.executeTool(game, 'inventory', { action: 'add', character_id: 'kael', book_id: 'b1' }, { content: CONTENT });
  const item = game.characters.kael.inventory.find((entry) => entry.bookId === 'b1');
  let res = DnD.executeTool(game, 'book', {
    action: 'start', book_id: 'b1', character_ids: ['kael'], source: 'item', item_id: item.id,
    translator_id: 'mira', session_minutes: 30
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  DnD.executeTool(game, 'thread', { action: 'split', name: 'Side', character_ids: ['mira'], location: 'Side' }, { content: CONTENT });
  assert.equal(game.waits.kael, undefined);

  const npcGame = threadGame();
  const npcMain = npcGame.state.threads.find((thread) => thread.kind === 'main');
  npcMain.clock = at(1, 600);
  npcGame.characters.kael.proficiency.languages = ['Common'];
  npcGame.state.books = [DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 100, language: 'Elvish' })];
  DnD.executeTool(npcGame, 'npc', { action: 'add', id: 'librarian', name: 'Librarian', in_scene: true }, { content: CONTENT });
  res = DnD.executeTool(npcGame, 'book', {
    action: 'start', book_id: 'b1', character_ids: ['kael'], source: 'library', location: 'Library',
    translator_name: 'Librarian', translator_npc_id: 'librarian', session_minutes: 30
  }, { content: CONTENT });
  assert.equal(res.ok, true);
  DnD.executeTool(npcGame, 'npc', { action: 'delete', id: 'librarian' }, { content: CONTENT });
  assert.equal(npcGame.waits.kael, undefined);
});

test('game: ensureGame keeps readings and defaults missing collections', () => {
  const game = threadGame();
  game.state.books = [DnD.normalizeBook({ id: 'b1', title: 'Tome', minutes: 60 })];
  game.readings = { kael: { b1: { progressMinutes: 10 } } };
  const loaded = DnD.ensureGame(game);
  assert.equal(loaded.readings.kael.b1.progressMinutes, 10);
  const old = DnD.ensureGame({ state: DnD.createCampaign({ name: 'Old' }), characters: game.characters });
  assert.equal(Object.keys(old.readings).length, 0);
  assert.equal(old.state.books.length, 0);
});
