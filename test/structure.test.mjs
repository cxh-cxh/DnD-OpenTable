import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_DIR, countLines, readCore, parseBundle } from '../tools/bundles.mjs';
import { checkBundles } from '../tools/check-bundles.mjs';
import { loadCore } from './helpers/core-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORE = path.join(ROOT, 'web', 'js', 'core');
const declared = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'core-declarations.json'), 'utf8'));

test('structure: core is split into named slices', () => {
  assert.ok(fs.existsSync(CORE));
  assert.equal(fs.existsSync(path.join(ROOT, 'web', 'js', 'core.js')), false);
  const names = fs.readdirSync(CORE).filter((n) => n.endsWith('.js'));
  assert.ok(names.length >= 30);
  for (const name of names) assert.match(name, /^\d{2}-[a-z0-9-]+\.js$/);
  for (const name of names) {
    const lines = countLines(fs.readFileSync(path.join(CORE, name), 'utf8'));
    assert.ok(lines <= 1200, `${name} has ${lines} lines`);
  }
  parseBundle(readCore(), 'core');
});

test('structure: no top-level declaration is lost', () => {
  const names = new Set();
  for (const name of fs.readdirSync(CORE).filter((n) => n.endsWith('.js'))) {
    const body = fs.readFileSync(path.join(CORE, name), 'utf8');
    for (const m of body.matchAll(/^  (?:async\s+)?(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  }
  for (const name of declared) assert.ok(names.has(name), `missing declaration: ${name}`);
});

test('structure: core bundle loads', () => {
  const { DnD } = loadCore();
  assert.equal(typeof DnD.createGame, 'function');
  assert.equal(typeof DnD.renderMarkdown, 'function');
});

function writeSlices(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dnd-check-'));
  for (const [name, body] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), body);
  }
  return dir;
}

const OPEN_IIFE = '(function (global) {\n';
const CLOSE_IIFE = '})(typeof globalThis !== \'undefined\' ? globalThis : this);\n';

test('structure: checkBundles passes for the real slice tree', () => {
  assert.deepEqual(checkBundles(), []);
});

test('structure: checkBundles rejects duplicate top-level functions in core slices', () => {
  const dir = writeSlices({
    '10-a.js': `${OPEN_IIFE}  function dup() {\n    return 1;\n  }\n`,
    '11-b.js': '  function dup() {\n    return 2;\n  }\n' + CLOSE_IIFE
  });
  try {
    const errors = checkBundles(dir, APP_DIR);
    assert.ok(errors.length > 0, 'expected duplicate function error');
    assert.ok(
      errors.some((error) => /duplicate top-level function.*dup/.test(error)),
      `unexpected errors: ${JSON.stringify(errors)}`
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('structure: checkBundles rejects duplicate top-level functions in app slices', () => {
  const dir = writeSlices({
    '10-a.js': `${OPEN_IIFE}  function dup() {\n    return 1;\n  }\n`,
    '11-b.js': '  function dup() {\n    return 2;\n  }\n' + CLOSE_IIFE
  });
  try {
    const errors = checkBundles(undefined, dir);
    assert.ok(errors.length > 0, 'expected duplicate function error');
    assert.ok(
      errors.some((error) => /duplicate top-level function.*dup/.test(error)),
      `unexpected errors: ${JSON.stringify(errors)}`
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('structure: DM turn hints live in core, not app', () => {
  const hintNames = [
    'lastAddressedAi', 'directAiAddressHint', 'aiKnowledgeHint', 'lastPlayerMessage',
    'metaQuestionHint', 'threadIsolationHint', 'sceneTransitionHint', 'crossLineContactHint',
    'contactQuestHint', 'questOfferHint'
  ];
  const appSlices = fs.readdirSync(APP_DIR).filter((name) => name.endsWith('.js'));
  const sources = Object.fromEntries(appSlices.map((name) => [
    name,
    fs.readFileSync(path.join(APP_DIR, name), 'utf8')
  ]));

  for (const [name, source] of Object.entries(sources)) {
    for (const fn of hintNames) {
      assert.doesNotMatch(source, new RegExp(`function\\s+${fn}\\s*\\(`), `${name} declares ${fn}`);
    }
  }

  const turn = sources['30-turn.js'];
  assert.match(turn, /DnD\.buildTurnHintState/);
  assert.match(turn, /DnD\.buildTurnHints/);
  const allowedTurnHints = /const turnHints|estimateTokens\(turnHints\)|if \(turnHints\)|content: .*turnHints|content: turnHints/;
  for (const line of turn.split(/\r?\n/)) {
    if (!line.includes('turnHints')) continue;
    assert.match(line, allowedTurnHints, `turnHints unexpected use: ${line.trim()}`);
  }
});

test('structure: build parses the concatenated core bundle', () => {
  const source = fs.readFileSync(path.join(ROOT, 'build.mjs'), 'utf8');
  assert.match(source, /parseBundle\(core,\s*'web\/js\/core bundle'\)/);
});
