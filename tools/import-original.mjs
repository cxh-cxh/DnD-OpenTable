#!/usr/bin/env node
/**
 * tools/import-original.mjs — import an original DnD project save into DnD-Open.
 *
 *   node tools/import-original.mjs ../DnD/saves --out saves/imports/orlane.json
 *   node tools/import-original.mjs ../DnD/saves --scenario reptile-god-of-orlane
 *   node tools/import-original.mjs ../DnD/saves/archive/bell-in-the-marsh --no-scenario
 *
 * Reads an original-project save folder:
 *   campaign.json
 *   characters/*.json
 *   rolls.jsonl
 *   sessions/*.md  (or ../sessions, or flat NNN-*.md next to campaign.json)
 *
 * Writes a `dnd-open-save` JSON that can be imported from the app's
 * "导入存档" button. The original DnD folder is read-only; this tool never
 * writes outside DnD-Open.
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readCore as readCoreSource } from './bundles.mjs';
import { readItem } from './library-store.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
  console.error(`import-original: ${message}`);
  process.exit(1);
}

function usage() {
  console.log(`usage: node tools/import-original.mjs <original-save-dir> [options]

Options:
  --out <file>             output dnd-open-save JSON (default: saves/imports/<slug>-<time>.json)
  --scenario <id>          bind a scenario from library/scenarios/<id>/
  --scenario-root <dir>    folder containing dm/ and players/ (default: parent of save dir)
  --sessions <dir>         folder containing session Markdown (default: save/sessions, ../sessions, or flat)
  --memory <dir>           folder containing players/memory Markdown (default: scenario root)
  --no-scenario            do not bind a scenario
  --help                   show this help`);
}

const argv = process.argv.slice(2);
if (!argv.length || argv.includes('--help') || argv.includes('-h')) {
  usage();
  process.exit(argv.length ? 0 : 1);
}

function option(name, fallback = '') {
  const index = argv.indexOf(name);
  if (index < 0) return fallback;
  return argv[index + 1] || fallback;
}

const inputArg = argv.find((value, index) => !value.startsWith('--') && index === 0);
if (!inputArg) fail('missing original save directory');
const absIn = path.resolve(inputArg);
if (!fs.existsSync(absIn)) fail(`save directory not found: ${absIn}`);
if (!fs.existsSync(path.join(absIn, 'campaign.json'))) fail(`missing campaign.json in ${absIn}`);

const noScenario = argv.includes('--no-scenario');
const scenarioRoot = path.resolve(option('--scenario-root', path.resolve(absIn, '..')));
const scenarioId = noScenario ? '' : option('--scenario', '');
const memoryArg = option('--memory', '');
const sessionsArg = option('--sessions', '');
const outArg = option('--out', '');

function firstExistingDir(candidates) {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) return candidate;
  }
  return '';
}

const sessionsDir = firstExistingDir([
  sessionsArg,
  path.join(absIn, 'sessions'),
  path.resolve(absIn, '..', 'sessions')
]) || '';

const memoryDir = firstExistingDir([
  memoryArg,
  path.join(absIn, 'players', 'memory'),
  path.join(scenarioRoot, 'players', 'memory'),
  path.resolve(absIn, '..', 'players', 'memory')
]) || '';

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function cleanPath(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\.?\//, '');
}

function inside(root, file) {
  const relative = path.relative(root, file);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}

const campaign = readJson(path.join(absIn, 'campaign.json'));
if (!campaign || typeof campaign !== 'object' || !campaign.campaign || !campaign.world) {
  fail('campaign.json is not a valid original campaign (missing campaign/world)');
}

const characters = [];
const characterDir = path.join(absIn, 'characters');
if (fs.existsSync(characterDir) && fs.statSync(characterDir).isDirectory()) {
  for (const name of fs.readdirSync(characterDir)) {
    if (!name.endsWith('.json') || name.startsWith('_')) continue;
    try {
      const ch = readJson(path.join(characterDir, name));
      if (ch && ch.name && ch.abilities) characters.push(ch);
    } catch (e) {
      console.warn(`import-original: skipping character ${name}: ${e.message}`);
    }
  }
}
if (!characters.length) console.warn('import-original: no character cards found');

let rolls = [];
const rollsFile = path.join(absIn, 'rolls.jsonl');
const campaignStartedAt = Date.parse(campaign.campaign?.createdAt || '') || 0;
if (fs.existsSync(rollsFile)) {
  for (const line of fs.readFileSync(rollsFile, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const record = JSON.parse(line);
      if (campaignStartedAt && record.ts && Date.parse(record.ts) < campaignStartedAt) continue;
      rolls.push(record);
    } catch {
      /* keep importing the rest */
    }
  }
}

let campaignNotes = '';
const sessions = [];
function addSessionFile(file, name) {
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
  const base = path.basename(name);
  if (/^000[-_]/.test(base)) {
    campaignNotes = text;
    return;
  }
  const first = text.split('\n', 1)[0] || '';
  const match = /^#\s*Session\s+(\d+)\s*[—–-]\s*(.+)$/i.exec(first);
  sessions.push({
    number: match ? Number(match[1]) : sessions.length + 1,
    title: match ? match[2].trim() : base.replace(/^\d+[-_]?/, '').replace(/\.md$/i, ''),
    file: `sessions/${base}`,
    content: text
  });
}

if (sessionsDir) {
  for (const name of fs.readdirSync(sessionsDir)) {
    if (!name.endsWith('.md')) continue;
    addSessionFile(path.join(sessionsDir, name), path.relative(absIn, path.join(sessionsDir, name)));
  }
} else {
  for (const name of fs.readdirSync(absIn)) {
    if (!/^\d{3}[-_].+\.md$/i.test(name)) continue;
    addSessionFile(path.join(absIn, name), name);
  }
}
sessions.sort((a, b) => a.number - b.number);
if (stateSessionMissing()) {
  const number = Math.max(1, Number(campaign.session?.number) || 1);
  sessions.push({
    number,
    title: campaign.session?.title || `Session ${number}`,
    file: '',
    content: `# Session ${number} — ${campaign.session?.title || 'Session'}\n\n`
  });
}
function stateSessionMissing() {
  const number = Math.max(1, Number(campaign.session?.number) || 1);
  return !sessions.some((session) => session.number === number);
}

function dayFromDate(text) {
  const match = /(\d{1,2})(?:st|nd|rd|th)?\s+of\s+/i.exec(String(text || ''))
    || /^\s*(\d{1,2})\b/.exec(String(text || ''));
  return match ? Math.max(1, Number(match[1])) : 1;
}

const state = JSON.parse(JSON.stringify(campaign));
state.session = state.session || {};
state.session.number = Math.max(1, Number(state.session.number) || 1);
state.session.title = state.session.title || `Session ${state.session.number}`;
state.session.file = state.session.file || state.session.log || `sessions/${String(state.session.number).padStart(3, '0')}-session.md`;
state.world = state.world || {};
if (!Number.isFinite(Number(state.world.day)) || Number(state.world.day) < 1) {
  state.world.day = dayFromDate(state.world.inWorldDate);
}
if (!Number.isFinite(Number(state.world.beat)) || Number(state.world.beat) < 0) {
  state.world.beat = Math.max(0, (state.world.day - 1) * 4);
}
state.world.lastWorldTurnBeat = Math.max(0, Number(state.world.lastWorldTurnBeat) || state.world.beat);
state.world.lastWorldTurnDay = Math.max(1, Number(state.world.lastWorldTurnDay) || state.world.day);
state.world.nextWorldTurnBeat = Math.max(state.world.beat + 1, Number(state.world.nextWorldTurnBeat) || state.world.beat + 4);

function inferController(ch) {
  const player = String(ch?.player || '').toLowerCase();
  if (/you|human|^me$|玩家/.test(player)) return 'human';
  if (/subagent|player [a-z]|player\s*\d|^ai$|bot|ai player/.test(player)) return 'ai';
  return 'dm';
}

const DnD = readCore();

const players = {};
for (const ch of characters) {
  const controller = inferController(ch);
  const id = String(ch.id || DnD.slugify(ch.name) || '').trim();
  if (!id) continue;
  players[id] = { controller, enabled: controller === 'ai', api: null };
}

function readCore() {
  const code = readCoreSource();
  const sandbox = {
    console,
    crypto: webcrypto,
    structuredClone,
    TextEncoder,
    TextDecoder,
    URL,
    setTimeout,
    clearTimeout,
    Math,
    Date,
    JSON
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(code, context, { filename: 'core.js' });
  return context.DnD;
}

async function expandScenario(id) {
  if (!id) return null;
  let found;
  try {
    found = await readItem(path.join(ROOT, 'library'), 'scenarios', id);
  } catch (err) {
    console.warn(`import-original: cannot read scenario ${id}: ${err.message}`);
    return null;
  }
  if (!found) {
    console.warn(`import-original: scenario not found: library/scenarios/${id}`);
    return null;
  }
  const raw = found.item;
  const files = { ...(raw.files || {}) };
  for (const include of raw.include || []) {
    const safe = cleanPath(include);
    if (!safe || safe.includes('..') || safe.startsWith('/')) continue;
    const source = path.join(scenarioRoot, safe);
    if (!inside(scenarioRoot, source) || !fs.existsSync(source)) {
      console.warn(`import-original: scenario file missing: ${safe}`);
      continue;
    }
    files[safe] = fs.readFileSync(source, 'utf8').replace(/\r\n?/g, '\n');
  }
  delete raw.include;
  delete raw.builtin;
  return {
    ...raw,
    files,
    origin: raw.origin || { kind: 'import' },
    updatedAt: new Date().toISOString()
  };
}

const scenario = noScenario
  ? null
  : await expandScenario(scenarioId || (/orlane|reptile/i.test(String(state.campaign?.name || '')) ? 'reptile-god-of-orlane' : ''));

function memoryKindFor(heading) {
  if (/我是谁/.test(heading)) return 'summary';
  if (/亲历/.test(heading)) return 'observation';
  if (/我知道/.test(heading)) return 'clue';
  if (/承诺|关系/.test(heading)) return 'relationship';
  if (/状态/.test(heading)) return 'observation';
  if (/疑问|目标|计划/.test(heading)) return 'goal';
  return 'observation';
}

function parseMemoryFile(characterId, text, sessionNumber) {
  const out = [];
  let heading = '';
  let paragraphs = [];
  let bullets = [];
  let index = 0;
  const flush = () => {
    const kind = memoryKindFor(heading);
    const confidence = /疑问|目标|计划/.test(heading) ? 'likely' : 'certain';
    const importance = /我是谁/.test(heading) ? 5 : /我知道|承诺|关系/.test(heading) ? 4 : 3;
    const add = (raw) => {
      const body = String(raw || '').replace(/\s+/g, ' ').trim();
      if (!body) return;
      out.push({
        id: `mem-${characterId}-${index + 1}`,
        characterId,
        kind,
        text: body.slice(0, 800),
        importance,
        confidence,
        source: 'ai-player',
        session: sessionNumber,
        createdAt: new Date().toISOString()
      });
      index += 1;
    };
    if (paragraphs.length) add(paragraphs.join(' '));
    for (const bullet of bullets) add(bullet);
    paragraphs = [];
    bullets = [];
  };
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/^##\s+/.test(line)) {
      flush();
      heading = line.replace(/^##\s+/, '').trim();
      continue;
    }
    if (/^#\s+/.test(line) || !line) continue;
    if (/^[-*]\s+/.test(line)) bullets.push(line.replace(/^[-*]\s+/, '').trim());
    else paragraphs.push(line);
  }
  flush();
  return out;
}

function loadMemories(game) {
  if (!memoryDir) return [];
  const out = [];
  for (const name of fs.readdirSync(memoryDir)) {
    if (!name.endsWith('.md') || /^readme$/i.test(name.replace(/\.md$/i, ''))) continue;
    const characterId = name.replace(/\.md$/i, '').toLowerCase();
    if (!game.characters[characterId]) continue;
    if (game.players[characterId]?.controller !== 'ai') continue;
    const text = fs.readFileSync(path.join(memoryDir, name), 'utf8');
    out.push(...parseMemoryFile(characterId, text, game.state.session.number));
  }
  return out;
}

const humans = characters.filter((ch) => inferController(ch) === 'human').map((ch) => String(ch.id));
const game = DnD.createGame({
  state,
  characters,
  players,
  rolls,
  sessions,
  campaignNotes,
  createdAt: state.campaign.createdAt,
  activeCharacterId: humans[0] || '',
  meta: {
    source: 'import-original',
    importedFrom: path.relative(ROOT, absIn).replace(/\\/g, '/'),
    importedAt: new Date().toISOString(),
    originalUpdatedAt: state.campaign.updatedAt || null,
    originalLastPlayed: state.campaign.lastPlayed || null,
    originalCharacterCount: characters.length,
    originalRollCount: rolls.length,
    originalSessionCount: sessions.filter((session) => session.content.trim()).length,
    scenarioId: scenario?.id || '',
    scenarioTitle: scenario?.title || '',
    scenarioOrigin: scenario ? (scenario.origin?.kind || 'import') : ''
  }
});

game.title = state.campaign.name || game.title;
game.scenario = scenario;
game.memories = loadMemories(game);
game.updatedAt = new Date().toISOString();

const activeQuests = (state.quests || []).filter((quest) => quest.status === 'active');
const partyNames = state.party
  .map((id) => game.characters[id]?.name || id)
  .filter(Boolean)
  .join('、');
const currentSession = game.sessions.find((session) => session.number === game.state.session.number)
  || game.sessions[game.sessions.length - 1];
function latestLogExcerpt(content) {
  const text = String(content || '');
  const heading = /^##\s+.*(?:state of play|current state|现状|当前).*$/im.exec(text);
  if (heading) {
    const rest = text.slice(heading.index + heading[0].length);
    const next = /^##\s+/m.exec(rest);
    const section = next ? rest.slice(0, next.index) : rest;
    const bullets = section.split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^[-*]\s+/.test(line))
      .slice(0, 6)
      .map((line) => line.replace(/^[-*]\s+/, ''));
    if (bullets.length) return bullets.map((line) => `- ${line}`).join('\n');
  }
  return text.split(/\r?\n/)
    .filter((line) => /^- \*\*\d{2}:\d{2}\*\*/.test(line))
    .slice(-3)
    .map((line) => line.replace(/^- /, ''))
    .join('\n');
}
const recentLog = latestLogExcerpt(currentSession?.content);
const world = game.state.world;
const recap = [
  `【从原版 DnD 存档导入】你们停在 ${world.inWorldDate || `第 ${world.day} 天`} ${world.timeOfDay || ''}，地点是 ${world.currentLocation || '未知地点'}。`,
  partyNames ? `队伍：${partyNames}。` : '',
  activeQuests.length ? `当前目标：${activeQuests.map((quest) => quest.title).join('；')}。` : '',
  recentLog ? `最近的记录：\n${recentLog}` : '',
  `Session 日志、${rolls.length} 次掷骰、角色、任务、NPC、flags、时钟和剧本都已保留。`
].filter(Boolean).join('\n\n');

game.chat.push({
  id: DnD.uid('msg'),
  ts: new Date().toISOString(),
  role: 'dm',
  author: 'DM',
  threadId: 'main',
  text: recap,
  meta: { importedRecap: true }
});
game.chat.push({
  id: DnD.uid('msg'),
  ts: new Date().toISOString(),
  role: 'system',
  author: 'system',
  threadId: 'main',
  text: `原版存档导入完成：${characters.length} 张角色卡，${sessions.filter((session) => session.content.trim()).length} 个 session，${rolls.length} 次掷骰${scenario ? `，剧本《${scenario.title}》` : ''}。`,
  meta: { includeInHistory: false }
});

const ready = DnD.ensureGame(game);
const problems = DnD.validateCampaign(ready.state);
if (problems.length) console.warn(`import-original: state warnings: ${problems.join('; ')}`);

const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
const outFile = path.resolve(outArg || path.join(ROOT, 'saves', 'imports', `${DnD.slugify(ready.title)}-${stamp}.json`));
if (!inside(ROOT, outFile)) fail(`refusing to write outside DnD-Open: ${outFile}`);
await fsp.mkdir(path.dirname(outFile), { recursive: true });
await fsp.writeFile(outFile, `${JSON.stringify(DnD.exportSave(ready), null, 2)}\n`, 'utf8');

const controllers = Object.entries(ready.players)
  .map(([id, player]) => `${ready.characters[id]?.name || id}:${player.controller}`)
  .join(', ');
console.log(`import-original: wrote ${path.relative(ROOT, outFile).replace(/\\/g, '/')}`);
console.log(`  campaign: ${ready.title} · S${ready.state.session.number} — ${ready.state.session.title}`);
console.log(`  game id: ${ready.id}`);
console.log(`  characters (${characters.length}): ${controllers}`);
console.log(`  rolls: ${ready.rolls.length} · sessions: ${ready.sessions.length} · memories: ${ready.memories.length}`);
console.log(`  state: ${ready.state.quests.length} quests · ${ready.state.npcs.length} NPCs · ${Object.keys(ready.state.clocks).length} clocks · ${Object.keys(ready.state.flags).length} flags`);
console.log(`  scenario: ${ready.scenario ? `${ready.scenario.title} (${Object.keys(ready.scenario.files || {}).length} files)` : 'none'}`);
