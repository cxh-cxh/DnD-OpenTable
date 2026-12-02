import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readSlices, readCore, parseBundle, countLines } from '../tools/bundles.mjs';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-slices-'));
}

test('bundles: slices sort by numeric prefix', () => {
  const dir = tempDir();
  try {
    fs.writeFileSync(path.join(dir, '20-b.js'), 'const b = 2;');
    fs.writeFileSync(path.join(dir, '10-a.js'), 'const a = 1;');
    fs.writeFileSync(path.join(dir, '99-c.js'), 'const c = 3;');
    assert.equal(readSlices(dir), 'const a = 1;const b = 2;const c = 3;');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bundles: core source is loadable', () => {
  const code = readCore();
  assert.match(code, /const VERSION = '[^']+'/);
  parseBundle(code, 'core');
});

test('bundles: parseBundle rejects syntax errors', () => {
  assert.throws(() => parseBundle('function (', 'broken'));
});

test('bundles: countLines ignores the trailing newline', () => {
  assert.equal(countLines('a\nb\n'), 2);
  assert.equal(countLines('a\nb'), 2);
  assert.equal(countLines(''), 0);
});

test('bundles: readSlices rejects a slice without a numeric prefix', () => {
  const dir = tempDir();
  try {
    fs.writeFileSync(path.join(dir, '10-a.js'), 'const a = 1;');
    fs.writeFileSync(path.join(dir, 'notes.js'), 'const n = 0;');
    assert.throws(() => readSlices(dir), /no numeric prefix/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bundles: readSlices rejects duplicate numeric prefixes', () => {
  const dir = tempDir();
  try {
    fs.writeFileSync(path.join(dir, '10-a.js'), 'const a = 1;');
    fs.writeFileSync(path.join(dir, '10-b.js'), 'const b = 2;');
    assert.throws(() => readSlices(dir), /share prefix 10/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
