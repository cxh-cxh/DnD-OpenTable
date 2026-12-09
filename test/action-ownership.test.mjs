import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACTION_OWNERS } from './helpers/action-names.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'web', 'js', 'app');
const SET_OWNER = {
  GENERIC: 'generic', API: 'api', SCENARIO: 'scenario', CHARACTER: 'character',
  ADAPT: 'adapt', SAVE: 'save', SHEET: 'sheet', LEVELUP: 'levelup', SETTINGS: 'settings',
  CONTENT: 'content', PARTY: 'party', ADD_CHARACTER: 'add-character', ENCYCLOPEDIA: 'encyclopedia'
};

const APP_FILES = fs.readdirSync(APP).filter((n) => n.endsWith('.js')).sort();

function readApp(name) {
  return fs.readFileSync(path.join(APP, name), 'utf8');
}

/** `ADD_CHARACTER` -> `AddCharacter` */
function pascal(feature) {
  return feature
    .toLowerCase()
    .split('_')
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('');
}

/** Action names declared by `const <FEATURE>_ACTIONS = new Set([...]);`. */
function setActions(body) {
  return [...body.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

/** Body of `async function <name>(...) { ... }`, or null when it is not in `src`. */
function functionBody(src, name) {
  const start = src.indexOf(`async function ${name}(`);
  if (start === -1) return null;
  const open = src.indexOf('{', src.indexOf(')', start));
  if (open === -1) return null;
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(open, i + 1);
    }
  }
  return null;
}

test('actions: every action has exactly one owner', () => {
  assert.equal(Object.keys(ACTION_OWNERS).length, 189);
  const seen = new Map();
  for (const name of APP_FILES) {
    const src = readApp(name);
    for (const m of src.matchAll(/const ([A-Z_]+)_ACTIONS = new Set\(\[([\s\S]*?)\]\);/g)) {
      const owner = SET_OWNER[m[1]];
      assert.ok(owner, `unknown set ${m[1]}`);
      for (const a of [...m[2].matchAll(/'([^']+)'/g)].map((x) => x[1])) {
        assert.equal(seen.has(a), false, `${a} owned twice`);
        seen.set(a, owner);
      }
    }
  }
  assert.deepEqual([...seen.keys()].sort(), Object.keys(ACTION_OWNERS).sort());
  for (const [a, owner] of Object.entries(ACTION_OWNERS)) assert.equal(seen.get(a), owner);
  const router = fs.readFileSync(path.join(APP, '20-actions.js'), 'utf8');
  for (const name of Object.keys(SET_OWNER)) assert.match(router, new RegExp(`${name}_ACTIONS\\.has\\(action\\)`));
});

test('actions: every handler covers its own set in the same file', () => {
  let pairs = 0;
  for (const name of APP_FILES) {
    const src = readApp(name);
    for (const m of src.matchAll(/const ([A-Z_]+)_ACTIONS = new Set\(\[([\s\S]*?)\]\);/g)) {
      const feature = m[1];
      const actions = setActions(m[2]).sort();
      const handler = `handle${pascal(feature)}Action`;
      const body = functionBody(src, handler);
      assert.ok(body, `${name}: ${feature}_ACTIONS has no ${handler}() in the same file`);

      const declarations = src.split(`async function ${handler}(`).length - 1;
      assert.equal(declarations, 1, `${name}: ${handler}() is declared ${declarations} times`);

      const cases = [...new Set([...body.matchAll(/case\s+'([^']+)':/g)].map((x) => x[1]))].sort();
      assert.deepEqual(
        cases,
        actions,
        `${handler}() in ${name} must have one case per ${feature}_ACTIONS entry`
      );
      pairs += 1;
    }
  }
  assert.equal(pairs, Object.keys(SET_OWNER).length, 'expected one handler per action set');
});
