/**
 * tools/web-modules.mjs — the single source of truth for top-level browser modules.
 *
 * build.mjs reads these files through this manifest, and test/web-modules.test.mjs
 * uses the same list to load them in a vm and check their DnD.* contract. Adding a
 * top-level module means adding one entry here, not editing four separate lists.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_JS = path.join(ROOT, 'web', 'js');

export const WEB_MODULES = [
  { placeholder: '__API_JS__', file: 'api.js', contract: ['API'], requires: ['parseHeaders'], requiresModules: [] },
  { placeholder: '__CONFIG_JS__', file: 'config.js', contract: ['ApiConfig'], requires: ['parseHeaders'], requiresModules: [] },
  { placeholder: '__HTTP_CLIENT_JS__', file: 'http-client.js', contract: ['createJsonClient'], requires: [], requiresModules: [] },
  {
    placeholder: '__LIBRARY_FILES_JS__',
    file: 'library-files.js',
    contract: ['FileLibrary'],
    requires: ['createJsonClient'],
    requiresModules: ['__HTTP_CLIENT_JS__']
  },
  {
    placeholder: '__SAVE_FILES_JS__',
    file: 'save-files.js',
    contract: ['SaveFiles'],
    requires: ['isPlainObject', 'createJsonClient'],
    requiresModules: ['__HTTP_CLIENT_JS__']
  },
  { placeholder: '__SAVE_STORE_JS__', file: 'save-store.js', contract: ['createSaveStore', 'defaultSavePolicy'], requires: ['isPlainObject'], requiresModules: [] },
  {
    placeholder: '__SCENARIO_JS__',
    file: 'scenario.js',
    contract: ['Scenario'],
    requires: ['str', 'oneLine', 'uniqueStrings', 'createLibraryEngine'],
    requiresModules: ['__CONFIG_JS__', '__LIBRARY_FILES_JS__']
  },
  {
    placeholder: '__SCENARIO_WORKFLOW_JS__',
    file: 'scenario/workflow.js',
    contract: ['ScenarioWorkflow'],
    requires: ['uid', 'nowIso', 'deepClone', 'clamp', 'intOr', 'slugify', 'uniqueStrings', 'normalizeBooks', 'createLibraryStore'],
    requiresModules: ['__SCENARIO_JS__']
  },
  {
    placeholder: '__CHARACTER_JS__',
    file: 'character.js',
    contract: ['Character'],
    requires: ['str', 'oneLine', 'uniqueStrings', 'isPlainObject', 'extractTag', 'createLibraryEngine'],
    requiresModules: ['__CONFIG_JS__', '__LIBRARY_FILES_JS__']
  },
  {
    placeholder: '__ADAPT_JS__',
    file: 'adapt.js',
    contract: ['Adapt'],
    requires: ['str', 'oneLine', 'clamp', 'extractTag'],
    requiresModules: ['__SCENARIO_JS__', '__CHARACTER_JS__']
  }
];

export function readWebModule(file) {
  const meta = WEB_MODULES.find((module) => module.file === file);
  const source = fs.readFileSync(path.join(WEB_JS, file), 'utf8');
  return { ...(meta || { file }), source };
}

export function readWebModules() {
  return WEB_MODULES.map((module) => readWebModule(module.file));
}
