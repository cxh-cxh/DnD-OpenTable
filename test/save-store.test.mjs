import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  MAX_SAVE_ITEM, MAX_SAVE_BODY, MAX_SAVE_FILES, MAX_SAVE_LIST,
  LibraryError, safeSavePath, safeSaveDir, parseSaveData, listSaves,
  readSave, writeSave, deleteSave, initSaves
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

function scenarioGame(over = {}) {
  return bareGame({
    scenario: {
      format: 'dnd-open-scenario',
      version: 1,
      id: 'quest',
      title: 'Quest',
      files: {
        'dm/adventure.md': '# Adventure\n\nThe village needs help.\n',
        'players/notice.md': '# Notice\n\nA public notice.\n'
      },
      ...(over.scenario || {})
    },
    ...over
  });
}

const badPath = (err) => err instanceof LibraryError && err.status === 400;

test('save-store: constants match the design', () => {
  assert.equal(MAX_SAVE_ITEM, 32 * MB);
  assert.equal(MAX_SAVE_BODY, 32 * MB);
  assert.equal(MAX_SAVE_FILES, 200);
  assert.equal(MAX_SAVE_LIST, 256 * MB);
});

test('save-store: safeSavePath accepts legacy nested json paths inside the root', (t) => {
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

test('save-store: safeSaveDir accepts packages and rejects .json/escapes', (t) => {
  const root = tempRoot(t);
  assert.deepEqual(safeSaveDir(root, 'g1'), { abs: path.join(root, 'g1'), rel: 'g1' });
  assert.deepEqual(safeSaveDir(root, 'imports/reptile'), {
    abs: path.join(root, 'imports', 'reptile'),
    rel: 'imports/reptile'
  });
  for (const rel of [
    '', '.', '..', '../x', 'a/../x', '/x', '\\x', 'C:/x', 'a\\b',
    'a//b', 'a/./b', 'backups/x', '.hidden', 'imports/.hidden',
    'g1.json', 'imports/g1.JSON', 'con', 'imports/nul', 'x.', 'x ', null, 42
  ]) {
    assert.equal(safeSaveDir(root, rel), null, `expected ${JSON.stringify(rel)} to be rejected`);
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

test('save-store: writeSave stores a package and never creates the marker', async (t) => {
  const root = tempRoot(t);
  assert.deepEqual(await writeSave(root, 'g1', wrapper()), { path: 'g1', warnings: [] });

  const file = path.join(root, 'g1', 'save.json');
  assert.equal(fs.existsSync(file), true);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).format, 'dnd-open-save');
  assert.equal(fs.existsSync(path.join(root, 'g1.json')), false);
  assert.equal(fs.existsSync(path.join(root, '.initialized')), false);

  const listed = await listSaves(root);
  assert.equal(listed.initialized, false);
  assert.deepEqual(listed.items.map((item) => item.path), ['g1']);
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

test('save-store: wrapper and bare games list/read with relative package paths', async (t) => {
  const root = tempRoot(t);
  await initSaves(root);
  await writeSave(root, 'g1', wrapper());
  await writeSave(root, 'imports/bare', bareGame({ id: 'g2', title: 'Bare' }));

  const listed = await listSaves(root);
  assert.equal(listed.initialized, true);
  assert.deepEqual(listed.items.map((item) => item.path).sort(), ['g1', 'imports/bare']);
  assert.deepEqual(listed.items.map((item) => item.game.id).sort(), ['g1', 'g2']);
  for (const item of listed.items) {
    assert.equal(path.isAbsolute(item.path), false);
    assert.equal(item.path.includes('\\'), false);
  }

  const g1Read = await readSave(root, 'g1');
  assert.equal(g1Read.path, 'g1');
  assert.deepEqual(g1Read.game, bareGame());
  assert.deepEqual(g1Read.warnings, []);
  const bareRead = await readSave(root, 'imports/bare');
  assert.equal(bareRead.path, 'imports/bare');
  assert.deepEqual(bareRead.game, bareGame({ id: 'g2', title: 'Bare' }));
  assert.deepEqual(bareRead.warnings, []);
});

test('save-store: path is the identity, so one game id can live in two packages', async (t) => {
  const root = tempRoot(t);
  await writeSave(root, 'g1', bareGame({ title: 'Original' }));
  await writeSave(root, 'imports/g1', bareGame({ title: 'Copy' }));

  const listed = await listSaves(root);
  assert.deepEqual(listed.items.map((item) => [item.path, item.game.title]), [
    ['g1', 'Original'],
    ['imports/g1', 'Copy']
  ]);
  assert.equal((await readSave(root, 'g1')).game.title, 'Original');
  assert.equal((await readSave(root, 'imports/g1')).game.title, 'Copy');
});

test('save-store: writeSave creates scenario files and strips them from save.json', async (t) => {
  const root = tempRoot(t);
  const game = scenarioGame();
  assert.deepEqual(await writeSave(root, 'g1', wrapper(game)), { path: 'g1', warnings: [] });

  const save = JSON.parse(fs.readFileSync(path.join(root, 'g1', 'save.json'), 'utf8'));
  assert.equal(save.game.scenario.files, undefined);
  assert.equal(save.game.scenario.title, 'Quest');
  assert.equal(
    fs.readFileSync(path.join(root, 'g1', 'scenario', 'dm', 'adventure.md'), 'utf8'),
    '# Adventure\n\nThe village needs help.\n'
  );
  assert.equal(
    fs.readFileSync(path.join(root, 'g1', 'scenario', 'players', 'notice.md'), 'utf8'),
    '# Notice\n\nA public notice.\n'
  );
  const meta = JSON.parse(fs.readFileSync(path.join(root, 'g1', 'scenario', 'scenario.json'), 'utf8'));
  assert.equal(meta.files, undefined);
  assert.equal(meta.title, 'Quest');

  const read = await readSave(root, 'g1');
  assert.deepEqual(read.game.scenario.files, game.scenario.files);
  assert.deepEqual(read.warnings, []);

  const listed = await listSaves(root);
  assert.equal(listed.items[0].game.scenario.files, undefined);
});

test('save-store: an existing package scenario is not rewritten by later saves', async (t) => {
  const root = tempRoot(t);
  await writeSave(root, 'g1', wrapper(scenarioGame()));
  await writeSave(root, 'g1', wrapper(scenarioGame({
    scenario: { files: { 'dm/adventure.md': '# Changed\n' } }
  })));
  assert.equal(
    fs.readFileSync(path.join(root, 'g1', 'scenario', 'dm', 'adventure.md'), 'utf8'),
    '# Adventure\n\nThe village needs help.\n'
  );
});

test('save-store: legacy saves are readable and migrate on write with a backup', async (t) => {
  const root = tempRoot(t);
  const legacy = wrapper(scenarioGame());
  fs.writeFileSync(path.join(root, 'g1.json'), JSON.stringify(legacy));

  const before = await readSave(root, 'g1.json');
  assert.equal(before.path, 'g1.json');
  assert.deepEqual(before.game.scenario.files, legacy.game.scenario.files);

  const result = await writeSave(root, 'g1.json', wrapper(scenarioGame({ title: 'Migrated' })));
  assert.equal(result.path, 'g1');
  assert.equal(fs.existsSync(path.join(root, 'g1.json')), false);
  assert.equal(fs.existsSync(path.join(root, 'g1', 'save.json')), true);
  assert.equal(fs.existsSync(path.join(root, 'g1', 'scenario', 'dm', 'adventure.md')), true);

  const backups = fs.readdirSync(path.join(root, '.backups'));
  assert.equal(backups.length, 1);
  assert.equal(fs.existsSync(path.join(root, '.backups', backups[0], 'g1.json')), true);
  assert.equal((await readSave(root, 'g1')).game.title, 'Migrated');
});

test('save-store: package wins over a same-stem legacy file and the legacy path aliases it', async (t) => {
  const root = tempRoot(t);
  await writeSave(root, 'g1', wrapper(bareGame({ title: 'Package' })));
  fs.writeFileSync(path.join(root, 'g1.json'), JSON.stringify(wrapper(bareGame({ title: 'Legacy' }))));

  const listed = await listSaves(root);
  assert.deepEqual(listed.items.map((item) => [item.path, item.game.title]), [['g1', 'Package']]);
  assert.ok(listed.warnings.some((warning) => warning.path === 'g1.json'));

  const read = await readSave(root, 'g1.json');
  assert.equal(read.path, 'g1');
  assert.equal(read.game.title, 'Package');

  assert.deepEqual(await deleteSave(root, 'g1.json'), { removed: true });
  assert.equal(fs.existsSync(path.join(root, 'g1')), false);
  assert.equal(fs.existsSync(path.join(root, 'g1.json')), false);
});

test('save-store: missing scenario files are reported without hiding the rest', async (t) => {
  const root = tempRoot(t);
  await writeSave(root, 'g1', wrapper(scenarioGame()));
  fs.rmSync(path.join(root, 'g1', 'scenario', 'players', 'notice.md'));

  const read = await readSave(root, 'g1');
  assert.equal(read.game.scenario.files['dm/adventure.md'].startsWith('# Adventure'), true);
  assert.equal(read.game.scenario.files['players/notice.md'], undefined);
  assert.ok(read.warnings.length > 0);
  assert.ok(read.warnings.some((warning) => warning.path.includes('scenario')));
});

test('save-store: a deleted scenario directory is recreated on the next save', async (t) => {
  const root = tempRoot(t);
  await writeSave(root, 'g1', wrapper(scenarioGame()));
  fs.rmSync(path.join(root, 'g1', 'scenario'), { recursive: true, force: true });
  await writeSave(root, 'g1', wrapper(scenarioGame()));
  assert.equal(
    fs.readFileSync(path.join(root, 'g1', 'scenario', 'dm', 'adventure.md'), 'utf8'),
    '# Adventure\n\nThe village needs help.\n'
  );
  const read = await readSave(root, 'g1');
  assert.equal(read.game.scenario.files['dm/adventure.md'].startsWith('# Adventure'), true);
});

test('save-store: legacy flat saves keep inline files instead of a sibling scenario directory', async (t) => {
  const root = tempRoot(t);
  fs.writeFileSync(path.join(root, 'g1.json'), JSON.stringify(wrapper(scenarioGame({
    scenario: { files: { 'dm/inline.md': '# Inline\n' } }
  }))));
  fs.mkdirSync(path.join(root, 'scenario', 'dm'), { recursive: true });
  fs.writeFileSync(path.join(root, 'scenario', 'dm', 'other.md'), '# Other\n');

  const read = await readSave(root, 'g1.json');
  assert.deepEqual(Object.keys(read.game.scenario.files), ['dm/inline.md']);
  assert.equal(read.game.scenario.files['dm/other.md'], undefined);
});

test('save-store: listSaves allows root save.json, scenario packages and nested packages', async (t) => {
  const root = tempRoot(t);
  fs.writeFileSync(path.join(root, 'save.json'), JSON.stringify(bareGame({ id: 'root' })));
  fs.mkdirSync(path.join(root, 'scenario'), { recursive: true });
  fs.writeFileSync(path.join(root, 'scenario', 'save.json'), JSON.stringify(bareGame({ id: 'scenario-package' })));
  fs.mkdirSync(path.join(root, 'imports'), { recursive: true });
  fs.writeFileSync(path.join(root, 'imports', 'save.json'), JSON.stringify(bareGame({ id: 'imports-package' })));
  fs.mkdirSync(path.join(root, 'imports', 'reptile'), { recursive: true });
  fs.writeFileSync(path.join(root, 'imports', 'reptile', 'save.json'), JSON.stringify(bareGame({ id: 'nested' })));

  const listed = await listSaves(root);
  assert.deepEqual(listed.items.map((item) => item.path).sort(), [
    'imports',
    'imports/reptile',
    'save.json',
    'scenario'
  ]);
});

test('save-store: corrupt scenario.json still yields readable files with a warning', async (t) => {
  const root = tempRoot(t);
  await writeSave(root, 'g1', wrapper(scenarioGame()));
  fs.writeFileSync(path.join(root, 'g1', 'scenario', 'scenario.json'), '{not json');

  const read = await readSave(root, 'g1');
  assert.equal(read.game.scenario.files['dm/adventure.md'].startsWith('# Adventure'), true);
  assert.ok(read.warnings.some((warning) => warning.path.endsWith('scenario.json')));
});

test('save-store: writing a legacy path against an existing package updates the package and backs up the old file', async (t) => {
  const root = tempRoot(t);
  await writeSave(root, 'g1', wrapper(bareGame({ title: 'Package' })));
  fs.writeFileSync(path.join(root, 'g1.json'), JSON.stringify(wrapper(bareGame({ title: 'Legacy' }))));

  const result = await writeSave(root, 'g1.json', wrapper(bareGame({ title: 'Updated' })));
  assert.equal(result.path, 'g1');
  assert.equal((await readSave(root, 'g1')).game.title, 'Updated');
  assert.equal(fs.existsSync(path.join(root, 'g1.json')), false);
  const backups = fs.readdirSync(path.join(root, '.backups'));
  assert.equal(fs.existsSync(path.join(root, '.backups', backups[0], 'g1.json')), true);
});

test('save-store: a scenario write failure does not create save.json', async (t) => {
  const root = tempRoot(t);
  fs.mkdirSync(path.join(root, 'g2'));
  fs.writeFileSync(path.join(root, 'g2', 'scenario'), 'blocking file');
  await assert.rejects(writeSave(root, 'g2', wrapper(scenarioGame())));
  assert.equal(fs.existsSync(path.join(root, 'g2', 'save.json')), false);
});

test('save-store: a failed legacy backup keeps the old file and returns a warning', async (t) => {
  const root = tempRoot(t);
  await writeSave(root, 'g1', wrapper(bareGame({ title: 'Package' })));
  fs.writeFileSync(path.join(root, 'g1.json'), JSON.stringify(wrapper(bareGame({ title: 'Legacy' }))));
  fs.writeFileSync(path.join(root, '.backups'), 'blocking file');

  const result = await writeSave(root, 'g1.json', wrapper(bareGame({ title: 'Updated' })));
  assert.equal(result.path, 'g1');
  assert.ok(result.warnings.length > 0);
  assert.equal(fs.existsSync(path.join(root, 'g1.json')), true);
  assert.equal((await readSave(root, 'g1')).game.title, 'Updated');
});

test('save-store: writeSave rejects unsafe paths and invalid payloads', async (t) => {
  const root = tempRoot(t);
  for (const rel of ['../x', 'backups/x', '.hidden', '/x']) {
    await assert.rejects(writeSave(root, rel, bareGame()), badPath);
  }
  for (const data of [null, [], {}, { format: 'dnd-open-save' }, { state: {} }]) {
    await assert.rejects(
      writeSave(root, 'bad', data),
      (err) => err instanceof LibraryError && err.status === 422
    );
  }
  assert.equal(fs.existsSync(path.join(root, 'bad')), false);
  assert.deepEqual(fs.readdirSync(root).filter((name) => name.includes('.tmp-')), []);
});

test('save-store: writeSave enforces the item limit and preserves the old package', async (t) => {
  const root = tempRoot(t);
  await writeSave(root, 'g1', bareGame());
  const before = fs.readFileSync(path.join(root, 'g1', 'save.json'), 'utf8');

  const big = bareGame({ title: 'x'.repeat(4096) });
  await assert.rejects(
    writeSave(root, 'g1', big, { maxItemBytes: 1024 }),
    (err) => err instanceof LibraryError && err.status === 413
  );
  assert.equal(fs.readFileSync(path.join(root, 'g1', 'save.json'), 'utf8'), before);
  assert.deepEqual(fs.readdirSync(path.join(root, 'g1')).filter((name) => name.includes('.tmp-')), []);
});

test('save-store: writeSave overwrites in place and leaves no temp files', async (t) => {
  const root = tempRoot(t);
  await writeSave(root, 'imports/g1', wrapper(bareGame({ title: 'One' })));
  await writeSave(root, 'imports/g1', wrapper(bareGame({ title: 'Two' })));

  const listed = await listSaves(root);
  assert.equal(listed.items.length, 1);
  assert.equal(listed.items[0].path, 'imports/g1');
  assert.equal(listed.items[0].game.title, 'Two');
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'imports', 'g1', 'save.json'), 'utf8')).game.title, 'Two');
  assert.deepEqual(fs.readdirSync(path.join(root, 'imports')).filter((name) => name.includes('.tmp-')), []);
});

test('save-store: listSaves skips broken entries and keeps warnings relative', async (t) => {
  const root = tempRoot(t);
  fs.mkdirSync(path.join(root, 'imports'), { recursive: true });
  fs.mkdirSync(path.join(root, 'backups'), { recursive: true });
  fs.mkdirSync(path.join(root, 'g1'), { recursive: true });
  fs.writeFileSync(path.join(root, 'g1', 'save.json'), JSON.stringify(wrapper()));
  fs.writeFileSync(path.join(root, 'imports', 'bare.json'), JSON.stringify(bareGame({ id: 'g2' })));
  fs.writeFileSync(path.join(root, 'broken.json'), '{not json');
  fs.writeFileSync(path.join(root, 'shape.json'), JSON.stringify({ foo: 1 }));
  fs.writeFileSync(path.join(root, 'backups', 'old.json'), JSON.stringify(wrapper()));
  fs.writeFileSync(path.join(root, '.hidden.json'), JSON.stringify(wrapper()));
  fs.writeFileSync(path.join(root, 'notes.txt'), 'ignored');
  fs.writeFileSync(path.join(root, 'stale.tmp-1.json'), JSON.stringify(wrapper()));
  fs.writeFileSync(path.join(root, 'huge.json'), 'x'.repeat(4096));

  const result = await listSaves(root, { maxItemBytes: 2048 });
  assert.deepEqual(result.items.map((item) => item.path), ['g1', 'imports/bare.json']);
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
    fs.mkdirSync(path.join(root, `g${i}`));
    fs.writeFileSync(path.join(root, `g${i}`, 'save.json'), JSON.stringify(bareGame({ id: `g${i}` })));
  }
  const result = await listSaves(root, { maxFiles: 3 });
  assert.equal(result.items.length, 3);
  assert.equal(result.truncated, true);
  assert.deepEqual(result.items.map((item) => item.path), ['g0', 'g1', 'g2']);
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

test('save-store: readSave returns null for missing saves and errors for bad ones', async (t) => {
  const root = tempRoot(t);
  assert.equal(await readSave(root, 'missing'), null);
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

  for (const rel of ['../x.json', 'backups/x.json', '.hidden.json']) {
    await assert.rejects(readSave(root, rel), badPath);
  }
});

test('save-store: deleteSave removes packages, keeps the marker and rejects unsafe paths', async (t) => {
  const root = tempRoot(t);
  await initSaves(root);
  await writeSave(root, 'imports/g1', bareGame());

  assert.deepEqual(await deleteSave(root, 'imports/g1'), { removed: true });
  assert.equal(fs.existsSync(path.join(root, 'imports', 'g1')), false);
  assert.equal(fs.existsSync(path.join(root, '.initialized')), true);
  assert.deepEqual(await deleteSave(root, 'imports/g1'), { removed: false });
  assert.equal((await listSaves(root)).initialized, true);

  fs.writeFileSync(path.join(root, 'old.json'), JSON.stringify(bareGame()));
  assert.deepEqual(await deleteSave(root, 'old.json'), { removed: true });
  assert.equal(fs.existsSync(path.join(root, 'old.json')), false);

  fs.mkdirSync(path.join(root, 'dir.json'));
  await assert.rejects(
    deleteSave(root, 'dir.json'),
    (err) => err instanceof LibraryError && err.status === 422
  );
  assert.equal(fs.existsSync(path.join(root, 'dir.json')), true);

  for (const rel of ['../x', 'backups/x', '.hidden']) {
    await assert.rejects(deleteSave(root, rel), badPath);
  }
});

test('save-store: a failed write never creates the marker or files', async (t) => {
  const root = tempRoot(t);
  await assert.rejects(writeSave(root, 'backups/x', bareGame()), badPath);
  await assert.rejects(writeSave(root, 'bad', { state: {} }), LibraryError);
  assert.equal(fs.existsSync(path.join(root, '.initialized')), false);
  assert.equal(fs.existsSync(path.join(root, 'backups')), false);
  assert.equal(fs.existsSync(path.join(root, 'bad')), false);
});
