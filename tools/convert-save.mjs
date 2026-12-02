#!/usr/bin/env node
/**
 * tools/convert-save.mjs — turn a web export into original-project files.
 *
 *   node tools/convert-save.mjs dnd-open-game.json --out ../MySave
 *   node tools/convert-save.mjs dnd-cli-export.json --out ./converted
 *
 * Reads either:
 *   - dnd-open-for-cli   (the "export original-compatible" button)
 *   - dnd-open-save      (the full save export)
 *   - a bare campaign.json (characters can be added later)
 *
 * Writes:
 *   campaign.json
 *   characters/<id>.json
 *   rolls.jsonl            (original dice.mjs format)
 *   sessions/NNN-title.md
 *   000-campaign-notes.md  (if present)
 *
 * This tool only writes inside --out. It never edits the original DnD folder.
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
  console.error(`convert: ${message}`);
  process.exit(1);
}

function usage() {
  console.log(`usage: node tools/convert-save.mjs <export.json> --out <directory> [--force]`);
}

const args = process.argv.slice(2);
if (!args.length || args.includes('--help') || args.includes('-h')) {
  usage();
  process.exit(args.length ? 0 : 1);
}
const input = args[0];
const outIndex = args.indexOf('--out');
const out = outIndex >= 0 ? args[outIndex + 1] : '';
const force = args.includes('--force');
if (!input) fail('missing input file');
if (!out) fail('missing --out directory');
if (outIndex >= 0 && !out) fail('--out needs a directory');

const absIn = path.resolve(input);
const absOut = path.resolve(out);
if (!fs.existsSync(absIn)) fail(`input not found: ${absIn}`);
if (absOut === ROOT || absOut.startsWith(ROOT + path.sep)) {
  fail('refusing to write inside the web project; choose a separate --out directory');
}

let data;
try {
  data = JSON.parse((await fsp.readFile(absIn, 'utf8')).replace(/^\uFEFF/, ''));
} catch (e) {
  fail(`input is not valid JSON: ${e.message}`);
}

let campaign;
let characters = [];
let rolls = [];
let sessions = [];
let campaignNotes = '';

if (data.format === 'dnd-open-for-cli') {
  campaign = data.campaign;
  characters = Array.isArray(data.characters) ? data.characters : [];
  rolls = Array.isArray(data.rolls) ? data.rolls : [];
  sessions = Array.isArray(data.sessions) ? data.sessions : [];
  campaignNotes = data.campaignNotes || '';
} else if (data.format === 'dnd-open-save' && data.game) {
  const g = data.game;
  campaign = g.state;
  characters = Object.values(g.characters || {});
  rolls = Array.isArray(g.rolls) ? g.rolls : [];
  sessions = Array.isArray(g.sessions) ? g.sessions : [];
  campaignNotes = g.campaignNotes || '';
} else if (data.campaign && data.world) {
  campaign = data;
  characters = Array.isArray(data.characters) ? data.characters : [];
} else if (data.state && data.characters) {
  const g = data;
  campaign = g.state;
  characters = Object.values(g.characters || {});
  rolls = Array.isArray(g.rolls) ? g.rolls : [];
  sessions = Array.isArray(g.sessions) ? g.sessions : [];
  campaignNotes = g.campaignNotes || '';
} else {
  fail('unrecognised export format (expected dnd-open-for-cli, dnd-open-save, or campaign.json)');
}
if (!campaign || typeof campaign !== 'object') fail('export has no campaign state');

if (fs.existsSync(absOut)) {
  const entries = await fsp.readdir(absOut);
  if (entries.length && !force) {
    fail(`output directory is not empty: ${absOut}\n  pass --force to overwrite files`);
  }
} else {
  await fsp.mkdir(absOut, { recursive: true });
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'session';
}

function normalizeNewlines(text) {
  return String(text || '').replace(/\r\n?/g, '\n');
}

await fsp.writeFile(path.join(absOut, 'campaign.json'), JSON.stringify(campaign, null, 2) + '\n', 'utf8');
await fsp.mkdir(path.join(absOut, 'characters'), { recursive: true });
for (const ch of characters) {
  if (!ch || !ch.id) continue;
  const id = slugify(ch.id) === 'session' ? 'character' : String(ch.id).replace(/[^a-zA-Z0-9_-]/g, '-');
  await fsp.writeFile(path.join(absOut, 'characters', `${id}.json`), JSON.stringify(ch, null, 2) + '\n', 'utf8');
}

const rollText = rolls.map((r) => JSON.stringify(r)).join('\n');
await fsp.writeFile(path.join(absOut, 'rolls.jsonl'), rollText ? `${rollText}\n` : '', 'utf8');

await fsp.mkdir(path.join(absOut, 'sessions'), { recursive: true });
for (const s of sessions) {
  const number = Number(s.number) || 0;
  const base = `${String(number).padStart(3, '0')}-${slugify(s.title || 'session')}.md`;
  let content = normalizeNewlines(s.content);
  if (!/^#\s+Session/i.test(content)) {
    content = `# Session ${number} — ${s.title || 'Session'}\n\n${content}`;
  }
  await fsp.writeFile(path.join(absOut, 'sessions', base), content.endsWith('\n') ? content : `${content}\n`, 'utf8');
}
if (campaignNotes) {
  await fsp.writeFile(path.join(absOut, 'sessions', '000-campaign-notes.md'), normalizeNewlines(campaignNotes), 'utf8');
}

console.log(`convert: wrote ${path.relative(process.cwd(), absOut) || absOut}`);
console.log(`  campaign.json — ${campaign.campaign?.name || campaign.name || 'untitled'}`);
console.log(`  characters/ — ${characters.filter((c) => c?.id).length}`);
console.log(`  rolls.jsonl — ${rolls.length}`);
console.log(`  sessions/ — ${sessions.length}${campaignNotes ? ' + campaign notes' : ''}`);
console.log('  next: copy this folder\'s contents into the original project\'s saves/ directory, then run:');
console.log('    node tools/save.mjs validate');
