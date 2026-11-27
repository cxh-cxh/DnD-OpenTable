import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  KINDS, MAX_LIBRARY_ITEM, MAX_LIBRARY_LIST, MAX_LIBRARY_ITEMS,
  LibraryError, safeId, kindDir, confinedPath, itemPath, listKind, readItem,
  writeItem, deleteItem, initKind, validatePayload
} from '../tools/library-store.mjs';

function tempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-library-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
function char(id = 'kael', name = 'Kael') {
  return { format: 'dnd-open-character', version: 1, character: { id, name, abilities: { str: 10 } } };
}
function scenario(id = 'quest', title = 'Quest') {
  return { format: 'dnd-open-scenario', version: 1, scenario: { id, title, files: {} } };
}

test('library-store: constants match the plan', () => {
  assert.deepEqual(KINDS, ['characters', 'scenarios']);
  assert.equal(MAX_LIBRARY_ITEM, 8 * 1024 * 1024);
  assert.equal(MAX_LIBRARY_LIST, 64 * 1024 * 1024);
  assert.equal(MAX_LIBRARY_ITEMS, 500);
});

test('library-store: safeId accepts safe ids and rejects unsafe ones', () => {
  assert.equal(safeId('kael'), 'kael');
  assert.equal(safeId('kael-2'), 'kael-2');
  assert.equal(safeId('a.b_c'), 'a.b_c');
  for (const bad of [
    '', '.', '..', 'init', '../x', 'a/b', 'a\\b', 'Kael', 'a b',
    'a\nb', '\u0000x', 'x'.repeat(122)
  ]) {
    assert.equal(safeId(bad), null, `expected ${JSON.stringify(bad)} to be rejected`);
  }
  assert.equal(safeId(null), null);
  assert.equal(safeId(42), null);
});

test('library-store: safeId rejects Windows device names', () => {
  for (const bad of [
    'nul', 'con', 'prn', 'aux', 'com1', 'com9', 'lpt1', 'lpt9',
    'nul.txt', 'con.backup', 'com1.data'
  ]) {
    assert.equal(safeId(bad), null, `expected ${JSON.stringify(bad)} to be rejected`);
  }
  assert.equal(safeId('nul-item'), 'nul-item');
  assert.equal(safeId('normal'), 'normal');
});

test('library-store: kindDir stays inside the root', (t) => {
  const root = tempRoot(t);
  assert.equal(kindDir(root, 'characters'), path.join(root, 'characters'));
  assert.equal(kindDir(root, 'scenarios'), path.join(root, 'scenarios'));
  for (const bad of ['../x', 'books', '', '..', 'characters/../x']) {
    assert.throws(
      () => kindDir(root, bad),
      (err) => err instanceof LibraryError && err.status === 400
    );
  }
});

test('library-store: itemPath keeps targets inside the kind directory', (t) => {
  const root = tempRoot(t);
  const dir = kindDir(root, 'characters');
  assert.equal(itemPath(dir, 'kael'), path.join(dir, 'kael.json'));
  assert.equal(itemPath(dir, 'kael-2'), path.join(dir, 'kael-2.json'));
  assert.equal(confinedPath(dir, 'kael.json'), path.join(dir, 'kael.json'));

  for (const bad of ['../escape', '..', 'a/b', 'a\\b', path.resolve(root, 'escape')]) {
    assert.throws(
      () => itemPath(dir, bad),
      (err) => err instanceof LibraryError && err.status === 400,
      `expected ${JSON.stringify(bad)} to be rejected`
    );
  }
  for (const bad of ['..', '../escape.json', path.resolve(root, 'escape.json')]) {
    assert.throws(
      () => confinedPath(dir, bad),
      (err) => err instanceof LibraryError && err.status === 400,
      `expected ${JSON.stringify(bad)} to be rejected`
    );
  }
});

test('library-store: listKind returns an empty result for a missing directory', async (t) => {
  const root = tempRoot(t);
  const result = await listKind(root, 'characters');
  assert.deepEqual(result, { initialized: false, items: [], warnings: [], truncated: false });
  assert.equal(fs.existsSync(path.join(root, 'characters')), false);
});

test('library-store: initKind creates the marker and is idempotent', async (t) => {
  const root = tempRoot(t);
  const marker = path.join(root, 'characters', '.initialized');
  assert.deepEqual(await initKind(root, 'characters'), { ok: true });
  assert.equal(fs.existsSync(marker), true);
  assert.equal((await listKind(root, 'characters')).initialized, true);
  assert.deepEqual(await initKind(root, 'characters'), { ok: true });
  assert.equal(fs.existsSync(marker), true);
});

test('library-store: writeItem stores the inner item and never creates the marker', async (t) => {
  const root = tempRoot(t);
  assert.deepEqual(await writeItem(root, 'characters', 'kael', char()), { id: 'kael' });

  const file = path.join(root, 'characters', 'kael.json');
  assert.equal(fs.existsSync(file), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {
    id: 'kael', name: 'Kael', abilities: { str: 10 }
  });

  const listed = await listKind(root, 'characters');
  assert.equal(listed.initialized, false);
  assert.equal(fs.existsSync(path.join(root, 'characters', '.initialized')), false);
  assert.deepEqual(listed.items, [
    { id: 'kael', item: { id: 'kael', name: 'Kael', abilities: { str: 10 } } }
  ]);
  assert.deepEqual(listed.warnings, []);
  assert.equal(listed.truncated, false);
});

test('library-store: normalized items that carry a format round-trip without a nested wrapper', async (t) => {
  const root = tempRoot(t);
  // These are the shapes the app's own normalizers produce: a top-level
  // `format` for the package format, but no nested wrapper object.
  const character = {
    format: 'dnd-open-character', version: 1, name: 'Kael', abilities: { str: 10 }
  };
  await writeItem(root, 'characters', 'kael', character);

  const characters = await listKind(root, 'characters');
  assert.deepEqual(characters.warnings, []);
  assert.deepEqual(characters.items, [{ id: 'kael', item: character }]);
  assert.deepEqual(await readItem(root, 'characters', 'kael'), { id: 'kael', item: character });

  const scenarioItem = {
    format: 'dnd-open-scenario', version: 1, title: 'Quest', files: {}
  };
  await writeItem(root, 'scenarios', 'quest', scenarioItem);

  const scenarios = await listKind(root, 'scenarios');
  assert.deepEqual(scenarios.warnings, []);
  assert.deepEqual(scenarios.items, [{ id: 'quest', item: scenarioItem }]);
  assert.deepEqual(await readItem(root, 'scenarios', 'quest'), { id: 'quest', item: scenarioItem });

  // A matching format alone is enough to fall through to the bare-object rules.
  assert.deepEqual(
    validatePayload('characters', { format: 'dnd-open-character', name: 'Kael' }),
    { format: 'dnd-open-character', name: 'Kael' }
  );
  assert.deepEqual(
    validatePayload('scenarios', { format: 'dnd-open-scenario', title: 'Quest' }),
    { format: 'dnd-open-scenario', title: 'Quest' }
  );
});

test('library-store: scenarios write a directory package and read it back', async (t) => {
  const root = tempRoot(t);
  const item = {
    format: 'dnd-open-scenario',
    version: 1,
    title: 'Quest',
    files: {
      'dm/adventure.md': '# Adventure\n\nThe village is in trouble.\n',
      'players/handout.md': '# Handout\n\nA notice.\n'
    }
  };
  await writeItem(root, 'scenarios', 'quest', item);

  const pkg = path.join(root, 'scenarios', 'quest');
  assert.equal(fs.statSync(pkg).isDirectory(), true);
  const meta = JSON.parse(fs.readFileSync(path.join(pkg, 'scenario.json'), 'utf8'));
  assert.equal(meta.files, undefined);
  assert.equal(meta.title, 'Quest');
  assert.equal(fs.readFileSync(path.join(pkg, 'dm', 'adventure.md'), 'utf8'), '# Adventure\n\nThe village is in trouble.\n');
  assert.equal(fs.existsSync(path.join(root, 'scenarios', 'quest.json')), false);

  assert.deepEqual(await readItem(root, 'scenarios', 'quest'), { id: 'quest', item });
  const listed = await listKind(root, 'scenarios');
  assert.deepEqual(listed.warnings, []);
  assert.deepEqual(listed.items, [{ id: 'quest', item }]);
});

test('library-store: scenario packages win over legacy flat files and delete both', async (t) => {
  const root = tempRoot(t);
  const dir = path.join(root, 'scenarios');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.initialized'), '');
  fs.writeFileSync(path.join(dir, 'quest.json'), JSON.stringify({
    format: 'dnd-open-scenario',
    version: 1,
    title: 'Legacy Quest',
    files: { 'dm/adventure.md': '# Legacy\n' }
  }));
  const packageItem = {
    format: 'dnd-open-scenario',
    version: 1,
    title: 'Package Quest',
    files: { 'dm/adventure.md': '# Package\n' }
  };
  await writeItem(root, 'scenarios', 'quest', packageItem);
  // Simulate an externally restored legacy file alongside the package.
  fs.writeFileSync(path.join(dir, 'quest.json'), JSON.stringify({
    format: 'dnd-open-scenario',
    version: 1,
    title: 'Legacy Quest',
    files: { 'dm/adventure.md': '# Legacy\n' }
  }));

  const listed = await listKind(root, 'scenarios');
  assert.deepEqual(listed.items, [{ id: 'quest', item: packageItem }]);
  assert.ok(listed.warnings.some((warning) => warning.file === 'quest.json'));

  const read = await readItem(root, 'scenarios', 'quest');
  assert.equal(read.item.title, 'Package Quest');

  assert.deepEqual(await deleteItem(root, 'scenarios', 'quest'), { removed: true });
  assert.equal(fs.existsSync(path.join(dir, 'quest')), false);
  assert.equal(fs.existsSync(path.join(dir, 'quest.json')), false);
});

test('library-store: scenario packages reject unsafe and oversized file sets', async (t) => {
  const root = tempRoot(t);
  await assert.rejects(
    writeItem(root, 'scenarios', 'quest', {
      title: 'Quest',
      files: { 'config/providers.json': 'secret' }
    }),
    (err) => err instanceof LibraryError && err.status === 422
  );
  await assert.rejects(
    writeItem(root, 'scenarios', 'quest', {
      title: 'Quest',
      files: { 'dm/../escape.md': '# no' }
    }),
    (err) => err instanceof LibraryError && err.status === 422
  );
  const tooMany = {};
  for (let i = 0; i < 49; i += 1) tooMany[`dm/file-${i}.md`] = '# x\n';
  await assert.rejects(
    writeItem(root, 'scenarios', 'quest', { title: 'Quest', files: tooMany }),
    (err) => err instanceof LibraryError && err.status === 413
  );
});

test('library-store: validatePayload unwraps wrappers and accepts minimal bare items', () => {
  assert.deepEqual(validatePayload('characters', char()), { id: 'kael', name: 'Kael', abilities: { str: 10 } });
  assert.deepEqual(validatePayload('characters', { id: 'x', name: 'X' }), { id: 'x', name: 'X' });
  assert.deepEqual(validatePayload('scenarios', scenario()), { id: 'quest', title: 'Quest', files: {} });
  assert.deepEqual(validatePayload('scenarios', { title: 'Quest' }), { title: 'Quest' });
  assert.deepEqual(validatePayload('scenarios', { files: {} }), { files: {} });

  for (const [kind, data] of [
    ['characters', {}],
    ['characters', null],
    ['characters', []],
    ['characters', { format: 'dnd-open-character', character: 'nope' }],
    ['characters', { format: 'dnd-open-character', character: null }],
    ['scenarios', { id: 'x' }],
    ['scenarios', { format: 'dnd-open-scenario', scenario: [] }],
    ['scenarios', { format: 'dnd-open-scenario', scenario: null }],
    ['books', { name: 'X' }]
  ]) {
    assert.throws(
      () => validatePayload(kind, data),
      (err) => err instanceof LibraryError && err.status === 422,
      `expected validatePayload(${kind}, ${JSON.stringify(data)}) to fail with 422`
    );
  }
});

test('library-store: listKind reports broken entries as warnings and keeps the rest', async (t) => {
  const root = tempRoot(t);
  const dir = path.join(root, 'characters');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.initialized'), '');
  fs.writeFileSync(path.join(dir, 'good.json'), JSON.stringify(char('good', 'Good').character));
  fs.writeFileSync(path.join(dir, 'broken.json'), '{not json');
  fs.writeFileSync(path.join(dir, 'shape.json'), JSON.stringify({ foo: 1 }));
  fs.writeFileSync(path.join(dir, 'Bad Name.json'), JSON.stringify({ name: 'Bad' }));
  fs.writeFileSync(path.join(dir, 'huge.json'), 'x'.repeat(MAX_LIBRARY_ITEM + 1));
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'ignored');

  const result = await listKind(root, 'characters');
  assert.equal(result.initialized, true);
  assert.deepEqual(result.items.map((entry) => entry.id), ['good']);
  assert.equal(result.items[0].item.name, 'Good');
  assert.deepEqual(
    result.warnings.map((warning) => warning.file).sort(),
    ['Bad Name.json', 'broken.json', 'huge.json', 'shape.json']
  );
  for (const warning of result.warnings) {
    assert.equal(typeof warning.error, 'string');
    assert.notEqual(warning.error, '');
  }
  assert.equal(result.truncated, false);
});

test('library-store: writeItem rejects unsafe ids, bad kinds and bad payloads', async (t) => {
  const root = tempRoot(t);
  await assert.rejects(
    writeItem(root, 'books', 'kael', { name: 'Kael' }),
    (err) => err instanceof LibraryError && err.status === 400
  );
  for (const id of ['../x', 'a/b', 'init', 'nul', '']) {
    await assert.rejects(
      writeItem(root, 'characters', id, { name: 'Kael' }),
      (err) => err instanceof LibraryError && err.status === 400
    );
  }
  await assert.rejects(
    writeItem(root, 'characters', 'kael', { foo: 1 }),
    (err) => err instanceof LibraryError && err.status === 422
  );
  assert.equal(fs.existsSync(path.join(root, 'characters', 'kael.json')), false);
});

test('library-store: readItem/deleteItem reject unsafe ids', async (t) => {
  const root = tempRoot(t);
  await assert.rejects(
    readItem(root, 'characters', '../x'),
    (err) => err instanceof LibraryError && err.status === 400
  );
  await assert.rejects(
    deleteItem(root, 'characters', 'a/b'),
    (err) => err instanceof LibraryError && err.status === 400
  );
});

test('library-store: writeItem enforces the 8MB limit and preserves the existing item', async (t) => {
  const root = tempRoot(t);
  const dir = path.join(root, 'characters');
  fs.mkdirSync(dir, { recursive: true });
  const existing = { id: 'big', name: 'Existing' };
  fs.writeFileSync(path.join(dir, 'big.json'), JSON.stringify(existing));

  const big = { name: 'Big', blob: 'x'.repeat(MAX_LIBRARY_ITEM) };
  await assert.rejects(
    writeItem(root, 'characters', 'big', big),
    (err) => err instanceof LibraryError && err.status === 413
  );

  assert.equal(fs.existsSync(path.join(dir, 'big.json')), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'big.json'), 'utf8')), existing);
  assert.deepEqual(fs.readdirSync(dir).filter((name) => name.includes('.tmp-')), []);
});

test('library-store: writeItem overwrites an existing item in place', async (t) => {
  const root = tempRoot(t);
  const dir = path.join(root, 'characters');
  await writeItem(root, 'characters', 'kael', char('kael', 'Kael'));
  await writeItem(root, 'characters', 'kael', char('kael', 'Kael the Bold'));

  const listed = await listKind(root, 'characters');
  assert.equal(listed.initialized, false);
  assert.equal(listed.items.length, 1);
  assert.deepEqual(listed.items[0], {
    id: 'kael',
    item: { id: 'kael', name: 'Kael the Bold', abilities: { str: 10 } }
  });

  const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'kael.json'), 'utf8'));
  assert.equal(onDisk.name, 'Kael the Bold');
  assert.deepEqual(fs.readdirSync(dir).filter((name) => name.includes('.tmp-')), []);
});

test('library-store: listKind truncates at 500 items', async (t) => {
  const root = tempRoot(t);
  const dir = path.join(root, 'characters');
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < MAX_LIBRARY_ITEMS + 1; i += 1) {
    const id = `item-${String(i).padStart(3, '0')}`;
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, name: id }));
  }

  const result = await listKind(root, 'characters');
  assert.equal(result.items.length, MAX_LIBRARY_ITEMS);
  assert.equal(result.truncated, true);
  assert.equal(result.items[0].id, 'item-000');
  assert.equal(result.items.at(-1).id, 'item-499');
});

test('library-store: filename stem wins over the internal id; delete keeps the marker', async (t) => {
  const root = tempRoot(t);
  const dir = path.join(root, 'characters');
  await initKind(root, 'characters');
  fs.writeFileSync(path.join(dir, 'foo-2.json'), JSON.stringify({ id: 'foo', name: 'Foo' }));

  const got = await readItem(root, 'characters', 'foo-2');
  assert.equal(got.id, 'foo-2');
  assert.equal(got.item.id, 'foo');
  assert.equal(got.item.name, 'Foo');

  assert.equal(await readItem(root, 'characters', 'missing'), null);
  assert.deepEqual(await deleteItem(root, 'characters', 'foo-2'), { removed: true });
  assert.equal(fs.existsSync(path.join(dir, 'foo-2.json')), false);
  assert.equal(fs.existsSync(path.join(dir, '.initialized')), true);
  assert.deepEqual(await deleteItem(root, 'characters', 'foo-2'), { removed: false });
  assert.equal((await listKind(root, 'characters')).initialized, true);
});

test('library-store: invalid kind is rejected for every operation', async (t) => {
  const root = tempRoot(t);
  const badKind = (err) => err instanceof LibraryError && err.status === 400;
  await assert.rejects(listKind(root, 'books'), badKind);
  await assert.rejects(readItem(root, 'books', 'x'), badKind);
  await assert.rejects(deleteItem(root, 'books', 'x'), badKind);
  await assert.rejects(initKind(root, 'books'), badKind);
});
