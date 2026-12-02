/**
 * tools/save-store.mjs — pure Node storage for server-mode campaign saves.
 *
 * A save is identified by its path relative to the `saves/` root, so a game id
 * may live in several files. Paths are validated and resolved inside the root;
 * writes are atomic (temp file + rename) and never create the `.initialized`
 * marker — only `initSaves` does.
 *
 * The HTTP adapter (`tools/save-http.mjs`) owns loopback/same-origin checks and
 * body limits; this module only validates paths, shapes and sizes.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { LibraryError } from './library-store.mjs';

export { LibraryError };

export const MAX_SAVE_ITEM = 32 * 1024 * 1024;
export const MAX_SAVE_BODY = 32 * 1024 * 1024;
export const MAX_SAVE_FILES = 200;
export const MAX_SAVE_LIST = 256 * 1024 * 1024;

const MARKER = '.initialized';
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

/**
 * Resolves a relative save path below `root`.
 *
 * Returns `{ abs, rel }` with a forward-slash relative path, or `null` when the
 * path is unsafe: absolute paths, backslashes, drive letters/ADS colons,
 * control characters, `..`/`.` segments, dotfiles, `backups/`, temp files or
 * anything that is not a `.json` file.
 */
export function safeSavePath(root, rel) {
  if (typeof rel !== 'string' || !rel || rel.length > MAX_REL_LENGTH) return null;
  if (CONTROL_RE.test(rel)) return null;
  if (rel.includes('\\') || rel.includes(':')) return null;
  if (path.isAbsolute(rel) || path.win32.isAbsolute(rel)) return null;

  const segments = rel.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') return null;
    if (segment.startsWith('.')) return null;
    if (segment.toLowerCase() === 'backups') return null;
    // Windows drops trailing dots/spaces, which would let two spellings alias.
    if (segment.endsWith('.') || segment.endsWith(' ')) return null;
    const stem = segment.split('.')[0].toLowerCase();
    if (WINDOWS_DEVICE_NAMES.has(stem)) return null;
  }

  const file = segments[segments.length - 1];
  if (!file.endsWith(JSON_EXT) || file.length <= JSON_EXT.length) return null;
  if (file.includes(TMP_MARK) || file.endsWith('.tmp')) return null;

  const base = path.resolve(String(root));
  const abs = path.resolve(base, ...segments);
  const out = path.relative(base, abs);
  if (!out || path.isAbsolute(out) || out === '..' || out.startsWith(`..${path.sep}`)) return null;

  return { abs, rel: out.split(path.sep).join('/') };
}

function requireSavePath(root, rel) {
  const safe = safeSavePath(root, rel);
  if (!safe) throw new LibraryError('invalid save path', 400);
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

async function collectSaveFiles(dir, prefix, out) {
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
    // Dotfiles/dot-directories cover `.initialized` and our own temp files.
    if (name.startsWith('.')) continue;
    const rel = prefix ? `${prefix}/${name}` : name;

    if (entry.isDirectory()) {
      if (name.toLowerCase() === 'backups') continue;
      await collectSaveFiles(path.join(dir, name), rel, out);
      continue;
    }
    if (!entry.isFile()) continue;
    if (!name.endsWith(JSON_EXT)) continue;
    if (name.includes(TMP_MARK) || name.endsWith('.tmp')) continue;
    out.push(rel);
  }
}

/**
 * Lists every readable save below `root`.
 *
 * `options` exists for tests to shrink the limits; production callers pass
 * nothing and get the constants above. Files past `maxFiles`, or the item that
 * would push the serialized list past `maxListBytes`, set `truncated` instead
 * of failing the whole listing. Broken files become relative-path warnings.
 */
export async function listSaves(root, options = {}) {
  const base = path.resolve(String(root));
  const { maxItem, maxFiles, maxList } = limits(options);

  const names = [];
  await collectSaveFiles(base, '', names);

  const initialized = await markerExists(base);
  const items = [];
  const warnings = [];
  let truncated = names.length > maxFiles;
  let totalBytes = 0;

  for (const rel of names.slice(0, maxFiles)) {
    const abs = path.join(base, ...rel.split('/'));
    try {
      const stat = await fs.stat(abs);
      if (!stat.isFile()) {
        warnings.push({ path: rel, error: 'not a file' });
        continue;
      }
      if (stat.size > maxItem) {
        warnings.push({ path: rel, error: 'save file exceeds the item size limit' });
        continue;
      }
      const text = await fs.readFile(abs, 'utf8');
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        warnings.push({ path: rel, error: 'invalid JSON' });
        continue;
      }
      const game = parseSaveData(parsed);
      if (!game) {
        warnings.push({ path: rel, error: 'not a dnd-open-save or game object' });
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
      if (err instanceof LibraryError) throw err;
      // Never echo fs messages: they can contain absolute paths.
      warnings.push({ path: rel, error: `could not read save file${err.code ? ` (${err.code})` : ''}` });
    }
  }

  return { initialized, items, warnings, truncated };
}

/** Reads one save; returns `null` when the file does not exist. */
export async function readSave(root, rel, options = {}) {
  const safe = requireSavePath(root, rel);
  const { maxItem } = limits(options);

  let stat;
  try {
    stat = await fs.stat(safe.abs);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  if (!stat.isFile()) {
    throw new LibraryError(`save path is not a file: ${safe.rel}`, 422);
  }
  if (stat.size > maxItem) {
    throw new LibraryError(`save file exceeds the item size limit: ${safe.rel}`, 413);
  }

  let text;
  let parsed;
  try {
    text = await fs.readFile(safe.abs, 'utf8');
    parsed = JSON.parse(text);
  } catch (err) {
    if (err instanceof SyntaxError) {
      throw new LibraryError(`invalid JSON in ${safe.rel}`, 422);
    }
    throw err;
  }
  const game = parseSaveData(parsed);
  if (!game) {
    throw new LibraryError(`not a dnd-open-save or game object: ${safe.rel}`, 422);
  }
  return { path: safe.rel, game };
}

/**
 * Writes a wrapper or bare game atomically. Creates missing parent directories
 * below the root, but never the `.initialized` marker.
 */
export async function writeSave(root, rel, data, options = {}) {
  const safe = requireSavePath(root, rel);
  const { maxItem } = limits(options);

  if (!parseSaveData(data)) {
    throw new LibraryError('save must be a dnd-open-save wrapper or a game with state and characters', 422);
  }
  let text;
  try {
    text = JSON.stringify(data);
  } catch {
    throw new LibraryError('save is not serializable', 422);
  }
  if (text === undefined) throw new LibraryError('save is not serializable', 422);
  if (Buffer.byteLength(text, 'utf8') > maxItem) {
    throw new LibraryError('save file exceeds the item size limit', 413);
  }

  const dir = path.dirname(safe.abs);
  await fs.mkdir(dir, { recursive: true });
  tmpCounter += 1;
  const temp = path.join(
    dir,
    `.${path.basename(safe.abs)}${TMP_MARK}${process.pid}-${Date.now().toString(36)}-${tmpCounter}-${Math.random().toString(36).slice(2)}`
  );

  try {
    await fs.writeFile(temp, text, 'utf8');
    try {
      await fs.rename(temp, safe.abs);
    } catch {
      // Windows can refuse to replace an existing file; drop the target and retry.
      try {
        await fs.rm(safe.abs, { force: true });
        await fs.rename(temp, safe.abs);
      } catch {
        // Last resort: direct write, still keeping the temp cleanup below.
        await fs.writeFile(safe.abs, text, 'utf8');
      }
    }
  } finally {
    await fs.rm(temp, { force: true }).catch(() => {});
  }

  return { path: safe.rel };
}

/** Deletes one save; `removed:false` when it is already gone. */
export async function deleteSave(root, rel) {
  const safe = requireSavePath(root, rel);
  try {
    await fs.unlink(safe.abs);
    return { removed: true };
  } catch (err) {
    if (err.code === 'ENOENT') return { removed: false };
    if (err.code === 'EISDIR' || err.code === 'EPERM') {
      let isDirectory = false;
      try {
        isDirectory = (await fs.stat(safe.abs)).isDirectory();
      } catch {
        // Keep the original error below when the path vanished meanwhile.
      }
      if (isDirectory) throw new LibraryError(`save path is not a file: ${safe.rel}`, 422);
    }
    throw err;
  }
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
