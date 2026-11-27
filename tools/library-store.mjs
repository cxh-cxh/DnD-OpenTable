import fs from 'node:fs/promises';
import path from 'node:path';
import { LibraryError } from './library-error.mjs';
import { readScenarioPackage, writeScenarioPackage, removeScenarioPackage } from './scenario-package.mjs';

export { LibraryError };

export const KINDS = Object.freeze(['characters', 'scenarios']);

export const MAX_LIBRARY_ITEM = 8 * 1024 * 1024;
export const MAX_LIBRARY_LIST = 64 * 1024 * 1024;
export const MAX_LIBRARY_ITEMS = 500;

const ID_RE = /^[a-z0-9][a-z0-9._-]{0,120}$/;
const RESERVED_IDS = new Set(['init']);
const WINDOWS_DEVICE_NAMES = new Set([
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9'
]);
const MARKER = '.initialized';
const JSON_EXT = '.json';
const TMP_MARK = '.tmp-';

let tmpCounter = 0;

export function safeId(id) {
  if (typeof id !== 'string') return null;
  if (!ID_RE.test(id)) return null;
  if (RESERVED_IDS.has(id)) return null;
  // Windows maps CON, CON.txt, COM1.backup, ... to devices regardless of extension.
  if (WINDOWS_DEVICE_NAMES.has(id.split('.')[0])) return null;
  return id;
}

export function kindDir(root, kind) {
  if (!KINDS.includes(kind)) throw new LibraryError(`unknown library kind: ${kind}`, 400);
  return path.resolve(String(root), kind);
}

/**
 * Resolves a path below `dir`, rejecting anything that escapes it. `safeId`
 * already forbids separators, so this is defense in depth for read/write/delete.
 */
export function confinedPath(dir, target) {
  const base = path.resolve(String(dir));
  const resolved = path.resolve(base, String(target));
  const rel = path.relative(base, resolved);
  if (!rel || path.isAbsolute(rel) || rel === '..' || rel.startsWith(`..${path.sep}`)) {
    throw new LibraryError('library path escapes its kind directory', 400);
  }
  return resolved;
}

export function itemPath(dir, id) {
  const safe = safeId(id);
  if (!safe) throw new LibraryError(`invalid library id: ${id}`, 400);
  return confinedPath(dir, `${safe}${JSON_EXT}`);
}

/** Directory package target for a scenario id. */
export function scenarioPackagePath(dir, id) {
  const safe = safeId(id);
  if (!safe) throw new LibraryError(`invalid library id: ${id}`, 400);
  return confinedPath(dir, safe);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validatePayload(kind, data) {
  if (!KINDS.includes(kind)) throw new LibraryError(`unknown library kind: ${kind}`, 422);
  if (!isPlainObject(data)) throw new LibraryError('library item must be a JSON object', 422);

  if (kind === 'characters') {
    if (data.format === 'dnd-open-character' && Object.prototype.hasOwnProperty.call(data, 'character')) {
      if (!isPlainObject(data.character)) {
        throw new LibraryError('character wrapper must contain a character object', 422);
      }
      return data.character;
    }
    if (data.name !== undefined && data.name !== null) return data;
    throw new LibraryError('character must have a name', 422);
  }

  if (data.format === 'dnd-open-scenario' && Object.prototype.hasOwnProperty.call(data, 'scenario')) {
    if (!isPlainObject(data.scenario)) {
      throw new LibraryError('scenario wrapper must contain a scenario object', 422);
    }
    return data.scenario;
  }
  if (data.title !== undefined && data.title !== null) return data;
  if (isPlainObject(data.files)) return data;
  throw new LibraryError('scenario must have a title or files', 422);
}

async function markerExists(dir) {
  try {
    await fs.access(path.join(dir, MARKER));
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
}

export async function listKind(root, kind) {
  const dir = kindDir(root, kind);
  if (kind === 'scenarios') return listScenarioKind(dir);

  let names;
  try {
    names = await fs.readdir(dir);
  } catch (err) {
    if (err.code === 'ENOENT') {
      return { initialized: false, items: [], warnings: [], truncated: false };
    }
    throw err;
  }

  const initialized = await markerExists(dir);
  const files = names
    .filter((name) => !name.startsWith('.') && name.endsWith(JSON_EXT))
    .sort();

  const items = [];
  const warnings = [];
  let truncated = false;
  let totalBytes = 0;

  for (const file of files) {
    if (items.length >= MAX_LIBRARY_ITEMS) {
      truncated = true;
      break;
    }
    const id = safeId(file.slice(0, -JSON_EXT.length));
    if (!id) {
      warnings.push({ file, error: 'invalid file name' });
      continue;
    }
    const full = path.join(dir, file);
    try {
      const stat = await fs.stat(full);
      if (!stat.isFile()) {
        warnings.push({ file, error: 'not a file' });
        continue;
      }
      if (stat.size > MAX_LIBRARY_ITEM) {
        warnings.push({ file, error: 'file exceeds the 8MB item limit' });
        continue;
      }
      const text = await fs.readFile(full, 'utf8');
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        warnings.push({ file, error: 'invalid JSON' });
        continue;
      }
      let item;
      try {
        item = validatePayload(kind, parsed);
      } catch (err) {
        if (!(err instanceof LibraryError)) throw err;
        warnings.push({ file, error: err.message });
        continue;
      }
      totalBytes += Buffer.byteLength(JSON.stringify({ id, item }), 'utf8');
      if (totalBytes > MAX_LIBRARY_LIST) {
        throw new LibraryError('library list exceeds the 64MB limit', 413);
      }
      items.push({ id, item });
    } catch (err) {
      if (err instanceof LibraryError) throw err;
      warnings.push({ file, error: err.message });
    }
  }

  return { initialized, items, warnings, truncated };
}

async function readLegacyItem(dir, file, kind) {
  const full = path.join(dir, file);
  const stat = await fs.stat(full);
  if (!stat.isFile()) throw new LibraryError('not a file', 422);
  if (stat.size > MAX_LIBRARY_ITEM) {
    throw new LibraryError('file exceeds the 8MB item limit', 413);
  }
  const text = await fs.readFile(full, 'utf8');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new LibraryError('invalid JSON', 422);
  }
  return validatePayload(kind, parsed);
}

async function listScenarioKind(dir) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') {
      return { initialized: false, items: [], warnings: [], truncated: false };
    }
    throw err;
  }

  const initialized = await markerExists(dir);
  const packages = new Map();
  const legacy = new Map();
  const warnings = [];
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  for (const entry of entries) {
    const name = entry.name;
    if (name.startsWith('.')) continue;
    if (entry.isDirectory()) {
      const id = safeId(name);
      if (!id) {
        warnings.push({ file: name, error: 'invalid package name' });
        continue;
      }
      try {
        const result = await readScenarioPackage(path.join(dir, name));
        if (!result.scenario) {
          warnings.push({ file: name, error: 'missing scenario.json' });
          continue;
        }
        for (const warning of result.warnings) {
          warnings.push({ file: `${name}/${warning.file}`, error: warning.error });
        }
        packages.set(id, result.scenario);
      } catch (err) {
        const message = err instanceof LibraryError
          ? err.message
          : `could not read package${err.code ? ` (${err.code})` : ''}`;
        warnings.push({ file: name, error: message });
      }
      continue;
    }
    if (!entry.isFile() || !name.endsWith(JSON_EXT)) continue;
    const id = safeId(name.slice(0, -JSON_EXT.length));
    if (!id) {
      warnings.push({ file: name, error: 'invalid file name' });
      continue;
    }
    try {
      legacy.set(id, { item: await readLegacyItem(dir, name, 'scenarios'), file: name });
    } catch (err) {
      const message = err instanceof LibraryError
        ? err.message
        : `could not read scenario${err.code ? ` (${err.code})` : ''}`;
      warnings.push({ file: name, error: message });
    }
  }

  const items = [];
  let truncated = false;
  let totalBytes = 0;
  const ids = [...new Set([...packages.keys(), ...legacy.keys()])].sort();
  for (const id of ids) {
    if (items.length >= MAX_LIBRARY_ITEMS) {
      truncated = true;
      break;
    }
    let item;
    if (packages.has(id)) {
      item = packages.get(id);
      if (legacy.has(id)) {
        warnings.push({ file: legacy.get(id).file, error: 'ignored because a package with the same id exists' });
      }
    } else {
      item = legacy.get(id).item;
    }
    const size = Buffer.byteLength(JSON.stringify({ id, item }), 'utf8');
    if (totalBytes + size > MAX_LIBRARY_LIST) {
      throw new LibraryError('library list exceeds the 64MB limit', 413);
    }
    totalBytes += size;
    items.push({ id, item });
  }

  return { initialized, items, warnings, truncated };
}

export async function readItem(root, kind, id) {
  const dir = kindDir(root, kind);
  const safe = safeId(id);
  if (!safe) throw new LibraryError(`invalid library id: ${id}`, 400);

  if (kind === 'scenarios') {
    const pkg = scenarioPackagePath(dir, safe);
    try {
      const stat = await fs.lstat(pkg);
      if (stat.isSymbolicLink()) {
        throw new LibraryError(`library item is a symbolic link: ${safe}`, 422);
      }
      if (stat.isDirectory()) {
        const result = await readScenarioPackage(pkg);
        return { id: safe, item: result.scenario };
      }
      throw new LibraryError(`library item is not a directory: ${safe}`, 422);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }

  const file = itemPath(dir, safe);
  let text;
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw new LibraryError(`library item is not a file: ${safe}`, 422);
    if (stat.size > MAX_LIBRARY_ITEM) {
      throw new LibraryError(`library item exceeds the 8MB limit: ${safe}`, 413);
    }
    text = await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new LibraryError(`invalid JSON in ${safe}${JSON_EXT}`, 422);
  }
  const item = validatePayload(kind, parsed);
  return { id: safe, item };
}

export async function writeItem(root, kind, id, data) {
  const dir = kindDir(root, kind);
  const safe = safeId(id);
  if (!safe) throw new LibraryError(`invalid library id: ${id}`, 400);
  const item = validatePayload(kind, data);

  if (kind === 'scenarios') {
    await fs.mkdir(dir, { recursive: true });
    await writeScenarioPackage(scenarioPackagePath(dir, safe), item);
    await fs.rm(itemPath(dir, safe), { force: true }).catch(() => {});
    return { id: safe };
  }

  const target = itemPath(dir, safe);
  const text = JSON.stringify(item);
  if (text === undefined) throw new LibraryError('library item is not serializable', 422);
  if (Buffer.byteLength(text, 'utf8') > MAX_LIBRARY_ITEM) {
    throw new LibraryError('library item exceeds the 8MB limit', 413);
  }

  await fs.mkdir(dir, { recursive: true });
  tmpCounter += 1;
  const temp = path.join(
    dir,
    `.${safe}${TMP_MARK}${process.pid}-${Date.now().toString(36)}-${tmpCounter}-${Math.random().toString(36).slice(2)}`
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
        // Last resort: direct write, still keeping the temp file cleanup below.
        await fs.writeFile(target, text, 'utf8');
      }
    }
  } finally {
    await fs.rm(temp, { force: true }).catch(() => {});
  }

  return { id: safe };
}

export async function deleteItem(root, kind, id) {
  const dir = kindDir(root, kind);
  const safe = safeId(id);
  if (!safe) throw new LibraryError(`invalid library id: ${id}`, 400);

  if (kind === 'scenarios') {
    let removed = false;
    const pkg = scenarioPackagePath(dir, safe);
    try {
      const stat = await fs.lstat(pkg);
      if (stat.isDirectory()) {
        await removeScenarioPackage(pkg);
        removed = true;
      } else if (stat.isFile()) {
        await fs.rm(pkg, { force: true });
        removed = true;
      } else {
        throw new LibraryError(`library item is not a directory: ${safe}`, 422);
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    try {
      await fs.unlink(itemPath(dir, safe));
      removed = true;
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    return { removed };
  }

  const file = itemPath(dir, safe);
  try {
    await fs.unlink(file);
    return { removed: true };
  } catch (err) {
    if (err.code === 'ENOENT') return { removed: false };
    throw err;
  }
}

export async function initKind(root, kind) {
  const dir = kindDir(root, kind);
  await fs.mkdir(dir, { recursive: true });
  try {
    await fs.writeFile(path.join(dir, MARKER), '', { flag: 'wx' });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  return { ok: true };
}
