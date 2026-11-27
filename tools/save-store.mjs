/**
 * tools/save-store.mjs — pure Node storage for server-mode campaign saves.
 *
 * New saves are directory packages:
 *   saves/<path>/save.json
 *   saves/<path>/scenario/scenario.json
 *   saves/<path>/scenario/dm/**.md
 *   saves/<path>/scenario/players/**.md
 *
 * Legacy single-file saves (`saves/<path>.json`) stay readable. Writing to a
 * legacy path migrates it into a package, moves the old file into
 * `saves/.backups/<timestamp>/`, and returns the new directory path.
 *
 * A save is identified by its path relative to the `saves/` root. Paths are
 * validated and resolved inside the root; writes are atomic and never create
 * the `.initialized` marker — only `initSaves` does.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { LibraryError } from './library-error.mjs';
import {
  readScenarioPackage,
  writeScenarioPackage,
  removeScenarioPackage,
  SCENARIO_META_FILE
} from './scenario-package.mjs';

export { LibraryError };

export const MAX_SAVE_ITEM = 32 * 1024 * 1024;
export const MAX_SAVE_BODY = 32 * 1024 * 1024;
export const MAX_SAVE_FILES = 200;
export const MAX_SAVE_LIST = 256 * 1024 * 1024;

const MARKER = '.initialized';
const SAVE_FILE = 'save.json';
const SCENARIO_DIR = 'scenario';
const BACKUP_DIR = '.backups';
const JSON_EXT = '.json';
const TMP_MARK = '.tmp-';
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const MAX_REL_LENGTH = 512;

const WINDOWS_DEVICE_NAMES = new Set([
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9'
]);

let tmpCounter = 0;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validSegments(rel) {
  if (typeof rel !== 'string' || !rel || rel.length > MAX_REL_LENGTH) return null;
  if (CONTROL_RE.test(rel)) return null;
  if (rel.includes('\\') || rel.includes(':')) return null;
  if (path.isAbsolute(rel) || path.win32.isAbsolute(rel)) return null;
  const segments = rel.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') return null;
    if (segment.startsWith('.')) return null;
    if (segment.toLowerCase() === 'backups') return null;
    if (/[<>"|?*]/.test(segment)) return null;
    // Windows drops trailing dots/spaces, which would let two spellings alias.
    if (segment.endsWith('.') || segment.endsWith(' ')) return null;
    const stem = segment.split('.')[0].toLowerCase();
    if (WINDOWS_DEVICE_NAMES.has(stem)) return null;
  }
  return segments;
}

function resolveRelative(root, segments) {
  const base = path.resolve(String(root));
  const abs = path.resolve(base, ...segments);
  const out = path.relative(base, abs);
  if (!out || path.isAbsolute(out) || out === '..' || out.startsWith(`..${path.sep}`)) return null;
  return { abs, rel: out.split(path.sep).join('/') };
}

/**
 * Resolves a legacy single-file save path (`.json`) below `root`.
 */
export function safeSavePath(root, rel) {
  const segments = validSegments(rel);
  if (!segments) return null;
  const file = segments[segments.length - 1];
  if (!file.endsWith(JSON_EXT) || file.length <= JSON_EXT.length) return null;
  if (file.includes(TMP_MARK) || file.endsWith('.tmp')) return null;
  return resolveRelative(root, segments);
}

/**
 * Resolves a directory-package path below `root`. Directory paths cannot end
 * in `.json`; legacy save files use `safeSavePath` instead.
 */
export function safeSaveDir(root, rel) {
  const segments = validSegments(rel);
  if (!segments) return null;
  const last = segments[segments.length - 1];
  if (last.toLowerCase().endsWith(JSON_EXT)) return null;
  if (last.endsWith('.tmp') || last.includes(TMP_MARK)) return null;
  return resolveRelative(root, segments);
}

function requireSavePath(root, rel) {
  const safe = safeSavePath(root, rel);
  if (!safe) throw new LibraryError('invalid save path', 400);
  return safe;
}

function requireSaveDir(root, rel) {
  const safe = safeSaveDir(root, rel);
  if (!safe) throw new LibraryError('invalid save directory', 400);
  return safe;
}

/**
 * Returns the game stored in `data`, or `null` when the shape is unusable.
 * Accepts a `dnd-open-save` wrapper or a bare game (`dnd-open-game` /
 * `state` + `characters`). Normalization stays on the browser side.
 */
export function parseSaveData(data) {
  if (!isPlainObject(data)) return null;
  const game = data.format === 'dnd-open-save'
    ? (isPlainObject(data.game) ? data.game : null)
    : data;
  if (!game) return null;
  if (!isPlainObject(game.state) || !isPlainObject(game.characters)) return null;
  return game;
}

function positiveLimit(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function limits(options = {}) {
  return {
    maxItem: positiveLimit(options.maxItemBytes, MAX_SAVE_ITEM),
    maxFiles: positiveLimit(options.maxFiles, MAX_SAVE_FILES),
    maxList: positiveLimit(options.maxListBytes, MAX_SAVE_LIST)
  };
}

async function markerExists(dir) {
  try {
    await fs.access(path.join(dir, MARKER));
    return true;
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return false;
    throw err;
  }
}

async function pathExists(target) {
  try {
    await fs.access(target);
    return true;
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return false;
    throw err;
  }
}

async function assertDirectory(abs, rel) {
  let stat;
  try {
    stat = await fs.lstat(abs);
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
  if (stat.isSymbolicLink()) throw new LibraryError(`save directory is a symbolic link: ${rel}`, 422);
  if (!stat.isDirectory()) throw new LibraryError(`save path is not a directory: ${rel}`, 422);
  return true;
}

async function assertNoSymlinkAncestors(base, target, rel) {
  const root = path.resolve(String(base));
  const resolved = path.resolve(target);
  const relative = path.relative(root, resolved);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new LibraryError(`save path escapes the root: ${rel}`, 400);
  }
  let current = root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink()) {
        throw new LibraryError(`save path uses a symbolic link: ${rel}`, 422);
      }
    } catch (err) {
      if (err.code === 'ENOENT') break;
      throw err;
    }
  }
}

async function atomicWriteJson(target, text) {
  const dir = path.dirname(target);
  await fs.mkdir(dir, { recursive: true });
  tmpCounter += 1;
  const temp = path.join(
    dir,
    `.${path.basename(target)}${TMP_MARK}${process.pid}-${Date.now().toString(36)}-${tmpCounter}-${Math.random().toString(36).slice(2)}`
  );
  try {
    await fs.writeFile(temp, text, 'utf8');
    try {
      await fs.rename(temp, target);
    } catch {
      // Windows can refuse to replace an existing file; drop the target and retry.
      try {
        await fs.rm(target, { force: true });
        await fs.rename(temp, target);
      } catch {
        // Last resort: direct write, still keeping the temp cleanup below.
        await fs.writeFile(target, text, 'utf8');
      }
    }
  } finally {
    await fs.rm(temp, { force: true }).catch(() => {});
  }
}

async function readJsonObject(file) {
  const text = await fs.readFile(file, 'utf8');
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new LibraryError(`invalid JSON in ${path.basename(file)}`, 422);
  }
}

async function readGameFile(file, rel, maxItem) {
  let stat;
  try {
    stat = await fs.stat(file);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  if (!stat.isFile()) throw new LibraryError(`save path is not a file: ${rel}`, 422);
  if (stat.size > maxItem) {
    throw new LibraryError(`save file exceeds the item size limit: ${rel}`, 413);
  }
  const parsed = await readJsonObject(file);
  const game = parseSaveData(parsed);
  if (!game) throw new LibraryError(`not a dnd-open-save or game object: ${rel}`, 422);
  return game;
}

function scenarioDirFor(dirAbs) {
  return path.join(dirAbs, SCENARIO_DIR);
}

async function hydrateScenario(game, dirAbs, rel, warnings) {
  const sdir = scenarioDirFor(dirAbs);
  let stat;
  try {
    stat = await fs.lstat(sdir);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') {
      if (isPlainObject(game?.scenario) && !isPlainObject(game.scenario.files)) {
        warnings.push({ path: rel, error: 'scenario directory is missing' });
      }
      return;
    }
    throw err;
  }
  if (stat.isSymbolicLink()) {
    warnings.push({ path: `${rel}/${SCENARIO_DIR}`, error: 'scenario directory is a symbolic link' });
    return;
  }
  if (!stat.isDirectory()) {
    warnings.push({ path: `${rel}/${SCENARIO_DIR}`, error: 'scenario path is not a directory' });
    return;
  }
  try {
    if (!(await pathExists(path.join(sdir, SCENARIO_META_FILE)))) {
      warnings.push({ path: `${rel}/${SCENARIO_DIR}/${SCENARIO_META_FILE}`, error: 'scenario.json is missing' });
    }
    const result = await readScenarioPackage(sdir, { requireMeta: false });
    if (result.scenario) {
      if (isPlainObject(game.scenario)) {
        game.scenario.files = result.scenario.files;
      } else if (Object.keys(result.scenario.files).length) {
        game.scenario = result.scenario;
      }
    }
    for (const warning of result.warnings) {
      warnings.push({ path: `${rel}/${SCENARIO_DIR}/${warning.file}`, error: warning.error });
    }
  } catch (err) {
    warnings.push({ path: `${rel}/${SCENARIO_DIR}`, error: err.message });
  }
}

async function collectSaveEntries(dir, prefix, out, insidePackage = false) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return;
    throw err;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const name = entry.name;
    if (name.startsWith('.')) continue;
    const rel = prefix ? `${prefix}/${name}` : name;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (name.toLowerCase() === 'backups') continue;
      const packageFile = path.join(dir, name, SAVE_FILE);
      if (await pathExists(packageFile)) {
        out.push({ path: rel, kind: 'package' });
        await collectSaveEntries(path.join(dir, name), rel, out, true);
        continue;
      }
      if (name === SCENARIO_DIR) continue;
      await collectSaveEntries(path.join(dir, name), rel, out, insidePackage);
      continue;
    }
    if (!entry.isFile()) continue;
    if (!name.endsWith(JSON_EXT)) continue;
    if (insidePackage && name === SAVE_FILE) continue;
    if (name.includes(TMP_MARK) || name.endsWith('.tmp')) continue;
    out.push({ path: rel, kind: 'legacy' });
  }
}

/**
 * Lists every readable save below `root`. Packages only read `save.json`;
 * scenario files are loaded by `readSave`.
 */
export async function listSaves(root, options = {}) {
  const base = path.resolve(String(root));
  const { maxItem, maxFiles, maxList } = limits(options);

  const entries = [];
  await collectSaveEntries(base, '', entries);

  const packagePaths = new Set(entries.filter((entry) => entry.kind === 'package').map((entry) => entry.path));
  const initialized = await markerExists(base);
  const items = [];
  const warnings = [];
  let truncated = false;
  let totalBytes = 0;

  for (const entry of entries) {
    if (items.length >= maxFiles) {
      truncated = true;
      break;
    }
    const rel = entry.path;
    if (entry.kind === 'package' && /\.json$/i.test(rel)) {
      warnings.push({ path: rel, error: 'package directory names cannot end with .json' });
      continue;
    }
    if (entry.kind === 'legacy') {
      const stem = rel.slice(0, -JSON_EXT.length);
      if (packagePaths.has(stem)) {
        warnings.push({ path: rel, error: 'ignored because a package with the same path exists' });
        continue;
      }
    }
    try {
      const target = entry.kind === 'package'
        ? path.join(base, ...rel.split('/'), SAVE_FILE)
        : path.join(base, ...rel.split('/'));
      await assertNoSymlinkAncestors(base, target, rel);
      const game = entry.kind === 'package'
        ? await readGameFile(target, `${rel}/${SAVE_FILE}`, maxItem)
        : await readGameFile(target, rel, maxItem);
      if (!game) {
        warnings.push({ path: rel, error: 'save not found' });
        continue;
      }
      const item = { path: rel, game };
      const size = Buffer.byteLength(JSON.stringify(item), 'utf8');
      if (totalBytes + size > maxList) {
        warnings.push({ path: rel, error: 'save list exceeds the list size limit' });
        truncated = true;
        break;
      }
      totalBytes += size;
      items.push(item);
    } catch (err) {
      if (err instanceof LibraryError && err.status === 413) {
        warnings.push({ path: rel, error: err.message });
        continue;
      }
      if (err instanceof LibraryError) {
        warnings.push({ path: rel, error: err.message });
        continue;
      }
      warnings.push({ path: rel, error: `could not read save file${err.code ? ` (${err.code})` : ''}` });
    }
  }

  return { initialized, items, warnings, truncated };
}

/** Reads one save; returns `null` when it does not exist. */
export async function readSave(root, rel, options = {}) {
  const { maxItem } = limits(options);
  const warnings = [];

  if (String(rel).endsWith(JSON_EXT)) {
    const legacy = requireSavePath(root, rel);
    await assertNoSymlinkAncestors(root, legacy.abs, legacy.rel);
    const alias = safeSaveDir(root, rel.slice(0, -JSON_EXT.length));
    if (alias) {
      const aliasFile = path.join(alias.abs, SAVE_FILE);
      if (await pathExists(aliasFile)) {
        await assertDirectory(alias.abs, alias.rel);
        await assertNoSymlinkAncestors(root, aliasFile, alias.rel);
        const game = await readGameFile(aliasFile, `${alias.rel}/${SAVE_FILE}`, maxItem);
        if (!game) return null;
        await hydrateScenario(game, alias.abs, alias.rel, warnings);
        return { path: alias.rel, game, warnings };
      }
    }
    const game = await readGameFile(legacy.abs, legacy.rel, maxItem);
    if (!game) return null;
    // A legacy flat file keeps its inline files. Only a same-stem directory
    // with a `scenario/` subdirectory is treated as its package.
    const stemRel = legacy.rel.replace(/\.json$/i, '');
    const stemDir = path.join(path.dirname(legacy.abs), path.basename(legacy.abs).replace(/\.json$/i, ''));
    if (await pathExists(path.join(stemDir, SCENARIO_DIR))) {
      await assertNoSymlinkAncestors(root, path.join(stemDir, SCENARIO_DIR), stemRel);
      await hydrateScenario(game, stemDir, stemRel, warnings);
    }
    return { path: legacy.rel, game, warnings };
  }

  const dir = requireSaveDir(root, rel);
  await assertDirectory(dir.abs, dir.rel);
  const saveFile = path.join(dir.abs, SAVE_FILE);
  await assertNoSymlinkAncestors(root, saveFile, dir.rel);
  const game = await readGameFile(saveFile, `${dir.rel}/${SAVE_FILE}`, maxItem);
  if (!game) return null;
  await hydrateScenario(game, dir.abs, dir.rel, warnings);
  return { path: dir.rel, game, warnings };
}

async function backupLegacy(root, legacyRel, legacyAbs) {
  const base = path.resolve(String(root));
  const token = `${Date.now().toString(36)}-${process.pid}`;
  const backupDir = path.join(base, BACKUP_DIR, token);
  const backup = path.join(backupDir, ...legacyRel.split('/'));
  try {
    await fs.mkdir(path.dirname(backup), { recursive: true });
    await fs.rename(legacyAbs, backup);
    return { ok: true, path: `${BACKUP_DIR}/${token}/${legacyRel}` };
  } catch {
    return { ok: false, path: '' };
  }
}

/**
 * Writes a save package. Legacy `.json` requests migrate to `<path>/save.json`.
 * Scenario files are written before `save.json`; an existing package never has
 * its `scenario/` rewritten.
 */
export async function writeSave(root, rel, data, options = {}) {
  const { maxItem } = limits(options);
  if (!parseSaveData(data)) {
    throw new LibraryError('save must be a dnd-open-save wrapper or a game with state and characters', 422);
  }

  let legacy = null;
  let dir;
  if (String(rel).endsWith(JSON_EXT)) {
    legacy = requireSavePath(root, rel);
    dir = requireSaveDir(root, rel.slice(0, -JSON_EXT.length));
  } else {
    dir = requireSaveDir(root, rel);
  }
  await assertDirectory(dir.abs, dir.rel);
  await assertNoSymlinkAncestors(root, dir.abs, dir.rel);

  const copy = structuredClone(data);
  const game = parseSaveData(copy);
  const scenario = isPlainObject(game.scenario) ? game.scenario : null;
  const scenarioFiles = scenario && isPlainObject(scenario.files) ? scenario.files : {};
  const hasScenarioFiles = Object.keys(scenarioFiles).length > 0;
  const saveFile = path.join(dir.abs, SAVE_FILE);
  const existingPackage = await pathExists(saveFile);
  const existingScenarioDir = await pathExists(scenarioDirFor(dir.abs));
  const warnings = [];

  if (hasScenarioFiles && (!existingPackage || !existingScenarioDir)) {
    await writeScenarioPackage(scenarioDirFor(dir.abs), scenario, { replace: true });
  }
  if (scenario) delete scenario.files;

  const text = JSON.stringify(copy);
  if (text === undefined) throw new LibraryError('save is not serializable', 422);
  if (Buffer.byteLength(text, 'utf8') > maxItem) {
    throw new LibraryError('save file exceeds the item size limit', 413);
  }

  await fs.mkdir(dir.abs, { recursive: true });
  await assertNoSymlinkAncestors(root, saveFile, dir.rel);
  await atomicWriteJson(saveFile, text);

  if (legacy) {
    if (await pathExists(legacy.abs)) {
      const backup = await backupLegacy(root, legacy.rel, legacy.abs);
      if (!backup.ok) {
        warnings.push({ path: legacy.rel, error: 'legacy save was not backed up; the old file is still present' });
      }
    }
  }

  return { path: dir.rel, warnings };
}

/** Deletes one save package or legacy file; `removed:false` when already gone. */
export async function deleteSave(root, rel) {
  if (String(rel).endsWith(JSON_EXT)) {
    const legacy = requireSavePath(root, rel);
    await assertNoSymlinkAncestors(root, legacy.abs, legacy.rel);
    let removed = false;
    let stat = null;
    try {
      stat = await fs.lstat(legacy.abs);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    if (stat) {
      if (stat.isSymbolicLink()) throw new LibraryError('save path is a symbolic link', 422);
      if (!stat.isFile()) throw new LibraryError(`save path is not a file: ${legacy.rel}`, 422);
      await fs.unlink(legacy.abs);
      removed = true;
    }
    const alias = safeSaveDir(root, rel.slice(0, -JSON_EXT.length));
    if (alias) {
      const aliasFile = path.join(alias.abs, SAVE_FILE);
      if (await pathExists(aliasFile)) {
        await removeScenarioPackage(alias.abs);
        removed = true;
      }
    }
    return { removed };
  }

  const dir = requireSaveDir(root, rel);
  await assertNoSymlinkAncestors(root, dir.abs, dir.rel);
  let removed = false;
  try {
    const stat = await fs.lstat(dir.abs);
    if (stat.isSymbolicLink()) throw new LibraryError('save directory is a symbolic link', 422);
    if (!stat.isDirectory()) throw new LibraryError(`save path is not a directory: ${dir.rel}`, 422);
    await removeScenarioPackage(dir.abs);
    removed = true;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const legacyFile = `${dir.abs}${JSON_EXT}`;
  try {
    await fs.unlink(legacyFile);
    removed = true;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  return { removed };
}

/** Creates the one-time migration marker; idempotent. */
export async function initSaves(root) {
  const base = path.resolve(String(root));
  await fs.mkdir(base, { recursive: true });
  try {
    await fs.writeFile(path.join(base, MARKER), '', { flag: 'wx' });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  return { ok: true };
}
