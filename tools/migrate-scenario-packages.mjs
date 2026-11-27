#!/usr/bin/env node
/**
 * tools/migrate-scenario-packages.mjs — convert legacy flat scenario JSON
 * files into directory packages.
 *
 *   node tools/migrate-scenario-packages.mjs
 *   node tools/migrate-scenario-packages.mjs --root library/scenarios --dry-run
 *
 * The old `<id>.json` file is removed only after the package is written
 * successfully. Existing packages are skipped unless --force is set.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeId } from './library-store.mjs';
import { writeScenarioPackage } from './scenario-package.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function option(name, fallback) {
  const argv = process.argv.slice(2);
  const index = argv.indexOf(name);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
}

const root = path.resolve(option('--root', path.join(ROOT, 'library', 'scenarios')));
const dryRun = process.argv.includes('--dry-run');
const force = process.argv.includes('--force');

async function main() {
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch (err) {
    console.error(`migrate-scenario-packages: cannot read ${root}: ${err.message}`);
    process.exit(1);
  }

  let converted = 0;
  let skipped = 0;
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (!entry.isFile() || !entry.name.endsWith('.json') || entry.name.startsWith('.')) continue;
    const file = path.join(root, entry.name);
    const stem = entry.name.slice(0, -'.json'.length);
    let raw;
    try {
      raw = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
    } catch (err) {
      console.warn(`skip ${entry.name}: invalid JSON (${err.message})`);
      skipped += 1;
      continue;
    }
    if (!raw || raw.format !== 'dnd-open-scenario') {
      console.warn(`skip ${entry.name}: not a dnd-open-scenario package`);
      skipped += 1;
      continue;
    }
    const id = safeId(stem);
    if (!id) {
      console.warn(`skip ${entry.name}: invalid scenario id`);
      skipped += 1;
      continue;
    }
    if (raw.id !== stem) {
      console.warn(`note ${entry.name}: internal id ${JSON.stringify(raw.id)} differs from filename; using ${id}`);
      raw.id = id;
    }
    const target = path.join(root, id);
    if (!force) {
      try {
        const stat = await fs.stat(target);
        if (stat.isDirectory()) {
          console.log(`skip ${entry.name}: package ${id}/ already exists`);
          skipped += 1;
          continue;
        }
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    }
    if (dryRun) {
      console.log(`would convert ${entry.name} -> ${id}/ (${Object.keys(raw.files || {}).length} files)`);
      converted += 1;
      continue;
    }
    await writeScenarioPackage(target, raw, { replace: force });
    await fs.rm(file, { force: true });
    console.log(`converted ${entry.name} -> ${id}/ (${Object.keys(raw.files || {}).length} files)`);
    converted += 1;
  }

  console.log(`migrate-scenario-packages: ${converted} converted, ${skipped} skipped, root ${path.relative(ROOT, root) || '.'}`);
}

main().catch((err) => {
  console.error(`migrate-scenario-packages: ${err.stack || err.message}`);
  process.exit(1);
});
