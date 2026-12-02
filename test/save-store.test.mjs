import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  MAX_SAVE_ITEM, MAX_SAVE_BODY, MAX_SAVE_FILES, MAX_SAVE_LIST,
  LibraryError, safeSavePath, parseSaveData, listSaves, readSave,
  writeSave, deleteSave, initSaves
} from '../tools/save-store.mjs';

const MB = 1024 * 1024;

function tempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-saves-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function bareGame(over = {}) {
  return {
    format: 'dnd-open-game',
    version: 1,
    id: 'g1',
    title: 'Game One',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    state: { day: 1, minute: 600, world: { day: 1, minute: 600 } },
    characters: { kael: { id: 'kael', name: 'Kael' } },
    backups: [],
    ...over
  };
}

function wrapper(game = bareGame()) {
  return {
    format: 'dnd-open-save',
    version: 1,
    exportedAt: '2026-01-03T00:00:00.000Z',
    app: { name: 'DnD Open Table', version: '0.31.0' },
    game
  };
}

const badPath = (err) => err instanceof LibraryError && err.status === 400;

test('save-store: constants match the design', () => {
  assert.equal(MAX_SAVE_ITEM, 32 * MB);
  assert.equal(MAX_SAVE_BODY, 32 * MB);
  assert.equal(MAX_SAVE_FILES, 200);
  assert.equal(MAX_SAVE_LIST, 256 * MB);
});

test('save-store: safeSavePath accepts nested json paths inside the root', (t) => {
  const root = tempRoot(t);
  assert.deepEqual(safeSavePath(root, 'g1.json'), {
    abs: path.join(root, 'g1.json'),
    rel: 'g1.json'
  });
  assert.deepEqual(safeSavePath(root, 'imports/reptile.json'), {
    abs: path.join(root, 'imports', 'reptile.json'),
    rel: 'imports/reptile.json'
  });
  assert.deepEqual(safeSavePath(root, 'a/b/c.json'), {
    abs: path.join(root, 'a', 'b', 'c.json'),
    rel: 'a/b/c.json'
  });
  // Relative output always uses forward slashes, even on Windows.
  assert.equal(safeSavePath(root, 'imports/x.json').rel.includes('\\'), false);
});

test('save-store: safeSavePath rejects escapes, backups, dotfiles and non-json', (t) => {
  const root = tempRoot(t);
  const rejected = [
    '', '.', '..', '../x.json', 'a/../x.json', '../../x.json',
    '/x.json', '\\x.json', 'C:/x.json', 'C:\\x.json',
    'a\\b.json', 'a//b.json', 'a/./b.json',
    'backups/x.json', 'backups/nested/x.json', 'BACKUPS/x.json', 'Backups/x.json',
    '.hidden.json', 'imports/.hidden.json', '.hidden/x.json',
    'notes.txt', 'x.JSON', 'x.json.tmp', 'x.tmp-1.json', 'x.json:stream',
    'con.json', 'imports/nul.json', 'x.json.', 'x.json ', 'a\u0000b.json',
    'a\nb.json', null, 42, undefined
  ];
  for (const rel of rejected) {
    assert.equal(safeSavePath(root, rel), null, `expected ${JSON.stringify(rel)} to be rejected`);
  }
});

test('save-store: parseSaveData unwraps wrappers and validates bare games', () => {
  const game = bareGame();
  assert.equal(parseSaveData(wrapper(game)), game);
  assert.equal(parseSaveData(game), game);
  assert.deepEqual(parseSaveData({ state: {}, characters: {} }), { state: {}, characters: {} });

  for (const bad of [
    null, undefined, [], 'game',
    {}, { state: {} }, { characters: {} },
    { format: 'dnd-open-save' },
    { format: 'dnd-open-save', game: null },
    { format: 'dnd-open-save', game: { state: {} } },
    { format: 'dnd-open-save', game: { state: {}, characters: [] } },
    { format: 'dnd-open-save', game: { state: [], characters: {} } }
  ]) {
    assert.equal(parseSaveData(bad), null, `expected ${JSON.stringify(bad)} to be rejected`);
  }
});

test('save-store: listSaves is empty and does not create the directory', async (t) => {
  const root = tempRoot(t);
  const missing = path.join(root, 'saves');
  assert.deepEqual(await listSaves(missing), {
    initialized: false, items: [], warnings: [], truncated: false
  });
  assert.equal(fs.existsSync(missing), false);

  fs.mkdirSync(missing);
  assert.deepEqual(await listSaves(missing), {
    initialized: false, items: [], warnings: [], truncated: false
  });
});

test('save-store: writeSave stores a wrapper and never creates the marker', async (t) => {
  const root = tempRoot(t);
  assert.deepEqual(await writeSave(root, 'g1.json', wrapper()), { path: 'g1.json' });

  const file = path.join(root, 'g1.json');
  assert.equal(fs.existsSync(file), true);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).format, 'dnd-open-save');
  assert.equal(fs.existsSync(path.join(root, '.initialized')), false);

  const listed = await listSaves(root);
  assert.equal(listed.initialized, false);
  assert.deepEqual(listed.items.map((item) => item.path), ['g1.json']);
  assert.deepEqual(listed.items[0].game, bareGame());
  assert.deepEqual(listed.warnings, []);
  assert.equal(listed.truncated, false);
});

test('save-store: initSaves creates the marker and is idempotent', async (t) => {
  const root = path.join(tempRoot(t), 'saves');
  assert.deepEqual(await initSaves(root), { ok: true });
  assert.equal(fs.existsSync(path.join(root, '.initialized')), true);
  assert.equal((await listSaves(root)).initialized, true);
  assert.deepEqual(await initSaves(root), { ok: true });
  assert.equal(fs.existsSync(path.join(root, '.initialized')), true);
});

test('save-store: wrapper and bare games list/read with relative paths', async (t) => {
  const root = tempRoot(t);
  await initSaves(root);
  await writeSave(root, 'g1.json', wrapper());
  await writeSave(root, 'imports/bare.json', bareGame({ id: 'g2', title: 'Bare' }));

  const listed = await listSaves(root);
  assert.equal(listed.initialized, true);
  assert.deepEqual(listed.items.map((item) => item.path).sort(), ['g1.json', 'imports/bare.json']);
  assert.deepEqual(listed.items.map((item) => item.game.id).sort(), ['g1', 'g2']);
  for (const item of listed.items) {
    assert.equal(path.isAbsolute(item.path), false);
    assert.equal(item.path.includes('\\'), false);
  }

  assert.deepEqual(await readSave(root, 'g1.json'), { path: 'g1.json', game: bareGame() });
  assert.deepEqual(await readSave(root, 'imports/bare.json'), {
    path: 'imports/bare.json',
    game: bareGame({ id: 'g2', title: 'Bare' })
  });
});

test('save-store: path is the identity, so one game id can live in two files', async (t) => {
  const root = tempRoot(t);
  await writeSave(root, 'g1.json', bareGame({ title: 'Original' }));
  await writeSave(root, 'imports/g1.json', bareGame({ title: 'Copy' }));

  const listed = await listSaves(root);
  assert.deepEqual(listed.items.map((item) => [item.path, item.game.title]), [
    ['g1.json', 'Original'],
    ['imports/g1.json', 'Copy']
  ]);
  assert.equal((await readSave(root, 'g1.json')).game.title, 'Original');
  assert.equal((await readSave(root, 'imports/g1.json')).game.title, 'Copy');
});

test('save-store: writeSave rejects unsafe paths and invalid payloads', async (t) => {
  const root = tempRoot(t);
  for (const rel of ['../x.json', 'backups/x.json', '.hidden.json', 'notes.txt', '/x.json']) {
    await assert.rejects(writeSave(root, rel, bareGame()), badPath);
  }
  for (const data of [null, [], {}, { format: 'dnd-open-save' }, { state: {} }]) {
    await assert.rejects(
      writeSave(root, 'bad.json', data),
      (err) => err instanceof LibraryError && err.status === 422
    );
  }
  assert.equal(fs.existsSync(path.join(root, 'bad.json')), false);
  assert.deepEqual(fs.readdirSync(root).filter((name) => name.includes('.tmp-')), []);
});

test('save-store: writeSave enforces the item limit and preserves the old file', async (t) => {
  const root = tempRoot(t);
  await writeSave(root, 'g1.json', bareGame());
  const before = fs.readFileSync(path.join(root, 'g1.json'), 'utf8');

  const big = bareGame({ title: 'x'.repeat(4096) });
  await assert.rejects(
    writeSave(root, 'g1.json', big, { maxItemBytes: 1024 }),
    (err) => err instanceof LibraryError && err.status === 413
  );
  assert.equal(fs.readFileSync(path.join(root, 'g1.json'), 'utf8'), before);
  assert.deepEqual(fs.readdirSync(root).filter((name) => name.includes('.tmp-')), []);
});

test('save-store: writeSave overwrites in place and leaves no temp files', async (t) => {
  const root = tempRoot(t);
  await writeSave(root, 'imports/g1.json', wrapper(bareGame({ title: 'One' })));
  await writeSave(root, 'imports/g1.json', wrapper(bareGame({ title: 'Two' })));

  const listed = await listSaves(root);
  assert.equal(listed.items.length, 1);
  assert.equal(listed.items[0].path, 'imports/g1.json');
  assert.equal(listed.items[0].game.title, 'Two');
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'imports', 'g1.json'), 'utf8')).game.title, 'Two');
  assert.deepEqual(fs.readdirSync(path.join(root, 'imports')).filter((name) => name.includes('.tmp-')), []);
});

test('save-store: listSaves skips broken entries and keeps warnings relative', async (t) => {
  const root = tempRoot(t);
  fs.mkdirSync(path.join(root, 'imports'), { recursive: true });
  fs.mkdirSync(path.join(root, 'backups'), { recursive: true });
  fs.writeFileSync(path.join(root, 'g1.json'), JSON.stringify(wrapper()));
  fs.writeFileSync(path.join(root, 'imports', 'bare.json'), JSON.stringify(bareGame({ id: 'g2' })));
  fs.writeFileSync(path.join(root, 'broken.json'), '{not json');
  fs.writeFileSync(path.join(root, 'shape.json'), JSON.stringify({ foo: 1 }));
  fs.writeFileSync(path.join(root, 'backups', 'old.json'), JSON.stringify(wrapper()));
  fs.writeFileSync(path.join(root, '.hidden.json'), JSON.stringify(wrapper()));
  fs.writeFileSync(path.join(root, 'notes.txt'), 'ignored');
  fs.writeFileSync(path.join(root, 'stale.tmp-1.json'), JSON.stringify(wrapper()));
  fs.writeFileSync(path.join(root, 'huge.json'), 'x'.repeat(4096));

  const result = await listSaves(root, { maxItemBytes: 2048 });
  assert.deepEqual(result.items.map((item) => item.path), ['g1.json', 'imports/bare.json']);
  assert.deepEqual(
    result.warnings.map((warning) => warning.path).sort(),
    ['broken.json', 'huge.json', 'shape.json']
  );
  for (const warning of result.warnings) {
    assert.equal(typeof warning.error, 'string');
    assert.notEqual(warning.error, '');
    assert.equal(path.isAbsolute(warning.path), false);
    assert.equal(warning.path.includes('\\'), false);
  }
  const rendered = JSON.stringify(result.warnings);
  assert.equal(rendered.includes(root), false);
  assert.equal(rendered.includes(root.replace(/\\/g, '\\\\')), false);
  assert.equal(result.truncated, false);
});

test('save-store: listSaves truncates at the file limit', async (t) => {
  const root = tempRoot(t);
  for (let i = 0; i < 4; i += 1) {
    fs.writeFileSync(path.join(root, `g${i}.json`), JSON.stringify(bareGame({ id: `g${i}` })));
  }
  const result = await listSaves(root, { maxFiles: 3 });
  assert.equal(result.items.length, 3);
  assert.equal(result.truncated, true);
  assert.deepEqual(result.items.map((item) => item.path), ['g0.json', 'g1.json', 'g2.json']);
});

test('save-store: listSaves truncates when the serialized list is too large', async (t) => {
  const root = tempRoot(t);
  fs.writeFileSync(path.join(root, 'a.json'), JSON.stringify(bareGame({ id: 'a' })));
  fs.writeFileSync(path.join(root, 'b.json'), JSON.stringify(bareGame({ id: 'b' })));

  const full = await listSaves(root);
  const oneSize = Buffer.byteLength(JSON.stringify(full.items[0]), 'utf8');
  const result = await listSaves(root, { maxListBytes: oneSize + 2 });
  assert.equal(result.items.length, 1);
  assert.equal(result.truncated, true);
  assert.ok(result.warnings.some((warning) => /list|limit|large/i.test(warning.error)));
});

test('save-store: readSave returns null for a missing file and errors for bad ones', async (t) => {
  const root = tempRoot(t);
  assert.equal(await readSave(root, 'missing.json'), null);

  fs.writeFileSync(path.join(root, 'broken.json'), '{not json');
  await assert.rejects(
    readSave(root, 'broken.json'),
    (err) => err instanceof LibraryError && err.status === 422
  );

  fs.writeFileSync(path.join(root, 'shape.json'), JSON.stringify({ foo: 1 }));
  await assert.rejects(
    readSave(root, 'shape.json'),
    (err) => err instanceof LibraryError && err.status === 422
  );

  fs.mkdirSync(path.join(root, 'dir.json'));
  await assert.rejects(
    readSave(root, 'dir.json'),
    (err) => err instanceof LibraryError && err.status === 422
  );

  fs.writeFileSync(path.join(root, 'big.json'), JSON.stringify(bareGame({ title: 'x'.repeat(2048) })));
  await assert.rejects(
    readSave(root, 'big.json', { maxItemBytes: 1024 }),
    (err) => err instanceof LibraryError && err.status === 413
  );

  for (const rel of ['../x.json', 'backups/x.json', '.hidden.json', 'notes.txt']) {
    await assert.rejects(readSave(root, rel), badPath);
  }
});

test('save-store: deleteSave removes files, keeps the marker and rejects unsafe paths', async (t) => {
  const root = tempRoot(t);
  await initSaves(root);
  await writeSave(root, 'imports/g1.json', bareGame());

  assert.deepEqual(await deleteSave(root, 'imports/g1.json'), { removed: true });
  assert.equal(fs.existsSync(path.join(root, 'imports', 'g1.json')), false);
  assert.equal(fs.existsSync(path.join(root, '.initialized')), true);
  assert.deepEqual(await deleteSave(root, 'imports/g1.json'), { removed: false });
  assert.equal((await listSaves(root)).initialized, true);

  fs.mkdirSync(path.join(root, 'dir.json'));
  await assert.rejects(
    deleteSave(root, 'dir.json'),
    (err) => err instanceof LibraryError && err.status === 422
  );
  assert.equal(fs.existsSync(path.join(root, 'dir.json')), true);

  for (const rel of ['../x.json', 'backups/x.json', '.hidden.json', 'notes.txt']) {
    await assert.rejects(deleteSave(root, rel), badPath);
  }
});

test('save-store: a failed write never creates the marker or files', async (t) => {
  const root = tempRoot(t);
  await assert.rejects(writeSave(root, 'backups/x.json', bareGame()), badPath);
  await assert.rejects(writeSave(root, 'bad.json', { state: {} }), LibraryError);
  assert.equal(fs.existsSync(path.join(root, '.initialized')), false);
  assert.equal(fs.existsSync(path.join(root, 'backups')), false);
  assert.equal(fs.existsSync(path.join(root, 'bad.json')), false);
});
