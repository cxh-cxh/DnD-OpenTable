#!/usr/bin/env node
/**
 * tools/sync.mjs — mirror table content from an upstream DnD project.
 *
 * The web edition keeps runtime table content (rules, DM screen, tables,
 * player rules) in content/source/ and optionally a playable seed save in
 * content/seed/. This script copies those files verbatim. Upstream
 * coding-agent docs and CLI tools are read directly from the upstream project
 * when porting engine changes; they are not mirrored into content/source/.
 * This script NEVER writes to the upstream project and NEVER touches web/ or
 * the game data stored in the browser.
 *
 * Usage:
 *   node tools/sync.mjs --from ../DnD
 *   node tools/sync.mjs --from ../DnD --check
 *   node tools/sync.mjs --from ../DnD --seed --no-build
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
const withSeed = has('--seed');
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
  { dir: 'rules', to: 'source/rules' },
  // Only the generic DM screen is shipped; scenario-specific dm/ files live
  // in library/scenarios/<id>/.
  { from: 'dm/screen.md', to: 'source/dm/screen.md' },
  { dir: 'tables', to: 'source/tables' },
  // README.md, scene.md and the sample memories are sample-specific notes,
  // not shared game content.
  { dir: 'players', to: 'source/players', exclude: ['README.md', 'scene.md', 'memory/aelira.md', 'memory/maro.md'] }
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
    const suffix = path.relative(srcDir, file).split(path.sep).join('/');
    if (spec.exclude && spec.exclude.includes(suffix)) continue;
    if (spec.match && !spec.match(path.basename(file))) continue;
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
  process.exit(1);
}

await fsp.mkdir(SOURCE, { recursive: true });
if (withSeed) await fsp.mkdir(SEED, { recursive: true });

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
}

if (withBuild) {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'build.mjs')], {
    cwd: ROOT,
    stdio: 'inherit'
  });
  if (result.status !== 0) process.exit(result.status || 1);
}
