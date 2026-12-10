/**
 * tools/worlds.mjs — read built-in world packs and inject them into core.
 *
 * Built-in packs live in `library/worlds/<id>/`:
 *   world.json      id / name / subtitle / license / attribution
 *   worldview.md    the prompt block text
 *
 * `readWorlds()` is read-only and used by build.mjs and the test harness
 * through tools/bundles.mjs, so every entry point sees the same packs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORLDS_DIR = path.join(ROOT, 'library', 'worlds');
const DEFAULT_ID = 'duanji';
const PLACEHOLDER = '__BUILTIN_WORLDS__';

function fail(message) {
  throw new Error(`worlds: ${message}`);
}

function normalizeText(text) {
  return String(text || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n$/, '');
}

function validateWorld(world, folder) {
  if (!world || typeof world !== 'object' || Array.isArray(world)) fail(`${folder}/world.json must be an object`);
  if (!world.id || typeof world.id !== 'string') fail(`${folder}/world.json is missing id`);
  if (world.id !== folder) fail(`${folder}/world.json id "${world.id}" does not match its folder`);
  if (!/^[a-z0-9][a-z0-9._-]{0,119}$/.test(world.id)) fail(`${folder}/world.json has an invalid id`);
  if (!world.name || typeof world.name !== 'string') fail(`${folder}/world.json is missing name`);
  if (world.license != null && typeof world.license !== 'string') fail(`${folder}/world.json license must be a string`);
  if (world.attribution != null && typeof world.attribution !== 'string') fail(`${folder}/world.json attribution must be a string`);
}

export function readWorlds() {
  if (!fs.existsSync(WORLDS_DIR)) fail(`directory not found: ${WORLDS_DIR}`);
  const packs = [];
  const seen = new Set();
  for (const folder of fs.readdirSync(WORLDS_DIR).sort()) {
    const dir = path.join(WORLDS_DIR, folder);
    if (!fs.statSync(dir).isDirectory()) continue;
    const file = path.join(dir, 'world.json');
    if (!fs.existsSync(file)) continue;
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    } catch (e) {
      fail(`${folder}/world.json is not valid JSON: ${e.message}`);
    }
    validateWorld(raw, folder);
    if (seen.has(raw.id)) fail(`duplicate world id: ${raw.id}`);
    seen.add(raw.id);
    const promptFile = path.join(dir, 'worldview.md');
    if (!fs.existsSync(promptFile)) fail(`missing ${folder}/worldview.md`);
    const worldview = normalizeText(fs.readFileSync(promptFile, 'utf8')).trim();
    if (!worldview) fail(`${folder}/worldview.md is empty`);
    if (worldview.length > 2000) fail(`${folder}/worldview.md is too long (${worldview.length} characters; max 2000)`);
    packs.push({
      format: raw.format || 'dnd-open-world',
      version: raw.version || 1,
      id: raw.id,
      name: raw.name,
      subtitle: raw.subtitle || '',
      license: raw.license || '',
      attribution: raw.attribution || '',
      worldview
    });
  }
  if (!packs.length) fail(`no world packs found in ${WORLDS_DIR}`);
  if (!packs.some((pack) => pack.id === DEFAULT_ID)) fail(`default world pack "${DEFAULT_ID}" is missing`);
  packs.sort((a, b) => {
    if (a.id === DEFAULT_ID) return -1;
    if (b.id === DEFAULT_ID) return 1;
    return a.id.localeCompare(b.id);
  });
  return packs;
}

export function injectWorlds(source, packs) {
  if (!source.includes(PLACEHOLDER)) return source;
  const json = JSON.stringify(packs || [])
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return source.split(PLACEHOLDER).join(json);
}

export { DEFAULT_ID, PLACEHOLDER, WORLDS_DIR };
