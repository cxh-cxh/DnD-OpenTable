#!/usr/bin/env node
/**
 * tools/sync.mjs — mirror table content from an upstream DnD project.
 *
 * The web edition keeps all table content (rules, adventure, handouts, tables,
 * player rules) in content/source/ and a playable seed save in content/seed/.
 * This script copies those files verbatim. It NEVER writes to the upstream
 * project and NEVER touches web/ or the game data stored in the browser.
 *
 * Usage:
 *   node tools/sync.mjs --from ../DnD
 *   node tools/sync.mjs --from ../DnD --check
 *   node tools/sync.mjs --from ../DnD --no-seed --no-build
 *
 * Exit codes:
 *   0  synced (or no drift with --check)
 *   1  drift found with --check, or an error
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = path.join(ROOT, 'content');
const SOURCE = path.join(CONTENT, 'source');
const SEED = path.join(CONTENT, 'seed');
const MANIFEST = path.join(CONTENT, 'manifest.json');

const args = process.argv.slice(2);
function has(flag) {
  return args.includes(flag);
}
function value(flag, fallback) {
  const i = args.indexOf(flag);
  if (i === -1) return fallback;
  const v = args[i + 1];
  if (!v || v.startsWith('--')) fail(`${flag} needs a path`);
  return v;
}
function fail(msg) {
  console.error(`sync: ${msg}`);
  process.exit(1);
}
function rel(p) {
  return path.relative(ROOT, p).split(path.sep).join('/');
}

const upstream = path.resolve(
  value('--from', path.join(ROOT, '..', 'DnD'))
);
const checkOnly = has('--check');
const withSeed = !has('--no-seed');
const withBuild = !has('--no-build') && !checkOnly;
const quiet = has('--quiet');

if (!fs.existsSync(upstream)) {
  fail(`upstream not found: ${upstream}\n  pass --from "C:\\path\\to\\DnD"`);
}
if (!fs.existsSync(path.join(upstream, 'AGENTS.md'))) {
  fail(`upstream does not look like the DnD project (missing AGENTS.md): ${upstream}`);
}
if (path.resolve(upstream) === ROOT || upstream.startsWith(ROOT + path.sep)) {
  fail('refusing to sync from inside the web project; --from must point at the original project');
}

const specs = [
  { from: 'AGENTS.md', to: 'source/AGENTS.md' },
  { from: 'README.md', to: 'source/README.md' },
  { dir: 'rules', to: 'source/rules' },
  { dir: 'dm', to: 'source/dm' },
  { dir: 'tables', to: 'source/tables' },
  { dir: 'players', to: 'source/players' },
  { dir: 'tools', to: 'source/tools', match: (name) => name.endsWith('.mjs') }
];

if (withSeed) {
  specs.push(
    { from: 'saves/campaign.json', to: 'seed/campaign.json' },
    { dir: 'saves/characters', to: 'seed/characters', match: (name) => name.endsWith('.json') },
    { from: 'saves/rolls.jsonl', to: 'seed/rolls.jsonl' },
    { dir: 'sessions', to: 'seed/sessions', match: (name) => name.endsWith('.md') }
  );
}

const wanted = new Map(); // "source/rules/x.md" -> absolute upstream path

async function walk(dir) {
  const out = [];
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'tmp') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

for (const spec of specs) {
  if (spec.from) {
    const src = path.join(upstream, spec.from);
    if (!fs.existsSync(src)) {
      console.warn(`sync: skipping missing upstream file: ${spec.from}`);
      continue;
    }
    wanted.set(spec.to, src);
    continue;
  }
  const srcDir = path.join(upstream, spec.dir);
  if (!fs.existsSync(srcDir)) {
    console.warn(`sync: skipping missing upstream directory: ${spec.dir}`);
    continue;
  }
  for (const file of await walk(srcDir)) {
    if (spec.match && !spec.match(path.basename(file))) continue;
    const suffix = path.relative(srcDir, file).split(path.sep).join('/');
    wanted.set(`${spec.to}/${suffix}`, file);
  }
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function readManifest() {
  try {
    return JSON.parse(await fsp.readFile(MANIFEST, 'utf8'));
  } catch {
    return { files: {} };
  }
}

const previous = await readManifest();
const previousFiles = previous.files || {};
const currentFiles = {};

const changes = { added: [], updated: [], removed: [], unchanged: 0 };
const writes = [];

for (const [targetRel, absolute] of [...wanted.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  const buf = await fsp.readFile(absolute);
  const hash = sha256(buf);
  currentFiles[targetRel] = hash;
  const dest = path.join(CONTENT, targetRel.split('/').join(path.sep));
  const exists = fs.existsSync(dest);
  if (!exists) {
    changes.added.push(targetRel);
  } else {
    const oldHash = sha256(await fsp.readFile(dest));
    if (oldHash !== hash) changes.updated.push(targetRel);
    else changes.unchanged++;
  }
  const prior = previousFiles[targetRel];
  if (!exists || prior !== hash) writes.push({ dest, buf });
}

// Remove files that no longer exist upstream, but only inside content/source
// and content/seed. Never touch web/, dist/, or anything else.
for (const sub of withSeed ? [SOURCE, SEED] : [SOURCE]) {
  if (!fs.existsSync(sub)) continue;
  for (const file of await walk(sub)) {
    // wanted keys are relative to content/, e.g. "source/rules/01-core.md"
    const key = path.relative(CONTENT, file).split(path.sep).join('/');
    if (!wanted.has(key)) {
      changes.removed.push(key);
      if (!checkOnly) await fsp.rm(file, { force: true });
    }
  }
}

const changedCount = changes.added.length + changes.updated.length + changes.removed.length;

if (checkOnly) {
  if (changedCount === 0) {
    console.log(`sync: content is up to date (${Object.keys(currentFiles).length} files)`);
    process.exit(0);
  }
  console.error(`sync: content drift detected — ${changes.added.length} added, ${changes.updated.length} updated, ${changes.removed.length} removed`);
  for (const f of changes.added) console.error(`  + ${f}`);
  for (const f of changes.updated) console.error(`  ~ ${f}`);
  for (const f of changes.removed) console.error(`  - ${f}`);
  const engineChanges = [...changes.added, ...changes.updated].filter((f) =>
    f.startsWith('source/tools/') || f === 'source/AGENTS.md' || f === 'source/players/README.md'
  );
  if (engineChanges.length) {
    console.error('');
    console.error('! Upstream protocol/tooling changed; review SYNCING.md and port the engine changes.');
  }
  process.exit(1);
}

await fsp.mkdir(SOURCE, { recursive: true });
await fsp.mkdir(SEED, { recursive: true });

for (const { dest, buf } of writes) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.tmp-${process.pid}`;
  await fsp.writeFile(tmp, buf);
  await fsp.rename(tmp, dest);
}

const manifest = {
  format: 'dnd-open-content',
  version: 1,
  syncedAt: new Date().toISOString(),
  upstream: path.basename(upstream),
  seedIncluded: withSeed,
  files: currentFiles
};
await fsp.writeFile(MANIFEST, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

const engineChanges = [...changes.added, ...changes.updated].filter((f) =>
  f.startsWith('source/tools/') || f === 'source/AGENTS.md' || f === 'source/players/README.md'
);

if (!quiet) {
  console.log(`sync: ${path.basename(upstream)} -> content/`);
  console.log(`  added ${changes.added.length}, updated ${changes.updated.length}, removed ${changes.removed.length}, unchanged ${changes.unchanged}`);
  for (const f of changes.added.slice(0, 20)) console.log(`  + ${f}`);
  for (const f of changes.updated.slice(0, 20)) console.log(`  ~ ${f}`);
  for (const f of changes.removed.slice(0, 20)) console.log(`  - ${f}`);
  if (changes.added.length + changes.updated.length + changes.removed.length > 60) {
    console.log('  ... (truncated)');
  }
  console.log(`  manifest: ${rel(MANIFEST)} (${Object.keys(currentFiles).length} files)`);
  if (engineChanges.length) {
    console.log('');
    console.log('! Upstream protocol/tooling changed; content synced, but engine code needs review:');
    for (const f of engineChanges.slice(0, 12)) console.log(`  ! ${f}`);
    console.log('  See SYNCING.md → “什么需要手动移植”. Run npm test after porting.');
  }
}

if (withBuild) {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'build.mjs')], {
    cwd: ROOT,
    stdio: 'inherit'
  });
  if (result.status !== 0) process.exit(result.status || 1);
}
