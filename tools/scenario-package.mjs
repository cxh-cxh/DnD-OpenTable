/**
 * tools/scenario-package.mjs — read/write a scenario directory package.
 *
 * A package is:
 *   scenario.json
 *   dm/**.md|txt
 *   players/**.md|txt
 *
 * The JSON file stores the outline/metadata; the Markdown bodies are real
 * files. This module is shared by the scenario library store and the save
 * store so both use the same path checks and limits.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { LibraryError } from './library-error.mjs';

export const SCENARIO_META_FILE = 'scenario.json';
export const MAX_SCENARIO_FILES = 48;
export const MAX_SCENARIO_FILE_CHARS = 200000;
export const MAX_SCENARIO_TOTAL_CHARS = 500000;
export const MAX_SCENARIO_BYTES = 8 * 1024 * 1024;
export const MAX_SCENARIO_PATH_LENGTH = 240;

const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const WINDOWS_DEVICE_NAMES = new Set([
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9'
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Returns a normalized package-relative path, or '' when the path is unsafe.
 * Only `dm/` and `players/` Markdown/text files are allowed.
 */
export function safeScenarioFilePath(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_SCENARIO_PATH_LENGTH) return '';
  if (CONTROL_RE.test(value) || value.includes('\\') || value.includes(':')) return '';
  if (path.isAbsolute(value) || path.win32.isAbsolute(value)) return '';
  const segments = value.split('/');
  if (segments.length < 2) return '';
  if (segments[0] !== 'dm' && segments[0] !== 'players') return '';
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') return '';
    if (segment.startsWith('.')) return '';
    if (/[<>"|?*]/.test(segment)) return '';
    if (segment.endsWith('.') || segment.endsWith(' ')) return '';
    if (WINDOWS_DEVICE_NAMES.has(segment.split('.')[0].toLowerCase())) return '';
  }
  if (!/\.(md|txt)$/i.test(segments[segments.length - 1])) return '';
  return segments.join('/');
}

function resolveWithin(base, rel) {
  const target = path.resolve(base, ...rel.split('/'));
  const out = path.relative(base, target);
  if (!out || path.isAbsolute(out) || out === '..' || out.startsWith(`..${path.sep}`)) {
    throw new LibraryError('scenario file escapes the package directory', 400);
  }
  return target;
}

function normalizeFileBody(value, rel) {
  if (typeof value !== 'string') {
    throw new LibraryError(`scenario file is not text: ${rel}`, 422);
  }
  return value.replace(/^\uFEFF/, '').replace(/\u0000/g, '');
}

function normalizeFiles(raw) {
  if (raw == null) return {};
  if (!isPlainObject(raw)) throw new LibraryError('scenario files must be an object', 422);
  const files = {};
  let count = 0;
  let total = 0;
  for (const [rawPath, rawBody] of Object.entries(raw)) {
    const rel = safeScenarioFilePath(rawPath);
    if (!rel) throw new LibraryError(`unsafe scenario file path: ${rawPath}`, 422);
    if (count >= MAX_SCENARIO_FILES) {
      throw new LibraryError(`scenario package exceeds ${MAX_SCENARIO_FILES} files`, 413);
    }
    const body = normalizeFileBody(rawBody, rel);
    if (!body.trim()) continue;
    if (body.length > MAX_SCENARIO_FILE_CHARS) {
      throw new LibraryError(`scenario file exceeds ${MAX_SCENARIO_FILE_CHARS} characters: ${rel}`, 413);
    }
    if (total + body.length > MAX_SCENARIO_TOTAL_CHARS) {
      throw new LibraryError(`scenario package exceeds ${MAX_SCENARIO_TOTAL_CHARS} characters`, 413);
    }
    if (Object.keys(files).some((key) => key.toLowerCase() === rel.toLowerCase())) {
      throw new LibraryError(`scenario file path collides case-insensitively: ${rel}`, 422);
    }
    files[rel] = body;
    total += body.length;
    count += 1;
  }
  return files;
}

async function readMeta(dir, requireMeta) {
  const file = path.join(dir, SCENARIO_META_FILE);
  let text;
  try {
    const stat = await fs.lstat(file);
    if (stat.isSymbolicLink()) {
      throw new LibraryError('scenario.json must not be a symbolic link', 422);
    }
    if (!stat.isFile()) {
      throw new LibraryError('scenario.json is not a file', 422);
    }
    if (stat.size > MAX_SCENARIO_BYTES) {
      throw new LibraryError(`scenario.json exceeds the ${Math.round(MAX_SCENARIO_BYTES / (1024 * 1024))}MB limit`, 413);
    }
    text = await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') {
      if (requireMeta) throw new LibraryError(`scenario.json is missing in ${path.basename(dir)}`, 422);
      return null;
    }
    throw err;
  }
  let parsed;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new LibraryError(`invalid scenario.json in ${path.basename(dir)}`, 422);
  }
  if (!isPlainObject(parsed)) throw new LibraryError('scenario.json must be a JSON object', 422);
  return parsed;
}

async function walkFiles(dir, prefix, out, warnings) {
  let rootStat;
  try {
    rootStat = await fs.lstat(dir);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return;
    throw err;
  }
  if (rootStat.isSymbolicLink()) {
    warnings.push({ file: prefix, error: 'symbolic links are ignored' });
    return;
  }
  if (!rootStat.isDirectory()) return;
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
    if (name.startsWith('.') || name.includes('.tmp-') || name.endsWith('.tmp')) continue;
    const rel = `${prefix}/${name}`;
    if (entry.isSymbolicLink()) {
      warnings.push({ file: rel, error: 'symbolic links are ignored' });
      continue;
    }
    if (entry.isDirectory()) {
      await walkFiles(path.join(dir, name), rel, out, warnings);
      continue;
    }
    if (!entry.isFile()) continue;
    const safe = safeScenarioFilePath(rel);
    if (!safe) {
      warnings.push({ file: rel, error: 'unsupported scenario file path' });
      continue;
    }
    const stat = await fs.stat(path.join(dir, name));
    if (stat.size > MAX_SCENARIO_FILE_CHARS * 4) {
      throw new LibraryError(`scenario file exceeds ${MAX_SCENARIO_FILE_CHARS} characters: ${safe}`, 413);
    }
    const body = normalizeFileBody(await fs.readFile(path.join(dir, name), 'utf8'), safe);
    if (!body.trim()) continue;
    if (body.length > MAX_SCENARIO_FILE_CHARS) {
      throw new LibraryError(`scenario file exceeds ${MAX_SCENARIO_FILE_CHARS} characters: ${safe}`, 413);
    }
    if (Object.keys(out).length >= MAX_SCENARIO_FILES) {
      throw new LibraryError(`scenario package exceeds ${MAX_SCENARIO_FILES} files`, 413);
    }
    const total = Object.values(out).reduce((n, value) => n + value.length, 0);
    if (total + body.length > MAX_SCENARIO_TOTAL_CHARS) {
      throw new LibraryError(`scenario package exceeds ${MAX_SCENARIO_TOTAL_CHARS} characters`, 413);
    }
    if (Object.keys(out).some((key) => key.toLowerCase() === safe.toLowerCase())) {
      throw new LibraryError(`scenario file path collides case-insensitively: ${safe}`, 422);
    }
    out[safe] = body;
  }
}

/**
 * Reads a package. With `requireMeta: false`, a missing or invalid
 * `scenario.json` becomes a warning and the readable `.md` files are still
 * returned. Missing individual files become warnings; a package that exceeds
 * the size limits throws 413.
 */
export async function readScenarioPackage(dir, options = {}) {
  const requireMeta = options.requireMeta !== false;
  const warnings = [];
  let meta;
  try {
    meta = await readMeta(dir, requireMeta);
  } catch (err) {
    if (!requireMeta && err?.status === 422) {
      warnings.push({ file: SCENARIO_META_FILE, error: 'invalid scenario.json; readable files were kept' });
      meta = null;
    } else {
      throw err;
    }
  }
  if (!meta) meta = {};

  const inline = isPlainObject(meta.files) ? meta.files : null;
  const expected = Array.isArray(meta.fileList)
    ? meta.fileList.filter((rel) => typeof rel === 'string')
    : [];
  delete meta.files;
  delete meta.fileList;

  const files = {};
  await walkFiles(path.join(dir, 'dm'), 'dm', files, warnings);
  await walkFiles(path.join(dir, 'players'), 'players', files, warnings);

  for (const rel of expected) {
    if (!files[rel]) warnings.push({ file: rel, error: 'missing scenario file' });
  }

  if (!Object.keys(files).length && inline) {
    Object.assign(files, normalizeFiles(inline));
    warnings.push({ file: SCENARIO_META_FILE, error: 'inline files should be migrated to real files' });
  } else if (inline) {
    warnings.push({ file: SCENARIO_META_FILE, error: 'inline files are ignored because real files exist' });
  }

  const scenario = { ...meta, files };
  const bytes = Buffer.byteLength(JSON.stringify(scenario), 'utf8');
  if (bytes > MAX_SCENARIO_BYTES) {
    throw new LibraryError(`scenario package exceeds the ${Math.round(MAX_SCENARIO_BYTES / (1024 * 1024))}MB limit`, 413);
  }
  return { scenario, warnings };
}

function tempName(parent, prefix) {
  return path.join(
    parent,
    `.${prefix}-${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  );
}

/**
 * Writes a package through a temporary sibling and a directory swap. When
 * `replace` is false and the target exists, nothing is written.
 */
export async function writeScenarioPackage(dir, scenario, options = {}) {
  const replace = options.replace !== false;
  if (!isPlainObject(scenario)) throw new LibraryError('scenario must be a JSON object', 422);
  const files = normalizeFiles(scenario.files);
  const meta = { ...scenario, fileList: Object.keys(files).sort() };
  delete meta.files;
  const metaText = `${JSON.stringify(meta, null, 2)}\n`;
  const totalBytes = Buffer.byteLength(metaText, 'utf8') +
    Object.values(files).reduce((n, body) => n + Buffer.byteLength(body, 'utf8'), 0);
  if (totalBytes > MAX_SCENARIO_BYTES) {
    throw new LibraryError(`scenario package exceeds the ${Math.round(MAX_SCENARIO_BYTES / (1024 * 1024))}MB limit`, 413);
  }

  const parent = path.dirname(dir);
  await fs.mkdir(parent, { recursive: true });
  const temp = tempName(parent, 'scenario-tmp');
  await fs.mkdir(temp, { recursive: false });
  try {
    await fs.writeFile(path.join(temp, SCENARIO_META_FILE), metaText, 'utf8');
    for (const [rel, body] of Object.entries(files)) {
      const target = resolveWithin(temp, rel);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, body, 'utf8');
    }

    let previous = null;
    try {
      const stat = await fs.lstat(dir);
      if (stat.isSymbolicLink()) throw new LibraryError('scenario package target is a symbolic link', 422);
      if (!stat.isDirectory()) throw new LibraryError('scenario package target is not a directory', 422);
      if (!replace) {
        await fs.rm(temp, { recursive: true, force: true });
        return { written: false };
      }
      previous = tempName(parent, 'scenario-old');
      await fs.rename(dir, previous);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }

    try {
      await fs.rename(temp, dir);
    } catch (err) {
      if (previous) {
        await fs.rename(previous, dir).catch(() => {});
      }
      throw err;
    }
    if (previous) await fs.rm(previous, { recursive: true, force: true }).catch(() => {});
    return { written: true };
  } finally {
    await fs.rm(temp, { recursive: true, force: true }).catch(() => {});
  }
}

export async function removeScenarioPackage(dir) {
  await fs.rm(dir, { recursive: true, force: true });
}
