#!/usr/bin/env node
/**
 * build.mjs — bundle the web app + synced content into one standalone HTML file.
 *
 *   node build.mjs
 *
 * Output: dist/index.html (no external files, no CDN, works from file://)
 * The bundle embeds:
 *   - content/source/**  (rules, dm, tables, players, upstream tools for reference)
 *   - content/seed/**    (example campaign state, characters, rolls, sessions)
 *   - web/index.html, web/css/app.css, web/js/*.js, web/js/app/*.js
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseBundle, readApp, readCore } from './tools/bundles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const CONTENT = path.join(ROOT, 'content');
const SOURCE = path.join(CONTENT, 'source');
const SEED = path.join(CONTENT, 'seed');
const WEB = path.join(ROOT, 'web');
const SCENARIOS = path.join(ROOT, 'scenarios');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(DIST, 'index.html');

function fail(msg) {
  console.error(`build: ${msg}`);
  process.exit(1);
}

function isTextFile(name) {
  return /\.(md|markdown|mjs|js|json|txt|ya?ml|csv|html)$/i.test(name);
}

async function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'tmp') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

async function readContent() {
  const files = {};
  for (const file of (await walk(SOURCE)).sort()) {
    if (!isTextFile(file)) continue;
    const key = path.relative(SOURCE, file).split(path.sep).join('/');
    // Keep the upstream CLI snapshot and coding-agent docs in the repo for
    // reference, but do not feed them to the game DM: its web toolset is
    // different, and duplicate protocols cause conflicting instructions.
    if (key === 'AGENTS.md' || key === 'README.md' || key === 'players/README.md' || key === 'players/scene.md' || key.startsWith('tools/')) continue;
    files[key] = await fsp.readFile(file, 'utf8');
  }
  // Small meta files so the About dialog can show licenses without a network.
  for (const [name, target] of [
    ['_meta/LICENSE', 'LICENSE'],
    ['_meta/NOTICE', 'NOTICE.md'],
    ['_meta/SYNCING', 'SYNCING.md']
  ]) {
    const file = path.join(ROOT, target);
    if (fs.existsSync(file)) files[name] = await fsp.readFile(file, 'utf8');
  }
  return files;
}

async function readSeed(files) {
  const campaignFile = path.join(SEED, 'campaign.json');
  if (!fs.existsSync(campaignFile)) {
    return null;
  }
  let campaign;
  try {
    campaign = JSON.parse((await fsp.readFile(campaignFile, 'utf8')).replace(/^\uFEFF/, ''));
  } catch (e) {
    fail(`content/seed/campaign.json is not valid JSON: ${e.message}`);
  }

  const characters = {};
  const charDir = path.join(SEED, 'characters');
  if (fs.existsSync(charDir)) {
    for (const file of (await walk(charDir)).sort()) {
      if (!file.endsWith('.json')) continue;
      if (path.basename(file).startsWith('_')) continue;
      try {
        const ch = JSON.parse(await fsp.readFile(file, 'utf8'));
        if (ch && ch.id) characters[ch.id] = ch;
      } catch (e) {
        console.warn(`build: skipping invalid character ${path.relative(ROOT, file)}: ${e.message}`);
      }
    }
  }

  const rolls = [];
  const rollsFile = path.join(SEED, 'rolls.jsonl');
  if (fs.existsSync(rollsFile)) {
    const lines = (await fsp.readFile(rollsFile, 'utf8')).split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        rolls.push(JSON.parse(line));
      } catch {
        // A partially written audit line should not break the build.
      }
    }
  }

  let campaignNotes = '';
  const sessions = [];
  const sessionDir = path.join(SEED, 'sessions');
  if (fs.existsSync(sessionDir)) {
    for (const file of (await walk(sessionDir)).sort()) {
      if (!file.endsWith('.md')) continue;
      const text = await fsp.readFile(file, 'utf8');
      const base = path.basename(file);
      if (/^000[-_]/.test(base)) {
        campaignNotes = text;
        continue;
      }
      const first = text.split(/\r?\n/, 1)[0] || '';
      const titleMatch = /^#\s*Session\s+(\d+)\s*[—–-]\s*(.+)$/i.exec(first);
      const numMatch = /^(\d+)/.exec(base);
      const number = titleMatch ? Number(titleMatch[1]) : numMatch ? Number(numMatch[1]) : sessions.length + 1;
      const title = titleMatch ? titleMatch[2].trim() : base.replace(/\.md$/i, '').replace(/[-_]+/g, ' ');
      sessions.push({ number, title, file: base, content: text });
    }
  }
  sessions.sort((a, b) => a.number - b.number);

  const manifestFile = path.join(CONTENT, 'manifest.json');
  let manifest = null;
  if (fs.existsSync(manifestFile)) {
    try {
      manifest = JSON.parse(await fsp.readFile(manifestFile, 'utf8'));
    } catch {
      manifest = null;
    }
  }

  return {
    campaign,
    characters,
    rolls,
    sessions,
    campaignNotes,
    scene: files['players/scene.md'] || '',
    manifest,
    source: 'upstream'
  };
}

async function readScenarios(files) {
  if (!fs.existsSync(SCENARIOS)) return [];
  const out = [];
  for (const entry of await fsp.readdir(SCENARIOS, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const file = path.join(SCENARIOS, entry.name);
    try {
      const data = JSON.parse((await fsp.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
      if (!data || data.format !== 'dnd-open-scenario') {
        fail(`${entry.name} is not a dnd-open-scenario package`);
      }
      if (!data.id || !data.title) fail(`${entry.name} is missing id or title`);
      for (const include of Array.isArray(data.include) ? data.include : []) {
        if (!files[include]) fail(`${entry.name} includes missing content file: ${include}`);
      }
      out.push({ ...data, builtin: true });
    } catch (e) {
      fail(`cannot read ${entry.name}: ${e.message}`);
    }
  }
  out.sort((a, b) => String(a.title).localeCompare(String(b.title)));
  return out;
}

async function main() {
  const files = await readContent();
  if (Object.keys(files).length === 0) {
    fail('content/source is empty — run: node tools/sync.mjs --from ../DnD');
  }
  const seed = await readSeed(files);
  const scenarios = await readScenarios(files);

  const content = {
    format: 'dnd-open-content',
    version: 1,
    builtAt: new Date().toISOString(),
    appVersion: JSON.parse(await fsp.readFile(path.join(ROOT, 'package.json'), 'utf8')).version,
    files,
    seed,
    manifest: seed?.manifest || null
  };

  const htmlTemplate = await fsp.readFile(path.join(WEB, 'index.html'), 'utf8');
  const css = await fsp.readFile(path.join(WEB, 'css', 'app.css'), 'utf8');
  const core = readCore();
  const api = await fsp.readFile(path.join(WEB, 'js', 'api.js'), 'utf8');
  const config = await fsp.readFile(path.join(WEB, 'js', 'config.js'), 'utf8');
  const libraryFiles = await fsp.readFile(path.join(WEB, 'js', 'library-files.js'), 'utf8');
  const saveFiles = await fsp.readFile(path.join(WEB, 'js', 'save-files.js'), 'utf8');
  const saveStore = await fsp.readFile(path.join(WEB, 'js', 'save-store.js'), 'utf8');
  const scenario = await fsp.readFile(path.join(WEB, 'js', 'scenario.js'), 'utf8');
  const character = await fsp.readFile(path.join(WEB, 'js', 'character.js'), 'utf8');
  const adapt = await fsp.readFile(path.join(WEB, 'js', 'adapt.js'), 'utf8');
  const app = readApp();
  if (/<\/script/i.test(app)) fail('app bundle contains "</script" which would break the inline bundle');
  try {
    // Parse-only check: catch syntax errors in the concatenated app bundle.
    parseBundle(app, 'web/js/app bundle');
  } catch (e) {
    fail(`app bundle has a syntax error: ${e.message}`);
  }

  for (const [name, body] of [['core.js', core], ['api.js', api], ['config.js', config], ['library-files.js', libraryFiles], ['save-files.js', saveFiles], ['save-store.js', saveStore], ['scenario.js', scenario], ['character.js', character], ['adapt.js', adapt]]) {
    if (/<\/script/i.test(body)) fail(`${name} contains "</script" which would break the inline bundle`);
  }
  if (/<\/style/i.test(css)) fail('app.css contains "</style" which would break the inline bundle');

  // Escape "<" so arbitrary content (including markdown code samples) cannot
  // close the inline <script> element. Also escape line separators that are
  // invalid in older JS engines.
  const contentJson = JSON.stringify(content)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const scenarioJson = JSON.stringify(scenarios)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

  const buildTime = content.builtAt;
  const replacements = {
    __APP_CSS__: css,
    __DND_CONTENT__: `window.__DND_CONTENT__ = ${contentJson};`,
    __DND_SCENARIOS__: `window.__DND_SCENARIOS__ = ${scenarioJson};`,
    __CORE_JS__: core,
    __API_JS__: api,
    __CONFIG_JS__: config,
    __LIBRARY_FILES_JS__: libraryFiles,
    __SAVE_FILES_JS__: saveFiles,
    __SAVE_STORE_JS__: saveStore,
    __SCENARIO_JS__: scenario,
    __CHARACTER_JS__: character,
    __ADAPT_JS__: adapt,
    __APP_JS__: app,
    __BUILD_TIME__: buildTime,
    __APP_VERSION__: content.appVersion
  };

  let html = htmlTemplate;
  for (const [token, value] of Object.entries(replacements)) {
    if (!html.includes(token)) fail(`web/index.html is missing placeholder ${token}`);
    html = html.split(token).join(value);
  }

  await fsp.mkdir(DIST, { recursive: true });
  await fsp.writeFile(OUT, html, 'utf8');

  const bytes = Buffer.byteLength(html);
  const hash = crypto.createHash('sha256').update(html).digest('hex').slice(0, 12);
  const fileCount = Object.keys(files).length;
  const seedInfo = seed ? `${Object.keys(seed.characters).length} characters, ${seed.rolls.length} rolls` : 'no seed';
  console.log(`build: dist/index.html — ${(bytes / 1024).toFixed(1)} KB, ${fileCount} content files, ${scenarios.length} scenarios, ${seedInfo}, sha256 ${hash}`);
  console.log(`build: ${buildTime}`);
}

main().catch((e) => fail(e.stack || e.message));
