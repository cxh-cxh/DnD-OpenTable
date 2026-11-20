import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createCoreSandbox } from './helpers/core-harness.mjs';
import { loadWebModules } from './helpers/js-modules.mjs';
import { WEB_MODULES, readWebModule } from '../tools/web-modules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INDEX = path.join(ROOT, 'web', 'index.html');

test('web modules: index placeholder order matches the manifest', () => {
  const html = fs.readFileSync(INDEX, 'utf8');
  const placeholders = [...html.matchAll(/__(API|CONFIG|HTTP_CLIENT|LIBRARY_FILES|SAVE_FILES|SAVE_STORE|SCENARIO|CHARACTER|ADAPT)_JS__/g)]
    .map((match) => match[0]);
  assert.deepEqual(placeholders, WEB_MODULES.map((module) => module.placeholder));
});

test('web modules: loading core and modules exposes the DnD contract', () => {
  const context = loadWebModules();
  const DnD = context.DnD;
  const expected = {
    API: 'object',
    ApiConfig: 'object',
    createJsonClient: 'function',
    FileLibrary: 'object',
    SaveFiles: 'object',
    createSaveStore: 'function',
    defaultSavePolicy: 'object',
    Scenario: 'object',
    Character: 'object',
    Adapt: 'object'
  };
  for (const [key, type] of Object.entries(expected)) {
    assert.equal(typeof DnD[key], type, `DnD.${key}`);
  }
});

test('web modules: declared module dependencies load earlier', () => {
  const order = new Map(WEB_MODULES.map((module, index) => [module.placeholder, index]));
  for (const module of WEB_MODULES) {
    for (const dependency of module.requiresModules) {
      assert.ok(order.has(dependency), `${module.file} requires unknown module ${dependency}`);
      assert.ok(
        order.get(dependency) < order.get(module.placeholder),
        `${module.file} requires ${dependency} to load earlier`
      );
    }
  }
});

test('web modules: a module that needs core cannot load without it', () => {
  const context = vm.createContext(createCoreSandbox());
  assert.throws(
    () => vm.runInContext(readWebModule('scenario.js').source, context, { filename: 'scenario.js' }),
    /createLibraryEngine|createLibraryStore|Cannot read|undefined/
  );
});
