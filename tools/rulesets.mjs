/**
 * tools/rulesets.mjs — read built-in ruleset packs and inject them into core.
 *
 * Built-in packs live in `library/rulesets/<id>/`:
 *   ruleset.json      declarative ruleset metadata
 *   prompts/*.md      prompt fragments referenced by ruleset.json
 *
 * `readRulesets()` is intentionally read-only. It is used by build.mjs,
 * `loadCore()` and `tools/import-original.mjs` through `tools/bundles.mjs`, so
 * every entry point sees the same packs. User-authored rulesets are out of
 * scope for now.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RULESET_DIR = path.join(ROOT, 'library', 'rulesets');
const DEFAULT_ID = 'dnd5e';
const PLACEHOLDER = '__BUILTIN_RULESETS__';

function fail(message) {
  throw new Error(`rulesets: ${message}`);
}

function normalizeText(text) {
  return String(text || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n$/, '');
}

function safePromptPath(dir, relative) {
  const root = path.resolve(dir);
  const file = path.resolve(root, String(relative || ''));
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (!file.startsWith(prefix)) fail(`prompt path escapes the pack: ${relative}`);
  return file;
}

function readPromptFiles(dir, raw) {
  const out = {};
  for (const [role, relative] of Object.entries(raw || {})) {
    const file = safePromptPath(dir, relative);
    if (!fs.existsSync(file)) fail(`missing prompt "${role}" for ${raw.id || dir}: ${relative}`);
    out[role] = normalizeText(fs.readFileSync(file, 'utf8'));
  }
  return out;
}

function validatePack(pack, folder) {
  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) fail(`${folder}/ruleset.json must be an object`);
  if (!pack.id || typeof pack.id !== 'string') fail(`${folder}/ruleset.json is missing id`);
  if (pack.id !== folder) fail(`${folder}/ruleset.json id "${pack.id}" does not match its folder`);
  if (!pack.name || typeof pack.name !== 'string') fail(`${pack.id}/ruleset.json is missing name`);
  if (!Array.isArray(pack.attributes) || !pack.attributes.length) fail(`${pack.id}/ruleset.json needs attributes[]`);
  const keys = new Set();
  for (const attr of pack.attributes) {
    if (!attr || typeof attr.key !== 'string' || !attr.key) fail(`${pack.id}: every attribute needs a key`);
    if (keys.has(attr.key)) fail(`${pack.id}: duplicate attribute "${attr.key}"`);
    keys.add(attr.key);
  }
  if (pack.skills != null && (typeof pack.skills !== 'object' || Array.isArray(pack.skills))) {
    fail(`${pack.id}: skills must be an object`);
  }
  if (pack.hitDice != null && (typeof pack.hitDice !== 'object' || Array.isArray(pack.hitDice))) {
    fail(`${pack.id}: hitDice must be an object`);
  }
  if (pack.progression != null && !Array.isArray(pack.progression.xpThresholds)) {
    fail(`${pack.id}: progression.xpThresholds must be an array`);
  }
  if (!pack.prompts || typeof pack.prompts !== 'object' || !pack.prompts.dm) {
    fail(`${pack.id}: prompts.dm is required`);
  }
}

export function readRulesets() {
  if (!fs.existsSync(RULESET_DIR)) fail(`directory not found: ${RULESET_DIR}`);
  const packs = [];
  for (const folder of fs.readdirSync(RULESET_DIR).sort()) {
    const dir = path.join(RULESET_DIR, folder);
    if (!fs.statSync(dir).isDirectory()) continue;
    const file = path.join(dir, 'ruleset.json');
    if (!fs.existsSync(file)) continue;
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    } catch (e) {
      fail(`${folder}/ruleset.json is not valid JSON: ${e.message}`);
    }
    validatePack(raw, folder);
    raw.prompts = readPromptFiles(dir, raw.prompts);
    packs.push(raw);
  }
  if (!packs.length) fail(`no ruleset packs found in ${RULESET_DIR}`);
  packs.sort((a, b) => {
    if (a.id === DEFAULT_ID) return -1;
    if (b.id === DEFAULT_ID) return 1;
    return a.id.localeCompare(b.id);
  });
  return packs;
}

export function injectRulesets(source, packs) {
  if (!source.includes(PLACEHOLDER)) return source;
  const json = JSON.stringify(packs || [])
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return source.split(PLACEHOLDER).join(json);
}

export { DEFAULT_ID, PLACEHOLDER, RULESET_DIR };
